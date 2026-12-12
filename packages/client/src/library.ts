/*
 * The token library: what ships in the code. The SRD monsters are compiled
 * in from the engine's content; art for them, and any further tokens, are
 * added here with their files in public/art (openly licensed only; see
 * public/art/README.md). The GM searches it and drags from it onto the map;
 * variations are made on the map itself (copy, paste, edit, picture).
 */

import { MONSTERS, monsterInit, type MonsterInit } from '@graywatch/engine';

export interface LibraryEntry {
  key: string;
  name: string;
  /** One line under the name: challenge, size, AC, HP. */
  detail: string;
  stats: MonsterInit;
  /** builtin/<file>, or none. */
  art: string | null;
}

/** Pictures for SRD monsters, by monster id: builtin/<file in public/art>. SVG draws as vector, sharp at any zoom. */
const ART: Record<string, string> = {
  'srd51:monster:goblin': 'builtin/goblin.svg',
};

export const LIBRARY: readonly LibraryEntry[] = MONSTERS.map((m) => {
  const { id: _id, ...stats } = monsterInit(m, { id: 'x' });
  return { key: m.id, name: m.name, detail: `CR ${m.cr} · ${m.size} · AC ${m.ac} · ${m.hp} HP`, stats, art: ART[m.id] ?? null };
}).sort((a, b) => a.name.localeCompare(b.name));

export const libraryEntry = (key: string) => LIBRARY.find((e) => e.key === key);

export function searchLibrary(q: string): LibraryEntry[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return LIBRARY.filter((e) => words.every((w) => e.name.toLowerCase().includes(w)));
}
