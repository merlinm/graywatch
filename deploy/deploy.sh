#!/usr/bin/env bash
# Pulls the latest main, rebuilds Graywatch and restarts it. Run on the server,
# from anywhere: ./deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f deploy/.env ]; then
  echo "deploy/.env is missing: copy deploy/.env.example and fill it in" >&2
  exit 1
fi

git pull --ff-only
# The Cloud SQL Auth Proxy runs only when CLOUDSQL_INSTANCE is set.
profile=()
if grep -qE '^CLOUDSQL_INSTANCE=.+' deploy/.env; then profile=(--profile proxy); fi
docker compose -f deploy/compose.yml "${profile[@]}" up -d --build --remove-orphans
docker image prune -f >/dev/null

# Wait for it to answer (it applies any new database migrations as it starts).
port=$(grep -E '^GRAYWATCH_PORT=' deploy/.env | cut -d= -f2)
port=${port:-8090}
for _ in $(seq 1 60); do
  if curl -fs "http://127.0.0.1:${port}/api/health" >/dev/null; then
    echo "Graywatch is up ($(git rev-parse --short HEAD))"
    exit 0
  fi
  sleep 2
done
echo "Graywatch did not come up; its log:" >&2
docker compose -f deploy/compose.yml logs --tail 40 graywatch >&2
exit 1
