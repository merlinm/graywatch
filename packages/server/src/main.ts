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
 */

import pg from 'pg';
import { createGateway } from './gateway';
import { migrate } from './migrate';
import { seedDemo, topUpDemo } from './seed';

const env = process.env;
if (!env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });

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
if (env.GRAYWATCH_SEED === '1') {
  if (await seedDemo(pool)) console.log('seeded the demo table');
  else for (const c of await topUpDemo(pool)) console.log(`demo: ${c}`);
}

const devSignIn = env.GRAYWATCH_DEV_SIGNIN === '1';
if (devSignIn) console.warn('development sign-in is ON: anyone who can reach this server can sign in as anyone');

const gateway = createGateway({ pool, devSignIn, staticDir: env.GRAYWATCH_STATIC_DIR ?? null, secureCookies: env.GRAYWATCH_SECURE === '1' });
const port = Number(env.PORT ?? 8080);
gateway.server.listen(port, () => console.log(`graywatch listening on :${port}`));

const stop = async () => {
  await gateway.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
