/*
 * The token library: what ships in the code. The SRD monsters are compiled
 * in from the engine's content; their built-in pictures are listed in the
 * engine's MONSTER_ART, with the files in public/art (openly licensed only;
 * see public/art/README.md). A campaign may give a monster its own picture
 * (CampaignView.monsterArt), which wins over the built-in one. The GM browses
 * the library on its own page and in the map's Tokens tab, and drags from it
 * onto the map; variations are made on the map itself (copy, paste, edit,
 * picture).
 */

import { FACTIONS, MONSTER_ART, MONSTERS, monsterInit, raceIntro, type FactionId, type MonsterDef, type MonsterInit } from '@graywatch/engine';

export interface LibraryEntry {
  key: string;
  name: string;
  /** One line under the name: challenge, size, AC, HP. */
  detail: string;
  stats: MonsterInit;
  /** The built-in picture, builtin/<file>, or none. */
  art: string | null;
  def: MonsterDef;
  /** The first word of its type: humanoid, beast, undead... */
  family: string;
  /** Challenge as a number, for sorting and bands (1/4 is 0.25). */
  crValue: number;
  /** The side a beast-folk monster's race takes: the Hearth or the Fang. */
  faction: FactionId | null;
}

/** A beast-folk monster's faction, from the race in its type: "humanoid (lupren)". */
const factionOf = (m: MonsterDef): FactionId | null => {
  const race = /\((\w+)\)$/.exec(m.type)?.[1];
  return (race && raceIntro(`original:race:${race}`)?.faction) || null;
};

/** The family filter's value for one faction's monsters. */
export const factionFamily = (f: FactionId) => `faction:${f}`;

const crValue = (cr: string) => (cr.includes('/') ? Number(cr.split('/')[0]) / Number(cr.split('/')[1]) : Number(cr));

export const LIBRARY: readonly LibraryEntry[] = MONSTERS.map((m) => {
  const { id: _id, ...stats } = monsterInit(m, { id: 'x' });
  return {
    key: m.id,
    name: m.name,
    detail: `CR ${m.cr} · ${m.size} · AC ${m.ac} · ${m.hp} HP`,
    stats,
    art: MONSTER_ART[m.id] ?? null,
    def: m,
    family: m.type.split(/[\s(]/)[0]!.toLowerCase(),
    crValue: crValue(m.cr),
    faction: factionOf(m),
  };
}).sort((a, b) => a.name.localeCompare(b.name));

export const libraryEntry = (key: string) => LIBRARY.find((e) => e.key === key);

/** The picture a monster is placed with in this campaign: the campaign's own, else the built-in one. */
export const artFor = (e: LibraryEntry, monsterArt: Record<string, string> | undefined): string | null => monsterArt?.[e.key] ?? e.art;

/** The factions, for the family filter: the beast-folk on each side. */
export const FACTION_FAMILIES = (Object.keys(FACTIONS) as FactionId[]).map((f) => ({ value: factionFamily(f), label: `${FACTIONS[f].name} (beast-folk)` }));

/** The families and sizes the library has, for filters. */
export const FAMILIES: readonly string[] = [...new Set(LIBRARY.map((e) => e.family))].sort();
export const SIZES: readonly string[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'].filter((s) => LIBRARY.some((e) => e.def.size === s));

/** Challenge bands. */
export const CR_BANDS = [
  { id: 'any', label: 'Any challenge', test: () => true },
  { id: 'low', label: 'CR ⅛–¼', test: (v: number) => v <= 0.25 },
  { id: 'mid', label: 'CR ½–1', test: (v: number) => v > 0.25 && v <= 1 },
  { id: 'high', label: 'CR 2–4', test: (v: number) => v > 1 && v <= 4 },
  { id: 'top', label: 'CR 5+', test: (v: number) => v > 4 },
] as const;
export type CrBand = (typeof CR_BANDS)[number]['id'];

export interface LibraryQuery {
  q: string;
  family: string | null;
  size: string | null;
  cr: CrBand;
  sort: 'name' | 'cr';
}

export const ANY: LibraryQuery = { q: '', family: null, size: null, cr: 'any', sort: 'name' };

export function searchLibrary(query: Partial<LibraryQuery> | string): LibraryEntry[] {
  const f: LibraryQuery = typeof query === 'string' ? { ...ANY, q: query } : { ...ANY, ...query };
  const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const band = CR_BANDS.find((b) => b.id === f.cr) ?? CR_BANDS[0];
  const found = LIBRARY.filter(
    (e) =>
      words.every((w) => e.name.toLowerCase().includes(w) || e.def.type.toLowerCase().includes(w) || (!!e.faction && e.faction.includes(w))) &&
      (!f.family || e.family === f.family || (!!e.faction && factionFamily(e.faction) === f.family)) &&
      (!f.size || e.def.size === f.size) &&
      band.test(e.crValue),
  );
  return f.sort === 'cr' ? [...found].sort((a, b) => a.crValue - b.crValue || a.name.localeCompare(b.name)) : found;
}
