/*
 * Installing a built-in campaign into a campaign: its lore on the server,
 * then a scene for each of its maps the campaign does not have yet (by
 * name), with each fight's monsters placed hidden and an encounter of those
 * a party of three meets. Monsters for bigger parties are placed too, hidden
 * and named for the party size, outside the roster, for the GM to add.
 */

import { monster, MONSTER_ART, monsterInit, type SceneIntent } from '@graywatch/engine';
import { api, session } from '../api';

interface PackageEncounter {
  name: string;
  monsters: { monster: string; name?: string; x: number; y: number; from?: number; shown?: boolean }[];
}

export interface Installed {
  lore: number;
  opened: number;
  encounters: number;
  /** Scenes the engine would not open, and monsters or encounters it would not set up. */
  skipped: string[];
}

/* Odd sizes (5, 15 ft) stand in the middle of a square, even ones on a corner (as a drop on the map). */
const snap = (x: number, y: number, sizeFt: number) =>
  (sizeFt / 5) % 2 === 1 ? { x: Math.floor(x / 5) * 5 + 2, y: Math.floor(y / 5) * 5 + 2 } : { x: Math.round(x / 5) * 5, y: Math.round(y / 5) * 5 };

export async function installPackage(accountId: number, campaignId: number, packageId: string, haveScenes: Iterable<string> = []): Promise<Installed> {
  const r = await api<{ lore: number; scenes: { name: string; library: string; encounters?: PackageEncounter[] }[] }>(
    'POST',
    `/campaigns/${campaignId}/packages/${packageId}`,
  );
  const have = new Set(haveScenes);
  const skipped: string[] = [];
  let opened = 0;
  let encounters = 0;
  for (const s of r.scenes) {
    if (have.has(s.name)) continue;
    const res = await session.submit(accountId, { campaignId, newScene: true }, { type: 'scene.open', name: s.name, library: s.library } as never);
    if (!res.ok || !res.sceneId) {
      skipped.push(s.name);
      continue;
    }
    opened++;
    const target = { campaignId, sceneId: res.sceneId };
    const run = (intent: SceneIntent) => session.submit(accountId, target, intent);
    for (const e of s.encounters ?? []) {
      const roster: string[] = [];
      for (const m of e.monsters) {
        const def = monster(m.monster);
        if (!def) {
          skipped.push(`${e.name}: ${m.monster}`);
          continue;
        }
        const base = m.name ?? def.name;
        const { id: _id, ...stats } = monsterInit(def, { id: 'x', name: m.from ? `${base} (${m.from}+ characters)` : base });
        const placed = await run({
          type: 'token.place',
          monster: stats,
          pos: snap(m.x, m.y, stats.sizeFt),
          hidden: !m.shown,
          art: MONSTER_ART[def.id] ?? null,
        } as SceneIntent);
        const token = placed.ok ? placed.events.find((ev) => ev.type === 'token.placed')?.payload.token?.id : undefined;
        if (!token) skipped.push(`${e.name}: ${base}`);
        else if (!m.from) roster.push(token);
      }
      const made = await run({ type: 'encounter.create', name: e.name, monsters: roster });
      if (made.ok) encounters++;
      else skipped.push(e.name);
    }
  }
  return { lore: r.lore, opened, encounters, skipped };
}
