/*
 * Restoring a character backup file (GET /characters/<id>/backup) as a new
 * character: create it, upload its pictures, then fill it with the backup,
 * its portrait renumbered to the picture's new number.
 */

import type { CharacterBackup } from '@graywatch/engine';
import { session } from '../api';
import { upload } from '../art';

interface BackupFile {
  format: string;
  version: number;
  name: string;
  character: CharacterBackup;
  pictures?: { art: string; mime: string; data: string }[];
}

/** Reads a backup file; throws a message for the player if it is not one. */
export async function readBackup(file: File): Promise<BackupFile> {
  let b: BackupFile;
  try {
    b = JSON.parse(await file.text()) as BackupFile;
  } catch {
    throw new Error('That file is not a Graywatch character backup.');
  }
  if (b?.format !== 'graywatch-character' || !b.character) throw new Error('That file is not a Graywatch character backup.');
  if (b.version !== 1) throw new Error('That backup was made by a newer Graywatch: it cannot be read here yet.');
  return b;
}

const toFile = (p: { mime: string; data: string }) => {
  const bin = atob(p.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], 'picture', { type: p.mime });
};

/** Restores a backup as a new character of this account; returns its id. */
export async function restoreCharacter(accountId: number, b: BackupFile): Promise<number> {
  const made = await session.submit(accountId, { newCharacter: true }, { type: 'character.create', name: String(b.name ?? '').slice(0, 80) });
  if (!made.ok) throw new Error(made.message);
  const characterId = made.characterId as number;
  /* Pictures first, so the portrait can name its new number. */
  const renumbered = new Map<string, string>();
  for (const p of b.pictures ?? []) {
    try {
      renumbered.set(p.art, (await upload<{ art: string }>(`/characters/${characterId}/pictures`, toFile(p))).art);
    } catch {
      /* A picture that will not upload is left behind; the character still comes back. */
    }
  }
  const portrait = b.character.portrait ?? null;
  const character = { ...b.character, portrait: portrait?.startsWith('p') ? (renumbered.get(portrait) ?? null) : portrait };
  const r = await session.submit(accountId, { characterId }, { type: 'character.restore', character });
  if (!r.ok) throw new Error(`The character was made, but the backup could not be restored into it: ${r.message}`);
  return characterId;
}
