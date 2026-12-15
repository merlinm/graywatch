/* Character backup files, downloaded by the owner and restored as a new character; and who else may see a character. */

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
  async intent(target: unknown, intent: unknown) {
    const s = (await this.call('POST', '/api/sessions')).body as { sessionId: number; nextIntentNo: number };
    return (await this.call('POST', '/api/intents', { sessionId: s.sessionId, intentNo: s.nextIntentNo, target, intent })).body;
  }
}

describe('character backups', () => {
  it('downloads a character with its pictures, for its owner only, and restores it as a new character', async () => {
    const alice = new Browser();
    await alice.signIn('Alice');
    const mine = (await alice.call('GET', '/api/me')).body.characters as { characterId: number; name: string }[];
    const brannoc = mine.find((c) => c.name === 'Brannoc')!;
    const pic = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#a52' } })
      .png()
      .toBuffer();
    const { art } = (await (await alice.raw('POST', `/api/characters/${brannoc.characterId}/pictures`, pic, 'image/png')).json()) as { art: string };
    expect((await alice.intent({ characterId: brannoc.characterId }, { type: 'character.portrait', art })).ok).toBe(true);

    const res = await alice.raw('GET', `/api/characters/${brannoc.characterId}/backup`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="Brannoc.graywatch-character.json"');
    const file = (await res.json()) as any;
    expect(file).toMatchObject({ format: 'graywatch-character', version: 1, name: 'Brannoc', character: { status: 'active', portrait: art } });
    expect(file.character.campaign).toBeUndefined();
    expect(file.pictures).toHaveLength(1);

    const bob = new Browser();
    await bob.signIn('Bob');
    expect((await bob.call('GET', `/api/characters/${brannoc.characterId}/backup`)).status).toBe(404);

    /* What the home page does: a new character, its pictures, then the backup. */
    const made = await bob.intent({ newCharacter: true }, { type: 'character.create', name: file.name });
    const copyId = made.characterId as number;
    const up = (await (
      await bob.raw('POST', `/api/characters/${copyId}/pictures`, Buffer.from(file.pictures[0].data, 'base64'), file.pictures[0].mime)
    ).json()) as { art: string };
    const restored = await bob.intent({ characterId: copyId }, { type: 'character.restore', character: { ...file.character, portrait: up.art } });
    expect(restored.ok).toBe(true);

    const copy = (await bob.call('GET', `/api/characters/${copyId}`)).body;
    const original = (await alice.call('GET', `/api/characters/${brannoc.characterId}`)).body;
    expect(copy.state.sheet).toEqual(original.state.sheet);
    expect(copy.state).toMatchObject({ status: 'active', campaign: null, sceneId: null, portrait: up.art });
    expect(original.state.campaign).not.toBeNull();
    const listed = (await bob.call('GET', '/api/me')).body.characters.find((c: { characterId: number }) => c.characterId === copyId);
    expect(listed).toMatchObject({ name: 'Brannoc', status: 'active' });
  });

  it('shows a character to its campaign: the GM may change it, other players only read it (without its notes), and no one else sees it', async () => {
    const alice = new Browser();
    await alice.signIn('Alice');
    const brannoc = ((await alice.call('GET', '/api/me')).body.characters as { characterId: number; name: string }[]).find((c) => c.name === 'Brannoc')!;
    expect((await alice.intent({ characterId: brannoc.characterId }, { type: 'character.notes', notes: 'owes the miller a favour' })).ok).toBe(true);
    const own = (await alice.call('GET', `/api/characters/${brannoc.characterId}`)).body;
    expect(own).toMatchObject({ access: 'owner', state: { notes: 'owes the miller a favour' } });

    const gm = new Browser();
    await gm.signIn('Morgan');
    expect((await gm.call('GET', `/api/characters/${brannoc.characterId}`)).body).toMatchObject({ access: 'gm', state: { notes: 'owes the miller a favour' } });

    const bob = new Browser();
    await bob.signIn('Bob');
    const seen = await bob.call('GET', `/api/characters/${brannoc.characterId}`);
    expect(seen.status).toBe(200);
    expect(seen.body.access).toBe('view');
    expect(seen.body.state.sheet).toEqual(own.state.sheet);
    expect(seen.body.state.notes).toBeUndefined();
    expect((await bob.intent({ characterId: brannoc.characterId }, { type: 'character.inspiration', on: true })).ok).toBe(false);

    /* A character in no campaign: its owner's alone. */
    const loner = (await bob.intent({ newCharacter: true }, { type: 'character.create', name: 'Nobody' })).characterId as number;
    expect((await alice.call('GET', `/api/characters/${loner}`)).status).toBe(404);
    expect((await gm.call('GET', `/api/characters/${loner}`)).status).toBe(404);
  });
});
