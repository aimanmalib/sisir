import { bytesToHex, stringToBytes, type Hex } from 'viem';

/**
 * Settings and the message format for `npm run seal-v2` (decision 0017), kept apart from seal-v2.ts so they can be
 * tested without a chain.
 */

/** Domain of the ML-DSA-87 part of a QoreSign message signature (message-signing-v1). */
export const MESSAGE_PREFIX = 'qorechain-msg-v1|';

/** The bytes ML-DSA-87 signs for `data` on `chainId`: `"qorechain-msg-v1|" + chainId + "|"` then the data, as hex. */
export function qoreSignMessage(chainId: string, data: string | Uint8Array): Hex {
  if (!/^[A-Za-z0-9._-]+$/.test(chainId)) throw new Error(`invalid chain id ${JSON.stringify(chainId)}`);
  const head = stringToBytes(`${MESSAGE_PREFIX}${chainId}|`);
  const body = typeof data === 'string' ? stringToBytes(data) : data;
  const out = new Uint8Array(head.length + body.length);
  out.set(head);
  out.set(body, head.length);
  return bytesToHex(out);
}

export interface SealV2Config {
  /** forge build output of SisirSealV2, from the repository root. */
  artifact: string;
  deployGas: number;
  /** The path whose report `run` seals, from the repository root. */
  target: string;
  /** Where deploy and run write their record, from the repository root. */
  evidence: string;
}

function fail(msg: string): never {
  throw new Error(`config/testnet.json sealV2: ${msg}`);
}

const inside = (p: unknown) => typeof p === 'string' && p !== '' && !p.startsWith('/') && !p.split('/').includes('..');

export function checkSealV2(raw: unknown): SealV2Config {
  const c = raw as SealV2Config | undefined;
  if (!c || typeof c !== 'object') fail('missing');
  if (!inside(c.artifact) || !c.artifact.endsWith('.json')) fail('artifact must name a forge build file inside the repository');
  if (!Number.isInteger(c.deployGas) || c.deployGas <= 0) fail('deployGas must be a positive whole number');
  if (!inside(c.target)) fail('target must be a path inside the repository');
  if (!inside(c.evidence) || !c.evidence.endsWith('.json')) fail('evidence must be a .json path inside the repository');
  return c;
}
