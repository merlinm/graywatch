import {
  applyCharacter,
  boardOf,
  cryptoRng,
  decideCharacter,
  decideScene,
  DEFAULT_RULES,
  deriveSheet,
  emptyCharacter,
  emptyScene,
  ENGINE_VERSION,
  monster,
  monsterInit,
  replayCharacter,
  replayScene,
  sceneCharacterIds,
  linkedCharacterIds,
  type CampaignContext,
  type CampaignRules,
  type CharacterEvent,
  type CharacterIntent,
  type CharacterState,
  type GridMap,
  type MapRef,
  type Rng,
  type Routed,
  type SceneIntent,
  type SceneLogEvent,
  type SceneState,
  type World,
} from '@graywatch/engine';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';

/** NOTIFY channel; payload is {streamType, streamId, fromSeq, toSeq}. Clients then read events by seq. */
export const EVENTS_CHANNEL = 'graywatch_events';

export type StreamType = 'scene' | 'character';
type AnyEvent = SceneLogEvent | CharacterEvent;

export interface StoredEvent<E = AnyEvent> {
  stream: StreamType;
  streamId: string;
  seq: number;
  /** Global position: orders events across all streams. */
  gpos: number;
  type: string;
  payload: E;
}

export type SubmitResult =
  | { ok: true; events: StoredEvent[]; replayed: boolean }
  | { ok: false; code: string; message: string; replayed: boolean };

interface BaseInput {
  /** Client-generated; resubmitting the same id returns the first outcome. */
  intentId: string;
  userId: string;
  /** Injected for tests; the server always uses crypto randomness. */
  rng?: Rng;
}
export interface SceneInput extends BaseInput {
  sceneId: string;
  intent: SceneIntent;
  /** Injected for tests; defaults to the clock. */
  now?: number;
}
export interface CharacterInput extends BaseInput {
  characterId: string;
  intent: CharacterIntent;
}

type Db = pg.Pool | pg.PoolClient;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const coded = (message: string, code: string) => Object.assign(new Error(message), { code });

/*
 * Runs fn in one transaction. A deadlock (two scenes linked by effects can
 * lock the same characters in different order, rarely) rolls back and runs
 * again: fn reads everything it uses inside the transaction, so a rerun is
 * safe.
 */
export async function tx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const out = await fn(client);
      await client.query('commit');
      return out;
    } catch (err) {
      await client.query('rollback').catch(() => {});
      if ((err as { code?: string }).code !== '40P01' || attempt >= 3) throw err;
    } finally {
      client.release();
    }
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
  const pick = <K extends keyof CampaignRules>(k: K): CampaignRules[K] => (s[k] ?? DEFAULT_RULES[k]) as CampaignRules[K];
  return {
    abilityMethods: pick('abilityMethods'),
    startingLevel: pick('startingLevel'),
    approvalRequired: pick('approvalRequired'),
    allowedSources: pick('allowedSources'),
    allowCustomBackground: pick('allowCustomBackground'),
    levelling: pick('levelling'),
    hpPerLevel: pick('hpPerLevel'),
    multiclassing: pick('multiclassing'),
    monsterHp: pick('monsterHp'),
    reactionTimeoutSec: 'reactionTimeoutSec' in s ? (s.reactionTimeoutSec ?? null) : DEFAULT_RULES.reactionTimeoutSec,
    saveRolls: pick('saveRolls'),
  };
}

/* ================================================================== */
/* The write path, shared by every stream:                            */
/*   lock rows → idempotency → decide → record intent → append events */
/*   (to every stream they belong to) → save snapshots → NOTIFY.      */
/* Row locks serialise intents per stream, so each seq is gap-free.   */
/* Lock order is always scene first, then characters by id, so two    */
/* intents can't deadlock.                                            */
/* ================================================================== */

interface Intended {
  intentId: string;
  userId: string;
  streamType: StreamType;
  streamId: string;
  intent: unknown;
}

/** If this intent id was seen before, the original outcome. */
async function priorOutcome(c: pg.PoolClient, x: Intended): Promise<SubmitResult | null> {
  const prior = (
    await c.query<{ stream_id: string; accepted: boolean; error_code: string | null; error_message: string | null; first_gpos: string | null; last_gpos: string | null }>(
      'select stream_id, accepted, error_code, error_message, first_gpos, last_gpos from intents where id = $1',
      [x.intentId],
    )
  ).rows[0];
  if (!prior) return null;
  if (prior.stream_id !== x.streamId) return { ok: false, code: 'invalid', message: 'intent id already used', replayed: true };
  if (!prior.accepted) return { ok: false, code: prior.error_code ?? 'invalid', message: prior.error_message ?? '', replayed: true };
  const events = prior.first_gpos === null ? [] : await eventsBetween(c, Number(prior.first_gpos), Number(prior.last_gpos));
  return { ok: true, events, replayed: true };
}

async function refuse(c: pg.PoolClient, x: Intended, code: string, message: string): Promise<SubmitResult> {
  await c.query(
    `insert into intents (id, stream_type, stream_id, actor_user_id, intent, accepted, error_code, error_message)
     values ($1, $2, $3, $4, $5, false, $6, $7)`,
    [x.intentId, x.streamType, x.streamId, x.userId, JSON.stringify(x.intent), code, message],
  );
  return { ok: false, code, message, replayed: false };
}

/**
 * Records the accepted intent and appends its events, each to its own
 * stream, numbering each stream on from `bases` (its current last seq).
 * One insert, in emission order, so global positions follow the order
 * things happened. Sends one NOTIFY per stream touched.
 */
async function commit(c: pg.PoolClient, x: Intended, routed: Routed[], bases: Map<string, number>): Promise<StoredEvent[]> {
  await c.query(
    `insert into intents (id, stream_type, stream_id, actor_user_id, intent, accepted) values ($1, $2, $3, $4, $5, true)`,
    [x.intentId, x.streamType, x.streamId, x.userId, JSON.stringify(x.intent)],
  );
  if (!routed.length) return [];
  const next = new Map(bases);
  const rows = routed.map((r) => {
    const key = `${r.stream}:${r.id}`;
    const seq = (next.get(key) ?? 0) + 1;
    next.set(key, seq);
    return { st: r.stream, sid: r.id, seq, p: r.event };
  });
  const inserted = (
    await c.query<{ gpos: string; stream_type: StreamType; stream_id: string; seq: string }>(
      `insert into events (stream_type, stream_id, seq, type, payload, intent_id, actor_user_id, engine_version)
       select x.e->>'st', (x.e->>'sid')::uuid, (x.e->>'seq')::bigint, x.e->'p'->>'type', x.e->'p', $2, $3, $4
         from jsonb_array_elements($1::jsonb) with ordinality as x(e, n)
        order by x.n
       returning gpos, stream_type, stream_id, seq`,
      [JSON.stringify(rows), x.intentId, x.userId, ENGINE_VERSION],
    )
  ).rows;
  const gposOf = new Map(inserted.map((r) => [`${r.stream_type}:${r.stream_id}:${r.seq}`, Number(r.gpos)]));
  const stored: StoredEvent[] = rows.map((r) => ({
    stream: r.st,
    streamId: r.sid,
    seq: r.seq,
    gpos: gposOf.get(`${r.st}:${r.sid}:${r.seq}`)!,
    type: r.p.type,
    payload: r.p,
  }));
  const gposes = stored.map((e) => e.gpos);
  await c.query('update intents set first_gpos = $2, last_gpos = $3 where id = $1', [x.intentId, Math.min(...gposes), Math.max(...gposes)]);
  for (const [key, last] of next) {
    const first = (bases.get(key) ?? 0) + 1;
    if (last < first) continue;
    const [streamType, streamId] = key.split(':') as [StreamType, string];
    await c.query('select pg_notify($1, $2)', [EVENTS_CHANNEL, JSON.stringify({ streamType, streamId, fromSeq: first, toSeq: last })]);
  }
  return stored;
}

/* ================================================================== */
/* Scenes                                                             */
/* ================================================================== */

export function submitSceneIntent(pool: pg.Pool, input: SceneInput): Promise<SubmitResult> {
  return tx(pool, (c) => sceneInTx(c, input));
}

async function sceneInTx(c: pg.PoolClient, input: SceneInput): Promise<SubmitResult> {
  const x: Intended = { intentId: input.intentId, userId: input.userId, streamType: 'scene', streamId: input.sceneId, intent: input.intent };
  if (!UUID.test(input.sceneId)) return { ok: false, code: 'not_found', message: 'no such scene', replayed: false };
  const row = (
    await c.query<{ campaign_id: string; state: SceneState; last_seq: string }>('select campaign_id, state, last_seq from scenes where id = $1 for update', [input.sceneId])
  ).rows[0];
  if (!row) return { ok: false, code: 'not_found', message: 'no such scene', replayed: false };

  const prior = await priorOutcome(c, x);
  if (prior) return prior;

  const role = await roleOf(c, row.campaign_id, input.userId);
  if (!role) return refuse(c, x, 'forbidden', 'not a member of this campaign');

  const chars = await lockCharacters(c, row.state, input.intent);
  const mapId = input.intent?.type === 'scene.create' ? input.intent.mapId : row.state.map.id;
  const map = typeof mapId === 'string' && UUID.test(mapId) ? await loadMap(c, mapId) : null;
  const world: World = { scene: row.state, characters: Object.fromEntries(chars.map((r) => [r.id, r.state])), map };

  let create: { campaignId: string; settings: { reactionTimeoutSec: number | null; saveRolls: CampaignRules['saveRolls'] }; clock: number } | undefined;
  if (input.intent?.type === 'scene.create') {
    const rules = (await campaignRules(c, row.campaign_id)) ?? DEFAULT_RULES;
    const clock = Number((await c.query<{ clock: string }>('select clock from campaigns where id = $1', [row.campaign_id])).rows[0]?.clock ?? 0);
    create = { campaignId: row.campaign_id, settings: { reactionTimeoutSec: rules.reactionTimeoutSec, saveRolls: rules.saveRolls }, clock };
  }

  const result = decideScene(world, input.intent, {
    actor: { userId: input.userId, role },
    rng: input.rng ?? cryptoRng,
    now: input.now ?? Date.now(),
    ...(create ? { create } : {}),
  });
  if (!result.ok) return refuse(c, x, result.error.code, result.error.message);

  const bases = new Map<string, number>([[`scene:${input.sceneId}`, Number(row.last_seq)]]);
  for (const r of chars) bases.set(`character:${r.id}`, Number(r.last_seq));
  const stored = await commit(c, x, result.events, bases);

  await saveScene(c, input.sceneId, result.world);
  /* The campaign's clock is the furthest any of its scenes has got to. */
  if (result.events.some((r) => r.event.type === 'time.advanced'))
    await c.query('update campaigns set clock = greatest(clock, $2) where id = $1', [row.campaign_id, result.world.scene.clock]);
  const touched = new Set(result.events.filter((r) => r.stream === 'character').map((r) => r.id));
  for (const id of touched) {
    const events = result.events.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
    await saveCharacter(c, id, result.world.characters[id]!, events);
  }
  return { ok: true, events: stored, replayed: false };
}

type CharRow = { id: string; state: CharacterState; last_seq: string };

/*
 * Loads and locks the characters an intent on this scene can touch: everyone
 * on it, a character being placed, and characters elsewhere linked to it by
 * an effect (linkedCharacterIds). The scene is already locked; characters
 * are locked after it, in id order. Links are found from a plain read first
 * and checked again under lock: one that appeared in between is locked too,
 * out of order, which can deadlock (tx retries).
 */
async function lockCharacters(c: pg.PoolClient, s: SceneState, intent: SceneIntent | undefined): Promise<CharRow[]> {
  const base = new Set(sceneCharacterIds(s));
  const placing = intent?.type === 'token.place' ? intent.characterId : undefined;
  if (typeof placing === 'string' && UUID.test(placing)) base.add(placing);

  const read = async (ids: string[], lock: boolean) =>
    ids.length
      ? (await c.query<CharRow>(`select id, state, last_seq from characters where id = any($1::uuid[]) order by id${lock ? ' for update' : ''}`, [ids])).rows
      : [];
  const closure = async (rows: CharRow[], lock: boolean) => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const tried = new Set(byId.keys());
    for (;;) {
      const states = Object.fromEntries([...byId].map(([id, r]) => [id, r.state]));
      const more = linkedCharacterIds(s, states).filter((id) => !tried.has(id) && UUID.test(id));
      if (!more.length) return [...byId.values()];
      for (const id of more) tried.add(id);
      for (const r of await read(more, lock)) byId.set(r.id, r);
    }
  };

  const guess = (await closure(await read([...base], false), false)).map((r) => r.id);
  const locked = await read([...new Set([...base, ...guess])].sort(), true);
  return (await closure(locked, true)).sort((a, b) => (a.id < b.id ? -1 : 1));
}

async function saveScene(c: pg.PoolClient, id: string, w: World) {
  const s = w.scene;
  await c.query(
    `update scenes set state = $2, last_seq = $3, status = $4, mode = $5, locked = $6, round = $7, name = $8, engine_version = $9, updated_at = now() where id = $1`,
    [id, JSON.stringify(s), s.version, s.status, s.mode, s.locked, s.combat?.round ?? 0, s.name || 'Scene', ENGINE_VERSION],
  );
  /* Small per scene, so rewrite it whole. */
  await c.query('delete from scene_tokens where scene_id = $1', [id]);
  const rows = Object.values(boardOf(w).creatures).map((x) => ({
    id: x.id,
    kind: x.kind,
    character_id: x.kind === 'character' ? x.id : null,
    name: x.name,
    x: x.pos.x,
    y: x.pos.y,
    side: x.side,
    hidden: x.hidden,
    hp: x.kind === 'monster' ? x.hp : null,
    max_hp: x.kind === 'monster' ? x.maxHp : null,
    initiative: x.initiative,
    in_combat: x.inCombat,
    is_dead: x.death.dead,
  }));
  if (rows.length)
    await c.query(
      `insert into scene_tokens (scene_id, id, kind, character_id, name, x, y, side, hidden, hp, max_hp, initiative, in_combat, is_dead)
       select $1, r.id, r.kind, r.character_id, r.name, r.x, r.y, r.side, r.hidden, r.hp, r.max_hp, r.initiative, r.in_combat, r.is_dead
         from jsonb_to_recordset($2::jsonb) as r(id text, kind text, character_id uuid, name text, x int, y int, side text, hidden boolean,
                                                  hp int, max_hp int, initiative int, in_combat boolean, is_dead boolean)`,
      [id, JSON.stringify(rows)],
    );
}

interface Placement {
  ref: string;
  id: string;
  x: number;
  y: number;
  name?: string;
  hidden?: boolean;
}

/* Map versions are immutable, so a small in-process cache is always correct. */
const mapCache = new Map<string, GridMap>();
const MAP_CACHE_SIZE = 32;

/** A map version by id (the id a scene's state and events carry). */
export async function loadMap(db: Db, id: string): Promise<GridMap | null> {
  const hit = mapCache.get(id);
  if (hit) {
    mapCache.delete(id);
    mapCache.set(id, hit); /* most recently used last */
    return hit;
  }
  const r = (await db.query<{ width: number; height: number; terrain: string }>('select width, height, terrain from map_versions where id = $1', [id])).rows[0];
  if (!r) return null;
  const map: GridMap = { id, width: r.width, height: r.height, terrain: r.terrain };
  mapCache.set(id, map);
  if (mapCache.size > MAP_CACHE_SIZE) mapCache.delete(mapCache.keys().next().value!);
  return map;
}

/**
 * Opens a scene: from a library setup (its map and monster placements), from
 * a library map, or from terrain given directly. The terrain is copied into
 * an immutable map version that the scene refers to, so editing the library
 * map later never rewrites a past scene. Each step goes through the engine
 * like any other intent; the GM places party characters afterwards with
 * `token.place`.
 */
export async function createScene(
  pool: pg.Pool,
  input: {
    campaignId: string;
    userId: string;
    name?: string;
    map?: Omit<GridMap, 'id'>;
    mapId?: string;
    setupId?: string;
    adventureId?: string;
    position?: number;
  },
): Promise<{ sceneId: string; map: MapRef }> {
  return tx(pool, async (c) => {
    let terrain = input.map ? { width: input.map.width, height: input.map.height, terrain: input.map.terrain } : null;
    let mapId = input.mapId ?? null;
    let name = input.name;
    let placements: Placement[] = [];
    if (input.setupId) {
      const st = (await c.query<{ name: string; placements: Placement[]; map_id: string }>('select name, placements, map_id from scene_setups where id = $1', [input.setupId])).rows[0];
      if (!st) throw coded('no such scene setup', 'not_found');
      placements = st.placements;
      mapId = st.map_id;
      name ??= st.name;
    }
    if (mapId) {
      const m = (await c.query<{ name: string; width: number; height: number; terrain: string }>('select name, width, height, terrain from maps where id = $1', [mapId])).rows[0];
      if (!m) throw coded('no such map', 'not_found');
      terrain = { width: m.width, height: m.height, terrain: m.terrain };
      name ??= m.name;
    }
    if (!terrain) throw coded('a scene needs a map', 'invalid');
    const versionId = randomUUID();
    await c.query('insert into map_versions (id, map_id, width, height, terrain) values ($1, $2, $3, $4, $5)', [versionId, mapId, terrain.width, terrain.height, terrain.terrain]);
    const sceneId = randomUUID();
    await c.query(
      `insert into scenes (id, campaign_id, adventure_id, position, name, map_id, map_version_id, setup_id, status, state, engine_version)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'new', $9, $10)`,
      [sceneId, input.campaignId, input.adventureId ?? null, input.position ?? null, name ?? 'Scene', mapId, versionId, input.setupId ?? null, JSON.stringify(emptyScene(sceneId)), ENGINE_VERSION],
    );
    const step = async (intent: SceneIntent) => {
      const r = await sceneInTx(c, { sceneId, intentId: randomUUID(), userId: input.userId, intent });
      if (!r.ok) throw coded(r.message, r.code);
    };
    await step({ type: 'scene.create', name: name ?? 'Scene', mapId: versionId });
    for (const p of placements) {
      const def = monster(p.ref);
      if (!def) throw coded(`unknown monster ${p.ref}`, 'invalid');
      await step({ type: 'token.place', monster: monsterInit(def, { id: p.id, ...(p.name ? { name: p.name } : {}) }), pos: { x: p.x, y: p.y }, hidden: p.hidden ?? false });
    }
    return { sceneId, map: { id: versionId, width: terrain.width, height: terrain.height } };
  });
}

/* ================================================================== */
/* Characters                                                         */
/* ================================================================== */

export function submitCharacterIntent(pool: pg.Pool, input: CharacterInput): Promise<SubmitResult> {
  return tx(pool, (c) => characterInTx(c, input));
}

async function characterInTx(c: pg.PoolClient, input: CharacterInput): Promise<SubmitResult> {
  const x: Intended = { intentId: input.intentId, userId: input.userId, streamType: 'character', streamId: input.characterId, intent: input.intent };
  if (!UUID.test(input.characterId)) return { ok: false, code: 'not_found', message: 'no such character', replayed: false };
  const row = (await c.query<{ state: CharacterState; last_seq: string }>('select state, last_seq from characters where id = $1 for update', [input.characterId])).rows[0];
  if (!row) return { ok: false, code: 'not_found', message: 'no such character', replayed: false };

  const prior = await priorOutcome(c, x);
  if (prior) return prior;

  /* The campaign context is looked up here, never taken from the client. */
  let campaign: CampaignContext | undefined;
  const campaignId = input.intent?.type === 'character.attach' ? input.intent.campaignId : row.state.campaign?.id;
  if (campaignId && typeof campaignId === 'string') {
    const rules = await campaignRules(c, campaignId);
    if (rules) campaign = { id: campaignId, rules, actorRole: await roleOf(c, campaignId, input.userId) };
  }
  const result = decideCharacter(row.state, input.intent, { actor: { userId: input.userId }, rng: input.rng ?? cryptoRng, ...(campaign ? { campaign } : {}) });
  if (!result.ok) return refuse(c, x, result.error.code, result.error.message);

  const routed: Routed[] = result.events.map((event) => ({ stream: 'character', id: input.characterId, event }));
  const stored = await commit(c, x, routed, new Map([[`character:${input.characterId}`, Number(row.last_seq)]]));
  await saveCharacter(c, input.characterId, result.state, result.events);
  return { ok: true, events: stored, replayed: false };
}

async function saveCharacter(c: pg.PoolClient, id: string, s: CharacterState, events: CharacterEvent[]) {
  const preview = s.status === 'draft' ? deriveSheet(s.build, { rolled: s.rolled }) : null;
  await c.query(
    `update characters set name = $2, status = $3, level = $4, build = $5, sheet = $6, preview = $7, state = $8,
            last_seq = $9, scene_id = $10, hp = $11, max_hp = $12, engine_version = $13, updated_at = now() where id = $1`,
    [
      id,
      s.sheet?.name ?? s.build.details.name ?? '',
      s.status,
      s.levels.length || 1,
      JSON.stringify(s.build),
      s.sheet ? JSON.stringify(s.sheet) : null,
      preview ? JSON.stringify({ sheet: preview.sheet, pending: preview.pending, errors: preview.errors, complete: preview.complete }) : null,
      JSON.stringify(s),
      s.version,
      s.sceneId,
      s.live?.hp ?? null,
      s.sheet?.maxHp ?? null,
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
    const r = await characterInTx(c, { characterId, intentId: randomUUID(), userId: input.userId, intent: { type: 'character.create', name: input.name } });
    if (!r.ok) throw coded(r.message, r.code);
    return { characterId };
  });
}

/* ================================================================== */
/* Reads and checks                                                   */
/* ================================================================== */

type EventRow = { stream_type: StreamType; stream_id: string; seq: string; gpos: string; type: string; payload: AnyEvent };
const toStored = (x: EventRow): StoredEvent => ({ stream: x.stream_type, streamId: x.stream_id, seq: Number(x.seq), gpos: Number(x.gpos), type: x.type, payload: x.payload });
const COLS = 'stream_type, stream_id, seq, gpos, type, payload';

async function eventsBetween(db: Db, firstGpos: number, lastGpos: number): Promise<StoredEvent[]> {
  const r = await db.query<EventRow>(`select ${COLS} from events where gpos between $1 and $2 order by gpos`, [firstGpos, lastGpos]);
  return r.rows.map(toStored);
}

/** A stream's events after `afterSeq` (up to `toSeq`), for clients catching up after a reconnect. */
export async function readEvents(db: Db, streamType: StreamType, streamId: string, afterSeq: number, toSeq = Number.MAX_SAFE_INTEGER): Promise<StoredEvent[]> {
  const r = await db.query<EventRow>(
    `select ${COLS} from events where stream_type = $1 and stream_id = $2 and seq > $3 and seq <= $4 order by seq`,
    [streamType, streamId, afterSeq, toSeq],
  );
  return r.rows.map(toStored);
}

export async function loadScene(db: Db, id: string): Promise<SceneState | null> {
  return (await db.query<{ state: SceneState }>('select state from scenes where id = $1', [id])).rows[0]?.state ?? null;
}

export async function loadCharacter(db: Db, id: string): Promise<CharacterState | null> {
  return (await db.query<{ state: CharacterState }>('select state from characters where id = $1', [id])).rows[0]?.state ?? null;
}

/** Replays a stream's log and compares it with the stored snapshot. Tests and ops checks. */
export async function verifyStream(db: Db, streamType: StreamType, id: string): Promise<{ ok: boolean; events: number }> {
  const events = await readEvents(db, streamType, id, 0);
  const rebuilt =
    streamType === 'scene'
      ? replayScene(id, events.map((e) => e.payload as SceneLogEvent))
      : replayCharacter(id, events.map((e) => e.payload as CharacterEvent));
  const stored = streamType === 'scene' ? await loadScene(db, id) : await loadCharacter(db, id);
  return { ok: deepEqual(rebuilt, stored), events: events.length };
}

/**
 * The scene and every character that has stood on it, as they were at global
 * position `gpos` (default: now). Each stream replays on its own up to that
 * point; the global order makes the cut consistent across them.
 */
export async function worldAt(db: Db, sceneId: string, gpos = Number.MAX_SAFE_INTEGER): Promise<World> {
  const sceneEvents = (
    await db.query<{ payload: SceneLogEvent }>(`select payload from events where stream_type = 'scene' and stream_id = $1 and gpos <= $2 order by seq`, [sceneId, gpos])
  ).rows.map((r) => r.payload);
  const charIds = new Set<string>();
  for (const e of sceneEvents) if (e.type === 'token.placed' && e.token.kind === 'character') charIds.add(e.token.id);
  const characters: Record<string, CharacterState> = {};
  for (const id of [...charIds].sort()) {
    const evs = (
      await db.query<{ payload: CharacterEvent }>(`select payload from events where stream_type = 'character' and stream_id = $1 and gpos <= $2 order by seq`, [id, gpos])
    ).rows.map((r) => r.payload);
    characters[id] = evs.reduce(applyCharacter, emptyCharacter(id));
  }
  const scene = replayScene(sceneId, sceneEvents);
  return { scene, characters, map: scene.map.id ? await loadMap(db, scene.map.id) : null };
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
