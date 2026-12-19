/* Token pictures, which belong to a campaign, through the gateway. */

import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { MAP_LIMITS } from '@graywatch/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PICTURE_LIMITS, tokenImage } from '../src/assets';
import { createGateway } from '../src/gateway';
import { libraryMap } from '../src/mapLibrary';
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

  it('keeps a character’s own pictures with the character: its owner and its GM add them, its campaign sees them', async () => {
    const [gm, alice, bob, outsider] = [new Browser(), new Browser(), new Browser(), new Browser()];
    await gm.signIn('Morgan');
    await alice.signIn('Alice');
    await bob.signIn('Bob');
    await outsider.call('POST', '/api/dev/signin', { accountId: (await pool.query("SELECT gw.account_create('Yan') AS id")).rows[0].id });
    const id = (
      await pool.query(
        `SELECT c.character_id AS id FROM gw.character c JOIN gw.account a USING (account_id)
         WHERE a.display_name = 'Alice' AND c.campaign_id = 1 ORDER BY c.character_id LIMIT 1`,
      )
    ).rows[0].id;

    const up = await alice.raw('POST', `/api/characters/${id}/pictures`, await png('#36c'), 'image/png');
    expect(await up.json()).toEqual({ art: 'p1' });
    expect(await (await gm.raw('POST', `/api/characters/${id}/pictures`, await png('#3c6'), 'image/png')).json()).toEqual({ art: 'p2' });
    expect((await bob.raw('POST', `/api/characters/${id}/pictures`, await png('#c63'), 'image/png')).status).toBe(403);
    expect((await outsider.raw('POST', `/api/characters/${id}/pictures`, await png('#c63'), 'image/png')).status).toBe(404);

    const got = await bob.raw('GET', `/api/characters/${id}/pictures/1`);
    expect([got.status, got.headers.get('content-type')]).toEqual([200, 'image/webp']);
    expect((await outsider.raw('GET', `/api/characters/${id}/pictures/1`)).status).toBe(404);
    expect((await alice.raw('GET', `/api/characters/${id}/pictures/9`)).status).toBe(404);
  });

  it('keeps a token picture within the stored size by lowering its quality, and refuses uploads past the cap', async () => {
    /* Noise hardly compresses, so a 256 px square of it is the biggest a token picture gets. */
    const noise = Buffer.alloc(600 * 600 * 3);
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
    const pic = await sharp(noise, { raw: { width: 600, height: 600, channels: 3 } })
      .png()
      .toBuffer();
    const roomy = await tokenImage(pic, 1 << 20);
    const kept = await tokenImage(pic, roomy.bytes.length >> 1);
    expect(kept.bytes.length).toBeLessThanOrEqual(roomy.bytes.length >> 1);
    expect((await sharp(kept.bytes).metadata()).width).toBe(256);

    const gm = new Browser();
    await gm.signIn('Morgan');
    const big = await gm.raw('POST', '/api/campaigns/1/assets', Buffer.alloc(PICTURE_LIMITS.tokenUpload + 1), 'image/png');
    expect([big.status, ((await big.json()) as any).message]).toEqual([413, 'pictures can be at most 2 MB']);
  });

  it('draws an SVG upload into a WebP, and never serves the SVG itself', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><script>alert(1)</script><circle cx="16" cy="16" r="15" fill="#3a6"/></svg>',
    );
    const up = await gm.raw('POST', '/api/campaigns/1/assets', svg, 'image/svg+xml');
    expect(up.status).toBe(200);
    const { art } = (await up.json()) as { art: string };
    const got = await gm.raw('GET', `/api/campaigns/1/assets/${art.slice(1)}`);
    expect(got.headers.get('content-type')).toBe('image/webp');
    const meta = await sharp(Buffer.from(await got.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 256, 256]);
    expect((await gm.raw('POST', '/api/campaigns/1/assets', Buffer.from('<svg nonsense'), 'image/svg+xml')).status).toBe(400);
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

  it('lists the campaign’s pictures by kind, and keeps the GM’s own picture for a library monster', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const token = ((await (await gm.raw('POST', '/api/campaigns/1/assets', await png('#a52'), 'image/png')).json()) as { art: string }).art;
    const map = ((await (await gm.raw('POST', '/api/campaigns/1/assets/map', await png('#25a', 800, 500), 'image/png')).json()) as { art: string }).art;
    const list = (await alice.call('GET', '/api/campaigns/1/assets')).body.pictures as { art: string; kind: string }[];
    expect(list.find((p) => p.art === token)?.kind).toBe('token');
    expect(list.find((p) => p.art === map)?.kind).toBe('map');

    const set = (body: unknown, who = gm) => who.call('PUT', '/api/campaigns/1/monster-art', body);
    expect((await set({ sourceRef: 'srd51:monster:goblin', art: token }, alice)).status).toBe(403);
    expect((await set({ sourceRef: 'srd51:monster:nothing', art: token })).status).toBe(400);
    expect((await set({ sourceRef: 'srd51:monster:goblin', art: 'http://x/y.png' })).status).toBe(400);
    expect((await set({ sourceRef: 'srd51:monster:goblin', art: 'c999' })).status).toBe(404);
    expect((await set({ sourceRef: 'srd51:monster:goblin', art: token })).status).toBe(200);
    expect((await set({ sourceRef: 'srd51:monster:orc', art: 'builtin/ogre.svg' })).status).toBe(200);
    expect((await alice.call('GET', '/api/campaigns/1')).body.monsterArt).toEqual({ 'srd51:monster:goblin': token, 'srd51:monster:orc': 'builtin/ogre.svg' });
    expect((await set({ sourceRef: 'srd51:monster:orc', art: null })).status).toBe(200);
    expect((await gm.call('GET', '/api/campaigns/1')).body.monsterArt).toEqual({ 'srd51:monster:goblin': token });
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

describe('maps added to a campaign', () => {
  const intent = async (b: Browser, target: unknown, body: unknown) => {
    const s = (await b.call('POST', '/api/sessions')).body as { sessionId: number; nextIntentNo: number };
    return b.call('POST', '/api/intents', { sessionId: s.sessionId, intentNo: s.nextIntentNo, target, intent: body });
  };

  it('opens a map of the given size with its picture, for the GM only, and lists it on the campaign', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const { art } = (await (await gm.raw('POST', '/api/campaigns/1/assets/map', await png('#357', 1200, 800), 'image/png')).json()) as { art: string };
    const open = { type: 'scene.open', name: 'Old Mill', widthFt: 60, heightFt: 40, background: art };

    const r = await intent(gm, { campaignId: 1, newScene: true }, open);
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    const sceneId = r.body.sceneId as number;
    expect(sceneId).toBeGreaterThan(0);

    const scene = (await gm.call('GET', `/api/scenes/1/${sceneId}`)).body;
    expect([scene.scene.background, scene.map.width, scene.map.height]).toEqual([art, 60, 40]);
    const listed = (await gm.call('GET', '/api/campaigns/1')).body.scenes.find((s: { sceneId: number }) => s.sceneId === sceneId);
    expect(listed).toMatchObject({ name: 'Old Mill', background: art, widthFt: 60, heightFt: 40 });
    /* Players see only the map they are on, until the GM moves them. */
    expect((await alice.call('GET', '/api/campaigns/1')).body.scenes.some((s: { sceneId: number }) => s.sceneId === sceneId)).toBe(false);

    const refused = await intent(alice, { campaignId: 1, newScene: true }, { ...open, name: 'Mine' });
    expect(refused.body).toMatchObject({ ok: false, code: 'forbidden' });
    expect((await intent(gm, { campaignId: 1, newScene: true }, { ...open, widthFt: 62 })).status).toBe(400);
    expect((await intent(gm, { campaignId: 1, newScene: true }, { ...open, heightFt: MAP_LIMITS.maxFt + 5 })).status).toBe(400);
    expect((await intent(gm, { campaignId: 1, newScene: true }, { ...open, name: ' ' })).status).toBe(400);
  });

  it('lists the map library, and opens a library map with its walls, picture and heights', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const maps = (await gm.call('GET', '/api/maps/library')).body.maps as { id: string; name: string; picture: string; widthFt: number }[];
    expect(maps.map((m) => m.id).slice(0, 4)).toEqual(['crypt-hall', 'flooded-ossuary', 'millbrook-village', 'goblin-warren']);
    expect(maps.every((m) => m.picture.startsWith('builtin/') && m.widthFt > 0)).toBe(true);

    const crypt = await intent(gm, { campaignId: 1, newScene: true }, { type: 'scene.open', name: '', library: 'crypt-hall' });
    expect(crypt.body.ok).toBe(true);
    const c = (await gm.call('GET', `/api/scenes/1/${crypt.body.sceneId}`)).body;
    expect([c.scene.name, c.scene.background, c.map.width, c.map.terrain]).toEqual([
      'The crypt hall',
      'builtin/map-crypt-hall.webp',
      80,
      libraryMap('crypt-hall')!.map.terrain,
    ]);

    const village = await intent(gm, { campaignId: 1, newScene: true }, { type: 'scene.open', name: 'Our village', library: 'millbrook-village' });
    expect(village.body.ok).toBe(true);
    const v = (await gm.call('GET', `/api/scenes/1/${village.body.sceneId}`)).body;
    expect(v.scene.name).toBe('Our village');
    expect(v.scene.heights).toMatch(/[01]/);

    /* A planned map opens with its light and its lights. */
    const cave = await intent(gm, { campaignId: 1, newScene: true }, { type: 'scene.open', name: '', library: 'goblin-warren' });
    expect(cave.body.ok).toBe(true);
    const w = (await gm.call('GET', `/api/scenes/1/${cave.body.sceneId}`)).body;
    expect([w.scene.name, w.scene.light, w.scene.background]).toEqual(['Goblin warren', 'dark', 'builtin/map-goblin-warren.webp']);
    expect(w.scene.objects.filter((o: { kind: string }) => o.kind === 'light').length).toBeGreaterThan(2);
    expect(w.scene.heights).toMatch(/[01]/);

    expect((await intent(gm, { campaignId: 1, newScene: true }, { type: 'scene.open', name: 'X', library: 'nowhere' })).status).toBe(400);
  });
});
