import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/** Applies every migrations/*.sql not yet recorded, each in its own transaction. */
export async function migrate(pool: pg.Pool): Promise<string[]> {
  await pool.query(`
    CREATE SCHEMA IF NOT EXISTS gw;
    CREATE TABLE IF NOT EXISTS gw.migration (
      name TEXT PRIMARY KEY,
      applied TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  const done = new Set((await pool.query<{ name: string }>('SELECT name FROM gw.migration')).rows.map((r) => r.name));
  const applied: string[] = [];
  for (const file of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    if (done.has(file)) continue;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(readFileSync(join(MIGRATIONS, file), 'utf8'));
      await client.query('INSERT INTO gw.migration (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      applied.push(file);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
  return applied;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  migrate(pool)
    .then((names) => console.log(names.length ? `applied ${names.join(', ')}` : 'up to date'))
    .finally(() => pool.end());
}
