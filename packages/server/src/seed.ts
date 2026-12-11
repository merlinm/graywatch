/*
 * A demo table for local testing: a GM and two players, a campaign, a
 * character each, and two maps with pictures: the crypt hall (goblins and a
 * priest, where the party stands) and the flooded ossuary (the undead), each
 * with an encounter of every monster on it and all the players.
 * Runs only on an empty database (no accounts yet); topUpDemo brings a demo
 * seeded before a map was added up to date.
 */

import { mapFromRows, monster, monsterInit, type CharacterBuild, type CharacterIntent, type SceneIntent } from '@graywatch/engine';
import type pg from 'pg';
import {
  createAccount,
  createCampaign,
  createCharacter,
  createScene,
  joinCampaign,
  loadScene,
  openSession,
  submitCharacterIntent,
  submitSceneIntent,
  type Actor,
} from './store';
import { CRYPT, OSSUARY, type DemoMap } from './demoMaps';

const DEMO_CAMPAIGN = 'The Sunken Crypt';
const sq = (x: number, y: number) => ({ x: 5 * x + 2, y: 5 * y + 2 });
const mob = (kind: string, id: string, name?: string) => monsterInit(monster(kind)!, { id, ...(name ? { name } : {}) });
const ok = (r: { ok: boolean; code?: string; message?: string }, what: string) => {
  if (!r.ok) throw new Error(`seeding ${what}: ${r.code}: ${r.message}`);
};

/* Each demo map's encounter: every monster on it, and all the players. */
const ENCOUNTER: Record<string, string> = { [CRYPT.name]: 'Crypt ambush', [OSSUARY.name]: 'The restless dead' };

async function addEncounter(pool: pg.Pool, campaignId: number, sceneId: number, map: DemoMap, actor: () => Actor) {
  const state = (await loadScene(pool, campaignId, sceneId))!;
  const monsters = state.tokenOrder.filter((id) => state.tokens[id]?.kind === 'monster');
  const intent: SceneIntent = { type: 'encounter.create', name: ENCOUNTER[map.name]!, monsters };
  ok(await submitSceneIntent(pool, { ...actor(), campaignId, sceneId, intent }), intent.type);
}

/* The second map: no party yet, the dead waiting. */
async function addOssuary(pool: pg.Pool, campaignId: number, actor: () => Actor) {
  const { sceneId } = await createScene(pool, {
    campaignId,
    ...actor(),
    name: OSSUARY.name,
    map: mapFromRows(OSSUARY.rows, { scale: 5 }),
    background: `builtin/${OSSUARY.picture}`,
  });
  const undead: SceneIntent[] = [
    { type: 'token.place', monster: mob('zombie', 'z1'), pos: sq(6, 7) },
    { type: 'token.place', monster: mob('zombie', 'z2'), pos: sq(13, 9) },
    { type: 'token.place', monster: mob('skeleton', 'sk1'), pos: sq(3, 2) },
    { type: 'token.place', monster: mob('skeleton', 'sk2'), pos: sq(16, 3) },
    { type: 'token.place', monster: mob('zombie', 'z3', 'Drowned keeper'), pos: sq(16, 11), hidden: true },
  ];
  for (const intent of undead) ok(await submitSceneIntent(pool, { ...actor(), campaignId, sceneId, intent }), intent.type);
  await addEncounter(pool, campaignId, sceneId, OSSUARY, actor);
}

/**
 * Brings an already seeded demo campaign up to date: adds the maps it lacks,
 * the demo maps' pictures where none is set, and each demo map's encounter
 * where it never had one. Leaves everything else as it is. Returns what it
 * changed.
 */
export async function topUpDemo(pool: pg.Pool): Promise<string[]> {
  const found = await pool.query<{ campaign_id: number; account_id: number }>(
    `SELECT c.campaign_id, m.account_id
       FROM gw.campaign c
       JOIN gw.campaign_member m ON m.campaign_id = c.campaign_id AND m.role = 'gm'
       JOIN gw.account a ON a.account_id = m.account_id
      WHERE c.name = $1 AND a.display_name = 'Morgan'
      ORDER BY c.campaign_id
      LIMIT 1`,
    [DEMO_CAMPAIGN],
  );
  const demo = found.rows[0];
  if (!demo) return [];
  const campaignId = Number(demo.campaign_id);
  const scenes = (
    await pool.query<{ scene_id: number; name: string; background: string | null }>(
      `SELECT scene_id, name, state->>'background' AS background FROM gw.scene WHERE campaign_id = $1`,
      [campaignId],
    )
  ).rows;
  const changed: string[] = [];
  let actor: (() => Actor) | null = null;
  const gm = async () => {
    if (!actor) {
      const accountId = Number(demo.account_id);
      const sessionId = await openSession(pool, accountId);
      let next = 0;
      actor = () => ({ accountId, sessionId, intentNo: ++next });
    }
    return actor;
  };
  for (const map of [CRYPT, OSSUARY]) {
    const scene = scenes.find((s) => s.name === map.name);
    if (!scene) {
      if (map === OSSUARY) {
        await addOssuary(pool, campaignId, await gm());
        changed.push(`added ${map.name}`);
      }
      continue;
    }
    const sceneId = Number(scene.scene_id);
    if (!scene.background) {
      const intent: SceneIntent = { type: 'scene.background', art: `builtin/${map.picture}` };
      ok(await submitSceneIntent(pool, { ...(await gm())(), campaignId, sceneId, intent }), intent.type);
      changed.push(`picture for ${map.name}`);
    }
    /* Only a map that never had an encounter: one the GM deleted stays deleted. */
    if (!(await loadScene(pool, campaignId, sceneId))!.encounterSeq) {
      await addEncounter(pool, campaignId, sceneId, map, await gm());
      changed.push(`encounter for ${map.name}`);
    }
  }
  return changed;
}

const dwarfFighter = (name: string): CharacterBuild => ({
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
  details: { name },
});

/* A high elf fighter: Fire Bolt from the high elf's cantrip. */
const highElfFighter = (name: string): CharacterBuild => {
  const b = dwarfFighter(name);
  b.race = 'srd51:race:elf';
  b.subrace = 'srd51:subrace:high-elf';
  delete b.choices['race/tool'];
  b.choices['subrace/cantrip'] = ['srd51:spell:fire-bolt'];
  b.choices['subrace/language'] = ['dwarvish'];
  b.choices['class/skills'] = ['athletics', 'intimidation'];
  b.choices['background/languages'] = ['giant', 'orc'];
  b.abilities = { method: 'standard-array', base: { str: 15, dex: 13, con: 14, int: 12, wis: 10, cha: 8 } };
  return b;
};

/** Seeds the demo if the database has no accounts. Returns whether it did. */
export async function seedDemo(pool: pg.Pool): Promise<boolean> {
  const n = (await pool.query<{ n: number }>('SELECT count(*)::INT AS n FROM gw.account')).rows[0]!.n;
  if (n > 0) return false;

  const client = async (name: string) => {
    const accountId = await createAccount(pool, name);
    const sessionId = await openSession(pool, accountId);
    let next = 0;
    return { accountId, sessionId, actor: (): Actor => ({ accountId, sessionId, intentNo: ++next }) };
  };
  /* Accounts have no role of their own: Morgan is GM of this campaign only. */
  const gm = await client('Morgan');
  const alice = await client('Alice');
  const bob = await client('Bob');

  const campaignId = await createCampaign(pool, gm.accountId, DEMO_CAMPAIGN);
  await joinCampaign(pool, campaignId, alice.accountId, 'player');
  await joinCampaign(pool, campaignId, bob.accountId, 'player');

  const makeCharacter = async (who: typeof alice, build: CharacterBuild) => {
    const { characterId } = await createCharacter(pool, { ...who.actor(), name: build.details.name ?? '' });
    const act = async (by: typeof alice, intent: CharacterIntent) => ok(await submitCharacterIntent(pool, { ...by.actor(), characterId, intent }), intent.type);
    await act(who, { type: 'character.saveDraft', build });
    await act(who, { type: 'character.finalize' });
    await act(who, { type: 'character.attach', campaignId: String(campaignId) });
    await act(gm, { type: 'character.approve' });
    return String(characterId);
  };
  const brannoc = await makeCharacter(alice, dwarfFighter('Brannoc'));
  const sylvaine = await makeCharacter(bob, highElfFighter('Sylvaine'));

  const { sceneId } = await createScene(pool, {
    campaignId,
    ...gm.actor(),
    name: CRYPT.name,
    map: mapFromRows(CRYPT.rows, { scale: 5 }),
    background: `builtin/${CRYPT.picture}`,
  });
  const steps: SceneIntent[] = [
    { type: 'token.place', characterId: brannoc, pos: sq(2, 7) },
    { type: 'token.place', characterId: sylvaine, pos: sq(3, 8) },
    { type: 'token.place', monster: mob('goblin', 'g1'), pos: sq(10, 2) },
    { type: 'token.place', monster: mob('goblin', 'g2'), pos: sq(12, 4) },
    { type: 'token.place', monster: mob('goblin', 'g3', 'Goblin archer'), pos: sq(13, 1) },
    { type: 'token.place', monster: mob('acolyte', 'priest', 'Crypt priest'), pos: sq(13, 7) },
    { type: 'token.place', monster: mob('skeleton', 'sk1'), pos: sq(4, 2), hidden: true },
  ];
  for (const intent of steps) ok(await submitSceneIntent(pool, { ...gm.actor(), campaignId, sceneId, intent }), intent.type);
  await addEncounter(pool, campaignId, sceneId, CRYPT, gm.actor);

  await addOssuary(pool, campaignId, gm.actor);
  return true;
}
