#!/usr/bin/env bash
# Health watch for the public demo (run from cron every 15 minutes until the judging ends).
# GET / and /healthz through the public URL. Two failures in a row = one alert through NOTIFY_CMD ("<text>" warn);
# the first success after that = one recovery line ("<text>" info). Nothing is sent while the state does not change.
# Host values come from deploy/hos.env (SISIR_DOMAIN, NOTIFY_CMD). State: deploy/.uptime-state (not tracked).
# It also reads the three on-chain lists and saves the last good copy the panels fall back to (decision 0019): with
# SISIR_DATA_DIR set, web/scripts/chain-snapshot.ts writes SISIR_DATA_DIR/chain.json only when the read succeeds; a
# failed read counts as a failed check. SNAPSHOT_NODE names node 22 (cron's PATH has an older node).
# Overrides (tests): UPTIME_URL, UPTIME_STATE, UPTIME_NOTIFY, UPTIME_FAILS (failures before an alert, default 2),
# UPTIME_SNAPSHOT (shell command for the chain read; empty = skip).
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
# shellcheck disable=SC1091
[ -r "$ROOT/deploy/hos.env" ] && . "$ROOT/deploy/hos.env"
URL=${UPTIME_URL:-https://${SISIR_DOMAIN:-localhost}}
STATE=${UPTIME_STATE:-$ROOT/deploy/.uptime-state}
NOTIFY=${UPTIME_NOTIFY:-${NOTIFY_CMD:-}}
LIMIT=${UPTIME_FAILS:-2}

# State file: one line "<up|down> <failures in a row>".
prev=up; fails=0
[ -f "$STATE" ] && read -r prev fails < "$STATE"
[[ "${fails:-}" =~ ^[0-9]+$ ]] || fails=0
[ "$prev" = down ] || prev=up

send() { [ -n "$NOTIFY" ] && "$NOTIFY" "$1" "$2" >/dev/null 2>&1; return 0; }

bad=""
for p in / /healthz; do
  c=$(curl -s -o /dev/null -w '%{http_code}' -m 25 "$URL$p" || true)
  [ "${c:-000}" = 200 ] || bad="$bad $p=${c:-000}"
done
if [ -n "${UPTIME_SNAPSHOT+x}" ]; then
  SNAP=$UPTIME_SNAPSHOT
elif [ -n "${SISIR_DATA_DIR:-}" ]; then
  SNAP="cd '$ROOT/web' && '${SNAPSHOT_NODE:-node}' node_modules/vite-node/vite-node.mjs scripts/chain-snapshot.ts '$SISIR_DATA_DIR/chain.json'"
else
  SNAP=""
fi
if [ -n "$SNAP" ]; then
  timeout 120 bash -c "$SNAP" >/dev/null 2>&1 || bad="$bad chain-read=failed"
fi
ctr=missing
if command -v docker >/dev/null; then
  ctr=$(docker inspect -f '{{.State.Status}}/{{.State.Health.Status}}' sisir 2>/dev/null | head -1) || ctr=""
  [[ "$ctr" == */* ]] || ctr=missing
fi

if [ -z "$bad" ]; then
  [ "$prev" = down ] && send "Sisir playground ($URL) is back: the page, /healthz and the chain read answer (container $ctr). Nothing to do." info
  prev=up; fails=0
else
  fails=$((fails + 1))
  if [ "$fails" -ge "$LIMIT" ] && [ "$prev" = up ]; then
    send "Sisir playground ($URL) failed $fails health checks in a row:$bad (container $ctr). A failed page or /healthz means judges cannot open the playground: check the container log, undo the last deploy with deploy/deploy.sh --rollback. A failed chain-read alone means the testnet RPC is down: the panels show the last saved copy; nothing to undo." warn
    prev=down
  fi
fi

printf '%s %s\n' "$prev" "$fails" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
exit 0
