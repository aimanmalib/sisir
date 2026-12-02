import { toEvmAddress } from '@qorechain/evm/window';
import { getQorexNative, qorexSignAndBroadcast, QorexIntegrationError, QOREX_NOT_INSTALLED_MESSAGE } from '@qorechain/qorex-types';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { usePublicClient, useWriteContract } from 'wagmi';
import type { ReportDigest } from '@sisir/report';
import { config } from '../config.js';
import { appChainId } from '../wagmi.js';
import { classifyAnchorError, type AnchorErrorKind } from './errors.js';
import { sisirLedgerAbi } from './ledger.js';
import { registerKeyFromNative, type KeySetupResult } from './keySetup.js';
import { anchorFromNative, nativeSender } from './nativeAnchor.js';
import { openWindowMessage } from './windowMessage.js';

export interface WindowReceipt {
  txHash: string;
  height?: number;
  /** QoreX's own reading of the committed transaction: `shielded` means the ML-DSA-87 layer is in it. */
  shield: string;
  /** The 0x form of the account the window opened for. */
  account: string;
}

export interface AnchorReceipt {
  txHash: string;
  /** Null when the wallet returned before the block. */
  blockNumber: bigint | null;
  reportHash: string;
  /** Native: one `MsgCrossVMCall` signed in QoreX (decision 0015). EVM: an EVM transaction inside an open window. */
  lane: AnchorLane;
  /** Native lane only: QoreX's reading of the committed transaction. */
  shield?: string;
  /** Native lane only: the 0x account the ledger recorded. */
  account?: string;
}

export type AnchorLane = 'native' | 'evm';

export type StepState<T> =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'done'; receipt: T }
  | { status: 'error'; kind: AnchorErrorKind; detail?: string };

/**
 * "Anchor this report". With a QoreX that can sign Native transactions, one hybrid-signed `MsgCrossVMCall` runs
 * the ledger call. Otherwise two transactions: the hybrid-signed window, then the ledger call on the EVM lane.
 */
export function useAnchor(digest: ReportDigest | null, ledger: `0x${string}` | null) {
  const [windowStep, setWindowStep] = useState<StepState<WindowReceipt>>({ status: 'idle' });
  const [anchorStep, setAnchorStep] = useState<StepState<AnchorReceipt>>({ status: 'idle' });
  const [keyStep, setKeyStep] = useState<StepState<KeySetupResult>>({ status: 'idle' });
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient({ chainId: appChainId });
  const queries = useQueryClient();
  // Read on every render: QoreX may inject its provider after the page has loaded. With no QoreX at all the page
  // shows the main route, the Native lane; the window route is only for a QoreX without signAndBroadcast.
  const lane: AnchorLane = nativeSender() || !getQorexNative() ? 'native' : 'evm';

  // A different report needs its own anchor; the window stays open for it.
  const reportHash = digest?.reportHash ?? null;
  useEffect(() => {
    setAnchorStep((s) => (s.status === 'done' && s.receipt.reportHash === reportHash ? s : { status: 'idle' }));
  }, [reportHash]);

  const openWindow = useCallback(async () => {
    if (!ledger) return;
    setWindowStep({ status: 'pending' });
    try {
      const native = getQorexNative();
      if (!native) throw new QorexIntegrationError('QOREX_NOT_INSTALLED', QOREX_NOT_INSTALLED_MESSAGE);
      const chainId = config.chain.nativeId;
      await native.enable(chainId);
      const { bech32Address } = await native.getKey(chainId);
      const message = openWindowMessage({ sender: bech32Address, target: ledger });
      const result = await qorexSignAndBroadcast({
        chainId,
        messages: [message],
        gasLimit: config.anchor.nativeGasLimit,
      });
      if (result.code !== 0) {
        setWindowStep({ status: 'error', kind: 'chainRefused', detail: `code ${result.code}, ${result.txHash}` });
        return;
      }
      setWindowStep({
        status: 'done',
        receipt: {
          txHash: result.txHash,
          ...(result.height !== undefined ? { height: result.height } : {}),
          shield: result.shield,
          account: toEvmAddress(bech32Address),
        },
      });
    } catch (error) {
      setWindowStep({ status: 'error', kind: classifyAnchorError(error) });
    }
  }, [ledger]);

  const anchorNative = useCallback(async () => {
    const native = nativeSender();
    if (!ledger || !digest || !client) return;
    if (!native) {
      setAnchorStep({ status: 'error', kind: 'notInstalled' });
      return;
    }
    setAnchorStep({ status: 'pending' });
    try {
      const out = await anchorFromNative(native, client, ledger, digest);
      if (out.code !== 0) {
        setAnchorStep({ status: 'error', kind: 'chainRefused', detail: `code ${out.code}, ${out.txHash}` });
        return;
      }
      setAnchorStep({
        status: 'done',
        receipt: {
          txHash: out.txHash,
          blockNumber: out.height !== undefined ? BigInt(out.height) : null,
          reportHash: digest.reportHash,
          lane: 'native',
          shield: out.shield,
          account: out.account,
        },
      });
      await queries.invalidateQueries();
    } catch (error) {
      setAnchorStep({ status: 'error', kind: classifyAnchorError(error) });
    }
  }, [client, digest, ledger, queries]);

  /** "Register my key" (decision 0018): a 1 uqor send to the account itself, so QoreX registers its ML-DSA-87 key first. */
  const registerKey = useCallback(async () => {
    const native = nativeSender();
    if (!native) {
      setKeyStep({ status: 'error', kind: 'notInstalled' });
      return;
    }
    setKeyStep({ status: 'pending' });
    try {
      const out = await registerKeyFromNative(native);
      if (out.code !== 0) {
        setKeyStep({ status: 'error', kind: 'chainRefused', detail: `code ${out.code}, ${out.txHash}` });
        return;
      }
      setKeyStep({ status: 'done', receipt: out });
      // The anchor step asked for the key; it is ready to try again.
      setAnchorStep((s) => (s.status === 'error' && s.kind === 'needKey' ? { status: 'idle' } : s));
    } catch (error) {
      setKeyStep({ status: 'error', kind: classifyAnchorError(error) });
    }
  }, []);

  const anchorEvm = useCallback(async () => {
    if (!ledger || !digest || !client) return;
    setAnchorStep({ status: 'pending' });
    try {
      const txHash = await writeContractAsync({
        address: ledger,
        abi: sisirLedgerAbi,
        functionName: 'anchor',
        args: [digest.reportHash, digest.sourceHash, digest.findings],
        chainId: appChainId,
        gas: BigInt(config.anchor.gasLimit),
      });
      const receipt = await client.waitForTransactionReceipt({ hash: txHash });
      if (receipt.status !== 'success') {
        setAnchorStep({ status: 'error', kind: 'chainRefused', detail: txHash });
        return;
      }
      setAnchorStep({ status: 'done', receipt: { txHash, blockNumber: receipt.blockNumber, reportHash: digest.reportHash, lane: 'evm' } });
      await queries.invalidateQueries();
    } catch (error) {
      setAnchorStep({ status: 'error', kind: classifyAnchorError(error) });
    }
  }, [client, digest, ledger, queries, writeContractAsync]);

  return { lane, windowStep, anchorStep, keyStep, openWindow, registerKey, anchor: lane === 'native' ? anchorNative : anchorEvm };
}
