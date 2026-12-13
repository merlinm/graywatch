#!/usr/bin/env bash
# Dumps Graywatch's data (schema gw) to deploy/backups/, keeping the newest
# GRAYWATCH_BACKUPS_KEEP (default 30). deploy.sh runs it before every
# deploy; run it by hand any time: ./deploy/backup.sh
# Uses pg_dump from the postgres image named by GRAYWATCH_PG_IMAGE (default
# postgres:18-alpine); it must be at least the database server's version.
set -euo pipefail
cd "$(dirname "$0")/.."

env_value() { grep -E "^$1=" deploy/.env | tail -1 | cut -d= -f2- | sed -E "s/^[\"'](.*)[\"']\$/\1/" || true; }
url=$(env_value DATABASE_URL)
if [ -z "$url" ]; then
  echo "backup: DATABASE_URL is not set in deploy/.env" >&2
  exit 1
fi
image=$(env_value GRAYWATCH_PG_IMAGE)
image=${image:-postgres:18-alpine}
keep=$(env_value GRAYWATCH_BACKUPS_KEEP)
keep=${keep:-30}

# With the Cloud SQL Auth Proxy the database is reached on compose's network.
network=host
if grep -qE '^CLOUDSQL_INSTANCE=.+' deploy/.env; then network="${COMPOSE_PROJECT_NAME:-deploy}_default"; fi

mkdir -p deploy/backups
chmod 700 deploy/backups
name="graywatch-$(date -u +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD).dump"
tmp="deploy/backups/.$name.partial"
trap 'rm -f "$tmp"' EXIT
docker run --rm --network "$network" -e PGURL="$url" "$image" sh -c 'pg_dump --format=custom --schema=gw --no-owner "$PGURL"' >"$tmp"
# An empty or truncated dump fails here rather than passing for a backup.
docker run --rm -i "$image" pg_restore --list >/dev/null <"$tmp"
mv "$tmp" "deploy/backups/$name"
chmod 600 "deploy/backups/$name"
echo "backup: deploy/backups/$name ($(du -h "deploy/backups/$name" | cut -f1))"

ls -1t deploy/backups/graywatch-*.dump | tail -n +"$((keep + 1))" | xargs -r rm -f
