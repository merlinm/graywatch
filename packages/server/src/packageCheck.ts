/*
 * Checks the built-in campaigns' prepared fights and people: every monster
 * and NPC known, on its scene's library map, on open floor, and not
 * standing on another.
 *
 *   pnpm --filter @graywatch/server exec tsx src/packageCheck.ts
 *
 * prints each problem (nothing when all is well).
 */

import { monster, SIZE_FT, TERRAIN, type SizeCategory } from '@graywatch/engine';
import { campaignPackages } from './lore';
import { libraryMap } from './mapLibrary';

/** Where each packaged monster would stand, and what is wrong with it (empty: nothing). */
export function encounterProblems(): string[] {
  const out: string[] = [];
  for (const p of campaignPackages())
    for (const s of p.scenes) {
      const lib = libraryMap(s.library);
      if (!lib) {
        out.push(`${p.id}: ${s.name}: no library map ${s.library}`);
        continue;
      }
      const { width, height, terrain } = lib.map;
      const taken = new Map<number, string>();
      const placed = [
        ...(s.encounters ?? []).flatMap((e) => e.monsters.map((m) => ({ ...m, group: e.name }))),
        ...(s.npcs ?? []).map((n) => ({ ...n, group: 'NPC' })),
      ];
      for (const m of placed) {
        const where = `${p.id}: ${s.name}: ${m.group}: ${m.name ?? m.monster} at ${m.x},${m.y}`;
        const def = monster(m.monster);
        if (!def) {
          out.push(`${where}: no such monster`);
          continue;
        }
        const size = SIZE_FT[def.size.toLowerCase() as SizeCategory] ?? 5;
        /* The base's top-left foot, as the page snaps a drop (odd sizes centred in a square, even on a corner). */
        const x0 = (size / 5) % 2 === 1 ? Math.floor(m.x / 5) * 5 : Math.round(m.x / 5) * 5 - size / 2;
        const y0 = (size / 5) % 2 === 1 ? Math.floor(m.y / 5) * 5 : Math.round(m.y / 5) * 5 - size / 2;
        let bad = '';
        for (let y = y0; y < y0 + size && !bad; y++)
          for (let x = x0; x < x0 + size && !bad; x++) {
            if (x < 0 || y < 0 || x >= width || y >= height) bad = 'off the map';
            else if (!TERRAIN[terrain[y * width + x]!]?.walkable) bad = `on ${TERRAIN[terrain[y * width + x]!]?.name ?? 'something solid'} at ${x},${y}`;
            else if (taken.has(y * width + x)) bad = `on top of ${taken.get(y * width + x)}`;
          }
        if (bad) out.push(`${where}: ${bad}`);
        for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) taken.set(y * width + x, m.name ?? m.monster);
      }
    }
  return out;
}

if (process.argv[1]?.endsWith('packageCheck.ts')) for (const p of encounterProblems()) console.log(p);
