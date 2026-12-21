/*
 * Starts the Graywatch server.
 *
 * Environment:
 *   DATABASE_URL           Postgres connection string (required)
 *   PORT                   HTTP port (default 8080)
 *   GRAYWATCH_STATIC_DIR   built client to serve at / (default: none)
 *   GRAYWATCH_DEV_SIGNIN   1: sign in by picking an account (testing only)
 *   GRAYWATCH_SEED         1: seed the demo table into an empty database
 *   GRAYWATCH_SECURE       1: Secure cookies (behind HTTPS)
 *   GRAYWATCH_PUBLIC_URL   where the site is reached, e.g. https://play.example.com
 *   GOOGLE_CLIENT_ID       Google sign-in: the OAuth client (both, or neither)
 *   GOOGLE_CLIENT_SECRET
 *   GRAYWATCH_ALLOWED_EMAILS  who may sign in with Google: emails or @domains; unset, anyone
 *   GRAYWATCH_TLS_CERT     serve HTTPS: the certificate chain (PEM file), and
 *   GRAYWATCH_TLS_KEY      its private key; a renewed one is taken up within the hour
 */

import { readFileSync, watchFile } from 'node:fs';
import pg from 'pg';
import { PICTURE_LIMITS } from './assets';
import { createGateway } from './gateway';
import { parseAllow, type GoogleOptions } from './google';
import { migrate } from './migrate';
import { convertOldFog } from './packScene';
import { refreshSheets } from './refresh';
import { seedDemo, topUpDemo } from './seed';

const env = process.env;
if (!env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

/*
 * Connections stay open: the database may be across a network (Cloud SQL),
 * where opening one costs several round trips and a TLS handshake, and the
 * pool would otherwise close each after ten idle seconds, between two moves.
 */
const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10, idleTimeoutMillis: 0, keepAlive: true });
/* An idle connection that drops (the proxy restarts, the network blips) leaves the pool; the next query opens another. */
pool.on('error', (err) => console.error('database connection lost:', err.message));

/* The database may still be starting (docker compose): try for a minute. */
for (let attempt = 1; ; attempt++) {
  try {
    await pool.query('SELECT 1');
    break;
  } catch (err) {
    if (attempt >= 30) throw err;
    console.log(`waiting for the database (${(err as Error).message})`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}

const applied = await migrate(pool);
if (applied.length) console.log(`applied ${applied.join(', ')}`);
/* Sheets stored before a change to the rules are derived afresh. */
const moved = await convertOldFog(pool);
if (moved) console.log(`moved ${moved} scene${moved === 1 ? "'s" : "s'"} fog into blocks`);
const refreshed = await refreshSheets(pool);
if (refreshed) console.log(`refreshed ${refreshed} character sheet${refreshed === 1 ? '' : 's'}`);
if (env.GRAYWATCH_SEED === '1') {
  if (await seedDemo(pool)) console.log('seeded the demo table');
  else for (const c of await topUpDemo(pool)) console.log(`demo: ${c}`);
}

const devSignIn = env.GRAYWATCH_DEV_SIGNIN === '1';
if (devSignIn) console.warn('development sign-in is ON: anyone who can reach this server can sign in as anyone');

let google: GoogleOptions | null = null;
if (env.GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_SECRET) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GRAYWATCH_PUBLIC_URL) {
    console.error('Google sign-in needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GRAYWATCH_PUBLIC_URL');
    process.exit(1);
  }
  const allow = parseAllow(env.GRAYWATCH_ALLOWED_EMAILS);
  google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, publicUrl: env.GRAYWATCH_PUBLIC_URL.replace(/\/+$/, ''), allow };
  console.log(`Google sign-in is on${allow.length ? ` for ${allow.length} allowed address(es)` : ' for anyone with a Google account'}`);
} else if (!devSignIn) console.warn('no sign-in is set up: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET');

/* The site admin's secret: entered once in the browser (at #/admin), it unlocks the admin menu. */
let adminToken: string | null = env.GRAYWATCH_ADMIN_TOKEN?.trim() || null;
if (adminToken && adminToken.length < 24) {
  console.error('GRAYWATCH_ADMIN_TOKEN is too short to be safe (at least 24 characters, e.g. from: openssl rand -hex 32): admin is off');
  adminToken = null;
} else if (adminToken) console.log('admin is on');

const certFile = env.GRAYWATCH_TLS_CERT;
const keyFile = env.GRAYWATCH_TLS_KEY;
if (!!certFile !== !!keyFile) {
  console.error('HTTPS needs both GRAYWATCH_TLS_CERT and GRAYWATCH_TLS_KEY');
  process.exit(1);
}
const readTls = () => ({ cert: readFileSync(certFile!), key: readFileSync(keyFile!) });
const tls = certFile ? readTls() : null;

/* Pictures: GRAYWATCH_*_UPLOAD_MB the most an upload may be, GRAYWATCH_*_STORED_MB the most a picture kept may be (re-encoded to fit). */
const megabytes = (name: string, fallback: number): number => {
  const v = env[name];
  if (v === undefined || v === '') return fallback;
  const mb = Number(v);
  if (!(mb > 0)) {
    console.error(`${name} must be a number of megabytes above 0, e.g. 1 or 0.5`);
    process.exit(1);
  }
  return Math.round(mb * (1 << 20));
};
/* GRAYWATCH_PICTURE_STORED_KB: the most a picture placed on maps may be kept as (re-encoded to fit; SVGs are kept as they are). */
const kilobytes = (name: string, fallback: number): number => {
  const v = env[name];
  if (v === undefined || v === '') return fallback;
  const kb = Number(v);
  if (!(kb >= 16)) {
    console.error(`${name} must be a number of kilobytes, at least 16, e.g. 256`);
    process.exit(1);
  }
  return Math.round(kb * 1024);
};
/* GRAYWATCH_PICTURES_PER_ACCOUNT: the most pictures each account's library may hold. */
const count = (name: string, fallback: number): number => {
  const v = env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) {
    console.error(`${name} must be a whole number above 0, e.g. 500`);
    process.exit(1);
  }
  return n;
};
const pictureLimits = {
  mapUpload: megabytes('GRAYWATCH_MAP_UPLOAD_MB', PICTURE_LIMITS.mapUpload),
  mapStored: megabytes('GRAYWATCH_MAP_STORED_MB', PICTURE_LIMITS.mapStored),
  tokenUpload: megabytes('GRAYWATCH_TOKEN_UPLOAD_MB', PICTURE_LIMITS.tokenUpload),
  tokenStored: megabytes('GRAYWATCH_TOKEN_STORED_MB', PICTURE_LIMITS.tokenStored),
  pictureStored: kilobytes('GRAYWATCH_PICTURE_STORED_KB', PICTURE_LIMITS.pictureStored),
  svgStored: PICTURE_LIMITS.svgStored,
  perAccount: count('GRAYWATCH_PICTURES_PER_ACCOUNT', PICTURE_LIMITS.perAccount),
};

const gateway = createGateway({
  pool,
  devSignIn,
  google,
  tls,
  staticDir: env.GRAYWATCH_STATIC_DIR ?? null,
  publicUrl: env.GRAYWATCH_PUBLIC_URL ?? null,
  secureCookies: env.GRAYWATCH_SECURE === '1' || !!tls,
  pictureLimits,
  demoBot: {},
  adminToken,
});
if (tls) {
  /* Certificates are renewed every couple of months: look for a new one hourly. */
  watchFile(certFile!, { interval: 3_600_000 }, () => {
    try {
      gateway.setTls(readTls());
      console.log('took up the renewed certificate');
    } catch (err) {
      console.error(`could not read the renewed certificate: ${(err as Error).message}`);
    }
  });
}
const port = Number(env.PORT ?? 8080);
gateway.server.listen(port, () => console.log(`graywatch listening on :${port}${tls ? ' (HTTPS)' : ''}`));

const stop = async () => {
  await gateway.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
