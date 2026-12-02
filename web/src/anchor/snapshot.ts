/**
 * The last good copy of the three on-chain lists (decision 0019). deploy/pantau.sh writes it on the host every 15
 * minutes, only after a successful read, and the site serves it at config.anchor.snapshot.path. The panels use it
 * when the live RPC read fails, with its time, instead of an error.
 */
export type SnapshotKind = 'ledger' | 'seal' | 'sealV2';

export interface Snapshot {
  /** ISO time of the read, UTC. */
  at: string;
  lists: Partial<Record<SnapshotKind, unknown[]>>;
}

/** JSON cannot hold bigint: they are written as {"$big": "123"}. */
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? { $big: v.toString() } : v), 1);
}

export function fromJson(text: string): Snapshot {
  const out = JSON.parse(text, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && typeof (v as { $big?: unknown }).$big === 'string'
      ? BigInt((v as { $big: string }).$big)
      : v,
  ) as Snapshot;
  if (typeof out?.at !== 'string' || typeof out.lists !== 'object' || out.lists === null) throw new Error('not a chain snapshot');
  return out;
}
