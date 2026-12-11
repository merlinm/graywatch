import {
  cryptoRng,
  decide,
  emptyEncounter,
  ENGINE_VERSION,
  replay,
  type Actor,
  type EncounterState,
  type GameEvent,
  type GridMap,
  type Intent,
  type Rng,
} from '@lanternhold/engine';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';

/** NOTIFY channel; payload is {encounterId, fromSeq, toSeq}. Clients then read events by seq. */
export const EVENTS_CHANNEL = 'lanternhold_events';

export interface StoredEvent {
  seq: number;
  type: GameEvent['type'];
  payload: GameEvent;
}

export type SubmitResult =
  | { ok: true; events: StoredEvent[]; version: number; replayed: boolean }
  | { ok: false; code: string; message: string; replayed: boolean };

export interface SubmitInput {
  encounterId: string;
  /** Client-generated; resubmitting the same id returns the first outcome. */
  intentId: string;
  userId: string;
  intent: Intent;
  /** Injected for tests; the server always uses crypto randomness. */
  rng?: Rng;
}

type Db = pg.Pool | pg.PoolClient;

async function tx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const out = await fn(client);
    await client.query('commit');
    return out;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function roleOf(db: Db, campaignId: string, userId: string): Promise<Actor['role'] | null> {
  const r = await db.query<{ role: Actor['role'] }>('select role from campaign_members where campaign_id = $1 and user_id = $2', [campaignId, userId]);
  return r.rows[0]?.role ?? null;
}

/**
 * The write path for all game play. One transaction:
 *   lock encounter → check idempotency → decide → append events →
 *   update snapshot and read model → record intent → NOTIFY.
 * The row lock serialises intents per encounter, so seq numbers are gap-free.
 */
export async function submitIntent(pool: pg.Pool, input: SubmitInput): Promise<SubmitResult> {
  return tx(pool, (c) => submitInTx(c, input));
}

async function submitInTx(c: pg.PoolClient, input: SubmitInput): Promise<SubmitResult> {
  const enc = await c.query<{ campaign_id: string; state: EncounterState; last_seq: string }>(
    'select campaign_id, state, last_seq from encounters where id = $1 for update',
    [input.encounterId],
  );
  const row = enc.rows[0];
  if (!row) return { ok: false, code: 'not_found', message: 'no such encounter', replayed: false };

  const prior = await c.query<{ encounter_id: string; accepted: boolean; error_code: string | null; error_message: string | null; first_seq: string | null; last_seq: string | null }>(
    'select encounter_id, accepted, error_code, error_message, first_seq, last_seq from intents where id = $1',
    [input.intentId],
  );
  const p = prior.rows[0];
  if (p) {
    if (p.encounter_id !== input.encounterId) return { ok: false, code: 'invalid', message: 'intent id already used', replayed: true };
    if (!p.accepted) return { ok: false, code: p.error_code ?? 'invalid', message: p.error_message ?? '', replayed: true };
    const events = await readEvents(c, input.encounterId, Number(p.first_seq) - 1, Number(p.last_seq));
    return { ok: true, events, version: Number(row.last_seq), replayed: true };
  }

  const role = await roleOf(c, row.campaign_id, input.userId);
  const record = (accepted: boolean, code: string | null, message: string | null, first: number | null, last: number | null) =>
    c.query(
      `insert into intents (id, encounter_id, actor_user_id, intent, accepted, error_code, error_message, first_seq, last_seq)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [input.intentId, input.encounterId, input.userId, JSON.stringify(input.intent), accepted, code, message, first, last],
    );
  if (!role) {
    await record(false, 'forbidden', 'not a member of this campaign', null, null);
    return { ok: false, code: 'forbidden', message: 'not a member of this campaign', replayed: false };
  }

  const result = decide(row.state, input.intent, { actor: { userId: input.userId, role }, rng: input.rng ?? cryptoRng });
  if (!result.ok) {
    await record(false, result.error.code, result.error.message, null, null);
    return { ok: false, code: result.error.code, message: result.error.message, replayed: false };
  }

  const base = Number(row.last_seq);
  const last = base + result.events.length;
  await record(true, null, null, base + 1, last);
  if (result.events.length) {
    await c.query(
      `insert into events (encounter_id, seq, type, payload, intent_id, actor_user_id, engine_version)
       select $1, base.seq, e->>'type', e, $3, $4, $5
         from jsonb_array_elements($2::jsonb) with ordinality as x(e, n)
         cross join lateral (select $6::bigint + x.n as seq) base`,
      [input.encounterId, JSON.stringify(result.events), input.intentId, input.userId, ENGINE_VERSION, base],
    );
  }
  await saveSnapshot(c, input.encounterId, result.state, last);
  if (result.events.length)
    await c.query('select pg_notify($1, $2)', [EVENTS_CHANNEL, JSON.stringify({ encounterId: input.encounterId, fromSeq: base + 1, toSeq: last })]);

  return {
    ok: true,
    events: result.events.map((payload, i) => ({ seq: base + i + 1, type: payload.type, payload })),
    version: last,
    replayed: false,
  };
}

async function saveSnapshot(c: pg.PoolClient, encounterId: string, s: EncounterState, lastSeq: number) {
  await c.query(
    `update encounters set state = $2, last_seq = $3, status = $4, round = $5, turn_index = $6, name = $7,
            engine_version = $8, updated_at = now() where id = $1`,
    [encounterId, JSON.stringify(s), lastSeq, s.status, s.round, s.turnIndex, s.name || 'Encounter', ENGINE_VERSION],
  );
  // Read model: small per encounter, so rewrite it whole.
  await c.query('delete from combatants where encounter_id = $1', [encounterId]);
  const list = Object.values(s.combatants);
  if (list.length) {
    await c.query(
      `insert into combatants (encounter_id, id, name, kind, source_ref, side, controller, x, y, size, ac, hp, max_hp, temp_hp, initiative, conditions, is_dead)
       select $1, c->>'id', c->>'name', c->>'kind', c->>'sourceRef', c->>'side', c->>'controller',
              (c->'pos'->>'x')::int, (c->'pos'->>'y')::int, (c->>'size')::int, (c->>'ac')::int, (c->>'hp')::int,
              (c->>'maxHp')::int, (c->>'tempHp')::int, (c->>'initiative')::int,
              array(select jsonb_array_elements_text(c->'conditions')),
              coalesce((c->'death'->>'dead')::boolean, false)
         from jsonb_array_elements($2::jsonb) as c`,
      [encounterId, JSON.stringify(list)],
    );
  }
}

/** Creates an encounter on a map (copied into the first event, so later map edits never rewrite history). */
export async function createEncounter(
  pool: pg.Pool,
  input: { campaignId: string; userId: string; name: string; map: GridMap; mapId?: string },
): Promise<{ encounterId: string; result: SubmitResult }> {
  const encounterId = randomUUID();
  return tx(pool, async (c) => {
    await c.query(
      `insert into encounters (id, campaign_id, map_id, name, status, state, engine_version) values ($1, $2, $3, $4, 'new', $5, $6)`,
      [encounterId, input.campaignId, input.mapId ?? null, input.name, JSON.stringify(emptyEncounter(encounterId)), ENGINE_VERSION],
    );
    const result = await submitInTx(c, {
      encounterId,
      intentId: randomUUID(),
      userId: input.userId,
      intent: { type: 'encounter.create', name: input.name, map: input.map },
    });
    if (!result.ok) throw Object.assign(new Error(result.message), { code: result.code });
    return { encounterId, result };
  });
}

/** Events after `afterSeq` (and up to `toSeq`), for clients catching up after a reconnect. */
export async function readEvents(db: Db, encounterId: string, afterSeq: number, toSeq = Number.MAX_SAFE_INTEGER): Promise<StoredEvent[]> {
  const r = await db.query<{ seq: string; type: GameEvent['type']; payload: GameEvent }>(
    'select seq, type, payload from events where encounter_id = $1 and seq > $2 and seq <= $3 order by seq',
    [encounterId, afterSeq, toSeq],
  );
  return r.rows.map((x) => ({ seq: Number(x.seq), type: x.type, payload: x.payload }));
}

export async function loadEncounter(db: Db, encounterId: string): Promise<EncounterState | null> {
  const r = await db.query<{ state: EncounterState }>('select state from encounters where id = $1', [encounterId]);
  return r.rows[0]?.state ?? null;
}

/** Replays the log and compares with the stored snapshot. Use in tests and as an ops check. */
export async function verifyEncounter(db: Db, encounterId: string): Promise<{ ok: boolean; events: number }> {
  const events = await readEvents(db, encounterId, 0);
  const rebuilt = replay(encounterId, events.map((e) => e.payload));
  const stored = await loadEncounter(db, encounterId);
  return { ok: JSON.stringify(rebuilt) === JSON.stringify(stored) || deepEqual(rebuilt, stored), events: events.length };
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
