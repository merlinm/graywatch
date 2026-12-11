/* Token pictures, which belong to a campaign, through the gateway. */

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

  it('keeps a map picture’s shape, shrinking only what is larger than 4096 px', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const { art } = (await (await gm.raw('POST', '/api/campaigns/1/assets/map', await png('#456', 1600, 1000), 'image/png')).json()) as { art: string };
    const meta = await sharp(Buffer.from(await (await gm.raw('GET', `/api/campaigns/1/assets/${art.slice(1)}`)).arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 1600, 1000]);
    const big = (await (await gm.raw('POST', '/api/campaigns/1/assets/map', await png('#654', 6000, 3000), 'image/png')).json()) as { art: string };
    const m2 = await sharp(Buffer.from(await (await gm.raw('GET', `/api/campaigns/1/assets/${big.art.slice(1)}`)).arrayBuffer())).metadata();
    expect([m2.width, m2.height]).toEqual([4096, 2048]);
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
