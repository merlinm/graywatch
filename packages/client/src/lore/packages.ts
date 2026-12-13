/*
 * Installing a built-in campaign into a campaign: its lore on the server,
 * then a scene for each of its maps the campaign does not have yet (by
 * name), set up: each fight's monsters placed hidden, with an encounter of
 * those a party of three meets (monsters for bigger parties are placed too,
 * hidden and named for the party size, outside the roster, for the GM to
 * add), and the people met there, shown, on the neutral side. A map the
 * campaign already has is set up the same way if it has no encounters and
 * no monsters on it yet (one added before built-in campaigns came with
 * them) and is the same library map (by its size); otherwise it is left
 * as it is.
 */

import { monster, MONSTER_ART, monsterInit, type SceneIntent } from '@graywatch/engine';
import { api, session, type LibraryMap, type SceneView } from '../api';

interface PackageEncounter {
  name: string;
  monsters: { monster: string; name?: string; x: number; y: number; from?: number; shown?: boolean }[];
}

interface PackageNpc {
  monster: string;
  name: string;
  x: number;
  y: number;
  side?: 'neutral' | 'party';
  hidden?: boolean;
}

export interface Installed {
  lore: number;
  opened: number;
  /** Maps the campaign already had that were set up now. */
  filled: number;
  encounters: number;
  npcs: number;
  /** Scenes the engine would not open, and monsters, people or encounters it would not set up. */
  skipped: string[];
}

/* Odd sizes (5, 15 ft) stand in the middle of a square, even ones on a corner (as a drop on the map). */
const snap = (x: number, y: number, sizeFt: number) =>
  (sizeFt / 5) % 2 === 1 ? { x: Math.floor(x / 5) * 5 + 2, y: Math.floor(y / 5) * 5 + 2 } : { x: Math.round(x / 5) * 5, y: Math.round(y / 5) * 5 };

export async function installPackage(
  accountId: number,
  campaignId: number,
  packageId: string,
  haveScenes: Iterable<{ sceneId: number; name: string }> = [],
): Promise<Installed> {
  const r = await api<{ lore: number; scenes: { name: string; library: string; encounters?: PackageEncounter[]; npcs?: PackageNpc[] }[] }>(
    'POST',
    `/campaigns/${campaignId}/packages/${packageId}`,
  );
  const have = new Map([...haveScenes].map((s) => [s.name, s.sceneId]));
  let library: LibraryMap[] | null = null;
  const out: Installed = { lore: r.lore, opened: 0, filled: 0, encounters: 0, npcs: 0, skipped: [] };
  for (const s of r.scenes) {
    let sceneId = have.get(s.name);
    if (sceneId !== undefined) {
      /* Already here: set it up only if nothing is (no encounters, no monsters). */
      if (!s.encounters?.length && !s.npcs?.length) continue;
      const v = await api<SceneView>('GET', `/scenes/${campaignId}/${sceneId}`).catch(() => null);
      if (!v || v.scene.encounters?.length || Object.keys(v.scene.monsters).length) continue;
      library ??= (await api<{ maps: LibraryMap[] }>('GET', '/maps/library')).maps;
      const lib = library.find((m) => m.id === s.library);
      if (!lib || lib.widthFt !== v.scene.map.width || lib.heightFt !== v.scene.map.height) continue;
      out.filled++;
    } else {
      const res = await session.submit(accountId, { campaignId, newScene: true }, { type: 'scene.open', name: s.name, library: s.library } as never);
      if (!res.ok || !res.sceneId) {
        out.skipped.push(s.name);
        continue;
      }
      sceneId = res.sceneId;
      out.opened++;
    }
    const target = { campaignId, sceneId };
    const run = (intent: SceneIntent) => session.submit(accountId, target, intent);
    /* A creature on the map: its token's id, or null (noted as skipped) when it could not be placed. */
    const place = async (what: string, id: string, name: string, x: number, y: number, hidden: boolean, side?: 'neutral' | 'party') => {
      const def = monster(id);
      if (!def) {
        out.skipped.push(`${what}: ${id}`);
        return null;
      }
      const { id: _id, ...stats } = monsterInit(def, { id: 'x', name });
      const placed = await run({
        type: 'token.place',
        monster: stats,
        pos: snap(x, y, stats.sizeFt),
        hidden,
        ...(side ? { side } : {}),
        art: MONSTER_ART[def.id] ?? null,
      } as SceneIntent);
      const token: string | undefined = placed.ok ? placed.events.find((ev) => ev.type === 'token.placed')?.payload.token?.id : undefined;
      if (!token) out.skipped.push(`${what}: ${name}`);
      return token ?? null;
    };
    for (const e of s.encounters ?? []) {
      const roster: string[] = [];
      for (const m of e.monsters) {
        const base = m.name ?? monster(m.monster)?.name ?? m.monster;
        const token = await place(e.name, m.monster, m.from ? `${base} (${m.from}+ characters)` : base, m.x, m.y, !m.shown);
        if (token && !m.from) roster.push(token);
      }
      const made = await run({ type: 'encounter.create', name: e.name, monsters: roster });
      if (made.ok) out.encounters++;
      else out.skipped.push(e.name);
    }
    for (const n of s.npcs ?? []) if (await place(s.name, n.monster, n.name, n.x, n.y, !!n.hidden, n.side ?? 'neutral')) out.npcs++;
  }
  return out;
}
