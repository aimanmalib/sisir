/**
 * seal-v2: SisirSealV2 on the testnet (decision 0017).
 *
 *   npm run seal-v2 -- deploy   deploy SisirSealV2 from the project account through a one-transaction EVM window,
 *                               with the Native chain id as its constructor argument; writes config/app.json
 *   npm run seal-v2 -- run      the playground's "Sign and seal with QoreX" on the testnet: the QoreX wallet mock
 *                               (profile `planned`, which signs messages as QoreX 0.4.6 does) signs the seal data
 *                               with signArbitrary, and the same code the page runs (web/src/anchor/sealV2.ts) sends
 *                               anchorSigned as one MsgCrossVMCall. Then the forged, keyless and replayed cases are
 *                               read with eth_call and must be refused by the contract.
 *
 * Accounts come from the file named by SISIR_ACCOUNTS (outside the repository, mode 600). Writes
 * config/testnet.json `sealV2.evidence`. Output is public data only: addresses, hashes, block numbers.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toEvmAddress } from '@qorechain/evm/window';
import { deriveUnifiedAccount, pqcSign, resolveSignBytesVersion } from '@qorechain/sdk';
import { createQorexMock } from '@qorechain/qorex-wallet-mock';
import { createPublicClient, encodeAbiParameters, encodeFunctionData, keccak256, http, toBytes, bytesToHex, type Hex } from 'viem';
import { sisirSealV2Abi } from '../../web/src/anchor/abi.js';
import { sealFromNative } from '../../web/src/anchor/sealV2.js';
import { accountsPath, readMnemonic } from './src/accounts.js';
import { loadArtifact, setContractAddress } from './src/artifact.js';
import { loadConfig } from './src/config.js';
import { viemLane } from './src/evm.js';
import { restLane } from './src/lane.js';
import { errorName, openWindow, sendEvm, type LedgerCtx } from './src/ledger.js';
import { digestPath } from './src/report.js';
import { forge } from './src/seal.js';
import { qoreSignMessage, checkSealV2 } from './src/sealV2.js';
import { actorFrom, send } from './src/setup.js';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

function mockWindow() {
  return Object.assign(new EventTarget(), { CustomEvent, navigator: {} }) as unknown as Window & typeof globalThis & { qorex?: { native: unknown } };
}

function readJson(path: string): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function main(cmd: string | undefined): Promise<void> {
  if (cmd !== 'deploy' && cmd !== 'run') throw new Error('usage: npm run seal-v2 -- deploy | run');
  const { testnet, chain } = loadConfig(repoRoot);
  const raw = readJson(resolve(repoRoot, 'config/testnet.json'));
  const cfg = checkSealV2(raw.sealV2);
  const walletIndex = (raw.walletRun as { accountIndex: number }).accountIndex;
  const mnemonic = readMnemonic(accountsPath(process.env, repoRoot));
  const chainId = chain.nativeId;
  const version = await resolveSignBytesVersion({ chainId, rest: testnet.rest });
  const project = actorFrom('project', await deriveUnifiedAccount(mnemonic, testnet.accounts.project), chainId, version);
  const keyless = actorFrom('keyless', await deriveUnifiedAccount(mnemonic, testnet.accounts.keyless), chainId, version);
  const ctx: LedgerCtx = {
    lane: restLane({ rest: testnet.rest, denom: testnet.denom, waitMs: testnet.waitSeconds * 1000, pollMs: testnet.pollSeconds * 1000 }),
    chainId,
    config: testnet,
    log: (l) => console.log(l),
    chain,
    evm: viemLane({ rpc: chain.evmRpc, chainId: chain.evmId, waitMs: testnet.waitSeconds * 1000, pollMs: testnet.pollSeconds * 1000 }),
  };
  const evidencePath = resolve(repoRoot, cfg.evidence);
  const evidence = readJson(evidencePath) as {
    contract?: { address: Hex; evm_tx: Hex; cosmos_tx: string; height: number; gasUsed: number; codeHash: Hex; nativeChainId: string };
    seals?: unknown[];
    refusals?: unknown[];
  };
  const app = JSON.parse(readFileSync(resolve(repoRoot, 'config/app.json'), 'utf8')) as { contracts: { sisirSealV2: string } };

  if (cmd === 'deploy') {
    const known = evidence.contract?.address ?? app.contracts.sisirSealV2;
    if (known) throw new Error(`SisirSealV2 is already recorded at ${known}; it is not upgradable, deploy a new version by decision`);
    const artifact = loadArtifact(resolve(repoRoot, cfg.artifact));
    const data = (artifact.bytecode + encodeAbiParameters([{ type: 'string' }], [chainId]).slice(2)) as Hex;
    const gas = BigInt(cfg.deployGas);
    const window = await openWindow(ctx, project, gas);
    const r = await sendEvm(ctx, project, { data, gas });
    if (!r.contractAddress) throw new Error(`deploy ${r.hash} has no contract address`);
    const code = await ctx.evm.code(r.contractAddress);
    if (code === '0x') throw new Error(`no code at ${r.contractAddress} after ${r.hash}`);
    evidence.contract = { address: r.contractAddress, evm_tx: r.hash, cosmos_tx: window.tx, height: Number(r.blockNumber), gasUsed: Number(r.gasUsed), codeHash: keccak256(code), nativeChainId: chainId };
    writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
    setContractAddress(resolve(repoRoot, 'config/app.json'), 'sisirSealV2', r.contractAddress);
    console.log(`deployed SisirSealV2 at ${r.contractAddress}: ${r.hash} at block ${r.blockNumber}`);
    return;
  }

  const seal = (app.contracts.sisirSealV2 || evidence.contract?.address) as Hex;
  if (!seal) throw new Error('SisirSealV2 is not deployed yet; run deploy first');
  const win = mockWindow();
  createQorexMock({ mnemonic, accountIndex: walletIndex, profile: 'planned', chainId: chainId as 'qorechain-diana', rest: testnet.rest, evmRpc: chain.evmRpc }).install(win);
  const native = (win.qorex as { native: Parameters<typeof sealFromNative>[0] }).native;
  const bech32 = (await native.getKey(chainId)).bech32Address;
  const wallet = toEvmAddress(bech32) as Hex;
  if ([project.cosmos, keyless.cosmos].includes(bech32)) throw new Error('the wallet account is a project account');
  // The wallet pays the whole gas limit at the chain's gas price; the project account tops it up when short.
  const fee = BigInt(Math.ceil(chain.anchor.nativeSealGas * Number(testnet.gasPriceUqor)));
  const funds: string[] = [];
  if ((await ctx.lane.balance(bech32)) < fee) {
    const amount = (raw.walletRun as { fundUqor: string }).fundUqor;
    const msg = { typeUrl: '/cosmos.bank.v1beta1.MsgSend', value: { fromAddress: project.cosmos, toAddress: bech32, amount: [{ denom: testnet.denom, amount }] } };
    const rec = await send(ctx, project, [msg], 'send', false);
    funds.push(rec.tx);
    console.log(`funded the wallet account with ${amount} uqor: ${rec.tx}`);
  }
  const pub = createPublicClient({ transport: http(chain.evmRpc) });
  const digest = await digestPath(resolve(repoRoot, cfg.target));
  const d = { reportHash: digest.reportHash as Hex, sourceHash: digest.sourceHash as Hex, findings: digest.findings };
  const expected = await pub.readContract({ address: seal, abi: sisirSealV2Abi, functionName: 'sealMessage', args: [wallet, d.reportHash, d.sourceHash, d.findings] });

  // The page module resolves its own copy of viem; the client is the same at run time.
  const client = pub as unknown as Parameters<typeof sealFromNative>[1];
  const out = await sealFromNative(native, client, { seal, chainId, gasLimit: chain.anchor.nativeSealGas }, d);
  const hash = out.txHash.replace(/^0x/i, '').toUpperCase();
  console.log(`seal: ${hash} code ${out.code}, ${out.shield}`);
  if (out.code !== 0) throw new Error(`the seal transaction failed with code ${out.code}`);
  if (qoreSignMessage(chainId, out.data) !== expected.toLowerCase()) throw new Error('the message QoreX signed is not the one SisirSealV2 checks');
  const tx = (await (await fetch(`${testnet.rest}/cosmos/tx/v1beta1/txs/${hash}`)).json()) as {
    tx_response?: { code?: number; height?: string; gas_used?: string; gas_wanted?: string };
    tx?: { body?: { messages?: { '@type'?: string }[]; extension_options?: { '@type'?: string }[] } };
  };
  const list = await pub.readContract({ address: seal, abi: sisirSealV2Abi, functionName: 'latest', args: [10n] });
  const entry = list.find((s) => s.account.toLowerCase() === wallet.toLowerCase() && s.nonce === out.nonce && s.reportHash.toLowerCase() === d.reportHash.toLowerCase());
  if (!entry) throw new Error('SisirSealV2 has no seal from the wallet account for this report and nonce');

  // Refusals, read with eth_call against the real precompiles. Anything but the wanted error stops the run.
  const refusals: { case: string; from: Hex; reason: string; height: number }[] = [];
  const probe = async (kase: string, from: Hex, args: readonly [Hex, Hex, number, Hex], want: string) => {
    const data = encodeFunctionData({ abi: sisirSealV2Abi, functionName: 'anchorSigned', args });
    const sim = await ctx.evm.call({ from, to: seal, data });
    if (sim.ok) throw new Error(`SisirSealV2 accepted the ${kase} case`);
    const reason = errorName(sisirSealV2Abi, sim.data);
    if (reason !== want) throw new Error(`the ${kase} case reverted with ${reason}, not ${want}`);
    refusals.push({ case: kase, from, reason, height: Number(await ctx.evm.blockNumber()) });
    console.log(`${kase}: SisirSealV2 refuses with ${reason}`);
  };
  await probe('replayed', wallet, [d.reportHash, d.sourceHash, d.findings, out.signature], 'BadSignature');
  const next = await pub.readContract({ address: seal, abi: sisirSealV2Abi, functionName: 'sealMessage', args: [wallet, d.reportHash, d.sourceHash, d.findings] });
  await probe('forged', wallet, [d.reportHash, d.sourceHash, d.findings, forge(out.signature)], 'BadSignature');
  const raw2 = await pub.readContract({ address: seal, abi: sisirSealV2Abi, functionName: 'sealMessage', args: [keyless.evm as Hex, d.reportHash, d.sourceHash, d.findings] });
  await probe('keyless', keyless.evm as Hex, [d.reportHash, d.sourceHash, d.findings, bytesToHex(pqcSign(keyless.pqc.secretKey, toBytes(raw2)))], 'NotQuantumReady');
  // The project key signs the payload hash without the QoreSign prefix, as v1 signed raw bytes: refused.
  const projectMsg = await pub.readContract({ address: seal, abi: sisirSealV2Abi, functionName: 'sealData', args: [project.evm as Hex, d.reportHash, d.sourceHash, d.findings] });
  await probe('unprefixed', project.evm as Hex, [d.reportHash, d.sourceHash, d.findings, bytesToHex(pqcSign(project.pqc.secretKey, toBytes(projectMsg)))], 'BadSignature');

  const record = {
    what: 'Sign and seal with QoreX on the testnet: signArbitrary (QoreSign message-signing-v1), then one MsgCrossVMCall into SisirSealV2.anchorSigned; pqcKeyStatus and pqcVerify checked by the contract',
    signer: '@qorechain/qorex-wallet-mock 0.1.0, profile planned (signs messages as the QoreX 0.4.6 extension does), not the QoreX extension',
    recorded_at: new Date().toISOString(),
    seal,
    account: { native: bech32, evm: wallet },
    target: cfg.target,
    report: d,
    signed: { data: out.data, message: qoreSignMessage(chainId, out.data), messageHash: keccak256(expected), signatureHash: keccak256(out.signature), nonce: out.nonce.toString() },
    funded_by_project: funds,
    cosmos_tx: hash,
    rest: {
      code: tx.tx_response?.code ?? null,
      height: tx.tx_response?.height ? Number(tx.tx_response.height) : null,
      gas_used: tx.tx_response?.gas_used ? Number(tx.tx_response.gas_used) : null,
      messages: (tx.tx?.body?.messages ?? []).map((m) => m['@type']),
      extension_options: (tx.tx?.body?.extension_options ?? []).map((e) => e['@type']),
    },
    sealed: { account: entry.account, nonce: entry.nonce.toString(), block: Number(entry.blockNumber) },
    next_message_differs: next.toLowerCase() !== expected.toLowerCase(),
  };
  evidence.seals = [...(evidence.seals ?? []), record];
  evidence.refusals = [...(evidence.refusals ?? []), ...refusals];
  writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`sealed by ${entry.account}, nonce ${entry.nonce}, block ${entry.blockNumber}; REST code ${record.rest.code}, ${record.rest.extension_options.join(', ')}`);
}

main(process.argv[2]).catch((err: unknown) => {
  console.error(`seal-v2: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
