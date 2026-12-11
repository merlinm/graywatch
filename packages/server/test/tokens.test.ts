/* Token pictures and the GM's token library, through the gateway. */

import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGateway } from '../src/gateway';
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
    expect((await this.call('POST', '/api/dev/signin', { accountId: accounts.find((x) => x.displayName === name)!.accountId })).status).toBe(200);
  }
}

const png = (colour: string, w = 600, h = 400) =>
  sharp({ create: { width: w, height: h, channels: 3, background: colour } })
    .png()
    .toBuffer();

describe('token pictures', () => {
  it('re-encodes uploads as 256 px WebP, keeps them per campaign, and shows them to members only', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const outsider = new Browser();
    await outsider.call('POST', '/api/dev/signin', { accountId: (await pool.query("SELECT gw.account_create('Zed') AS id")).rows[0].id });

    const up = await gm.raw('POST', '/api/campaigns/1/assets', await png('#c03'), 'image/png');
    expect(up.status).toBe(200);
    const { art } = (await up.json()) as { art: string };
    expect(art).toBe('c1');
    /* The same picture again is the same asset. */
    expect(await (await gm.raw('POST', '/api/campaigns/1/assets', await png('#c03'), 'image/png')).json()).toEqual({ art: 'c1' });

    const got = await alice.raw('GET', '/api/campaigns/1/assets/1');
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/webp');
    const meta = await sharp(Buffer.from(await got.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 256, 256]);
    expect((await outsider.raw('GET', '/api/campaigns/1/assets/1')).status).toBe(404);
    expect((await alice.raw('POST', '/api/campaigns/1/assets', await png('#0c3'), 'image/png')).status).toBe(403);
    expect((await gm.raw('POST', '/api/campaigns/1/assets', Buffer.from('<svg/>'), 'image/svg+xml')).status).toBe(400);
  });

  it('keeps library tokens private, and copies their pictures into a campaign and back', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const bob = new Browser();
    await bob.signIn('Bob');
    const { assetId } = (await (await gm.raw('POST', '/api/library/assets', await png('#33c'), 'image/png')).json()) as { assetId: number };
    expect(assetId).toBe(1);
    const stats = { name: 'x', id: 'g1', hp: 3, sizeFt: 5, ac: 13, maxHp: 9, speedFt: 30 };
    const made = await gm.call('POST', '/api/library/tokens', { name: 'Bog goblin', stats, artAssetId: assetId });
    expect(made.body).toEqual({ tokenId: 1, artAssetId: 1 });
    const list = (await gm.call('GET', '/api/library/tokens')).body;
    expect(list).toEqual([{ tokenId: 1, name: 'Bog goblin', stats: { name: 'Bog goblin', sizeFt: 5, ac: 13, maxHp: 9, speedFt: 30 }, artAssetId: 1 }]);
    expect((await bob.call('GET', '/api/library/tokens')).body).toEqual([]);
    expect((await bob.raw('GET', '/api/library/assets/1')).status).toBe(404);
    expect((await bob.call('PUT', '/api/library/tokens/1', { name: 'Mine', stats })).status).toBe(404);
    expect((await gm.call('POST', '/api/library/tokens', { name: 'Bad', stats, artAssetId: 99 })).status).toBe(404);

    /* Placing it: the picture is copied into the campaign. */
    const imp = await gm.call('POST', '/api/campaigns/1/assets/import', { assetId: 1 });
    expect(imp.body).toEqual({ art: 'c2' });
    expect((await bob.call('POST', '/api/campaigns/1/assets/import', { assetId: 1 })).status).toBe(403);
    /* Saving a map token to the library brings its campaign picture along (the same image: no copy). */
    const saved = await gm.call('POST', '/api/library/tokens', { name: 'Crypt goblin', stats, campaignArt: { campaignId: 1, assetId: 2 } });
    expect(saved.body).toEqual({ tokenId: 2, artAssetId: 1 });
    expect((await bob.call('POST', '/api/library/tokens', { name: 'Steal', stats, campaignArt: { campaignId: 1, assetId: 2 } })).status).toBe(403);

    expect((await gm.call('PUT', '/api/library/tokens/2', { name: 'Crypt goblin boss', stats: { ...stats, ac: 15 } })).body).toEqual({
      tokenId: 2,
      artAssetId: null,
    });
    expect((await gm.call('DELETE', '/api/library/tokens/1')).body).toEqual({ ok: true });
    expect((await gm.call('DELETE', '/api/library/tokens/1')).status).toBe(404);
    expect((await gm.call('GET', '/api/library/tokens')).body.map((t: { name: string }) => t.name)).toEqual(['Crypt goblin boss']);
  });

  it('drops a campaign’s pictures with the campaign', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const { campaignId } = (await gm.call('POST', '/api/campaigns', { name: 'Short-lived' })).body;
    await gm.raw('POST', `/api/campaigns/${campaignId}/assets`, await png('#999'), 'image/png');
    const count = async () => Number((await pool.query('SELECT count(*) AS n FROM gw.campaign_asset WHERE campaign_id = $1', [campaignId])).rows[0].n);
    expect(await count()).toBe(1);
    await pool.query('DELETE FROM gw.campaign WHERE campaign_id = $1', [campaignId]);
    expect(await count()).toBe(0);
  });
});
