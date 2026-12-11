import type { CharacterSheet } from './character';
import { applyCharacterInPlace, type CharacterEvent, type CharacterState } from './charstream';
import {
  LIVE_EVENT_TYPES,
  type Board,
  type Creature,
  type CreatureStats,
  type GridMap,
  type LiveEvent,
  type SceneLogEvent,
  type SceneState,
} from './types';
import { applyLive, freshSlots, freshTurn, liveTarget } from './vitals';
import { SIZE_FT } from './grid';

/**
 * Everything an intent on a scene can read and change: the scene, and the
 * characters standing in it (loaded and locked by the server). Characters are
 * not copied into the scene; their vitals live on their own streams.
 */
export interface World {
  scene: SceneState;
  characters: Record<string, CharacterState>;
  /** The scene's map (immutable version, loaded by id), or the map being set up by scene.create. */
  map: GridMap | null;
}

/** An event and the stream it belongs to. */
export type Routed =
  | { stream: 'scene'; id: string; event: SceneLogEvent }
  | { stream: 'character'; id: string; event: CharacterEvent };

export function emptyScene(id: string): SceneState {
  return {
    id,
    campaignId: null,
    name: '',
    status: 'new',
    map: { id: '', width: 0, height: 0 },
    locked: false,
    mode: 'free',
    tokens: {},
    tokenOrder: [],
    monsters: {},
    combat: null,
    pending: null,
    effects: [],
    prompts: [],
    undo: [],
    settings: { reactionTimeoutSec: null, monsterReactions: 'ask', saveRolls: 'auto' },
    version: 0,
  };
}

/** Undo history kept per scene. */
export const UNDO_DEPTH = 10;

const LIVE = new Set<string>(LIVE_EVENT_TYPES);
const isLive = (e: SceneLogEvent): e is LiveEvent => LIVE.has(e.type);

export function applyScene(state: SceneState, event: SceneLogEvent): SceneState {
  const next = structuredClone(state);
  applySceneInPlace(next, event);
  return next;
}

export function replayScene(id: string, events: SceneLogEvent[]): SceneState {
  const s = emptyScene(id);
  for (const e of events) applySceneInPlace(s, e);
  return s;
}

/** Applies a routed event to the world, in place. */
export function applyRouted(w: World, r: Routed): void {
  if (r.stream === 'scene') applySceneInPlace(w.scene, r.event);
  else {
    const ch = w.characters[r.id];
    if (!ch) throw new Error(`event for character ${r.id}, which is not loaded`);
    applyCharacterInPlace(ch, r.event);
  }
}

/** apply: the only way a scene changes. Pure, no rules, no randomness. */
export function applySceneInPlace(s: SceneState, e: SceneLogEvent): void {
  if (isLive(e)) {
    const m = s.monsters[liveTarget(e)];
    if (!m) throw new Error(`vitals event for unknown monster ${liveTarget(e)}`);
    applyLive(m, e);
    s.version += 1;
    return;
  }
  const combat = () => {
    if (!s.combat) throw new Error(`${e.type} outside combat`);
    return s.combat;
  };
  switch (e.type) {
    case 'scene.created':
      s.id = e.id;
      s.campaignId = e.campaignId;
      s.name = e.name;
      s.map = structuredClone(e.map);
      s.settings = structuredClone(e.settings);
      s.status = 'open';
      break;
    case 'scene.locked':
      s.locked = e.locked;
      break;
    case 'token.placed':
      s.tokens[e.token.id] = structuredClone(e.token);
      s.tokenOrder = [...s.tokenOrder, e.token.id];
      if (e.monster) s.monsters[e.token.id] = structuredClone(e.monster);
      break;
    case 'token.removed':
      delete s.tokens[e.tokenId];
      delete s.monsters[e.tokenId];
      s.tokenOrder = s.tokenOrder.filter((id) => id !== e.tokenId);
      if (s.combat && e.combat) {
        s.combat.order = [...e.combat.order];
        s.combat.turnIndex = e.combat.turnIndex;
        delete s.combat.initiative[e.tokenId];
        delete s.combat.turns[e.tokenId];
        s.combat.surprised = s.combat.surprised.filter((id) => id !== e.tokenId);
      }
      break;
    case 'combat.started':
      s.mode = 'combat';
      s.combat = {
        round: 1,
        turnIndex: 0,
        order: [...e.order],
        initiative: Object.fromEntries(e.rolls.map((r) => [r.creatureId, r.total])),
        turns: Object.fromEntries(e.order.map((id) => [id, freshTurn()])),
        surprised: [...e.surprised],
      };
      s.undo = [];
      break;
    case 'combat.joined': {
      const c = combat();
      c.order = [...e.order];
      c.turnIndex = e.turnIndex;
      c.initiative[e.creatureId] = e.total;
      c.turns[e.creatureId] = freshTurn();
      break;
    }
    case 'combat.ended':
      s.mode = 'free';
      s.combat = null;
      s.pending = null;
      s.undo = [];
      break;
    case 'spell.cast': {
      const turn = s.combat?.turns[e.casterId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'effect.started':
      s.effects = [...s.effects, structuredClone(e.effect)];
      break;
    case 'effect.joined': {
      const fx = s.effects.find((x) => x.id === e.effectId);
      if (!fx) throw new Error(`effect.joined: unknown effect ${e.effectId}`);
      if (!fx.targets.includes(e.targetId)) fx.targets = [...fx.targets, e.targetId];
      break;
    }
    case 'effect.left': {
      const fx = s.effects.find((x) => x.id === e.effectId);
      if (!fx) throw new Error(`effect.left: unknown effect ${e.effectId}`);
      fx.targets = fx.targets.filter((id) => id !== e.targetId);
      break;
    }
    case 'effect.ended':
      s.effects = s.effects.filter((x) => x.id !== e.effectId);
      s.prompts = s.prompts.filter((p) => !('effectId' in p.then && p.then.effectId === e.effectId));
      break;
    case 'effect.timed': {
      const fx = s.effects.find((x) => x.id === e.effectId);
      if (!fx) throw new Error(`effect.timed: unknown effect ${e.effectId}`);
      fx.expires = e.expires ? { ...e.expires } : null;
      fx.roundsLeft = e.roundsLeft;
      break;
    }
    case 'save.prompted':
      s.prompts = [...s.prompts, structuredClone(e.prompt)];
      break;
    case 'save.closed':
      s.prompts = s.prompts.filter((p) => p.id !== e.promptId);
      break;
    case 'turn.started': {
      const c = combat();
      c.round = e.round;
      c.turnIndex = e.turnIndex;
      c.turns[e.creatureId] = freshTurn();
      s.undo = [];
      break;
    }
    case 'surprise.ended':
      combat().surprised = combat().surprised.filter((id) => id !== e.creatureId);
      break;
    case 'moved': {
      const t = s.tokens[e.creatureId];
      if (!t) throw new Error(`moved: unknown token ${e.creatureId}`);
      t.pos = { ...e.path[e.path.length - 1]! };
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.movementUsedFt += e.costFt;
      break;
    }
    case 'move.stopped':
      break;
    case 'stood': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.movementUsedFt += e.costFt;
      break;
    }
    case 'action.taken': {
      const turn = combat().turns[e.creatureId]!;
      turn.actionUsed = true;
      if (e.action === 'dash') turn.dashed = true;
      if (e.action === 'dodge') turn.dodging = true;
      if (e.action === 'disengage') turn.disengaged = true;
      break;
    }
    case 'attack.rolled': {
      if (e.spellId) break;
      const turn = combat().turns[e.attackerId]!;
      if (e.reaction) turn.reactionUsed = true;
      else {
        turn.actionUsed = true;
        turn.attacksMade += 1;
      }
      break;
    }
    case 'save.rolled':
      break;
    case 'reaction.pending':
      s.pending = structuredClone(e.reaction);
      break;
    case 'reaction.answered':
      if (!s.pending || s.pending.id !== e.reactionId) throw new Error('answer for a closed reaction');
      s.pending.answers[e.creatureId] = structuredClone(e.answer);
      break;
    case 'reaction.resolved':
      s.pending = null;
      break;
    case 'token.set':
      Object.assign(s.tokens[e.targetId]!, structuredClone(e.after));
      break;
    case 'monster.set':
      Object.assign(s.monsters[e.targetId]!, structuredClone(e.after));
      break;
    case 'combat.set': {
      const c = combat();
      if (e.after.initiative !== undefined) c.initiative[e.targetId] = e.after.initiative;
      if (e.after.turn) Object.assign(c.turns[e.targetId]!, e.after.turn);
      c.order = [...e.order];
      c.turnIndex = e.turnIndex;
      break;
    }
    case 'action.checkpoint':
      s.undo = [...s.undo, structuredClone(e.entry)].slice(-UNDO_DEPTH);
      break;
    case 'action.undone': {
      const r = e.restore;
      for (const [id, t] of Object.entries(r.tokens)) {
        if (t) s.tokens[id] = structuredClone(t);
        else delete s.tokens[id];
      }
      for (const [id, m] of Object.entries(r.monsters)) {
        if (m) s.monsters[id] = structuredClone(m);
        else delete s.monsters[id];
      }
      if (r.tokenOrder) s.tokenOrder = [...r.tokenOrder];
      if ('combat' in r) s.combat = structuredClone(r.combat ?? null);
      if ('pending' in r) s.pending = structuredClone(r.pending ?? null);
      if (r.effects) s.effects = structuredClone(r.effects);
      if (r.prompts) s.prompts = structuredClone(r.prompts);
      s.undo = s.undo.slice(0, -1);
      break;
    }
    default: {
      const never: never = e;
      throw new Error(`unknown scene event ${(never as SceneLogEvent).type}`);
    }
  }
  s.version += 1;
}

/* ================================================================== */
/* Views: what the rules see.                                          */
/* ================================================================== */

/** A character's combat stats, straight from its sheet. */
export function characterStats(sheet: CharacterSheet): CreatureStats {
  return {
    name: sheet.name,
    creatureType: 'humanoid',
    sizeFt: SIZE_FT[sheet.size],
    ac: sheet.ac.value,
    maxHp: sheet.maxHp,
    speedFt: sheet.speedFt,
    abilities: sheet.abilities,
    profBonus: sheet.profBonus,
    saveProfs: sheet.saveProfs,
    initiativeBonus: sheet.initiative,
    attacksPerAction: 1,
    attacks: sheet.attacks.map(({ source: _source, ...a }) => a),
    resist: sheet.resist,
    immune: [],
    vulnerable: [],
    conditionImmune: [],
    spellcasting: sheet.spellcasting ? structuredClone(sheet.spellcasting) : null,
  };
}

/**
 * The creature standing on token `id`: the token joined with its monster or
 * character and its turn state. Read-only; never mutate the result.
 */
export function creatureOf(w: World, id: string): Creature | null {
  const t = w.scene.tokens[id];
  if (!t) return null;
  let body: Omit<Creature, 'id' | 'kind' | 'side' | 'pos' | 'hidden' | 'inCombat' | 'initiative' | 'surprised' | 'turn' | 'concentratingOn' | 'attackDice' | 'saveDice'>;
  if (t.kind === 'monster') {
    const m = w.scene.monsters[id];
    if (!m) throw new Error(`token ${id} has no monster`);
    const { id: _id, sourceRef: _ref, ...rest } = m;
    body = { ...rest, slotsUsed: rest.slotsUsed ?? freshSlots() };
  } else {
    const ch = w.characters[id];
    if (!ch?.sheet || !ch.live) throw new Error(`character ${id} is on the scene but not loaded`);
    const { hitDice: _hd, ...vitals } = ch.live;
    body = { ...characterStats(ch.sheet), ...vitals, slotsUsed: vitals.slotsUsed ?? freshSlots(), controller: ch.ownerId };
  }
  const c = w.scene.combat;
  const inCombat = !!c && c.order.includes(id);
  return {
    ...body,
    id,
    kind: t.kind,
    side: t.side,
    pos: t.pos,
    hidden: t.hidden,
    inCombat,
    initiative: c?.initiative[id] ?? null,
    surprised: c?.surprised.includes(id) ?? false,
    turn: (inCombat && c!.turns[id]) || freshTurn(),
    concentratingOn: w.scene.effects.find((fx) => fx.concentration && fx.casterId === id)?.id ?? null,
    attackDice: w.scene.effects.filter((fx) => fx.mods.attackDice && fx.targets.includes(id)).map((fx) => ({ effectId: fx.id, dice: fx.mods.attackDice! })),
    saveDice: w.scene.effects.filter((fx) => fx.mods.saveDice && fx.targets.includes(id)).map((fx) => ({ effectId: fx.id, dice: fx.mods.saveDice! })),
  };
}

export function boardOf(w: World): Board {
  if (!w.map || w.map.id !== w.scene.map.id) throw new Error(`map ${w.scene.map.id} is not loaded`);
  const creatures: Record<string, Creature> = {};
  for (const id of w.scene.tokenOrder) creatures[id] = creatureOf(w, id)!;
  return { map: w.map, creatures };
}

/** Character ids standing in the scene: the characters the server must load for an intent. */
export function sceneCharacterIds(s: SceneState): string[] {
  return s.tokenOrder.filter((id) => s.tokens[id]?.kind === 'character');
}
