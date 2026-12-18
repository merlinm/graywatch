/* Lore: the GM's handouts and guides, revealed to the players, and the built-in campaign packages that bring them. */

import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createGateway } from '../src/gateway';
import { campaignPackages, loreTitle } from '../src/lore';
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
  accountId = 0;
  async raw(method: string, path: string, body?: Buffer | string, type = 'application/json') {
    const res = await fetch(`http://${base}${path}`, { method, headers: { 'content-type': type, cookie: this.cookie }, body: body as BodyInit | undefined });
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
    this.accountId = accounts.find((x) => x.displayName === name)!.accountId;
    expect((await this.call('POST', '/api/dev/signin', { accountId: this.accountId })).status).toBe(200);
  }
  /* A page listening to the campaign: the lore messages it hears. */
  async listen(campaignId: number): Promise<{ heard: any[]; close(): void }> {
    const ws = new WebSocket(`ws://${base}/ws`, { headers: { cookie: this.cookie } });
    const heard: any[] = [];
    await new Promise<void>((ok, bad) => {
      ws.on('error', bad);
      ws.on('message', (d) => {
        const m = JSON.parse(String(d));
        if (m.op === 'hello') ws.send(JSON.stringify({ op: 'campaign', campaignId }));
        if (m.op === 'listening') ok();
        if (m.op === 'lore') heard.push(m);
      });
    });
    return { heard, close: () => ws.close() };
  }
  async intent(target: unknown, intent: unknown) {
    const s = (await this.call('POST', '/api/sessions')).body as { sessionId: number; nextIntentNo: number };
    return (await this.call('POST', '/api/intents', { sessionId: s.sessionId, intentNo: s.nextIntentNo, target, intent })).body;
  }
}

const until = async (f: () => boolean) => {
  for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20));
};

describe('lore', () => {
  it('lets the GM add text and pictures, and shows players only what was revealed to them', async () => {
    const [gm, alice, bob] = [new Browser(), new Browser(), new Browser()];
    await gm.signIn('Morgan');
    await alice.signIn('Alice');
    await bob.signIn('Bob');

    const notice = await gm.call('POST', '/api/campaigns/1/lore', { title: 'The Tithe Notice', body: '# The Tithe Notice\n\n*Posted.*' });
    expect(notice.status).toBe(200);
    const guide = await gm.call('POST', '/api/campaigns/1/lore', { title: 'Secrets', body: 'For the GM.', gmOnly: true });
    const pic = await gm.raw(
      'POST',
      '/api/campaigns/1/lore/picture?title=The%20Vale',
      await sharp({ create: { width: 900, height: 600, channels: 3, background: '#8a7' } })
        .png()
        .toBuffer(),
      'image/png',
    );
    const map = ((await pic.json()) as { id: number }).id;
    expect((await alice.call('POST', '/api/campaigns/1/lore', { title: 'Mine', body: 'x' })).status).toBe(403);
    expect((await gm.call('POST', '/api/campaigns/1/lore', { title: '  ', body: 'x' })).status).toBe(400);

    /* The GM sees all of it, in order; a player nothing yet. */
    const all = (await gm.call('GET', '/api/campaigns/1/lore')).body.lore;
    expect(all.map((l: any) => [l.title, l.kind, l.gmOnly, l.revealedAll])).toEqual([
      ['The Tithe Notice', 'text', false, false],
      ['Secrets', 'text', true, false],
      ['The Vale', 'image', false, false],
    ]);
    expect((await alice.call('GET', '/api/campaigns/1/lore')).body.lore).toEqual([]);
    expect((await alice.call('GET', `/api/campaigns/1/lore/${notice.body.id}`)).status).toBe(404);
    expect((await alice.raw('GET', `/api/campaigns/1/lore/${map}/picture`)).status).toBe(404);

    /* Revealed to Alice alone: her page is told to show it; Bob's page only to read the list again. */
    const [aPage, bPage] = [await alice.listen(1), await bob.listen(1)];
    expect((await gm.call('POST', `/api/campaigns/1/lore/${map}/reveal`, { to: [alice.accountId] })).status).toBe(200);
    await until(() => aPage.heard.length > 0 && bPage.heard.length > 0);
    expect(aPage.heard).toEqual([{ op: 'lore', campaignId: 1, loreId: map, shown: true }]);
    expect(bPage.heard).toEqual([{ op: 'lore', campaignId: 1, loreId: map, shown: false }]);
    expect((await alice.call('GET', '/api/campaigns/1/lore')).body.lore.map((l: any) => l.title)).toEqual(['The Vale']);
    expect((await bob.call('GET', '/api/campaigns/1/lore')).body.lore).toEqual([]);
    const got = await alice.raw('GET', `/api/campaigns/1/lore/${map}/picture`);
    expect(got.headers.get('content-type')).toBe('image/webp');
    expect((await gm.call('GET', '/api/campaigns/1/lore')).body.lore[2].revealedTo).toEqual([alice.accountId]);

    /* Revealed to all: everyone reads it; GM-only lore cannot be revealed, nor shown to someone outside the campaign. */
    expect((await gm.call('POST', `/api/campaigns/1/lore/${notice.body.id}/reveal`, {})).status).toBe(200);
    expect((await bob.call('GET', `/api/campaigns/1/lore/${notice.body.id}`)).body).toEqual({
      id: notice.body.id,
      title: 'The Tithe Notice',
      kind: 'text',
      gmOnly: false,
      body: '# The Tithe Notice\n\n*Posted.*',
    });
    expect((await gm.call('POST', `/api/campaigns/1/lore/${guide.body.id}/reveal`, {})).status).toBe(400);
    expect((await gm.call('POST', `/api/campaigns/1/lore/${map}/reveal`, { to: [gm.accountId] })).status).toBe(400);
    expect((await bob.call('POST', `/api/campaigns/1/lore/${map}/reveal`, {})).status).toBe(403);

    /* Renamed, then hidden again: gone from the players; made GM-only, it cannot be seen by them either. */
    expect((await gm.call('PUT', `/api/campaigns/1/lore/${notice.body.id}`, { title: 'A Notice' })).status).toBe(200);
    expect((await bob.call('GET', '/api/campaigns/1/lore')).body.lore.map((l: any) => l.title)).toEqual(['A Notice']);
    expect((await gm.call('POST', `/api/campaigns/1/lore/${notice.body.id}/hide`)).status).toBe(200);
    expect((await bob.call('GET', '/api/campaigns/1/lore')).body.lore).toEqual([]);
    expect((await gm.call('PUT', `/api/campaigns/1/lore/${map}`, { gmOnly: true })).status).toBe(200);
    expect((await alice.call('GET', '/api/campaigns/1/lore')).body.lore).toEqual([]);

    expect((await gm.call('DELETE', `/api/campaigns/1/lore/${guide.body.id}`)).status).toBe(200);
    expect((await gm.call('GET', '/api/campaigns/1/lore')).body.lore.map((l: any) => l.title)).toEqual(['A Notice', 'The Vale']);
    aPage.close();
    bPage.close();
  });

  it('adds a built-in campaign’s lore, and brings it up to date when added again', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const packages = (await gm.call('GET', '/api/packages')).body.packages;
    const tithe = packages.find((p: any) => p.id === 'the-tithe-cart');
    expect(tithe).toMatchObject({ title: 'The Tithe Cart', levels: '1 to 3' });
    const before = (await gm.call('GET', '/api/campaigns/1/lore')).body.lore.length;
    const added = await gm.call('POST', '/api/campaigns/1/packages/the-tithe-cart');
    expect(added.status).toBe(200);
    expect(added.body.scenes[0]).toMatchObject({ name: 'Millrace', library: 'crossroads-village' });
    const lore = (await gm.call('GET', '/api/campaigns/1/lore')).body.lore;
    expect(lore.length).toBe(before + tithe.lore);
    const primer = lore.find((l: any) => l.title === 'The Free Lands');
    expect(primer).toMatchObject({ gmOnly: false, packageRef: 'the-tithe-cart/players/01-the-free-lands.md' });
    expect(lore.find((l: any) => l.title === 'Secrets of the Crown')).toMatchObject({ gmOnly: true });
    /* A picture takes its title from campaign.json. */
    expect(lore.find((l: any) => l.title === 'Map of the Lantern Vale')).toMatchObject({ kind: 'image', gmOnly: false });
    /* Again: the same lore, brought up to date, still shown to whom it was shown. */
    await gm.call('POST', `/api/campaigns/1/lore/${primer.id}/reveal`, {});
    await gm.call('POST', '/api/campaigns/1/packages/the-tithe-cart');
    const again = (await gm.call('GET', '/api/campaigns/1/lore')).body.lore;
    expect(again.length).toBe(lore.length);
    expect(again.find((l: any) => l.id === primer.id).revealedAll).toBe(true);
    expect((await gm.call('POST', '/api/campaigns/1/packages/no-such')).status).toBe(404);
  });

  it('keeps the GM’s guide, the GM’s alone, and adds a built-in campaign’s without losing the GM’s changes', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const { campaignId } = (await gm.call('POST', '/api/campaigns', { name: 'Guided' })).body;
    expect((await gm.call('GET', `/api/campaigns/${campaignId}/guide`)).body.guide).toEqual({ areas: [], events: [], npcs: [], puzzles: [] });
    const npc = { id: 'n1', name: 'Old Wen', scene: 'Village', role: 'the miller', info: 'Knows the ford.', dialog: 'Gruff.' };
    const put = await gm.call('PUT', `/api/campaigns/${campaignId}/guide`, { guide: { npcs: [npc] } });
    expect(put.status).toBe(200);
    expect(put.body.guide.npcs).toEqual([npc]);
    expect((await gm.call('PUT', `/api/campaigns/${campaignId}/guide`, { guide: { npcs: [{ id: 'x' }] } })).status).toBe(400);
    const alice = new Browser();
    await alice.signIn('Alice');
    expect((await alice.call('GET', `/api/campaigns/${campaignId}/guide`)).status).not.toBe(200);
    const tithe = campaignPackages().find((p) => p.id === 'the-tithe-cart')!;
    if (tithe.guide) {
      await gm.call('POST', `/api/campaigns/${campaignId}/packages/the-tithe-cart`);
      const g = (await gm.call('GET', `/api/campaigns/${campaignId}/guide`)).body.guide;
      expect(g.npcs.length).toBeGreaterThan(1);
      const first = g.npcs.find((n: any) => n.id !== 'n1');
      first.info = 'The GM wrote this.';
      await gm.call('PUT', `/api/campaigns/${campaignId}/guide`, { guide: g });
      await gm.call('POST', `/api/campaigns/${campaignId}/packages/the-tithe-cart`);
      const again = (await gm.call('GET', `/api/campaigns/${campaignId}/guide`)).body.guide;
      expect(again.npcs.length).toBe(g.npcs.length);
      expect(again.npcs.find((n: any) => n.id === first.id).info).toBe('The GM wrote this.');
    }
  });

  it('deletes a campaign whole, its lore and pictures with it', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const { campaignId } = (await gm.call('POST', '/api/campaigns', { name: 'Short-lived' })).body;
    expect((await gm.call('POST', `/api/campaigns/${campaignId}/packages/the-tithe-cart`)).status).toBe(200);
    const lore = (await gm.call('GET', `/api/campaigns/${campaignId}/lore`)).body.lore;
    const map = lore.find((l: any) => l.kind === 'image');
    await gm.call('POST', `/api/campaigns/${campaignId}/lore/${lore[0].id}/reveal`, {});
    expect((await gm.intent({ deleteCampaign: true, campaignId }, { type: 'campaign.delete' })).ok).toBe(true);
    expect((await pool.query('SELECT count(*)::int AS n FROM gw.lore WHERE campaign_id = $1', [campaignId])).rows[0].n).toBe(0);
    expect((await pool.query('SELECT count(*)::int AS n FROM gw.campaign_asset WHERE campaign_id = $1', [campaignId])).rows[0].n).toBe(0);
    expect((await gm.raw('GET', `/api/campaigns/${campaignId}/lore/${map.id}/picture`)).status).toBe(404);
  });

  it('titles lore from its first heading, else its file name', () => {
    expect(loreTitle('02-the-tithe-notice.md', 'intro\n\n# The Tithe Notice\n\ntext')).toBe('The Tithe Notice');
    expect(loreTitle('03_old-letter.txt', 'no heading')).toBe('Old letter');
    expect(loreTitle('region map.png')).toBe('Region map');
    expect(campaignPackages().map((p) => p.id)).toEqual(expect.arrayContaining(['the-tithe-cart', 'the-unlit-lanterns', 'the-gray-watch']));
  });
});
