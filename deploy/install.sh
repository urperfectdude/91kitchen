#!/usr/bin/env bash
# Sets up a fresh Ubuntu or Debian Droplet. Safe to run again.
#   git clone https://github.com/urperfectdude/91kitchen.git /opt/91kitchen
#   sudo /opt/91kitchen/deploy/install.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run this with sudo"; exit 1; }
cd "$(dirname "$(readlink -f "$0")")/.."
root=$PWD

apt-get update -q
apt-get install -yq git curl jq ca-certificates
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
docker compose version >/dev/null

if [ ! -f .env ]; then install -m 600 .env.example .env; fi
if ! grep -qE '^SITE_URL=https?://.+' .env; then
  echo "Now fill in $root/.env (SITE_URL is required), then run this again."
  exit 0
fi

cat > /etc/systemd/system/91kitchen-deploy.service <<UNIT
[Unit]
Description=Deploy the newest tested 91kitchen release
Wants=network-online.target
After=network-online.target docker.service
[Service]
Type=oneshot
ExecStart=$root/deploy/worker.sh
TimeoutStartSec=20min
UNIT
cat > /etc/systemd/system/91kitchen-deploy.timer <<UNIT
[Unit]
Description=Check for a new 91kitchen release every two minutes
[Timer]
OnBootSec=1min
OnUnitInactiveSec=2min
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now 91kitchen-deploy.timer
echo "Deploying the first release. This takes a few minutes."
systemctl start 91kitchen-deploy.service || { journalctl -u 91kitchen-deploy -n 60 --no-pager; exit 1; }
journalctl -u 91kitchen-deploy -n 5 --no-pager
