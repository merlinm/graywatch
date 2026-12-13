#!/usr/bin/env bash
# certbot deploy hook: copies a new certificate for Graywatch into deploy/certs,
# readable by the container's user (uid 1000). Graywatch takes it up within the
# hour, without a restart. Install once (it then runs on every renewal):
#   sudo ln -s "$PWD/deploy/certbot-hook.sh" /etc/letsencrypt/renewal-hooks/deploy/graywatch.sh
# and run it once by hand for the first copy:
#   sudo RENEWED_LINEAGE=/etc/letsencrypt/live/play.example.com deploy/certbot-hook.sh
# GRAYWATCH_CERT_NAME picks the certificate (default: the host in GRAYWATCH_PUBLIC_URL).
set -euo pipefail
dir="$(dirname "$(readlink -f "$0")")"
want=${GRAYWATCH_CERT_NAME:-$(grep -E '^GRAYWATCH_PUBLIC_URL=' "$dir/.env" | sed -E 's#^[^=]*=https?://([^:/]+).*#\1#')}
# certbot runs deploy hooks for every certificate it renews: only ours.
[ "$(basename "${RENEWED_LINEAGE:-}")" = "$want" ] || exit 0
install -d -m 755 "$dir/certs"
install -m 644 -o 1000 -g 1000 "$RENEWED_LINEAGE/fullchain.pem" "$dir/certs/fullchain.pem"
install -m 600 -o 1000 -g 1000 "$RENEWED_LINEAGE/privkey.pem" "$dir/certs/privkey.pem"
echo "copied the certificate for $want to $dir/certs"
