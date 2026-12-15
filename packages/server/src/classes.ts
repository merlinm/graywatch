/*
 * Classes an account uploads (docs/class-format.md), the server's side:
 * the engine reads the file and reports on it; a file with problems is not
 * kept. Owner only: every query here is by the account that uploaded.
 */

import { compileClassFile, type ClassDef, type ClassReport } from '@graywatch/engine';
import type pg from 'pg';

type Db = Pick<pg.Pool, 'query'>;

/** Most classes one account keeps. */
export const MAX_ACCOUNT_CLASSES = 30;

/** An uploaded class as the list shows it. */
export interface UploadedClassEntry {
  key: string;
  /** The id a character's build names it by: home:<account>:<key>. */
  id: string;
  name: string;
  version: number;
  uploaded: string;
  /** How much of it plays by itself, and how much goes to the GM. */
  automated: number;
  gm: number;
  warnings: number;
}

export interface UploadedClass extends UploadedClassEntry {
  file: unknown;
  def: ClassDef;
  report: ClassReport;
}

export type UploadResult = { ok: true; key: string; id: string; name: string; version: number; report: ClassReport } | { ok: false; report: ClassReport };

interface Row {
  class_key: string;
  name: string;
  version: number;
  uploaded: Date;
  report: ClassReport;
  file?: unknown;
  def: ClassDef;
}

const entry = (r: Row): UploadedClassEntry => ({
  key: r.class_key,
  id: r.def.id,
  name: r.name,
  version: r.version,
  uploaded: r.uploaded.toISOString(),
  automated: r.report.automated.length,
  gm: r.report.gm.length,
  warnings: r.report.warnings.length,
});

/** The account's own classes, by name. */
export async function listClasses(db: Db, accountId: number): Promise<UploadedClassEntry[]> {
  const r = await db.query<Row>(
    `SELECT
       k.class_key,
       k.name,
       k.version,
       k.uploaded,
       k.report,
       jsonb_build_object('id', k.def -> 'id') AS def
     FROM gw.account_class k
     WHERE k.account_id = $1
     ORDER BY lower(k.name), k.class_key`,
    [accountId],
  );
  return r.rows.map(entry);
}

/** One of the account's own classes, with its file and report; null if it has none of that key. */
export async function readClass(db: Db, accountId: number, key: string): Promise<UploadedClass | null> {
  const r = await db.query<Row>(
    `SELECT
       k.class_key,
       k.name,
       k.version,
       k.uploaded,
       k.report,
       k.file,
       k.def
     FROM gw.account_class k
     WHERE
       k.account_id = $1 AND
       k.class_key = $2`,
    [accountId, key],
  );
  const row = r.rows[0];
  return row ? { ...entry(row), file: row.file, def: row.def, report: row.report } : null;
}

/** The class a character of this account may take a snapshot of, by its id (home:<account>:<key>); null if it is not theirs or not there. */
export async function ownClassDef(db: Db, accountId: number, classId: unknown): Promise<ClassDef | null> {
  const m = typeof classId === 'string' ? /^home:(\d+):([a-z0-9-]{1,40})$/.exec(classId) : null;
  if (!m || Number(m[1]) !== accountId) return null;
  const r = await db.query<{ def: ClassDef }>('SELECT k.def FROM gw.account_class k WHERE k.account_id = $1 AND k.class_key = $2', [accountId, m[2]]);
  return r.rows[0]?.def ?? null;
}

export class ClassLimitError extends Error {}

/** Reads a class file and keeps it if it makes a class; the report either way. */
export async function uploadClass(db: Db, accountId: number, file: unknown): Promise<UploadResult> {
  const r = compileClassFile(file, { accountId });
  if (!r.ok) return { ok: false, report: r.report };
  const v = await db.query<{ version: number | null }>('SELECT gw.account_class_put($1, $2, $3, $4, $5, $6, $7) AS version', [
    accountId,
    r.key,
    r.name,
    JSON.stringify(file),
    JSON.stringify(r.def),
    JSON.stringify(r.report),
    MAX_ACCOUNT_CLASSES,
  ]);
  const version = v.rows[0]!.version;
  if (version === null) throw new ClassLimitError(`an account keeps at most ${MAX_ACCOUNT_CLASSES} classes: remove one first`);
  return { ok: true, key: r.key, id: r.def.id, name: r.name, version, report: r.report };
}

/** Takes one of the account's classes away; characters keep their snapshots. False: none of that key. */
export async function deleteClass(db: Db, accountId: number, key: string): Promise<boolean> {
  const r = await db.query('DELETE FROM gw.account_class k WHERE k.account_id = $1 AND k.class_key = $2', [accountId, key]);
  return (r.rowCount ?? 0) > 0;
}
