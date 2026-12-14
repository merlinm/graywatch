/* The GM deletes a map from a campaign: its characters step off first, and stay in the campaign. */

import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGateway } from '../src/gateway';
import { verifyStream } from '../src/store';
import { seedDemo } from '../src/seed';
import { newPool, resetDb } from './db';

const pool = newPool();
let gateway: ReturnType<typeof createGateway>;
let base = '';

beforeAll(async () => {
  await resetDb(pool);
  await seedDemo(pool);
  gateway = createGateway({ pool, devSignIn: true });
  await new Promise<void>((r) => gateway.server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(gateway.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await gateway.close();
  await pool.end();
});

class Browser {
  cookie = '';
  async raw(method: string, path: string, body?: Buffer | string, type = 'application/json', headers: Record<string, string> = {}) {
    const res = await fetch(`http://${base}${path}`, {
      method,
      headers: { 'content-type': type, cookie: this.cookie, ...headers },
      body: body as BodyInit | undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!;
    return res;
  }
  async call(method: string, path: string, body?: unknown) {
    const res = await this.raw(method, path, body === undefined ? undefined : JSON.stringify(body));
    return { status: res.status, body: (await res.json()) as any };
  }
  async signIn(name: string) {
    const accounts = (await this.call('GET', '/api/dev/accounts')).body as { accountId: number; displayName: string }[];
    expect((await this.call('POST', '/api/dev/signin', { accountId: accounts.find((x) => x.displayName === name)!.accountId })).status).toBe(200);
  }
  async intent(target: unknown, intent: unknown) {
    const s = (await this.call('POST', '/api/sessions')).body as { sessionId: number; nextIntentNo: number };
    return (await this.call('POST', '/api/intents', { sessionId: s.sessionId, intentNo: s.nextIntentNo, target, intent })).body;
  }
}

describe('deleting a map from a campaign', () => {
  it('takes its characters off, keeps them in the campaign, and deletes the map with its log', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const chars = async () => (await pool.query<{ character_id: number; state: any }>('SELECT character_id, state FROM gw.character ORDER BY 1')).rows;
    const on = (await chars()).filter((c) => c.state?.sceneId === '1.1');
    expect(on.length).toBeGreaterThan(0);
    const before = (await gm.call('GET', '/api/campaigns/1')).body;
    expect(before.scenes.some((s: any) => s.sceneId === 1)).toBe(true);
    /* In the middle of a fight, even. */
    const tokens = (await gm.call('GET', '/api/scenes/1/1')).body.scene.tokenOrder as string[];
    expect((await gm.intent({ campaignId: 1, sceneId: 1 }, { type: 'combat.start', participants: tokens.slice(0, 2) })).ok).toBe(true);

    expect((await alice.intent({ deleteScene: true, campaignId: 1, sceneId: 1 }, { type: 'scene.delete' })).code).toBe('forbidden');
    expect((await gm.intent({ deleteScene: true, campaignId: 1, sceneId: 1 }, { type: 'scene.delete' })).ok).toBe(true);
    expect((await gm.intent({ deleteScene: true, campaignId: 1, sceneId: 1 }, { type: 'scene.delete' })).code).toBe('not_found');

    const after = (await gm.call('GET', '/api/campaigns/1')).body;
    expect(after.scenes.map((s: any) => s.sceneId)).toEqual(before.scenes.map((s: any) => s.sceneId).filter((id: number) => id !== 1));
    expect(after.currentSceneId === 1).toBe(false);
    expect((await gm.call('GET', '/api/scenes/1/1')).status).toBe(404);
    const left = await pool.query(
      'SELECT 1 FROM gw.scene WHERE campaign_id = 1 AND scene_id = 1 UNION ALL SELECT 1 FROM gw.scene_event WHERE campaign_id = 1 AND scene_id = 1',
    );
    expect(left.rowCount).toBe(0);
    /* Each character stays in the campaign, off any map, its stream whole. */
    for (const c of (await chars()).filter((x) => on.some((b) => b.character_id === x.character_id))) {
      expect([c.state.campaign?.id, c.state.sceneId]).toEqual(['1', null]);
      expect(await verifyStream(pool, { stream: 'character', characterId: c.character_id })).toMatchObject({ ok: true });
    }
  });
});
