/* The HTTP and WebSocket gateway, against the seeded demo table. */

import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createGateway } from '../src/gateway';
import { seedDemo } from '../src/seed';
import { newPool, resetDb } from './db';

const pool = newPool();
let gateway: ReturnType<typeof createGateway>;
let base = '';

beforeAll(async () => {
  await resetDb(pool);
  expect(await seedDemo(pool)).toBe(true);
  expect(await seedDemo(pool)).toBe(false);
  gateway = createGateway({ pool, devSignIn: true });
  await new Promise<void>((r) => gateway.server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(gateway.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await gateway.close();
  await pool.end();
});

/** A browser: keeps its sign-in cookie. */
class Browser {
  cookie = '';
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
    const a = accounts.find((x) => x.displayName === name)!;
    expect((await this.call('POST', '/api/dev/signin', { accountId: a.accountId })).status).toBe(200);
    return a.accountId;
  }
  socket(): Promise<{ ws: WebSocket; next: (op: string) => Promise<any> }> {
    const ws = new WebSocket(`ws://${base}/ws`, { headers: { cookie: this.cookie } });
    const queue: any[] = [];
    const waiting: { op: string; resolve: (m: any) => void }[] = [];
    ws.on('message', (data) => {
      const m = JSON.parse(String(data));
      const i = waiting.findIndex((w) => w.op === m.op);
      if (i >= 0) waiting.splice(i, 1)[0]!.resolve(m);
      else queue.push(m);
    });
    const next = (op: string) =>
      new Promise<any>((resolve, reject) => {
        const i = queue.findIndex((m) => m.op === op);
        if (i >= 0) return resolve(queue.splice(i, 1)[0]);
        waiting.push({ op, resolve });
        setTimeout(() => reject(new Error(`no ${op} message`)), 3000);
      });
    return new Promise((resolve, reject) => {
      ws.on('open', () => resolve({ ws, next }));
      ws.on('error', reject);
    });
  }
}

describe('gateway', () => {
  it('needs a sign-in, and signs out', async () => {
    const b = new Browser();
    expect((await b.call('GET', '/api/me')).status).toBe(401);
    expect((await b.call('GET', '/api/health')).body).toEqual({ ok: true });
    await b.signIn('Alice');
    const me = (await b.call('GET', '/api/me')).body;
    expect(me.displayName).toBe('Alice');
    expect(me.campaigns[0].name).toBe('The Sunken Crypt');
    expect(me.campaigns[0].role).toBe('player');
    await b.call('POST', '/api/signout');
    expect((await b.call('GET', '/api/me')).status).toBe(401);
  });

  it('hides hidden tokens from players, not from the GM', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const full = (await gm.call('GET', '/api/scenes/1/1')).body;
    const seen = (await alice.call('GET', '/api/scenes/1/1')).body;
    expect(full.role).toBe('gm');
    expect(full.scene.tokens.sk1).toBeDefined();
    expect(seen.role).toBe('player');
    expect(seen.scene.tokens.sk1).toBeUndefined();
    expect(seen.scene.monsters.sk1).toBeUndefined();
    expect(seen.scene.tokens.g1).toBeDefined();
    const gmLog = (await gm.call('GET', '/api/scenes/1/1/events?after=0')).body as { type: string; payload: unknown }[];
    const playerLog = (await alice.call('GET', '/api/scenes/1/1/events?after=0')).body as { payload: unknown }[];
    expect(JSON.stringify(gmLog)).toContain('"sk1"');
    expect(JSON.stringify(playerLog)).not.toContain('"sk1"');
    /* Players miss the hidden skeleton's arrival and the GM's encounter rosters. */
    expect(playerLog.length).toBe(gmLog.filter((e) => !e.type.startsWith('encounter.')).length - 1);
  });

  it('keeps encounter rosters to the GM', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const gs = (await gm.call('POST', '/api/sessions')).body;
    const create = {
      sessionId: gs.sessionId,
      intentNo: 1,
      target: { campaignId: 1, sceneId: 1 },
      intent: { type: 'encounter.create', name: 'Ambush', monsters: ['g1'] },
    };
    expect((await gm.call('POST', '/api/intents', create)).body.ok).toBe(true);
    /* The seed's Crypt ambush is e1; g1 moves to the new roster (a monster is in at most one). */
    const rosters = (await gm.call('GET', '/api/scenes/1/1')).body.scene.encounters as { name: string; monsters: string[] }[];
    expect(rosters.map((e) => e.name)).toEqual(['Crypt ambush', 'Ambush']);
    expect(rosters[1]!.monsters).toEqual(['g1']);
    expect(rosters[0]!.monsters).not.toContain('g1');
    expect((await alice.call('GET', '/api/scenes/1/1')).body.scene.encounters).toEqual([]);
    const playerLog = (await alice.call('GET', '/api/scenes/1/1/events?after=0')).body as { type: string }[];
    expect(playerLog.some((e) => e.type.startsWith('encounter.'))).toBe(false);
  });

  it('keeps out those who are not in the campaign', async () => {
    const b = new Browser();
    const r = await b.call('POST', '/api/dev/signin', { accountId: 999 });
    expect(r.status).toBe(404);
  });

  it('takes intents by session and number, and pushes the events', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');

    const { ws, next } = await alice.socket();
    expect((await next('hello')).op).toBe('hello');
    ws.send(JSON.stringify({ op: 'watch', campaignId: 1, sceneId: 1 }));
    await next('watching');

    const s = (await alice.call('POST', '/api/sessions')).body;
    expect(s.nextIntentNo).toBe(1);
    const brannoc = (await alice.call('GET', '/api/me')).body.characters[0].characterId as number;
    const move = {
      sessionId: s.sessionId,
      intentNo: 1,
      target: { campaignId: 1, sceneId: 1 },
      intent: {
        type: 'move',
        creatureId: String(brannoc),
        /* Into the shallow water beside him: the squares above hold the rest of the party. */
        path: [{ x: 22, y: 37 }],
      },
    };
    const r = (await alice.call('POST', '/api/intents', move)).body;
    expect(r.ok).toBe(true);
    const pushed = await next('events');
    expect(pushed.stream).toBe('scene');
    expect(pushed.events.map((e: { type: string }) => e.type)).toContain('moved');

    /* A retry of the same number is answered from the record, with no new events. */
    const again = (await alice.call('POST', '/api/intents', move)).body;
    /* (Without the scene: a replay is answered from the record, and the page reads the scene itself.) */
    const { view: _view, ...answer } = r;
    expect(again).toEqual({ ...answer, replayed: true });
    expect((await alice.call('GET', `/api/sessions/${s.sessionId}`)).body.nextIntentNo).toBe(2);

    /* Moving the hidden skeleton reaches the GM's socket, not Alice's. */
    const g = await gm.socket();
    g.ws.send(JSON.stringify({ op: 'watch', campaignId: 1, sceneId: 1 }));
    await g.next('watching');
    const gs = (await gm.call('POST', '/api/sessions')).body;
    const sneak = {
      sessionId: gs.sessionId,
      intentNo: 1,
      target: { campaignId: 1, sceneId: 1 },
      intent: { type: 'move', creatureId: 'sk1', path: [{ x: 27, y: 12 }] },
    };
    expect((await gm.call('POST', '/api/intents', sneak)).body.ok).toBe(true);
    expect((await g.next('events')).events.length).toBeGreaterThan(0);
    expect((await next('events')).events).toEqual([]);
    /* An intent's answer carries the scene as it left it: the GM's whole, a player's without what is hidden. */
    expect(
      (await gm.call('POST', '/api/intents', { ...sneak, intentNo: 3, intent: { ...sneak.intent, path: [{ x: 27, y: 13 }] } })).body.view.scene.tokens,
    ).toHaveProperty('sk1');
    const step = (await alice.call('POST', '/api/intents', { ...move, intentNo: 2, intent: { ...move.intent, path: [{ x: 23, y: 37 }] } })).body;
    expect(step.ok).toBe(true);
    expect(step.view.scene.tokens).not.toHaveProperty('sk1');
    expect(step.view.scene.tokens[String(brannoc)].pos).toEqual({ x: 23, y: 37 });
    expect(Object.keys(step.view.characters)).toContain(String(brannoc));
    /* Each move reached both sockets (the hidden one empty for Alice). */
    for (let i = 0; i < 2; i++) (await g.next('events'), await next('events'));

    /* Bob cannot use Alice's session: to him it does not exist. */
    const bob = new Browser();
    await bob.signIn('Bob');
    const theft = await bob.call('POST', '/api/intents', { ...move, intentNo: 3 });
    expect(theft.status).toBe(404);

    /* Combat with the skeleton in it: Alice gets the start, without the skeleton. */
    expect((await gm.call('POST', '/api/intents', { ...sneak, intentNo: 4, intent: { type: 'combat.start' } })).body.ok).toBe(true);
    const gmStart = (await g.next('events')).events.find((e: { type: string }) => e.type === 'combat.started');
    const aliceStart = (await next('events')).events.find((e: { type: string }) => e.type === 'combat.started');
    expect(gmStart.payload.order).toContain('sk1');
    expect(aliceStart.payload.order).toEqual(gmStart.payload.order.filter((id: string) => id !== 'sk1'));
    expect(JSON.stringify(aliceStart)).not.toContain('sk1');
    const seen = (await alice.call('GET', '/api/scenes/1/1')).body.scene;
    expect(seen.combat.order).not.toContain('sk1');
    expect(Object.keys(seen.combat.initiative)).not.toContain('sk1');

    ws.close();
    g.ws.close();
  });
  it('keeps secret GM rolls from players until revealed, and passes pings on', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const a = await alice.socket();
    a.ws.send(JSON.stringify({ op: 'watch', campaignId: 1, sceneId: 1 }));
    await a.next('watching');
    const gs = (await gm.call('POST', '/api/sessions')).body;
    const target = { campaignId: 1, sceneId: 1 };
    const roll = (
      await gm.call('POST', '/api/intents', { sessionId: gs.sessionId, intentNo: 1, target, intent: { type: 'roll', dice: '1d20+5', secret: true } })
    ).body;
    expect(roll.ok).toBe(true);
    expect((await a.next('events')).events).toEqual([]);
    const rollId = roll.events[0].payload.rollId;
    const log = (await alice.call('GET', '/api/scenes/1/1/events?after=0')).body as { type: string }[];
    expect(log.some((e) => e.type === 'dice.rolled')).toBe(false);
    expect((await alice.call('GET', '/api/scenes/1/1')).body.scene.secretRolls).toEqual([]);
    expect((await gm.call('GET', '/api/scenes/1/1')).body.scene.secretRolls).toHaveLength(1);
    expect((await gm.call('GET', '/api/scenes/1/1')).body.members.map((m: { displayName: string }) => m.displayName)).toEqual(['Morgan', 'Alice', 'Bob']);
    /* The scene comes with the characters on it, by id. */
    const read = (await gm.call('GET', '/api/scenes/1/1')).body;
    const onIt = Object.values(read.scene.tokens as Record<string, { id: string; kind: string }>).filter((t) => t.kind === 'character');
    expect(onIt.length).toBeGreaterThan(0);
    expect(Object.keys(read.characters).sort()).toEqual(onIt.map((t) => t.id).sort());

    await gm.call('POST', '/api/intents', { sessionId: gs.sessionId, intentNo: 2, target, intent: { type: 'roll.reveal', rollId } });
    const shown = (await a.next('events')).events[0];
    expect(shown.type).toBe('roll.revealed');
    expect(shown.payload.roll.total).toBe(roll.events[0].payload.total);

    a.ws.send(JSON.stringify({ op: 'mark', campaignId: 1, sceneId: 1, pos: { x: 10, y: 20 } }));
    expect(await a.next('mark')).toMatchObject({ pos: { x: 10, y: 20 }, accountId: 2 });
    a.ws.close();
  });
  it('lets any player run a campaign of their own: invites, a new character from draft to level 2', async () => {
    const host = new Browser();
    await host.signIn('Alice');
    const guest = new Browser();
    await guest.signIn('Bob');
    const outsider = new Browser();
    await outsider.signIn('Morgan');

    expect((await host.call('POST', '/api/campaigns', { name: ' ' })).status).toBe(400);
    const { campaignId } = (await host.call('POST', '/api/campaigns', { name: 'The sunken road' })).body;
    expect((await guest.call('GET', `/api/campaigns/${campaignId}`)).status).toBe(404);
    expect((await guest.call('POST', `/api/campaigns/${campaignId}/invite`, {})).status).toBe(404);
    const { inviteCode } = (await host.call('POST', `/api/campaigns/${campaignId}/invite`, {})).body;
    expect(inviteCode).toMatch(/^[\w-]{12}$/);

    expect((await guest.call('GET', `/api/invites/${inviteCode}`)).body).toEqual({ campaignId, name: 'The sunken road', gm: 'Alice', role: null });
    expect((await guest.call('POST', `/api/invites/${inviteCode}`)).body).toEqual({ campaignId });
    expect((await host.call('POST', `/api/invites/${inviteCode}`)).body).toEqual({ campaignId });
    const view = (await guest.call('GET', `/api/campaigns/${campaignId}`)).body;
    expect(view).toMatchObject({ name: 'The sunken road', role: 'player', inviteCode: null });
    expect(view.members.map((m: any) => [m.displayName, m.role])).toEqual([
      ['Alice', 'gm'],
      ['Bob', 'player'],
    ]);

    /* Bob builds a character in his own session. Alice, a player in the demo campaign, is the GM here. */
    const s = (await guest.call('POST', '/api/sessions')).body;
    let no = s.nextIntentNo;
    const send = (b: Browser, sessionId: number, target: object, intent: object) =>
      b.call('POST', '/api/intents', { sessionId, intentNo: no++, target, intent });
    const made = (await send(guest, s.sessionId, { newCharacter: true }, { type: 'character.create', name: 'Wren' })).body;
    expect(made).toMatchObject({ ok: true, characterId: expect.any(Number) });
    const target = { characterId: made.characterId };
    const build = {
      race: 'srd51:race:human',
      subrace: null,
      classId: 'srd51:class:fighter',
      background: 'srd51:background:acolyte',
      abilities: { method: 'point-buy', base: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 } },
      choices: {
        'race/language': ['elvish'],
        'class/skills': ['athletics', 'perception'],
        'class/style': ['dueling'],
        'class/equip-1': ['chain'],
        'class/equip-2': ['weapon-shield'],
        'class/equip-2=weapon-shield/weapon': ['srd51:weapon:longsword'],
        'class/equip-3': ['handaxes'],
        'class/equip-4': ['explorers'],
        'background/languages': ['dwarvish', 'giant'],
      },
      details: { name: 'Wren' },
    };
    expect((await send(guest, s.sessionId, target, { type: 'character.saveDraft', build })).body.ok).toBe(true);
    const draft = (await guest.call('GET', `/api/characters/${made.characterId}`)).body;
    expect(draft).toMatchObject({ state: { status: 'draft', build: { race: 'srd51:race:human' } }, campaign: null });
    expect((await outsider.call('GET', `/api/characters/${made.characterId}`)).status).toBe(404);
    const fin = (await send(guest, s.sessionId, target, { type: 'character.finalize' })).body;
    expect(fin).toMatchObject({ ok: true });
    expect((await send(guest, s.sessionId, target, { type: 'character.attach', campaignId: String(campaignId) })).body.ok).toBe(true);

    /* Alice sees it waiting, approves it and grants a level. */
    const hview = (await host.call('GET', `/api/campaigns/${campaignId}`)).body;
    expect(hview.inviteCode).toBe(inviteCode);
    expect(hview.characters).toMatchObject([{ name: 'Wren', ownerName: 'Bob', status: 'pending', level: 1, warnings: [], classId: 'srd51:class:fighter' }]);
    const hs = (await host.call('POST', '/api/sessions')).body;
    let hno = hs.nextIntentNo;
    const hsend = (intent: object) => host.call('POST', '/api/intents', { sessionId: hs.sessionId, intentNo: hno++, target, intent });
    expect((await hsend({ type: 'character.approve' })).body.ok).toBe(true);
    expect((await hsend({ type: 'character.grantLevel' })).body.ok).toBe(true);
    expect((await host.call('GET', `/api/campaigns/${campaignId}`)).body.characters[0]).toMatchObject({ status: 'approved', levelsGranted: 1 });

    expect((await send(guest, s.sessionId, target, { type: 'character.levelUp', choices: {}, hp: 'average' })).body.ok).toBe(true);
    const after = (await guest.call('GET', `/api/characters/${made.characterId}`)).body;
    expect(after).toMatchObject({ state: { levelsGranted: 0, sheet: { level: 2 } }, campaign: { campaignId, status: 'approved', name: 'The sunken road' } });
    expect((await guest.call('GET', '/api/me')).body.characters.find((c: any) => c.name === 'Wren')).toMatchObject({ level: 2, status: 'active' });

    /* Invites off: the old link stops working. */
    expect((await host.call('POST', `/api/campaigns/${campaignId}/invite`, { on: false })).body).toEqual({ inviteCode: null });
    expect((await outsider.call('POST', `/api/invites/${inviteCode}`)).status).toBe(404);
  });
  it('shows players only the map the GM has put them on, and moves them with it', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const gs = (await gm.call('POST', '/api/sessions')).body;
    const made = (
      await gm.call('POST', '/api/intents', {
        sessionId: gs.sessionId,
        intentNo: 1,
        target: { campaignId: 1, newScene: true },
        intent: { type: 'scene.open', name: 'The lower vault', widthFt: 40, heightFt: 30 },
      })
    ).body;
    const vault = made.sceneId as number;
    /* With no map picked, the first is current. Players see only it. */
    expect((await gm.call('GET', '/api/campaigns/1')).body.scenes.length).toBeGreaterThan(1);
    const theirs = (await alice.call('GET', '/api/campaigns/1')).body;
    expect(theirs.currentSceneId).toBe(1);
    expect(theirs.scenes.map((s: { sceneId: number }) => s.sceneId)).toEqual([1]);
    expect((await alice.call('GET', '/api/me')).body.campaigns[0].scenes.map((s: { sceneId: number }) => s.sceneId)).toEqual([1]);
    expect((await alice.call('GET', `/api/scenes/1/${vault}`)).status).toBe(403);
    expect((await gm.call('GET', `/api/scenes/1/${vault}`)).status).toBe(200);
    expect((await alice.call('POST', '/api/campaigns/1/current', { sceneId: vault })).status).toBe(403);
    expect((await gm.call('POST', '/api/campaigns/1/current', { sceneId: 999 })).status).toBe(404);

    /* The GM moves the players: open pages hear of it, and the old map closes to them. */
    const a = await alice.socket();
    a.ws.send(JSON.stringify({ op: 'watch', campaignId: 1, sceneId: 1 }));
    await a.next('watching');
    expect((await gm.call('POST', '/api/campaigns/1/current', { sceneId: vault })).body).toEqual({ currentSceneId: vault });
    expect(await a.next('current')).toEqual({ op: 'current', campaignId: 1, sceneId: vault, open: true });
    expect((await alice.call('GET', `/api/scenes/1/${vault}`)).status).toBe(200);
    expect((await alice.call('GET', '/api/scenes/1/1')).status).toBe(403);
    const as = (await alice.call('POST', '/api/sessions')).body;
    const roll = { sessionId: as.sessionId, intentNo: 1, target: { campaignId: 1, sceneId: 1 }, intent: { type: 'roll', dice: '1d20' } };
    expect((await alice.call('POST', '/api/intents', roll)).status).toBe(403);
    a.ws.send(JSON.stringify({ op: 'watch', campaignId: 1, sceneId: 1 }));
    expect((await a.next('error')).message).toMatch(/not opened this map/);
    a.ws.close();
    /* A screen darkened on the map the players leave lifts as they go. */
    const dark = { sessionId: gs.sessionId, intentNo: 2, target: { campaignId: 1, sceneId: vault }, intent: { type: 'screen.dark', on: true } };
    expect((await gm.call('POST', '/api/intents', dark)).status).toBe(200);
    expect((await gm.call('GET', `/api/scenes/1/${vault}`)).body.scene.dark).toBe(true);
    await gm.call('POST', '/api/campaigns/1/current', { sceneId: 1 });
    expect((await gm.call('GET', `/api/scenes/1/${vault}`)).body.scene.dark).toBeUndefined();
  });
  it('lets the GM choose how moves show, in an encounter and out of one', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    const motion = { combat: { walk: true, speed: 'fast' }, explore: { walk: false, speed: 'slow' } };
    expect((await alice.call('POST', '/api/campaigns/1/motion', motion)).status).toBe(403);
    expect((await gm.call('POST', '/api/campaigns/1/motion', { ...motion, explore: { walk: true, speed: 'warp' } })).status).toBe(400);
    const a = await alice.socket();
    a.ws.send(JSON.stringify({ op: 'watch', campaignId: 1, sceneId: 1 }));
    await a.next('watching');
    expect((await gm.call('POST', '/api/campaigns/1/motion', motion)).body).toEqual(motion);
    /* Pages already open take it up at once. */
    expect(await a.next('motion')).toEqual({ op: 'motion', campaignId: 1, motion });
    a.ws.close();
    expect((await alice.call('GET', '/api/campaigns/1')).body.settings.motion).toEqual(motion);
  });

  it('closes the campaign to players, and opens it again on the map the GM is on', async () => {
    const gm = new Browser();
    await gm.signIn('Morgan');
    const alice = new Browser();
    await alice.signIn('Alice');
    expect((await alice.call('GET', '/api/campaigns/1')).body).toMatchObject({ open: true, currentSceneId: 1 });
    expect((await alice.call('POST', '/api/campaigns/1/open', { open: false })).status).toBe(403);
    expect((await gm.call('POST', '/api/campaigns/1/open', { open: 'yes' })).status).toBe(400);

    const a = await alice.socket();
    a.ws.send(JSON.stringify({ op: 'watch', campaignId: 1, sceneId: 1 }));
    await a.next('watching');
    expect((await gm.call('POST', '/api/campaigns/1/open', { open: false })).body).toEqual({ open: false, currentSceneId: 1 });
    expect(await a.next('current')).toEqual({ op: 'current', campaignId: 1, sceneId: 1, open: false });
    /* Closed: no map for players, not even theirs; the GM still sees every one. */
    const closed = await alice.call('GET', '/api/scenes/1/1');
    expect(closed.status).toBe(403);
    expect(closed.body.code).toBe('closed');
    expect((await alice.call('GET', '/api/campaigns/1')).body).toMatchObject({ open: false, scenes: [] });
    expect((await alice.call('GET', '/api/me')).body.campaigns[0]).toMatchObject({ open: false, scenes: [] });
    expect((await gm.call('GET', '/api/scenes/1/1')).status).toBe(200);
    /* Nor may players act on a map while it is closed; checked as the scene is locked. */
    const s = (await alice.call('POST', '/api/sessions')).body;
    const brannoc = String((await alice.call('GET', '/api/me')).body.characters[0].characterId);
    const step = (intentNo: number, campaignId: number, sceneId: number) => ({
      sessionId: s.sessionId,
      intentNo,
      target: { campaignId, sceneId },
      intent: { type: 'move', creatureId: brannoc, path: [{ x: 22, y: 37 }] },
    });
    const shut = await alice.call('POST', '/api/intents', step(1, 1, 1));
    expect([shut.status, shut.body.code]).toEqual([403, 'closed']);
    const stranger = await alice.call('POST', '/api/intents', step(2, 999, 1));
    expect([stranger.status, stranger.body.code]).toEqual([404, 'not_found']);

    /* Opened from another map: the players are there now. */
    const other = (await gm.call('GET', '/api/campaigns/1')).body.scenes.find((s: { sceneId: number }) => s.sceneId !== 1).sceneId as number;
    expect((await gm.call('POST', '/api/campaigns/1/open', { open: true, sceneId: 999 })).status).toBe(404);
    expect((await gm.call('POST', '/api/campaigns/1/open', { open: true, sceneId: other })).body).toEqual({ open: true, currentSceneId: other });
    expect(await a.next('current')).toEqual({ op: 'current', campaignId: 1, sceneId: other, open: true });
    expect((await alice.call('GET', `/api/scenes/1/${other}`)).status).toBe(200);
    expect((await alice.call('GET', '/api/scenes/1/1')).status).toBe(403);
    const elsewhere = await alice.call('POST', '/api/intents', step(3, 1, 1));
    expect([elsewhere.status, elsewhere.body.code]).toEqual([403, 'forbidden']);
    a.ws.close();
    await gm.call('POST', '/api/campaigns/1/open', { open: true, sceneId: 1 });
  });
});
