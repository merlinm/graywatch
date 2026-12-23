/*
 * Each account's own demo battle: made on request with the fight begun,
 * the account on the side it chose and the bot on the other; starting
 * again throws the old one away.
 */

import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { playersRoll, rollBy, rollChoices } from '@graywatch/engine';
import { createGateway } from '../src/gateway';
import { seedDemo } from '../src/seed';
import { deleteCampaign, loadScene, openSession } from '../src/store';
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

async function signIn(name: string) {
  const accounts = (await (await fetch(`http://${base}/api/dev/accounts`)).json()) as { accountId: number; displayName: string }[];
  const res = await fetch(`http://${base}/api/dev/signin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ accountId: accounts.find((x) => x.displayName === name)!.accountId }),
  });
  const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
  return async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`http://${base}/api${path}`, {
      method,
      headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, body: (await r.json()) as any };
  };
}

describe('the demo battle', () => {
  it('starts a private fight for the account, and starts it again in place of the old one', async () => {
    const bob = await signIn('Bob');
    const first = await bob('GET', '/demo');
    expect(first.body.demo).toBeNull();
    expect(first.body.party).toHaveLength(5);

    const asPlayer = (await bob('POST', '/demo', { side: 'player', pick: 3 })).body;
    expect(asPlayer.side).toBe('player');
    const s = (await loadScene(pool, asPlayer.campaignId, asPlayer.sceneId))!;
    expect(s.combat?.order.length).toBe(14);
    /* The newcomer's character has the first turn. */
    const tansy = s.combat!.order[s.combat!.turnIndex]!;
    expect(s.combat!.turnIndex).toBe(0);
    const named = (await pool.query('SELECT name FROM gw.character WHERE character_id = $1', [Number(tansy)])).rows[0];
    expect(named?.name).toBe('Tansy Longleap');
    const mine = Object.values(s.tokens).filter((t) => t.kind === 'character');
    expect(mine).toHaveLength(5);
    /* Each with its picture. */
    const pictures = (await pool.query("SELECT state->>'portrait' AS p FROM gw.character WHERE character_id = ANY($1)", [mine.map((t) => Number(t.id))])).rows;
    expect(pictures.every((r) => r.p?.startsWith('builtin/'))).toBe(true);
    const me = (await bob('GET', '/me')).body;
    const demo = me.campaigns.find((c: { campaignId: number }) => c.campaignId === asPlayer.campaignId);
    expect(demo.role).toBe('player');
    expect(me.characters.map((c: { name: string }) => c.name)).toContain('Tansy Longleap');
    expect((await bob('GET', '/demo')).body.demo).toEqual(asPlayer);
    expect(asPlayer.pick).toBe(3);
    /* Who rolls the newcomer's dice is theirs to say: their account's choices, then the dice menu over the map. */
    const bobId = String(me.accountId);
    expect(rollBy(s.settings, bobId, 'saves')).toBe('player');
    expect(rollChoices(s.settings).player).toBeNull();

    /* Again, as the GM: the old campaign and its characters go. */
    const asGm = (await bob('POST', '/demo', { side: 'gm' })).body;
    expect(asGm.campaignId).not.toBe(asPlayer.campaignId);
    /* As the GM, a raider has the first turn. */
    const g = (await loadScene(pool, asGm.campaignId, asGm.sceneId))!;
    /* With the bot the only player, the server rolls everything. */
    expect(playersRoll(g.settings)).toBe(false);
    expect(g.combat!.order[g.combat!.turnIndex]).toMatch(/^raider/);
    const after = (await bob('GET', '/me')).body;
    expect(after.campaigns.some((c: { campaignId: number }) => c.campaignId === asPlayer.campaignId)).toBe(false);
    expect(after.campaigns.find((c: { campaignId: number }) => c.campaignId === asGm.campaignId).role).toBe('gm');
    expect(after.characters.map((c: { name: string }) => c.name)).not.toContain('Tansy Longleap');
    /* The demo's map is the built-in one: however many demos, none is listed among anyone's maps. */
    const maps = (await bob('GET', '/maps')).body as { mine: { name: string }[]; others: { name: string }[] };
    expect([...maps.mine, ...maps.others].map((m) => m.name)).not.toContain('The broken lookout');
    /* And they are recycled: the old demo's copy went with its campaign, only the live demo's is kept. */
    await bob('POST', '/demo', { side: 'gm' });
    const copies = (await pool.query("SELECT count(*)::int AS n FROM gw.map WHERE library_id = 'broken-lookout'")).rows[0].n;
    expect(copies).toBe(1);

    /* The bot is nobody to sign in as. */
    const accounts = (await (await fetch(`http://${base}/api/dev/accounts`)).json()) as { displayName: string }[];
    expect(accounts.map((a) => a.displayName)).not.toContain('Graywatch (demo)');
    expect((await bob('POST', '/demo', { side: 'player', pick: 9 })).status).toBe(400);
  });

  it('leaves nothing behind: a demo deleted from the campaign page, or one that never finished starting', async () => {
    const alice = await signIn('Alice');
    const party = async () =>
      Number((await pool.query('SELECT count(*)::int AS n FROM gw.character ch JOIN gw.account a USING (account_id) WHERE a.bot')).rows[0].n);
    const before = await party();
    const gm = (await alice('POST', '/demo', { side: 'gm' })).body;
    expect(await party()).toBe(before + 5);
    const aliceId = Number((await pool.query('SELECT account_id FROM gw.campaign WHERE campaign_id = $1', [gm.campaignId])).rows[0].account_id);

    /* Alice deletes it herself: its party goes there and then. */
    const sessionId = await openSession(pool, aliceId);
    expect(await deleteCampaign(pool, { accountId: aliceId, sessionId, intentNo: 1 }, gm.campaignId)).toBe(true);
    expect(await party()).toBe(before);
    expect((await pool.query('SELECT count(*)::int AS n FROM gw.demo_made WHERE campaign_id = $1', [gm.campaignId])).rows[0].n).toBe(0);

    /* One that stopped half way (written down, never finished) goes with the next. */
    const half = (await alice('POST', '/demo', { side: 'player', pick: 0 })).body;
    await pool.query('DELETE FROM gw.demo WHERE campaign_id = $1', [half.campaignId]);
    await alice('POST', '/demo', { side: 'gm' });
    expect((await pool.query('SELECT count(*)::int AS n FROM gw.campaign WHERE campaign_id = $1', [half.campaignId])).rows[0].n).toBe(0);
    expect(await party()).toBe(before + 5);
    expect((await alice('GET', '/me')).body.characters.map((c: { name: string }) => c.name)).not.toContain('Garrick Thornfield');
  });
});
