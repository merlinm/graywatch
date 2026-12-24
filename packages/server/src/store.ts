/*
 * The event store: runs engine commands against Postgres.
 *
 * Every write goes through the gw.* functions in migrations/001_init.sql;
 * this file locks, asks the engine to decide, and hands the outcome to
 * them. Reads are plain queries.
 *
 * Keys are the schema's numbers. The engine names things with strings: a
 * character by its id ('41'), a scene by '<campaign_id>.<scene_id>', a map
 * version by '<account_id>.<map_id>.<version>', an account by its id.
 */

import { ownClassDef } from './classes';
import { packScene, sceneHead, unpackScene } from './packScene';
import { stage } from './timing';
import {
  applyCharacter,
  boardOf,
  cryptoRng,
  decideCharacter,
  decideScene,
  DEFAULT_RULES,
  DEFAULT_ROLL_PREFS,
  campaignRollsOf,
  freeFeatLevels,
  rollPrefsOf,
  type CampaignRolls,
  type RollPrefs,
  type SceneSettings,
  deriveSheet,
  emptyCharacter,
  emptyScene,
  ENGINE_VERSION,
  linkedCharacterIds,
  monster,
  monsterInit,
  replayCharacter,
  replayScene,
  sceneCharacterIds,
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
import pg from 'pg';

/* BIGINT keys and positions stay well inside 2^53, so read them as numbers. */
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

/** NOTIFY channel; payload is {stream, streamId, fromSeq, toSeq}. Clients then read events by seq. */
export const EVENTS_CHANNEL = 'graywatch_events';

export type StreamType = 'scene' | 'character';
type AnyEvent = SceneLogEvent | CharacterEvent;

/** A stream by its keys. */
export type StreamKey = { stream: 'scene'; campaignId: number; sceneId: number } | { stream: 'character'; characterId: number };

export interface StoredEvent<E = AnyEvent> {
  stream: StreamType;
  /** The engine's name for the stream: '3.2' for a scene, '41' for a character. */
  streamId: string;
  seq: number;
  /** Global position: orders events across all streams. */
  gpos: number;
  type: string;
  payload: E;
}

export type SubmitResult =
  | {
      ok: true;
      events: StoredEvent[];
      replayed: boolean;
      /** The scene as the intent left it, with its characters and the actor's role: when it was judged on a held copy. */
      /** The character as a character's intent left it, so its page needn't ask again. */
      character?: CharacterState;
      view?: { scene: SceneState; characters: Record<string, CharacterState>; role: 'gm' | 'player' };
    }
  | { ok: false; code: string; message: string; replayed: boolean };

/**
 * Who is asking, and the intent's number: a client numbers its intents 1, 2,
 * 3... within its session, and resubmitting the same number returns the
 * first outcome.
 */
export interface Actor {
  accountId: number;
  sessionId: number;
  intentNo: number;
}
export interface SceneInput extends Actor {
  campaignId: number;
  sceneId: number;
  intent: SceneIntent;
  /** Injected for tests; the server always uses crypto randomness. */
  rng?: Rng;
  /** Injected for tests; defaults to the clock. */
  now?: number;
  /**
   * Hold players to the map the GM has open, and to none while the campaign
   * is closed (the gateway's rule), checked as the scene is locked; a breach
   * throws SceneDenied.
   */
  gate?: boolean;
  /** Server only, never from a request: act with the GM's authority (a character leaving its campaign leaves its map). */
  asGm?: boolean;
}

/** A gated intent (SceneInput.gate) from someone who may not act on that scene now. */
export class SceneDenied extends Error {
  constructor(
    readonly status: 403 | 404,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export interface CharacterInput extends Actor {
  characterId: number;
  intent: CharacterIntent;
  rng?: Rng;
}

export type Db = pg.Pool | pg.PoolClient;
const coded = (message: string, code: string) => Object.assign(new Error(message), { code });
const isKey = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;
/** A character id as the engine writes it ('41'), as a key, or null. */
const charKey = (s: unknown): number | null => (typeof s === 'string' && /^[1-9]\d{0,15}$/.test(s) ? Number(s) : null);

export const sceneName = (campaignId: number, sceneId: number) => `${campaignId}.${sceneId}`;
const mapName = (accountId: number, mapId: number, version: number) => `${accountId}.${mapId}.${version}`;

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
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      if ((err as { code?: string }).code !== '40P01' || attempt >= 3) throw err;
    } finally {
      client.release();
    }
  }
}

/* ================================================================== */
/* Accounts, sessions, campaigns                                      */
/* ================================================================== */

export async function createAccount(db: Db, displayName: string): Promise<number> {
  return (await db.query<{ a: number }>('SELECT gw.account_create($1) AS a', [displayName])).rows[0]!.a;
}

/** A new session for an account, numbering its intents from 1. A sign-in gives its token's hash. */
/** The account takes a new name; false if another account has it (letter case aside). */
export async function renameAccount(db: Db, accountId: number, name: string): Promise<boolean> {
  return (await db.query<{ ok: boolean }>('SELECT gw.account_rename($1, $2) AS ok', [accountId, name])).rows[0]!.ok;
}

/* Which dice the account sees roll on the map: none, its own, or everyone's. */
export type DiceRolls = 'none' | 'mine' | 'players' | 'everything';
export async function setDiceRolls(db: Db, accountId: number, diceRolls: DiceRolls): Promise<void> {
  await db.query('SELECT gw.account_set_dice_rolls($1, $2)', [accountId, diceRolls]);
}

/* Where the account sees damage and healing numbers: on the map, or (in a fight) on the turn order. */
export async function setShowWelcome(db: Db, accountId: number, show: boolean): Promise<void> {
  await db.query('SELECT gw.account_set_show_welcome($1, $2)', [accountId, show]);
}

export type NumbersAt = 'map' | 'initiative';
export async function setNumbersAt(db: Db, accountId: number, numbersAt: NumbersAt): Promise<void> {
  await db.query('SELECT gw.account_set_numbers_at($1, $2)', [accountId, numbersAt]);
}

export async function openSession(db: Db, accountId: number, tokenHash: Buffer | null = null): Promise<number> {
  return (await db.query<{ s: number }>('SELECT gw.session_open($1, $2) AS s', [accountId, tokenHash])).rows[0]!.s;
}

/** The account a sign-in token's hash belongs to, while it lasts. */
export async function sessionAccount(db: Db, tokenHash: Buffer): Promise<number | null> {
  return (await db.query<{ a: number | null }>('SELECT gw.session_account($1) AS a', [tokenHash])).rows[0]?.a ?? null;
}

export async function endSession(db: Db, tokenHash: Buffer): Promise<void> {
  await db.query('SELECT gw.session_end($1)', [tokenHash]);
}

/** The number a session's next intent should use. */
export async function nextIntentNo(db: Db, accountId: number, sessionId: number): Promise<number> {
  return (await db.query<{ n: number }>('SELECT gw.session_next_intent($1, $2) AS n', [accountId, sessionId])).rows[0]!.n;
}

/** A campaign with its maker as GM. */
export async function createCampaign(db: Db, accountId: number, name: string, ruleset?: 'talents'): Promise<number> {
  return (await db.query<{ c: number }>('SELECT gw.campaign_create($1, $2, $3) AS c', [accountId, name, ruleset ?? null])).rows[0]!.c;
}

export async function joinCampaign(db: Db, campaignId: number, accountId: number, role: 'gm' | 'player'): Promise<void> {
  await db.query('SELECT gw.campaign_join($1, $2, $3)', [campaignId, accountId, role]);
}

export async function roleOf(db: Db, campaignId: number, accountId: number): Promise<'gm' | 'player' | null> {
  if (!isKey(campaignId)) return null;
  return (await db.query<{ r: 'gm' | 'player' | null }>('SELECT gw.member_role($1, $2) AS r', [campaignId, accountId])).rows[0]?.r ?? null;
}

export async function campaignRules(db: Db, campaignId: number): Promise<CampaignRules | null> {
  if (!isKey(campaignId)) return null;
  const r = await db.query<{ settings: Partial<CampaignRules> }>('SELECT settings FROM gw.campaign WHERE campaign_id = $1', [campaignId]);
  const s = r.rows[0]?.settings;
  return s ? rulesOf(s) : null;
}

/** A campaign's rules from its stored settings, the defaults filling what is not set. */
function rulesOf(s: Partial<CampaignRules>): CampaignRules {
  const pick = <K extends keyof CampaignRules>(k: K): CampaignRules[K] => (s[k] ?? DEFAULT_RULES[k]) as CampaignRules[K];
  return {
    ...(s.ruleset === 'talents' ? { ruleset: s.ruleset } : {}),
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
    rolls: campaignRollsOf(s.rolls ?? {}) ?? DEFAULT_RULES.rolls,
    manualRolls: s.manualRolls !== false,
    freeFeats: freeFeatLevels(s.freeFeats) ?? DEFAULT_RULES.freeFeats,
  };
}

/*
 * The GM's free feat levels. Each character in the campaign takes them on,
 * as an intent of the GM's; one that has them already refuses ("nothing changes").
 */
export async function setFreeFeats(pool: pg.Pool, accountId: number, campaignId: number, levels: number[]): Promise<void> {
  const ids = (await pool.query<{ character_id: number }>('SELECT * FROM gw.campaign_free_feats_set($1, $2)', [campaignId, JSON.stringify(levels)])).rows;
  if (!ids.length) return;
  const sessionId = await openSession(pool, accountId);
  let intentNo = 0;
  for (const r of ids)
    await submitCharacterIntent(pool, {
      accountId,
      sessionId,
      intentNo: ++intentNo,
      characterId: Number(r.character_id),
      intent: { type: 'character.syncCampaign' },
    });
}

/*
 * Who rolls: an account's own choices, or a campaign's say (the GM's).
 * Each scene keeps its copy, so each open scene where the change counts
 * hears of it, as an intent of the account that made it.
 */
export async function setRollPrefs(pool: pg.Pool, accountId: number, prefs: RollPrefs): Promise<void> {
  const scenes = (
    await pool.query<{ campaign_id: number; scene_id: number }>('SELECT * FROM gw.account_set_roll_prefs($1, $2)', [accountId, JSON.stringify(prefs)])
  ).rows;
  await tellScenes(pool, accountId, scenes, { type: 'rolls.mine', rolls: prefs });
}

export async function setCampaignRolls(pool: pg.Pool, accountId: number, campaignId: number, rolls: CampaignRolls, manual: boolean): Promise<void> {
  const scenes = (
    await pool.query<{ campaign_id: number; scene_id: number }>('SELECT $1::BIGINT AS campaign_id, scene_id FROM gw.campaign_rolls_set($1, $2, $3)', [
      campaignId,
      JSON.stringify(rolls),
      manual,
    ])
  ).rows;
  await tellScenes(pool, accountId, scenes, { type: 'scene.rolls', rolls, manual });
}

async function tellScenes(pool: pg.Pool, accountId: number, scenes: { campaign_id: number; scene_id: number }[], intent: SceneIntent): Promise<void> {
  if (!scenes.length) return;
  const sessionId = await openSession(pool, accountId);
  let intentNo = 0;
  /* A scene that already has it refuses ("nothing changes"): nothing to do there. */
  for (const r of scenes)
    await submitSceneIntent(pool, { accountId, sessionId, intentNo: ++intentNo, campaignId: Number(r.campaign_id), sceneId: Number(r.scene_id), intent });
}

/** An account's own roll choices, every kind filled in. */
export async function rollPrefsFor(db: Db, accountId: number): Promise<RollPrefs> {
  const v = (await db.query<{ roll_prefs: unknown }>('SELECT roll_prefs FROM gw.account WHERE account_id = $1', [accountId])).rows[0]?.roll_prefs;
  return rollPrefsOf(v ?? {}) ?? { ...DEFAULT_ROLL_PREFS };
}

/* ================================================================== */
/* The write path, shared by every stream (see gw.intent_commit):     */
/*   lock rows -> earlier outcome? -> decide -> record the intent and */
/*   append its events -> save snapshots.                             */
/* ================================================================== */

/** Where an intent goes: a scene or a character. */
type Target = { campaignId: number; sceneId: number; characterId: null } | { campaignId: null; sceneId: null; characterId: number };

interface Intended extends Actor {
  step: number;
  target: Target;
  intent: unknown;
}

const keyArgs = (x: Intended) => [x.accountId, x.sessionId, x.intentNo, x.step];
const targetArgs = (x: Intended) => [x.target.campaignId, x.target.sceneId, x.target.characterId];

type PriorRow = {
  accepted: boolean;
  error_code: string | null;
  error_message: string | null;
  campaign_id: number | null;
  scene_id: number | null;
  character_id: number | null;
  events: StoredEvent[];
};

async function priorRow(c: pg.PoolClient, x: Actor, step: number): Promise<PriorRow | null> {
  return (await c.query<PriorRow>('SELECT * FROM gw.intent_prior($1, $2, $3, $4)', [x.accountId, x.sessionId, x.intentNo, step])).rows[0] ?? null;
}

/** If this intent was seen before, the original outcome. */
async function priorOutcome(c: pg.PoolClient, x: Intended): Promise<SubmitResult | null> {
  return outcomeOf(await priorRow(c, x, x.step), x);
}

/** The outcome of an intent seen before (its gw.intent_prior row), for this one; null if it is new. */
function outcomeOf(p: PriorRow | null, x: Intended): SubmitResult | null {
  if (!p) return null;
  const same = p.campaign_id === x.target.campaignId && p.scene_id === x.target.sceneId && p.character_id === x.target.characterId;
  if (!same) return { ok: false, code: 'invalid', message: 'that intent number was used for something else', replayed: true };
  if (!p.accepted) return { ok: false, code: p.error_code ?? 'invalid', message: p.error_message ?? '', replayed: true };
  return { ok: true, events: p.events, replayed: true };
}

async function refuse(c: Db, x: Intended, code: string, message: string): Promise<SubmitResult> {
  await c.query('SELECT gw.intent_refuse($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [...keyArgs(x), ...targetArgs(x), JSON.stringify(x.intent), code, message]);
  return { ok: false, code, message, replayed: false };
}

/** Records the accepted intent and appends its events, each to its own stream, in order. */
async function commit(c: pg.PoolClient, x: Intended, routed: Routed[]): Promise<StoredEvent[]> {
  const rows = (
    await c.query<StoredRow>('SELECT * FROM gw.intent_commit($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
      ...keyArgs(x),
      ...targetArgs(x),
      JSON.stringify(x.intent),
      JSON.stringify(routedRows(routed)),
      ENGINE_VERSION,
    ])
  ).rows;
  return rows.map(storedOf);
}

type StoredRow = { stream: StreamType; stream_id: string; seq: number; gpos: number; event_type: string; payload: AnyEvent };
const storedOf = (r: StoredRow): StoredEvent => ({ stream: r.stream, streamId: r.stream_id, seq: r.seq, gpos: r.gpos, type: r.event_type, payload: r.payload });

/** Events as gw.intent_commit takes them: each with its character, if it is a character's. */
function routedRows(routed: Routed[]) {
  return routed.map((r) => {
    if (r.stream === 'scene') return { payload: r.event };
    const id = charKey(r.id);
    if (id === null) throw new Error(`no such character ${r.id}`);
    return { character_id: id, payload: r.event };
  });
}

/* ================================================================== */
/* Scenes                                                             */
/* ================================================================== */

/*
 * Scenes held in memory. An intent on a scene is judged against the copy
 * held here and applied in one round trip (gw.scene_apply), which checks
 * under lock that the copy is still the database's; a stale copy (another
 * server, or an intent that took the transaction path) is read again and
 * the intent judged anew. The copy is only ever a guess: the database
 * decides.
 */
interface Snapshot<T> {
  state: T;
  seq: number;
  /** The row's birth (gw.born): a scene or character made again under the same id is another. */
  born: number;
}
interface Held {
  scene: Snapshot<SceneState>;
  characters: Record<string, Snapshot<CharacterState>>;
  /** Roles of the accounts that have acted here, as last read. */
  roles: Map<number, 'gm' | 'player' | null>;
}
const held = new Map<string, Held>();
const HELD_SIZE = 64;

/** Reads a scene to hold (gw.scene_world), with the characters its effects link to; null when it has no snapshot yet. */
async function hold(db: Db, campaignId: number, sceneId: number, accountId: number): Promise<Held | null> {
  const name = sceneName(campaignId, sceneId);
  /* Others' roles as last read: each intent's own is checked by gw.scene_apply. */
  const roles = held.get(name)?.roles ?? new Map<number, 'gm' | 'player' | null>();
  held.delete(name);
  const w = (
    await db.query<{
      w: {
        role: 'gm' | 'player' | null;
        state: SceneState | null;
        fog: unknown;
        seq: number;
        born: number;
        characters: Record<string, Snapshot<CharacterState>>;
      } | null;
    }>('SELECT gw.scene_world($1, $2, $3) AS w', [campaignId, sceneId, accountId])
  ).rows[0]?.w;
  if (!w?.state) return null;
  w.state = unpackScene(w.state, w.fog);
  const characters = w.characters;
  for (const tried = new Set(Object.keys(characters)); ;) {
    const states = Object.fromEntries(Object.entries(characters).map(([id, c]) => [id, c.state]));
    const more = linkedCharacterIds(w.state, states).filter((id) => charKey(id) !== null && !tried.has(id));
    if (!more.length) break;
    for (const id of more) tried.add(id);
    const found = (await db.query<{ c: Record<string, Snapshot<CharacterState>> }>('SELECT gw.character_snapshots($1) AS c', [more.map(Number)])).rows[0]!.c;
    Object.assign(characters, found);
  }
  const h: Held = { scene: { state: w.state, seq: w.seq, born: w.born }, characters, roles: roles.set(accountId, w.role) };
  held.set(name, h);
  if (held.size > HELD_SIZE) held.delete(held.keys().next().value!);
  return h;
}

/** The characters an intent on a held scene can touch (see lockCharacters): those on it and those linked to it. */
function heldCharacters(h: Held): Record<string, CharacterState> {
  const out: Record<string, CharacterState> = {};
  const add = (ids: string[]) => {
    let more = false;
    for (const id of ids) if (!out[id] && h.characters[id]) ((out[id] = h.characters[id]!.state), (more = true));
    return more;
  };
  add(sceneCharacterIds(h.scene.state));
  while (add(linkedCharacterIds(h.scene.state, out)));
  return out;
}

type Applied =
  | { outcome: 'denied'; status: 403 | 404; code: string; message: string }
  | { outcome: 'prior'; prior: PriorRow }
  | { outcome: 'stale' }
  | { outcome: 'refused' }
  | { outcome: 'committed'; events: StoredEvent[] };

/**
 * An intent on a scene in one round trip, judged on the held copy; null
 * when it needs the transaction path (opening a scene, placing a character,
 * handing a token to a player: each reads more than the scene) or the copy
 * kept going stale.
 */
async function submitHeld(pool: pg.Pool, input: SceneInput): Promise<SubmitResult | null> {
  const { campaignId, sceneId, accountId, intent } = input;
  if (!isKey(campaignId) || !isKey(sceneId) || !isKey(input.intentNo)) return null;
  if (intent?.type === 'scene.create' || intent?.type === 'token.place') return null;
  if (intent?.type === 'gm.set' && typeof intent.set?.controller === 'string') return null;
  const name = sceneName(campaignId, sceneId);
  const x: Intended = { ...input, step: 0, target: { campaignId, sceneId, characterId: null } };

  let reread = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    let h = held.get(name);
    if (!h || reread || !h.roles.has(accountId)) h = (await hold(pool, campaignId, sceneId, accountId)) ?? undefined;
    if (!h) return null;
    held.delete(name);
    held.set(name, h); /* most recently used last */
    const role = h.roles.get(accountId) ?? null;

    /* Judged on a copy: the engine may change what it is given, and the held copy must stay as the database has it. */
    let since = performance.now();
    const chars = heldCharacters(h);
    const world: World = {
      scene: structuredClone(h.scene.state),
      characters: structuredClone(chars),
      map: h.scene.state.map.id ? await loadMap(pool, h.scene.state.map.id) : null,
    };
    stage('copy', since);
    const base = {
      account_id: accountId,
      session_id: input.sessionId,
      intent_no: input.intentNo,
      campaign_id: campaignId,
      scene_id: sceneId,
      intent,
      gate: input.gate === true,
      role,
      seq: h.scene.seq,
      born: h.scene.born,
      held: Object.fromEntries(Object.keys(chars).map((id) => [id, { seq: h!.characters[id]!.seq, born: h!.characters[id]!.born }])),
    };
    since = performance.now();
    const result = role
      ? decideScene(world, intent, { actor: { userId: String(accountId), role }, rng: input.rng ?? cryptoRng, now: input.now ?? Date.now() })
      : ({ ok: false, error: { code: 'forbidden', message: 'not a member of this campaign' } } as const);
    stage('rules', since);
    since = performance.now();
    let a: object;
    if (!result.ok) a = { ...base, refuse: { code: result.error.code, message: result.error.message } };
    else {
      for (const r of result.events) if (r.stream === 'scene' && r.id !== name) throw new Error(`event for scene ${r.id} from scene ${name}`);
      const touched = new Set(result.events.filter((r) => r.stream === 'character').map((r) => r.id));
      a = {
        ...base,
        events: routedRows(result.events),
        engine_version: ENGINE_VERSION,
        head: sceneHead(result.world.scene, result.events),
        tokens: tokenRows(result.world),
        characters: [...touched].map((id) => {
          const state = result.world.characters[id]!;
          const events = result.events.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
          return { id: Number(id), state, preview: previewOf(state), events };
        }),
      };
    }

    const sent = JSON.stringify(a);
    /* The state apart, as json: the database stores it as it comes, never parsing it. */
    const state = result.ok ? JSON.stringify(packScene(result.world.scene)) : null;
    stage('pack', since);
    let r: Applied;
    try {
      r = (await pool.query<{ r: Applied }>('SELECT gw.scene_apply($1, $2) AS r', [sent, state])).rows[0]!.r;
    } catch (err) {
      /* Locked against another server's intent in the other order (rare): try again. */
      if ((err as { code?: string }).code === '40P01') {
        reread = true;
        continue;
      }
      throw err;
    }
    switch (r.outcome) {
      case 'denied':
        throw new SceneDenied(r.status, r.code, r.message);
      case 'prior':
        return outcomeOf(r.prior, x);
      case 'stale':
        reread = true;
        continue;
      case 'refused':
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message, replayed: false };
        throw new Error('refused without a refusal');
      case 'committed': {
        if (!result.ok) throw new Error('committed without events');
        h.scene = { state: result.world.scene, seq: result.world.scene.version, born: h.scene.born };
        for (const e of r.events) {
          if (e.stream !== 'character') continue;
          const was = h.characters[e.streamId]!;
          const state = result.world.characters[e.streamId]!;
          h.characters[e.streamId] = { state, seq: state.version, born: was.born };
        }
        return { ok: true, events: r.events, replayed: false, view: { scene: h.scene.state, characters: heldCharacters(h), role: role! } };
      }
    }
  }
  return null;
}

/* A scene's intents in this process, one after another: each judged on the copy the one before it left. */
const queues = new Map<string, Promise<unknown>>();

export async function submitSceneIntent(pool: pg.Pool, input: SceneInput): Promise<SubmitResult> {
  const key = sceneName(input.campaignId, input.sceneId);
  const before = queues.get(key) ?? Promise.resolve();
  const mine = before.then(() => submitQueued(pool, input));
  const tail = mine.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => queues.get(key) === tail && queues.delete(key));
  return mine;
}

async function submitQueued(pool: pg.Pool, input: SceneInput): Promise<SubmitResult> {
  const quick = await submitHeld(pool, input);
  if (quick) return quick;
  /* The transaction path changes the scene's sequence number: a held copy is read again before its next use. */
  held.delete(sceneName(input.campaignId, input.sceneId));
  try {
    return await tx(pool, async (c) => {
      const from = await placedElsewhere(c, input);
      if (!from) return sceneInTx(c, input, 0);
      /* The GM places here a character on another of the campaign's maps: it leaves that map first (step 1), then comes here (step 0), as one. */
      const left = await sceneInTx(c, { ...input, sceneId: from.sceneId, intent: { type: 'token.remove', tokenId: from.tokenId } }, 1);
      if (!left.ok) throw new Unplaced(left);
      const placed = await sceneInTx(c, input, 0);
      if (!placed.ok) throw new Unplaced(placed);
      return { ok: true, events: [...left.events, ...placed.events], replayed: false };
    });
  } catch (err) {
    if (!(err instanceof Unplaced)) throw err;
    /* Neither step stands: the character stays where it was, and the intent is refused here. */
    const r = err.result as Extract<SubmitResult, { ok: false }>;
    return tx(pool, async (c) => {
      const x: Intended = { ...input, step: 0, target: { campaignId: input.campaignId, sceneId: input.sceneId, characterId: null } };
      return (await priorOutcome(c, x)) ?? refuse(c, x, r.code, r.message);
    });
  }
}

/** A refused step of a move between maps, thrown to roll the other step back. */
class Unplaced extends Error {
  constructor(readonly result: SubmitResult) {
    super('unplaced');
  }
}

/**
 * The scene of this campaign a character is on, when the GM places it on
 * another one; null for anything else (and for a replay: by then it is here).
 */
async function placedElsewhere(c: pg.PoolClient, input: SceneInput): Promise<{ sceneId: number; tokenId: string } | null> {
  if (input.intent?.type !== 'token.place' || !isKey(input.campaignId) || !isKey(input.sceneId) || !isKey(input.intentNo)) return null;
  const id = charKey(input.intent.characterId);
  if (id === null) return null;
  if ((await roleOf(c, input.campaignId, input.accountId)) !== 'gm') return null;
  const on = (await c.query<{ scene: string | null }>("SELECT state->>'sceneId' AS scene FROM gw.character WHERE character_id = $1", [id])).rows[0]?.scene;
  const m = on ? /^(\d+)\.(\d+)$/.exec(on) : null;
  if (!m || Number(m[1]) !== input.campaignId || Number(m[2]) === input.sceneId) return null;
  return { sceneId: Number(m[2]), tokenId: String(id) };
}

async function sceneInTx(c: pg.PoolClient, input: SceneInput, step: number): Promise<SubmitResult> {
  const notFound: SubmitResult = { ok: false, code: 'not_found', message: 'no such scene', replayed: false };
  if (!isKey(input.campaignId) || !isKey(input.sceneId)) return notFound;
  if (!isKey(input.intentNo)) return { ok: false, code: 'invalid', message: 'intents are numbered from 1', replayed: false };
  const x: Intended = { ...input, step, target: { campaignId: input.campaignId, sceneId: input.sceneId, characterId: null } };
  /* One round trip: the scene, locked, with the actor's role, the campaign's door, and any earlier outcome of this intent. */
  const row = (
    await c.query<{
      state: SceneState | null;
      fog: unknown;
      last_seq: number;
      role: 'gm' | 'player' | null;
      is_open: boolean;
      current: number | null;
      prior: PriorRow | null;
    }>('SELECT * FROM gw.scene_open($1, $2, $3, $4, $5, $6)', [input.campaignId, input.sceneId, input.accountId, input.sessionId, input.intentNo, step])
  ).rows[0];
  if (input.gate) {
    if (!row?.role) throw new SceneDenied(404, 'not_found', 'no such campaign');
    if (row.role !== 'gm' && !row.is_open) throw new SceneDenied(403, 'closed', 'the campaign is offline');
    if (row.role !== 'gm' && row.current !== input.sceneId) throw new SceneDenied(403, 'forbidden', 'the GM has not opened this map to players');
  }
  if (!row) return notFound;

  const prior = outcomeOf(row.prior, x);
  if (prior) return prior;

  const role = input.asGm ? 'gm' : row.role;
  if (!role) return refuse(c, x, 'forbidden', 'not a member of this campaign');

  /* A token handed to a player (a summons, a hireling): only to a player of this campaign. */
  const handTo = input.intent?.type === 'gm.set' ? input.intent.set?.controller : undefined;
  if (typeof handTo === 'string') {
    const to = /^\d{1,15}$/.test(handTo) ? await roleOf(c, input.campaignId, Number(handTo)) : null;
    if (to !== 'player') return refuse(c, x, 'invalid', 'a token can be handed only to a player in this campaign');
  }

  const name = sceneName(input.campaignId, input.sceneId);
  const state = unpackScene(row.state, row.fog) ?? emptyScene(name);
  const chars = await lockCharacters(c, state, input.intent);
  const mapId = input.intent?.type === 'scene.create' ? input.intent.mapId : state.map.id;
  const map = typeof mapId === 'string' ? await loadMap(c, mapId) : null;
  const world: World = { scene: state, characters: Object.fromEntries(chars.map((r) => [String(r.character_id), r.state])), map };

  let create: { campaignId: string; settings: Partial<SceneSettings>; clock: number; fog: boolean; ruleset?: 'talents' } | undefined;
  if (input.intent?.type === 'scene.create') {
    const rules = (await campaignRules(c, input.campaignId)) ?? DEFAULT_RULES;
    const clock = (await c.query<{ clock: number }>('SELECT clock FROM gw.campaign WHERE campaign_id = $1', [input.campaignId])).rows[0]?.clock ?? 0;
    /* Each player's own roll choices come along; one who joins later sends theirs on opening the scene. */
    const players = (
      await c.query<{ account_id: number; roll_prefs: unknown }>(
        `SELECT m.account_id, a.roll_prefs
           FROM gw.campaign_member m
           JOIN gw.account a ON a.account_id = m.account_id
          WHERE m.campaign_id = $1 AND m.role = 'player'`,
        [input.campaignId],
      )
    ).rows.map((r) => [String(r.account_id), rollPrefsOf(r.roll_prefs ?? {}) ?? { ...DEFAULT_ROLL_PREFS }] as const);
    create = {
      campaignId: String(input.campaignId),
      settings: { reactionTimeoutSec: rules.reactionTimeoutSec, rolls: rules.rolls, manualRolls: rules.manualRolls, players: Object.fromEntries(players) },
      clock,
      fog: true,
      ...(rules.ruleset ? { ruleset: rules.ruleset } : {}),
    };
  }

  const result = decideScene(world, input.intent, {
    actor: { userId: String(input.accountId), role },
    rng: input.rng ?? cryptoRng,
    now: input.now ?? Date.now(),
    ...(create ? { create } : {}),
  });
  if (!result.ok) return refuse(c, x, result.error.code, result.error.message);

  for (const r of result.events) if (r.stream === 'scene' && r.id !== name) throw new Error(`event for scene ${r.id} from scene ${name}`);
  /* One round trip: the intent and its events, the scene, and every character the intent changed. */
  const touched = new Set(result.events.filter((r) => r.stream === 'character').map((r) => r.id));
  const characters = [...touched].map((id) => {
    const events = result.events.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
    const state = result.world.characters[id]!;
    return { id: Number(id), state, preview: previewOf(state), events };
  });
  const rows = (
    await c.query<StoredRow>('SELECT * FROM gw.scene_commit($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)', [
      ...keyArgs(x),
      input.campaignId,
      input.sceneId,
      JSON.stringify(x.intent),
      JSON.stringify(routedRows(result.events)),
      ENGINE_VERSION,
      JSON.stringify(packScene(result.world.scene)),
      JSON.stringify(sceneHead(result.world.scene, result.events)),
      JSON.stringify(tokenRows(result.world)),
      JSON.stringify(characters),
    ])
  ).rows;
  return { ok: true, events: rows.map(storedOf), replayed: false };
}

/** The scene_token rows for a world. */
function tokenRows(w: World) {
  return Object.values(boardOf(w).creatures).map((x) => ({
    token_id: x.id,
    kind: x.kind,
    character_id: x.kind === 'character' ? Number(x.id) : null,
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
}

type CharRow = { character_id: number; state: CharacterState; last_seq: number };

/*
 * Loads and locks the characters an intent on this scene can touch: everyone
 * on it, a character being placed, and characters elsewhere linked to it by
 * an effect (linkedCharacterIds). The scene is already locked; characters
 * are locked after it, in id order: those on it and those the scene itself
 * links to, in one round trip. A link found only through a character's own
 * state (rare) is locked after, out of order, which can deadlock (tx
 * retries).
 */
async function lockCharacters(c: pg.PoolClient, s: SceneState, intent: SceneIntent | undefined): Promise<CharRow[]> {
  const base = new Set<number>();
  for (const id of sceneCharacterIds(s)) base.add(Number(id));
  const placing = charKey(intent?.type === 'token.place' ? intent.characterId : undefined);
  if (placing !== null) base.add(placing);

  for (const id of linkedCharacterIds(s, {})) {
    const k = charKey(id);
    if (k !== null) base.add(k);
  }

  /* A 'new' character has no snapshot: nothing a scene can use. */
  const lock = async (ids: number[]) => (ids.length ? (await c.query<CharRow>('SELECT * FROM gw.character_lock($1)', [ids])).rows.filter((r) => r.state) : []);
  const tried = new Set(base);
  const byId = new Map((await lock([...base].sort((a, b) => a - b))).map((r) => [r.character_id, r]));
  for (;;) {
    const states = Object.fromEntries([...byId].map(([id, r]) => [String(id), r.state]));
    const more = linkedCharacterIds(s, states)
      .map(charKey)
      .filter((id): id is number => id !== null && !tried.has(id));
    if (!more.length) break;
    for (const id of more) tried.add(id);
    for (const r of await lock(more.sort((a, b) => a - b))) byId.set(r.character_id, r);
  }
  return [...byId.values()].sort((a, b) => a.character_id - b.character_id);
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

/** A map version by the engine's name for it ('<account_id>.<map_id>.<version>'). */
export async function loadMap(db: Db, id: string): Promise<GridMap | null> {
  const hit = mapCache.get(id);
  if (hit) {
    mapCache.delete(id);
    mapCache.set(id, hit); /* most recently used last */
    return hit;
  }
  const m = /^(\d{1,15})\.(\d{1,9})\.(\d{1,9})$/.exec(id);
  if (!m) return null;
  const r = (
    await db.query<{ width: number; height: number; terrain: string }>(
      'SELECT width, height, terrain FROM gw.map_version WHERE account_id = $1 AND map_id = $2 AND version = $3',
      [Number(m[1]), Number(m[2]), Number(m[3])],
    )
  ).rows[0];
  if (!r) return null;
  const map: GridMap = { id, width: r.width, height: r.height, terrain: r.terrain };
  mapCache.set(id, map);
  if (mapCache.size > MAP_CACHE_SIZE) mapCache.delete(mapCache.keys().next().value!);
  return map;
}

/**
 * Opens a scene: from one of the GM's setups (its map and monster
 * placements), one of their maps, or terrain given directly (which becomes
 * a map in their library). The terrain is copied into an immutable map
 * version. Each step goes through the engine like any other intent, all
 * under the request's intent number (steps 0, 1, ...); a retry returns the
 * scene made the first time. The GM places party characters afterwards
 * with `token.place`.
 */
export async function createScene(
  pool: pg.Pool,
  input: Actor & {
    campaignId: number;
    name?: string;
    map?: Omit<GridMap, 'id'>;
    mapId?: number;
    setupId?: number;
    adventureId?: number;
    position?: number;
    /** The map's picture, set as the scene opens. */
    background?: string | null;
    /** More to do as the scene opens, in order, under the same intent number (a library map's heights, a map file's doors and lights). */
    steps?: SceneIntent[];
    /** A map in the library, anyone's: the scene opens on its terrain as it stands. */
    fromMap?: { accountId: number; mapId: number };
    /** Start with fog of war (default: on). */
    fog?: boolean;
  },
): Promise<{ campaignId: number; sceneId: number; map: MapRef }> {
  return tx(pool, async (c) => {
    const prior = await priorRow(c, input, 0);
    if (prior) {
      if (!prior.accepted || prior.scene_id === null) throw coded(prior.error_message ?? 'that intent number was used', prior.error_code ?? 'invalid');
      const sceneId = prior.scene_id;
      const s = (await loadScene(c, input.campaignId, sceneId))!;
      return { campaignId: input.campaignId, sceneId, map: s.map };
    }
    if ((await roleOf(c, input.campaignId, input.accountId)) !== 'gm') throw coded('only the GM opens scenes', 'forbidden');
    const from = input.fromMap;
    const n = from
      ? {
          ...(
            await c.query<{ scene_id: number; map_version: number; width: number; height: number }>('SELECT * FROM gw.scene_from_map($1, $2, $3, $4, $5)', [
              input.campaignId,
              from.accountId,
              from.mapId,
              input.name ?? null,
              ENGINE_VERSION,
            ])
          ).rows[0]!,
          scene_name: input.name ?? null,
          map_id: from.mapId,
          placements: [] as Placement[],
        }
      : (
          await c.query<{ scene_id: number; scene_name: string; map_id: number; map_version: number; width: number; height: number; placements: Placement[] }>(
            'SELECT * FROM gw.scene_new($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)',
            [
              input.campaignId,
              input.accountId,
              input.name ?? null,
              input.mapId ?? null,
              input.setupId ?? null,
              input.map?.width ?? null,
              input.map?.height ?? null,
              input.map?.terrain ?? null,
              input.adventureId ?? null,
              input.position ?? null,
              ENGINE_VERSION,
            ],
          )
        ).rows[0]!;
    const versionId = mapName(from?.accountId ?? input.accountId, n.map_id, n.map_version);
    let step = 0;
    const run = async (intent: SceneIntent) => {
      const r = await sceneInTx(c, { ...input, sceneId: n.scene_id, intent }, step++);
      if (!r.ok) throw coded(r.message, r.code);
    };
    const sceneName =
      n.scene_name ??
      (await c.query<{ name: string }>('SELECT name FROM gw.scene WHERE campaign_id = $1 AND scene_id = $2', [input.campaignId, n.scene_id])).rows[0]!.name;
    await run({ type: 'scene.create', name: sceneName, mapId: versionId, ...(input.fog === false ? { fog: false } : {}) });
    if (input.background) await run({ type: 'scene.background', art: input.background });
    for (const intent of input.steps ?? []) await run(intent);
    /* Signs and lights of old (a map file, a library map): carried by pieces from the start; kept as they are if the map's pictures leave no room. */
    if ((input.steps ?? []).some((i) => i.type === 'object.add' || (i.type === 'label.add' && i.kind === 'sign')))
      await sceneInTx(c, { ...input, sceneId: n.scene_id, intent: { type: 'pieces.adopt' } }, step++);
    for (const p of n.placements) {
      const def = monster(p.ref);
      if (!def) throw coded(`unknown monster ${p.ref}`, 'invalid');
      await run({
        type: 'token.place',
        monster: monsterInit(def, { id: p.id, ...(p.name ? { name: p.name } : {}) }),
        pos: { x: p.x, y: p.y },
        hidden: p.hidden ?? false,
      });
    }
    return { campaignId: input.campaignId, sceneId: n.scene_id, map: { id: versionId, width: n.width, height: n.height } };
  });
}

/* ================================================================== */
/* Characters                                                         */
/* ================================================================== */

export async function submitCharacterIntent(pool: pg.Pool, input: CharacterInput): Promise<SubmitResult> {
  if (input.intent?.type === 'character.detach' && isKey(input.characterId))
    return tx(pool, async (c) => {
      /* Leaving a campaign leaves its map: the token goes first (step 0), then the character (step 1). */
      const off = await offTheMap(c, input, input.characterId, 0);
      return off && !off.ok ? off : characterInTx(c, input, 1);
    });
  /*
   * The rest in two round trips and no transaction: read, judge, commit if
   * the character is still as read. Changed in between (or the same intent
   * sent twice at once): judged again on what it now is, after a short
   * pause of random length, so that racers spread out.
   */
  for (let attempt = 1; ; attempt++) {
    try {
      return await characterInTx(pool, input);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if ((code !== '40001' && code !== '23505') || attempt >= 10) throw err;
      await new Promise((r) => setTimeout(r, Math.random() * 5 * attempt));
    }
  }
}

/*
 * Takes a character's token off the map it stands on, for its owner or its
 * campaign's GM, as the step `step` of their intent: the scene first, then
 * the character, the order every scene intent locks them in. Null: it is
 * on no map, or the actor may not move it (the detach then says why).
 */
async function offTheMap(c: pg.PoolClient, actor: Actor, characterId: number, step: number): Promise<SubmitResult | null> {
  const s = await loadCharacter(c, characterId);
  const at = s?.sceneId ? /^(\d+)\.(\d+)$/.exec(s.sceneId) : null;
  if (!s || !at || !s.campaign || s.campaign.id !== at[1]) return null;
  const campaignId = Number(at[1]);
  if (s.ownerId !== String(actor.accountId) && (await roleOf(c, campaignId, actor.accountId)) !== 'gm') return null;
  return sceneInTx(c, { ...actor, campaignId, sceneId: Number(at[2]), intent: { type: 'token.remove', tokenId: String(characterId) }, asGm: true }, step);
}

async function characterInTx(c: Db, input: CharacterInput, step = 0): Promise<SubmitResult> {
  const notFound: SubmitResult = { ok: false, code: 'not_found', message: 'no such character', replayed: false };
  if (!isKey(input.characterId)) return notFound;
  if (!isKey(input.intentNo)) return { ok: false, code: 'invalid', message: 'intents are numbered from 1', replayed: false };
  const x: Intended = { ...input, step, target: { campaignId: null, sceneId: null, characterId: input.characterId } };
  /* One round trip: the character, any earlier outcome of this intent, and its campaign's rules with the actor's role there. */
  const named = input.intent?.type === 'character.attach' ? charKey(input.intent.campaignId) : null;
  const row = (
    await c.query<{
      state: CharacterState | null;
      last_seq: number;
      prior: PriorRow | null;
      settings: Partial<CampaignRules> | null;
      role: 'gm' | 'player' | null;
    }>('SELECT * FROM gw.character_open($1, $2, $3, $4, $5, $6)', [input.characterId, input.accountId, input.sessionId, input.intentNo, step, named])
  ).rows[0];
  if (!row) return notFound;

  const prior = outcomeOf(row.prior, x);
  if (prior) return prior;

  const id = String(input.characterId);
  const state = row.state ?? emptyCharacter(id);
  /* The campaign context is looked up here, never taken from the client. */
  const campaignId = input.intent?.type === 'character.attach' ? named : charKey(state.campaign?.id);
  const campaign: CampaignContext | undefined =
    campaignId !== null && row.settings ? { id: String(campaignId), rules: rulesOf(row.settings), actorRole: row.role } : undefined;
  /* An uploaded class, likewise: the actor's own, as it stands now. */
  const homeClass = input.intent?.type === 'character.useClass' ? await ownClassDef(c, input.accountId, input.intent.classId) : undefined;
  const result = decideCharacter(state, input.intent, {
    actor: { userId: String(input.accountId) },
    rng: input.rng ?? cryptoRng,
    ...(campaign ? { campaign } : {}),
    ...(homeClass !== undefined ? { homeClass } : {}),
  });
  if (!result.ok) return refuse(c, x, result.error.code, result.error.message);

  /* One round trip: the intent and its events, and the new snapshot, if the character is still as read. */
  const rows = (
    await c.query<StoredRow>('SELECT * FROM gw.character_commit($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)', [
      ...keyArgs(x),
      input.characterId,
      row.last_seq,
      JSON.stringify(x.intent),
      JSON.stringify(routedRows(result.events.map((event) => ({ stream: 'character' as const, id, event })))),
      ENGINE_VERSION,
      JSON.stringify(result.state),
      JSON.stringify(previewOf(result.state)),
      JSON.stringify(result.events.filter((e) => SAVE_EVENTS.has(e.type))),
    ])
  ).rows;
  return { ok: true, events: rows.map(storedOf), replayed: false, character: result.state };
}

/*
 * The events gw.character_save acts on (a campaign's roster); the rest it
 * passes over, so they need not go to it twice: they already went with the
 * intent, and a character's events can be large (an edit carries its sheet).
 */
const SAVE_EVENTS = new Set(['character.attached', 'character.approved', 'character.detached']);

/** A draft character's sheet as it would be, for the character list; null once it is made. */
function previewOf(s: CharacterState) {
  const d = s.status === 'draft' ? deriveSheet(s.build, { rolled: s.rolled }) : null;
  return d ? { sheet: d.sheet, pending: d.pending, errors: d.errors, complete: d.complete } : null;
}

async function saveCharacter(c: pg.PoolClient, id: number, s: CharacterState, events: CharacterEvent[]) {
  const preview = previewOf(s);
  await c.query('SELECT gw.character_save($1, $2, $3, $4, $5)', [
    id,
    JSON.stringify(s),
    preview && JSON.stringify(preview),
    JSON.stringify(events),
    ENGINE_VERSION,
  ]);
}

/** A new character on the account, created under the request's intent number; a retry returns the same one. */
export async function createCharacter(pool: pg.Pool, input: Actor & { name: string }): Promise<{ characterId: number }> {
  return tx(pool, async (c) => {
    const prior = await priorRow(c, input, 0);
    if (prior) {
      if (!prior.accepted || prior.character_id === null) throw coded(prior.error_message ?? 'that intent number was used', prior.error_code ?? 'invalid');
      return { characterId: prior.character_id };
    }
    const characterId = (await c.query<{ id: number }>('SELECT gw.character_new($1, $2) AS id', [input.accountId, ENGINE_VERSION])).rows[0]!.id;
    const r = await characterInTx(c, { ...input, characterId, intent: { type: 'character.create', name: input.name } });
    if (!r.ok) throw coded(r.message, r.code);
    return { characterId };
  });
}

/*
 * The campaign's maker deletes it, under one intent number: each character
 * in it (pending or approved) is let go first, a step each, by an event on
 * its own stream; then the campaign goes with its scenes. False: no such
 * campaign of theirs. A retry finds it gone.
 */
export async function deleteCampaign(pool: pg.Pool, actor: Actor, campaignId: number): Promise<boolean> {
  return tx(pool, async (c) => {
    const mine = await c.query('SELECT 1 FROM gw.campaign WHERE campaign_id = $1 AND account_id = $2 FOR UPDATE', [campaignId, actor.accountId]);
    if (!mine.rowCount) return false;
    const ids = (
      await c.query<{ character_id: number }>(
        `SELECT DISTINCT character_id FROM gw.campaign_character WHERE campaign_id = $1 AND status IN ('pending', 'approved') ORDER BY character_id`,
        [campaignId],
      )
    ).rows.map((r) => r.character_id);
    const rows = ids.length ? (await c.query<CharRow>('SELECT * FROM gw.character_lock($1)', [ids])).rows : [];
    for (const [step, row] of rows.entries()) {
      const id = String(row.character_id);
      const events: CharacterEvent[] = [{ type: 'character.campaignDeleted', campaignId: String(campaignId) }];
      /* The campaign's free feats go with it; the picks stay in the build. */
      const st = row.state;
      if (st.build.freeFeats?.length) {
        const { freeFeats: _gone, ...build } = st.build;
        const sheet = st.status === 'active' ? deriveSheet(build, { rolled: st.rolled, levels: st.levels }).sheet : null;
        events.push({ type: 'character.freeFeats', levels: [], sheet });
      }
      const x: Intended = {
        ...actor,
        step,
        target: { campaignId: null, sceneId: null, characterId: row.character_id },
        intent: { type: 'campaign.delete', campaignId },
      };
      await commit(
        c,
        x,
        events.map((event) => ({ stream: 'character' as const, id, event })),
      );
      await saveCharacter(
        c,
        row.character_id,
        events.reduce((n, e) => applyCharacter(n, e), st),
        events,
      );
    }
    await c.query(`UPDATE gw.campaign_character SET status = 'left', departed = now() WHERE campaign_id = $1 AND status IN ('pending', 'approved')`, [
      campaignId,
    ]);
    return (await c.query<{ ok: boolean }>('SELECT gw.campaign_delete($1, $2) AS ok', [actor.accountId, campaignId])).rows[0]!.ok;
  });
}

/*
 * The GM deletes a map from the campaign, under one intent number: a fight
 * on it ends, each character on it leaves it (a step each, by the scene's
 * token.remove, which writes to the character's own stream), then the
 * scene goes with its events and tokens. False: no such map. A retry finds
 * it gone. Not one of the campaign's GMs: refused.
 */
export async function deleteScene(pool: pg.Pool, actor: Actor, campaignId: number, sceneId: number): Promise<boolean> {
  return tx(pool, async (c) => {
    if ((await roleOf(c, campaignId, actor.accountId)) !== 'gm') throw coded('only the GM deletes a map', 'forbidden');
    const row = (await c.query<{ mode: string }>('SELECT mode FROM gw.scene WHERE campaign_id = $1 AND scene_id = $2 FOR UPDATE', [campaignId, sceneId]))
      .rows[0];
    if (!row) return false;
    let step = 0;
    const run = async (intent: SceneIntent) => {
      const r = await sceneInTx(c, { ...actor, campaignId, sceneId, intent, asGm: true }, step++);
      if (!r.ok) throw coded(r.message, r.code);
    };
    if (row.mode === 'combat') await run({ type: 'combat.end' });
    const tokens = (
      await c.query<{ token_id: string }>(
        `SELECT token_id FROM gw.scene_token WHERE campaign_id = $1 AND scene_id = $2 AND kind = 'character' ORDER BY character_id`,
        [campaignId, sceneId],
      )
    ).rows;
    for (const t of tokens) await run({ type: 'token.remove', tokenId: t.token_id });
    return (await c.query<{ ok: boolean }>('SELECT gw.scene_delete($1, $2) AS ok', [campaignId, sceneId])).rows[0]!.ok;
  });
}

/*
 * The GM removes a player from the campaign, under one intent number: each
 * of the player's characters leaves its map and the campaign, two steps
 * each, then the player goes, remembered so the campaign is not offered
 * to them again. Not the GM. A retry finds them gone.
 */
export async function removeMember(pool: pg.Pool, actor: Actor, campaignId: number, accountId: number): Promise<void> {
  return tx(pool, async (c) => {
    if ((await roleOf(c, campaignId, actor.accountId)) !== 'gm') throw coded('only the GM removes players', 'forbidden');
    const role = await roleOf(c, campaignId, accountId);
    if (role === 'gm') throw coded('the GM cannot be removed', 'invalid');
    const ids = (
      await c.query<{ character_id: number }>(
        `SELECT cc.character_id
         FROM gw.campaign_character cc JOIN gw.character ch USING (character_id)
         WHERE cc.campaign_id = $1 AND ch.account_id = $2 AND cc.status IN ('pending', 'approved')
         ORDER BY cc.character_id`,
        [campaignId, accountId],
      )
    ).rows.map((r) => r.character_id);
    let step = 0;
    for (const characterId of ids) {
      const off = await offTheMap(c, actor, characterId, step++);
      if (off && !off.ok) throw coded(off.message, off.code);
      const r = await characterInTx(c, { ...actor, characterId, intent: { type: 'character.detach', reason: 'player removed by the GM' } }, step++);
      if (!r.ok) throw coded(r.message, r.code);
    }
    await c.query('SELECT gw.campaign_member_remove($1, $2)', [campaignId, accountId]);
  });
}

/* ================================================================== */
/* Reads and checks                                                   */
/* ================================================================== */

type EventRow = { stream: StreamType; stream_id: string; seq: number; gpos: number; type: string; payload: AnyEvent };
const toStored = (x: EventRow): StoredEvent => ({ stream: x.stream, streamId: x.stream_id, seq: x.seq, gpos: x.gpos, type: x.type, payload: x.payload });

/** A stream's events after `afterSeq` (up to `toSeq`), for clients catching up after a reconnect. */
export async function readEvents(db: Db, key: StreamKey, afterSeq: number, toSeq = 2 ** 31 - 1): Promise<StoredEvent[]> {
  const r =
    key.stream === 'scene'
      ? await db.query<EventRow>(
          `SELECT 'scene' AS stream, campaign_id || '.' || scene_id AS stream_id, seq, gpos, type, payload
           FROM gw.scene_event
           WHERE campaign_id = $1 AND scene_id = $2 AND seq > $3 AND seq <= $4
           ORDER BY seq`,
          [key.campaignId, key.sceneId, afterSeq, toSeq],
        )
      : await db.query<EventRow>(
          `SELECT 'character' AS stream, character_id::TEXT AS stream_id, seq, gpos, type, payload
           FROM gw.character_event
           WHERE character_id = $1 AND seq > $2 AND seq <= $3
           ORDER BY seq`,
          [key.characterId, afterSeq, toSeq],
        );
  return r.rows.map(toStored);
}

/**
 * A scene's log from a point on, as its page shows it: the scene's own
 * events, and in their places among them those of characters that intents
 * on this scene wrote, or that were changed by hand (from a sheet) while on
 * it: hit points, conditions. In one round trip; older than the scene's
 * first event in it, nothing of a character's.
 */
export async function readSceneLog(db: Db, campaignId: number, sceneId: number, afterSeq: number, characterIds: number[]): Promise<StoredEvent[]> {
  const r = await db.query<EventRow>(
    `WITH s AS (
       SELECT 'scene' AS stream, campaign_id || '.' || scene_id AS stream_id, seq, gpos, type, payload
       FROM gw.scene_event
       WHERE campaign_id = $1 AND scene_id = $2 AND seq > $3)
     SELECT * FROM s
     UNION ALL
     SELECT 'character', e.character_id::TEXT, e.seq, e.gpos, e.type, e.payload
     FROM gw.character_event e
     JOIN gw.intent i USING (account_id, session_id, intent_no, step)
     WHERE e.gpos >= (SELECT min(gpos) FROM s)
       AND ((i.campaign_id = $1 AND i.scene_id = $2) OR (i.character_id = e.character_id AND e.character_id = ANY($4)))
     ORDER BY gpos`,
    [campaignId, sceneId, afterSeq, characterIds],
  );
  return r.rows.map(toStored);
}

export async function loadScene(db: Db, campaignId: number, sceneId: number): Promise<SceneState | null> {
  const r = await db.query<{ state: SceneState | null; fog: unknown }>(
    'SELECT state, gw.scene_fog_blocks(campaign_id, scene_id) AS fog FROM gw.scene WHERE campaign_id = $1 AND scene_id = $2',
    [campaignId, sceneId],
  );
  for (const row of r.rows) row.state = unpackScene(row.state, row.fog);
  return r.rows[0]?.state ?? null;
}

export async function loadCharacter(db: Db, characterId: number): Promise<CharacterState | null> {
  return (await db.query<{ state: CharacterState | null }>('SELECT state FROM gw.character WHERE character_id = $1', [characterId])).rows[0]?.state ?? null;
}

/** Replays a stream's log and compares it with the stored snapshot. Tests and ops checks. */
export async function verifyStream(db: Db, key: StreamKey): Promise<{ ok: boolean; events: number }> {
  const events = await readEvents(db, key, 0);
  const rebuilt =
    key.stream === 'scene'
      ? replayScene(
          sceneName(key.campaignId, key.sceneId),
          events.map((e) => e.payload as SceneLogEvent),
        )
      : replayCharacter(
          String(key.characterId),
          events.map((e) => e.payload as CharacterEvent),
        );
  const stored = key.stream === 'scene' ? await loadScene(db, key.campaignId, key.sceneId) : await loadCharacter(db, key.characterId);
  return { ok: deepEqual(rebuilt, stored), events: events.length };
}

/**
 * The scene and every character that has stood on it, as they were at global
 * position `gpos` (default: now). Each stream replays on its own up to that
 * point; the global order makes the cut consistent across them.
 */
export async function worldAt(db: Db, campaignId: number, sceneId: number, gpos = Number.MAX_SAFE_INTEGER): Promise<World> {
  const sceneEvents = (
    await db.query<{ payload: SceneLogEvent }>('SELECT payload FROM gw.scene_event WHERE campaign_id = $1 AND scene_id = $2 AND gpos <= $3 ORDER BY seq', [
      campaignId,
      sceneId,
      gpos,
    ])
  ).rows.map((r) => r.payload);
  const charIds = new Set<string>();
  for (const e of sceneEvents) if (e.type === 'token.placed' && e.token.kind === 'character') charIds.add(e.token.id);
  const characters: Record<string, CharacterState> = {};
  for (const id of [...charIds].sort()) {
    const evs = (
      await db.query<{ payload: CharacterEvent }>('SELECT payload FROM gw.character_event WHERE character_id = $1 AND gpos <= $2 ORDER BY seq', [
        Number(id),
        gpos,
      ])
    ).rows.map((r) => r.payload);
    characters[id] = evs.reduce(applyCharacter, emptyCharacter(id));
  }
  const scene = replayScene(sceneName(campaignId, sceneId), sceneEvents);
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
