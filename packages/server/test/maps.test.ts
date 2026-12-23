/* Map pictures cropped as they are added, and map files: downloaded by the GM and added to a campaign again. */

import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { doorsOf, rleDecode, rleEncode } from '@graywatch/engine';
import { mapImage, PICTURE_LIMITS, PictureLimitError, putAccountImage } from '../src/assets';
import { createGateway } from '../src/gateway';
import { verifyStream } from '../src/store';
import { redactScene, visibleEvents } from '../src/views';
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

describe('map intake and map files', () => {
  it('keeps a map picture within the stored size, lower quality first and then smaller, and refuses uploads past the cap', { timeout: 20_000 }, async () => {
    /* Noise hardly compresses: a 2000 px square of it is some megabytes as WebP. */
    const side = 2000;
    const noise = Buffer.alloc(side * side * 3);
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
    const pic = await sharp(noise, { raw: { width: side, height: side, channels: 3 } })
      .png()
      .toBuffer();
    const roomy = await mapImage(pic, undefined, 50 << 20);
    expect((await sharp(roomy.bytes).metadata()).width).toBe(side);
    const kept = await mapImage(pic, undefined, 300_000);
    expect(kept.bytes.length).toBeLessThanOrEqual(300_000);
    const meta = await sharp(kept.bytes).metadata();
    expect([meta.format, meta.width! < side, meta.width]).toEqual(['webp', true, meta.height]);

    const gm = new Browser();
    await gm.signIn('Morgan');
    const made = (await gm.call('POST', '/api/maps', { name: 'Huge', widthFt: 30, heightFt: 20 })).body;
    const big = await gm.raw('POST', `/api/maps/${made.accountId}/${made.mapId}/picture`, Buffer.alloc(PICTURE_LIMITS.mapUpload + 1), 'image/png');
    expect([big.status, ((await big.json()) as any).message]).toEqual([413, 'pictures can be at most 10 MB']);
  });

  it('keeps only the part of a picture the GM crops to', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const pic = await sharp({ create: { width: 1000, height: 600, channels: 3, background: '#357' } })
      .png()
      .toBuffer();
    /* The browser saw it at half size: 200 x 100 of its pixels is 400 x 200 of the picture's. */
    const up = await gm.raw('POST', '/api/campaigns/1/assets/map?crop=10,20,200,100&of=500,300', pic, 'image/png');
    expect(up.status).toBe(200);
    const { art } = (await up.json()) as { art: string };
    const img = await gm.raw('GET', `/api/campaigns/1/assets/${art.slice(1)}`);
    const meta = await sharp(Buffer.from(await img.arrayBuffer())).metadata();
    expect([meta.width, meta.height]).toEqual([400, 200]);
    expect((await gm.raw('POST', '/api/campaigns/1/assets/map?crop=1,2,3', pic, 'image/png')).status).toBe(400);
    expect((await gm.raw('POST', '/api/campaigns/1/assets/map?crop=600,0,10,10&of=500,300', pic, 'image/png')).status).toBe(400);
  });

  it('cuts between pixels: the picture is scaled to the map first, so a fine nudge lands where the GM put it', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    /* 40 x 10 px: black on the left half, white on the right. */
    const half = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#000' } })
      .png()
      .toBuffer();
    const pic = await sharp({ create: { width: 40, height: 10, channels: 3, background: '#fff' } })
      .composite([{ input: half, left: 0, top: 0 }])
      .png()
      .toBuffer();
    /* Kept: from x 10.5, 20 px wide, as a 10 x 5 ft map: 20 px a foot, so 200 x 100, the edge at (20 - 10.5) x 10 = 95. */
    const up = await gm.raw('POST', '/api/campaigns/1/assets/map?crop=10.5,0,20,10&of=40,10&ft=10,5', pic, 'image/png');
    const { art } = (await up.json()) as { art: string };
    const img = sharp(Buffer.from(await (await gm.raw('GET', `/api/campaigns/1/assets/${art.slice(1)}`)).arrayBuffer()));
    const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([200, 100]);
    const at = (x: number) => data[(50 * info.width + x) * info.channels]!;
    expect(at(92)).toBeLessThan(60);
    expect(at(98)).toBeGreaterThan(195);
  });

  it('downloads a map with its changes and picture, and adds it to a campaign as it was', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const made = await gm.intent({ campaignId: 1, newScene: true }, { type: 'scene.open', name: 'Hall', library: 'crypt-hall' });
    const sceneId = made.sceneId as number;
    const at = { campaignId: 1, sceneId };
    const before = (await gm.call('GET', `/api/scenes/1/${sceneId}`)).body;
    const door = doorsOf({ id: '', ...before.map })[0]!;
    for (const intent of [
      { type: 'scene.door', door: door.key, open: !before.map.terrain.slice(door.cells[0]!, door.cells[0]! + 1).includes('/') },
      { type: 'scene.light', level: 'dim' },
      { type: 'scene.height', from: { x: 5, y: 5 }, to: { x: 14, y: 9 }, level: 'low' },
      { type: 'object.add', kind: 'light', pos: { x: 12, y: 12 }, name: 'Torch', brightFt: 20, dimFt: 20 },
      { type: 'label.add', kind: 'label', pos: { x: 40, y: 7 }, text: 'The Crypt Hall', size: 'l' },
      { type: 'label.add', kind: 'sign', pos: { x: 70, y: 14 }, text: 'Loose flagstone', more: 'A pit below, DC 13', hidden: true },
    ])
      expect((await gm.intent(at, intent)).ok, intent.type).toBe(true);
    const was = (await gm.call('GET', `/api/scenes/1/${sceneId}`)).body;

    const alice = new Browser();
    await alice.signIn('Alice');
    /* A player is never sent the GM's hidden sign, nor its words in the events. */
    expect(redactScene(was.scene).labels!.map((l) => l.text)).toEqual(['The Crypt Hall']);
    const events = (await gm.call('GET', `/api/scenes/1/${sceneId}/events?after=0`)).body;
    expect(JSON.stringify(events)).toContain('flagstone');
    expect(JSON.stringify(visibleEvents(events, new Set()))).not.toContain('flagstone');
    /* An ally since hidden that earned a Sneak Attack: players keep the attack, without the reason. */
    const hit = {
      type: 'attack.rolled',
      payload: { attackerId: '1', targetId: '2', extras: ['sneak-attack'], why: { 'sneak-attack': { by: 'ally', allyId: '3' } } },
    };
    expect(visibleEvents([hit], new Set())).toEqual([hit]);
    expect(visibleEvents([hit], new Set(['3']))).toEqual([{ ...hit, payload: { attackerId: '1', targetId: '2', extras: ['sneak-attack'] } }]);
    expect((await alice.call('GET', `/api/scenes/1/${sceneId}/map-file`)).status).toBe(403);
    const res = await gm.raw('GET', `/api/scenes/1/${sceneId}/map-file`);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="Hall.graywatch-map.json"');
    const file = (await res.json()) as any;
    expect(file).toMatchObject({
      format: 'graywatch-map',
      version: 2,
      name: 'Hall',
      widthFt: 80,
      heightFt: 50,
      light: 'dim',
      picture: { builtin: 'builtin/map-crypt-hall.webp' },
    });

    const copy = await gm.intent({ campaignId: 1, newScene: true }, { type: 'scene.open', name: '', mapFile: file });
    expect(copy.ok).toBe(true);
    const now = (await gm.call('GET', `/api/scenes/1/${copy.sceneId}`)).body;
    expect(now.scene.name).toBe('Hall');
    expect([now.map.terrain, now.scene.heights, now.scene.doors, now.scene.light, now.scene.background]).toEqual([
      was.map.terrain,
      was.scene.heights,
      was.scene.doors,
      'dim',
      'builtin/map-crypt-hall.webp',
    ]);
    /* The file's old light and sign come in as lantern and signpost pieces. */
    expect(now.scene.objects).toEqual([]);
    expect(file.labels).toHaveLength(2);
    expect(now.scene.labels).toEqual(was.scene.labels.filter((l: any) => l.kind === 'label'));
    expect(now.scene.images).toMatchObject([
      { art: 'builtin/props/signpost.svg', look: 'token', name: 'Loose flagstone', sign: { more: 'A pit below, DC 13' }, hidden: true },
      { art: 'builtin/props/lantern.svg', look: 'token', name: 'Torch', light: { brightFt: 20, dimFt: 20, lit: true } },
    ]);

    /* A picture of the campaign's own travels in the file. */
    const pic = await sharp({ create: { width: 160, height: 100, channels: 3, background: '#a52' } })
      .png()
      .toBuffer();
    const { art } = (await (await gm.raw('POST', '/api/campaigns/1/assets/map', pic, 'image/png')).json()) as { art: string };
    expect((await gm.intent(at, { type: 'scene.background', art })).ok).toBe(true);
    const withPic = (await (await gm.raw('GET', `/api/scenes/1/${sceneId}/map-file`)).json()) as any;
    expect(withPic.picture.mime).toBe('image/webp');
    expect(withPic.picture.data.length).toBeGreaterThan(50);

    const bad = await gm.call('POST', '/api/sessions');
    const refused = await gm.call('POST', '/api/intents', {
      sessionId: bad.body.sessionId,
      intentNo: bad.body.nextIntentNo,
      target: { campaignId: 1, newScene: true },
      intent: { type: 'scene.open', name: 'X', mapFile: { ...file, terrain: 'nonsense' } },
    });
    expect(refused.status).toBe(400);
  });

  it('downloads a built-in map as a file, with its heights and lights, that reads back as it was', async () => {
    const b = new Browser();
    await b.signIn('Morgan');
    const res = await b.raw('GET', '/api/maps/library/millbrook-village/file');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/millbrook-village\.graywatch-map\.json/);
    const file = (await res.json()) as any;
    expect(file).toMatchObject({ format: 'graywatch-map', picture: { builtin: expect.stringMatching(/^builtin\//) } });
    const heights = rleDecode(file.heights, file.widthFt * file.heightFt)!;
    expect(heights).toMatch(/^[LMHR]+$/);
    expect(heights).toMatch(/[LHR]/);
    expect(rleDecode(file.terrain, file.widthFt * file.heightFt)).toHaveLength(file.widthFt * file.heightFt);
    /* Every built-in map makes a file that can be added again. */
    const maps = (await b.call('GET', '/api/maps/library')).body.maps as { id: string }[];
    for (const m of maps) expect((await b.raw('GET', `/api/maps/library/${m.id}/file`)).status, m.id).toBe(200);
    expect((await b.raw('GET', '/api/maps/library/nope/file')).status).toBe(404);
  });

  it('adds a map written in the authoring form, and says where a mistake is', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const rows = ['#####', '#..o#', '#...+', '#####'];
    const ok = await gm.intent(
      { campaignId: 1, newScene: true },
      { type: 'scene.open', name: '', mapFile: { format: 'graywatch-map', version: 1, name: 'Shed', rows }, background: null },
    );
    expect(ok.ok).toBe(true);
    const v = (await gm.call('GET', `/api/scenes/1/${ok.sceneId}`)).body;
    expect([v.scene.name, v.map.width, v.map.height]).toEqual(['Shed', 25, 20]);
    const s = await gm.call('POST', '/api/sessions');
    const bad = await gm.call('POST', '/api/intents', {
      sessionId: s.body.sessionId,
      intentNo: s.body.nextIntentNo,
      target: { campaignId: 1, newScene: true },
      intent: { type: 'scene.open', name: 'X', mapFile: { format: 'graywatch-map', version: 1, rows: ['###', '#.'] }, background: null },
    });
    expect([bad.status, bad.body.message]).toEqual([400, 'rows row 2 has 2 squares, expected 3 like row 1']);
  });

  it('keeps maps in the library: the owner edits them, everyone sees them and opens them in any campaign, open scenes keep their copy', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const pic = await sharp({ create: { width: 400, height: 200, channels: 3, background: '#753' } })
      .png()
      .toBuffer();
    const { art } = (await (await gm.raw('POST', '/api/campaigns/1/assets/map', pic, 'image/png')).json()) as { art: string };
    const made = await gm.intent({ campaignId: 1, newScene: true }, { type: 'scene.open', name: 'Cellar', widthFt: 40, heightFt: 20, background: art });
    const first = made.sceneId as number;
    /* A built-in map opened is not one of the GM's own. */
    await gm.intent({ campaignId: 1, newScene: true }, { type: 'scene.open', name: 'Built-in hall', library: 'crypt-hall' });

    const list = (await gm.call('GET', '/api/maps')).body;
    expect(list.mine.map((m: any) => m.name)).toContain('Cellar');
    expect(list.mine.map((m: any) => m.name)).not.toContain('Built-in hall');
    const cellar = list.mine.find((m: any) => m.name === 'Cellar');
    expect(cellar).toMatchObject({ widthFt: 40, heightFt: 20, mine: true });
    expect(cellar.picture).toBe('own');
    const base = `/api/maps/${cellar.accountId}/${cellar.mapId}`;
    const full = await gm.raw('GET', `${base}/picture`);
    expect(full.status).toBe(200);
    /* A thumbnail for the map pickers: small, its own etag, and "not modified" once held. */
    const thumb = await gm.raw('GET', `${base}/picture?thumb`);
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get('etag')).toBe(full.headers.get('etag')!.replace(/"$/, '.t"'));
    expect((await sharp(Buffer.from(await thumb.arrayBuffer())).metadata()).width).toBe(320);
    expect((await gm.raw('GET', `${base}/picture?thumb`, undefined, undefined, { 'if-none-match': thumb.headers.get('etag')! })).status).toBe(304);
    expect((await gm.raw('GET', `${base}/picture`, undefined, undefined, { 'if-none-match': full.headers.get('etag')! })).status).toBe(304);

    /* The owner draws a wall across, paints low ground and places a light. */
    const got = (await gm.call('GET', base)).body;
    const t = rleDecode(got.file.terrain, 800)!.split('');
    for (let x = 0; x < 40; x++) t[10 * 40 + x] = '#';
    const heights = 'M'.repeat(400) + 'L'.repeat(400);
    const file = {
      ...got.file,
      terrain: rleEncode(t.join('')),
      heights: rleEncode(heights),
      light: 'dim',
      lights: [{ pos: { x: 5, y: 5 }, name: 'Torch', brightFt: 20, dimFt: 20, lit: true }],
      labels: [{ kind: 'sign', pos: { x: 3, y: 3 }, text: 'Cellar door', more: 'Mind the step' }],
    };

    const alice = new Browser();
    await alice.signIn('Alice');
    /* Everyone sees it from the start, and only its owner changes it. */
    expect((await alice.call('GET', base)).status).toBe(200);
    expect((await alice.raw('GET', `${base}/picture?thumb`)).status).toBe(200);
    expect((await alice.call('PUT', base, { name: 'Mine now', file })).status).toBe(403);
    expect((await gm.call('PUT', base, { name: 'Cellar', file: { ...file, widthFt: 45 } })).status).toBe(400);
    const saved = await gm.call('PUT', base, { name: 'Wine cellar', file });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ name: 'Wine cellar' });

    /* The scene already open keeps the map it opened with. */
    const old = (await gm.call('GET', `/api/scenes/1/${first}`)).body;
    expect(old.map.terrain).toBe('.'.repeat(800));

    /* Another GM sees it, can't change it, and opens a scene on it in their own campaign. */
    expect((await alice.call('GET', '/api/maps')).body.others.map((m: any) => m.name)).toContain('Wine cellar');
    expect((await alice.call('GET', base)).body).toMatchObject({ mine: false, owner: 'Morgan' });
    const campaignId = (await alice.call('POST', '/api/campaigns', { name: 'Alice runs one' })).body.campaignId as number;
    const opened = await alice.intent({ campaignId, newScene: true }, { type: 'scene.open', map: { accountId: cellar.accountId, mapId: cellar.mapId } });
    expect(opened.ok).toBe(true);
    const v = (await alice.call('GET', `/api/scenes/${campaignId}/${opened.sceneId}`)).body;
    expect(v.scene.name).toBe('Wine cellar');
    expect(v.map.terrain.slice(400, 440)).toBe('#'.repeat(40));
    expect(v.scene.heights).toMatch(/^2{400}0{400}$/);
    expect(v.scene.light).toBe('dim');
    expect([v.scene.objects, v.scene.labels]).toEqual([[], []]);
    expect(v.scene.images).toMatchObject([
      { art: 'builtin/props/signpost.svg', name: 'Cellar door', sign: { more: 'Mind the step' } },
      { art: 'builtin/props/lantern.svg', name: 'Torch', light: { brightFt: 20, dimFt: 20, lit: true } },
    ]);
    expect((await gm.call('GET', base)).body.file.labels).toEqual([{ kind: 'sign', pos: { x: 3, y: 3 }, text: 'Cellar door', more: 'Mind the step' }]);
    /* Its picture is the map's own, not a copy: members of a campaign with a scene on it see it there. */
    expect(v.scene.background).toBe(`m${cellar.accountId}.${cellar.mapId}`);
    const picUrl = `/api/campaigns/${campaignId}/map-pictures/${cellar.accountId}/${cellar.mapId}`;
    const shown = await alice.raw('GET', picUrl);
    expect(shown.status).toBe(200);
    const etag = shown.headers.get('etag')!;
    expect(shown.headers.get('cache-control')).toContain('no-cache');
    const again = await alice.raw('GET', picUrl, undefined, undefined, { 'if-none-match': etag });
    expect(again.status).toBe(304);
    expect((await alice.raw('GET', picUrl + '?thumb')).status).toBe(200);
    const bob = new Browser();
    await bob.signIn('Bob');
    expect((await bob.call('GET', picUrl)).status).toBe(404);
    expect((await alice.call('GET', `/api/campaigns/${campaignId}/map-pictures/${cellar.accountId}/1`)).status).toBe(404);

    /* A second scene on the unchanged map shares its stored version; an edit makes a new one. */
    const second = await alice.intent({ campaignId, newScene: true }, { type: 'scene.open', map: { accountId: cellar.accountId, mapId: cellar.mapId } });
    const versions = async () =>
      (await pool.query<{ v: number }>('SELECT map_version AS v FROM gw.scene WHERE campaign_id = $1 ORDER BY scene_id', [campaignId])).rows.map((r) => r.v);
    const [v1, v2] = await versions();
    expect(v2).toBe(v1);

    /* The owner replaces the picture: every scene on the map shows the new one. */
    const red = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#a00' } })
      .png()
      .toBuffer();
    const up = await gm.raw('POST', `${base}/picture`, red, 'image/png');
    expect(up.status).toBe(200);
    const after = await alice.raw('GET', picUrl, undefined, undefined, { 'if-none-match': etag });
    expect(after.status).toBe(200);
    expect(after.headers.get('etag')).not.toBe(etag);
    expect(second.ok).toBe(true);

    const dl = await gm.raw('GET', `${base}/file`);
    expect(dl.headers.get('content-disposition')).toContain('Wine-cellar.graywatch-map.json');
    expect(((await dl.json()) as any).picture.mime).toBe('image/webp');
  });

  it('makes, pictures and removes maps on the maps page, apart from any campaign', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    expect((await gm.call('POST', '/api/maps', { name: 'Odd', widthFt: 33, heightFt: 20 })).status).toBe(400);
    const blank = (await gm.call('POST', '/api/maps', { name: 'Courtyard', widthFt: 30, heightFt: 20 })).body;
    expect(blank).toMatchObject({ name: 'Courtyard', widthFt: 30, heightFt: 20, mine: true, picture: null });
    const base = `/api/maps/${blank.accountId}/${blank.mapId}`;

    const pic = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#575' } })
      .png()
      .toBuffer();
    const alice = new Browser();
    await alice.signIn('Alice');
    expect((await alice.raw('POST', `${base}/picture`, pic, 'image/png')).status).toBe(403);
    const pictured = await gm.raw('POST', `${base}/picture?crop=0,0,300,200&of=600,400`, pic, 'image/png');
    expect(((await pictured.json()) as any).picture).toBe('own');
    const img = await sharp(Buffer.from(await (await gm.raw('GET', `${base}/picture`)).arrayBuffer())).metadata();
    expect([img.width, img.height]).toEqual([300, 200]);

    /* A map file: its doors, heights and light come with it. */
    const file = {
      format: 'graywatch-map',
      version: 1,
      name: 'Gatehouse',
      rows: ['#####', '#.+.#', '#####'],
      heightRows: ['HHHHH', 'HLLLH', 'HHHHH'],
      light: 'dim',
    };
    const gate = (await gm.call('POST', '/api/maps', { mapFile: file })).body;
    expect(gate).toMatchObject({ name: 'Gatehouse', widthFt: 25, heightFt: 15 });
    const got = (await gm.call('GET', `/api/maps/${gate.accountId}/${gate.mapId}`)).body;
    expect(got.file.light).toBe('dim');
    expect(rleDecode(got.file.heights, 375)).toContain('L');
    expect(rleDecode(got.file.terrain, 375)).toContain('+');

    /* Deleted for good, unless a campaign has a scene on it: the scene would lose its map. */
    const gateBase = `/api/maps/${gate.accountId}/${gate.mapId}`;
    const opened = await gm.intent({ campaignId: 1, newScene: true }, { type: 'scene.open', map: { accountId: gate.accountId, mapId: gate.mapId } });
    expect(opened.ok).toBe(true);
    const inUse = (await gm.call('GET', gateBase)).body;
    expect(inUse.campaigns).toBe(1);
    expect(inUse.usedIn).toEqual([{ campaignId: 1, name: expect.any(String) }]);
    expect((await alice.call('DELETE', gateBase)).status).toBe(403);
    expect((await gm.call('DELETE', gateBase)).status).toBe(409);
    expect((await gm.call('GET', `/api/scenes/1/${opened.sceneId}`)).body.scene.name).toBe('Gatehouse');

    expect((await gm.call('DELETE', base)).status).toBe(200);
    expect((await gm.call('GET', '/api/maps')).body.mine.map((m: any) => m.name)).not.toContain('Courtyard');
    expect((await gm.call('GET', base)).status).toBe(404);
    expect((await gm.call('DELETE', base)).status).toBe(404);
  });

  it('places pictures on maps: kept with their shape and see-through parts, hidden from players, in files, the library and scenes opened on it', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    /* A see-through picture keeps its shape and its transparency. */
    const rug = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 160, g: 30, b: 30, alpha: 0.5 } } })
      .png()
      .toBuffer();
    /* It goes into the GM's own library, and a copy into the campaign to place there: only the GM's own, by the GM. */
    const { art: mine } = (await (await gm.raw('POST', '/api/images?name=Rug&category=furniture', rug, 'image/png')).json()) as { art: string };
    expect((await alice.call('POST', '/api/campaigns/1/assets/from-library', { art: mine })).status).toBe(403);
    expect((await gm.call('POST', '/api/campaigns/1/assets/from-library', { art: 'a999.1' })).status).toBe(400);
    const { art } = (await gm.call('POST', '/api/campaigns/1/assets/from-library', { art: mine })).body as { art: string };
    expect(art).toMatch(/^c\d+$/);
    /* The GM finds the library picture it came from, to set how it is placed; players do not. */
    expect((await gm.call('GET', `/api/campaigns/1/assets/${art.slice(1)}/library`)).body).toEqual({ art: mine });
    expect((await alice.call('GET', `/api/campaigns/1/assets/${art.slice(1)}/library`)).status).toBe(403);
    const kept = await sharp(Buffer.from(await (await gm.raw('GET', `/api/campaigns/1/assets/${art.slice(1)}`)).arrayBuffer())).metadata();
    expect([kept.width, kept.height, kept.hasAlpha]).toEqual([200, 100, true]);
    /* Not among the token library's pictures. */
    expect((await gm.call('GET', '/api/campaigns/1/assets')).body.pictures.map((p: any) => p.art)).not.toContain(art);

    /* A scene on new material with two of them: it makes a map in the GM's library with copies of its own. */
    const yard = {
      format: 'graywatch-map',
      version: 2,
      name: 'Yard',
      widthFt: 20,
      heightFt: 20,
      terrain: '400.',
      images: [
        { art, x: 10, y: 10, w: 10, h: 5, rot: 45, name: 'Rug' },
        { art, x: 5, y: 5, w: 5, h: 5, layer: 'over', hidden: true },
      ],
    };
    const made = await gm.intent({ campaignId: 1, newScene: true }, { type: 'scene.open', name: '', mapFile: yard });
    expect(made.ok).toBe(true);
    const was = (await gm.call('GET', `/api/scenes/1/${made.sceneId}`)).body;
    expect(was.scene.images).toEqual([
      { id: 'im1', art, x: 10, y: 10, w: 10, h: 5, rot: 45, name: 'Rug' },
      { id: 'im2', art, x: 5, y: 5, w: 5, h: 5, layer: 'over', hidden: true },
    ]);
    expect(redactScene(was.scene).images!.map((m) => m.id)).toEqual(['im1']);
    const events = (await gm.call('GET', `/api/scenes/1/${made.sceneId}/events?after=0`)).body;
    expect(JSON.stringify(visibleEvents(events, new Set()))).not.toContain('image.');
    /* Downloaded, each picture goes inside the file. */
    const file = (await (await gm.raw('GET', `/api/scenes/1/${made.sceneId}/map-file`)).json()) as any;
    expect(file.images.map((m: any) => [m.art.mime, m.art.data.length > 50, m.name ?? null])).toEqual([
      ['image/webp', true, 'Rug'],
      ['image/webp', true, null],
    ]);

    const entry = (await gm.call('GET', '/api/maps')).body.mine.find((m: any) => m.name === 'Yard');
    const lib = `/api/maps/${entry.accountId}/${entry.mapId}`;
    const stored = (await gm.call('GET', lib)).body.file.images;
    expect(stored.map((m: any) => m.art)).toEqual([expect.stringMatching(new RegExp(`^a${entry.accountId}\\.\\d+$`)), stored[0].art]);
    const [owner, n] = stored[0].art.slice(1).split('.');
    expect((await alice.raw('GET', `/api/images/${owner}/${n}`)).status).toBe(200);
    expect((await (await gm.raw('GET', `${lib}/file`)).json()).images[1].art.mime).toBe('image/webp');

    /* Opened in another campaign, it takes copies of them into that campaign. */
    const campaignId = (await alice.call('POST', '/api/campaigns', { name: 'Alice places rugs' })).body.campaignId as number;
    const opened = await alice.intent({ campaignId, newScene: true }, { type: 'scene.open', map: { accountId: entry.accountId, mapId: entry.mapId } });
    expect(opened.ok).toBe(true);
    const v = (await alice.call('GET', `/api/scenes/${campaignId}/${opened.sceneId}`)).body;
    expect(v.scene.images.map((m: any) => [m.art, m.name ?? null, m.hidden ?? false])).toEqual([
      [expect.stringMatching(/^c\d+$/), 'Rug', false],
      [v.scene.images[0].art, null, true],
    ]);
    expect((await alice.raw('GET', `/api/campaigns/${campaignId}/assets/${v.scene.images[0].art.slice(1)}`)).status).toBe(200);

    /* On the map page, the owner adds a picture of their own; one of someone else's is left out. */
    const { art: own } = (await (await gm.raw('POST', '/api/images', rug, 'image/png')).json()) as { art: string };
    expect(own).toBe(stored[0].art);
    const { art: hers } = (await (await alice.raw('POST', '/api/images', rug, 'image/png')).json()) as { art: string };
    const got = (await gm.call('GET', lib)).body;
    const saved = await gm.call('PUT', lib, {
      name: 'Yard',
      file: {
        ...got.file,
        images: [
          { art: own, x: 1, y: 2, w: 3, h: 4 },
          { art: hers, x: 1, y: 1, w: 1, h: 1 },
        ],
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.file.images).toEqual([{ art: own, x: 1, y: 2, w: 3, h: 4 }]);
  });

  it("keeps each account's library of pictures: named, filed, limited, removed or kept for a map; SVGs cleaned; bitmaps small", async () => {
    const bob = new Browser();
    await bob.signIn('Bob');
    const alice = new Browser();
    await alice.signIn('Alice');
    const flat = (colour: string) =>
      sharp({ create: { width: 300, height: 200, channels: 4, background: colour } })
        .png()
        .toBuffer();
    const crate = (await (await bob.raw('POST', '/api/images?name=%20Old%20%20crate%20&category=containers', await flat('#963'), 'image/png')).json()) as any;
    const place = encodeURIComponent(JSON.stringify({ w: 12, h: 4, layer: 'over', scenery: true, look: 'odd', extra: 1 }));
    const bush = (await (await bob.raw('POST', `/api/images?category=shrubs&place=${place}`, await flat('#363'), 'image/png')).json()) as any;
    let lib = (await bob.call('GET', '/api/images')).body;
    expect(lib.max).toBe(PICTURE_LIMITS.perAccount);
    expect(lib.pictures).toEqual([
      { art: bush.art, name: '', category: 'other', svg: false, place: { w: 12, h: 4, layer: 'over', scenery: true } },
      { art: crate.art, name: 'Old crate', category: 'containers', svg: false, place: {} },
    ]);
    /* Flat colour goes lossless, small. */
    const [owner, n] = crate.art.slice(1).split('.');
    const got = Buffer.from(await (await alice.raw('GET', `/api/images/${owner}/${n}`)).arrayBuffer());
    expect(got.length).toBeLessThan(PICTURE_LIMITS.pictureStored);
    expect((await sharp(got).metadata()).format).toBe('webp');
    /* Only the owner names, files or removes one. */
    expect((await alice.call('PATCH', `/api/images/${owner}/${n}`, { name: 'Mine now' })).status).toBe(403);
    expect((await bob.call('PATCH', `/api/images/${owner}/${n}`, { name: 'Crate', category: 'furniture' })).status).toBe(200);
    expect((await bob.call('GET', '/api/images')).body.pictures[1]).toEqual({ art: crate.art, name: 'Crate', category: 'furniture', svg: false, place: {} });
    /* Its placing too: a token is square, in a token's size; left out, it is kept. */
    expect((await bob.call('PATCH', `/api/images/${owner}/${n}`, { name: 'Crate', category: 'furniture', place: { look: 'token', w: 9, h: 4 } })).status).toBe(
      200,
    );
    expect((await bob.call('PATCH', `/api/images/${owner}/${n}`, { name: 'Crate', category: 'containers' })).status).toBe(200);
    expect((await bob.call('GET', '/api/images')).body.pictures[1].place).toEqual({ look: 'token', w: 10, h: 10 });

    /* Removed while a map of Bob's shows it, it stays stored for the map; otherwise it goes. */
    const yard = (await bob.call('POST', '/api/maps', { name: 'Crate yard', widthFt: 20, heightFt: 20 })).body;
    const path = `/api/maps/${yard.accountId}/${yard.mapId}`;
    const file = (await bob.call('GET', path)).body.file;
    expect(
      (
        await bob.call('PUT', path, {
          name: 'Crate yard',
          file: {
            ...file,
            images: [
              { art: crate.art, x: 5, y: 5, w: 5, h: 5 },
              { art: 'builtin/props/barrel.svg', x: 10, y: 10, w: 3, h: 3 },
            ],
          },
        })
      ).status,
    ).toBe(200);
    expect((await bob.call('DELETE', `/api/images/${owner}/${n}`)).body).toEqual({ outcome: 'kept' });
    expect((await alice.raw('GET', `/api/images/${owner}/${n}`)).status).toBe(200);
    const [, m] = bush.art.slice(1).split('.');
    expect((await bob.call('DELETE', `/api/images/${owner}/${m}`)).body).toEqual({ outcome: 'deleted' });
    expect((await alice.raw('GET', `/api/images/${owner}/${m}`)).status).toBe(404);
    expect((await bob.call('DELETE', `/api/images/${owner}/${m}`)).status).toBe(404);
    expect((await bob.call('GET', '/api/images')).body.pictures).toEqual([]);
    /* The map keeps both, Graywatch's by name, in its file too. */
    expect((await (await bob.raw('GET', `${path}/file`)).json()).images.map((x: any) => (typeof x.art === 'string' ? x.art : x.art.mime))).toEqual([
      'image/webp',
      'builtin/props/barrel.svg',
    ]);
    /* Sent again, the kept one comes back to the library. */
    const again = (await (await bob.raw('POST', '/api/images?name=Back', await flat('#963'), 'image/png')).json()) as any;
    expect(again.art).toBe(crate.art);
    expect((await bob.call('GET', '/api/images')).body.pictures.map((p: any) => [p.art, p.name])).toEqual([[crate.art, 'Back']]);
    /* A full library takes no more. */
    await expect(
      putAccountImage(pool, Number(owner), { mime: 'image/webp', bytes: Buffer.from('x'), sha256: 'f'.repeat(64) }, { max: 1, name: '', category: 'other' }),
    ).rejects.toBeInstanceOf(PictureLimitError);

    /* An SVG stays SVG, cleaned of what could run or fetch, and is served so nothing could. */
    const svg = `<?xml version="1.0"?><!DOCTYPE svg><svg viewBox="0 0 40 20" onload="alert(1)"><script>alert(2)</script>
      <rect width="40" height="20" fill="url(#g)" style="fill:url(http://evil/x)"/><a href="javascript:alert(3)"><circle r="5" cx="10" cy="10"/></a>
      <foreignObject><div>hi</div></foreignObject><image href="http://evil/y.png" width="5" height="5"/><linearGradient id="g"><stop offset="0"/></linearGradient></svg>`;
    const up = (await (await bob.raw('POST', '/api/images?name=Banner', svg, 'image/svg+xml')).json()) as any;
    const [, s] = up.art.slice(1).split('.');
    const res = await alice.raw('GET', `/api/images/${owner}/${s}`);
    const text = await res.text();
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(text).not.toMatch(/script|onload|javascript|evil|foreignObject|DOCTYPE/);
    expect(text).toContain('fill="url(#g)"');
    expect(text).toContain('<circle r="5" cx="10" cy="10"/>');
    expect(text).toMatch(/^<svg [^>]*width="40" height="20">/);
    expect((await bob.call('GET', '/api/images')).body.pictures[0]).toEqual({ art: up.art, name: 'Banner', category: 'other', svg: true, place: {} });
    const bad = await bob.raw('POST', '/api/images', '<svg><g></svg>', 'image/svg+xml');
    expect([bad.status, ((await bad.json()) as any).message]).toEqual([400, "the SVG's <g> is not closed properly"]);
  });

  it('deletes a campaign whole, letting its characters go, and then its maps can go', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const chars = async () =>
      (
        await pool.query<{ character_id: number; campaign_id: number | null; state: any }>(
          'SELECT character_id, campaign_id, state FROM gw.character ORDER BY 1',
        )
      ).rows;
    const before = (await chars()).filter((c) => c.state?.campaign?.id === '1');
    expect(before.length).toBeGreaterThan(0);
    expect(before.some((c) => c.state.sceneId)).toBe(true);
    const gate = (await gm.call('GET', '/api/maps')).body.mine.find((m: any) => m.name === 'Gatehouse');
    expect(gate.campaigns).toBe(1);

    expect((await alice.intent({ deleteCampaign: true, campaignId: 1 }, { type: 'campaign.delete' })).code).toBe('not_found');
    expect((await gm.intent({ deleteCampaign: true, campaignId: 1 }, { type: 'campaign.delete' })).ok).toBe(true);
    expect((await gm.call('GET', '/api/campaigns/1')).status).toBe(404);

    /* Each character is its owner's still, free to join another campaign, its stream whole. */
    for (const c of (await chars()).filter((x) => before.some((b) => b.character_id === x.character_id))) {
      expect([c.campaign_id, c.state.campaign, c.state.sceneId]).toEqual([null, null, null]);
      expect(c.state.live.effects).toEqual([]);
      expect(await verifyStream(pool, { stream: 'character', characterId: c.character_id })).toMatchObject({ ok: true });
    }
    const left = await pool.query(`SELECT 1 FROM gw.scene WHERE campaign_id = 1 UNION ALL SELECT 1 FROM gw.scene_event WHERE campaign_id = 1`);
    expect(left.rowCount).toBe(0);

    expect((await gm.call('GET', `/api/maps/${gate.accountId}/${gate.mapId}`)).body.campaigns).toBe(0);
    expect((await gm.call('DELETE', `/api/maps/${gate.accountId}/${gate.mapId}`)).status).toBe(200);
  });
});
