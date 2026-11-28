import { toEvmAddress } from '@qorechain/evm/window';
import { getQorexNative, hasCapability, qorexSignAndBroadcast, type QorexNativeProvider } from '@qorechain/qorex-types';
import { encodeFunctionData, hexToBytes, type PublicClient } from 'viem';
import type { ReportDigest } from '@sisir/report';
import { config } from '../config.js';
import { anchorCallMessage } from './anchorCall.js';
import { sisirLedgerAbi } from './ledger.js';

/** QoreX's Native provider, when it can sign and send a Native transaction for the page. */
export function nativeSender(): QorexNativeProvider | null {
  const native = getQorexNative();
  return native && hasCapability(native, 'signAndBroadcast') ? native : null;
}

export interface NativeAnchorResult {
  txHash: string;
  code: number;
  height?: number;
  /** QoreX's reading of the committed transaction: `shielded` means the ML-DSA-87 layer is in it. */
  shield: string;
  /** The 0x form of the signing account: what SisirLedger records as `account`. */
  account: `0x${string}`;
}

/**
 * Anchor a report with one `MsgCrossVMCall` signed in QoreX (decision 0015). When the account already has a proven
 * ML-DSA-87 key, the call is simulated first, so a ledger refusal is explained before the wallet is asked. An account
 * with no key yet skips the simulation: QoreX registers the key in its own transaction before it sends this one.
 */
export async function anchorFromNative(
  native: QorexNativeProvider,
  client: Pick<PublicClient, 'readContract' | 'simulateContract'>,
  ledger: `0x${string}`,
  digest: ReportDigest,
): Promise<NativeAnchorResult> {
  const chainId = config.chain.nativeId;
  await native.enable(chainId);
  const { bech32Address } = await native.getKey(chainId);
  const account = toEvmAddress(bech32Address) as `0x${string}`;
  const args = [digest.reportHash, digest.sourceHash, digest.findings] as const;
  const ready = await client.readContract({ address: ledger, abi: sisirLedgerAbi, functionName: 'isQuantumReady', args: [account] });
  if (ready) await client.simulateContract({ account, address: ledger, abi: sisirLedgerAbi, functionName: 'anchor', args });
  const calldata = hexToBytes(encodeFunctionData({ abi: sisirLedgerAbi, functionName: 'anchor', args }));
  const out = await qorexSignAndBroadcast(
    { chainId, messages: [anchorCallMessage({ sender: bech32Address, ledger, calldata })], gasLimit: config.anchor.nativeAnchorGas },
    { native },
  );
  return { txHash: out.txHash, code: out.code, ...(out.height !== undefined ? { height: out.height } : {}), shield: out.shield, account };
}
