#!/usr/bin/env bash
# Makes a fresh Ubuntu 24.04 server RationMart's always-on production server (the Linux twin of
# server-setup.ps1). Run once as root (Hostinger's browser terminal, or ssh root@<server's IP>):
#
#   bash server-setup.sh --repo git@github.com:<account>/<repository>.git
#
# What it does (each step is safe to run again):
#   1. India time, the newest packages, security updates by themselves (a restart at 04:30 when one needs it)
#   2. swap (4 GB unless --swap-gb), so a busy build never runs out of memory
#   3. Docker (containers listen on this server only), Node.js 22, Cloudflare's tunnel (cloudflared),
#      Tailscale, rclone (optional backup copies), git
#   4. the user "ration" (in the docker group) that runs RationMart, and the code: a deploy key for
#      GitHub (it prints it and waits while you add it), then the production branch in /home/ration/ration
#   5. Tailscale's login (a link to open on your phone), with "ration" allowed to use Tailscale Serve
#   6. the firewall: web traffic in only (80, 443) and Tailscale; SSH only over Tailscale
#   7. systemd: RationMart starts on boot (ration-start), checks itself every 10 minutes (ration-watch),
#      backs up every night at 03:30 India time (ration-backup) and checks the laptop's AI every
#      3 minutes (ration-ai-check)
#
# Other uses:
#   bash server-setup.sh --pc-key "ssh-ed25519 AAAA... rationmart-backup"
#                         allow the owner's PC's backup key: it may only fetch backups
#                         (scripts/backup-serve.mjs), nothing else
#   bash server-setup.sh --remove        take the systemd units away (nothing else is changed)
#   bash server-setup.sh --dry-run       show every command without running it; files are written
#                                        under a scratch folder (--prefix <folder>) instead of /
# Options: --user <name> (ration), --dir <folder> (/home/<user>/ration), --branch <name> (production),
# --hostname <Tailscale name> (ration-server), --swap-gb <n> (4; 0 for none).
set -euo pipefail

USER_NAME=ration
APP_DIR=
REPO=
BRANCH=production
TS_NAME=ration-server
SWAP_GB=4
PC_KEY=
DRY=0
PREFIX=
REMOVE=0

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

usage() { sed -n '2,32p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }
while [ $# -gt 0 ]; do
  case "$1" in
    --user) USER_NAME=${2:?}; shift 2 ;;
    --dir) APP_DIR=${2:?}; shift 2 ;;
    --repo) REPO=${2:?}; shift 2 ;;
    --branch) BRANCH=${2:?}; shift 2 ;;
    --hostname) TS_NAME=${2:?}; shift 2 ;;
    --swap-gb) SWAP_GB=${2:?}; shift 2 ;;
    --pc-key) PC_KEY=${2:?}; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --prefix) PREFIX=${2:?}; shift 2 ;;
    --remove) REMOVE=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) echo "Unknown option $1 (see --help)" >&2; exit 2 ;;
  esac
done

[[ "$USER_NAME" =~ ^[a-z_][a-z0-9_-]{0,30}$ ]] || { echo "--user must be a Linux user name" >&2; exit 2; }
[[ "$SWAP_GB" =~ ^[0-9]+$ ]] || { echo "--swap-gb must be a number" >&2; exit 2; }
[[ "$TS_NAME" =~ ^[a-z0-9][a-z0-9-]{0,62}$ ]] || { echo "--hostname must be lowercase letters, digits and dashes" >&2; exit 2; }
[ -n "$APP_DIR" ] || APP_DIR=/home/$USER_NAME/ration
if [ "$DRY" = 1 ] && [ -z "$PREFIX" ]; then PREFIX=$(mktemp -d); fi
if [ "$DRY" = 0 ] && [ -n "$PREFIX" ]; then echo "--prefix is only for --dry-run" >&2; exit 2; fi

green() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
note() { printf '  %s\n' "$*"; }
# Every command that changes the server goes through run: --dry-run only prints it.
run() {
  if [ "$DRY" = 1 ]; then printf '+ %s\n' "$*"; else "$@"; fi
}
as_user() { run runuser -u "$USER_NAME" -- "$@"; }
# Writes stdin to a file (under PREFIX in a dry run) with a mode.
put() {
  local dest="$PREFIX$1" mode=$2
  mkdir -p "$(dirname "$dest")"
  cat >"$dest"
  chmod "$mode" "$dest"
  if [ "$DRY" = 1 ]; then printf '+ write %s\n' "$1"; fi
}
have() { command -v "$1" >/dev/null 2>&1; }

if [ "$DRY" = 0 ] && [ "$(id -u)" != 0 ]; then echo "Run this as root (sudo bash $0 ...)." >&2; exit 1; fi

UNITS=(ration-start.service ration-watch.service ration-watch.timer ration-backup.service ration-backup.timer ration-ai-check.service ration-ai-check.timer ration-docker-guard.service)

# ---------------------------------------------------------------------------
# --remove: the units only
# ---------------------------------------------------------------------------
if [ "$REMOVE" = 1 ]; then
  green "Taking RationMart's systemd units away"
  run systemctl disable --now ration-start.service ration-watch.timer ration-backup.timer ration-ai-check.timer ration-docker-guard.service || true
  for u in "${UNITS[@]}"; do run rm -f "$PREFIX/etc/systemd/system/$u"; done
  run systemctl daemon-reload
  note "Removed. Docker, Tailscale, the firewall and the code were left as they are."
  exit 0
fi

# ---------------------------------------------------------------------------
# --pc-key: the owner's PC may fetch backups, nothing else
# ---------------------------------------------------------------------------
allow_pc_key() {
  local key=$1 home auth line body
  if ! [[ "$key" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]{60,}(\ [A-Za-z0-9@._-]{1,60})?$ ]]; then
    echo "--pc-key must be the one line pc-backup.ps1 printed (ssh-ed25519 AAAA... rationmart-backup)." >&2
    exit 2
  fi
  body=$(printf '%s' "$key" | awk '{print $2}')
  home=$(getent passwd "$USER_NAME" | cut -d: -f6 || true)
  [ -n "$home" ] || home=/home/$USER_NAME
  auth="$PREFIX$home/.ssh/authorized_keys"
  line="command=\"/usr/bin/node $APP_DIR/scripts/backup-serve.mjs\",restrict $key"
  mkdir -p "$(dirname "$auth")"
  touch "$auth"
  # The same key again replaces its line (never two lines for one key).
  grep -vF "$body" "$auth" >"$auth.new" || true
  printf '%s\n' "$line" >>"$auth.new"
  mv "$auth.new" "$auth"
  chmod 700 "$(dirname "$auth")"
  chmod 600 "$auth"
  if [ "$DRY" = 0 ]; then chown -R "$USER_NAME:$USER_NAME" "$(dirname "$auth")"; else printf '+ write %s\n' "$home/.ssh/authorized_keys"; fi
  note "The owner's PC may now fetch backups over Tailscale (and nothing else with that key)."
}
if [ -n "$PC_KEY" ]; then
  green "Allowing the owner's PC to copy the backups"
  allow_pc_key "$PC_KEY"
  exit 0
fi

# ---------------------------------------------------------------------------
# 1. Time, packages, security updates
# ---------------------------------------------------------------------------
if [ -r /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  if [ "${ID:-}" != ubuntu ] || [ "${VERSION_ID:-}" != 24.04 ]; then
    note "This is ${PRETTY_NAME:-an unknown system}; the script is made for Ubuntu 24.04 and may need changes here."
  fi
fi
CODENAME=${VERSION_CODENAME:-noble}
export DEBIAN_FRONTEND=noninteractive

green "India time, the newest packages, security updates by themselves"
run timedatectl set-timezone Asia/Kolkata
run apt-get update -q
run apt-get -y -q upgrade
run apt-get install -y -q ca-certificates curl gnupg git ufw unattended-upgrades rclone jq iptables
put /etc/apt/apt.conf.d/20auto-upgrades 0644 <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
# Security updates install by themselves; when one needs a restart it happens at 04:30 India time,
# after the 03:30 backup, and RationMart starts again by itself.
put /etc/apt/apt.conf.d/52ration-unattended 0644 <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
EOF
run systemctl enable --now unattended-upgrades

# ---------------------------------------------------------------------------
# 2. Swap
# ---------------------------------------------------------------------------
green "Swap"
if [ "$SWAP_GB" = 0 ]; then
  note "No swap (--swap-gb 0)."
elif swapon --show=NAME --noheadings 2>/dev/null | grep -q .; then
  note "Swap is on already: $(swapon --show=NAME,SIZE --noheadings | tr '\n' ' ')"
else
  run fallocate -l "${SWAP_GB}G" /swapfile
  run chmod 600 /swapfile
  run mkswap /swapfile
  run swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab 2>/dev/null; then run sh -c 'echo "/swapfile none swap sw 0 0" >> /etc/fstab'; fi
fi
put /etc/sysctl.d/60-ration.conf 0644 <<'EOF'
# RationMart: use the swap only when memory is really short.
vm.swappiness = 10
EOF
run sysctl --system -q

# ---------------------------------------------------------------------------
# 3. Docker, Node.js 22, cloudflared, Tailscale
# ---------------------------------------------------------------------------
green "Docker"
if ! have docker; then
  run install -m 0755 -d /etc/apt/keyrings
  run sh -c 'curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc && chmod a+r /etc/apt/keyrings/docker.asc'
  echo "deb [arch=$(dpkg --print-architecture 2>/dev/null || echo amd64) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $CODENAME stable" | put /etc/apt/sources.list.d/docker.list 0644
  run apt-get update -q
  run apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  note "Docker is installed: $(docker --version 2>/dev/null || echo '?')"
fi
# Containers listen on this server only (127.0.0.1) unless told otherwise; logs do not fill the disk.
put /etc/docker/daemon.json 0644 <<'EOF'
{
  "ip": "127.0.0.1",
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "3" },
  "live-restore": false
}
EOF
run systemctl enable docker
run systemctl restart docker

green "Node.js 22"
if ! have node || ! node --version | grep -q '^v22\.'; then
  run sh -c 'curl -fsSL https://deb.nodesource.com/setup_22.x | bash -'
  run apt-get install -y -q nodejs
else
  note "Node.js is installed: $(node --version)"
fi

green "Cloudflare's tunnel (cloudflared)"
if ! have cloudflared; then
  run sh -c 'mkdir -p --mode=0755 /usr/share/keyrings && curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg'
  echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" | put /etc/apt/sources.list.d/cloudflared.list 0644
  run apt-get update -q
  run apt-get install -y -q cloudflared
else
  note "cloudflared is installed: $(cloudflared --version 2>/dev/null | head -1)"
fi

green "Tailscale"
if ! have tailscale; then
  run sh -c "curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/$CODENAME.noarmor.gpg -o /usr/share/keyrings/tailscale-archive-keyring.gpg"
  run sh -c "curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/$CODENAME.tailscale-keyring.list -o /etc/apt/sources.list.d/tailscale.list"
  run apt-get update -q
  run apt-get install -y -q tailscale
else
  note "Tailscale is installed: $(tailscale version 2>/dev/null | head -1)"
fi
run systemctl enable --now tailscaled

# ---------------------------------------------------------------------------
# 4. The user and the code
# ---------------------------------------------------------------------------
green "The user $USER_NAME, who runs RationMart"
if ! id -u "$USER_NAME" >/dev/null 2>&1; then
  run useradd --create-home --shell /bin/bash "$USER_NAME"
fi
run usermod -aG docker "$USER_NAME"
USER_HOME=$(getent passwd "$USER_NAME" | cut -d: -f6 || true)
[ -n "$USER_HOME" ] || USER_HOME=/home/$USER_NAME

green "The code ($BRANCH branch) in $APP_DIR"
if [ -d "$APP_DIR/.git" ]; then
  note "The code is there already (npm run prod -- update brings new releases)."
elif [ -z "$REPO" ]; then
  note "No --repo given: run this again with --repo <the repository's SSH address, from GitHub > Code > SSH>."
else
  deploy="$USER_HOME/.ssh/github-deploy"
  if [ ! -f "$PREFIX$deploy" ]; then
    as_user mkdir -p "$USER_HOME/.ssh"
    as_user ssh-keygen -q -t ed25519 -N "" -C "$TS_NAME deploy key" -f "$deploy"
  fi
  put "$USER_HOME/.ssh/config.ration" 0600 <<EOF
# RationMart: GitHub with this server's own read-only deploy key.
Host github.com
  IdentityFile $deploy
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
EOF
  if [ "$DRY" = 0 ]; then
    touch "$USER_HOME/.ssh/config"
    grep -q '^Include config.ration' "$USER_HOME/.ssh/config" || sed -i '1i Include config.ration' "$USER_HOME/.ssh/config"
    chown -R "$USER_NAME:$USER_NAME" "$USER_HOME/.ssh"
    chmod 700 "$USER_HOME/.ssh"
  fi
  if [ "$DRY" = 0 ] && ! runuser -u "$USER_NAME" -- git ls-remote "$REPO" "$BRANCH" >/dev/null 2>&1; then
    printf '\n  This server needs read access to the code. On github.com, open the repository > Settings >\n'
    printf '  Deploy keys > Add deploy key, title "%s", paste this line, leave "Allow write access" off, Add key:\n\n' "$TS_NAME"
    printf '    %s\n\n' "$(cat "$deploy.pub")"
    if [ -t 0 ]; then
      read -r -p "  Press Enter once the key is added (Ctrl+C to stop; running this again is safe): " _
    else
      note "Then run this command again."
      exit 1
    fi
  fi
  as_user git clone --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
if [ -f "$APP_DIR/package.json" ]; then
  note "Installing packages (a few minutes the first time)"
  run sh -c "cd '$APP_DIR' && runuser -u '$USER_NAME' -- npm install --no-audit --no-fund"
fi

# ---------------------------------------------------------------------------
# 5. Tailscale's login
# ---------------------------------------------------------------------------
green "Tailscale's login (your private network: Console 1, the backups to your PC, the laptop's AI)"
ts_up() { tailscale status --json 2>/dev/null | grep -q '"BackendState": *"Running"'; }
if [ "$DRY" = 1 ]; then
  run tailscale up --hostname "$TS_NAME"
elif ts_up; then
  note "Logged in: $(tailscale status --self --peers=false 2>/dev/null | head -1)"
else
  note "Open the link it shows on your phone and log in with the same account as your laptop."
  run tailscale up --hostname "$TS_NAME"
fi
# RationMart's own user puts Console 1 on the private network (Tailscale Serve) without sudo.
run tailscale set --operator="$USER_NAME"

# ---------------------------------------------------------------------------
# 6. The firewall
# ---------------------------------------------------------------------------
green "The firewall: web traffic in only, everything else over Tailscale"
run ufw --force default deny incoming
run ufw --force default allow outgoing
run ufw allow 80/tcp comment 'web'
run ufw allow 443/tcp comment 'web'
run ufw allow 41641/udp comment 'Tailscale direct connections'
run ufw allow in on tailscale0 comment 'Tailscale: your own devices'
# SSH: only over Tailscale once it works. While this very session came over the internet (not over
# Tailscale), SSH stays open (rate-limited) so you are not locked out: log in again over Tailscale
# (ssh root@<server's Tailscale name>) and run this again to close it.
# Where this session comes from: SSH's own note (sudo may drop it), else who's.
from=$(printf '%s' "${SSH_CONNECTION:-}" | awk '{print $1}')
[ -n "$from" ] || from=$(who -m 2>/dev/null | sed -n 's/.*(\([^)]*\)).*/\1/p' | head -1)
via_ts=0
case "$from" in 100.*) via_ts=1 ;; "" | :*) via_ts=1 ;; esac
if [ "$DRY" = 1 ] || { ts_up && [ "$via_ts" = 1 ]; }; then
  run ufw --force delete limit 22/tcp >/dev/null 2>&1 || true
  run ufw --force delete allow 22/tcp >/dev/null 2>&1 || true
  run ufw --force delete allow OpenSSH >/dev/null 2>&1 || true
  note "SSH only over Tailscale."
else
  run ufw limit 22/tcp comment 'SSH until Tailscale works'
  note "SSH stays open from the internet for now (rate-limited). Over Tailscale, run this script again to close it."
fi
run ufw --force enable

# Docker's ports go around ufw: closed to the internet by a unit of their own (docker-guard.sh).

# ---------------------------------------------------------------------------
# 7. systemd
# ---------------------------------------------------------------------------
green "RationMart starts on boot, checks itself every 10 minutes, backs up every night"
# The units and their scripts come from the code just cloned (this script may be a copy elsewhere).
src="$APP_DIR/infra/production/linux"
[ -d "$src/systemd" ] || src=$here
if [ ! -f "$APP_DIR/infra/production/linux/server-run.sh" ] && [ "$DRY" = 0 ]; then
  note "The code is not in $APP_DIR yet (--repo), so the units would have nothing to run: run this again with --repo."
  exit 1
fi
run chmod 755 "$APP_DIR/infra/production/linux/server-run.sh" "$APP_DIR/infra/production/linux/docker-guard.sh"
for u in "${UNITS[@]}"; do
  sed -e "s#@USER@#$USER_NAME#g" -e "s#@DIR@#$APP_DIR#g" "$src/systemd/$u" | put "/etc/systemd/system/$u" 0644
done
run systemctl daemon-reload
run systemctl enable ration-docker-guard.service ration-start.service ration-watch.timer ration-backup.timer ration-ai-check.timer
run systemctl start ration-docker-guard.service ration-watch.timer ration-backup.timer ration-ai-check.timer

green "Done"
cat <<EOF
  ration-start      at every boot (starts production once its settings are in place)
  ration-watch      every 10 minutes: restarts what is down (not if stopped on purpose)
  ration-backup     every night at 03:30 India time (the newest 14 kept here; your PC copies them)
  ration-ai-check   every 3 minutes: hides the customers' AI buttons while your laptop's AI does not answer
  Their logs: $APP_DIR/infra/production/.logs/server.log, and journalctl -u ration-start (or -watch, -backup)

Still to do (infra/production/README.md, "Moving production to the cloud server"):
  1. Copy production.env, .workdir/secrets.json and the newest backup from the laptop.
  2. As $USER_NAME (su - $USER_NAME; cd $APP_DIR): npm run prod -- cloudflare-setup --name rationmart-server --replace-dns
  3. npm run prod -- start, then npm run prod -- restore <the backup>
  4. On your PC: infra\\production\\pc-backup.ps1 setup, then here: bash $0 --pc-key "<the line it prints>"
EOF
if [ "$DRY" = 1 ]; then note "Dry run: nothing was changed. The files it would write are under $PREFIX."; fi
