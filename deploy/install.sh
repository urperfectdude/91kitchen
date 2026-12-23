#!/usr/bin/env bash
# Sets up an Ubuntu Droplet, fresh or already running Apache. Safe to run again.
#   git clone https://github.com/urperfectdude/91kitchen.git /opt/91kitchen
#   sudo /opt/91kitchen/deploy/install.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run this with sudo"; exit 1; }
cd "$(dirname "$(readlink -f "$0")")/.."
root=$PWD

export NEEDRESTART_MODE=l # never restart other services on a shared server
apt-get update -q
apt-get install -yq git curl jq ca-certificates
command -v docker >/dev/null || apt-get install -yq --no-install-recommends docker.io docker-compose-v2
docker compose version >/dev/null

if [ ! -f .env ]; then
  install -m 600 .env.example .env
  # Something already on port 80? Then leave it there and put the app behind it.
  if [ -n "$(ss -Hltn 'sport = :80')" ]; then
    command -v apache2ctl >/dev/null || { rm .env; echo "Port 80 is in use, and not by Apache. Nothing was changed."; ss -ltnp 'sport = :80'; exit 1; }
    port=8091; while [ -n "$(ss -Hltn "sport = :$port")" ]; do port=$((port + 1)); done
    sed -i "s/^COMPOSE_PROFILES=.*/COMPOSE_PROFILES=/; s/^HEALTH_PORT=.*/HEALTH_PORT=$port/" .env
    echo "Apache is already running, so 91kitchen will sit behind it on port $port."
  fi
fi
if ! grep -qE '^SITE_URL=https?://.+' .env || ! grep -qE '^ADMIN_URL=https?://.+' .env; then
  echo "Now fill in $root/.env (SITE_URL and ADMIN_URL are required), then run this again."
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
echo "Deploying the first release. This takes a minute."
systemctl start 91kitchen-deploy.service || { journalctl -u 91kitchen-deploy -n 60 --no-pager; exit 1; }
journalctl -u 91kitchen-deploy -n 5 --no-pager

if grep -q '^COMPOSE_PROFILES=$' .env; then
  host_of() { sed -nE "s#^$1=https?://([^/:]+).*#\1#p" .env; }
  host=$(host_of SITE_URL) admin=$(host_of ADMIN_URL) chef=$(host_of CHEF_URL)
  deploy/apache.sh "$host" "$(sed -n 's/^HEALTH_PORT=//p' .env)" "$admin" "$chef"
  echo "Last step, once these names point here, for https: certbot --apache --cert-name $host -d $host -d $admin${chef:+ -d $chef}"
  echo "To add a name later: certbot certonly --apache --cert-name $host --expand -d … (every name), then run deploy/apache.sh again."
fi
