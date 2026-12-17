import { mapFromRows, scriptedRng, type CharacterBuild, type CharacterIntent, type SceneIntent } from '@graywatch/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { home } from '../src/views';
import {
  campaignRules,
  createCampaign,
  createCharacter,
  createScene,
  deleteCampaign,
  joinCampaign,
  loadCharacter,
  loadScene,
  removeMember,
  roleOf,
  setCampaignRolls,
  setFreeFeats,
  setRollPrefs,
  submitCharacterIntent,
  submitSceneIntent,
  verifyStream,
} from '../src/store';
import { newPool, resetDb, signIn, type Client } from './db';

const pool = newPool();
let gm: Client, alice: Client, bob: Client, campaign: number, other: number;
const build = (): CharacterBuild => ({
  race: 'srd51:race:dwarf',
  subrace: 'srd51:subrace:hill-dwarf',
  classId: 'srd51:class:fighter',
  background: 'srd51:background:acolyte',
  abilities: { method: 'standard-array', base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 } },
  choices: {
    'race/tool': ['smiths-tools'],
    'class/skills': ['athletics', 'perception'],
    'class/style': ['defense'],
    'class/equip-1': ['chain'],
    'class/equip-2': ['weapon-shield'],
    'class/equip-2=weapon-shield/weapon': ['srd51:weapon:battleaxe'],
    'class/equip-3': ['handaxes'],
    'class/equip-4': ['explorers'],
    'background/languages': ['elvish', 'giant'],
  },
  details: { name: 'Brannoc' },
});

const act = (characterId: number, who: Client, intent: CharacterIntent, extra: { rolls?: number[]; intentNo?: number } = {}) =>
  submitCharacterIntent(pool, { characterId, ...who.actor(extra.intentNo), intent, ...(extra.rolls ? { rng: scriptedRng(extra.rolls) } : {}) });
const sceneAct = (campaignId: number, sceneId: number, who: Client, intent: SceneIntent) =>
  submitSceneIntent(pool, { campaignId, sceneId, ...who.actor(), intent });

beforeAll(async () => {
  await resetDb(pool);
  [gm, alice, bob] = [await signIn(pool, 'GM'), await signIn(pool, 'Alice'), await signIn(pool, 'Bob')];
  campaign = await createCampaign(pool, gm.accountId, 'The Sunken Crypt');
  other = await createCampaign(pool, gm.accountId, 'Elsewhere');
  await joinCampaign(pool, campaign, alice.accountId, 'player');
  await joinCampaign(pool, other, alice.accountId, 'player');
});
afterAll(() => pool.end());

describe('characters on the account', () => {
  it('drafts, finalizes and stores the derived sheet', async () => {
    const { characterId } = await createCharacter(pool, { ...alice.actor(), name: 'Brannoc' });
    const draft = await pool.query('SELECT status, preview FROM gw.character WHERE character_id = $1', [characterId]);
    expect(draft.rows[0].status).toBe('draft');
    expect(draft.rows[0].preview.pending.map((p: { id: string }) => p.id)).toContain('race');

    expect(await act(characterId, bob, { type: 'character.saveDraft', build: build() })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await act(characterId, alice, { type: 'character.saveDraft', build: build() })).toMatchObject({ ok: true });
    const saved = (await pool.query('SELECT preview FROM gw.character WHERE character_id = $1', [characterId])).rows[0].preview;
    expect(saved).toMatchObject({ complete: true, pending: [], errors: [] });

    expect(await act(characterId, alice, { type: 'character.finalize' })).toMatchObject({ ok: true });
    const row = (await pool.query(`SELECT status, name, level, sheet->'ac'->>'value' AS ac, preview FROM gw.character WHERE character_id = $1`, [characterId]))
      .rows[0];
    expect(row).toEqual({ status: 'active', name: 'Brannoc', level: 1, ac: '19', preview: null });
    expect(await verifyStream(pool, { stream: 'character', characterId })).toEqual({ ok: true, events: 3 });
  });

  it('rolls ability scores once; a retried request returns the same roll', async () => {
    const { characterId } = await createCharacter(pool, { ...alice.actor(), name: 'Roller' });
    const rolls = Array(24).fill(3);
    const first = await act(characterId, alice, { type: 'character.rollAbilities' }, { rolls });
    const retry = await act(characterId, alice, { type: 'character.rollAbilities' }, { rolls: Array(24).fill(6), intentNo: alice.last });
    expect(retry).toMatchObject({ ok: true, replayed: true });
    expect(retry.ok && retry.events[0]!.payload).toEqual(first.ok && first.events[0]!.payload);
    expect(await act(characterId, alice, { type: 'character.rollAbilities' }, { rolls })).toMatchObject({ ok: false, code: 'invalid' });
    expect((await loadCharacter(pool, characterId))!.rolled!.sets.map((s) => s.total)).toEqual([9, 9, 9, 9, 9, 9]);
  });
});

describe('campaigns', () => {
  let characterId: number;

  beforeAll(async () => {
    ({ characterId } = await createCharacter(pool, { ...alice.actor(), name: 'Brannoc' }));
    await act(characterId, alice, { type: 'character.saveDraft', build: build() });
    await act(characterId, alice, { type: 'character.finalize' });
  });

  it('attaches with GM approval, one campaign at a time', async () => {
    expect(await act(characterId, alice, { type: 'character.attach', campaignId: 'not-a-number' })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await act(characterId, alice, { type: 'character.attach', campaignId: String(campaign) })).toMatchObject({ ok: true });
    const status = async () =>
      (await pool.query('SELECT campaign_id, status FROM gw.campaign_character WHERE character_id = $1 ORDER BY attached', [characterId])).rows;
    expect(await status()).toEqual([{ campaign_id: campaign, status: 'pending' }]);

    expect(await act(characterId, alice, { type: 'character.attach', campaignId: String(other) })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await act(characterId, alice, { type: 'character.approve' })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await act(characterId, gm, { type: 'character.approve' })).toMatchObject({ ok: true });
    expect(await status()).toEqual([{ campaign_id: campaign, status: 'approved' }]);

    /* The database enforces it too, whatever the application does. */
    await expect(
      pool.query(`INSERT INTO gw.campaign_character (campaign_id, character_id, status) VALUES ($1, $2, 'approved')`, [other, characterId]),
    ).rejects.toThrow(/campaign_character_one/);
  });

  it('opens a scene from a library setup and places the party as themselves', async () => {
    const map = mapFromRows(['##########', '#........#', '#..,,....#', '#..##....#', '#........#', '##########'], { scale: 5 });
    const mapId = (
      await pool.query<{ m: number }>(`SELECT gw.map_create($1, 'Crypt hall', $2, $3, $4) AS m`, [gm.accountId, map.width, map.height, map.terrain])
    ).rows[0]!.m;
    const placements = [
      { ref: 'srd51:monster:goblin', id: 'g1', x: 32, y: 7 },
      { ref: 'goblin', id: 'g2', x: 37, y: 22, name: 'Goblin archer', hidden: true },
    ];
    const setupId = (
      await pool.query<{ s: number }>(`SELECT gw.setup_create($1, $2, 'Goblin ambush', $3) AS s`, [gm.accountId, mapId, JSON.stringify(placements)])
    ).rows[0]!.s;
    const adventureId = (await pool.query<{ a: number }>(`SELECT gw.adventure_create($1, 'Into the crypt') AS a`, [campaign])).rows[0]!.a;
    const pc = String(characterId);

    await expect(createScene(pool, { campaignId: campaign, ...alice.actor(), setupId })).rejects.toThrow(/only the GM/);
    const { sceneId } = await createScene(pool, { campaignId: campaign, ...gm.actor(), setupId, adventureId, position: 1 });
    const place = await sceneAct(campaign, sceneId, gm, { type: 'token.place', characterId: pc, pos: { x: 7, y: 7 } });
    expect(place.ok).toBe(true);

    const rows = (
      await pool.query('SELECT token_id, name, kind, hp, hidden FROM gw.scene_token WHERE campaign_id = $1 AND scene_id = $2 ORDER BY kind, token_id', [
        campaign,
        sceneId,
      ])
    ).rows;
    expect(rows).toEqual([
      { token_id: pc, name: 'Brannoc', kind: 'character', hp: null, hidden: false },
      { token_id: 'g1', name: 'Goblin', kind: 'monster', hp: 7, hidden: false },
      { token_id: 'g2', name: 'Goblin archer', kind: 'monster', hp: 7, hidden: true },
    ]);
    const row = (
      await pool.query('SELECT name, adventure_id, setup_id, map_id, status FROM gw.scene WHERE campaign_id = $1 AND scene_id = $2', [campaign, sceneId])
    ).rows[0];
    expect(row).toEqual({ name: 'Goblin ambush', adventure_id: adventureId, setup_id: setupId, map_id: mapId, status: 'open' });

    /* The scene points at an immutable copy of the map; editing the library map leaves it alone. */
    const { map_version: version, state } = (
      await pool.query('SELECT map_version, state FROM gw.scene WHERE campaign_id = $1 AND scene_id = $2', [campaign, sceneId])
    ).rows[0];
    expect(state.map).toEqual({ id: `${gm.accountId}.${mapId}.${version}`, width: 50, height: 30 });
    await pool.query(`UPDATE gw.map SET terrain = repeat('.', 1500) WHERE account_id = $1 AND map_id = $2`, [gm.accountId, mapId]);
    const copy = await pool.query('SELECT terrain FROM gw.map_version WHERE account_id = $1 AND map_id = $2 AND version = $3', [gm.accountId, mapId, version]);
    expect(copy.rows[0].terrain).toBe(map.terrain);
    const moved = await sceneAct(campaign, sceneId, gm, { type: 'move', creatureId: pc, path: [{ x: 7, y: 2 }] });
    expect(moved).toMatchObject({ ok: false, code: 'blocked' }); /* the copy still has the wall */
    /* The campaign's reaction timeout carries into the scene. */
    expect((await loadScene(pool, campaign, sceneId))!.settings.reactionTimeoutSec).toBe(60);
    expect((await loadCharacter(pool, characterId))!.sceneId).toBe(`${campaign}.${sceneId}`);
    expect((await pool.query('SELECT campaign_id, scene_id FROM gw.character WHERE character_id = $1', [characterId])).rows[0]).toEqual({
      campaign_id: campaign,
      scene_id: sceneId,
    });

    /*
     * On one scene at a time: placed on another map, it leaves this one in the
     * same breath; refused there, it stays here. Only the GM moves it.
     */
    const second = await createScene(pool, { campaignId: campaign, ...gm.actor(), mapId });
    expect(second.map.id).toBe(`${gm.accountId}.${mapId}.${version + 1}`);
    const onScenes = async () =>
      (await pool.query('SELECT scene_id FROM gw.scene_token WHERE campaign_id = $1 AND token_id = $2 ORDER BY scene_id', [campaign, pc])).rows.map(
        (r) => r.scene_id,
      );
    const offMap = await sceneAct(campaign, second.sceneId, gm, { type: 'token.place', characterId: pc, pos: { x: 300, y: 7 } });
    expect(offMap).toMatchObject({ ok: false, code: 'blocked' });
    expect(await sceneAct(campaign, second.sceneId, alice, { type: 'token.place', characterId: pc, pos: { x: 7, y: 7 } })).toMatchObject({ ok: false });
    expect(await onScenes()).toEqual([sceneId]);
    expect((await loadCharacter(pool, characterId))!.sceneId).toBe(`${campaign}.${sceneId}`);
    const there = await sceneAct(campaign, second.sceneId, gm, { type: 'token.place', characterId: pc, pos: { x: 7, y: 7 } });
    expect(there.ok).toBe(true);
    expect(await onScenes()).toEqual([second.sceneId]);
    expect((await loadCharacter(pool, characterId))!.sceneId).toBe(`${campaign}.${second.sceneId}`);
    expect((await loadScene(pool, campaign, sceneId))!.tokens[pc]).toBeUndefined();
    const back = await sceneAct(campaign, sceneId, gm, { type: 'token.place', characterId: pc, pos: { x: 7, y: 7 } });
    expect(back.ok).toBe(true);
    expect(await onScenes()).toEqual([sceneId]);
    expect(await verifyStream(pool, { stream: 'scene', campaignId: campaign, sceneId: second.sceneId })).toMatchObject({ ok: true });

    const start = await sceneAct(campaign, sceneId, gm, { type: 'combat.start' });
    expect(start.ok).toBe(true);
    const removed = await sceneAct(campaign, sceneId, gm, { type: 'token.remove', tokenId: pc });
    expect(removed.ok).toBe(true);
    expect(await verifyStream(pool, { stream: 'scene', campaignId: campaign, sceneId })).toMatchObject({ ok: true });
    expect(await verifyStream(pool, { stream: 'character', characterId })).toMatchObject({ ok: true });
  });

  it('the GM removes a character standing on a map mid-fight: it leaves the map and the campaign in one go', async () => {
    const pc = String(characterId);
    const sceneId = Number((await pool.query('SELECT scene_id FROM gw.scene WHERE campaign_id = $1 ORDER BY scene_id LIMIT 1', [campaign])).rows[0].scene_id);
    expect((await sceneAct(campaign, sceneId, gm, { type: 'token.place', characterId: pc, pos: { x: 7, y: 7 } })).ok).toBe(true);
    expect((await loadScene(pool, campaign, sceneId))!.combat!.order).toContain(pc);
    expect(await act(characterId, bob, { type: 'character.detach' })).toMatchObject({ ok: false, code: 'forbidden' });
    expect((await loadScene(pool, campaign, sceneId))!.tokens[pc]).toBeDefined();

    const removed = await act(characterId, gm, { type: 'character.detach', reason: 'removed by the GM' });
    expect(removed).toMatchObject({ ok: true });
    expect(await act(characterId, gm, { type: 'character.detach', reason: 'removed by the GM' }, { intentNo: gm.last })).toMatchObject({
      ok: true,
      replayed: true,
    });
    const scene = (await loadScene(pool, campaign, sceneId))!;
    expect(scene.tokens[pc]).toBeUndefined();
    expect(scene.combat!.order).not.toContain(pc);
    expect(await loadCharacter(pool, characterId)).toMatchObject({ campaign: null, sceneId: null });
    expect(await verifyStream(pool, { stream: 'scene', campaignId: campaign, sceneId })).toMatchObject({ ok: true });
    expect(await verifyStream(pool, { stream: 'character', characterId })).toMatchObject({ ok: true });
    /* Back again, for what follows. */
    expect(await act(characterId, alice, { type: 'character.attach', campaignId: String(campaign) })).toMatchObject({ ok: true });
  });

  it('players can leave, and then join another campaign', async () => {
    expect(await act(characterId, alice, { type: 'character.detach', reason: 'new table' })).toMatchObject({ ok: true });
    expect(await act(characterId, alice, { type: 'character.attach', campaignId: String(other) })).toMatchObject({ ok: true });
    const rows = (await pool.query('SELECT campaign_id, status FROM gw.campaign_character WHERE character_id = $1 ORDER BY attached', [characterId])).rows;
    expect(rows).toEqual([
      { campaign_id: campaign, status: 'left' },
      { campaign_id: campaign, status: 'left' },
      { campaign_id: other, status: 'pending' },
    ]);
    expect(await verifyStream(pool, { stream: 'character', characterId })).toMatchObject({ ok: true });
  });
});

describe('free feats', () => {
  it("follow the campaign's say onto its characters, and go when the campaign does", async () => {
    const feats = await createCampaign(pool, gm.accountId, 'Feats');
    await joinCampaign(pool, feats, alice.accountId, 'player');
    const { characterId } = await createCharacter(pool, { ...alice.actor(), name: 'Brannoc' });
    await act(characterId, alice, { type: 'character.saveDraft', build: build() });
    await act(characterId, alice, { type: 'character.finalize' });
    await act(characterId, alice, { type: 'character.attach', campaignId: String(feats) });
    const now = async () => (await loadCharacter(pool, characterId))!;
    const has = async () => (await now()).sheet!.features.some((f) => f.id === 'grappler');

    await setFreeFeats(pool, gm.accountId, feats, [1]);
    expect((await campaignRules(pool, feats))!.freeFeats).toEqual([1]);
    expect((await now()).build.freeFeats).toEqual([1]);
    const pick = { type: 'character.rechoose', path: 'free@1/feat', choices: { 'free@1/feat': ['srd51:feat:grappler'] } } satisfies CharacterIntent;
    expect(await act(characterId, alice, pick)).toMatchObject({ ok: true });
    expect(await has()).toBe(true);

    await setFreeFeats(pool, gm.accountId, feats, []);
    expect(await has()).toBe(false);
    await setFreeFeats(pool, gm.accountId, feats, [1]);
    expect(await has()).toBe(true);

    expect(await deleteCampaign(pool, gm.actor(), feats)).toBe(true);
    expect(await now()).toMatchObject({ campaign: null, build: { choices: { 'free@1/feat': ['srd51:feat:grappler'] } } });
    expect((await now()).build.freeFeats).toBeUndefined();
    expect(await has()).toBe(false);
    expect(await verifyStream(pool, { stream: 'character', characterId })).toMatchObject({ ok: true });
  });
});

describe('players', () => {
  it('a player brings more than one character, and the GM removes a player with all of theirs', async () => {
    await joinCampaign(pool, campaign, bob.accountId, 'player');
    const made: number[] = [];
    for (const name of ['Torga', 'Wren']) {
      const { characterId } = await createCharacter(pool, { ...bob.actor(), name });
      await act(characterId, bob, { type: 'character.saveDraft', build: { ...build(), details: { name } } });
      await act(characterId, bob, { type: 'character.finalize' });
      expect(await act(characterId, bob, { type: 'character.attach', campaignId: String(campaign) })).toMatchObject({ ok: true });
      expect(await act(characterId, gm, { type: 'character.approve' })).toMatchObject({ ok: true });
      made.push(characterId);
    }
    const sceneId = Number((await pool.query('SELECT scene_id FROM gw.scene WHERE campaign_id = $1 ORDER BY scene_id LIMIT 1', [campaign])).rows[0].scene_id);
    expect((await sceneAct(campaign, sceneId, gm, { type: 'token.place', characterId: String(made[0]), pos: { x: 12, y: 12 } })).ok).toBe(true);

    await expect(removeMember(pool, alice.actor(), campaign, bob.accountId)).rejects.toThrow(/only the GM/);
    await expect(removeMember(pool, gm.actor(), campaign, gm.accountId)).rejects.toThrow(/GM cannot be removed/);
    await removeMember(pool, gm.actor(), campaign, bob.accountId);
    expect(await roleOf(pool, campaign, bob.accountId)).toBeNull();
    for (const id of made) expect(await loadCharacter(pool, id)).toMatchObject({ status: 'active', campaign: null, sceneId: null });
    expect((await loadScene(pool, campaign, sceneId))!.tokens[String(made[0])]).toBeUndefined();
    expect(await verifyStream(pool, { stream: 'scene', campaignId: campaign, sceneId })).toMatchObject({ ok: true });
    /* A retry of the same intent finds them gone. */
    await removeMember(pool, { ...gm.actor(gm.last) }, campaign, bob.accountId);
  });
});

describe('campaigns looking for players', () => {
  it('lists them on home pages; anyone joins; a removed player is not offered it again until invited', async () => {
    const carol = await signIn(pool, 'Carol');
    const listed = await createCampaign(pool, gm.accountId, 'Open Table');
    const lookingFor = async (who: Client) => (await home(pool, who.accountId))!.looking.map((l) => l.campaignId);
    const joinListed = async (who: Client) =>
      (await pool.query<{ ok: boolean }>('SELECT gw.campaign_join_listed($1, $2) AS ok', [listed, who.accountId])).rows[0]!.ok;

    expect(await lookingFor(carol)).not.toContain(listed);
    expect(await joinListed(carol)).toBe(false);

    await pool.query('SELECT gw.campaign_joining_set($1, $2, $3)', [listed, true, false]);
    expect((await home(pool, carol.accountId))!.looking).toContainEqual({
      campaignId: listed,
      name: 'Open Table',
      gmName: 'GM',
      players: 0,
      approvalRequired: false,
      /* A new campaign: closed, with no scene to picture. */
      open: false,
      background: null,
    });
    expect(await lookingFor(gm)).not.toContain(listed);
    expect((await campaignRules(pool, listed))!.approvalRequired).toBe(false);

    expect(await joinListed(carol)).toBe(true);
    expect(await roleOf(pool, listed, carol.accountId)).toBe('player');
    expect(await lookingFor(carol)).not.toContain(listed);
    expect((await home(pool, carol.accountId))!.campaigns.find((c) => c.campaignId === listed)).toMatchObject({ lookingForPlayers: true, party: [] });

    await removeMember(pool, gm.actor(), listed, carol.accountId);
    expect(await roleOf(pool, listed, carol.accountId)).toBeNull();
    expect(await lookingFor(carol)).not.toContain(listed);
    expect(await joinListed(carol)).toBe(false);

    /* The GM's invite link lets them back in. */
    await pool.query('SELECT gw.campaign_invite_set($1, $2)', [listed, 'open-table-code']);
    await pool.query('SELECT * FROM gw.invite_accept($1, $2)', ['open-table-code', carol.accountId]);
    expect(await roleOf(pool, listed, carol.accountId)).toBe('player');
    await pool.query('SELECT gw.campaign_member_remove($1, $2)', [listed, carol.accountId]);
    await pool.query('SELECT * FROM gw.invite_accept($1, $2)', ['open-table-code', carol.accountId]);
    expect(await joinListed(carol)).toBe(true);
  });
});

describe('deleting a character', () => {
  it('goes for good for its owner, and not while it is in a campaign', async () => {
    const del = async (who: Client, id: number) => (await pool.query<{ r: string }>('SELECT gw.character_delete($1, $2) AS r', [who.accountId, id])).rows[0]!.r;
    const { characterId } = await createCharacter(pool, { ...alice.actor(), name: 'Doomed' });
    expect(await act(characterId, alice, { type: 'character.saveDraft', build: build() })).toMatchObject({ ok: true });
    expect(await act(characterId, alice, { type: 'character.finalize' })).toMatchObject({ ok: true });
    expect(await act(characterId, alice, { type: 'character.attach', campaignId: String(campaign) })).toMatchObject({ ok: true });

    expect(await del(bob, characterId)).toBe('not_found');
    expect(await del(alice, characterId)).toBe('in_campaign');
    expect(await act(characterId, alice, { type: 'character.detach' })).toMatchObject({ ok: true });
    expect(await del(alice, characterId)).toBe('ok');
    expect(await loadCharacter(pool, characterId)).toBeNull();
    expect((await pool.query('SELECT count(*)::INT AS n FROM gw.character_event WHERE character_id = $1', [characterId])).rows[0].n).toBe(0);
    expect(await del(alice, characterId)).toBe('not_found');
  });
});

describe('who rolls', () => {
  it("keeps the campaign's say and each player's own choices, and every open scene hears of a change", async () => {
    expect((await campaignRules(pool, other))!.rolls).toEqual({
      saves: 'choice',
      attacks: 'choice',
      initiative: 'choice',
      checks: 'choice',
      spellDamage: 'choice',
    });
    expect((await campaignRules(pool, other))!.manualRolls).toBe(true);
    const mine = { saves: 'manual', attacks: 'engine', initiative: 'player', checks: 'engine', spellDamage: 'engine' } as const;
    await setRollPrefs(pool, alice.accountId, mine);
    expect((await home(pool, alice.accountId))!.rollPrefs).toEqual(mine);

    /* A scene made now starts with the campaign's say and Alice's choices. */
    const map = mapFromRows(['######', '#....#', '######'], { scale: 5 });
    const { sceneId } = await createScene(pool, { campaignId: other, ...gm.actor(), fog: false, name: 'Rolls', map });
    let s = (await loadScene(pool, other, sceneId))!;
    expect(s.settings.players?.[String(alice.accountId)]).toEqual(mine);
    expect(s.settings.rolls?.saves).toBe('choice');

    /* The GM rolls saves on the server and turns typed dice off: the scene follows. */
    await setCampaignRolls(
      pool,
      gm.accountId,
      other,
      { saves: 'engine', attacks: 'player', initiative: 'choice', checks: 'choice', spellDamage: 'choice' },
      false,
    );
    expect((await campaignRules(pool, other))!.manualRolls).toBe(false);
    s = (await loadScene(pool, other, sceneId))!;
    expect(s.settings.rolls).toMatchObject({ saves: 'engine', attacks: 'player' });
    expect(s.settings.manualRolls).toBe(false);

    /* Alice changes her mind: the scene follows; the same again changes nothing. */
    await setRollPrefs(pool, alice.accountId, { ...mine, attacks: 'manual' });
    expect((await loadScene(pool, other, sceneId))!.settings.players?.[String(alice.accountId)]?.attacks).toBe('manual');
    await setRollPrefs(pool, alice.accountId, { ...mine, attacks: 'manual' });
  });
});
