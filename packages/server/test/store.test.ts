import { fogAt, fogBits, fogLayout, mapFromRows, monster, monsterInit, scriptedRng, type CharacterBuild, type SceneIntent } from '@graywatch/engine';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createCampaign,
  createCharacter,
  createScene,
  EVENTS_CHANNEL,
  joinCampaign,
  loadCharacter,
  loadScene,
  openSession,
  readEvents,
  readSceneLog,
  submitCharacterIntent,
  submitSceneIntent,
  verifyStream,
  worldAt,
  type StreamKey,
} from '../src/store';
import { convertOldFog } from '../src/packScene';
import { newPool, resetDb, signIn, type Client } from './db';

const pool = newPool();
let gm: Client, alice: Client, mallory: Client, campaign: number;
const MAP = mapFromRows(['##########', '#........#', '#..,,....#', '#..##....#', '#........#', '##########'], { scale: 5 });

/** Hill dwarf fighter: AC 19, 14 HP, initiative +1, battleaxe +4 (1d8+2). */
export const dwarfFighter = (name = 'Brannoc'): CharacterBuild => ({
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

const scene = (sceneId: number, who: Client, intent: SceneIntent, rolls?: number[], intentNo?: number) =>
  submitSceneIntent(pool, { campaignId: campaign, sceneId, ...who.actor(intentNo), intent, ...(rolls ? { rng: scriptedRng(rolls) } : {}) });
const sceneKey = (sceneId: number): StreamKey => ({ stream: 'scene', campaignId: campaign, sceneId });
/* Characters are named by the engine's string id ('41'). */
const charKey = (pc: string): StreamKey => ({ stream: 'character', characterId: Number(pc) });
const character = (pc: string) => loadCharacter(pool, Number(pc));
const sceneState = (sceneId: number) => loadScene(pool, campaign, sceneId);
const clockOf = async () => (await pool.query<{ clock: number }>('SELECT clock FROM gw.campaign WHERE campaign_id = $1', [campaign])).rows[0]!.clock;

/** A finished character of Alice's, approved in the campaign. */
async function readyCharacter() {
  const { characterId } = await createCharacter(pool, { ...alice.actor(), name: 'Brannoc' });
  const act = (who: Client, intent: Parameters<typeof submitCharacterIntent>[1]['intent']) =>
    submitCharacterIntent(pool, { characterId, ...who.actor(), intent });
  for (const [who, intent] of [
    [alice, { type: 'character.saveDraft', build: dwarfFighter() }],
    [alice, { type: 'character.finalize' }],
    [alice, { type: 'character.attach', campaignId: String(campaign) }],
    [gm, { type: 'character.approve' }],
  ] as const) {
    const r = await act(who, intent as never);
    if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  }
  return String(characterId);
}

beforeAll(async () => {
  await resetDb(pool);
  [gm, alice, mallory] = [await signIn(pool, 'GM'), await signIn(pool, 'Alice'), await signIn(pool, 'Mallory')];
  campaign = await createCampaign(pool, gm.accountId, 'Test campaign');
  await joinCampaign(pool, campaign, alice.accountId, 'player');
});

afterAll(() => pool.end());

/**
 * Brannoc (Alice's) at 2,1 next to a 30 HP goblin; Brannoc acts first.
 * Scene events 1-5: created, Brannoc placed, goblin placed, combat started, turn started.
 */
async function duel() {
  const pc = await readyCharacter();
  const { sceneId } = await createScene(pool, { campaignId: campaign, ...gm.actor(), fog: false, name: 'Crypt', map: MAP });
  for (const intent of [
    { type: 'token.place', characterId: pc, pos: { x: 12, y: 7 } },
    { type: 'token.place', monster: monsterInit(monster('goblin')!, { id: 'g', hp: 30 }), pos: { x: 17, y: 7 } },
  ] as SceneIntent[]) {
    const r = await scene(sceneId, gm, intent);
    if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  }
  const start = await scene(sceneId, gm, { type: 'combat.start' }, [15, 900, 10, 800]);
  expect(start.ok).toBe(true);
  return { sceneId, pc };
}

describe('event store', () => {
  it('writes events, snapshot and read models in one go', async () => {
    const { sceneId, pc } = await duel();
    const r = await scene(sceneId, alice, { type: 'attack', attackerId: pc, targetId: 'g', attackId: 'battleaxe' }, [14, 5]);
    expect(r.ok && r.events.map((e) => [e.stream, e.seq, e.type])).toEqual([
      ['scene', 6, 'attack.rolled'],
      ['scene', 7, 'damage.dealt'],
      ['scene', 8, 'action.checkpoint'],
    ]);
    const seqs = (
      await pool.query<{ seq: number }>('SELECT seq FROM gw.scene_event WHERE campaign_id = $1 AND scene_id = $2 ORDER BY seq', [campaign, sceneId])
    ).rows.map((x) => x.seq);
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const token = (id: string, cols: string) =>
      pool
        .query(`SELECT ${cols} FROM gw.scene_token WHERE campaign_id = $1 AND scene_id = $2 AND token_id = $3`, [campaign, sceneId, id])
        .then((r) => r.rows[0]);
    const g = await token('g', 'hp, max_hp, initiative, in_combat, is_dead');
    expect(g).toEqual({ hp: 23, max_hp: 30, initiative: 12, in_combat: true, is_dead: false });
    expect(await token(pc, 'kind, character_id, hp, initiative')).toEqual({ kind: 'character', character_id: Number(pc), hp: null, initiative: 16 });
    const row = (await pool.query('SELECT status, mode, round, last_seq FROM gw.scene WHERE campaign_id = $1 AND scene_id = $2', [campaign, sceneId])).rows[0];
    expect(row).toEqual({ status: 'open', mode: 'combat', round: 1, last_seq: 8 });
    expect(await verifyStream(pool, sceneKey(sceneId))).toEqual({ ok: true, events: 8 });
  });

  it('writes a hit on a character to the character, in the same transaction and global order', async () => {
    const { sceneId, pc } = await duel();
    await scene(sceneId, alice, { type: 'turn.end', creatureId: pc });
    const r = await scene(sceneId, gm, { type: 'attack', attackerId: 'g', targetId: pc, attackId: 'scimitar' }, [15, 3]);
    expect(r.ok && r.events.map((e) => [e.stream, e.type])).toEqual([
      ['scene', 'attack.rolled'],
      ['character', 'damage.dealt'],
      ['scene', 'action.checkpoint'],
    ]);
    const gpos = r.ok ? r.events.map((e) => e.gpos) : [];
    expect([...gpos].sort((a, b) => a - b)).toEqual(gpos);
    const pcRow = (await pool.query('SELECT hp, max_hp, campaign_id, scene_id FROM gw.character WHERE character_id = $1', [Number(pc)])).rows[0];
    expect(pcRow).toEqual({ hp: 9, max_hp: 14, campaign_id: campaign, scene_id: sceneId });
    expect((await character(pc))!.live!.hp).toBe(9);
    expect(JSON.stringify((await sceneState(sceneId))!.tokens[pc])).not.toMatch(/hp/);
    expect(await verifyStream(pool, charKey(pc))).toMatchObject({ ok: true });
    expect(await verifyStream(pool, sceneKey(sceneId))).toMatchObject({ ok: true });

    /* Rewind: the world just before the hit. */
    const before = await worldAt(pool, campaign, sceneId, gpos[0]! - 1);
    expect(before.characters[pc]!.live!.hp).toBe(14);
    expect((await worldAt(pool, campaign, sceneId)).characters[pc]!.live!.hp).toBe(9);
  });

  it("a scene's log brings the hand changes of characters on it, in their places", async () => {
    const pc = await readyCharacter();
    const away = await readyCharacter();
    const { sceneId } = await createScene(pool, { campaignId: campaign, ...gm.actor(), fog: false, name: 'Hall of records', map: MAP });
    expect((await scene(sceneId, gm, { type: 'token.place', characterId: pc, pos: { x: 12, y: 7 } })).ok).toBe(true);
    const hurt = await submitCharacterIntent(pool, {
      characterId: Number(pc),
      ...alice.actor(),
      intent: { type: 'character.hp', op: 'damage', amount: 0, parts: [{ type: 'fire', amount: 3 }] },
    });
    expect(hurt.ok).toBe(true);
    /* One not on this scene: its hand changes stay out. */
    expect(
      (await submitCharacterIntent(pool, { characterId: Number(away), ...alice.actor(), intent: { type: 'character.hp', op: 'damage', amount: 1 } })).ok,
    ).toBe(true);
    expect((await scene(sceneId, gm, { type: 'scene.light', level: 'dim' })).ok).toBe(true);
    const log = await readSceneLog(pool, campaign, sceneId, 0, [Number(pc)]);
    const tail = log.filter((e) => ['token.placed', 'damage.dealt', 'scene.lit'].includes(e.type)).map((e) => [e.stream, e.streamId, e.type]);
    expect(tail).toEqual([
      ['scene', `${campaign}.${sceneId}`, 'token.placed'],
      ['character', pc, 'damage.dealt'],
      ['scene', `${campaign}.${sceneId}`, 'scene.lit'],
    ]);
  });

  it("keeps a player's saving throw waiting across requests (campaign default: players roll)", async () => {
    const pc = await readyCharacter();
    const { sceneId } = await createScene(pool, { campaignId: campaign, ...gm.actor(), fog: false, name: 'Tower', map: MAP });
    for (const intent of [
      { type: 'token.place', characterId: pc, pos: { x: 12, y: 7 } },
      { type: 'token.place', monster: monsterInit(monster('mage')!, { id: 'mage' }), pos: { x: 42, y: 7 } },
    ] as SceneIntent[])
      expect((await scene(sceneId, gm, intent)).ok).toBe(true);
    await scene(sceneId, gm, { type: 'combat.start' }, [1, 900, 20, 800]);
    const cast = await scene(sceneId, gm, { type: 'cast', casterId: 'mage', spellId: 'fireball', point: { x: 12, y: 12 } }, [3, 3, 3, 3, 3, 3, 3, 3]);
    expect(cast.ok && cast.events.map((e) => [e.stream, e.type])).toEqual([
      ['scene', 'spell.cast'],
      ['scene', 'slot.used'],
      ['scene', 'save.prompted'],
      ['scene', 'action.checkpoint'],
    ]);
    const waiting = (await sceneState(sceneId))!;
    expect(waiting.prompts).toHaveLength(1);
    expect(waiting.monsters.mage!.slotsUsed[3]).toBe(1);
    expect(await scene(sceneId, gm, { type: 'turn.end', creatureId: 'mage' })).toMatchObject({ ok: false, code: 'save_pending' });

    /* Later, Alice presses roll: 18 + 1 = 19 vs DC 14, half of 24. */
    const save = await scene(sceneId, alice, { type: 'save.roll', promptId: waiting.prompts[0]!.id }, [18]);
    expect(save.ok && save.events.map((e) => [e.stream, e.type])).toEqual([
      ['scene', 'save.closed'],
      ['scene', 'save.rolled'],
      ['character', 'damage.dealt'],
      ['scene', 'action.checkpoint'],
    ]);
    expect((await character(pc))!.live!.hp).toBe(2);
    expect(await verifyStream(pool, sceneKey(sceneId))).toMatchObject({ ok: true });
    expect(await verifyStream(pool, charKey(pc))).toMatchObject({ ok: true });
    expect((await scene(sceneId, gm, { type: 'turn.end', creatureId: 'mage' })).ok).toBe(true);
  });

  it('reaches a character on another scene through an effect, and keeps the campaign clock', async () => {
    const pc = await readyCharacter();
    const start = await clockOf();
    const a = (await createScene(pool, { campaignId: campaign, ...gm.actor(), fog: false, name: 'Chapel', map: MAP })).sceneId;
    for (const intent of [
      { type: 'token.place', characterId: pc, pos: { x: 12, y: 7 } },
      { type: 'token.place', monster: monsterInit(monster('acolyte')!, { id: 'priest' }), pos: { x: 17, y: 7 } },
      { type: 'cast', casterId: 'priest', spellId: 'bless', targets: [pc] },
      { type: 'token.remove', tokenId: pc },
    ] as SceneIntent[])
      expect(await scene(a, gm, intent)).toMatchObject({ ok: true });
    /* Brannoc walks into another scene, still blessed by the priest back in the chapel. */
    const b = (await createScene(pool, { campaignId: campaign, ...gm.actor(), fog: false, name: 'Road', map: MAP })).sceneId;
    expect(await scene(b, gm, { type: 'token.place', characterId: pc, pos: { x: 12, y: 7 } })).toMatchObject({ ok: true });
    expect((await character(pc))!.live!.effects.map((x) => x.name)).toEqual(['Bless']);

    /* A minute passes in the chapel: the priest's concentration runs out, and reaches Brannoc on the road. */
    const r = await scene(a, gm, { type: 'time.advance', seconds: 60 });
    expect(r.ok && r.events.map((e) => [e.stream, e.streamId === pc ? 'pc' : 'chapel', e.type])).toEqual([
      ['scene', 'chapel', 'time.advanced'],
      ['scene', 'chapel', 'concentration.ended'],
      ['character', 'pc', 'effect.lost'],
    ]);
    expect((await character(pc))!.live!.effects).toEqual([]);
    expect(await verifyStream(pool, charKey(pc))).toMatchObject({ ok: true });
    expect(await verifyStream(pool, sceneKey(a))).toMatchObject({ ok: true });

    /* The campaign clock is where the chapel got to; a new scene starts there. */
    expect(await clockOf()).toBe(start + 60);
    const c = (await createScene(pool, { campaignId: campaign, ...gm.actor(), fog: false, name: 'Inn', map: MAP })).sceneId;
    expect((await sceneState(c))!.clock).toBe(start + 60);
  });

  it('records rejected intents without writing events', async () => {
    const { sceneId } = await duel();
    const r = await scene(sceneId, alice, { type: 'turn.end', creatureId: 'g' });
    expect(r).toMatchObject({ ok: false, code: 'not_your_turn' });
    const rows = (await pool.query('SELECT accepted, error_code FROM gw.intent WHERE campaign_id = $1 AND scene_id = $2 AND NOT accepted', [campaign, sceneId]))
      .rows;
    expect(rows).toEqual([{ accepted: false, error_code: 'not_your_turn' }]);
    expect((await sceneState(sceneId))!.version).toBe(5);
  });

  it('refuses people outside the campaign', async () => {
    const { sceneId, pc } = await duel();
    expect(await scene(sceneId, mallory, { type: 'turn.end', creatureId: pc })).toMatchObject({ ok: false, code: 'forbidden' });
  });

  it('hands a token only to a player of the campaign (a summons, a hireling), and takes it back', async () => {
    const { sceneId } = await duel();
    const hand = (controller: string | null) => scene(sceneId, gm, { type: 'gm.set', targetId: 'g', set: { controller } });
    for (const to of [String(mallory.accountId), String(gm.accountId), 'u-x'])
      expect(await hand(to)).toMatchObject({ ok: false, code: 'invalid', message: 'a token can be handed only to a player in this campaign' });
    expect(await hand(String(alice.accountId))).toMatchObject({ ok: true });
    expect((await sceneState(sceneId))!.monsters.g!.controller).toBe(String(alice.accountId));
    expect(await hand(null)).toMatchObject({ ok: true });
    expect((await sceneState(sceneId))!.monsters.g!.controller).toBeNull();
  });

  it('is idempotent: a retried intent number returns the original events and rolls nothing', async () => {
    const { sceneId, pc } = await duel();
    const intent: SceneIntent = { type: 'attack', attackerId: pc, targetId: 'g', attackId: 'battleaxe' };
    const first = await scene(sceneId, alice, intent, [14, 5]);
    const again = await scene(sceneId, alice, intent, [], alice.last);
    expect(again).toMatchObject({ ok: true, replayed: true });
    expect(again.ok && again.events.map((e) => e.gpos)).toEqual(first.ok && first.events.map((e) => e.gpos));
    expect((await sceneState(sceneId))!.version).toBe(8);
  });

  it('keys intents by session and number: retried requests return their first outcome', async () => {
    const { sceneId, pc } = await duel();
    /* Opening a scene is several steps under one number; a retry returns the same scene. */
    const open = gm.actor();
    const first = await createScene(pool, { campaignId: campaign, ...open, fog: false, name: 'Again', map: MAP });
    expect(await createScene(pool, { campaignId: campaign, ...open, fog: false, name: 'Again', map: MAP })).toEqual(first);
    const made = await createCharacter(pool, { ...alice.actor(), name: 'Once' });
    expect(await createCharacter(pool, { ...alice.actor(alice.last), name: 'Once' })).toEqual(made);
    /* A number already used on another stream is refused, not replayed. */
    const used = await scene(sceneId, alice, { type: 'turn.end', creatureId: pc });
    expect(used.ok).toBe(true);
    const other = await submitCharacterIntent(pool, {
      characterId: Number(pc),
      ...alice.actor(alice.last),
      intent: { type: 'character.setReactionOrders', orders: {} },
    });
    expect(other).toMatchObject({ ok: false, code: 'invalid', replayed: true });
    expect(await scene(sceneId, gm, { type: 'turn.end', creatureId: 'g' }, [], 0)).toMatchObject({ ok: false, code: 'invalid' });
    /* Another session of the same account numbers its intents on its own. */
    const tablet = await openSession(pool, alice.accountId);
    expect(tablet).toBe(alice.sessionId + 1);
    const r = await submitSceneIntent(pool, {
      campaignId: campaign,
      sceneId,
      accountId: alice.accountId,
      sessionId: tablet,
      intentNo: 1,
      intent: { type: 'gm.set', targetId: 'g', set: { hp: 3 } },
    });
    expect(r).toMatchObject({ ok: false, code: 'forbidden', replayed: false });
  });

  it('serialises concurrent intents into a gap-free sequence', async () => {
    const { sceneId } = await duel();
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => scene(sceneId, gm, { type: 'gm.set', targetId: 'g', set: { hp: 10 + i } })));
    expect(results.every((r) => r.ok)).toBe(true);
    const seqs = results.flatMap((r) => (r.ok ? r.events.map((e) => e.seq) : [])).sort((a, b) => a - b);
    expect(seqs).toEqual([6, 7, 8, 9, 10, 11]);
    expect(await verifyStream(pool, sceneKey(sceneId))).toEqual({ ok: true, events: 11 });
  });

  it('keeps a character consistent when its own intents race scene intents that hurt it', async () => {
    const { sceneId, pc } = await duel();
    const results = await Promise.all([
      ...Array.from({ length: 4 }, (_, i) => scene(sceneId, gm, { type: 'gm.set', targetId: pc, set: { hp: 10 - i } })),
      ...Array.from({ length: 3 }, (_, i) =>
        submitCharacterIntent(pool, {
          characterId: Number(pc),
          ...alice.actor(),
          intent: { type: 'character.setReactionOrders', orders: { 'opportunity-attack': i % 2 ? 'never' : 'always' } },
        }),
      ),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    const seqs = (await pool.query<{ seq: number }>('SELECT seq FROM gw.character_event WHERE character_id = $1 ORDER BY seq', [Number(pc)])).rows.map(
      (x) => x.seq,
    );
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => i + 1));
    expect(await verifyStream(pool, charKey(pc))).toMatchObject({ ok: true });
  });

  it('notifies listeners per stream with the new seq range, and clients can catch up from any seq', async () => {
    const { sceneId, pc } = await duel();
    const listener = await pool.connect();
    const heard: string[] = [];
    listener.on('notification', (n) => n.payload && heard.push(n.payload));
    await listener.query(`listen ${EVENTS_CHANNEL}`);
    await scene(sceneId, alice, { type: 'turn.end', creatureId: pc });
    await scene(sceneId, gm, { type: 'gm.set', targetId: pc, set: { hp: 5 } });
    await new Promise((r) => setTimeout(r, 100));
    await listener.query(`unlisten ${EVENTS_CHANNEL}`);
    listener.release();
    const msgs = heard.map((h) => JSON.parse(h));
    expect(msgs).toContainEqual({ stream: 'scene', streamId: `${campaign}.${sceneId}`, fromSeq: 6, toSeq: 6 });
    expect(msgs.find((m) => m.stream === 'character' && m.streamId === pc)).toBeTruthy();
    const tail = await readEvents(pool, sceneKey(sceneId), 4);
    expect(tail.map((e) => e.type)).toEqual(['turn.started', 'turn.started']);
  });
});

describe('scenes held in memory', () => {
  /** The statements the pool runs while fn does (each one round trip). */
  async function trips(fn: () => Promise<unknown>) {
    const query = pool.query;
    let queries = 0;
    pool.query = ((...a: Parameters<typeof query>) => (queries++, (query as (...x: unknown[]) => unknown).apply(pool, a))) as typeof query;
    try {
      await fn();
    } finally {
      pool.query = query;
    }
    return queries;
  }

  it('applies an intent on a scene it holds in one round trip, refusals too', async () => {
    const { sceneId, pc } = await duel();
    /* Held since the GM set it up; Alice's first intent reads it again, for her role in it. */
    expect(await trips(() => scene(sceneId, gm, { type: 'gm.set', targetId: 'g', set: { hp: 20 } }))).toBe(1);
    expect(await trips(() => scene(sceneId, alice, { type: 'attack', attackerId: pc, targetId: 'g', attackId: 'battleaxe' }, [14, 5]))).toBe(2);
    let refused: Awaited<ReturnType<typeof scene>> | undefined;
    expect(await trips(async () => (refused = await scene(sceneId, alice, { type: 'combat.end' })))).toBe(1);
    expect(refused?.ok).toBe(false);
    expect(await trips(() => scene(sceneId, gm, { type: 'gm.set', targetId: 'g', set: { hp: 12 } }))).toBe(1);
    expect(await verifyStream(pool, sceneKey(sceneId))).toMatchObject({ ok: true });
    expect((await worldAt(pool, campaign, sceneId)).scene).toEqual(await sceneState(sceneId));
  });

  it('judges an intent again when another server changed the scene since it was held', async () => {
    const { sceneId } = await duel();
    await scene(sceneId, gm, { type: 'gm.set', targetId: 'g', set: { hp: 20 } });
    /* Another server: the same code, with scenes of its own in memory. */
    vi.resetModules();
    const other = await import('../src/store');
    const theirs = await other.submitSceneIntent(pool, {
      campaignId: campaign,
      sceneId,
      ...gm.actor(),
      intent: { type: 'gm.set', targetId: 'g', set: { hp: 5 } },
    });
    expect(theirs.ok && theirs.events.map((e) => e.seq)).toEqual([7]);
    /* This one's copy is a step behind: found stale, read again, and the intent applied after theirs. */
    const ours = await scene(sceneId, gm, { type: 'gm.set', targetId: 'g', set: { hp: 9 } });
    expect(ours.ok && ours.events.map((e) => e.seq)).toEqual([8]);
    const s = (await sceneState(sceneId))!;
    expect(s.version).toBe(8);
    expect((await worldAt(pool, campaign, sceneId)).scene).toEqual(s);
    expect(await verifyStream(pool, sceneKey(sceneId))).toEqual({ ok: true, events: 8 });
  });
});

describe('fog of war', () => {
  it('a new scene starts with fog on, unless asked not to', async () => {
    const { sceneId } = await createScene(pool, { campaignId: campaign, ...gm.actor(), name: 'Dark hall', map: MAP });
    expect((await sceneState(sceneId))?.fog).toEqual({ on: true, paused: false, revealed: null });
    const open = (await createScene(pool, { campaignId: campaign, ...gm.actor(), fog: false, name: 'Open field', map: MAP })).sceneId;
    expect((await sceneState(open))?.fog ?? null).toBeNull();
  });

  it("a big map's per-cell strings are stored deflated and read back as they were", async () => {
    const big = mapFromRows(['#'.repeat(60), ...Array(18).fill('#' + '.'.repeat(58) + '#'), '#'.repeat(60)], { scale: 5 });
    const { sceneId } = await createScene(pool, { campaignId: campaign, ...gm.actor(), name: 'Long hall', map: big });
    const painted = await submitSceneIntent(pool, {
      campaignId: campaign,
      sceneId,
      ...gm.actor(900),
      intent: { type: 'scene.height', from: { x: 10, y: 10 }, to: { x: 40, y: 30 }, level: 'low' },
    });
    expect(painted.ok).toBe(true);
    const state = (await sceneState(sceneId))!;
    expect(typeof state.heights).toBe('string');
    expect(state.heights!.length).toBe(300 * 100);
    const raw = (
      await pool.query<{ h: unknown; n: number }>(
        "SELECT state->'heights' AS h, length(state::TEXT) AS n FROM gw.scene WHERE campaign_id = $1 AND scene_id = $2",
        [campaign, sceneId],
      )
    ).rows[0]!;
    expect(raw.h).toEqual({ z: expect.any(String) });
    expect(raw.n).toBeLessThan(5000);
  });

  it("the fog's revealed cells are stored in blocks: a move writes only those it changed; a reset clears them; older fog moves over", async () => {
    const pc = await readyCharacter();
    /* 300 by 100 ft: 8 by 3 blocks of 40 ft; a wall down the middle. */
    const rows = ['#'.repeat(60), ...Array(18).fill('#' + '.'.repeat(28) + '##' + '.'.repeat(28) + '#'), '#'.repeat(60)];
    const { sceneId } = await createScene(pool, { campaignId: campaign, ...gm.actor(), name: 'Two halls', map: mapFromRows(rows, { scale: 5 }) });
    const blocks = async () =>
      (
        await pool.query<{ block: number; version: number }>('SELECT block, version FROM gw.scene_fog WHERE campaign_id = $1 AND scene_id = $2 ORDER BY block', [
          campaign,
          sceneId,
        ])
      ).rows;
    expect((await scene(sceneId, gm, { type: 'token.place', characterId: pc, pos: { x: 12, y: 50 } })).ok).toBe(true);
    const placed = await blocks();
    /* The west hall only: blocks 0-3 of each row of blocks, all at the placing's version. */
    expect(placed.length).toBeGreaterThan(0);
    expect(placed.every((b) => b.block % 8 < 4)).toBe(true);
    const v1 = placed[0]!.version;
    expect(placed.every((b) => b.version === v1)).toBe(true);
    /* The snapshot holds no cells; read back, the scene has them. */
    const stored = (await pool.query<{ f: unknown }>("SELECT state->'fog' AS f FROM gw.scene WHERE campaign_id = $1 AND scene_id = $2", [campaign, sceneId]))
      .rows[0]!.f;
    expect(stored).toEqual({ on: true, paused: false, revealed: null });
    const L = fogLayout({ width: 300, height: 100 });
    expect(fogAt(fogBits((await sceneState(sceneId))!.fog!.revealed, { width: 300, height: 100 }), L, 12, 50)).toBe(true);

    /* A step within the hall reveals nothing new: nothing written. */
    expect((await scene(sceneId, alice, { type: 'move', creatureId: pc, path: [{ x: 17, y: 50 }] })).ok).toBe(true);
    expect(await blocks()).toEqual(placed);
    expect(await verifyStream(pool, sceneKey(sceneId))).toMatchObject({ ok: true });

    /* A reset clears them all, and the party sees again what it sees from where it stands. */
    expect((await scene(sceneId, gm, { type: 'fog.reset' })).ok).toBe(true);
    const after = await blocks();
    expect(after.map((b) => b.block)).toEqual(placed.map((b) => b.block));
    expect(after.every((b) => b.version > v1)).toBe(true);
    expect((await sceneState(sceneId))!.fog!.epoch).toBe(1);
    expect(await verifyStream(pool, sceneKey(sceneId))).toMatchObject({ ok: true });

    /* An older snapshot's fog (a character per cell) moves into blocks at start. */
    const cells = '0'.repeat(300 * 100).split('');
    cells[50 * 300 + 250] = '1';
    await pool.query("UPDATE gw.scene SET state = jsonb_set(state::JSONB, '{fog,revealed}', to_jsonb($3::TEXT))::JSON WHERE campaign_id = $1 AND scene_id = $2", [
      campaign,
      sceneId,
      cells.join(''),
    ]);
    expect(await convertOldFog(pool)).toBeGreaterThanOrEqual(1);
    const moved = (await sceneState(sceneId))!.fog!.revealed;
    expect(fogAt(fogBits(moved, { width: 300, height: 100 }), L, 250, 50)).toBe(true);
    expect((await pool.query("SELECT 1 FROM gw.scene WHERE (state->'fog'->'revealed')::JSONB <> 'null'")).rowCount).toBe(0);
  });
});
