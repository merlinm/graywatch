/*
 * Installing a built-in campaign into a campaign: its lore on the server,
 * then a scene for each of its maps the campaign does not have yet (by name).
 */

import { api, session } from '../api';

export interface Installed {
  lore: number;
  opened: number;
  /** Scenes the engine would not open (their names). */
  skipped: string[];
}

export async function installPackage(accountId: number, campaignId: number, packageId: string, haveScenes: Iterable<string> = []): Promise<Installed> {
  const r = await api<{ lore: number; scenes: { name: string; library: string }[] }>('POST', `/campaigns/${campaignId}/packages/${packageId}`);
  const have = new Set(haveScenes);
  const skipped: string[] = [];
  let opened = 0;
  for (const s of r.scenes) {
    if (have.has(s.name)) continue;
    const res = await session.submit(accountId, { campaignId, newScene: true }, { type: 'scene.open', name: s.name, library: s.library } as never);
    if (res.ok) opened++;
    else skipped.push(s.name);
  }
  return { lore: r.lore, opened, skipped };
}
