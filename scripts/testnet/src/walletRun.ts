/**
 * Settings and checks for `npm run wallet-run` (decision 0015): the playground's Native anchor, signed by the QoreX
 * wallet mock on its own account of the shared testnet phrase. Kept apart from wallet-run.ts so they can be tested
 * without a chain.
 */

export interface WalletRunConfig {
  /** The mock's account index on the shared phrase. Its address differs from the project accounts at the same index. */
  accountIndex: number;
  /** Top the wallet account up to this many uqor from the project account when it holds less than half of it. */
  fundUqor: string;
  /** Where the run writes its record, from the repository root. */
  evidence: string;
}

function fail(msg: string): never {
  throw new Error(`config/testnet.json walletRun: ${msg}`);
}

export function checkWalletRun(raw: unknown): WalletRunConfig {
  const w = raw as WalletRunConfig | undefined;
  if (!w || typeof w !== 'object') fail('missing');
  if (!Number.isInteger(w.accountIndex) || w.accountIndex < 0) fail('accountIndex must be an account index');
  if (typeof w.fundUqor !== 'string' || !/^[1-9]\d*$/.test(w.fundUqor)) fail('fundUqor must be a whole number string');
  if (typeof w.evidence !== 'string' || !w.evidence.endsWith('.json') || w.evidence.startsWith('/') || w.evidence.includes('..'))
    fail('evidence must be a .json path inside the repository');
  return w;
}

/** True when the wallet account needs gas money: it holds less than half of what one top-up sends. */
export function needsFunds(balance: bigint, fundUqor: string): boolean {
  return balance * 2n < BigInt(fundUqor);
}

export interface LedgerEntry {
  account: string;
  reportHash: string;
}

/** The newest ledger entry for this account and report, in the newest-first list `latest` returns, or -1. */
export function findAnchor(newestFirst: readonly LedgerEntry[], account: string, reportHash: string): number {
  return newestFirst.findIndex((e) => e.account.toLowerCase() === account.toLowerCase() && e.reportHash.toLowerCase() === reportHash.toLowerCase());
}
