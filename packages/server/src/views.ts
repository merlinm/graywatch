/*
 * Reads for the gateway: what an account sees on its home page, and a scene
 * as the client draws it. Plain queries; nothing here writes.
 */

import { fogBlocksOf, unpackScene, type FogBlockRow } from './packScene';
import {
  DEFAULT_ROLL_PREFS,
  rollPrefsOf,
  type RollPrefs,
  linkedCharacterIds,
  sceneCharacterIds,
  type CharacterState,
  type GridMap,
  type MapImage,
  type SceneState,
} from '@graywatch/engine';
import type pg from 'pg';
import { loadMap, loadScene } from './store';

type Db = pg.Pool | pg.PoolClient;

export interface Home {
  accountId: number;
  displayName: string;
  /** Which dice this account sees roll on the map: none, its own, or everyone's. */
  diceRolls: 'none' | 'mine' | 'players' | 'everything';
  /** Where this account sees damage and healing numbers: over the creature on the map, or (in a fight) over its tile in the turn order. */
  numbersAt: 'map' | 'initiative';
  /** Who rolls this account's dice, where a campaign leaves it to the player. */
  rollPrefs: RollPrefs;
  /** Shows the welcome window after signing in. */
  showWelcome: boolean;
  /** Shows the choice of ruleset: to the admin, and to whoever is in a campaign of the Graywatch one. */
  rulesets?: boolean;
  campaigns: {
    campaignId: number;
    name: string;
    /** The rules it is played by; missing: 5e. */
    ruleset?: 'talents';
    role: 'gm' | 'player';
    clock: number;
    /** The map the players are on (the GM picks it), or null with no maps. */
    currentSceneId: number | null;
    /** Open to the players; closed, they see no map. */
    open: boolean;
    /** Every map for the GM; for a player, only the current one while open. */
    scenes: { sceneId: number; name: string; status: string; mode: string; background: string | null }[];
    /** Listed on everyone's home page for players to join. */
    lookingForPlayers: boolean;
    /** The characters playing in it, for their tokens on its card. */
    party: { characterId: number; name: string; portrait: string | null }[];
  }[];
  /** Other GMs' campaigns looking for players: not ones this account is in, or was removed from. */
  looking: {
    campaignId: number;
    name: string;
    gmName: string | null;
    players: number;
    approvalRequired: boolean;
    open: boolean;
    background: string | null;
    ruleset?: 'talents';
  }[];
  characters: {
    characterId: number;
    name: string;
    /** The rules it was made by; missing: 5e. */
    ruleset?: 'talents';
    status: string;
    level: number;
    campaignId: number | null;
    sceneId: number | null;
    hp: number | null;
    maxHp: number | null;
    /** The campaign the character belongs to, waiting for approval or approved. */
    joined: { campaignId: number; status: 'pending' | 'approved' } | null;
    /** Its picture, as on its token. */
    portrait: string | null;
    /** The effect around its portrait, if any. */
    portraitFx: string | null;
    race: string | null;
    classId: string | null;
    classes: { classId: string; level: number }[] | null;
  }[];
}

/** Whether the account is in a campaign of the Graywatch ruleset, and so may see it. */
export const playsGraywatch = async (db: Db, accountId: number): Promise<boolean> =>
  (
    await db.query<{ yes: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM gw.campaign_member m
         JOIN gw.campaign c ON c.campaign_id = m.campaign_id
         WHERE m.account_id = $1 AND c.settings->>'ruleset' = 'talents') AS yes`,
      [accountId],
    )
  ).rows[0]!.yes;

/** A stored ruleset, as a view carries it: nothing for 5e. */
const played = (r: string | null): { ruleset?: 'talents' } => (r === 'talents' ? { ruleset: r } : {});

export async function home(db: Db, accountId: number, admin = false): Promise<Home | null> {
  const a = (
    await db.query<{
      display_name: string;
      dice_rolls: 'none' | 'mine' | 'players' | 'everything';
      numbers_at: 'map' | 'initiative';
      roll_prefs: unknown;
      show_welcome: boolean;
    }>('SELECT display_name, dice_rolls, numbers_at, roll_prefs, show_welcome FROM gw.account WHERE account_id = $1', [accountId])
  ).rows[0];
  if (!a) return null;
  const campaigns = (
    await db.query<{
      campaign_id: number;
      name: string;
      role: 'gm' | 'player';
      clock: number;
      current: number | null;
      is_open: boolean;
      looking_for_players: boolean;
      ruleset: string | null;
    }>(
      `SELECT c.campaign_id, c.name, m.role, c.clock, gw.campaign_current(c.campaign_id) AS current, c.is_open, c.looking_for_players,
         c.settings->>'ruleset' AS ruleset
       FROM gw.campaign_member m
       JOIN gw.campaign c ON c.campaign_id = m.campaign_id
       WHERE m.account_id = $1
       ORDER BY c.campaign_id`,
      [accountId],
    )
  ).rows;
  const scenes = (
    await db.query<{ campaign_id: number; scene_id: number; name: string; status: string; mode: string; background: string | null }>(
      `SELECT s.campaign_id, s.scene_id, s.name, s.status, s.mode, s.state->>'background' AS background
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
      joined_id: number | null;
      joined_status: 'pending' | 'approved' | null;
      portrait: string | null;
      portrait_fx: string | null;
      race: string | null;
      class_id: string | null;
      classes: { classId: string; level: number }[] | null;
      ruleset: string | null;
    }>(
      `SELECT ch.character_id, ch.name, ch.status, ch.level, ch.campaign_id, ch.scene_id, ch.hp, ch.max_hp,
         cc.campaign_id AS joined_id, cc.status AS joined_status, ch.state->>'portrait' AS portrait,
         ch.state->'build'->'details'->>'portraitFx' AS portrait_fx,
         coalesce(ch.state->'sheet'->>'race', ch.build->>'race') AS race,
         coalesce(ch.state->'sheet'->>'classId', ch.build->>'classId') AS class_id,
         ch.state->'sheet'->'classes' AS classes,
         coalesce(ch.state->'build'->>'ruleset', ch.build->>'ruleset') AS ruleset
       FROM gw.character ch
       LEFT JOIN gw.campaign_character cc
         ON cc.character_id = ch.character_id AND cc.status IN ('pending', 'approved')
       WHERE ch.account_id = $1
       ORDER BY ch.character_id`,
      [accountId],
    )
  ).rows;
  const party = (
    await db.query<{ campaign_id: number; character_id: number; name: string; portrait: string | null }>(
      `SELECT cc.campaign_id, ch.character_id, ch.name, ch.state->>'portrait' AS portrait
       FROM gw.campaign_member m
       JOIN gw.campaign_character cc ON cc.campaign_id = m.campaign_id AND cc.status = 'approved'
       JOIN gw.character ch ON ch.character_id = cc.character_id
       WHERE m.account_id = $1
       ORDER BY cc.campaign_id, ch.name`,
      [accountId],
    )
  ).rows;
  const looking = (
    await db.query<{
      campaign_id: number;
      name: string;
      gm_name: string | null;
      players: number;
      approval_required: boolean;
      is_open: boolean;
      background: string | null;
      ruleset: string | null;
    }>('SELECT * FROM gw.campaigns_looking($1)', [accountId])
  ).rows;
  return {
    accountId,
    displayName: a.display_name,
    diceRolls: a.dice_rolls,
    numbersAt: a.numbers_at,
    rollPrefs: rollPrefsOf(a.roll_prefs ?? {}) ?? { ...DEFAULT_ROLL_PREFS },
    showWelcome: a.show_welcome,
    ...(admin || campaigns.some((c) => c.ruleset === 'talents') ? { rulesets: true } : {}),
    campaigns: campaigns.map((c) => ({
      campaignId: c.campaign_id,
      name: c.name,
      ...played(c.ruleset),
      role: c.role,
      clock: c.clock,
      currentSceneId: c.current,
      open: c.is_open,
      scenes: scenes
        .filter((s) => s.campaign_id === c.campaign_id && (c.role === 'gm' || (c.is_open && s.scene_id === c.current)))
        .map((s) => ({ sceneId: s.scene_id, name: s.name, status: s.status, mode: s.mode, background: s.background })),
      lookingForPlayers: c.looking_for_players,
      party: party.filter((p) => p.campaign_id === c.campaign_id).map((p) => ({ characterId: p.character_id, name: p.name, portrait: p.portrait })),
    })),
    looking: looking.map((l) => ({
      campaignId: Number(l.campaign_id),
      name: l.name,
      ...played(l.ruleset),
      gmName: l.gm_name,
      players: l.players,
      approvalRequired: l.approval_required,
      open: l.is_open,
      /* Only art anyone may see: built-in, or a library map's (m<owner>.<map>); a campaign's own uploads are for its members. */
      background: l.background && /^(builtin\/|m\d+\.\d+$)/.test(l.background) ? l.background : null,
    })),
    characters: characters.map((c) => ({
      characterId: c.character_id,
      name: c.name,
      ...played(c.ruleset),
      status: c.status,
      level: c.level,
      campaignId: c.campaign_id,
      sceneId: c.scene_id,
      hp: c.hp,
      maxHp: c.max_hp,
      joined: c.joined_id ? { campaignId: c.joined_id, status: c.joined_status! } : null,
      portrait: c.portrait,
      portraitFx: c.portrait_fx,
      race: c.race,
      classId: c.class_id,
      classes: Array.isArray(c.classes) ? c.classes.map((k) => ({ classId: k.classId, level: k.level })) : null,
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
  /** The table's chat goes to the campaign's Discord channel (the log leaves it out unless asked). */
  discordChat?: boolean;
  /** The fog's blocks as stored ([block, version, base64]); the scene's fog then holds no cells (the page puts them together). */
  fogBlocks?: FogBlockRow[];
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

/** A reader's standing in a campaign: their role, whether it is open to players, and the map the players are on. */
export interface SceneAccess {
  role: 'gm' | 'player' | null;
  is_open: boolean;
  current: number | null;
}

/**
 * A scene as its page shows it (sceneView), with the reader's standing in
 * its campaign, in one round trip (gw.scene_read); characters linked from
 * elsewhere by an effect, rarely any, take one more. Null when there is no
 * such campaign; view null when there is no such scene.
 */
export async function sceneRead(
  db: Db,
  accountId: number,
  campaignId: number,
  sceneId: number,
): Promise<{ access: SceneAccess; view: SceneView | null } | null> {
  const r = (
    await db.query<
      SceneAccess & { state: SceneState | null; fog: unknown; characters: Record<string, CharacterState>; members: SceneView['members']; discord_chat: boolean }
    >('SELECT * FROM gw.scene_read($1, $2, $3)', [campaignId, sceneId, accountId])
  ).rows[0];
  if (!r) return null;
  const access = { role: r.role, is_open: r.is_open, current: r.current };
  if (!r.state) return { access, view: null };
  /* The page gets the fog's blocks as they are (only those it lacks): no need to put them together here. */
  const fogBlocks = fogBlocksOf(r.fog);
  r.state = unpackScene(r.state);
  const characters = r.characters;
  for (;;) {
    const keys = linkedCharacterIds(r.state, characters).filter((id) => /^\d+$/.test(id) && !characters[id]);
    if (!keys.length) break;
    const rows = (
      await db.query<{ character_id: number; state: CharacterState }>(
        'SELECT character_id, state FROM gw.character WHERE character_id = ANY($1) AND state IS NOT NULL',
        [keys.map(Number)],
      )
    ).rows;
    if (!rows.length) break;
    for (const x of rows) characters[String(x.character_id)] = x.state;
  }
  const map = r.state.map.id ? await loadMap(db, r.state.map.id) : null;
  return { access, view: { scene: r.state, characters, map, members: r.members, discordChat: r.discord_chat, fogBlocks } };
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
 * places in combat are left out, and so are the GM's hidden labels, signs and pictures.
 * A hidden creature's turn reads as turnIndex -1.
 */
export function redactScene(scene: SceneState): SceneState {
  const hidden = hiddenIds(scene);
  const labels = scene.labels?.filter((l) => !l.hidden);
  const images = scene.images?.filter((m) => !m.hidden);
  /* Encounters are the GM's preparation: players see a fight once it starts. */
  /* The GM's own timer stays the GM's. */
  const timer = scene.timer?.shown ? scene.timer : null;
  if (!hidden.size) return { ...scene, labels, images, timer, areaStruck: undefined, encounters: [], undo: [], secretRolls: [] };
  const combat = scene.combat && {
    ...scene.combat,
    order: scene.combat.order.filter((id) => !hidden.has(id)),
    turnIndex: hidden.has(scene.combat.order[scene.combat.turnIndex] ?? '')
      ? -1
      : scene.combat.order.filter((id) => !hidden.has(id)).indexOf(scene.combat.order[scene.combat.turnIndex] ?? ''),
    initiative: omit(scene.combat.initiative, hidden),
    turns: omit(scene.combat.turns, hidden),
    surprised: scene.combat.surprised.filter((id) => !hidden.has(id)),
    ...(scene.combat.guarding ? { guarding: Object.fromEntries(Object.entries(scene.combat.guarding).filter((g) => !g.some((id) => hidden.has(id)))) } : {}),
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
    labels,
    images,
    timer,
    areaStruck: undefined,
    encounters: [],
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
    /* The GM's encounter rosters, and the GM's quiet scaling of a monster (its numbers; its HP stays in proportion). */
    if (e.type.startsWith('encounter.') || e.type === 'monster.scaled') continue;
    /* Labels, signs and placed pictures: players see them on the map (as redactScene leaves them), never a hidden one here; ground a spell lays is told as the spell is. */
    const laid = e.type === 'image.added' && (e.payload as { image: MapImage }).image;
    if (e.type.startsWith('label.') || (e.type.startsWith('image.') && !(laid && laid.source && !laid.hidden))) continue;
    /* What ground struck whom (hidden ground too): its damage and saves show by themselves. */
    if (e.type === 'area.struck') continue;
    /* A hidden piece carried: the players see only its riders put down. */
    if (e.type === 'piece.carried' && (e.payload as { hidden?: boolean }).hidden) continue;
    /* A timer the GM keeps to themselves: for the players, no timer. */
    if (e.type === 'timer.set' && !(e.payload as { timer?: { shown?: boolean } }).timer?.shown) {
      out.push({ ...e, type: 'timer.cleared', payload: {} } as E);
      continue;
    }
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
    case 'initiative.prompted': {
      const w = p.wait as Record<string, unknown>;
      return {
        ...p,
        wait: {
          ...w,
          participants: ids(w.participants),
          surprised: ids(w.surprised),
          waiting: ids(w.waiting),
          rolls: (w.rolls as { creatureId: string }[]).filter((r) => !hidden.has(r.creatureId)),
        },
      };
    }
    case 'combat.joined':
    case 'combat.left':
      return hidden.has(p.creatureId as string) ? null : { ...p, ...order(p.order, p.turnIndex) };
    case 'combat.reordered': {
      /* Moving a hidden creature still reorders the rest: keep the order, drop the name. */
      const { creatureId, ...rest } = p;
      return { ...(hidden.has(creatureId as string) ? rest : p), ...order(p.order, p.turnIndex) };
    }
    case 'combat.set':
      return hidden.has(p.targetId as string) ? null : { ...p, ...order(p.order, p.turnIndex) };
    case 'attack.rolled': {
      /* A hidden ally that earned a Sneak Attack: keep the attack, drop the reason. */
      const { why, ...rest } = p;
      return why && mentions(why, hidden) ? rest : p;
    }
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

/** A campaign's page: who is in it, which characters, its scenes, and (for the GM) the invite code. */
export interface CampaignView {
  campaignId: number;
  name: string;
  role: 'gm' | 'player';
  settings: Record<string, unknown>;
  /** Only for the GM; null when invites are off. */
  inviteCode: string | null;
  /** Listed on everyone's home page for players to join. */
  lookingForPlayers: boolean;
  members: { accountId: number; displayName: string; role: 'gm' | 'player' }[];
  characters: {
    characterId: number;
    name: string;
    ownerId: number;
    ownerName: string;
    status: 'pending' | 'approved';
    level: number;
    race: string | null;
    classId: string | null;
    /** Each class and its level, when the character has more than one. */
    classes: { classId: string; level: number }[] | null;
    hp: number | null;
    maxHp: number | null;
    /** Campaign rules the character did not fit when it asked to join. */
    warnings: string[];
    levelsGranted: number;
    /** The scene the character's token is on ("<campaign>.<scene>"), or null. */
    onScene: string | null;
    /** Its picture: p<n> or builtin/<file>, or null. */
    portrait: string | null;
  }[];
  /** The map the players are on (the GM picks it), or null with no maps. */
  currentSceneId: number | null;
  /** Open to the players; closed, they see no map. */
  open: boolean;
  /** Every map for the GM; for a player, only the current one while open. */
  scenes: { sceneId: number; name: string; status: string; mode: string; background: string | null; widthFt: number; heightFt: number }[];
  /** The campaign's own pictures for library monsters, by content id (srd51:monster:goblin): c<n> or builtin/<file>. */
  monsterArt: Record<string, string>;
}

export async function campaignView(db: Db, campaignId: number, accountId: number): Promise<CampaignView | null> {
  const c = (
    await db.query<{
      name: string;
      settings: Record<string, unknown>;
      invite_code: string | null;
      role: 'gm' | 'player' | null;
      current: number | null;
      is_open: boolean;
      looking_for_players: boolean;
    }>(
      `SELECT c.name, c.settings, c.invite_code, gw.member_role(c.campaign_id, $2) AS role, gw.campaign_current(c.campaign_id) AS current, c.is_open,
         c.looking_for_players
       FROM gw.campaign c
       WHERE c.campaign_id = $1`,
      [campaignId, accountId],
    )
  ).rows[0];
  if (!c?.role) return null;
  const members = (
    await db.query<{ account_id: number; display_name: string; role: 'gm' | 'player' }>(
      `SELECT m.account_id, a.display_name, m.role
       FROM gw.campaign_member m
       JOIN gw.account a ON a.account_id = m.account_id
       WHERE m.campaign_id = $1
       ORDER BY m.role, a.display_name`,
      [campaignId],
    )
  ).rows;
  const characters = (
    await db.query<{
      character_id: number;
      name: string;
      account_id: number;
      display_name: string;
      status: 'pending' | 'approved';
      level: number;
      hp: number | null;
      max_hp: number | null;
      warnings: string[];
      state: CharacterState | null;
    }>(
      `SELECT ch.character_id, ch.name, ch.account_id, a.display_name, cc.status, ch.level, ch.hp, ch.max_hp, cc.warnings, ch.state
       FROM gw.campaign_character cc
       JOIN gw.character ch ON ch.character_id = cc.character_id
       JOIN gw.account a ON a.account_id = ch.account_id
       WHERE cc.campaign_id = $1 AND cc.status IN ('pending', 'approved')
       ORDER BY cc.status DESC, ch.name`,
      [campaignId],
    )
  ).rows;
  const scenes = (
    await db.query<{ scene_id: number; name: string; status: string; mode: string; background: string | null; width: number; height: number }>(
      `SELECT scene_id, name, status, mode, state->>'background' AS background,
         (state->'map'->>'width')::INT AS width, (state->'map'->>'height')::INT AS height
       FROM gw.scene WHERE campaign_id = $1 ORDER BY scene_id`,
      [campaignId],
    )
  ).rows;
  const monsterArt = Object.fromEntries(
    (await db.query<{ source_ref: string; art: string }>('SELECT source_ref, art FROM gw.campaign_monster_art WHERE campaign_id = $1', [campaignId])).rows.map(
      (r) => [r.source_ref, r.art],
    ),
  );
  return {
    monsterArt,
    campaignId,
    name: c.name,
    role: c.role,
    settings: c.settings,
    inviteCode: c.role === 'gm' ? c.invite_code : null,
    lookingForPlayers: c.looking_for_players,
    members: members.map((m) => ({ accountId: m.account_id, displayName: m.display_name, role: m.role })),
    characters: characters.map((x) => ({
      characterId: x.character_id,
      name: x.name,
      ownerId: x.account_id,
      ownerName: x.display_name,
      status: x.status,
      level: x.level,
      race: x.state?.sheet?.race ?? null,
      classId: x.state?.sheet?.classId ?? null,
      classes: x.state?.sheet?.classes?.map((k: { classId: string; level: number }) => ({ classId: k.classId, level: k.level })) ?? null,
      hp: x.hp,
      maxHp: x.max_hp,
      warnings: x.warnings,
      levelsGranted: x.state?.levelsGranted ?? 0,
      onScene: x.state?.sceneId ?? null,
      portrait: x.state?.portrait ?? null,
    })),
    currentSceneId: c.current,
    open: c.is_open,
    scenes: scenes
      .filter((s) => c.role === 'gm' || (c.is_open && s.scene_id === c.current))
      .map((s) => ({
        sceneId: s.scene_id,
        name: s.name,
        status: s.status,
        mode: s.mode,
        background: s.background,
        widthFt: s.width,
        heightFt: s.height,
      })),
  };
}

/**
 * A character: for its owner's editor and sheet, and the sheet for the rest
 * of its campaign. `access` says who is looking: the owner changes it all, the
 * campaign's GM what the GM may, and its other players only read (without the
 * owner's notes). Anyone else gets nothing.
 */
export interface CharacterView {
  characterId: number;
  state: CharacterState;
  campaign: { campaignId: number; name: string; status: 'pending' | 'approved'; warnings: string[]; settings: Record<string, unknown> } | null;
  access: 'owner' | 'gm' | 'view';
}

export async function characterView(db: Db, characterId: number, accountId: number): Promise<CharacterView | null> {
  const r = (
    await db.query<{
      state: CharacterState | null;
      account_id: number;
      campaign_id: number | null;
      name: string | null;
      status: 'pending' | 'approved' | null;
      warnings: string[] | null;
      settings: Record<string, unknown> | null;
      role: 'gm' | 'player' | null;
    }>(
      `SELECT ch.state, ch.account_id, cc.campaign_id, c.name, cc.status, cc.warnings, c.settings,
         CASE WHEN cc.campaign_id IS NOT NULL THEN gw.member_role(cc.campaign_id, $2) END AS role
       FROM gw.character ch
       LEFT JOIN gw.campaign_character cc ON cc.character_id = ch.character_id AND cc.status IN ('pending', 'approved')
       LEFT JOIN gw.campaign c ON c.campaign_id = cc.campaign_id
       WHERE ch.character_id = $1`,
      [characterId, accountId],
    )
  ).rows[0];
  if (!r?.state) return null;
  const access = r.account_id === accountId ? 'owner' : r.role === 'gm' ? 'gm' : r.role === 'player' && r.status === 'approved' ? 'view' : null;
  if (!access) return null;
  return {
    characterId,
    state: access === 'view' ? { ...r.state, notes: undefined } : r.state,
    campaign:
      r.campaign_id !== null ? { campaignId: r.campaign_id, name: r.name!, status: r.status!, warnings: r.warnings ?? [], settings: r.settings ?? {} } : null,
    access,
  };
}

/** What an invite link shows before joining. */
export async function invitePreview(
  db: Db,
  code: string,
  accountId: number,
): Promise<{ campaignId: number; name: string; gm: string | null; role: 'gm' | 'player' | null; ruleset?: 'talents' } | null> {
  const r = (
    await db.query<{ campaign_id: number; name: string; gm: string | null; role: 'gm' | 'player' | null; ruleset: string | null }>(
      `SELECT c.campaign_id, c.name, c.settings->>'ruleset' AS ruleset, gw.member_role(c.campaign_id, $2) AS role,
         (SELECT a.display_name FROM gw.campaign_member m JOIN gw.account a ON a.account_id = m.account_id
          WHERE m.campaign_id = c.campaign_id AND m.role = 'gm' ORDER BY m.joined LIMIT 1) AS gm
       FROM gw.campaign c
       WHERE c.invite_code = $1`,
      [code, accountId],
    )
  ).rows[0];
  return r ? { campaignId: r.campaign_id, name: r.name, gm: r.gm, role: r.role, ...played(r.ruleset) } : null;
}
