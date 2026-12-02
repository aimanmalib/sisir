// Writes the last good copy of the three on-chain lists (decision 0019) to the file named in argv[2], atomically, and
// only when all three reads succeed. Run by deploy/pantau.sh: web/node_modules/.bin/vite-node scripts/chain-snapshot.ts <out>
import { renameSync, writeFileSync } from 'node:fs';
import { createPublicClient, http } from 'viem';
import { sisirLedgerAbi, sisirSealAbi } from '../src/anchor/abi.js';
import { toJson, type Snapshot } from '../src/anchor/snapshot.js';
import { config } from '../src/config.js';

const out = process.argv[2];
if (!out) throw new Error('usage: chain-snapshot.ts <out.json>');
const client = createPublicClient({ transport: http(config.chain.evmRpc, { timeout: 20_000, retryCount: 2 }) });
const limit = [BigInt(config.anchor.recentLimit)] as const;
const c = config.contracts;
const [ledger, seal, sealV2] = await Promise.all([
  client.readContract({ address: c.sisirLedger as `0x${string}`, abi: sisirLedgerAbi, functionName: 'latest', args: limit }),
  client.readContract({ address: c.sisirSeal as `0x${string}`, abi: sisirSealAbi, functionName: 'latest', args: limit }),
  client.readContract({ address: c.sisirSealV2 as `0x${string}`, abi: sisirSealAbi, functionName: 'latest', args: limit }),
]);
const snap: Snapshot = { at: new Date().toISOString(), lists: { ledger: [...ledger], seal: [...seal], sealV2: [...sealV2] } };
writeFileSync(`${out}.tmp`, toJson(snap) + '\n', { mode: 0o644 });
renameSync(`${out}.tmp`, out);
console.log(`snapshot ${snap.at}: ledger ${ledger.length}, seal ${seal.length}, sealV2 ${sealV2.length}`);
