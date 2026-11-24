#!/usr/bin/env bash
# One night of the AI workshop on the PC, in Ubuntu (WSL); overnight.ps1 starts it from Windows.
#   bash /mnt/d/r/ai/overnight.sh [HH:MM]     stop starting new work at that time (default 06:30)
# 1. The analytics snapshot (waits for the off-peak window, 01:00 by default), when a connection is set
#    in ~/ration-ai/analytics.env (RATION_ANALYTICS_DSN=..., or RATION_ANALYTICS_PSQL=<a psql command>; and optionally
#    RATION_EXCLUDE_ORDERS=<file of Console 2's own and pushed order ids>).
# 2. The workshop on the real data (models, backtests, champions, drift, outcomes, scorecard).
# 3. The large twin (three years; built over several nights), then the workshop on it.
# Everything carries on the next night where it stopped. The morning report: ~/ration-ai/reports/<date>/.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
HOME_AI="${RATION_AI_HOME:-$HOME/ration-ai}"
PY="$HOME_AI/venv/bin/python"
UNTIL="${1:-06:30}"
[ -x "$PY" ] || { echo "Run ai/setup.sh first."; exit 1; }
cd "$HERE/.."
mkdir -p "$HOME_AI/logs"
LOG="$HOME_AI/logs/night-$(date +%Y%m%d-%H%M).log"
exec > >(tee -a "$LOG") 2>&1
echo "AI workshop night $(date), until $UNTIL. Log: $LOG"

if [ -f "$HOME_AI/analytics.env" ]; then
  # shellcheck disable=SC1091
  set -a; source "$HOME_AI/analytics.env"; set +a
  START="${RATION_ANALYTICS_WINDOW:-01:00-05:30}"; START="${START%-*}"
  NOW=$(date +%s); AT=$(date -d "$START" +%s)
  if [ "$NOW" -lt "$AT" ] && [ $((AT - NOW)) -lt 14400 ]; then echo "Waiting for the snapshot window ($START)..."; sleep $((AT - NOW)); fi
  ARGS=(); [ -n "${RATION_ANALYTICS_PSQL:-}" ] && ARGS+=(--psql "$RATION_ANALYTICS_PSQL")
  [ -n "${RATION_EXCLUDE_ORDERS:-}" ] && ARGS+=(--exclude-orders "$RATION_EXCLUDE_ORDERS")
  [ -n "${RATION_ANALYTICS_WINDOW:-}" ] && ARGS+=(--window "$RATION_ANALYTICS_WINDOW")
  "$PY" -m ai.analytics.snapshot "${ARGS[@]}" && "$PY" -m ai.workshop.nightly --source analytics --until "$UNTIL"
else
  echo "No ~/ration-ai/analytics.env: no snapshot of the live data tonight (ai/README.md, One-time steps)."
fi

"$PY" -m ai.twin.run --size large --until "$UNTIL" --quiet && \
  [ -f "$HOME_AI/twin/large-seed1/truths.json" ] && "$PY" -m ai.workshop.nightly --source twin:large --until "$UNTIL"
"$PY" -m ai.workshop.nightly --status
echo "Night finished $(date)."
