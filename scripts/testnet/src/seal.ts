import { ML_DSA_87_SIGNATURE_LENGTH, pqcSign, pqcVerify } from '@qorechain/sdk';
import {
  bytesToHex,
  decodeEventLog,
  decodeFunctionResult,
  encodeFunctionData,
  encodePacked,
  hexToBytes,
  keccak256,
  type Abi,
  type Hex,
} from 'viem';
import type { Evidence, SealRecord } from './evidence.js';
import { errorName, openWindow, sendEvm, type Artifact, type Digest, type LedgerCtx } from './ledger.js';
import type { Actor } from './setup.js';

/**
 * SisirSeal on the testnet (decision 0016), from the project account:
 * - `deploySeal` deploys the contract once, through a one-transaction window, next to SisirLedger;
 * - `sealReport` signs a report with the project account's ML-DSA-87 key and anchors it with `anchorSigned`, after
 *   showing three refusals by the contract itself: a forged signature, an account with no registered key, and (after
 *   the anchor) the same signature sent again.
 * The signed bytes are read from the contract (`sealMessage`) and must equal the ones built here, so a change on
 * either side stops the run before anything is signed. The secret key stays inside the actor.
 */

/** Domain tag of the signed message; SisirSeal.DOMAIN. */
export const SEAL_DOMAIN = 'SisirSeal:anchor:v1';

/** The bytes `account` signs to anchor `d` at `nonce`, as `SisirSeal.sealMessage` builds them. */
export function sealMessage(chainId: number, seal: Hex, account: Hex, nonce: bigint, d: Pick<Digest, 'reportHash' | 'sourceHash' | 'findings'>): Hex {
  return encodePacked(
    ['string', 'uint256', 'address', 'address', 'uint256', 'bytes32', 'bytes32', 'uint16'],
    [SEAL_DOMAIN, BigInt(chainId), seal, account, nonce, d.reportHash, d.sourceHash, d.findings],
  );
}

/** ML-DSA-87 signature of `message` with the actor's key, checked against its public key before use. */
export function signSeal(actor: Actor, message: Hex): Hex {
  const bytes = hexToBytes(message);
  const sig = pqcSign(actor.pqc.secretKey, bytes);
  if (sig.length !== ML_DSA_87_SIGNATURE_LENGTH) throw new Error(`signature is ${sig.length} bytes, not ${ML_DSA_87_SIGNATURE_LENGTH}`);
  if (!pqcVerify(actor.pqc.publicKey, bytes, sig)) throw new Error(`${actor.role}: the signature does not verify against its own key`);
  return bytesToHex(sig);
}

/** The signature with one byte changed: the forged case. */
export function forge(sig: Hex): Hex {
  const b = hexToBytes(sig);
  b[100] = b[100]! ^ 0x01;
  return bytesToHex(b);
}

async function read<T>(ctx: LedgerCtx, abi: Abi, seal: Hex, from: Hex, functionName: string, args: unknown[]): Promise<T> {
  const r = await ctx.evm.call({ from, to: seal, data: encodeFunctionData({ abi, functionName, args }) });
  if (!r.ok) throw new Error(`SisirSeal.${functionName} reverted: ${errorName(abi, r.data)}`);
  return decodeFunctionResult({ abi, functionName, data: r.data }) as T;
}

/** The message the contract expects from `account` now, checked against the local build. */
async function expectedMessage(ctx: LedgerCtx, abi: Abi, seal: Hex, account: Hex, d: Digest): Promise<{ nonce: bigint; message: Hex }> {
  const nonce = await read<bigint>(ctx, abi, seal, account, 'nonces', [account]);
  const onChain = await read<Hex>(ctx, abi, seal, account, 'sealMessage', [account, d.reportHash, d.sourceHash, d.findings]);
  const local = sealMessage(ctx.chain.evmId, seal, account, nonce, d);
  if (onChain.toLowerCase() !== local.toLowerCase()) throw new Error('SisirSeal.sealMessage differs from the message built here; nothing was signed');
  return { nonce, message: local };
}

function anchorData(abi: Abi, d: Digest, sig: Hex): Hex {
  return encodeFunctionData({ abi, functionName: 'anchorSigned', args: [d.reportHash, d.sourceHash, d.findings, sig] });
}

/** Deploy SisirSeal from the project account, unless the evidence or the config already names one. */
export async function deploySeal(ctx: LedgerCtx, evidence: Evidence, actor: Actor, artifact: Artifact, known: string): Promise<Hex> {
  if (actor.role !== 'project') throw new Error(`only the project account deploys SisirSeal, not ${actor.role}`);
  const recorded = evidence.seal?.address ?? known;
  if (recorded) {
    const code = await ctx.evm.code(recorded as Hex);
    if (code !== '0x') throw new Error(`SisirSeal is already at ${recorded}; it is not upgradable, deploy a new version by decision`);
    throw new Error(`${recorded} is recorded as SisirSeal but holds no code; check the record before deploying again`);
  }
  const gas = BigInt(ctx.config.seal.deployGas);
  const window = await openWindow(ctx, actor, gas);
  const r = await sendEvm(ctx, actor, { data: artifact.bytecode, gas });
  if (!r.contractAddress) throw new Error(`deploy ${r.hash} has no contract address`);
  const code = await ctx.evm.code(r.contractAddress);
  if (code === '0x') throw new Error(`no code at ${r.contractAddress} after ${r.hash}`);
  evidence.seal = {
    address: r.contractAddress,
    evm_tx: r.hash,
    cosmos_tx: window.tx,
    height: Number(r.blockNumber),
    gasUsed: Number(r.gasUsed),
    codeHash: keccak256(code),
  };
  ctx.log(`deployed SisirSeal at ${r.contractAddress}: ${r.hash} at block ${r.blockNumber}`);
  return r.contractAddress;
}

interface Probe {
  kase: SealRecord['case'];
  actor: Actor;
  nonce: bigint;
  message: Hex;
  sig: Hex;
  want: string;
}

/** One refusal, read with eth_call. Anything but the wanted error stops the run. */
async function probe(ctx: LedgerCtx, evidence: Evidence, abi: Abi, seal: Hex, d: Digest, target: string, p: Probe): Promise<SealRecord> {
  const height = await ctx.evm.blockNumber();
  const sim = await ctx.evm.call({ from: p.actor.evm as Hex, to: seal, data: anchorData(abi, d, p.sig) });
  if (sim.ok) throw new Error(`SisirSeal accepted the ${p.kase} case from ${p.actor.evm}`);
  const reason = errorName(abi, sim.data);
  if (reason !== p.want) throw new Error(`the ${p.kase} case reverted with ${reason}, not ${p.want}`);
  const rec: SealRecord = {
    case: p.kase,
    expect: 'revert',
    account: p.actor.role,
    from: p.actor.evm,
    target,
    files: d.files,
    reportHash: d.reportHash,
    sourceHash: d.sourceHash,
    findings: d.findings,
    nonce: p.nonce.toString(),
    messageHash: keccak256(p.message),
    signatureHash: keccak256(p.sig),
    method: 'eth_call',
    reason,
    revertData: sim.data,
    height: Number(height),
  };
  evidence.seals.push(rec);
  ctx.log(`${p.kase}: SisirSeal refuses with ${reason} (eth_call at block ${height})`);
  return rec;
}

/**
 * Sign and anchor one report from the project account, with the three refusals around it. The forged and keyless
 * cases run first and send nothing; a contract that accepts either gets no real anchor.
 */
export async function sealReport(ctx: LedgerCtx, evidence: Evidence, project: Actor, keyless: Actor, seal: Hex, abi: Abi, d: Digest, target: string): Promise<SealRecord> {
  if (project.role !== 'project' || keyless.role !== 'keyless') throw new Error('sealReport takes the project and the keyless account');
  const mine = await expectedMessage(ctx, abi, seal, project.evm as Hex, d);
  const sig = signSeal(project, mine.message);
  ctx.log(`signed the report with the project account's ML-DSA-87 key: nonce ${mine.nonce}, message ${keccak256(mine.message)}`);

  await probe(ctx, evidence, abi, seal, d, target, { kase: 'forged', actor: project, ...mine, sig: forge(sig), want: 'BadSignature' });
  const theirs = await expectedMessage(ctx, abi, seal, keyless.evm as Hex, d);
  await probe(ctx, evidence, abi, seal, d, target, { kase: 'keyless', actor: keyless, ...theirs, sig: signSeal(keyless, theirs.message), want: 'NotQuantumReady' });

  const data = anchorData(abi, d, sig);
  const sim = await ctx.evm.call({ from: project.evm as Hex, to: seal, data });
  if (!sim.ok) throw new Error(`SisirSeal would refuse the signed anchor: ${errorName(abi, sim.data)}`);
  const gas = BigInt(ctx.config.seal.anchorGas);
  const window = await openWindow(ctx, project, gas, [seal]);
  const r = await sendEvm(ctx, project, { to: seal, data, gas });
  const event = r.logs
    .filter((l) => l.address.toLowerCase() === seal.toLowerCase())
    .map((l) => decodeEventLog({ abi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }))
    .find((e) => e.eventName === 'Sealed');
  if (!event) throw new Error(`anchorSigned ${r.hash} emitted no Sealed event`);
  const args = event.args as unknown as { id: bigint; nonce: bigint };
  if (args.nonce !== mine.nonce) throw new Error(`Sealed carries nonce ${args.nonce}, the signature ${mine.nonce}`);
  const rec: SealRecord = {
    case: 'signed',
    expect: 'success',
    account: project.role,
    from: project.evm,
    target,
    files: d.files,
    reportHash: d.reportHash,
    sourceHash: d.sourceHash,
    findings: d.findings,
    nonce: mine.nonce.toString(),
    messageHash: keccak256(mine.message),
    signatureHash: keccak256(sig),
    id: String(args.id),
    evm_tx: r.hash,
    cosmos_tx: window.tx,
    height: Number(r.blockNumber),
    gasUsed: Number(r.gasUsed),
  };
  evidence.seals.push(rec);
  ctx.log(`sealed ${target} as id ${rec.id}: ${r.hash} at block ${r.blockNumber}`);

  await probe(ctx, evidence, abi, seal, d, target, { kase: 'replay', actor: project, ...mine, sig, want: 'BadSignature' });
  return rec;
}
