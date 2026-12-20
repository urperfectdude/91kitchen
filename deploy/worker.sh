#!/usr/bin/env bash
# Deploy worker. Runs on the Droplet every two minutes from a systemd timer.
# It asks GitHub for the newest commit on main that passed CI and, if that isn't running yet,
# downloads the image CI built, starts it and checks it. If the check fails, the previous release comes back.
# It only makes outbound HTTPS requests, so the firewall needs no opening for GitHub.
set -euo pipefail

main() {
  cd "$(dirname "$(readlink -f "$0")")/.."
  local state=.deploy repo sha live bad
  mkdir -p "$state"
  exec 9>"$state/lock"; flock -n 9 || exit 0

  repo=$(git remote get-url origin | sed -E 's#^(https://github.com/|git@github.com:)##; s#\.git$##')
  sha=$(curl -fsS --max-time 20 "https://api.github.com/repos/$repo/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1" | jq -r '.workflow_runs[0].head_sha // empty')
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "No commit on main has passed CI yet"; exit 0; }
  live=$(cat "$state/live" 2>/dev/null || true)
  bad=$(cat "$state/bad" 2>/dev/null || true)
  if [ "$sha" = "$live" ] || [ "$sha" = "$bad" ]; then exit 0; fi

  echo "Deploying $sha (running: ${live:-nothing})"
  git fetch --quiet origin main
  git merge-base --is-ancestor "$sha" origin/main || { echo "$sha is not on main"; exit 1; }
  git checkout --quiet --detach "$sha"
  export COMMIT=$sha
  docker compose pull --quiet app || { echo "Could not download $sha. Trying again in two minutes."; exit 1; }
  if release "$sha"; then
    echo "$sha" > "$state/live"
    docker image ls "ghcr.io/$repo" --format '{{.Repository}}:{{.Tag}}' | grep -vE ":($sha|${live:-none})$" | xargs -r docker image rm >/dev/null || true
    echo "Live: $sha"
    return
  fi

  echo "Release $sha failed"
  docker compose logs --tail 50 app || true
  echo "$sha" > "$state/bad" # don't retry the same commit forever; delete this file to try again
  if [ -n "$live" ]; then
    git checkout --quiet --detach "$live"
    COMMIT=$live docker compose up -d --no-build && healthy "$live" && echo "Back on $live"
  fi
  exit 1
}

release() {
  export COMMIT=$1
  docker compose up -d --no-build --remove-orphans && healthy "$1"
}

healthy() {
  local port; port=$(docker compose port app 8080) || return 1
  for _ in $(seq 30); do
    if curl -fsS --max-time 3 "http://$port/api/health" 2>/dev/null | jq -e --arg c "$1" '.ok and .commit == $c' >/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

main "$@"; exit # read fully before running, because a deploy replaces this file
