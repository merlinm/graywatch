/*
 * Guards for the live site's data. A migration the site has already run is
 * never edited (the site would not run it again, and a fresh database would
 * differ from the live one): fix things in a new migration. A new migration
 * that drops or truncates data, or changes a column's type, must say so with
 * a comment naming what it drops and why: /* drops data: <what and why> *\/.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/* The migrations the live site has run, by checksum. Add a new one here once it is deployed. */
const DEPLOYED: [string, string][] = [
  ['001_init.sql', 'deb4c978b896ba4c459d6674d7b4f1158ca8551aa148b342b85ffd71d2dffd30'],
  ['002_invites.sql', '72044b75bf2cd1b08229577137a6a10aac5a40cb711c6d8debbf2ada99b829cc'],
  ['003_tokens.sql', '9ca43f1761415bfacbca2ff4a618296c5c26482b1fe1c39aee1da4259fde5c39'],
  ['004_library_in_code.sql', '47ec37c4cab052d86014afa7249d1c172a2f82b1048bc3a0a2afbdfc0f51d2c5'],
  ['005_current_scene.sql', 'b65f687f471190f0a64984bf96cf79fb7abf8879409cc0917d7e5f41dad76f2a'],
  ['006_character_pictures.sql', 'fdae9995df7917c5ade98d02e18be1d4ca92ec19bd1a1e8db0739f53da57a3fe'],
  ['007_token_library.sql', 'f077bfb78f7318eceecacd876d278599a9eeb9b9ae3ad5400bb6c99bb524cd10'],
  ['008_heights_by_foot.sql', '256fa3eeeab182d1cf39f27b4829861c67588db9d0f760422a74781fecfa718c'],
  ['009_campaign_open.sql', 'd91264123c753a0260687fb018e417fe369aa6f45f50dff811616d2b38872139'],
  ['010_google_signin.sql', '9675e11c2968461c8b08fdbe64e02b20dbcc1487627af525be4cbbfbfa3f9b0c'],
];

const DESTRUCTIVE = /\b(DROP\s+(TABLE|SCHEMA|COLUMN)|TRUNCATE|ALTER\s+COLUMN\s+\S+\s+(SET\s+DATA\s+)?TYPE)\b/i;
const MARKED = /\/\*\s*drops data:\s*\S/i;

/** What in a migration destroys data without saying so, or null. */
export function unmarkedDestruction(sql: string): string | null {
  if (MARKED.test(sql)) return null;
  const code = sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
  return code.match(DESTRUCTIVE)?.[0] ?? null;
}

const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const sha = (f: string) =>
  createHash('sha256')
    .update(readFileSync(join(DIR, f)))
    .digest('hex');

describe('migrations', () => {
  it('leaves every deployed migration as it was', () => {
    for (const [file, sum] of DEPLOYED) expect(files.includes(file) ? sha(file) : 'missing', file).toBe(sum);
  });

  it('runs new migrations after the deployed ones', () => {
    const last = DEPLOYED[DEPLOYED.length - 1]![0];
    for (const f of files.filter((f) => !DEPLOYED.some(([d]) => d === f))) expect(f > last, f).toBe(true);
  });

  it('makes a new migration that drops data say so', () => {
    for (const f of files.filter((f) => !DEPLOYED.some(([d]) => d === f))) expect(unmarkedDestruction(readFileSync(join(DIR, f), 'utf8')), f).toBeNull();
  });

  it('finds drops, truncates and type changes, but not in comments or once marked', () => {
    expect(unmarkedDestruction(readFileSync(join(DIR, '004_library_in_code.sql'), 'utf8'))).toMatch(/DROP TABLE/i);
    expect(unmarkedDestruction('ALTER TABLE gw.x ALTER COLUMN y TYPE int;')).not.toBeNull();
    expect(unmarkedDestruction('TRUNCATE gw.x;')).not.toBeNull();
    expect(unmarkedDestruction('/* we never DROP TABLE here */ CREATE TABLE gw.x (a int);')).toBeNull();
    expect(unmarkedDestruction('/* drops data: the old cache, rebuilt on start */ DROP TABLE gw.cache;')).toBeNull();
  });
});
