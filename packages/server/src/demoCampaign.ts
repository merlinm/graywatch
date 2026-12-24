/*
 * Each account's own demo battle (content in demo.ts): a private campaign on
 * the broken lookout, the fight already rolled for initiative. The account
 * plays one side; the bot account the other: as the GM, the bot plays the
 * party; as a player, the account plays the character it picked, the bot
 * the rest and the raiders. Starting again throws the old one away. It is
 * played by 5e, or by the Graywatch ruleset (content in gwDemo.ts).
 */

import {
  monster,
  MONSTER_ART,
  monsterInit,
  ROLL_KINDS,
  type CampaignRolls,
  type CharacterBuild,
  type CharacterIntent,
  type LevelHp,
  type SceneIntent,
} from '@graywatch/engine';
import type pg from 'pg';
import { DEMO_ENCOUNTER, DEMO_MAP, DEMO_MONSTERS, DEMO_PARTY, DEMO_SCENE, DEMO_TITLE, type DemoCharacter } from './demo';
import { GW_DEMO_ABOUT, GW_DEMO_FOES, GW_DEMO_LEVELS, GW_DEMO_MORE, GW_DEMO_PARTY, GW_DEMO_TITLE, type GwDemoCharacter } from './gwDemo';
import { libraryMap } from './mapLibrary';
import { rememberMap } from './mapStore';
import {
  createCampaign,
  createCharacter,
  createScene,
  deleteCampaign,
  joinCampaign,
  loadScene,
  openSession,
  setCampaignRolls,
  submitCharacterIntent,
  submitSceneIntent,
  type Actor,
} from './store';
import { talentSteps } from './talentBuilds';

export type DemoSide = 'player' | 'gm';

export interface DemoStatus {
  campaignId: number;
  sceneId: number;
  side: DemoSide;
  /** As a player: which of the party the account plays. */
  pick?: number;
  /** Missing: 5e. */
  ruleset?: 'talents';
  /** By the Graywatch ruleset: everyone's level. */
  level?: number;
}

/** The account's demo, if it has one. */
export async function demoOf(db: pg.Pool | pg.PoolClient, accountId: number): Promise<DemoStatus | null> {
  const r = (
    await db.query<{ campaign_id: number; scene_id: number; side: DemoSide; pick: number | null; ruleset: string | null; level: number | null }>(
      `SELECT d.campaign_id, d.scene_id, d.side,
         array_position(d.character_ids, (SELECT c.character_id FROM gw.character c WHERE c.character_id = ANY (d.character_ids) AND c.account_id = d.account_id LIMIT 1)) - 1 AS pick,
         g.settings->>'ruleset' AS ruleset,
         (SELECT (c.state->'sheet'->>'level')::INT FROM gw.character c WHERE c.character_id = d.character_ids[1]) AS level
       FROM gw.demo d
       JOIN gw.campaign g ON g.campaign_id = d.campaign_id
       WHERE d.account_id = $1`,
      [accountId],
    )
  ).rows[0];
  if (!r) return null;
  return {
    campaignId: Number(r.campaign_id),
    sceneId: r.scene_id,
    side: r.side,
    ...(r.pick !== null ? { pick: r.pick } : {}),
    ...(r.ruleset === 'talents' ? { ruleset: r.ruleset, ...(r.level ? { level: r.level } : {}) } : {}),
  };
}

/** The ready-made characters, for picking one to play. */
export const demoParty = () => DEMO_PARTY.map((c, i) => ({ pick: i, name: c.build.details.name ?? '', role: c.role }));
/** What the Graywatch ruleset's own battle offers. */
export const gwDemo = () => ({
  party: GW_DEMO_PARTY.map((c, i) => ({ pick: i, name: c.plan.name, role: c.role })),
  about: GW_DEMO_ABOUT,
  levels: GW_DEMO_LEVELS,
});

/** A character of the battle, as it is made: its build, the levels gained and what is done after them. */
interface Made {
  name: string;
  build: CharacterBuild;
  levels: { choices: Record<string, string[]>; hp: LevelHp }[];
  then: CharacterIntent[];
  art: string;
  at: [number, number];
}
const by5e = (c: DemoCharacter): Made => ({
  name: c.build.details.name ?? '',
  build: c.build,
  levels: c.levels,
  then: c.hand ? [{ type: 'character.inventory', op: 'wield', hand: c.hand }] : [],
  art: c.art,
  at: c.at,
});
const byGraywatch = (c: GwDemoCharacter, level: number): Made => ({ name: c.plan.name, ...talentSteps(c.plan, level), art: c.art, at: c.at });

const sq = ([x, y]: [number, number]) => ({ x: 5 * x + 2, y: 5 * y + 2 });

async function actorFor(pool: pg.Pool, accountId: number): Promise<() => Actor> {
  const sessionId = await openSession(pool, accountId);
  let n = 0;
  return () => ({ accountId, sessionId, intentNo: ++n });
}

const ok = (r: { ok: boolean; code?: string; message?: string }, what: string) => {
  if (!r.ok) throw new Error(`demo: ${what}: ${r.code}: ${r.message}`);
  return r;
};

/**
 * A new demo for the account, in place of any old one: the campaign, the
 * map, the party and the raiders, the fight begun. `pick`: as a player,
 * which of the party the account plays. `level`: the battle is played by
 * the Graywatch ruleset, everyone at this level.
 */
export async function startDemo(pool: pg.Pool, accountId: number, side: DemoSide, pick = 0, level?: number): Promise<DemoStatus> {
  if (level !== undefined && !GW_DEMO_LEVELS.includes(level)) throw new Error('demo: no battle at that level');
  const party = level ? GW_DEMO_PARTY.map((c) => byGraywatch(c, level)) : DEMO_PARTY.map(by5e);
  if (side === 'player' && !(Number.isInteger(pick) && pick >= 0 && pick < party.length)) throw new Error('demo: no such character to play');
  const botId = Number((await pool.query<{ id: number }>('SELECT gw.demo_bot() AS id')).rows[0]!.id);
  const me = await actorFor(pool, accountId);
  const bot = await actorFor(pool, botId);

  /*
   * Every demo the account started goes, finished or not: each campaign
   * (by whoever made it), which takes the characters made for it; or, the
   * campaign gone already, just the characters.
   */
  const old = (await pool.query<{ campaign_id: number; maker: number | null }>('SELECT * FROM gw.demo_made_of($1)', [accountId])).rows;
  for (const o of old) {
    const gone = o.maker && (await deleteCampaign(pool, Number(o.maker) === accountId ? me() : bot(), Number(o.campaign_id)));
    if (!gone) await pool.query('SELECT gw.demo_drop($1)', [o.campaign_id]);
  }

  const gm = side === 'gm' ? me : bot;
  const campaignId = await createCampaign(pool, gm().accountId, level ? GW_DEMO_TITLE : DEMO_TITLE, level ? 'talents' : undefined);
  /* Written down at once, so a demo that fails part way is still cleared by the next. */
  const made = (characterId: number | null) => pool.query('SELECT gw.demo_made_add($1, $2, $3)', [accountId, campaignId, characterId]);
  await made(null);
  await pool.query('SELECT gw.campaign_open_set($1, true, NULL)', [campaignId]);
  await joinCampaign(pool, campaignId, side === 'gm' ? botId : accountId, 'player');
  /*
   * Who rolls: as a player, as each player chooses, so the newcomer's own dice settings hold (the bot, the GM, presses Roll for
   * its own at once). With the bot the only player, the server rolls everything: nobody waits on a roll the bot would never press.
   */
  const say = Object.fromEntries(ROLL_KINDS.map((k) => [k, side === 'player' ? 'choice' : 'engine'])) as CampaignRolls;
  await setCampaignRolls(pool, gm().accountId, campaignId, say, side === 'player');

  const lib = libraryMap(DEMO_MAP)!;
  const { sceneId } = await createScene(pool, { ...gm(), campaignId, name: DEMO_SCENE, map: lib.map, background: lib.background, steps: lib.steps });
  /* The map it made is the built-in one, marked so: not listed among the GM's own (each new demo makes another). */
  await rememberMap(pool, gm().accountId, campaignId, (await loadScene(pool, campaignId, sceneId))!, DEMO_MAP);
  const scene = async (by: () => Actor, intent: SceneIntent) =>
    ok(await submitSceneIntent(pool, { ...by(), campaignId, sceneId, intent }), intent.type + ' ' + JSON.stringify((intent as { pos?: unknown }).pos ?? ''));

  /** A character made, joined to the campaign and stood on the map; its id. */
  const enter = async (c: Made, owner: () => Actor, foe = false): Promise<number> => {
    const { characterId } = await createCharacter(pool, { ...owner(), name: c.name });
    await made(characterId);
    const act = async (by: () => Actor, intent: CharacterIntent) => ok(await submitCharacterIntent(pool, { ...by(), characterId, intent }), intent.type);
    await act(owner, { type: 'character.saveDraft', build: c.build });
    await act(owner, { type: 'character.finalize' });
    for (const l of c.levels) await act(owner, { type: 'character.levelUp', choices: l.choices, hp: l.hp });
    for (const i of c.then) await act(owner, i);
    await act(owner, { type: 'character.portrait', art: c.art });
    await act(owner, { type: 'character.attach', campaignId: String(campaignId) });
    /* The GM's own character joins approved. */
    if (owner !== gm) await act(gm, { type: 'character.approve' });
    await scene(gm, { type: 'token.place', characterId: String(characterId), pos: sq(c.at), ...(foe ? { side: 'foe' } : {}) });
    return characterId;
  };

  /* The party, at the foot of the track. */
  const characterIds: number[] = [];
  for (const [i, c] of party.entries()) characterIds.push(await enter(c, side === 'player' && i === pick ? me : bot));

  /* The raiders in the ruin, and the fight: everyone in it, initiative rolled. By the Graywatch ruleset they are characters too, the GM's. */
  const raiders: string[] = [];
  const band = level ? [...GW_DEMO_FOES, ...(side === 'player' ? [GW_DEMO_MORE[level]!] : [])] : [];
  for (const c of band) raiders.push(String(await enter(byGraywatch(c, level!), gm, true)));
  if (!level)
    for (const [i, m] of DEMO_MONSTERS.entries()) {
      const def = monster(m.monster)!;
      const id = `raider${i + 1}`;
      raiders.push(id);
      await scene(gm, {
        type: 'token.place',
        art: MONSTER_ART[def.id] ?? null,
        monster: monsterInit(def, { id, ...(m.name ? { name: m.name } : {}) }),
        pos: sq(m.at),
      });
    }
  await scene(gm, { type: 'encounter.create', name: DEMO_ENCOUNTER, monsters: level ? [] : raiders });
  const encounterId = (await loadScene(pool, campaignId, sceneId))!.encounters?.[0]?.id;
  await scene(gm, { type: 'combat.start', ...(encounterId ? { encounterId } : {}) });
  const s = (await loadScene(pool, campaignId, sceneId))!;
  if (s.initiative) await scene(gm, { type: 'initiative.expire' });
  /* The newcomer goes first: their character, or as the GM the first raider in the order. */
  const order = (await loadScene(pool, campaignId, sceneId))!.combat?.order ?? [];
  const first = side === 'player' ? String(characterIds[pick]) : order.find((id) => raiders.includes(id));
  if (first && order[0] !== first) {
    await scene(gm, { type: 'combat.reorder', creatureId: first, index: 0 });
    await scene(gm, { type: 'gm.turn', creatureId: first });
  }

  await pool.query('SELECT gw.demo_set($1, $2, $3, $4, $5)', [accountId, campaignId, sceneId, side, characterIds]);
  return { campaignId, sceneId, side, ...(side === 'player' ? { pick } : {}), ...(level ? { ruleset: 'talents' as const, level } : {}) };
}
