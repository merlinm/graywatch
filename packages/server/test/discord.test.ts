/* A campaign's Discord channel: the GM sets it; the table's chat, rolls and turns go there as picked; secrets never do. */

import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DiscordMessage } from '../src/discord';
import { createGateway } from '../src/gateway';
import { seedDemo } from '../src/seed';
import { newPool, resetDb } from './db';

const pool = newPool();
let gateway: ReturnType<typeof createGateway>;
let base = '';
const posted: { url: string; m: DiscordMessage }[] = [];
let answer = 204;

beforeAll(async () => {
  await resetDb(pool);
  await seedDemo(pool);
  gateway = createGateway({
    pool,
    devSignIn: true,
    publicUrl: 'https://play.test/',
    discordPost: async (url, m) => {
      posted.push({ url, m });
      return { status: answer };
    },
  });
  await new Promise<void>((r) => gateway.server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(gateway.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await gateway.close();
  await pool.end();
});

class Browser {
  cookie = '';
  accountId = 0;
  async call(method: string, path: string, body?: unknown) {
    const res = await fetch(`http://${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!;
    return { status: res.status, body: (await res.json()) as any };
  }
  async signIn(name: string) {
    const accounts = (await this.call('GET', '/api/dev/accounts')).body as { accountId: number; displayName: string }[];
    this.accountId = accounts.find((x) => x.displayName === name)!.accountId;
    expect((await this.call('POST', '/api/dev/signin', { accountId: this.accountId })).status).toBe(200);
  }
  async intent(intent: unknown) {
    const s = (await this.call('POST', '/api/sessions')).body as { sessionId: number; nextIntentNo: number };
    return (await this.call('POST', '/api/intents', { sessionId: s.sessionId, intentNo: s.nextIntentNo, target: { campaignId: 1, sceneId: 1 }, intent })).body;
  }
}

const until = async (f: () => boolean) => {
  for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20));
};
const HOOK = 'https://discord.com/api/webhooks/123456789/secret-Part_x';

describe('discord', () => {
  it('lets the GM alone set the channel, and never shows the address back', async () => {
    const [gm, alice] = [new Browser(), new Browser()];
    await gm.signIn('Morgan');
    await alice.signIn('Alice');

    expect((await gm.call('GET', '/api/campaigns/1/discord')).body).toMatchObject({ webhookId: null, active: true, sends: ['chat'] });
    const choices = { active: true, sends: ['chat', 'rolls'] };
    expect((await alice.call('PUT', '/api/campaigns/1/discord', { webhookUrl: HOOK, ...choices })).status).toBe(403);
    expect((await alice.call('GET', '/api/campaigns/1/discord')).status).toBe(403);
    expect((await gm.call('PUT', '/api/campaigns/1/discord', { webhookUrl: 'https://example.com/api/webhooks/1/x', ...choices })).status).toBe(400);
    expect((await gm.call('PUT', '/api/campaigns/1/discord', { webhookUrl: HOOK, active: true, sends: ['chat', 'gossip'] })).status).toBe(400);
    expect((await gm.call('PUT', '/api/campaigns/1/discord', { webhookUrl: HOOK, ...choices })).status).toBe(200);

    const got = await gm.call('GET', '/api/campaigns/1/discord');
    expect(got.body).toEqual({ webhookId: '123456789', active: true, sends: ['chat', 'rolls'], error: null });
    expect(JSON.stringify(got.body)).not.toContain('secret');
    expect((await alice.call('GET', '/api/scenes/1/1')).body.discordChat).toBe(true);

    const tried = await gm.call('POST', '/api/campaigns/1/discord/test');
    expect(tried.body).toEqual({ ok: true, error: null });
    expect(posted.pop()).toMatchObject({ url: HOOK, m: { username: 'Graywatch' } });
  });

  it('posts chat and open rolls under the speaker, and keeps secret rolls back', async () => {
    const [gm, alice] = [new Browser(), new Browser()];
    await gm.signIn('Morgan');
    await alice.signIn('Alice');
    /* Alice's character's picture: its token, and her picture on Discord. */
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#c03' } })
      .png()
      .toBuffer();
    const view = (await gm.call('GET', '/api/scenes/1/1')).body;
    const mine = Object.keys(view.scene.tokens).find((id) => String(view.characters[id]?.ownerId) === String(alice.accountId))!;
    const up = await fetch(`http://${base}/api/characters/${mine}/pictures`, {
      method: 'POST',
      headers: { 'content-type': 'image/png', cookie: alice.cookie },
      body: new Uint8Array(png),
    });
    const { art } = (await up.json()) as { art: string };
    const s = (await alice.call('POST', '/api/sessions')).body as { sessionId: number; nextIntentNo: number };
    const portrait = { sessionId: s.sessionId, intentNo: s.nextIntentNo, target: { characterId: Number(mine) }, intent: { type: 'character.portrait', art } };
    expect((await alice.call('POST', '/api/intents', portrait)).body.ok).toBe(true);
    posted.length = 0;

    expect((await alice.intent({ type: 'chat', text: 'Hello @everyone' })).ok).toBe(true);
    expect((await gm.intent({ type: 'roll', dice: '1d20', secret: true, label: 'Hidden' })).ok).toBe(true);
    expect((await gm.intent({ type: 'roll', dice: '2d6+1', label: 'Damage' })).ok).toBe(true);
    await until(() => posted.length >= 2);
    await new Promise((r) => setTimeout(r, 50));

    /* Alice speaks as her character on the map, its token as the picture; the GM as themself. */
    expect(posted.map((p) => p.m.username)).toEqual([expect.stringMatching(/^.+ \(Alice\)$/), 'Morgan']);
    expect(posted[0]!.m.content).toBe('Hello @everyone');
    expect(posted[1]!.m.content).toMatch(/^🎲 Morgan, Damage: 2d6\+1 → \[\d+, \d+\] = \d+$/);
    /* Discord fetches the picture without signing in; the link is signed, and a guessed one finds nothing. */
    const avatar = posted[0]!.m.avatar_url!;
    expect(avatar).toMatch(new RegExp(`^https://play\\.test/api/discord-avatar/1/${art}/${mine}/[\\w-]+$`));
    const at = avatar.slice('https://play.test'.length);
    const pic = await fetch(`http://${base}${at}`);
    expect([pic.status, pic.headers.get('content-type')]).toEqual([200, 'image/webp']);
    expect((await fetch(`http://${base}${at.slice(0, -3)}xyz`)).status).toBe(404);
    expect(JSON.stringify(posted)).not.toContain('Hidden');

    /* Under fog, a creature none of the party sees is "something", as in the players' log (the GM puts the archer out of their sight). */
    const archer = { type: 'roll', check: { creatureId: 'g3', kind: 'ability', key: 'dex' } };
    expect((await gm.intent({ type: 'gm.set', targetId: 'g3', set: { pos: { x: 37, y: 2 } } })).ok).toBe(true);
    expect((await gm.intent({ type: 'fog.set', on: false })).ok).toBe(true);
    posted.length = 0;
    expect((await gm.intent(archer)).ok).toBe(true);
    expect((await gm.intent({ type: 'fog.set', on: true })).ok).toBe(true);
    expect((await gm.intent(archer)).ok).toBe(true);
    await until(() => posted.length >= 1 && posted[0]!.m.content.includes('\n'));
    await new Promise((r) => setTimeout(r, 50));
    expect(
      posted
        .map((p) => p.m.content)
        .join('\n')
        .split('\n')
        .map((l) => l.split(',')[0]),
    ).toEqual(['🎲 Goblin archer', '🎲 something']);
  });

  it('keeps chat in the game when it does not go, notes a failing channel, posts the kinds picked, pauses, and lets the GM take it away', async () => {
    const [gm, alice] = [new Browser(), new Browser()];
    await gm.signIn('Morgan');
    await alice.signIn('Alice');
    posted.length = 0;

    expect((await gm.call('PUT', '/api/campaigns/1/discord', { webhookUrl: null, active: true, sends: ['rolls', 'turns', 'combat'] })).status).toBe(200);
    expect((await alice.call('GET', '/api/scenes/1/1')).body.discordChat).toBe(false);
    expect((await alice.intent({ type: 'chat', text: 'only here' })).ok).toBe(true);
    answer = 404;
    expect((await alice.intent({ type: 'roll', dice: '1d4' })).ok).toBe(true);
    await until(() => posted.length >= 1);
    await new Promise((r) => setTimeout(r, 50));
    answer = 204;
    expect(posted.map((p) => p.m.content).join()).not.toContain('only here');
    expect((await gm.call('GET', '/api/campaigns/1/discord')).body.error).toMatch(/no longer knows/);

    /* Combat and turns, as the game's log words them; paused, nothing goes. */
    posted.length = 0;
    expect((await gm.intent({ type: 'combat.start' })).ok).toBe(true);
    await until(() => posted.length >= 1);
    await new Promise((r) => setTimeout(r, 50));
    expect(posted[0]!.m.username).toBe('Graywatch');
    expect(posted[0]!.m.content).toMatch(
      /^Combat! Initiative: [^\n]*(\nRound 1: .+'s turn)?$/,
    ); /* the first turn may be a hidden creature's, which does not go */
    expect((await gm.call('PUT', '/api/campaigns/1/discord', { webhookUrl: null, active: false, sends: ['chat', 'combat'] })).status).toBe(200);
    expect((await alice.call('GET', '/api/scenes/1/1')).body.discordChat).toBe(false);
    posted.length = 0;
    expect((await gm.intent({ type: 'combat.end' })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    expect(posted).toEqual([]);

    expect((await gm.call('PUT', '/api/campaigns/1/discord', { webhookUrl: '', active: true, sends: [] })).status).toBe(200);
    expect((await gm.call('GET', '/api/campaigns/1/discord')).body.webhookId).toBeNull();
    posted.length = 0;
    expect((await alice.intent({ type: 'chat', text: 'quiet now' })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    expect(posted).toEqual([]);
  });
});
