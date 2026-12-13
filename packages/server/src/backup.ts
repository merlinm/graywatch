/*
 * Backup files a player downloads and restores: a character with its
 * pictures. Restoring is done by the client through the usual intents
 * (character.create, the picture uploads, character.restore), so a backup
 * always comes back as a new character.
 */

import { backupOf, ENGINE_VERSION, type CharacterBackup, type CharacterState } from '@graywatch/engine';
import type pg from 'pg';

export const CHARACTER_FORMAT = 'graywatch-character';

export interface CharacterBackupFile {
  format: typeof CHARACTER_FORMAT;
  version: 1;
  exported: string;
  engineVersion: string;
  name: string;
  character: CharacterBackup;
  /** The character's pictures; `art` is the p<n> its portrait may name. */
  pictures: { art: string; mime: string; data: string }[];
}

/** A character's backup file, for its owner only; null when there is no such character of theirs. */
export async function characterBackup(db: pg.Pool | pg.PoolClient, characterId: number, accountId: number): Promise<CharacterBackupFile | null> {
  const row = (
    await db.query<{ name: string; state: CharacterState | null }>('SELECT name, state FROM gw.character WHERE character_id = $1 AND account_id = $2', [
      characterId,
      accountId,
    ])
  ).rows[0];
  if (!row?.state || row.state.status === 'new') return null;
  const pictures = (
    await db.query<{ asset_id: number; mime: string; bytes: Buffer }>(
      'SELECT asset_id, mime, bytes FROM gw.character_asset WHERE character_id = $1 ORDER BY asset_id',
      [characterId],
    )
  ).rows.map((p) => ({ art: `p${p.asset_id}`, mime: p.mime, data: p.bytes.toString('base64') }));
  return {
    format: CHARACTER_FORMAT,
    version: 1,
    exported: new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
    name: row.state.build.details?.name || row.name,
    character: backupOf(row.state),
    pictures,
  };
}

/** A file name for a backup: the character's name, kept to safe characters. */
export const backupFileName = (name: string) =>
  `${
    name
      .replace(/[^\w -]+/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'character'
  }.graywatch-character.json`;
