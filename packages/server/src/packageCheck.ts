/*
 * Checks the built-in campaigns' prepared fights and people: every monster
 * and NPC known, on its scene's library map, on open floor, and not
 * standing on another; and their GM guides (see guideProblems).
 *
 *   pnpm --filter @graywatch/server exec tsx src/packageCheck.ts
 *
 * prints each problem (nothing when all is well).
 */

import { cleanGuide, monster, SIZE_FT, TERRAIN, type CampaignGuide, type SizeCategory } from '@graywatch/engine';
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

/**
 * The built-in campaigns' guides: each one well formed, its places on a map
 * of the campaign and inside it, and its people named as tokens placed on
 * that map, as people or named foes in its fights (or on any of the
 * campaign's maps, when no map is given).
 */
export function guideProblems(): string[] {
  const out: string[] = [];
  for (const p of campaignPackages()) {
    if (p.guide === undefined) continue;
    let g: CampaignGuide;
    try {
      g = cleanGuide(p.guide);
    } catch (e) {
      out.push(`${p.id}: guide: ${(e as Error).message}`);
      continue;
    }
    const scenes = new Map(p.scenes.map((s) => [s.name, s]));
    /* Who is met: the people placed on the maps, and the named foes of their prepared fights. */
    const people = (scene: string) =>
      new Set(
        (scene ? [scenes.get(scene)] : p.scenes).flatMap((s) => [
          ...(s?.npcs ?? []).map((n) => n.name),
          ...(s?.encounters ?? []).flatMap((e) => e.monsters.flatMap((m) => (m.name ? [m.name] : []))),
        ]),
      );
    const onMap = (what: string, scene: string) => {
      if (scene && !scenes.has(scene)) out.push(`${p.id}: guide: ${what}: no scene called ${scene}`);
    };
    /* Building a map takes a moment, and one holds many places: each once. */
    const maps = new Map<string, ReturnType<typeof libraryMap>>();
    const mapOf = (library: string) => {
      if (!maps.has(library)) maps.set(library, libraryMap(library));
      return maps.get(library);
    };
    for (const a of g.areas) {
      const what = `place ${a.name}`;
      if (!a.scene) {
        out.push(`${p.id}: guide: ${what}: needs its scene`);
        continue;
      }
      onMap(what, a.scene);
      const lib = scenes.get(a.scene) && mapOf(scenes.get(a.scene)!.library);
      if (lib && (a.x + a.w > lib.map.width || a.y + a.h > lib.map.height || a.w <= 0 || a.h <= 0))
        out.push(`${p.id}: guide: ${what}: not inside ${a.scene} (${lib.map.width}×${lib.map.height} ft)`);
    }
    for (const n of g.npcs) {
      onMap(`person ${n.name}`, n.scene);
      if (!people(n.scene).has(n.name)) out.push(`${p.id}: guide: person ${n.name}: no token so named${n.scene ? ` on ${n.scene}` : ''}`);
    }
    for (const z of g.puzzles) onMap(`puzzle ${z.name}`, z.scene);
  }
  return out;
}

if (process.argv[1]?.endsWith('packageCheck.ts')) for (const p of [...encounterProblems(), ...guideProblems()]) console.log(p);
