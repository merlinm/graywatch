import { mapFromRows, monster, monsterInit, scriptedRng, type CharacterBuild, type SceneIntent } from '@graywatch/engine';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../src/migrate';
import {
  createCharacter,
  createScene,
  EVENTS_CHANNEL,
  loadCharacter,
  loadScene,
  readEvents,
  submitCharacterIntent,
  submitSceneIntent,
  verifyStream,
  worldAt,
} from '../src/store';

const url = process.env.DATABASE_URL ?? 'postgres://postgres@localhost:54329/graywatch_test?host=/tmp';
const pool = new pg.Pool({ connectionString: url, max: 8 });

let gm: string, alice: string, mallory: string, campaign: string;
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

const scene = (sceneId: string, userId: string, intent: SceneIntent, rolls?: number[], intentId = randomUUID()) =>
  submitSceneIntent(pool, { sceneId, intentId, userId, intent, ...(rolls ? { rng: scriptedRng(rolls) } : {}) });

/** A finished character of Alice's, approved in the campaign. */
async function readyCharacter() {
  const { characterId } = await createCharacter(pool, { userId: alice, name: 'Brannoc' });
  const act = (userId: string, intent: Parameters<typeof submitCharacterIntent>[1]['intent']) =>
    submitCharacterIntent(pool, { characterId, userId, intent, intentId: randomUUID() });
  for (const [who, intent] of [
    [alice, { type: 'character.saveDraft', build: dwarfFighter() }],
    [alice, { type: 'character.finalize' }],
    [alice, { type: 'character.attach', campaignId: campaign }],
    [gm, { type: 'character.approve' }],
  ] as const) {
    const r = await act(who, intent as never);
    if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  }
  return characterId;
}

beforeAll(async () => {
  await pool.query('drop schema public cascade; create schema public');
  await migrate(pool);
  const u = await pool.query<{ id: string }>(`insert into users (display_name) values ('GM'), ('Alice'), ('Mallory') returning id`);
  [gm, alice, mallory] = u.rows.map((r) => r.id) as [string, string, string];
  campaign = (await pool.query<{ id: string }>(`insert into campaigns (name, created_by) values ('Test campaign', $1) returning id`, [gm])).rows[0]!.id;
  await pool.query(`insert into campaign_members values ($1, $2, 'gm'), ($1, $3, 'player')`, [campaign, gm, alice]);
});

afterAll(() => pool.end());

/**
 * Brannoc (Alice's) at 2,1 next to a 30 HP goblin; Brannoc acts first.
 * Scene events 1-5: created, Brannoc placed, goblin placed, combat started, turn started.
 */
async function duel() {
  const pc = await readyCharacter();
  const { sceneId } = await createScene(pool, { campaignId: campaign, userId: gm, name: 'Crypt', map: MAP });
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
    const seqs = (await pool.query<{ seq: string }>("select seq from events where stream_type = 'scene' and stream_id = $1 order by seq", [sceneId])).rows.map((x) => Number(x.seq));
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const g = (await pool.query('select hp, max_hp, initiative, in_combat, is_dead from scene_tokens where scene_id = $1 and id = $2', [sceneId, 'g'])).rows[0];
    expect(g).toEqual({ hp: 23, max_hp: 30, initiative: 12, in_combat: true, is_dead: false });
    const pcRow = (await pool.query('select kind, character_id, hp, initiative from scene_tokens where scene_id = $1 and id = $2', [sceneId, pc])).rows[0];
    expect(pcRow).toEqual({ kind: 'character', character_id: pc, hp: null, initiative: 16 });
    const row = (await pool.query('select status, mode, round, last_seq from scenes where id = $1', [sceneId])).rows[0];
    expect(row).toEqual({ status: 'open', mode: 'combat', round: 1, last_seq: '8' });
    expect(await verifyStream(pool, 'scene', sceneId)).toEqual({ ok: true, events: 8 });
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
    expect((await pool.query('select hp, max_hp, scene_id from characters where id = $1', [pc])).rows[0]).toEqual({ hp: 9, max_hp: 14, scene_id: sceneId });
    expect((await loadCharacter(pool, pc))!.live!.hp).toBe(9);
    expect(JSON.stringify((await loadScene(pool, sceneId))!.tokens[pc])).not.toMatch(/hp/);
    expect(await verifyStream(pool, 'character', pc)).toMatchObject({ ok: true });
    expect(await verifyStream(pool, 'scene', sceneId)).toMatchObject({ ok: true });

    /* Rewind: the world just before the hit. */
    const before = await worldAt(pool, sceneId, gpos[0]! - 1);
    expect(before.characters[pc]!.live!.hp).toBe(14);
    expect((await worldAt(pool, sceneId)).characters[pc]!.live!.hp).toBe(9);
  });

  it("keeps a player's saving throw waiting across requests (campaign default: players roll)", async () => {
    const pc = await readyCharacter();
    const { sceneId } = await createScene(pool, { campaignId: campaign, userId: gm, name: 'Tower', map: MAP });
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
    const waiting = (await loadScene(pool, sceneId))!;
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
    expect((await loadCharacter(pool, pc))!.live!.hp).toBe(2);
    expect(await verifyStream(pool, 'scene', sceneId)).toMatchObject({ ok: true });
    expect(await verifyStream(pool, 'character', pc)).toMatchObject({ ok: true });
    expect((await scene(sceneId, gm, { type: 'turn.end', creatureId: 'mage' })).ok).toBe(true);
  });

  it('reaches a character on another scene through an effect, and keeps the campaign clock', async () => {
    const pc = await readyCharacter();
    const start = Number((await pool.query<{ clock: string }>('select clock from campaigns where id = $1', [campaign])).rows[0]!.clock);
    const a = (await createScene(pool, { campaignId: campaign, userId: gm, name: 'Chapel', map: MAP })).sceneId;
    for (const intent of [
      { type: 'token.place', characterId: pc, pos: { x: 12, y: 7 } },
      { type: 'token.place', monster: monsterInit(monster('acolyte')!, { id: 'priest' }), pos: { x: 17, y: 7 } },
      { type: 'cast', casterId: 'priest', spellId: 'bless', targets: [pc] },
      { type: 'token.remove', tokenId: pc },
    ] as SceneIntent[])
      expect(await scene(a, gm, intent)).toMatchObject({ ok: true });
    /* Brannoc walks into another scene, still blessed by the priest back in the chapel. */
    const b = (await createScene(pool, { campaignId: campaign, userId: gm, name: 'Road', map: MAP })).sceneId;
    expect(await scene(b, gm, { type: 'token.place', characterId: pc, pos: { x: 12, y: 7 } })).toMatchObject({ ok: true });
    expect((await loadCharacter(pool, pc))!.live!.effects.map((x) => x.name)).toEqual(['Bless']);

    /* A minute passes in the chapel: the priest's concentration runs out, and reaches Brannoc on the road. */
    const r = await scene(a, gm, { type: 'time.advance', seconds: 60 });
    expect(r.ok && r.events.map((e) => [e.stream, e.streamId === pc ? 'pc' : 'chapel', e.type])).toEqual([
      ['scene', 'chapel', 'time.advanced'],
      ['scene', 'chapel', 'concentration.ended'],
      ['character', 'pc', 'effect.lost'],
    ]);
    expect((await loadCharacter(pool, pc))!.live!.effects).toEqual([]);
    expect(await verifyStream(pool, 'character', pc)).toMatchObject({ ok: true });
    expect(await verifyStream(pool, 'scene', a)).toMatchObject({ ok: true });

    /* The campaign clock is where the chapel got to; a new scene starts there. */
    const clock = Number((await pool.query<{ clock: string }>('select clock from campaigns where id = $1', [campaign])).rows[0]!.clock);
    expect(clock).toBe(start + 60);
    const c = (await createScene(pool, { campaignId: campaign, userId: gm, name: 'Inn', map: MAP })).sceneId;
    expect((await loadScene(pool, c))!.clock).toBe(start + 60);
  });

  it('records rejected intents without writing events', async () => {
    const { sceneId } = await duel();
    const r = await scene(sceneId, alice, { type: 'turn.end', creatureId: 'g' });
    expect(r).toMatchObject({ ok: false, code: 'not_your_turn' });
    const rows = (await pool.query('select accepted, error_code from intents where stream_id = $1 and accepted = false', [sceneId])).rows;
    expect(rows).toEqual([{ accepted: false, error_code: 'not_your_turn' }]);
    expect((await loadScene(pool, sceneId))!.version).toBe(5);
  });

  it('refuses people outside the campaign', async () => {
    const { sceneId, pc } = await duel();
    expect(await scene(sceneId, mallory, { type: 'turn.end', creatureId: pc })).toMatchObject({ ok: false, code: 'forbidden' });
  });

  it('is idempotent: a retried intent id returns the original events and rolls nothing', async () => {
    const { sceneId, pc } = await duel();
    const intentId = randomUUID();
    const intent: SceneIntent = { type: 'attack', attackerId: pc, targetId: 'g', attackId: 'battleaxe' };
    const first = await scene(sceneId, alice, intent, [14, 5], intentId);
    const again = await scene(sceneId, alice, intent, [], intentId);
    expect(again).toMatchObject({ ok: true, replayed: true });
    expect(again.ok && again.events.map((e) => e.gpos)).toEqual(first.ok && first.events.map((e) => e.gpos));
    expect((await loadScene(pool, sceneId))!.version).toBe(8);
  });

  it('serialises concurrent intents into a gap-free sequence', async () => {
    const { sceneId } = await duel();
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => scene(sceneId, gm, { type: 'gm.set', targetId: 'g', set: { hp: 10 + i } })));
    expect(results.every((r) => r.ok)).toBe(true);
    const seqs = results.flatMap((r) => (r.ok ? r.events.map((e) => e.seq) : [])).sort((a, b) => a - b);
    expect(seqs).toEqual([6, 7, 8, 9, 10, 11]);
    expect(await verifyStream(pool, 'scene', sceneId)).toEqual({ ok: true, events: 11 });
  });

  it('keeps a character consistent when its own intents race scene intents that hurt it', async () => {
    const { sceneId, pc } = await duel();
    const results = await Promise.all([
      ...Array.from({ length: 4 }, (_, i) => scene(sceneId, gm, { type: 'gm.set', targetId: pc, set: { hp: 10 - i } })),
      ...Array.from({ length: 3 }, (_, i) =>
        submitCharacterIntent(pool, {
          characterId: pc,
          userId: alice,
          intentId: randomUUID(),
          intent: { type: 'character.setReactionOrders', orders: { 'opportunity-attack': i % 2 ? 'never' : 'always' } },
        }),
      ),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    const seqs = (await pool.query<{ seq: string }>("select seq from events where stream_type = 'character' and stream_id = $1 order by seq", [pc])).rows.map((x) => Number(x.seq));
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => i + 1));
    expect(await verifyStream(pool, 'character', pc)).toMatchObject({ ok: true });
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
    expect(msgs).toContainEqual({ streamType: 'scene', streamId: sceneId, fromSeq: 6, toSeq: 6 });
    expect(msgs.find((m) => m.streamType === 'character' && m.streamId === pc)).toBeTruthy();
    const tail = await readEvents(pool, 'scene', sceneId, 4);
    expect(tail.map((e) => e.type)).toEqual(['turn.started', 'turn.started']);
  });
});
