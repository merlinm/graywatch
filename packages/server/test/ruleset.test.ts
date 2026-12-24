/*
 * Rulesets in the product: a Graywatch campaign is started by an admin only
 * (for now), takes Graywatch characters only, and its scenes play by its
 * rules; whoever has nothing to do with it sees none of this.
 */

import { seededRng } from '@graywatch/engine';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_PARTY } from '../src/demo';
import { createGateway } from '../src/gateway';
import { libraryMap } from '../src/mapLibrary';
import { seedDemo } from '../src/seed';
import { createCharacter, createScene, joinCampaign, loadScene, openSession, submitCharacterIntent, submitSceneIntent } from '../src/store';
import { talentCharacter } from '../src/talentBuilds';
import { ROSTER } from '../src/talentRoster';
import { newPool, resetDb } from './db';

const TOKEN = 'the-admin-token-for-tests';
const pool = newPool();
let gateway: ReturnType<typeof createGateway>;
let base = '';

beforeAll(async () => {
  await resetDb(pool);
  await seedDemo(pool);
  gateway = createGateway({ pool, devSignIn: true, adminToken: TOKEN });
  await new Promise<void>((r) => gateway.server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(gateway.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await gateway.close();
  await pool.end();
});

async function signedIn(name: string) {
  const accounts = (await (await fetch(`http://${base}/api/dev/accounts`)).json()) as { accountId: number; displayName: string }[];
  const accountId = Number(accounts.find((a) => a.displayName === name)!.accountId);
  const jar = new Map<string, string>();
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`http://${base}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of r.headers.getSetCookie()) {
      const [k, ...v] = c.split(';')[0]!.split('=');
      jar.set(k!, v.join('='));
    }
    return { status: r.status, body: (await r.json()) as any };
  };
  await call('POST', '/dev/signin', { accountId });
  const sessionId = await openSession(pool, accountId);
  let n = 0;
  return { accountId, call, by: () => ({ accountId, sessionId, intentNo: ++n }) };
}
type Who = Awaited<ReturnType<typeof signedIn>>;

async function character(who: Who, ruleset: 'talents' | '5e'): Promise<number> {
  const build = ruleset === 'talents' ? talentCharacter('0', ROSTER.knight!, 1, seededRng(3)).build : DEMO_PARTY[0]!.build;
  const { characterId } = await createCharacter(pool, { ...who.by(), name: `One of ${ruleset}` });
  expect(await submitCharacterIntent(pool, { ...who.by(), characterId, intent: { type: 'character.saveDraft', build } })).toMatchObject({ ok: true });
  expect(await submitCharacterIntent(pool, { ...who.by(), characterId, intent: { type: 'character.finalize' } })).toMatchObject({ ok: true });
  return characterId;
}

describe('rulesets', () => {
  it('a Graywatch campaign: for an admin to start, for Graywatch characters to join', async () => {
    const morgan = await signedIn('Morgan');
    const alice = await signedIn('Alice');
    expect((await morgan.call('GET', '/me')).body.rulesets).toBeFalsy();
    expect((await morgan.call('POST', '/campaigns', { name: 'Ash Road', ruleset: 'talents' })).status).toBe(403);

    expect((await morgan.call('POST', '/admin/unlock', { token: TOKEN })).status).toBe(200);
    expect((await morgan.call('GET', '/me')).body.rulesets).toBe(true);
    expect((await morgan.call('POST', '/campaigns', { name: 'Ash Road', ruleset: 'chess' })).status).toBe(400);
    const made = await morgan.call('POST', '/campaigns', { name: 'Ash Road', ruleset: 'talents' });
    expect(made.status).toBe(200);
    const campaignId = Number(made.body.campaignId);
    const plain = Number((await morgan.call('POST', '/campaigns', { name: 'Plain Road' })).body.campaignId);

    /* A player who has nothing to do with it sees nothing of it, until they join. */
    expect((await alice.call('GET', '/me')).body.rulesets).toBeFalsy();
    await joinCampaign(pool, campaignId, alice.accountId, 'player');
    await joinCampaign(pool, plain, alice.accountId, 'player');
    const home = (await alice.call('GET', '/me')).body;
    expect(home.rulesets).toBe(true);
    const listed = home.campaigns.find((c: any) => Number(c.campaignId) === campaignId);
    expect(listed.ruleset).toBe('talents');
    expect(home.campaigns.find((c: any) => Number(c.campaignId) === plain).ruleset).toBeUndefined();

    const gray = await character(alice, 'talents');
    const five = await character(alice, '5e');
    const attach = (characterId: number, to: number) =>
      submitCharacterIntent(pool, { ...alice.by(), characterId, intent: { type: 'character.attach', campaignId: String(to) } });
    expect(await attach(five, campaignId)).toMatchObject({ ok: false });
    expect(await attach(gray, plain)).toMatchObject({ ok: false });
    expect(await attach(gray, campaignId)).toMatchObject({ ok: true });
    expect(await attach(five, plain)).toMatchObject({ ok: true });

    /* Its scenes play by its rules; the GM may stand a character on either side. */
    const lib = libraryMap('broken-lookout')!;
    const { sceneId } = await createScene(pool, { ...morgan.by(), campaignId, name: 'Lookout', map: lib.map, background: lib.background, steps: lib.steps });
    expect((await loadScene(pool, campaignId, sceneId))!.ruleset).toBe('talents');
    await submitCharacterIntent(pool, { ...morgan.by(), characterId: gray, intent: { type: 'character.approve' } });
    const placed = await submitSceneIntent(pool, {
      ...morgan.by(),
      campaignId,
      sceneId,
      intent: { type: 'token.place', characterId: String(gray), pos: { x: 42, y: 72 }, side: 'foe' },
    });
    expect(placed).toMatchObject({ ok: true });
    expect((await loadScene(pool, campaignId, sceneId))!.tokens[String(gray)]!.side).toBe('foe');
  });
});
