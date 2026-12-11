/*
 * Reads for the gateway: what an account sees on its home page, and a scene
 * as the client draws it. Plain queries; nothing here writes.
 */

import { linkedCharacterIds, sceneCharacterIds, type CharacterState, type GridMap, type SceneState } from '@graywatch/engine';
import type pg from 'pg';
import { loadMap, loadScene } from './store';

type Db = pg.Pool | pg.PoolClient;

export interface Home {
  accountId: number;
  displayName: string;
  campaigns: {
    campaignId: number;
    name: string;
    role: 'gm' | 'player';
    clock: number;
    scenes: { sceneId: number; name: string; status: string; mode: string }[];
  }[];
  characters: {
    characterId: number;
    name: string;
    status: string;
    level: number;
    campaignId: number | null;
    sceneId: number | null;
    hp: number | null;
    maxHp: number | null;
  }[];
}

export async function home(db: Db, accountId: number): Promise<Home | null> {
  const a = (await db.query<{ display_name: string }>('SELECT display_name FROM gw.account WHERE account_id = $1', [accountId])).rows[0];
  if (!a) return null;
  const campaigns = (
    await db.query<{ campaign_id: number; name: string; role: 'gm' | 'player'; clock: number }>(
      `SELECT c.campaign_id, c.name, m.role, c.clock
       FROM gw.campaign_member m
       JOIN gw.campaign c ON c.campaign_id = m.campaign_id
       WHERE m.account_id = $1
       ORDER BY c.campaign_id`,
      [accountId],
    )
  ).rows;
  const scenes = (
    await db.query<{ campaign_id: number; scene_id: number; name: string; status: string; mode: string }>(
      `SELECT s.campaign_id, s.scene_id, s.name, s.status, s.mode
       FROM gw.scene s
       JOIN gw.campaign_member m ON m.campaign_id = s.campaign_id
       WHERE m.account_id = $1
       ORDER BY s.campaign_id, s.scene_id`,
      [accountId],
    )
  ).rows;
  const characters = (
    await db.query<{
      character_id: number;
      name: string;
      status: string;
      level: number;
      campaign_id: number | null;
      scene_id: number | null;
      hp: number | null;
      max_hp: number | null;
    }>(
      `SELECT character_id, name, status, level, campaign_id, scene_id, hp, max_hp
       FROM gw.character
       WHERE account_id = $1
       ORDER BY character_id`,
      [accountId],
    )
  ).rows;
  return {
    accountId,
    displayName: a.display_name,
    campaigns: campaigns.map((c) => ({
      campaignId: c.campaign_id,
      name: c.name,
      role: c.role,
      clock: c.clock,
      scenes: scenes.filter((s) => s.campaign_id === c.campaign_id).map((s) => ({ sceneId: s.scene_id, name: s.name, status: s.status, mode: s.mode })),
    })),
    characters: characters.map((c) => ({
      characterId: c.character_id,
      name: c.name,
      status: c.status,
      level: c.level,
      campaignId: c.campaign_id,
      sceneId: c.scene_id,
      hp: c.hp,
      maxHp: c.max_hp,
    })),
  };
}

/** A scene as the client draws it: its state, the characters on it or linked to it, and its map. */
export interface SceneView {
  scene: SceneState;
  characters: Record<string, CharacterState>;
  map: GridMap | null;
  /** The campaign's members, for names in the log. */
  members: { accountId: number; displayName: string; role: 'gm' | 'player' }[];
}

export async function sceneView(db: Db, campaignId: number, sceneId: number): Promise<SceneView | null> {
  const scene = await loadScene(db, campaignId, sceneId);
  if (!scene) return null;
  const characters: Record<string, CharacterState> = {};
  const load = async (ids: string[]) => {
    const keys = ids.filter((id) => /^\d+$/.test(id) && !characters[id]).map(Number);
    if (!keys.length) return false;
    const rows = (
      await db.query<{ character_id: number; state: CharacterState }>(
        'SELECT character_id, state FROM gw.character WHERE character_id = ANY($1) AND state IS NOT NULL',
        [keys],
      )
    ).rows;
    for (const r of rows) characters[String(r.character_id)] = r.state;
    return rows.length > 0;
  };
  await load(sceneCharacterIds(scene));
  while (await load(linkedCharacterIds(scene, characters)));
  const members = (
    await db.query<{ account_id: number; display_name: string; role: 'gm' | 'player' }>(
      'SELECT m.account_id, a.display_name, m.role FROM gw.campaign_member m JOIN gw.account a USING (account_id) WHERE m.campaign_id = $1 ORDER BY m.role, a.display_name',
      [campaignId],
    )
  ).rows.map((r) => ({ accountId: r.account_id, displayName: r.display_name, role: r.role }));
  return { scene, characters, map: scene.map.id ? await loadMap(db, scene.map.id) : null, members };
}

export async function sessionActive(db: Db, accountId: number, sessionId: number): Promise<boolean> {
  const r = await db.query('SELECT 1 FROM gw.session WHERE account_id = $1 AND session_id = $2 AND ended IS NULL', [accountId, sessionId]);
  return r.rowCount === 1;
}

/** The scenes a character stands on or is linked to, for forwarding its events. */
export async function scenesOfCharacter(db: Db, characterId: number): Promise<string[]> {
  const r = await db.query<{ campaign_id: number; scene_id: number }>(
    'SELECT campaign_id, scene_id FROM gw.character WHERE character_id = $1 AND scene_id IS NOT NULL',
    [characterId],
  );
  return r.rows.map((x) => `${x.campaign_id}.${x.scene_id}`);
}

/** The ids of tokens the GM has hidden from the players. */
export function hiddenIds(scene: SceneState): Set<string> {
  return new Set(
    Object.values(scene.tokens)
      .filter((t) => t.hidden)
      .map((t) => t.id),
  );
}

const omit = <T>(rec: Record<string, T>, hidden: Set<string>) => Object.fromEntries(Object.entries(rec).filter(([k]) => !hidden.has(k)));

/**
 * The scene as a player may see it: hidden tokens, their monsters, and their
 * places in combat are left out. A hidden creature's turn reads as turnIndex -1.
 */
export function redactScene(scene: SceneState): SceneState {
  const hidden = hiddenIds(scene);
  if (!hidden.size) return { ...scene, undo: [], secretRolls: [] };
  const combat = scene.combat && {
    ...scene.combat,
    order: scene.combat.order.filter((id) => !hidden.has(id)),
    turnIndex: hidden.has(scene.combat.order[scene.combat.turnIndex] ?? '')
      ? -1
      : scene.combat.order.filter((id) => !hidden.has(id)).indexOf(scene.combat.order[scene.combat.turnIndex] ?? ''),
    initiative: omit(scene.combat.initiative, hidden),
    turns: omit(scene.combat.turns, hidden),
    surprised: scene.combat.surprised.filter((id) => !hidden.has(id)),
  };
  const pending = scene.pending && (hidden.has(scene.pending.moverId) || scene.pending.reactors.some((id) => hidden.has(id))) ? null : scene.pending;
  return {
    ...scene,
    tokens: omit(scene.tokens, hidden),
    tokenOrder: scene.tokenOrder.filter((id) => !hidden.has(id)),
    monsters: omit(scene.monsters, hidden),
    combat,
    pending,
    prompts: scene.prompts.filter((p) => !hidden.has(p.creatureId)),
    undo: [],
    secretRolls: [],
  };
}

const mentions = (v: unknown, hidden: Set<string>): boolean =>
  typeof v === 'string'
    ? hidden.has(v)
    : Array.isArray(v)
      ? v.some((x) => mentions(x, hidden))
      : v !== null && typeof v === 'object'
        ? Object.values(v).some((x) => mentions(x, hidden))
        : false;

/**
 * The events a player may see: any event that names a hidden token is left
 * out whole. Coarse (a reveal does not bring back the events before it), but
 * it never leaks; clients rebuild the board from the redacted view anyway.
 */
export function visibleEvents<E extends { type: string; payload: unknown }>(events: E[], hidden: Set<string>): E[] {
  const out: E[] = [];
  for (const e of events) {
    /* The GM's secret rolls: players see them only once revealed (roll.revealed). */
    if (e.type === 'dice.rolled' && (e.payload as { secret?: boolean }).secret) continue;
    const p = scrub(e.type, e.payload as Record<string, unknown>, hidden);
    if (p && !mentions(p, hidden)) out.push(p === e.payload ? e : { ...e, payload: p });
  }
  return out;
}

/* Combat events list every combatant: take the hidden ones out of the lists rather than lose the event. */
function scrub(type: string, p: Record<string, unknown>, hidden: Set<string>): Record<string, unknown> | null {
  const ids = (v: unknown) => (v as string[]).filter((id) => !hidden.has(id));
  const order = (o: unknown, turnIndex: unknown) => {
    const list = o as string[];
    const current = list[turnIndex as number] ?? '';
    return { order: ids(list), turnIndex: hidden.has(current) ? -1 : ids(list).indexOf(current) };
  };
  switch (type) {
    case 'combat.started':
      return { ...p, rolls: (p.rolls as { creatureId: string }[]).filter((r) => !hidden.has(r.creatureId)), order: ids(p.order), surprised: ids(p.surprised) };
    case 'combat.joined':
      return hidden.has(p.creatureId as string) ? null : { ...p, ...order(p.order, p.turnIndex) };
    case 'combat.set':
      return hidden.has(p.targetId as string) ? null : { ...p, ...order(p.order, p.turnIndex) };
    case 'token.removed':
      return hidden.has(p.tokenId as string)
        ? null
        : {
            ...p,
            combat: p.combat && { ...(p.combat as object), ...order((p.combat as { order: unknown }).order, (p.combat as { turnIndex: unknown }).turnIndex) },
          };
    default:
      return p;
  }
}
