import {
  applyCharacter,
  characterCombatant,
  cryptoRng,
  decide,
  decideCharacter,
  DEFAULT_RULES,
  deriveSheet,
  emptyCharacter,
  emptyEncounter,
  ENGINE_VERSION,
  monster,
  monsterCombatant,
  replay,
  replayCharacter,
  type CampaignContext,
  type CampaignRules,
  type CharacterEvent,
  type CharacterIntent,
  type CharacterState,
  type EncounterState,
  type GameEvent,
  type GridMap,
  type Intent,
  type Rng,
} from '@lanternhold/engine';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';

/** NOTIFY channel; payload is {streamType, streamId, fromSeq, toSeq}. Clients then read events by seq. */
export const EVENTS_CHANNEL = 'lanternhold_events';

export type StreamType = 'encounter' | 'character';
type AnyEvent = GameEvent | CharacterEvent;

export interface StoredEvent<E = AnyEvent> {
  seq: number;
  type: string;
  payload: E;
}

export type SubmitResult<E = AnyEvent> =
  | { ok: true; events: StoredEvent<E>[]; version: number; replayed: boolean }
  | { ok: false; code: string; message: string; replayed: boolean };

interface BaseInput {
  /** Client-generated; resubmitting the same id returns the first outcome. */
  intentId: string;
  userId: string;
  /** Injected for tests; the server always uses crypto randomness. */
  rng?: Rng;
}
export interface EncounterInput extends BaseInput {
  encounterId: string;
  intent: Intent;
}
export interface CharacterInput extends BaseInput {
  characterId: string;
  intent: CharacterIntent;
}

type Db = pg.Pool | pg.PoolClient;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function tx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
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

export async function roleOf(db: Db, campaignId: string, userId: string): Promise<'gm' | 'player' | null> {
  if (!UUID.test(campaignId)) return null;
  const r = await db.query<{ role: 'gm' | 'player' }>('select role from campaign_members where campaign_id = $1 and user_id = $2', [campaignId, userId]);
  return r.rows[0]?.role ?? null;
}

export async function campaignRules(db: Db, campaignId: string): Promise<CampaignRules | null> {
  if (!UUID.test(campaignId)) return null;
  const r = await db.query<{ settings: Partial<CampaignRules> }>('select settings from campaigns where id = $1', [campaignId]);
  const s = r.rows[0]?.settings;
  if (!s) return null;
  return {
    abilityMethods: s.abilityMethods ?? DEFAULT_RULES.abilityMethods,
    startingLevel: s.startingLevel ?? DEFAULT_RULES.startingLevel,
    approvalRequired: s.approvalRequired ?? DEFAULT_RULES.approvalRequired,
    allowedSources: s.allowedSources ?? DEFAULT_RULES.allowedSources,
    allowCustomBackground: s.allowCustomBackground ?? DEFAULT_RULES.allowCustomBackground,
  };
}

/* ================================================================== */
/* The generic write path, shared by every stream:                    */
/*   lock the stream's row → idempotency → decide → append events →   */
/*   save snapshot + read models → record intent → NOTIFY.            */
/* The row lock serialises intents per stream, so seq is gap-free.    */
/* ================================================================== */

type Decision<S, E> = { ok: true; events: E[]; state: S } | { ok: false; error: { code: string; message: string } };

interface Stream<S, E, I> {
  type: StreamType;
  table: 'encounters' | 'characters';
  decide(c: pg.PoolClient, state: S, intent: I, input: BaseInput): Promise<Decision<S, E>>;
  save(c: pg.PoolClient, id: string, state: S, lastSeq: number, events: E[]): Promise<void>;
}

async function submitInTx<S, E extends { type: string }, I>(
  c: pg.PoolClient,
  stream: Stream<S, E, I>,
  streamId: string,
  intent: I,
  input: BaseInput,
): Promise<SubmitResult<E>> {
  if (!UUID.test(streamId)) return { ok: false, code: 'not_found', message: `no such ${stream.type}`, replayed: false };
  const row = (await c.query<{ state: S; last_seq: string }>(`select state, last_seq from ${stream.table} where id = $1 for update`, [streamId])).rows[0];
  if (!row) return { ok: false, code: 'not_found', message: `no such ${stream.type}`, replayed: false };

  const prior = (
    await c.query<{ stream_id: string; accepted: boolean; error_code: string | null; error_message: string | null; first_seq: string | null; last_seq: string | null }>(
      'select stream_id, accepted, error_code, error_message, first_seq, last_seq from intents where id = $1',
      [input.intentId],
    )
  ).rows[0];
  if (prior) {
    if (prior.stream_id !== streamId) return { ok: false, code: 'invalid', message: 'intent id already used', replayed: true };
    if (!prior.accepted) return { ok: false, code: prior.error_code ?? 'invalid', message: prior.error_message ?? '', replayed: true };
    const events = await readEvents<E>(c, stream.type, streamId, Number(prior.first_seq) - 1, Number(prior.last_seq));
    return { ok: true, events, version: Number(row.last_seq), replayed: true };
  }

  const record = (accepted: boolean, code: string | null, message: string | null, first: number | null, last: number | null) =>
    c.query(
      `insert into intents (id, stream_type, stream_id, actor_user_id, intent, accepted, error_code, error_message, first_seq, last_seq)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [input.intentId, stream.type, streamId, input.userId, JSON.stringify(intent), accepted, code, message, first, last],
    );

  const result = await stream.decide(c, row.state, intent, input);
  if (!result.ok) {
    await record(false, result.error.code, result.error.message, null, null);
    return { ok: false, code: result.error.code, message: result.error.message, replayed: false };
  }

  const base = Number(row.last_seq);
  const last = base + result.events.length;
  await record(true, null, null, base + 1, last);
  if (result.events.length) {
    await c.query(
      `insert into events (stream_type, stream_id, seq, type, payload, intent_id, actor_user_id, engine_version)
       select $1, $2, $7::bigint + x.n, x.e->>'type', x.e, $4, $5, $6
         from jsonb_array_elements($3::jsonb) with ordinality as x(e, n)`,
      [stream.type, streamId, JSON.stringify(result.events), input.intentId, input.userId, ENGINE_VERSION, base],
    );
  }
  await stream.save(c, streamId, result.state, last, result.events);
  if (result.events.length)
    await c.query('select pg_notify($1, $2)', [EVENTS_CHANNEL, JSON.stringify({ streamType: stream.type, streamId, fromSeq: base + 1, toSeq: last })]);

  return { ok: true, events: result.events.map((payload, i) => ({ seq: base + i + 1, type: payload.type, payload })), version: last, replayed: false };
}

/* ================================================================== */
/* Encounter stream                                                   */
/* ================================================================== */

const encounterStream: Stream<EncounterState, GameEvent, Intent> = {
  type: 'encounter',
  table: 'encounters',
  async decide(c, state, intent, input) {
    const campaignId = (await c.query<{ campaign_id: string }>('select campaign_id from encounters where id = $1', [state.id])).rows[0]!.campaign_id;
    const role = await roleOf(c, campaignId, input.userId);
    if (!role) return { ok: false, error: { code: 'forbidden', message: 'not a member of this campaign' } };
    return decide(state, intent, { actor: { userId: input.userId, role }, rng: input.rng ?? cryptoRng });
  },
  async save(c, id, s, lastSeq) {
    await c.query(
      `update encounters set state = $2, last_seq = $3, status = $4, round = $5, turn_index = $6, name = $7, engine_version = $8, updated_at = now() where id = $1`,
      [id, JSON.stringify(s), lastSeq, s.status, s.round, s.turnIndex, s.name || 'Encounter', ENGINE_VERSION],
    );
    // Small per encounter, so rewrite it whole.
    await c.query('delete from combatants where encounter_id = $1', [id]);
    const list = Object.values(s.combatants);
    if (list.length)
      await c.query(
        `insert into combatants (encounter_id, id, name, kind, source_ref, side, controller, x, y, size, ac, hp, max_hp, temp_hp, initiative, conditions, is_dead)
         select $1, c->>'id', c->>'name', c->>'kind', c->>'sourceRef', c->>'side', c->>'controller',
                (c->'pos'->>'x')::int, (c->'pos'->>'y')::int, (c->>'size')::int, (c->>'ac')::int, (c->>'hp')::int,
                (c->>'maxHp')::int, (c->>'tempHp')::int, (c->>'initiative')::int,
                array(select jsonb_array_elements_text(c->'conditions')),
                coalesce((c->'death'->>'dead')::boolean, false)
           from jsonb_array_elements($2::jsonb) as c`,
        [id, JSON.stringify(list)],
      );
  },
};

export function submitIntent(pool: pg.Pool, input: EncounterInput): Promise<SubmitResult<GameEvent>> {
  return tx(pool, (c) => submitInTx(c, encounterStream, input.encounterId, input.intent, input));
}

/** Creates an encounter on a map (copied into the first event, so later map edits never rewrite history). */
export async function createEncounter(
  pool: pg.Pool,
  input: { campaignId: string; userId: string; name: string; map: GridMap; sceneId?: string; templateId?: string },
): Promise<{ encounterId: string; result: SubmitResult<GameEvent> }> {
  return tx(pool, (c) => createEncounterInTx(c, input));
}

async function createEncounterInTx(c: pg.PoolClient, input: { campaignId: string; userId: string; name: string; map: GridMap; sceneId?: string; templateId?: string }) {
  const encounterId = randomUUID();
  await c.query(
    `insert into encounters (id, campaign_id, scene_id, template_id, name, status, state, engine_version) values ($1, $2, $3, $4, $5, 'new', $6, $7)`,
    [encounterId, input.campaignId, input.sceneId ?? null, input.templateId ?? null, input.name, JSON.stringify(emptyEncounter(encounterId)), ENGINE_VERSION],
  );
  const result = await submitInTx(c, encounterStream, encounterId, { type: 'encounter.create', name: input.name, map: input.map }, { intentId: randomUUID(), userId: input.userId });
  if (!result.ok) throw Object.assign(new Error(result.message), { code: result.code });
  return { encounterId, result };
}

interface Placement {
  ref: string;
  id: string;
  x: number;
  y: number;
  name?: string;
  hidden?: boolean;
}

/**
 * Plays a prepared encounter from the GM's library: copies the map, places
 * the monsters, and brings in party characters at their current HP.
 * Each step goes through the engine like any other intent.
 */
export async function runTemplate(
  pool: pg.Pool,
  input: { campaignId: string; userId: string; templateId: string; sceneId?: string; party: { characterId: string; x: number; y: number }[] },
): Promise<{ encounterId: string }> {
  return tx(pool, async (c) => {
    const t = (
      await c.query<{ name: string; placements: Placement[]; width: number; height: number; terrain: string; diagonal_rule: GridMap['diagonal'] }>(
        `select t.name, t.placements, m.width, m.height, m.terrain, m.diagonal_rule
           from encounter_templates t join maps m on m.id = t.map_id where t.id = $1`,
        [input.templateId],
      )
    ).rows[0];
    if (!t) throw Object.assign(new Error('no such encounter template'), { code: 'not_found' });
    const map: GridMap = { width: t.width, height: t.height, terrain: t.terrain, diagonal: t.diagonal_rule };
    const { encounterId } = await createEncounterInTx(c, { ...input, name: t.name, map });
    const add = async (intent: Intent) => {
      const r = await submitInTx(c, encounterStream, encounterId, intent, { intentId: randomUUID(), userId: input.userId });
      if (!r.ok) throw Object.assign(new Error(r.message), { code: r.code });
    };
    for (const p of t.placements) {
      const def = monster(p.ref);
      if (!def) throw Object.assign(new Error(`unknown monster ${p.ref}`), { code: 'invalid' });
      const m = monsterCombatant(def, { id: p.id, pos: { x: p.x, y: p.y }, ...(p.name ? { name: p.name } : {}) });
      await add({ type: 'combatant.add', combatant: { ...m, hidden: p.hidden ?? false } });
    }
    for (const member of input.party) {
      const ch = (
        await c.query<{ owner_id: string; state: CharacterState }>(
          `select ch.owner_id, ch.state from characters ch
             join campaign_characters cc on cc.character_id = ch.id and cc.status = 'approved'
            where ch.id = $1 and cc.campaign_id = $2`,
          [member.characterId, input.campaignId],
        )
      ).rows[0];
      if (!ch?.state.sheet) throw Object.assign(new Error('character is not approved in this campaign'), { code: 'invalid' });
      const combatant = characterCombatant(ch.state.sheet, {
        id: `pc-${member.characterId.slice(0, 8)}`,
        pos: { x: member.x, y: member.y },
        controller: ch.owner_id,
        characterId: member.characterId,
        hp: ch.state.live?.hp ?? ch.state.sheet.maxHp,
      });
      await add({ type: 'combatant.add', combatant });
    }
    return { encounterId };
  });
}

/* ================================================================== */
/* Character stream                                                   */
/* ================================================================== */

const characterStream: Stream<CharacterState, CharacterEvent, CharacterIntent> = {
  type: 'character',
  table: 'characters',
  async decide(c, state, intent, input) {
    // The campaign context is looked up here, never taken from the client.
    let campaign: CampaignContext | undefined;
    const campaignId = intent?.type === 'character.attach' ? intent.campaignId : state.campaign?.id;
    if (campaignId && typeof campaignId === 'string') {
      const rules = await campaignRules(c, campaignId);
      if (rules) campaign = { id: campaignId, rules, actorRole: await roleOf(c, campaignId, input.userId) };
    }
    return decideCharacter(state, intent, { actor: { userId: input.userId }, rng: input.rng ?? cryptoRng, ...(campaign ? { campaign } : {}) });
  },
  async save(c, id, s, lastSeq, events) {
    const preview = s.status === 'draft' ? deriveSheet(s.build, { rolled: s.rolled }) : null;
    await c.query(
      `update characters set name = $2, status = $3, level = $4, build = $5, sheet = $6, preview = $7, state = $8,
              last_seq = $9, engine_version = $10, updated_at = now() where id = $1`,
      [
        id,
        s.sheet?.name ?? s.build.details.name ?? '',
        s.status,
        s.sheet?.level ?? 1,
        JSON.stringify(s.build),
        s.sheet ? JSON.stringify(s.sheet) : null,
        preview ? JSON.stringify({ sheet: preview.sheet, pending: preview.pending, errors: preview.errors, complete: preview.complete }) : null,
        JSON.stringify(s),
        lastSeq,
        ENGINE_VERSION,
      ],
    );
    for (const e of events) {
      if (e.type === 'character.attached')
        await c.query(`insert into campaign_characters (campaign_id, character_id, status) values ($1, $2, $3)`, [e.campaignId, id, e.status]);
      if (e.type === 'character.approved')
        await c.query(`update campaign_characters set status = 'approved' where character_id = $1 and campaign_id = $2 and status = 'pending'`, [id, e.campaignId]);
      if (e.type === 'character.detached')
        await c.query(`update campaign_characters set status = 'left', left_at = now() where character_id = $1 and status in ('pending', 'approved')`, [id]);
    }
  },
};

export function submitCharacterIntent(pool: pg.Pool, input: CharacterInput): Promise<SubmitResult<CharacterEvent>> {
  return tx(pool, (c) => submitInTx(c, characterStream, input.characterId, input.intent, input));
}

export async function createCharacter(pool: pg.Pool, input: { userId: string; name: string }): Promise<{ characterId: string }> {
  const characterId = randomUUID();
  return tx(pool, async (c) => {
    await c.query(`insert into characters (id, owner_id, status, build, state, engine_version) values ($1, $2, 'new', '{}', $3, $4)`, [
      characterId,
      input.userId,
      JSON.stringify(emptyCharacter(characterId)),
      ENGINE_VERSION,
    ]);
    const r = await submitInTx(c, characterStream, characterId, { type: 'character.create', name: input.name }, { intentId: randomUUID(), userId: input.userId });
    if (!r.ok) throw Object.assign(new Error(r.message), { code: r.code });
    return { characterId };
  });
}

/* ================================================================== */
/* Reads and checks                                                   */
/* ================================================================== */

/** Events after `afterSeq` (up to `toSeq`), for clients catching up after a reconnect. */
export async function readEvents<E = AnyEvent>(db: Db, streamType: StreamType, streamId: string, afterSeq: number, toSeq = Number.MAX_SAFE_INTEGER): Promise<StoredEvent<E>[]> {
  const r = await db.query<{ seq: string; type: string; payload: E }>(
    'select seq, type, payload from events where stream_type = $1 and stream_id = $2 and seq > $3 and seq <= $4 order by seq',
    [streamType, streamId, afterSeq, toSeq],
  );
  return r.rows.map((x) => ({ seq: Number(x.seq), type: x.type, payload: x.payload }));
}

export async function loadEncounter(db: Db, id: string): Promise<EncounterState | null> {
  return (await db.query<{ state: EncounterState }>('select state from encounters where id = $1', [id])).rows[0]?.state ?? null;
}

export async function loadCharacter(db: Db, id: string): Promise<CharacterState | null> {
  return (await db.query<{ state: CharacterState }>('select state from characters where id = $1', [id])).rows[0]?.state ?? null;
}

/** Replays a stream's log and compares it with the stored snapshot. Tests and ops checks. */
export async function verifyStream(db: Db, streamType: StreamType, id: string): Promise<{ ok: boolean; events: number }> {
  const events = await readEvents(db, streamType, id, 0);
  const rebuilt =
    streamType === 'encounter'
      ? replay(id, events.map((e) => e.payload as GameEvent))
      : replayCharacter(id, events.map((e) => e.payload as CharacterEvent));
  const stored = streamType === 'encounter' ? await loadEncounter(db, id) : await loadCharacter(db, id);
  return { ok: deepEqual(rebuilt, stored), events: events.length };
}

export const verifyEncounter = (db: Db, id: string) => verifyStream(db, 'encounter', id);

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

// Re-exported so callers can apply character events client-side.
export { applyCharacter };
