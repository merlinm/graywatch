/* Test helpers: a fresh schema, and signed-in clients that number their intents. */

import pg from 'pg';
import { migrate } from '../src/migrate';
import { createAccount, openSession, type Actor } from '../src/store';

const url = process.env.DATABASE_URL ?? 'postgres://postgres@localhost:54329/graywatch_test?host=/tmp';

export const newPool = () => new pg.Pool({ connectionString: url, max: 8 });

/* The tests drop and recreate the schema, so they refuse any database not named *_test. */
export async function resetDb(pool: pg.Pool) {
  const db = (await pool.query<{ d: string }>('SELECT current_database() AS d')).rows[0]!.d;
  if (!db.endsWith('_test')) throw new Error(`refusing to reset database "${db}": test databases are named *_test`);
  await pool.query('DROP SCHEMA IF EXISTS gw CASCADE');
  await migrate(pool);
}

/** A signed-in client: an account, a session, and its next intent number. */
export class Client {
  private n = 0;
  constructor(
    readonly accountId: number,
    readonly sessionId: number,
  ) {}

  /** The next intent's key; pass a number to reuse one (a retry). */
  actor(intentNo?: number): Actor {
    return { accountId: this.accountId, sessionId: this.sessionId, intentNo: intentNo ?? ++this.n };
  }

  /** The number the last intent used. */
  get last() {
    return this.n;
  }
}

export async function signIn(pool: pg.Pool, name: string): Promise<Client> {
  const accountId = await createAccount(pool, name);
  return new Client(accountId, await openSession(pool, accountId));
}
