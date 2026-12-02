# 0019. The panels fall back to a last good copy of the chain lists, kept by the host

- Status: accepted
- Date: 2026-12-02

## Context

Judging runs from 6 to 15 December, and judges open the playground without a wallet. "Recent anchors" and the two
signed-report lists are read from the public testnet EVM RPC in the browser. If that RPC is down during a judge's visit,
the panels show an error and the on-chain record looks missing, though nothing is wrong with the contracts.

## Decision

- `deploy/uptime.sh`, already run by cron every 15 minutes until the judging ends, also reads the three `latest` lists
  (`web/scripts/chain-snapshot.ts`, the page's own ABI and config) and writes `SISIR_DATA_DIR/chain.json` atomically,
  only when all three reads succeed. Big integers are written as `{"$big": "…"}` (`web/src/anchor/snapshot.ts`).
- The container mounts that folder read-only; nginx serves `/data/chain.json` with `Cache-Control: no-cache`.
- The panels read live first. When the live read fails, they read the copy and say so: "The live chain read failed just
  now. This is the copy saved at <time> UTC." Only when both fail do they show the old error line
  (`web/src/anchor/useChainList.ts`).
- A failed chain read counts as a failed check in `uptime.sh`: two in a row send one alert through `notify.sh`, and the
  first success one recovery line. The alert text says that a chain-read failure alone needs no undo.
- `SNAPSHOT_NODE` in `deploy/hos.env` names node 22, because cron's PATH has an older node.

## Consequences

- With the RPC down, judges still see the anchors and seals, up to 15 minutes old, with their time.
- The live path is unchanged; the copy is never shown while the live read works. The e2e suite blocks the RPC and
  checks the copy and its label.
- Writing a new anchor or seal still needs the RPC and the judge's wallet.

## How to undo

Remove `SISIR_DATA_DIR` from `deploy/hos.env`, the mount from `deploy/compose.yaml` and the `/data/chain.json` location
from `deploy/nginx/nginx.conf`; make `useList` in `web/src/anchor/useChainList.ts` return the live read only.
