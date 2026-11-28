/**
 * wallet-run: the playground's Native anchor on the testnet, signed the way QoreX signs today (decision 0015).
 *
 *   npm run wallet-run
 *
 * The page hands QoreX one `MsgCrossVMCall` into SisirLedger.anchor, and QoreX adds the hybrid secp256k1 + ML-DSA-87
 * signature (`signAndBroadcast`). Here the QoreX wallet mock (`@qorechain/qorex-wallet-mock`, profile `current`) does
 * that signing, on its own account of the shared phrase (config/testnet.json `walletRun`), with the bytes the page
 * builds. Writes the walletRun evidence file. Output is public data only: addresses, amounts and hashes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toEvmAddress } from '@qorechain/evm/window';
import { deriveUnifiedAccount, resolveSignBytesVersion } from '@qorechain/sdk';
import { createQorexMock } from '@qorechain/qorex-wallet-mock';
import { createPublicClient, encodeFunctionData, hexToBytes, http, parseAbi, type Hex } from 'viem';
import { anchorCallMessage, CROSS_VM_CALL_TYPE_URL } from '../../web/src/anchor/anchorCall.js';
import { sisirLedgerAbi } from '../../web/src/anchor/abi.js';
import { accountsPath, readMnemonic } from './src/accounts.js';
import { loadConfig } from './src/config.js';
import { restLane } from './src/lane.js';
import { digestPath } from './src/report.js';
import { actorFrom, send, type Ctx } from './src/setup.js';
import { checkWalletRun, findAnchor, needsFunds } from './src/walletRun.js';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const countAbi = parseAbi(['function anchorCount() view returns (uint256)']);

interface QorexNative {
  getKey(chainId: string): Promise<{ bech32Address: string }>;
  signAndBroadcast(r: { chainId: string; messages: { typeUrl: string; value: Uint8Array }[]; gasLimit?: number }): Promise<{ txHash: string; code: number; height?: number; shield: string }>;
}

/** A window object just large enough for the mock to install into (EIP-6963 events and `window.qorex`). */
function mockWindow() {
  return Object.assign(new EventTarget(), { CustomEvent, navigator: {} }) as unknown as Window & typeof globalThis & { qorex?: { native: QorexNative } };
}

async function main(): Promise<void> {
  const { testnet, chain } = loadConfig(repoRoot);
  const raw = JSON.parse(readFileSync(resolve(repoRoot, 'config/testnet.json'), 'utf8')) as { walletRun?: unknown };
  const run = checkWalletRun(raw.walletRun);
  const ledger = chain.ledger as Hex;
  if (!/^0x[0-9a-fA-F]{40}$/.test(ledger)) throw new Error('config/app.json has no SisirLedger address');
  const mnemonic = readMnemonic(accountsPath(process.env, repoRoot));
  const chainId = chain.nativeId;

  const win = mockWindow();
  createQorexMock({ mnemonic, accountIndex: run.accountIndex, profile: 'current', chainId: chainId as 'qorechain-diana', rest: testnet.rest, evmRpc: chain.evmRpc }).install(win);
  const qorex = win.qorex!.native;
  const native = (await qorex.getKey(chainId)).bech32Address;
  const evm = toEvmAddress(native) as Hex;

  const version = await resolveSignBytesVersion({ chainId, rest: testnet.rest });
  const project = actorFrom('project', await deriveUnifiedAccount(mnemonic, testnet.accounts.project), chainId, version);
  const keyless = await deriveUnifiedAccount(mnemonic, testnet.accounts.keyless);
  if ([project.cosmos, keyless.cosmos].includes(native)) throw new Error('the wallet account is a project account; pick another walletRun.accountIndex');
  const ctx: Ctx = {
    lane: restLane({ rest: testnet.rest, denom: testnet.denom, waitMs: testnet.waitSeconds * 1000, pollMs: testnet.pollSeconds * 1000 }),
    chainId,
    config: testnet,
    log: (l) => console.log(l),
  };
  const steps: { step: string; cosmos_tx: string; code: number; height?: number; shield?: string }[] = [];
  console.log(`wallet account ${native} (EVM form ${evm}), ${await ctx.lane.balance(native)} uqor`);

  if (needsFunds(await ctx.lane.balance(native), run.fundUqor)) {
    const msg = { typeUrl: '/cosmos.bank.v1beta1.MsgSend', value: { fromAddress: project.cosmos, toAddress: native, amount: [{ denom: testnet.denom, amount: run.fundUqor }] } };
    const rec = await send(ctx, project, [msg], 'send', false);
    steps.push({ step: `fund: the project account sends ${run.fundUqor} uqor (project script, not the wallet)`, cosmos_tx: rec.tx, code: 0, height: rec.height });
    console.log(`funded: ${rec.tx}`);
  }

  const pub = createPublicClient({ transport: http(chain.evmRpc) });
  const ready = () => pub.readContract({ address: ledger, abi: sisirLedgerAbi, functionName: 'isQuantumReady', args: [evm] });
  const readyBefore = await ready();
  const digest = await digestPath(resolve(repoRoot, testnet.ledger.defaultTarget));
  const args = [digest.reportHash, digest.sourceHash, digest.findings] as const;
  // As in the page: simulate only when the account has a key; otherwise QoreX registers it before it sends.
  if (readyBefore) await pub.simulateContract({ account: evm, address: ledger, abi: sisirLedgerAbi, functionName: 'anchor', args });
  const calldata = hexToBytes(encodeFunctionData({ abi: sisirLedgerAbi, functionName: 'anchor', args }));
  const out = await qorex.signAndBroadcast({ chainId, messages: [anchorCallMessage({ sender: native, ledger, calldata })], gasLimit: chain.anchor.nativeAnchorGas });
  const hash = out.txHash.replace(/^0x/i, '').toUpperCase();
  steps.push({ step: 'anchor: SisirLedger.anchor from the Native lane, one MsgCrossVMCall signed in the wallet', cosmos_tx: hash, code: out.code, ...(out.height !== undefined ? { height: out.height } : {}), shield: out.shield });
  console.log(`anchor: ${hash} code ${out.code}, ${out.shield}`);
  if (out.code !== 0) throw new Error(`the anchor transaction failed with code ${out.code}`);

  // Read the committed transaction back from the public REST endpoint, as a judge would.
  const tx = (await (await fetch(`${testnet.rest}/cosmos/tx/v1beta1/txs/${hash}`)).json()) as {
    tx_response?: { code?: number; height?: string };
    tx?: { body?: { messages?: { '@type'?: string }[]; extension_options?: { '@type'?: string }[] } };
  };
  const list = await pub.readContract({ address: ledger, abi: sisirLedgerAbi, functionName: 'latest', args: [20n] });
  const count = await pub.readContract({ address: ledger, abi: countAbi, functionName: 'anchorCount' });
  const at = findAnchor(list, evm, digest.reportHash);
  if (at < 0) throw new Error('the ledger has no anchor from the wallet account for this report');
  const entry = list[at]!;
  const record = {
    what: "The playground's Native anchor on the testnet: QoreX signAndBroadcast, one MsgCrossVMCall into SisirLedger.anchor, no EVM window",
    signer: '@qorechain/qorex-wallet-mock 0.1.0, profile current (what QoreX does today), not the QoreX extension',
    recorded_at: new Date().toISOString(),
    ledger,
    account: { native, evm, key_ready_before: readyBefore, key_ready_after: await ready() },
    target: testnet.ledger.defaultTarget,
    report: { reportHash: digest.reportHash, sourceHash: digest.sourceHash, findings: digest.findings, files: digest.files },
    steps,
    rest: {
      code: tx.tx_response?.code ?? null,
      height: tx.tx_response?.height ? Number(tx.tx_response.height) : null,
      messages: (tx.tx?.body?.messages ?? []).map((m) => m['@type']),
      extension_options: (tx.tx?.body?.extension_options ?? []).map((e) => e['@type']),
    },
    anchor: { id: Number(count) - 1 - at, account: entry.account, block: Number(entry.blockNumber), account_is_wallet: entry.account.toLowerCase() === evm.toLowerCase() },
  };
  if (record.rest.code !== 0 || !record.rest.messages.includes(CROSS_VM_CALL_TYPE_URL)) throw new Error(`REST does not show a successful MsgCrossVMCall for ${hash}`);
  writeFileSync(resolve(repoRoot, run.evidence), `${JSON.stringify(record, null, 2)}\n`);
  console.log(`anchor ${record.anchor.id} by ${entry.account} in block ${record.anchor.block}; REST code ${record.rest.code}, ${record.rest.extension_options.join(', ')}`);
}

main().catch((err: unknown) => {
  console.error(`wallet-run: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
