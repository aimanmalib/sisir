import { classifyEvmWindowRejection } from '@qorechain/evm/window';
import { isQorexIntegrationError, isQorexUnsupportedMethodError } from '@qorechain/qorex-types';
import { KeyMissingError } from './keySetup.js';

/** Why a step failed, as the panel explains it. Each kind has a line in web/locales under `anchor.error`. */
export type AnchorErrorKind =
  | 'rejected'
  | 'notInstalled'
  | 'unsupported'
  | 'noKey'
  | 'noWindow'
  | 'exhausted'
  | 'notReady'
  | 'needKey'
  | 'reverted'
  | 'unfunded'
  | 'chainRefused'
  | 'failed';

/** The error and every `cause` below it: viem and wagmi wrap the wallet's answer. */
function chain(error: unknown): unknown[] {
  const out: unknown[] = [];
  let e: unknown = error;
  while (e !== undefined && e !== null && out.length < 8) {
    out.push(e);
    e = (e as { cause?: unknown }).cause;
  }
  return out;
}

function text(e: unknown): string {
  if (typeof e === 'string') return e;
  const o = e as { shortMessage?: unknown; message?: unknown; details?: unknown };
  return [o.shortMessage, o.message, o.details].filter((x) => typeof x === 'string').join(' ');
}

/** Sorts a wallet or chain refusal into one kind the panel can explain in either language. */
export function classifyAnchorError(error: unknown): AnchorErrorKind {
  const all = chain(error);
  for (const e of all) {
    if (e instanceof KeyMissingError) return 'needKey';
    const code = (e as { code?: unknown }).code;
    if (code === 4001 || code === 'ACTION_REJECTED' || /user rejected|rejected by the user|request rejected|signature rejected/i.test(text(e))) {
      return 'rejected';
    }
    if (isQorexIntegrationError(e) && e.code === 'QOREX_NOT_INSTALLED') return 'notInstalled';
    if (isQorexUnsupportedMethodError(e)) return 'unsupported';
  }
  const joined = all.map(text).join(' ');
  if (/NotQuantumReady/.test(joined)) return 'notReady';
  const window = classifyEvmWindowRejection(joined);
  if (window === 'no-pqc-key') return 'noKey';
  if (window === 'no-window') return 'noWindow';
  if (window === 'exhausted') return 'exhausted';
  if (/not yet supported/i.test(joined)) return 'unsupported';
  // QoreX 0.4.6 for a call it could not simulate, such as one from an account with no ML-DSA-87 key yet (decision 0018).
  if (/crossvm \d+\b[\s\S]*execution reverted|EVM contract execution failed/i.test(joined)) return 'reverted';
  if (/insufficient funds|account \S+ not found|does not exist on chain/i.test(joined)) return 'unfunded';
  return 'failed';
}
