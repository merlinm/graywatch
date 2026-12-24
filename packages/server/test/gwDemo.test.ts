/*
 * The demo battle by the Graywatch ruleset: only for those who may see the
 * ruleset, made with both sides as characters, and played to its end by the
 * bot with its own rules standing in for the person. The 5e demo is in
 * demoCampaign.test.ts and demoBot.test.ts.
 */

import type { AddressInfo } from 'node:net';
import { creatureOf, isAlive, type Creature } from '@graywatch/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { botStep, demoBot, demoWorld, intentKey } from '../src/demoBot';
import { startDemo } from '../src/demoCampaign';
import { createGateway } from '../src/gateway';
import { GW_DEMO_FOES, GW_DEMO_LEVELS, GW_DEMO_MORE, GW_DEMO_PARTY } from '../src/gwDemo';
import { seedDemo } from '../src/seed';
import { createCampaign, openSession, submitSceneIntent } from '../src/store';
import { newPool, resetDb } from './db';

const pool = newPool();
let gateway: ReturnType<typeof createGateway>;
let base = '';
const ids: Record<string, number> = {};

beforeAll(async () => {
  await resetDb(pool);
  await seedDemo(pool);
  for (const r of (await pool.query('SELECT account_id, display_name FROM gw.account')).rows) ids[r.display_name] = Number(r.account_id);
  gateway = createGateway({ pool, devSignIn: true });
  await new Promise<void>((r) => gateway.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(gateway.server.address() as AddressInfo).port}/api`;
});

afterAll(async () => {
  await gateway.close();
  await pool.end();
});

async function signIn(name: string) {
  const headers = { 'content-type': 'application/json' };
  const res = await fetch(`${base}/dev/signin`, { method: 'POST', headers, body: JSON.stringify({ accountId: ids[name] }) });
  const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
  return async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}${path}`, { method, headers: { ...headers, cookie }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: (await r.json()) as any };
  };
}

describe('the Graywatch demo', () => {
  it('is neither offered nor started for those who may not see the ruleset', async () => {
    const bob = await signIn('Bob');
    expect((await bob('GET', '/demo')).body.graywatch).toBeUndefined();
    expect((await bob('POST', '/demo', { side: 'player', pick: 0, ruleset: 'talents', level: 3 })).status).toBe(403);
    expect((await bob('GET', '/demo')).body.demo).toBeNull();
  });

  it('is offered to those who play it, starts, and is remembered; the 5e one takes its place', async () => {
    await createCampaign(pool, ids.Bob!, 'A Graywatch game', 'talents');
    const bob = await signIn('Bob');
    const offer = (await bob('GET', '/demo')).body;
    expect(offer.graywatch.levels).toEqual(GW_DEMO_LEVELS);
    expect(offer.graywatch.party).toHaveLength(4);
    for (const bad of [{ level: 4 }, { level: undefined }, { pick: 4 }, { ruleset: 'other' }])
      expect((await bob('POST', '/demo', { side: 'player', pick: 0, ruleset: 'talents', level: 3, ...bad })).status).toBe(400);
    const demo = (await bob('POST', '/demo', { side: 'player', pick: 2, ruleset: 'talents', level: 6 })).body;
    expect(demo).toMatchObject({ side: 'player', pick: 2, ruleset: 'talents', level: 6 });
    expect((await bob('GET', '/demo')).body.demo).toEqual(demo);
    const plain = (await bob('POST', '/demo', { side: 'player', pick: 4 })).body;
    expect(plain.ruleset).toBeUndefined();
    expect((await bob('GET', '/demo')).body.demo).toEqual(plain);
    expect((await pool.query("SELECT 1 FROM gw.character WHERE name = 'Harrow Greymane'")).rowCount).toBe(0);
  });

  it('gives each side its own to play, at every level', { timeout: 60_000 }, async () => {
    for (const level of GW_DEMO_LEVELS)
      for (const side of ['player', 'gm'] as const) {
        const { campaignId, sceneId } = await startDemo(pool, ids.Alice!, side, 0, level);
        const w = (await demoWorld(pool, campaignId, sceneId))!;
        const all = Object.keys(w.scene.tokens).map((id) => creatureOf(w, id)!);
        const mine = all.filter((c) => c.controller === String(ids.Alice)).map((c) => c.name);
        const foes = [...GW_DEMO_FOES, ...(side === 'player' ? [GW_DEMO_MORE[level]!] : [])].map((c) => c.plan.name);
        expect(all.filter((c) => c.side === 'party').map((c) => c.name)).toEqual(GW_DEMO_PARTY.map((c) => c.plan.name));
        expect(all.filter((c) => c.side === 'foe').map((c) => c.name)).toEqual(foes);
        expect(mine).toEqual(side === 'player' ? [GW_DEMO_PARTY[0]!.plan.name] : foes);
        expect(all.every((c) => c.talents && w.characters[c.id]!.sheet!.level === level)).toBe(true);
        expect(w.scene.combat!.order).toHaveLength(all.length);
        /* The newcomer moves first. */
        expect(mine).toContain(creatureOf(w, w.scene.combat!.order[w.scene.combat!.turnIndex]!)!.name);
      }
  });

  for (const side of ['player', 'gm'] as const)
    it(`is played to its end by the bot, against a ${side}`, { timeout: 120_000 }, async () => {
      const { campaignId, sceneId } = await startDemo(pool, ids.Alice!, side, 1, 3);
      const me = String(ids.Alice);
      const seat = { actor: { userId: me, role: side }, plays: (c: Creature) => c.controller === me };
      const bot = demoBot(pool, { pauseMs: 0 });
      const sessionId = await openSession(pool, ids.Alice!);
      let last = '';
      let stuck = 0;
      for (let n = 1; ; n++) {
        expect(n, 'the fight never ended').toBeLessThan(3000);
        bot.poke(campaignId, sceneId, true);
        await bot.idle();
        const w = (await demoWorld(pool, campaignId, sceneId))!;
        const up = (s: string) => Object.keys(w.scene.tokens).some((id) => ((c) => c.side === s && isAlive(c) && c.hp > 0)(creatureOf(w, id)!));
        if (!up('party') || !up('foe')) {
          expect(w.scene.combat!.round).toBeGreaterThan(1);
          break;
        }
        const intent = botStep(w, seat);
        if (!intent) expect.fail(`nobody moves: round ${w.scene.combat!.round}`);
        const r = await submitSceneIntent(pool, { accountId: ids.Alice!, sessionId, intentNo: n, campaignId, sceneId, intent: intent! });
        const key = intentKey(intent!) + (r.ok ? '' : r.code);
        stuck = key === last && !r.ok ? stuck + 1 : 0;
        last = key;
        expect(stuck).toBeLessThan(3);
      }
      bot.stop();
    });
});
