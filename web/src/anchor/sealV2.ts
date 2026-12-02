import { toEvmAddress } from '@qorechain/evm/window';
import { qorexSignAndBroadcast, type QorexNativeProvider } from '@qorechain/qorex-types';
import { encodeFunctionData, hexToBytes, bytesToHex, type PublicClient } from 'viem';
import { anchorCallMessage } from './anchorCall.js';
import { sisirSealV2Abi } from './abi.js';

/** ML-DSA-87 signature length (FIPS 204). */
export const SIGNATURE_LENGTH = 4627;

/**
 * What `signArbitrary` answers (QoreSign message-signing-v1). QoreX's published types still describe the method as
 * refused ("not yet supported"); builds that sign return this shape, with the ML-DSA-87 part in `pq`.
 */
export interface QoreSignMessageSignature {
  signatureType: string;
  classical: { keyType: string; publicKey: string; signature: string };
  pq?: { algorithmId: number; signature: string };
}

type ArbitrarySigner = {
  signArbitrary(chainId: string, signer: string, data: string | Uint8Array): Promise<QoreSignMessageSignature>;
};

/** The report a seal commits to (the playground's ReportDigest has these fields). */
export interface SealDigest {
  reportHash: `0x${string}`;
  sourceHash: `0x${string}`;
  findings: number;
}

/** Where to seal: the Native chain id QoreX signs for, and the gas of the `MsgCrossVMCall` (config/app.json). */
export interface SealTarget {
  seal: `0x${string}`;
  chainId: string;
  gasLimit: number;
}

/** Why sealing stopped before anything was sent. */
export class SealError extends Error {
  constructor(
    readonly kind: 'noKey' | 'cannotSign' | 'noPqSignature',
    message: string,
  ) {
    super(message);
    this.name = 'SealError';
  }
}

export interface SealResult {
  txHash: string;
  code: number;
  height?: number;
  shield: string;
  /** The 0x account SisirSealV2 records. */
  account: `0x${string}`;
  /** The text QoreX signed: "0x" + keccak256 of the seal payload. */
  data: string;
  /** The nonce the signature carries. */
  nonce: bigint;
  /** The ML-DSA-87 signature QoreX returned, as sent to the contract. */
  signature: `0x${string}`;
}

/** The ML-DSA-87 part of a QoreSign message signature, as bytes for `anchorSigned`. */
export function pqSignatureBytes(sig: QoreSignMessageSignature): `0x${string}` {
  if (!sig.pq || typeof sig.pq.signature !== 'string') throw new SealError('noPqSignature', 'the wallet answered without an ML-DSA-87 signature');
  const bin = atob(sig.pq.signature);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (bytes.length !== SIGNATURE_LENGTH) throw new SealError('noPqSignature', `the ML-DSA-87 signature is ${bytes.length} bytes, not ${SIGNATURE_LENGTH}`);
  return bytesToHex(bytes);
}

/**
 * "Sign and seal with QoreX" (decision 0017). The account signs the seal's `data` with `signArbitrary`, so QoreX's
 * ML-DSA-87 key signs `"qorechain-msg-v1|" + chainId + "|" + data` (QoreSign message-signing-v1). No config or page imports, so
 * scripts/testnet runs the same code against the testnet. The call is then
 * simulated, which runs pqcKeyStatus and pqcVerify on chain before the wallet is asked to send, and sent as one
 * `MsgCrossVMCall` into SisirSealV2.anchorSigned, hybrid-signed by QoreX like the Native anchor.
 */
export async function sealFromNative(
  native: QorexNativeProvider,
  client: Pick<PublicClient, 'readContract' | 'simulateContract'>,
  { seal, chainId, gasLimit }: SealTarget,
  digest: SealDigest,
): Promise<SealResult> {
  await native.enable(chainId);
  const { bech32Address } = await native.getKey(chainId);
  const account = toEvmAddress(bech32Address) as `0x${string}`;
  const ready = await client.readContract({ address: seal, abi: sisirSealV2Abi, functionName: 'isQuantumReady', args: [account] });
  if (!ready) throw new SealError('noKey', `${account} has no registered ML-DSA-87 key with a proof of possession`);
  const args = [account, digest.reportHash, digest.sourceHash, digest.findings] as const;
  const [data, nonce] = await Promise.all([
    client.readContract({ address: seal, abi: sisirSealV2Abi, functionName: 'sealData', args }),
    client.readContract({ address: seal, abi: sisirSealV2Abi, functionName: 'nonces', args: [account] }),
  ]);
  const signer = native as unknown as ArbitrarySigner;
  if (typeof signer.signArbitrary !== 'function') throw new SealError('cannotSign', 'this QoreX build has no signArbitrary');
  const signature = pqSignatureBytes(await signer.signArbitrary(chainId, bech32Address, data));
  const call = [digest.reportHash, digest.sourceHash, digest.findings, signature] as const;
  await client.simulateContract({ account, address: seal, abi: sisirSealV2Abi, functionName: 'anchorSigned', args: call });
  const calldata = hexToBytes(encodeFunctionData({ abi: sisirSealV2Abi, functionName: 'anchorSigned', args: call }));
  const out = await qorexSignAndBroadcast(
    { chainId, messages: [anchorCallMessage({ sender: bech32Address, ledger: seal, calldata })], gasLimit },
    { native },
  );
  return {
    txHash: out.txHash,
    code: out.code,
    ...(out.height !== undefined ? { height: out.height } : {}),
    shield: out.shield,
    account,
    data,
    nonce,
    signature,
  };
}
