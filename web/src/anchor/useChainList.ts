import { useQuery } from '@tanstack/react-query';
import { useReadContract } from 'wagmi';
import { config } from '../config.js';
import { appChainId } from '../wagmi.js';
import { sisirLedgerAbi, sisirSealAbi } from './abi.js';
import { fromJson, type SnapshotKind } from './snapshot.js';

type LedgerList = readonly { account: string; reportHash: string; sourceHash: string; findings: number; blockNumber: bigint; timestamp: bigint }[];
type SealList = readonly { account: string; reportHash: string; sourceHash: string; findings: number; nonce: bigint; blockNumber: bigint; timestamp: bigint }[];

/** Reads the site's last good copy (decision 0019). */
async function readSnapshot(): Promise<ReturnType<typeof fromJson>> {
  const res = await fetch(config.anchor.snapshot.path, { cache: 'no-store' });
  if (!res.ok) throw new Error(`snapshot ${res.status}`);
  return fromJson(await res.text());
}

/**
 * A `latest` list read live from the public EVM RPC. When that read fails, the last good copy the host saved is used
 * instead and `savedAt` says when it was read; only when both fail is `isError` true.
 */
function useList<T>(address: `0x${string}` | null, kind: SnapshotKind, abi: typeof sisirLedgerAbi | typeof sisirSealAbi) {
  const live = useReadContract({
    address: address ?? undefined,
    abi,
    functionName: 'latest',
    args: [BigInt(config.anchor.recentLimit)],
    chainId: appChainId,
    query: { enabled: address !== null, retry: 1 },
  });
  const saved = useQuery({ queryKey: ['chain-snapshot'], queryFn: readSnapshot, enabled: live.isError, retry: 0, staleTime: 60_000 });
  if (!live.isError) return { data: live.data as T | undefined, isPending: live.isPending, isError: false, savedAt: undefined };
  const list = saved.data?.lists[kind] as T | undefined;
  if (list) return { data: list, isPending: false, isError: false, savedAt: saved.data?.at };
  return { data: undefined, isPending: saved.isPending, isError: saved.isError || saved.isSuccess, savedAt: undefined };
}

export const useLedgerList = (address: `0x${string}` | null) => useList<LedgerList>(address, 'ledger', sisirLedgerAbi);
export const useSealList = (address: `0x${string}` | null, kind: 'seal' | 'sealV2') => useList<SealList>(address, kind, sisirSealAbi);
