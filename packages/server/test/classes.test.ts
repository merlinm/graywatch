/* Classes an account uploads: kept with their report, its owner's alone, and played by their characters as a snapshot. */

import type { AddressInfo } from 'node:net';
import { deriveSheet, type CharacterBuild, type CharacterState, type ClassDef } from '@graywatch/engine';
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
  async intent(target: unknown, intent: unknown) {
    const s = (await this.call('POST', '/api/sessions')).body as { sessionId: number; nextIntentNo: number };
    return (await this.call('POST', '/api/intents', { sessionId: s.sessionId, intentNo: s.nextIntentNo, target, intent })).body;
  }
}

const WARDEN = {
  format: 'graywatch-class',
  version: 1,
  id: 'hedge-warden',
  name: 'Hedge Warden',
  summary: 'A keeper of the hedgerows.',
  hitDie: 8,
  saves: ['str', 'wis'],
  armor: ['light'],
  weapons: ['simple'],
  tools: [],
  skills: { count: 2, from: ['nature', 'survival', 'perception'] },
  equipment: [{ items: ['srd51:weapon:quarterstaff'] }],
  levels: {
    '1': [
      { id: 'thorn-step', name: 'Thorn Step', text: 'Walk through brambles as if they were open ground.', gm: { cost: 'none' } },
      { id: 'tough-bark', name: 'Tough Bark', text: 'Your skin hardens.', auto: { hpPerLevel: 1 } },
    ],
  },
};

const stateOf = async (characterId: number) =>
  (await pool.query<{ state: CharacterState }>('SELECT state FROM gw.character WHERE character_id = $1', [characterId])).rows[0]!.state;

describe('uploaded classes', () => {
  it("keeps a class with its report, for its owner's eyes only", async () => {
    const [alice, bob] = [new Browser(), new Browser()];
    await alice.signIn('Alice');
    await bob.signIn('Bob');

    const bad = await alice.call('POST', '/api/classes', { file: { ...WARDEN, hitDie: 7 } });
    expect(bad.body).toMatchObject({ ok: false, report: { problems: [{ path: 'hitDie' }] } });
    expect((await alice.call('GET', '/api/classes')).body.classes).toEqual([]);

    const up = await alice.call('POST', '/api/classes', { file: WARDEN });
    expect(up.body).toMatchObject({ ok: true, key: 'hedge-warden', id: `home:${alice.accountId}:hedge-warden`, version: 1 });
    expect(up.body.report.gm.map((g: { name: string }) => g.name)).toEqual(['Thorn Step']);
    /* The same file again keeps its version. */
    expect((await alice.call('POST', '/api/classes', { file: WARDEN })).body.version).toBe(1);

    expect((await alice.call('GET', '/api/classes')).body.classes).toEqual([
      expect.objectContaining({ key: 'hedge-warden', name: 'Hedge Warden', version: 1, gm: 1, automated: 1 }),
    ]);
    expect((await alice.call('GET', '/api/classes/hedge-warden')).body).toMatchObject({ file: WARDEN, def: { id: up.body.id } });
    expect((await bob.call('GET', '/api/classes')).body.classes).toEqual([]);
    expect((await bob.call('GET', '/api/classes/hedge-warden')).status).toBe(404);
    expect((await bob.call('DELETE', '/api/classes/hedge-warden')).status).toBe(404);
  });

  it('is played by its owner as a snapshot, moved up to a new version when they ask', async () => {
    const [alice, bob] = [new Browser(), new Browser()];
    await alice.signIn('Alice');
    await bob.signIn('Bob');
    const id = `home:${alice.accountId}:hedge-warden`;

    const { characterId } = await alice.intent({ newCharacter: true }, { type: 'character.create', name: 'Bramble' });
    const target = { characterId };
    const bobs = (await bob.intent({ newCharacter: true }, { type: 'character.create', name: 'Thief' })).characterId as number;
    expect(await bob.intent({ characterId: bobs }, { type: 'character.useClass', classId: id })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await alice.intent(target, { type: 'character.useClass', classId: `home:${alice.accountId}:nothing` })).toMatchObject({
      ok: false,
      code: 'invalid',
    });
    expect(await alice.intent(target, { type: 'character.useClass', classId: id })).toMatchObject({ ok: true });

    const def = (await stateOf(characterId)).build.classes![0]! as ClassDef;
    expect(def.id).toBe(id);
    const build: CharacterBuild = {
      race: 'srd51:race:dwarf',
      subrace: 'srd51:subrace:hill-dwarf',
      classId: id,
      background: 'srd51:background:acolyte',
      abilities: { method: 'standard-array', base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 } },
      choices: {},
      details: { name: 'Bramble' },
    };
    for (const c of deriveSheet({ ...build, classes: [def] }).choices)
      if (c.picked.length < c.count) {
        const had = new Set(Object.values(build.choices).flat());
        build.choices[c.id] = c.options
          .map((o) => (typeof o === 'string' ? o : o.id))
          .filter((o) => !had.has(o) && !['common', 'dwarvish', 'insight', 'religion'].includes(o))
          .slice(0, c.count);
      }
    expect(await alice.intent(target, { type: 'character.saveDraft', build })).toMatchObject({ ok: true });
    expect(await alice.intent(target, { type: 'character.finalize' })).toMatchObject({ ok: true });
    /* d8 + Con +3 (14, dwarf +2), hill dwarf +1, Tough Bark +1. */
    expect((await stateOf(characterId)).sheet!.maxHp).toBe(13);

    /* A new version changes nothing until the owner moves the character up to it. */
    expect((await alice.call('POST', '/api/classes', { file: { ...WARDEN, hitDie: 10 } })).body.version).toBe(2);
    expect((await stateOf(characterId)).sheet!.maxHp).toBe(13);
    expect(await alice.intent(target, { type: 'character.useClass', classId: id })).toMatchObject({ ok: true });
    expect((await stateOf(characterId)).sheet!.maxHp).toBe(15);

    /* Taken away, it stays with the character. */
    expect((await alice.call('DELETE', '/api/classes/hedge-warden')).status).toBe(200);
    expect((await alice.call('GET', '/api/classes')).body.classes).toEqual([]);
    expect((await stateOf(characterId)).build.classes?.[0]?.hitDie).toBe(10);
  });
});
