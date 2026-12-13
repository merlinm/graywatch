# Hosting Graywatch

One Compute Engine VM (Debian, with Docker) that already serves another site
on its one public IP, plus a Cloud SQL for PostgreSQL instance. Graywatch gets
a subdomain of its own; the reverse proxy already on the VM sends each request
to the right site by its hostname.

```
internet ─► :443 nginx ─┬─ www.your-domain      ─► the existing site (unchanged)
                        └─ play.your-domain     ─► 127.0.0.1:8090 Graywatch (Docker)
                                                     └─► Cloud SQL (its public IP)
```

`play.your-domain` stands for the address you choose throughout.

## 1. DNS

Add an **A record** for `play` pointing at the VM's external IP (the same IP the
domain already uses). If the domain's DNS is at Cloud DNS, that is Network
services > Cloud DNS > the zone > Add standard. Check with
`dig +short play.your-domain`.

## 2. Cloud SQL

1. **Database and user.** Cloud SQL > the instance > Databases > Create:
   `graywatch`. Users > Add user account: `graywatch`, with a strong password.
   Graywatch creates its own tables (schema `gw`) when it starts.
2. **Let the VM connect.** Simplest: the VM's external IP is on the
   instance's **authorized networks** (Connections > Networking), and
   `DATABASE_URL` names the instance's public IP. Or, instead, the Cloud SQL
   Auth Proxy, which signs in as the VM's service account:
   - Enable the **Cloud SQL Admin API** (APIs & Services > Library).
   - IAM: give the VM's service account (Compute Engine > the VM > Details >
     Service account) the role **Cloud SQL Client**.
   - The VM's **access scopes** must allow it: "Allow full access to all Cloud
     APIs", or Cloud SQL enabled. Changing scopes needs the VM stopped for a
     minute (Edit > Access scopes). Check from the VM:
     `curl -s -H 'Metadata-Flavor: Google' http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/scopes`
     should list `cloud-platform` or `sqlservice.admin`.
3. For the proxy only: note the instance's **Connection name** (Overview
   page), `project:region:instance`, for `CLOUDSQL_INSTANCE`.

Cloud SQL keeps automated backups; check they are on (the instance > Backups).
Everything Graywatch keeps, uploaded pictures included, is in that database.

## 3. Google sign-in

In the Google Cloud console, same project:

1. **OAuth consent screen** (APIs & Services > OAuth consent screen, or Google
   Auth Platform > Branding): app name Graywatch, your support email,
   audience **External**. While it is in **Testing**, only the test users you
   list can sign in (up to 100), which suits a first round of testers;
   publishing it later opens it to anyone (the scopes used, email and profile,
   need no Google review).
2. **Credentials > Create credentials > OAuth client ID**: type **Web
   application**; Authorized redirect URI:
   `https://play.your-domain/api/auth/google/callback`. Keep the client ID and
   secret for step 5.

`GRAYWATCH_ALLOWED_EMAILS` (step 5) is Graywatch's own guest list on top of
that: emails, or `@domain` for a whole domain. Leave it empty to let in anyone
Google lets through.

## 4. The code on the VM

```bash
sudo apt-get install -y git
git clone https://github.com/merlinm/graywatch.git ~/graywatch
```

A private repository needs a way in: a deploy key
(`ssh-keygen -t ed25519 -f ~/.ssh/graywatch`, add the `.pub` under the repo's
Settings > Deploy keys, read-only) and cloning with
`git@github.com:merlinm/graywatch.git`.

The user that runs `deploy.sh` must be able to use Docker
(`sudo usermod -aG docker $USER`, then sign in again).

## 5. Settings

```bash
cd ~/graywatch
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
nano deploy/.env
```

Fill in `GRAYWATCH_PUBLIC_URL`, `CLOUDSQL_INSTANCE`, `DATABASE_URL` (the
password from step 2, URL-encoded if it has `@ : / ? #`), the Google client ID
and secret, and the guest list. `GRAYWATCH_PORT` (default 8090) is the local
port nginx forwards to: pick one nothing else on the VM uses
(`sudo ss -ltnp` lists those in use).

## 6. Start it

```bash
./deploy/deploy.sh
```

It pulls, builds the image, starts Graywatch and the Cloud SQL proxy, and
waits until Graywatch answers on `127.0.0.1:8090/api/health`. The first build
takes a few minutes. If it does not come up, it prints the log; a database
error usually means step 2 (the proxy's own log:
`docker compose -f deploy/compose.yml logs cloudsql`).

## 7. nginx and HTTPS

`deploy/nginx-graywatch.conf` is the site. Put your address in it (twice) and
the port if it is not 8090:

```bash
sudo cp deploy/nginx-graywatch.conf /etc/nginx/sites-available/graywatch
sudo nano /etc/nginx/sites-available/graywatch
sudo ln -s /etc/nginx/sites-available/graywatch /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d play.your-domain
```

certbot adds the HTTPS part and the redirect from http, and renews by itself.
The existing site is not touched: nginx picks the site by its name.
Graywatch's sign-in cookie is marked Secure, so the site only works over
HTTPS.

If the existing site is served by Apache or Caddy rather than nginx, the
same three things are needed there: proxy the hostname to
`127.0.0.1:8090`, pass WebSocket upgrades on `/ws`, and allow request
bodies up to 25 MB.

## Without a reverse proxy: HTTPS on a port of its own

When ports 80 and 443 belong to another site and you would rather not put a
reverse proxy in front of it, Graywatch can serve HTTPS itself on another
port, e.g. `https://play.your-domain:8443`:

1. Get a certificate for the name with certbot, the way the other site's was
   (its renewal file, `/etc/letsencrypt/renewal/*.conf`, shows the method).
2. Hand it to Graywatch, now and on every renewal:
   ```bash
   sudo ln -s "$PWD/deploy/certbot-hook.sh" /etc/letsencrypt/renewal-hooks/deploy/graywatch.sh
   sudo RENEWED_LINEAGE=/etc/letsencrypt/live/play.your-domain deploy/certbot-hook.sh
   ```
3. In `deploy/.env`: `GRAYWATCH_LISTEN=0.0.0.0:8443`, the two
   `GRAYWATCH_TLS_*` lines, and the port in `GRAYWATCH_PUBLIC_URL` (and so in
   the Google client's redirect URI).
4. A VPC firewall rule letting TCP 8443 in to the VM.

## Updating

```bash
cd ~/graywatch && ./deploy/deploy.sh
```

It builds the new version first (a failed build leaves the site as it
was), then restarts Graywatch, which applies any new database migrations as
it starts. During the beta a deploy takes no backup; run
`./deploy/backup.sh` by hand first when you want one.

## Backups

`./deploy/backup.sh` (run by hand; deploys skip it during the beta) dumps the
`gw` schema to `deploy/backups/graywatch-<date>-<commit>.dump` with
`pg_dump` from the `postgres:18-alpine` image, checks the dump can be read,
and keeps the newest 30. In `deploy/.env`, `GRAYWATCH_BACKUPS_KEEP` changes
how many are kept and `GRAYWATCH_PG_IMAGE` the image (its `pg_dump` must be at
least the database's version). The dumps hold players' data, emails
included: they stay on the VM and out of git.

To restore one, stop Graywatch, put the schema back, and start it again:

```bash
docker compose -f deploy/compose.yml stop graywatch
```

```bash
docker run --rm -i --network host -e PGURL="postgres://USER:PASSWORD@HOST:5432/graywatch" postgres:18-alpine \
  sh -c 'psql -q "$PGURL" -c "SET client_min_messages = warning; DROP SCHEMA gw CASCADE" && pg_restore --no-owner -d "$PGURL"' < deploy/backups/FILE.dump
```

```bash
./deploy/deploy.sh
```

## Checklist

- `https://play.your-domain` shows "Sign in with Google", and no list of
  accounts to pick from (that is the development sign-in, which is off here).
- Signing in brings you back to the page you started from, an invite link
  included.
- A map opens and tokens move live in two browsers at once (the WebSocket
  through nginx).
