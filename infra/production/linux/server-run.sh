#!/usr/bin/env bash
# Called by the systemd units that server-setup.sh installs (the Linux twin of server-run.ps1). Runs one
# command on the systems that should be running (production, and the active system: scripts/systems.mjs).
# What it did goes to infra/production/.logs/server.log (and the journal: journalctl -u ration-start).
#   server-run.sh start    at boot: start them (always, even if stopped on purpose before)
#   server-run.sh watch    every 10 minutes: restart what is down, unless stopped on purpose
#   server-run.sh backup   every night: the database and photos (the owner's PC copies them, hourly)
set -uo pipefail

command=${1:-}
case "$command" in
  start | watch | backup) ;;
  *) echo "Use: server-run.sh start|watch|backup" >&2; exit 2 ;;
esac

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$here/../../.." && pwd)
logs="$repo/infra/production/.logs"
mkdir -p "$logs"
log="$logs/server.log"
note() { printf '%s [%s] %s\n' "$(date -Iseconds)" "$command" "$*" | tee -a "$log"; }

# Docker: wait up to 5 minutes for the engine after a boot. The 10-minute check leaves that to each
# system (a system stopped on purpose needs no Docker).
if [ "$command" != "watch" ]; then
  ready=0
  for _ in $(seq 1 60); do
    if docker info >/dev/null 2>&1; then ready=1; break; fi
    sleep 5
  done
  if [ "$ready" != 1 ]; then note "Docker did not start within 5 minutes"; exit 1; fi
fi

cd "$repo" || exit 1
note "systems $command"
node scripts/systems.mjs "$command" >>"$log" 2>&1
code=$?
note "finished with exit code $code"
exit "$code"
