#!/usr/bin/env bash
# Docker publishes container ports with its own firewall rules, which go around ufw. RATION's
# containers already listen on this server only (server-setup.sh sets Docker's default address to
# 127.0.0.1); this is the second lock: new connections that come in on the internet-facing network
# card are dropped before they reach any container (Docker's DOCKER-USER chain, kept across Docker
# restarts by ration-docker-guard.service). Containers still reach the internet, and answers come back.
set -euo pipefail

ext=$(ip -o route show default 2>/dev/null | awk '{print $5; exit}')
if [ -z "$ext" ]; then
  echo "No default network card found; nothing to guard."
  exit 0
fi
iptables -N DOCKER-USER 2>/dev/null || true
rule=(-i "$ext" -m conntrack --ctstate NEW -j DROP)
if ! iptables -C DOCKER-USER "${rule[@]}" 2>/dev/null; then
  iptables -I DOCKER-USER "${rule[@]}"
fi
echo "Docker's ports are closed to $ext (the internet)."
