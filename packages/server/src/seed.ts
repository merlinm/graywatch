/*
 * A demo table for local testing: a GM and two players, a campaign, a
 * character of every class (two fighters), and two maps with pictures: the crypt hall (goblins and a
 * priest, where the party stands) and the flooded ossuary (the undead), each
 * with an encounter of every monster on it and all the players.
 * Runs only on an empty database (no accounts yet); topUpDemo brings a demo
 * seeded before a map or the rest of the party was added up to date.
 */

import { mapFromRows, monster, MONSTER_ART, monsterInit, type Ability, type CharacterBuild, type CharacterIntent, type SceneIntent } from '@graywatch/engine';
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
import { CRYPT, OSSUARY } from './demoMaps';
import { rememberMap } from './mapStore';
import { buildVillage, VILLAGE } from './village';

const DEMO_CAMPAIGN = 'The Sunken Crypt';
const sq = (x: number, y: number) => ({ x: 5 * x + 2, y: 5 * y + 2 });
/** The library's picture for a monster, as the GM would get dragging it from there. */
const artOf = (kind: string) => MONSTER_ART[monster(kind)!.id] ?? null;
const mob = (kind: string, id: string, name?: string) => monsterInit(monster(kind)!, { id, ...(name ? { name } : {}) });
const ok = (r: { ok: boolean; code?: string; message?: string }, what: string) => {
  if (!r.ok) throw new Error(`seeding ${what}: ${r.code}: ${r.message}`);
};

/* Each demo map's encounter: every monster on it, and all the players. */
const ENCOUNTER: Record<string, string> = { [CRYPT.name]: 'Crypt ambush', [OSSUARY.name]: 'The restless dead', [VILLAGE.name]: 'Bandits at the ford' };

async function addEncounter(pool: pg.Pool, campaignId: number, sceneId: number, map: { name: string }, actor: () => Actor) {
  const state = (await loadScene(pool, campaignId, sceneId))!;
  const monsters = state.tokenOrder.filter((id) => state.tokens[id]?.kind === 'monster');
  const intent: SceneIntent = { type: 'encounter.create', name: ENCOUNTER[map.name]!, monsters };
  ok(await submitSceneIntent(pool, { ...actor(), campaignId, sceneId, intent }), intent.type);
}

/** The map a scene just made is a built-in map's copy: the campaign's own, never listed in the map library. */
async function builtIn(pool: pg.Pool, accountId: number, campaignId: number, sceneId: number, libraryId: string) {
  await rememberMap(pool, accountId, campaignId, (await loadScene(pool, campaignId, sceneId))!, libraryId);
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
  await builtIn(pool, actor().accountId, campaignId, sceneId, 'flooded-ossuary');
  const undead: SceneIntent[] = [
    { type: 'token.place', art: artOf('zombie'), monster: mob('zombie', 'z1'), pos: sq(6, 7) },
    { type: 'token.place', art: artOf('zombie'), monster: mob('zombie', 'z2'), pos: sq(13, 9) },
    { type: 'token.place', art: artOf('skeleton'), monster: mob('skeleton', 'sk1'), pos: sq(3, 2) },
    { type: 'token.place', art: artOf('skeleton'), monster: mob('skeleton', 'sk2'), pos: sq(16, 3) },
    { type: 'token.place', art: artOf('zombie'), monster: mob('zombie', 'z3', 'Drowned keeper'), pos: sq(16, 11), hidden: true },
  ];
  for (const intent of undead) ok(await submitSceneIntent(pool, { ...actor(), campaignId, sceneId, intent }), intent.type);
  await addEncounter(pool, campaignId, sceneId, OSSUARY, actor);
}

/* The third map: the village of Millbrook, bandits come over the ford. */
async function addVillage(pool: pg.Pool, campaignId: number, actor: () => Actor) {
  const village = buildVillage();
  const { sceneId } = await createScene(pool, { campaignId, ...actor(), name: VILLAGE.name, map: village.map, background: `builtin/${VILLAGE.picture}` });
  await builtIn(pool, actor().accountId, campaignId, sceneId, 'millbrook-village');
  const steps: SceneIntent[] = [
    ...village.heights.map((h): SceneIntent => ({ type: 'scene.height', ...h })),
    { type: 'token.place', art: artOf('bandit'), monster: mob('bandit', 'b1'), pos: { x: 97, y: 143 } },
    { type: 'token.place', art: artOf('bandit'), monster: mob('bandit', 'b2'), pos: { x: 104, y: 137 } },
    { type: 'token.place', art: artOf('bandit'), monster: mob('bandit', 'b3'), pos: { x: 88, y: 100 } },
    { type: 'token.place', art: artOf('bandit'), monster: mob('bandit', 'b4'), pos: { x: 110, y: 120 } },
    { type: 'token.place', art: artOf('thug'), monster: mob('thug', 'boss', 'Bandit leader'), pos: { x: 100, y: 104 } },
    { type: 'token.place', art: artOf('bandit'), monster: mob('bandit', 'b5', 'Bandit lookout'), pos: { x: 50, y: 135 }, hidden: true },
  ];
  for (const intent of steps) ok(await submitSceneIntent(pool, { ...actor(), campaignId, sceneId, intent }), intent.type);
  await addEncounter(pool, campaignId, sceneId, VILLAGE, actor);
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
  /* The rest of the party, where a demo has players named Alice and Bob and the character is missing. */
  const have = new Set((await pool.query<{ name: string }>(`SELECT name FROM gw.character WHERE campaign_id = $1`, [campaignId])).rows.map((r) => r.name));
  const players = new Map(
    (
      await pool.query<{ account_id: number; display_name: string }>(
        `SELECT a.account_id, a.display_name
           FROM gw.campaign_member m
           JOIN gw.account a ON a.account_id = m.account_id
          WHERE m.campaign_id = $1 AND m.role = 'player'`,
        [campaignId],
      )
    ).rows.map((r) => [r.display_name, Number(r.account_id)]),
  );
  const crypt = scenes.find((s) => s.name === CRYPT.name);
  const owners = new Map<number, () => Actor>();
  for (const p of PARTY) {
    const name = p.build.details.name;
    const accountId = players.get(p.owner);
    if (have.has(name) || accountId === undefined) continue;
    if (!owners.has(accountId)) {
      const sessionId = await openSession(pool, accountId);
      let next = 0;
      owners.set(accountId, () => ({ accountId, sessionId, intentNo: ++next }));
    }
    await addCharacter(pool, campaignId, owners.get(accountId)!, await gm(), p.build, crypt ? { sceneId: Number(crypt.scene_id), at: p.at } : undefined);
    changed.push(`added ${name}`);
  }

  for (const map of [CRYPT, OSSUARY, VILLAGE]) {
    const scene = scenes.find((s) => s.name === map.name);
    if (!scene) {
      const add = map === OSSUARY ? addOssuary : map === VILLAGE ? addVillage : null;
      if (add) {
        await add(pool, campaignId, await gm());
        changed.push(`added ${map.name}`);
      }
      continue;
    }
    const sceneId = Number(scene.scene_id);
    /* Pictures for monsters placed before the library had them: only tokens with none, so a GM's choice stays. */
    const state = (await loadScene(pool, campaignId, sceneId))!;
    const bare = state.tokenOrder.filter(
      (id) => state.tokens[id]?.kind === 'monster' && !state.tokens[id]!.art && MONSTER_ART[state.monsters[id]?.sourceRef ?? ''],
    );
    for (const tokenId of bare) {
      const intent: SceneIntent = { type: 'token.art', tokenId, art: MONSTER_ART[state.monsters[tokenId]!.sourceRef!]! };
      ok(await submitSceneIntent(pool, { ...(await gm())(), campaignId, sceneId, intent }), intent.type);
    }
    if (bare.length) changed.push(`pictures for ${bare.length} tokens on ${map.name}`);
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

const sp = (...ids: string[]) => ids.map((id) => `srd51:spell:${id}`);
const acolyte = (
  race: string,
  subrace: string | null,
  classId: string,
  base: Record<Ability, number>,
  choices: Record<string, string[]>,
  name: string,
  prepared?: string[],
): CharacterBuild => ({
  race,
  subrace,
  classId: `srd51:class:${classId}`,
  background: 'srd51:background:acolyte',
  abilities: { method: 'standard-array', base },
  choices,
  details: { name },
  ...(prepared ? { prepared } : {}),
});

/* The rest of the party, one of each other class (all twelve SRD classes), with who plays them and where they stand in the crypt hall. */
const PARTY: { owner: 'Alice' | 'Bob'; build: CharacterBuild; at: [number, number] }[] = [
  {
    owner: 'Alice',
    at: [1, 6],
    build: acolyte(
      'srd51:race:half-orc',
      null,
      'barbarian',
      { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
      {
        'class/skills': ['athletics', 'survival'],
        'class/equip-1': ['greataxe'],
        'class/equip-2': ['handaxes'],
        'background/languages': ['dwarvish', 'giant'],
      },
      'Torga Ashmane',
    ),
  },
  {
    owner: 'Bob',
    at: [2, 6],
    build: acolyte(
      'srd51:race:halfling',
      'srd51:subrace:lightfoot',
      'rogue',
      { str: 8, dex: 15, con: 14, int: 13, wis: 12, cha: 10 },
      {
        'class/skills': ['acrobatics', 'deception', 'perception', 'stealth'],
        'class/expertise': ['stealth', 'thieves-tools'],
        'class/equip-1': ['rapier'],
        'class/equip-2': ['shortbow'],
        'class/equip-3': ['burglars'],
        'background/languages': ['elvish', 'dwarvish'],
      },
      'Wren Quickfoot',
    ),
  },
  {
    owner: 'Bob',
    at: [3, 6],
    build: acolyte(
      'srd51:race:human',
      null,
      'monk',
      { str: 10, dex: 15, con: 13, int: 8, wis: 14, cha: 12 },
      {
        'race/language': ['elvish'],
        'class/skills': ['acrobatics', 'stealth'],
        'class/tool': ['flute'],
        'class/equip-1': ['shortsword'],
        'class/equip-2': ['explorers'],
        'background/languages': ['dwarvish', 'giant'],
      },
      'Brother Oslo',
    ),
  },
  {
    owner: 'Alice',
    at: [1, 7],
    build: acolyte(
      'srd51:race:dwarf',
      'srd51:subrace:hill-dwarf',
      'cleric',
      { str: 13, dex: 10, con: 14, int: 8, wis: 15, cha: 12 },
      {
        'race/tool': ['masons-tools'],
        'class/skills': ['history', 'medicine'],
        'class/cantrips': sp('sacred-flame', 'guidance', 'spare-the-dying'),
        'class/domain': ['life'],
        'class/equip-1': ['mace'],
        'class/equip-2': ['chain-mail'],
        'class/equip-3': ['crossbow'],
        'class/equip-4': ['priests'],
        'background/languages': ['elvish', 'giant'],
      },
      'Hilde Stonehearth',
      sp('healing-word', 'guiding-bolt', 'shield-of-faith', 'sanctuary'),
    ),
  },
  {
    owner: 'Bob',
    at: [1, 8],
    build: acolyte(
      'srd51:race:gnome',
      'srd51:subrace:rock-gnome',
      'wizard',
      { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 },
      {
        'class/skills': ['arcana', 'investigation'],
        'class/cantrips': sp('fire-bolt', 'ray-of-frost', 'light'),
        'class/spellbook': sp('magic-missile', 'shield', 'sleep', 'burning-hands', 'mage-armor', 'detect-magic'),
        'class/equip-1': ['quarterstaff'],
        'class/equip-2': ['pouch'],
        'class/equip-3': ['scholars'],
        'background/languages': ['elvish', 'dwarvish'],
      },
      'Fizzwick',
      sp('magic-missile', 'shield', 'sleep', 'burning-hands'),
    ),
  },
  {
    owner: 'Alice',
    at: [4, 6],
    build: acolyte(
      'srd51:race:half-elf',
      null,
      'bard',
      { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15 },
      {
        'race/skills': ['perception', 'persuasion'],
        'race/asi': ['dex', 'con'],
        'race/language': ['halfling'],
        'class/skills': ['performance', 'deception', 'history'],
        'class/instruments': ['lute', 'lyre', 'flute'],
        'class/cantrips': sp('vicious-mockery', 'minor-illusion'),
        'class/spells': sp('healing-word', 'heroism', 'thunderwave', 'sleep'),
        'class/equip-1': ['rapier'],
        'class/equip-2': ['entertainers'],
        'class/equip-3': ['lute'],
        'background/languages': ['dwarvish', 'giant'],
      },
      'Lirien Vale',
    ),
  },
  {
    owner: 'Bob',
    at: [5, 6],
    build: acolyte(
      'srd51:race:halfling',
      'srd51:subrace:lightfoot',
      'druid',
      { str: 8, dex: 14, con: 13, int: 12, wis: 15, cha: 10 },
      {
        'class/skills': ['nature', 'animal-handling'],
        'class/cantrips': sp('produce-flame', 'shillelagh'),
        'class/equip-1': ['shield'],
        'class/equip-2': ['scimitar'],
        'background/languages': ['elvish', 'sylvan'],
      },
      'Moss Underbough',
      sp('cure-wounds', 'entangle', 'goodberry', 'faerie-fire'),
    ),
  },
  {
    owner: 'Alice',
    at: [6, 6],
    build: acolyte(
      'srd51:race:dragonborn',
      null,
      'paladin',
      { str: 15, dex: 10, con: 13, int: 8, wis: 12, cha: 14 },
      {
        'race/ancestry': ['gold'],
        'class/skills': ['athletics', 'intimidation'],
        'class/equip-1': ['shield'],
        'class/equip-1=shield/weapon': ['srd51:weapon:longsword'],
        'class/equip-2': ['javelins'],
        'class/equip-3': ['priests'],
        'background/languages': ['dwarvish', 'giant'],
      },
      'Sareth Goldscale',
    ),
  },
  {
    owner: 'Bob',
    at: [6, 7],
    build: acolyte(
      'srd51:race:human',
      null,
      'ranger',
      { str: 12, dex: 15, con: 13, int: 8, wis: 14, cha: 10 },
      {
        'race/language': ['elvish'],
        'class/skills': ['stealth', 'survival', 'athletics'],
        'class/favored-enemy': ['undead'],
        'class/favored-enemy=undead/language': ['abyssal'],
        'class/favored-terrain': ['forest'],
        'class/equip-1': ['leather'],
        'class/equip-2': ['shortswords'],
        'class/equip-3': ['explorers'],
        'background/languages': ['dwarvish', 'giant'],
      },
      'Tamsin Reed',
    ),
  },
  {
    owner: 'Alice',
    at: [7, 7],
    build: acolyte(
      'srd51:race:tiefling',
      null,
      'sorcerer',
      { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15 },
      {
        'class/skills': ['arcana', 'intimidation'],
        'class/origin': ['draconic'],
        'class/origin=draconic/ancestor': ['red'],
        'class/cantrips': sp('fire-bolt', 'ray-of-frost', 'light', 'prestidigitation'),
        'class/spells': sp('magic-missile', 'burning-hands'),
        'class/equip-1': ['crossbow'],
        'class/equip-2': ['focus'],
        'class/equip-3': ['explorers'],
        'background/languages': ['dwarvish', 'giant'],
      },
      'Vex Emberlyn',
    ),
  },
  {
    owner: 'Bob',
    at: [6, 8],
    build: acolyte(
      'srd51:race:human',
      null,
      'warlock',
      { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15 },
      {
        'race/language': ['infernal'],
        'class/patron': ['fiend'],
        'class/skills': ['deception', 'investigation'],
        'class/cantrips': sp('eldritch-blast', 'mage-hand'),
        'class/spells': sp('hellish-rebuke', 'burning-hands'),
        'class/equip-1': ['crossbow'],
        'class/equip-2': ['focus'],
        'class/equip-3': ['scholars'],
        'class/weapon': ['srd51:weapon:quarterstaff'],
        'background/languages': ['dwarvish', 'giant'],
      },
      'Corvin Ashe',
    ),
  },
];

/**
 * Makes a finished character for its owner, joins it to the campaign with the
 * GM's approval, and stands it on the scene if there is one.
 */
async function addCharacter(
  pool: pg.Pool,
  campaignId: number,
  owner: () => Actor,
  gm: () => Actor,
  build: CharacterBuild,
  place?: { sceneId: number; at: [number, number] },
): Promise<string> {
  const { characterId } = await createCharacter(pool, { ...owner(), name: build.details.name ?? '' });
  const act = async (by: () => Actor, intent: CharacterIntent) => ok(await submitCharacterIntent(pool, { ...by(), characterId, intent }), intent.type);
  await act(owner, { type: 'character.saveDraft', build });
  await act(owner, { type: 'character.finalize' });
  await act(owner, { type: 'character.attach', campaignId: String(campaignId) });
  await act(gm, { type: 'character.approve' });
  if (place) {
    /* Its square, or the nearest free one if something already stands there. */
    const [x0, y0] = place.at;
    const around = [
      [0, 0],
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
      [2, 0],
      [0, 2],
      [2, 1],
      [1, 2],
      [2, 2],
    ];
    let r: Awaited<ReturnType<typeof submitSceneIntent>> | undefined;
    for (const [dx, dy] of around) {
      const intent: SceneIntent = { type: 'token.place', characterId: String(characterId), pos: sq(x0 + dx!, y0 + dy!) };
      r = await submitSceneIntent(pool, { ...gm(), campaignId, sceneId: place.sceneId, intent });
      if (r.ok || r.code !== 'occupied') break;
    }
    ok(r!, 'token.place');
  }
  return String(characterId);
}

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
  /* The demo is ready to play: open to its players from the start. */
  await pool.query('SELECT gw.campaign_open_set($1, true, NULL)', [campaignId]);
  await joinCampaign(pool, campaignId, alice.accountId, 'player');
  await joinCampaign(pool, campaignId, bob.accountId, 'player');

  const brannoc = await addCharacter(pool, campaignId, alice.actor, gm.actor, dwarfFighter('Brannoc'));
  const sylvaine = await addCharacter(pool, campaignId, bob.actor, gm.actor, highElfFighter('Sylvaine'));

  const { sceneId } = await createScene(pool, {
    campaignId,
    ...gm.actor(),
    name: CRYPT.name,
    map: mapFromRows(CRYPT.rows, { scale: 5 }),
    background: `builtin/${CRYPT.picture}`,
  });
  await builtIn(pool, gm.actor().accountId, campaignId, sceneId, 'crypt-hall');
  const steps: SceneIntent[] = [
    { type: 'token.place', characterId: brannoc, pos: sq(2, 7) },
    { type: 'token.place', characterId: sylvaine, pos: sq(3, 8) },
    { type: 'token.place', art: artOf('goblin'), monster: mob('goblin', 'g1'), pos: sq(10, 2) },
    { type: 'token.place', art: artOf('goblin'), monster: mob('goblin', 'g2'), pos: sq(12, 4) },
    { type: 'token.place', art: artOf('goblin'), monster: mob('goblin', 'g3', 'Goblin archer'), pos: sq(13, 1) },
    { type: 'token.place', art: artOf('acolyte'), monster: mob('acolyte', 'priest', 'Crypt priest'), pos: sq(13, 7) },
    { type: 'token.place', art: artOf('skeleton'), monster: mob('skeleton', 'sk1'), pos: sq(4, 2), hidden: true },
  ];
  for (const intent of steps) ok(await submitSceneIntent(pool, { ...gm.actor(), campaignId, sceneId, intent }), intent.type);
  for (const p of PARTY) await addCharacter(pool, campaignId, (p.owner === 'Alice' ? alice : bob).actor, gm.actor, p.build, { sceneId, at: p.at });
  await addEncounter(pool, campaignId, sceneId, CRYPT, gm.actor);

  await addOssuary(pool, campaignId, gm.actor);
  await addVillage(pool, campaignId, gm.actor);
  return true;
}
