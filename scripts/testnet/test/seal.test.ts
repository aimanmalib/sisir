import { generatePqcKeypair, pqcVerify, type EvmWindow, type PqcKeypair } from '@qorechain/sdk';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  bytesToHex,
  decodeFunctionData,
  encodeAbiParameters,
  encodeErrorResult,
  encodeEventTopics,
  encodeFunctionResult,
  hexToBytes,
  keccak256,
  type Hex,
} from 'viem';
import { describe, expect, it } from 'vitest';
import { loadConfig, type Role } from '../src/config.js';
import { emptyEvidence, type Evidence } from '../src/evidence.js';
import type { EvmLane, EvmReceipt } from '../src/evm.js';
import type { Lane } from '../src/lane.js';
import type { Artifact, Digest, LedgerCtx } from '../src/ledger.js';
import { deploySeal, forge, SEAL_DOMAIN, sealMessage, sealReport, signSeal } from '../src/seal.js';
import type { Actor, EvmTxRequest, SignRequest } from '../src/setup.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const { testnet, chain } = loadConfig(root);

/** SisirSeal's ABI as the contract declares it, without a forge build: the parts the run calls. */
const abi = [
  { type: 'function', name: 'anchorSigned', stateMutability: 'nonpayable', inputs: [{ name: 'reportHash', type: 'bytes32' }, { name: 'sourceHash', type: 'bytes32' }, { name: 'findings', type: 'uint16' }, { name: 'signature', type: 'bytes' }], outputs: [{ name: 'id', type: 'uint256' }] },
  { type: 'function', name: 'nonces', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'sealMessage', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }, { name: 'reportHash', type: 'bytes32' }, { name: 'sourceHash', type: 'bytes32' }, { name: 'findings', type: 'uint16' }], outputs: [{ name: '', type: 'bytes' }] },
  { type: 'event', name: 'Sealed', anonymous: false, inputs: [{ name: 'id', type: 'uint256', indexed: true }, { name: 'account', type: 'address', indexed: true }, { name: 'reportHash', type: 'bytes32', indexed: true }, { name: 'sourceHash', type: 'bytes32', indexed: false }, { name: 'findings', type: 'uint16', indexed: false }, { name: 'nonce', type: 'uint256', indexed: false }] },
  { type: 'error', name: 'NotQuantumReady', inputs: [{ name: 'account', type: 'address' }] },
  { type: 'error', name: 'BadSignature', inputs: [{ name: 'account', type: 'address' }] },
  { type: 'error', name: 'EmptyReportHash', inputs: [] },
] as const;
const artifact: Artifact = { abi: abi as never, bytecode: '0x6080604052' };
const SEAL: Hex = '0x000000000000000000000000000000000005ea15';
const RUNTIME: Hex = '0x60806040';

type Win = EvmWindow & { targets: string[] };

/**
 * One in-memory chain for both lanes that plays SisirSeal with real ML-DSA-87 verification: an account counts only
 * when its key is registered here, and `anchorSigned` checks the signature over `sealMessage` with the SDK's
 * pqcVerify, as the precompile does. EVM transactions pass only through a live window.
 */
class FakeChain {
  windows = new Map<string, Win>();
  keys = new Map<string, Uint8Array>();
  nonces = new Map<string, bigint>();
  code = new Map<string, Hex>();
  nativeTxs: SignRequest[] = [];
  evmTxs: (EvmTxRequest & { from: string })[] = [];
  height = 900n;
  seals = 0n;
  /** Make sealMessage answer other bytes than the run builds. */
  messageDrift = false;
  /** Accept every signature, as a broken contract would. */
  acceptAll = false;

  nonceOf = (a: string) => this.nonces.get(a.toLowerCase()) ?? 0n;

  /** The contract's answer to anchorSigned from `from`: null when accepted, else the revert data. */
  check(from: string, args: readonly [Hex, Hex, number, Hex]): Hex | null {
    const [report, source, findings, sig] = args;
    if (report === `0x${'0'.repeat(64)}`) return encodeErrorResult({ abi, errorName: 'EmptyReportHash' });
    const key = this.keys.get(from.toLowerCase());
    if (!key) return encodeErrorResult({ abi, errorName: 'NotQuantumReady', args: [from as Hex] });
    const msg = sealMessage(chain.evmId, SEAL, from as Hex, this.nonceOf(from), { reportHash: report, sourceHash: source, findings });
    if (!this.acceptAll && !pqcVerify(key, hexToBytes(msg), hexToBytes(sig))) return encodeErrorResult({ abi, errorName: 'BadSignature', args: [from as Hex] });
    return null;
  }

  lane: Lane = {
    account: async () => ({ accountNumber: 7n, sequence: BigInt(this.nativeTxs.length) }),
    balance: async () => 5_000_000n,
    pqcStatus: async () => ({ registered: true, possessionProven: true }),
    window: async (a) => this.windows.get(a) ?? ({ found: false, live: false } as Win),
    broadcast: async (bytes) => {
      const { from, req } = JSON.parse(new TextDecoder().decode(bytes)) as { from: string; req: SignRequest };
      const [m] = req.messages as { typeUrl: string; value: { maxTxs: string; allowedTargets: string[] } }[];
      if (!m?.typeUrl.endsWith('MsgOpenEVMWindow')) throw new Error(`unexpected ${m?.typeUrl}`);
      this.nativeTxs.push(req);
      this.windows.set(from, { found: true, live: true, remainingTxs: BigInt(m.value.maxTxs), remainingBlocks: 600n, targets: m.value.allowedTargets } as Win);
      return { hash: `WIN${this.nativeTxs.length}`, height: Number(++this.height), gasUsed: 1 };
    },
  };

  evm: EvmLane = {
    nonce: async (a) => this.nativeTxs.length + this.evmTxs.filter((t) => t.from === a).length,
    blockNumber: async () => this.height,
    code: async (a) => this.code.get(a.toLowerCase()) ?? '0x',
    call: async ({ from, data }) => {
      const { functionName, args } = decodeFunctionData({ abi, data });
      if (functionName === 'nonces') return { ok: true, data: encodeFunctionResult({ abi, functionName, result: this.nonceOf(args[0]) }) };
      if (functionName === 'sealMessage') {
        const [account, reportHash, sourceHash, findings] = args;
        const msg = sealMessage(chain.evmId, SEAL, account, this.nonceOf(account), { reportHash, sourceHash, findings: this.messageDrift ? findings + 1 : findings });
        return { ok: true, data: encodeFunctionResult({ abi, functionName, result: msg }) };
      }
      const refused = this.check(from, args as never);
      return refused ? { ok: false, data: refused, message: 'reverted' } : { ok: true, data: encodeAbiParameters([{ type: 'uint256' }], [this.seals]) };
    },
    sendAndWait: async (raw) => {
      const { from, tx } = JSON.parse(Buffer.from(raw.slice(2), 'hex').toString()) as { from: string; tx: EvmTxRequest };
      const w = [...this.windows.values()].find((v) => v.live);
      if (!w) throw new Error('no window');
      if (w.targets.length > 0 && (!tx.to || !w.targets.includes(tx.to))) throw new Error('outside the window scope');
      w.live = false;
      this.evmTxs.push({ ...tx, from });
      const base: EvmReceipt = { hash: keccak256(raw), success: true, blockNumber: ++this.height, gasUsed: 456n, logs: [] };
      if (!tx.to) {
        this.code.set(SEAL, RUNTIME);
        return { ...base, contractAddress: SEAL };
      }
      const { args } = decodeFunctionData({ abi, data: tx.data });
      if (this.check(from, args as never)) return { ...base, success: false };
      const nonce = this.nonceOf(from);
      this.nonces.set(from.toLowerCase(), nonce + 1n);
      const topics = encodeEventTopics({ abi, eventName: 'Sealed', args: { id: this.seals, account: from as Hex, reportHash: args[0] as Hex } });
      const data = encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint16' }, { type: 'uint256' }], [args[1] as Hex, args[2] as number, nonce]);
      this.seals++;
      return { ...base, logs: [{ address: SEAL, topics: topics as Hex[], data }] };
    },
  };
}

/** An actor with a real ML-DSA-87 key, whose transactions are its requests as JSON so the fake chain reads them. */
function actor(role: Role, cosmos: string, evm: Hex, pqc: PqcKeypair): Actor {
  const json = (x: unknown) => JSON.stringify(x, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
  return {
    role,
    cosmos,
    evm,
    ecdsaPubkey: new Uint8Array(33),
    pqc,
    sign: (req) => new TextEncoder().encode(json({ from: cosmos, req })),
    signEvm: async (tx) => `0x${Buffer.from(json({ from: evm, tx })).toString('hex')}`,
  };
}

const project = actor('project', 'qor1project', '0x00000000000000000000000000000000000000aa', generatePqcKeypair(new Uint8Array(32).fill(1)));
const keyless = actor('keyless', 'qor1keyless', '0x00000000000000000000000000000000000000bb', generatePqcKeypair(new Uint8Array(32).fill(2)));
const digest: Digest = { reportHash: `0x${'11'.repeat(32)}`, sourceHash: `0x${'22'.repeat(32)}`, findings: 2, files: ['a.sol', 'b.sol'] };

function setup(): { fake: FakeChain; ctx: LedgerCtx; ev: Evidence } {
  const fake = new FakeChain();
  fake.keys.set(project.evm.toLowerCase(), project.pqc.publicKey);
  fake.code.set(SEAL, RUNTIME);
  const ctx: LedgerCtx = { lane: fake.lane, evm: fake.evm, chainId: chain.nativeId, config: testnet, chain: { ...chain, seal: SEAL }, log: () => {} };
  return { fake, ctx, ev: emptyEvidence(chain.nativeId) };
}

describe('sealMessage', () => {
  it('packs the domain, chain, contract, account, nonce, report, source and findings like SisirSeal.sealMessage', () => {
    const m = hexToBytes(sealMessage(9800, SEAL, project.evm as Hex, 3n, digest));
    expect(m.length).toBe(19 + 32 + 20 + 20 + 32 + 32 + 32 + 2);
    expect(new TextDecoder().decode(m.slice(0, 19))).toBe(SEAL_DOMAIN);
    expect(bytesToHex(m.slice(19, 51))).toBe(`0x${(9800).toString(16).padStart(64, '0')}`);
    expect(bytesToHex(m.slice(51, 71))).toBe(SEAL);
    expect(bytesToHex(m.slice(71, 91))).toBe(project.evm);
    expect(m[122]).toBe(3);
    expect(bytesToHex(m.slice(123, 155))).toBe(digest.reportHash);
    expect([...m.slice(187)]).toEqual([0, 2]);
  });

  it('keeps the domain tag of the contract source', () => {
    const src = readFileSync(`${root}/contracts/src/SisirSeal.sol`, 'utf8');
    expect(src).toContain(`DOMAIN = "${SEAL_DOMAIN}"`);
  });
});

describe('signSeal and forge', () => {
  it('signs with ML-DSA-87 (4627 bytes) and the forged copy differs in one byte and no longer verifies', () => {
    const msg = sealMessage(9800, SEAL, project.evm as Hex, 0n, digest);
    const sig = signSeal(project, msg);
    expect(hexToBytes(sig)).toHaveLength(4627);
    expect(pqcVerify(project.pqc.publicKey, hexToBytes(msg), hexToBytes(sig))).toBe(true);
    const forged = forge(sig);
    expect([...hexToBytes(forged)].filter((b, i) => b !== hexToBytes(sig)[i])).toHaveLength(1);
    expect(pqcVerify(project.pqc.publicKey, hexToBytes(msg), hexToBytes(forged))).toBe(false);
  });

  it('refuses a key pair whose public key does not match its secret key', () => {
    const odd = actor('project', 'qor1x', project.evm as Hex, { publicKey: keyless.pqc.publicKey, secretKey: project.pqc.secretKey });
    expect(() => signSeal(odd, '0x01')).toThrow(/does not verify against its own key/);
  });
});

describe('deploySeal', () => {
  it('deploys once through an unscoped one-transaction window and records it', async () => {
    const { fake, ctx, ev } = setup();
    fake.code.clear();
    expect(await deploySeal(ctx, ev, project, artifact, '')).toBe(SEAL);
    expect(fake.evmTxs[0]).toMatchObject({ gas: String(testnet.seal.deployGas) });
    expect(fake.evmTxs[0]!.to).toBeUndefined();
    expect(ev.seal).toMatchObject({ address: SEAL, cosmos_tx: 'WIN1', codeHash: keccak256(RUNTIME) });
    await expect(deploySeal(ctx, ev, project, artifact, '')).rejects.toThrow(/already at/);
    expect(fake.nativeTxs).toHaveLength(1);
  });

  it('refuses a configured address with no code, and any account but the project', async () => {
    const { fake, ctx, ev } = setup();
    fake.code.clear();
    await expect(deploySeal(ctx, ev, project, artifact, SEAL)).rejects.toThrow(/holds no code/);
    await expect(deploySeal(ctx, ev, keyless, artifact, '')).rejects.toThrow(/only the project account/);
    expect(fake.nativeTxs).toHaveLength(0);
  });
});

describe('sealReport', () => {
  it('records forged and keyless refusals, the signed anchor, then the replay refusal, in that order', async () => {
    const { fake, ctx, ev } = setup();
    const rec = await sealReport(ctx, ev, project, keyless, SEAL, artifact.abi, digest, 'fixtures/workshop');
    expect(ev.seals.map((s) => [s.case, s.expect, s.reason])).toEqual([
      ['forged', 'revert', 'BadSignature'],
      ['keyless', 'revert', 'NotQuantumReady'],
      ['signed', 'success', undefined],
      ['replay', 'revert', 'BadSignature'],
    ]);
    expect(rec).toMatchObject({ account: 'project', id: '0', nonce: '0', cosmos_tx: 'WIN1', findings: 2, files: ['a.sol', 'b.sol'] });
    const win = fake.nativeTxs[0]!.messages[0]!.value as { allowedTargets: string[] };
    expect(win.allowedTargets).toEqual([SEAL]);
    expect(fake.evmTxs).toHaveLength(1);
    expect(fake.evmTxs[0]).toMatchObject({ to: SEAL, gas: String(testnet.seal.anchorGas) });
    // The replay carries the accepted signature and message; the forged one carries another signature.
    const [forged, , signed, replay] = ev.seals;
    expect(replay!.signatureHash).toBe(signed!.signatureHash);
    expect(replay!.messageHash).toBe(signed!.messageHash);
    expect(forged!.signatureHash).not.toBe(signed!.signatureHash);
    expect(fake.nonceOf(project.evm)).toBe(1n);
  });

  it('signs the next nonce on a second run', async () => {
    const { ctx, ev } = setup();
    await sealReport(ctx, ev, project, keyless, SEAL, artifact.abi, digest, 't');
    const second = await sealReport(ctx, ev, project, keyless, SEAL, artifact.abi, digest, 't');
    expect(second).toMatchObject({ id: '1', nonce: '1' });
  });

  it('signs nothing when the contract would sign other bytes', async () => {
    const { fake, ctx, ev } = setup();
    fake.messageDrift = true;
    await expect(sealReport(ctx, ev, project, keyless, SEAL, artifact.abi, digest, 't')).rejects.toThrow(/differs from the message built here/);
    expect(ev.seals).toHaveLength(0);
    expect(fake.nativeTxs).toHaveLength(0);
  });

  it('sends nothing when the contract accepts a forged signature', async () => {
    const { fake, ctx, ev } = setup();
    fake.acceptAll = true;
    await expect(sealReport(ctx, ev, project, keyless, SEAL, artifact.abi, digest, 't')).rejects.toThrow(/accepted the forged case/);
    expect(fake.nativeTxs).toHaveLength(0);
  });

  it('sends nothing when the project account has no key on chain', async () => {
    const { fake, ctx, ev } = setup();
    fake.keys.clear();
    await expect(sealReport(ctx, ev, project, keyless, SEAL, artifact.abi, digest, 't')).rejects.toThrow(/forged case reverted with NotQuantumReady, not BadSignature/);
    expect(fake.nativeTxs).toHaveLength(0);
  });

  it('takes the project and the keyless account only', async () => {
    const { ctx, ev } = setup();
    await expect(sealReport(ctx, ev, keyless, project, SEAL, artifact.abi, digest, 't')).rejects.toThrow(/project and the keyless/);
  });
});
