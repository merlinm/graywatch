/* Map pictures cropped as they are added, and map files: downloaded by the GM and added to a campaign again. */

import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boardOf, doorsOf, rleDecode, rleEncode } from '@graywatch/engine';
import { createGateway } from '../src/gateway';
import { seedDemo } from '../src/seed';
import { verifyStream } from '../src/store';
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
  async intent(target: unknown, intent: unknown) {
    const s = (await this.call('POST', '/api/sessions')).body as { sessionId: number; nextIntentNo: number };
    return (await this.call('POST', '/api/intents', { sessionId: s.sessionId, intentNo: s.nextIntentNo, target, intent })).body;
  }
}

describe('map intake and map files', () => {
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
    ])
      expect((await gm.intent(at, intent)).ok, intent.type).toBe(true);
    const was = (await gm.call('GET', `/api/scenes/1/${sceneId}`)).body;

    const alice = new Browser();
    await alice.signIn('Alice');
    expect((await alice.call('GET', `/api/scenes/1/${sceneId}/map-file`)).status).toBe(403);
    const res = await gm.raw('GET', `/api/scenes/1/${sceneId}/map-file`);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="Hall.graywatch-map.json"');
    const file = (await res.json()) as any;
    expect(file).toMatchObject({
      format: 'graywatch-map',
      version: 1,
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
    expect(now.scene.objects.map((o: any) => [o.name, o.pos, o.lit])).toEqual(was.scene.objects.map((o: any) => [o.name, o.pos, o.lit]));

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

  it('lets the GM edit the map: a new version the scene moves onto, doors as drawn', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const made = await gm.intent({ campaignId: 1, newScene: true }, { type: 'scene.open', name: 'Edited', library: 'crypt-hall' });
    const sceneId = made.sceneId as number;
    const at = { campaignId: 1, sceneId };
    const before = (await gm.call('GET', `/api/scenes/1/${sceneId}`)).body;
    const door = doorsOf({ id: '', ...before.map })[0]!;
    expect((await gm.intent(at, { type: 'scene.door', door: door.key, open: true })).ok).toBe(true);

    /* The editor starts from the map as it stands (that door open) and draws a wall along the top row. */
    const shown = boardOf({ scene: before.scene, characters: before.characters, map: before.map }).map;
    const now = (await gm.call('GET', `/api/scenes/1/${sceneId}`)).body;
    const open = boardOf({ scene: now.scene, characters: now.characters, map: now.map }).map.terrain;
    expect(open).not.toBe(shown.terrain);
    const t = open.split('');
    for (let x = 0; x < now.map.width; x++) t[now.map.width * 7 + x] = '~';
    const edited = t.join('');

    const alice = new Browser();
    await alice.signIn('Alice');
    expect((await alice.intent(at, { type: 'scene.map', terrain: rleEncode(edited) })).code).toBe('forbidden');
    expect((await gm.intent(at, { type: 'scene.map', terrain: rleEncode(edited.slice(1)) })).code).toBe('invalid');
    expect((await gm.intent(at, { type: 'scene.map', terrain: rleEncode(edited.replace('#', 'X')) })).code).toBe('invalid');

    const r = await gm.intent(at, { type: 'scene.map', terrain: rleEncode(edited) });
    expect(r.ok).toBe(true);
    const after = (await gm.call('GET', `/api/scenes/1/${sceneId}`)).body;
    const [acct, mapId, version] = (before.map.id as string).split('.');
    expect(after.map.id).toBe(`${acct}.${mapId}.${Number(version) + 1}`);
    expect(after.map.terrain).toBe(edited);
    expect(after.scene.doors).toEqual({});
    /* The door stays open: the edit drew it so. */
    const d2 = doorsOf({ id: '', ...after.map }).find((d) => d.cells.includes(door.cells[0]!))!;
    expect(after.map.terrain[d2.cells[0]!]).toBe('/');
    expect((await gm.intent(at, { type: 'scene.door', door: d2.key, open: false })).ok).toBe(true);

    /* The old version is still there for the scene's history, and the library map has the new terrain. */
    const rows = (await pool.query('SELECT version, terrain FROM gw.map_version WHERE account_id = $1 AND map_id = $2 ORDER BY version', [acct, mapId])).rows;
    expect(rows.map((x) => x.version)).toEqual([Number(version), Number(version) + 1]);
    expect((await pool.query('SELECT terrain FROM gw.map WHERE account_id = $1 AND map_id = $2', [acct, mapId])).rows[0].terrain).toBe(edited);
    expect((await pool.query('SELECT map_version FROM gw.scene WHERE campaign_id = 1 AND scene_id = $1', [sceneId])).rows[0].map_version).toBe(
      Number(version) + 1,
    );
    expect(await verifyStream(pool, { stream: 'scene', campaignId: 1, sceneId })).toMatchObject({ ok: true });

    /* The map file has the edit. */
    const file = (await gm.call('GET', `/api/scenes/1/${sceneId}/map-file`)).body;
    expect(rleDecode(file.terrain, 1e6)!.slice(now.map.width * 7, now.map.width * 8)).toBe('~'.repeat(now.map.width));
  });
});
