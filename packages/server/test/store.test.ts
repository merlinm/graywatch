import { mapFromRows, monster, monsterCombatant, scriptedRng, weapon, weaponAttack, type CombatantInit, type Intent } from '@lanternhold/engine';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../src/migrate';
import { createEncounter, EVENTS_CHANNEL, loadEncounter, readEvents, submitIntent, verifyEncounter } from '../src/store';

const url = process.env.DATABASE_URL ?? 'postgres://postgres@localhost:54329/lanternhold_test?host=/tmp';
const pool = new pg.Pool({ connectionString: url, max: 8 });

let gm: string, alice: string, mallory: string, campaign: string;
const MAP = mapFromRows(['##########', '#........#', '#..,,....#', '#..##....#', '#........#', '##########']);

const hero = (controller: string): CombatantInit => {
  const abilities = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
  return {
    id: 'ana', name: 'Ana', kind: 'character', sourceRef: null, side: 'party', controller,
    pos: { x: 2, y: 1 }, size: 1, ac: 16, hp: 20, maxHp: 20, speedFt: 30, abilities, profBonus: 2,
    saveProfs: ['str', 'con'], initiativeBonus: 1, attacksPerAction: 1,
    attacks: [weaponAttack(weapon('longsword')!, { abilities, profBonus: 2, proficient: true })],
    resist: [], immune: [], vulnerable: [], conditionImmune: [],
  };
};

const submit = (encounterId: string, userId: string, intent: Intent, rolls?: number[], intentId = randomUUID()) =>
  submitIntent(pool, { encounterId, intentId, userId, intent, ...(rolls ? { rng: scriptedRng(rolls) } : {}) });

beforeAll(async () => {
  await pool.query('drop schema public cascade; create schema public');
  await migrate(pool);
  const u = await pool.query<{ id: string }>(`insert into users (display_name) values ('GM'), ('Alice'), ('Mallory') returning id`);
  [gm, alice, mallory] = u.rows.map((r) => r.id) as [string, string, string];
  campaign = (await pool.query<{ id: string }>(`insert into campaigns (name, created_by) values ('Test campaign', $1) returning id`, [gm])).rows[0]!.id;
  await pool.query(`insert into campaign_members values ($1, $2, 'gm'), ($1, $3, 'player')`, [campaign, gm, alice]);
});

afterAll(() => pool.end());

/** Encounter with Ana (Alice) next to a goblin; Ana acts first. */
async function duel() {
  const { encounterId } = await createEncounter(pool, { campaignId: campaign, userId: gm, name: 'Crypt', map: MAP });
  await submit(encounterId, gm, { type: 'combatant.add', combatant: hero(alice) });
  await submit(encounterId, gm, { type: 'combatant.add', combatant: monsterCombatant(monster('goblin')!, { id: 'g', pos: { x: 3, y: 1 }, hp: 30 }) });
  const start = await submit(encounterId, gm, { type: 'encounter.start' }, [15, 900, 10, 800]);
  expect(start.ok).toBe(true);
  return encounterId;
}

describe('event store', () => {
  it('writes events, snapshot and read model in one go', async () => {
    const id = await duel();
    const r = await submit(id, alice, { type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [14, 5]);
    expect(r.ok && r.events.map((e) => [e.seq, e.type])).toEqual([
      [7, 'attack.rolled'],
      [8, 'damage.dealt'],
    ]);
    const seqs = (await pool.query<{ seq: string }>("select seq from events where stream_type = 'encounter' and stream_id = $1 order by seq", [id])).rows.map((x) => Number(x.seq));
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const g = (await pool.query('select hp, max_hp, initiative, is_dead from combatants where encounter_id = $1 and id = $2', [id, 'g'])).rows[0];
    expect(g).toEqual({ hp: 22, max_hp: 30, initiative: 12, is_dead: false });
    const enc = (await pool.query('select status, round, turn_index, last_seq from encounters where id = $1', [id])).rows[0];
    expect(enc).toEqual({ status: 'active', round: 1, turn_index: 0, last_seq: '8' });
    expect(await verifyEncounter(pool, id)).toEqual({ ok: true, events: 8 });
  });

  it('records rejected intents without writing events', async () => {
    const id = await duel();
    const r = await submit(id, alice, { type: 'turn.end', combatantId: 'g' });
    expect(r).toMatchObject({ ok: false, code: 'not_your_turn' });
    const rows = (await pool.query('select accepted, error_code from intents where stream_id = $1 and accepted = false', [id])).rows;
    expect(rows).toEqual([{ accepted: false, error_code: 'not_your_turn' }]);
    expect((await loadEncounter(pool, id))!.version).toBe(6);
  });

  it('refuses people outside the campaign', async () => {
    const id = await duel();
    expect(await submit(id, mallory, { type: 'turn.end', combatantId: 'ana' })).toMatchObject({ ok: false, code: 'forbidden' });
  });

  it('is idempotent: a retried intent id returns the original events and rolls nothing', async () => {
    const id = await duel();
    const intentId = randomUUID();
    const intent: Intent = { type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' };
    const first = await submit(id, alice, intent, [14, 5], intentId);
    const again = await submit(id, alice, intent, [], intentId);
    expect(again).toMatchObject({ ok: true, replayed: true });
    expect(again.ok && again.events.map((e) => e.seq)).toEqual(first.ok && first.events.map((e) => e.seq));
    expect((await loadEncounter(pool, id))!.version).toBe(8);
  });

  it('serialises concurrent intents into a gap-free sequence', async () => {
    const id = await duel();
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => submit(id, gm, { type: 'gm.override', combatantId: 'g', set: { hp: 10 + i } })),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    const seqs = results.flatMap((r) => (r.ok ? r.events.map((e) => e.seq) : [])).sort((a, b) => a - b);
    expect(seqs).toEqual([7, 8, 9, 10, 11, 12]);
    expect(await verifyEncounter(pool, id)).toEqual({ ok: true, events: 12 });
  });

  it('notifies listeners with the new seq range, and clients can catch up from any seq', async () => {
    const id = await duel();
    const listener = await pool.connect();
    const heard: string[] = [];
    listener.on('notification', (n) => n.payload && heard.push(n.payload));
    await listener.query(`listen ${EVENTS_CHANNEL}`);
    await submit(id, alice, { type: 'turn.end', combatantId: 'ana' });
    await new Promise((r) => setTimeout(r, 100));
    await listener.query(`unlisten ${EVENTS_CHANNEL}`);
    listener.release();
    expect(heard.map((h) => JSON.parse(h))).toContainEqual({ streamType: 'encounter', streamId: id, fromSeq: 7, toSeq: 7 });
    const tail = await readEvents(pool, 'encounter', id, 5);
    expect(tail.map((e) => e.type)).toEqual(['turn.started', 'turn.started']);
  });
});
