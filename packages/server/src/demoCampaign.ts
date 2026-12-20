/*
 * Each account's own demo battle (content in demo.ts): a private campaign on
 * the broken lookout, the fight already rolled for initiative. The account
 * plays one side; the bot account the other: as the GM, the bot plays the
 * party; as a player, the account plays the character it picked, the bot
 * the rest and the raiders. Starting again throws the old one away.
 */

import { monster, MONSTER_ART, monsterInit, ROLL_KINDS, type CampaignRolls, type CharacterIntent, type SceneIntent } from '@graywatch/engine';
import type pg from 'pg';
import { DEMO_ENCOUNTER, DEMO_MAP, DEMO_MONSTERS, DEMO_PARTY, DEMO_SCENE, DEMO_TITLE } from './demo';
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

export type DemoSide = 'player' | 'gm';

export interface DemoStatus {
  campaignId: number;
  sceneId: number;
  side: DemoSide;
  /** As a player: which of the party the account plays. */
  pick?: number;
}

/** The account's demo, if it has one. */
export async function demoOf(db: pg.Pool | pg.PoolClient, accountId: number): Promise<DemoStatus | null> {
  const r = (
    await db.query<{ campaign_id: number; scene_id: number; side: DemoSide; pick: number | null }>(
      `SELECT d.campaign_id, d.scene_id, d.side,
         array_position(d.character_ids, (SELECT c.character_id FROM gw.character c WHERE c.character_id = ANY (d.character_ids) AND c.account_id = d.account_id LIMIT 1)) - 1 AS pick
       FROM gw.demo d
       WHERE d.account_id = $1`,
      [accountId],
    )
  ).rows[0];
  return r ? { campaignId: Number(r.campaign_id), sceneId: r.scene_id, side: r.side, ...(r.pick !== null ? { pick: r.pick } : {}) } : null;
}

/** The ready-made characters, for picking one to play. */
export const demoParty = () => DEMO_PARTY.map((c, i) => ({ pick: i, name: c.build.details.name ?? '', role: c.role }));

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
 * which of the party the account plays.
 */
export async function startDemo(pool: pg.Pool, accountId: number, side: DemoSide, pick = 0): Promise<DemoStatus> {
  if (side === 'player' && !(Number.isInteger(pick) && pick >= 0 && pick < DEMO_PARTY.length)) throw new Error('demo: no such character to play');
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
  const campaignId = await createCampaign(pool, gm().accountId, DEMO_TITLE);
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

  /* The party: made, taken to 3rd level, joined to the campaign and stood at the foot of the track. */
  const characterIds: number[] = [];
  for (const [i, c] of DEMO_PARTY.entries()) {
    const owner = side === 'player' && i === pick ? me : bot;
    const { characterId } = await createCharacter(pool, { ...owner(), name: c.build.details.name ?? '' });
    characterIds.push(characterId);
    await made(characterId);
    const act = async (by: () => Actor, intent: CharacterIntent) => ok(await submitCharacterIntent(pool, { ...by(), characterId, intent }), intent.type);
    await act(owner, { type: 'character.saveDraft', build: c.build });
    await act(owner, { type: 'character.finalize' });
    for (const l of c.levels) await act(owner, { type: 'character.levelUp', choices: l.choices, hp: l.hp });
    if (c.hand) await act(owner, { type: 'character.inventory', op: 'wield', hand: c.hand });
    await act(owner, { type: 'character.portrait', art: c.art });
    await act(owner, { type: 'character.attach', campaignId: String(campaignId) });
    /* The GM's own character joins approved. */
    if (owner !== gm) await act(gm, { type: 'character.approve' });
    await scene(gm, { type: 'token.place', characterId: String(characterId), pos: sq(c.at) });
  }

  /* The raiders in the ruin, and the fight: everyone in it, initiative rolled. */
  const monsters: string[] = [];
  for (const [i, m] of DEMO_MONSTERS.entries()) {
    const def = monster(m.monster)!;
    const id = `raider${i + 1}`;
    monsters.push(id);
    await scene(gm, {
      type: 'token.place',
      art: MONSTER_ART[def.id] ?? null,
      monster: monsterInit(def, { id, ...(m.name ? { name: m.name } : {}) }),
      pos: sq(m.at),
    });
  }
  await scene(gm, { type: 'encounter.create', name: DEMO_ENCOUNTER, monsters });
  const encounterId = (await loadScene(pool, campaignId, sceneId))!.encounters?.[0]?.id;
  await scene(gm, { type: 'combat.start', ...(encounterId ? { encounterId } : {}) });
  const s = (await loadScene(pool, campaignId, sceneId))!;
  if (s.initiative) await scene(gm, { type: 'initiative.expire' });
  /* The newcomer goes first: their character, or as the GM the first raider in the order. */
  const order = (await loadScene(pool, campaignId, sceneId))!.combat?.order ?? [];
  const first = side === 'player' ? String(characterIds[pick]) : order.find((id) => monsters.includes(id));
  if (first && order[0] !== first) {
    await scene(gm, { type: 'combat.reorder', creatureId: first, index: 0 });
    await scene(gm, { type: 'gm.turn', creatureId: first });
  }

  await pool.query('SELECT gw.demo_set($1, $2, $3, $4, $5)', [accountId, campaignId, sceneId, side, characterIds]);
  return { campaignId, sceneId, side, ...(side === 'player' ? { pick } : {}) };
}
