import { keptRolls, rollD20, rollDice, type D20Roll } from './dice';
import { checkPath, effectiveSpeed, fits, isAlive, isIncapacitated, movementBudget, occupantsAt, validateMap } from './grid';
import type { Rng } from './rng';
import { adjustDamage, attackContext, saveContext } from './rules';
import { applyRouted, boardOf, characterStats, creatureOf, type Routed, type World } from './scene';
import {
  CONDITIONS,
  RuleError,
  type Ability,
  type Actor,
  type Board,
  type Cell,
  type CombatFields,
  type Condition,
  type Creature,
  type DamagePart,
  type DamageRecord,
  type GmSetFields,
  type InitiativeRoll,
  type LiveEvent,
  type Monster,
  type MonsterFields,
  type PendingReaction,
  type ReactionAnswer,
  type SceneEvent,
  type SceneIntent,
  type ScenePatch,
  type SceneSettings,
  type StandingOrder,
  type TokenFields,
  type UndoEntry,
  type Vitals,
} from './types';
import { freshDeath, pickVitals } from './vitals';

/* ================================================================== */
/* decide: validate an intent against the rules and produce events.   */
/* Events go to the stream that owns what they change: the scene, or  */
/* a character standing in it.                                        */
/* ================================================================== */

export interface SceneDecideContext {
  actor: Actor;
  rng: Rng;
  /** Epoch ms, for reaction deadlines. The server passes the clock; recorded in events, so replay never reads it. */
  now?: number;
  /** For scene.create: set by the server from the campaign, never by the client. */
  create?: { campaignId: string | null; settings?: Partial<SceneSettings> };
}

export type SceneDecideResult =
  | { ok: true; events: Routed[]; world: World }
  | { ok: false; error: { code: RuleError['code']; message: string } };

interface Ctx extends SceneDecideContext {
  now: number;
  w: World;
  emit(r: Routed): void;
}

/** Actions the GM can take back (within the current turn). */
const UNDOABLE = new Set<SceneIntent['type']>(['move', 'stand', 'action', 'attack', 'reaction.respond', 'reaction.expire', 'heal']);

export function decideScene(world: World, intent: SceneIntent, ctx: SceneDecideContext): SceneDecideResult {
  const w = structuredClone(world);
  const events: Routed[] = [];
  const c: Ctx = {
    ...ctx,
    now: ctx.now ?? 0,
    w,
    emit(r) {
      events.push(r);
      applyRouted(w, r);
    },
  };
  try {
    const handler = HANDLERS[intent?.type as SceneIntent['type']] as ((c: Ctx, i: SceneIntent) => void) | undefined;
    if (!handler) fail('invalid', `unknown intent "${String(intent?.type)}"`);
    if (intent.type !== 'scene.create') {
      if (w.scene.status !== 'open') fail('wrong_status', 'the scene has not been set up');
      if (w.map?.id !== w.scene.map.id) throw new Error(`map ${w.scene.map.id} is not loaded`);
    }
    handler!(c, intent);
    if (UNDOABLE.has(intent.type)) checkpoint(c, world, intent.type);
  } catch (err) {
    if (err instanceof RuleError) return { ok: false, error: { code: err.code, message: err.message } };
    throw err;
  }
  return { ok: true, events, world: w };
}

/* ---------------- emitting ---------------- */

function scene(c: Ctx, e: SceneEvent) {
  c.emit({ stream: 'scene', id: c.w.scene.id, event: e });
}

/** A vitals event goes to whoever owns the creature: its character stream, or the scene for a monster. */
function live(c: Ctx, creatureId: string, e: LiveEvent) {
  const t = c.w.scene.tokens[creatureId];
  if (t?.kind === 'character') c.emit({ stream: 'character', id: creatureId, event: e });
  else c.emit({ stream: 'scene', id: c.w.scene.id, event: e });
}

/* ---------------- guards ---------------- */

const fail = (code: RuleError['code'], msg: string): never => {
  throw new RuleError(code, msg);
};

const sortIds = (ids: Iterable<string>) => [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

function gmOnly(c: Ctx) {
  if (c.actor.role !== 'gm') fail('forbidden', 'only the GM can do that');
}

function inMode(c: Ctx, mode: 'free' | 'combat') {
  if (c.w.scene.mode !== mode) fail('wrong_mode', mode === 'combat' ? 'only during combat (the GM starts it)' : 'not during combat');
}

function noPending(c: Ctx) {
  if (c.w.scene.pending) fail('reaction_pending', 'waiting for a reaction');
}

function board(c: Ctx): Board {
  return boardOf(c.w);
}

function view(c: Ctx, id: string): Creature {
  return (typeof id === 'string' && creatureOf(c.w, id)) || fail('unknown_creature', `nothing called "${String(id).slice(0, 64)}" is on this scene`);
}

function controls(c: Ctx, who: Creature): boolean {
  return c.actor.role === 'gm' || (who.controller !== null && who.controller === c.actor.userId);
}

function control(c: Ctx, who: Creature) {
  if (!controls(c, who)) fail('forbidden', `you do not control ${who.name}`);
}

/** In combat: it must be this creature's turn, nothing pending, and the actor must control it (or be GM). */
function acting(c: Ctx, id: string): Creature {
  inMode(c, 'combat');
  noPending(c);
  const who = view(c, id);
  const cb = c.w.scene.combat!;
  if (cb.order[cb.turnIndex] !== id) fail('not_your_turn', `it is not ${who.name}'s turn`);
  control(c, who);
  return who;
}

/* ---------------- shared resolution steps ---------------- */

function rollInitiative(c: Ctx, who: Creature): InitiativeRoll {
  const roll = rollD20(c.rng);
  return { creatureId: who.id, roll, bonus: who.initiativeBonus, total: roll.natural + who.initiativeBonus, tiebreak: c.rng.int(1000) };
}

function sortOrder(entries: { id: string; total: number; bonus: number; tiebreak: number }[]): string[] {
  return [...entries].sort((a, b) => b.total - a.total || b.bonus - a.bonus || b.tiebreak - a.tiebreak).map((e) => e.id);
}

function addCondition(c: Ctx, target: Creature, condition: Condition, sourceId: string | null) {
  if (target.conditionImmune.includes(condition)) return;
  if (!view(c, target.id).conditions.includes(condition)) live(c, target.id, { type: 'condition.added', targetId: target.id, condition, sourceId });
}

function removeCondition(c: Ctx, target: Creature, condition: Condition) {
  if (view(c, target.id).conditions.includes(condition)) live(c, target.id, { type: 'condition.removed', targetId: target.id, condition });
}

function rollDamage(c: Ctx, target: Creature, parts: DamagePart[], crit: boolean): DamageRecord[] {
  return parts.map((p) => {
    const r = rollDice(p.dice, c.rng, { doubleDice: crit });
    const raw = Math.max(0, r.total + p.bonus);
    return { type: p.type, dice: p.dice, rolls: keptRolls(r), bonus: p.bonus, raw, ...adjustDamage(target, p, raw) };
  });
}

/** Applies damage, then handles dropping to 0 HP, dying, death and massive damage. */
function dealDamage(c: Ctx, sourceId: string | null, targetId: string, parts: DamageRecord[], crit: boolean) {
  const t = view(c, targetId);
  const total = parts.reduce((n, p) => n + p.applied, 0);
  const absorbed = Math.min(t.tempHp, total);
  const toHp = total - absorbed;
  const hpBefore = t.hp;
  const hpAfter = Math.max(0, hpBefore - toHp);
  const overflow = toHp - hpBefore;
  live(c, t.id, {
    type: 'damage.dealt',
    sourceId,
    targetId,
    crit,
    parts,
    total,
    tempHpBefore: t.tempHp,
    tempHpAfter: t.tempHp - absorbed,
    hpBefore,
    hpAfter,
  });
  if (toHp <= 0) return;

  if (t.kind === 'monster') {
    if (hpBefore > 0 && hpAfter === 0) {
      live(c, t.id, { type: 'creature.downed', creatureId: t.id, dying: false });
      live(c, t.id, { type: 'death.outcome', creatureId: t.id, outcome: 'dead' });
    }
    return;
  }

  if (t.death.dead) return;
  if (hpBefore === 0) {
    // Damage while dying: a failed death save (two on a critical hit), or instant death.
    if (toHp >= t.maxHp) {
      live(c, t.id, { type: 'death.outcome', creatureId: t.id, outcome: 'massive-damage' });
      return;
    }
    const failures = Math.min(3, t.death.failures + (crit ? 2 : 1));
    live(c, t.id, { type: 'death.save', creatureId: t.id, cause: 'damage', roll: null, successes: t.death.successes, failures });
    if (failures >= 3) live(c, t.id, { type: 'death.outcome', creatureId: t.id, outcome: 'dead' });
    return;
  }
  if (hpAfter === 0) {
    if (overflow >= t.maxHp) {
      live(c, t.id, { type: 'creature.downed', creatureId: t.id, dying: false });
      live(c, t.id, { type: 'death.outcome', creatureId: t.id, outcome: 'massive-damage' });
      return;
    }
    live(c, t.id, { type: 'creature.downed', creatureId: t.id, dying: true });
    addCondition(c, t, 'unconscious', sourceId);
    addCondition(c, t, 'prone', sourceId);
  }
}

function heal(c: Ctx, target: Creature, amount: number) {
  if (!isAlive(target) || target.death.dead) fail('target_dead', `${target.name} is dead`);
  const hpAfter = Math.min(target.maxHp, target.hp + amount);
  live(c, target.id, { type: 'hp.healed', targetId: target.id, amount, hpBefore: target.hp, hpAfter });
  if (hpAfter > 0) removeCondition(c, target, 'unconscious');
}

function savingThrow(c: Ctx, target: Creature, ability: Ability, dc: number): boolean {
  const sc = saveContext(target, ability);
  let roll: D20Roll | null = null;
  let total = 0;
  let success = false;
  if (!sc.autoFail) {
    roll = rollD20(c.rng, sc.mode);
    total = roll.natural + sc.bonus;
    success = total >= dc;
  }
  scene(c, { type: 'save.rolled', targetId: target.id, ability, dc, roll, bonus: sc.bonus, total, success, autoFail: sc.autoFail });
  return success;
}

/** Rolls one attack and its consequences. Turn order and action economy are the caller's business. */
function resolveAttack(c: Ctx, attackerId: string, targetId: string, attackId: string, reaction: boolean) {
  const ctx = attackContext(board(c), attackerId, targetId, attackId);
  const t = view(c, targetId);
  const roll = rollD20(c.rng, ctx.mode);
  const total = roll.natural + ctx.attack.toHit;
  let outcome: 'hit' | 'crit' | 'miss' = roll.natural === 20 ? 'crit' : roll.natural === 1 ? 'miss' : total >= t.ac ? 'hit' : 'miss';
  if (outcome === 'hit' && ctx.autoCrit) outcome = 'crit';
  scene(c, {
    type: 'attack.rolled',
    attackerId,
    targetId,
    attackId: ctx.attack.id,
    reaction,
    roll,
    toHit: ctx.attack.toHit,
    total,
    targetAc: t.ac,
    outcome,
    advantage: ctx.advantage,
    disadvantage: ctx.disadvantage,
  });
  if (outcome === 'miss') return;
  const crit = outcome === 'crit';
  dealDamage(c, attackerId, targetId, rollDamage(c, t, ctx.attack.damage, crit), crit);
  const rider = ctx.attack.onHit;
  const after = view(c, targetId);
  if (rider && isAlive(after) && !after.death.dead && !after.conditions.includes(rider.condition) && !after.conditionImmune.includes(rider.condition)) {
    if (!savingThrow(c, after, rider.save.ability, rider.save.dc)) addCondition(c, after, rider.condition, attackerId);
  }
}

/**
 * Starts the turn at `index`: skips the dead, passes surprised creatures'
 * first turn, and rolls death saves for dying characters.
 */
function startTurnFrom(c: Ctx, index: number, round: number) {
  const n = c.w.scene.combat?.order.length ?? 0;
  if (!n) return;
  let i = index;
  let r = round;
  for (let guard = 0; guard < 2 * n + 2; guard++) {
    if (i >= n) {
      i = 0;
      r += 1;
    }
    const id = c.w.scene.combat!.order[i]!;
    const who = creatureOf(c.w, id);
    if (!who || who.death.dead || !isAlive(who)) {
      i += 1;
      continue;
    }
    scene(c, { type: 'turn.started', creatureId: id, round: r, turnIndex: i });
    if (who.surprised) {
      scene(c, { type: 'surprise.ended', creatureId: id });
      i += 1;
      continue;
    }
    if (who.kind === 'character' && who.hp === 0 && !who.death.stable) deathSave(c, who);
    return;
  }
}

function deathSave(c: Ctx, who: Creature) {
  const roll = rollD20(c.rng);
  let { successes, failures } = who.death;
  if (roll.natural === 20) {
    live(c, who.id, { type: 'death.save', creatureId: who.id, cause: 'roll', roll, successes, failures });
    heal(c, who, 1);
    return;
  }
  if (roll.natural === 1) failures += 2;
  else if (roll.natural >= 10) successes += 1;
  else failures += 1;
  successes = Math.min(3, successes);
  failures = Math.min(3, failures);
  live(c, who.id, { type: 'death.save', creatureId: who.id, cause: 'roll', roll, successes, failures });
  if (failures >= 3) live(c, who.id, { type: 'death.outcome', creatureId: who.id, outcome: 'dead' });
  else if (successes >= 3) live(c, who.id, { type: 'death.outcome', creatureId: who.id, outcome: 'stable' });
}

/** Rolls initiative for a creature arriving mid-fight and slots it in without changing whose turn it is. */
function joinCombat(c: Ctx, who: Creature) {
  const cb = c.w.scene.combat!;
  if (cb.order.includes(who.id)) fail('invalid', `${who.name} is already in the fight`);
  const r = rollInitiative(c, who);
  const current = cb.order[cb.turnIndex];
  const entries = [
    ...cb.order.map((id) => ({ id, total: cb.initiative[id] ?? 0, bonus: view(c, id).initiativeBonus, tiebreak: 500 })),
    { id: who.id, total: r.total, bonus: r.bonus, tiebreak: r.tiebreak },
  ];
  const order = sortOrder(entries);
  scene(c, { type: 'combat.joined', ...r, order, turnIndex: current ? order.indexOf(current) : 0 });
}

/* ---------------- movement and reactions ---------------- */

/**
 * Moves along `path` in combat. If a step would leave a hostile creature's
 * reach, the mover halts in the square it is leaving and a reaction window
 * opens; the rest of the path continues once every reactor has answered.
 */
function combatMove(c: Ctx, moverId: string, path: Cell[], asked: string[]) {
  const who = view(c, moverId);
  if (effectiveSpeed(who) === 0) fail('cannot_move', `${who.name} cannot move right now`);
  const check = checkPath(board(c), who, path, { provoke: !who.turn.disengaged, ignore: asked });
  const left = movementBudget(who);
  if (check.costFt > left) fail('not_enough_movement', `that move costs ${check.costFt} ft; ${left} ft left`);
  const stop = check.firstLeave;
  if (!stop) {
    scene(c, { type: 'moved', creatureId: moverId, from: { ...who.pos }, path: path.map((p) => ({ x: p.x, y: p.y })), costFt: check.costFt });
    return;
  }
  if (stop.travelled.length) scene(c, { type: 'moved', creatureId: moverId, from: { ...who.pos }, path: stop.travelled, costFt: stop.costFt });
  openReaction(c, moverId, stop.remaining, stop.leaves, asked);
}

function standingOrder(c: Ctx, reactorId: string): StandingOrder {
  const t = c.w.scene.tokens[reactorId];
  if (t?.kind === 'character') return c.w.characters[reactorId]?.reactionOrders['opportunity-attack'] ?? 'ask';
  return c.w.scene.settings.monsterReactions;
}

/** The first melee attack that can reach the target right now, if any. */
function reactionAttack(c: Ctx, reactorId: string, targetId: string): string | null {
  const b = board(c);
  for (const a of b.creatures[reactorId]?.attacks ?? []) {
    if (a.kind !== 'melee') continue;
    try {
      attackContext(b, reactorId, targetId, a.id);
      return a.id;
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
    }
  }
  return null;
}

function openReaction(c: Ctx, moverId: string, remaining: Cell[], reactors: string[], asked: string[]) {
  const timeout = c.w.scene.settings.reactionTimeoutSec;
  const reaction: PendingReaction = {
    id: `r${c.w.scene.version + 1}`,
    kind: 'opportunity-attack',
    moverId,
    remaining,
    reactors: sortIds(reactors),
    asked: sortIds(new Set([...asked, ...reactors])),
    answers: {},
    deadline: timeout === null ? null : c.now + timeout * 1000,
  };
  scene(c, { type: 'reaction.pending', reaction });
  for (const r of reaction.reactors) {
    const order = standingOrder(c, r);
    if (order === 'ask') continue;
    const attackId = order === 'always' ? reactionAttack(c, r, moverId) : null;
    answer(c, reaction.id, r, { take: attackId !== null, attackId, by: 'order' });
  }
  maybeResolve(c);
}

function answer(c: Ctx, reactionId: string, creatureId: string, a: ReactionAnswer) {
  scene(c, { type: 'reaction.answered', reactionId, creatureId, answer: a });
}

/** Once everyone has answered: make the attacks taken, close the window, and continue the move. */
function maybeResolve(c: Ctx) {
  const p = c.w.scene.pending;
  if (!p || !p.reactors.every((r) => p.answers[r])) return;
  const pending = structuredClone(p);
  for (const r of pending.reactors) {
    const a = pending.answers[r]!;
    if (!a.take || !a.attackId) continue;
    const reactor = creatureOf(c.w, r);
    const mover = creatureOf(c.w, pending.moverId);
    if (!reactor || !mover || mover.death.dead || !isAlive(mover)) continue;
    if (reactor.turn.reactionUsed || isIncapacitated(reactor) || reactor.hp === 0) continue;
    try {
      resolveAttack(c, r, pending.moverId, a.attackId, true);
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
    }
  }
  scene(c, { type: 'reaction.resolved', reactionId: pending.id });
  const mover = creatureOf(c.w, pending.moverId);
  if (!mover) return;
  try {
    combatMove(c, pending.moverId, pending.remaining, pending.asked);
  } catch (err) {
    if (!(err instanceof RuleError)) throw err;
    scene(c, { type: 'move.stopped', creatureId: pending.moverId, reason: err.message });
  }
}

/* ---------------- undo ---------------- */

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Records what the action changed, as the values to put back, so the GM can undo it. */
function checkpoint(c: Ctx, before: World, label: string) {
  const b = before.scene;
  const a = c.w.scene;
  const restore: ScenePatch = { tokens: {}, monsters: {} };
  let changed = false;
  for (const id of sortIds(new Set([...Object.keys(b.tokens), ...Object.keys(a.tokens)]))) {
    if (!deepEqual(b.tokens[id], a.tokens[id])) {
      restore.tokens[id] = structuredClone(b.tokens[id] ?? null);
      changed = true;
    }
  }
  for (const id of sortIds(new Set([...Object.keys(b.monsters), ...Object.keys(a.monsters)]))) {
    if (!deepEqual(b.monsters[id], a.monsters[id])) {
      restore.monsters[id] = structuredClone(b.monsters[id] ?? null);
      changed = true;
    }
  }
  if (!deepEqual(b.tokenOrder, a.tokenOrder)) restore.tokenOrder = [...b.tokenOrder];
  if (!deepEqual(b.combat, a.combat)) {
    restore.combat = structuredClone(b.combat);
    changed = true;
  }
  if (!deepEqual(b.pending, a.pending)) {
    restore.pending = structuredClone(b.pending);
    changed = true;
  }
  const characters: Record<string, Vitals> = {};
  for (const id of sortIds(Object.keys(c.w.characters))) {
    const was = before.characters[id]?.live;
    const now = c.w.characters[id]!.live;
    if (was && now && !deepEqual(pickVitals(was), pickVitals(now))) {
      characters[id] = pickVitals(was);
      changed = true;
    }
  }
  if (!changed) return;
  const entry: UndoEntry = { label, restore, characters };
  scene(c, { type: 'action.checkpoint', entry });
}

/* ---------------- GM edits ---------------- */

const VITAL_KEYS = ['hp', 'tempHp', 'conditions'] as const;
const TOKEN_KEYS = ['pos', 'hidden', 'side'] as const;
const MONSTER_KEYS = ['name', 'ac', 'maxHp', 'speedFt'] as const;
const TURN_KEYS = ['movementUsedFt', 'actionUsed', 'bonusUsed', 'reactionUsed'] as const;
const SETTABLE = new Set<string>([...VITAL_KEYS, ...TOKEN_KEYS, ...MONSTER_KEYS, ...TURN_KEYS, 'initiative']);

function gmSet(c: Ctx, who: Creature, set: GmSetFields, reason: string | null) {
  const keys = Object.keys(set ?? {});
  if (!keys.length) fail('invalid', 'nothing to change');
  for (const k of keys) if (!SETTABLE.has(k)) fail('invalid', `cannot set "${k.slice(0, 40)}"`);
  const has = (k: string) => k in set;
  const num = (v: unknown, min: number) => typeof v === 'number' && Number.isInteger(v) && v >= min;
  const bool = (v: unknown) => typeof v === 'boolean';
  if (has('hp') && !num(set.hp, 0)) fail('invalid', 'hp must be a whole number ≥ 0');
  if (has('tempHp') && !num(set.tempHp, 0)) fail('invalid', 'tempHp must be ≥ 0');
  if (has('conditions') && (!Array.isArray(set.conditions) || set.conditions.some((k) => !CONDITIONS.includes(k)) || new Set(set.conditions).size !== set.conditions.length))
    fail('invalid', 'conditions must be a list of distinct condition names');
  if (has('pos')) {
    const p = set.pos!;
    if (!num(p?.x, 0) || !num(p?.y, 0) || p.x > c.w.scene.map.width || p.y > c.w.scene.map.height) fail('invalid', 'position is off the map');
  }
  if (has('hidden') && !bool(set.hidden)) fail('invalid', 'hidden is true or false');
  if (has('side') && !['party', 'foe', 'neutral'].includes(set.side as string)) fail('invalid', 'side is party, foe or neutral');
  if (MONSTER_KEYS.some(has)) {
    if (who.kind !== 'monster') fail('invalid', `${who.name}'s ${MONSTER_KEYS.filter(has).join(', ')} come from the character sheet`);
    if (has('name') && (typeof set.name !== 'string' || !set.name.trim() || set.name.length > 120)) fail('invalid', 'name must be 1-120 characters');
    if (has('ac') && !num(set.ac, 0)) fail('invalid', 'ac must be ≥ 0');
    if (has('maxHp') && !num(set.maxHp, 1)) fail('invalid', 'maxHp must be ≥ 1');
    if (has('speedFt') && !num(set.speedFt, 0)) fail('invalid', 'speed must be ≥ 0');
  }
  if (has('initiative') || TURN_KEYS.some(has)) {
    if (!who.inCombat) fail('wrong_mode', `${who.name} is not in combat`);
    if (has('initiative') && !Number.isInteger(set.initiative)) fail('invalid', 'initiative must be a whole number');
    if (has('movementUsedFt') && !num(set.movementUsedFt, 0)) fail('invalid', 'movementUsedFt must be ≥ 0');
    for (const k of ['actionUsed', 'bonusUsed', 'reactionUsed'] as const) if (has(k) && !bool(set[k])) fail('invalid', `${k} is true or false`);
  }
  const maxHp = has('maxHp') ? set.maxHp! : who.maxHp;
  if (has('hp') && set.hp! > maxHp) fail('invalid', `hp cannot exceed max HP (${maxHp})`);

  const pick = <K extends string>(ks: readonly K[], from: Record<string, unknown>) =>
    Object.fromEntries(ks.filter(has).map((k) => [k, structuredClone(from[k])])) as Record<K, never>;

  if (VITAL_KEYS.some(has)) {
    const before: Partial<Vitals> = pick(VITAL_KEYS, who as unknown as Record<string, unknown>);
    const after: Partial<Vitals> = pick(VITAL_KEYS, set as Record<string, unknown>);
    live(c, who.id, { type: 'vitals.set', targetId: who.id, before, after, cause: 'gm', reason });
  }
  if (TOKEN_KEYS.some(has)) {
    const before: TokenFields = pick(TOKEN_KEYS, who as unknown as Record<string, unknown>);
    const after: TokenFields = pick(TOKEN_KEYS, set as Record<string, unknown>);
    scene(c, { type: 'token.set', targetId: who.id, before, after, reason });
  }
  if (MONSTER_KEYS.some(has)) {
    const before: MonsterFields = pick(MONSTER_KEYS, who as unknown as Record<string, unknown>);
    const after: MonsterFields = pick(MONSTER_KEYS, set as Record<string, unknown>);
    scene(c, { type: 'monster.set', targetId: who.id, before, after, reason });
  }
  if (has('initiative') || TURN_KEYS.some(has)) {
    const cb = c.w.scene.combat!;
    const before: CombatFields = {};
    const after: CombatFields = {};
    if (has('initiative')) {
      before.initiative = cb.initiative[who.id];
      after.initiative = set.initiative!;
    }
    if (TURN_KEYS.some(has)) {
      before.turn = pick(TURN_KEYS, cb.turns[who.id] as unknown as Record<string, unknown>);
      after.turn = pick(TURN_KEYS, set as Record<string, unknown>);
    }
    // A new initiative re-sorts the order; ties keep their current relative order. Whose turn it is stays put.
    const current = cb.order[cb.turnIndex];
    const init = { ...cb.initiative, ...(has('initiative') ? { [who.id]: set.initiative! } : {}) };
    const order = has('initiative')
      ? cb.order
          .map((id, i) => ({ id, i, total: init[id] ?? 0 }))
          .sort((x, y) => y.total - x.total || x.i - y.i)
          .map((x) => x.id)
      : [...cb.order];
    scene(c, { type: 'combat.set', targetId: who.id, before, after, order, turnIndex: current ? order.indexOf(current) : 0, reason });
  }
}

/* ---------------- intent handlers ---------------- */

type Handlers = { [K in SceneIntent['type']]: (c: Ctx, i: Extract<SceneIntent, { type: K }>) => void };

const isCell = (p: unknown): p is Cell => !!p && Number.isInteger((p as Cell).x) && Number.isInteger((p as Cell).y);

const HANDLERS: Handlers = {
  'scene.create'(c, i) {
    gmOnly(c);
    if (c.w.scene.status !== 'new') fail('wrong_status', 'the scene already exists');
    const map = c.w.map;
    if (!map || map.id !== i.mapId) fail('invalid', 'unknown map');
    validateMap(map!);
    const name = String(i.name ?? '').trim().slice(0, 120) || 'Scene';
    const settings: SceneSettings = { reactionTimeoutSec: null, monsterReactions: 'ask', ...(c.create?.settings ?? {}) };
    scene(c, { type: 'scene.created', id: c.w.scene.id, campaignId: c.create?.campaignId ?? null, name, map: { id: map!.id, width: map!.width, height: map!.height }, settings });
  },

  'scene.lock'(c, i) {
    gmOnly(c);
    if (typeof i.locked !== 'boolean') fail('invalid', 'locked is true or false');
    scene(c, { type: 'scene.locked', locked: i.locked });
  },

  'token.place'(c, i) {
    gmOnly(c);
    if (!isCell(i.pos)) fail('invalid', 'pos needs integer x and y');
    if (!!i.monster === !!i.characterId) fail('invalid', 'place either a monster or a character');
    const s = c.w.scene;
    const side = i.side ?? (i.monster ? 'foe' : 'party');
    if (!['party', 'foe', 'neutral'].includes(side)) fail('invalid', 'side is party, foe or neutral');
    let monster: Monster | null = null;
    let id: string;
    let size = 5;
    if (i.monster) {
      const init = i.monster;
      id = init.id;
      if (!id || typeof id !== 'string' || id.length > 64) fail('invalid', 'a monster needs an id');
      if (s.tokens[id] || c.w.characters[id]) fail('invalid', `"${id}" is already on this scene`);
      if (![5, 10, 15, 20].includes(init.sizeFt)) fail('invalid', 'sizeFt must be 5, 10, 15 or 20');
      const hp = init.hp ?? init.maxHp;
      if (!(init.maxHp > 0) || !Number.isInteger(hp) || hp < 0 || hp > init.maxHp) fail('invalid', 'bad hit points');
      const { hp: _hp, tempHp, conditions, controller, ...stats } = structuredClone(init);
      monster = { ...stats, controller: controller ?? null, hp, tempHp: tempHp ?? 0, conditions: conditions ?? [], death: freshDeath() };
      size = init.sizeFt;
    } else {
      id = i.characterId!;
      const ch = c.w.characters[id] ?? fail('unknown_creature', 'that character is not available');
      if (ch.status !== 'active' || !ch.sheet || !ch.live) fail('invalid', `${ch.build.details.name || 'the character'} is not finished yet`);
      if (s.campaignId && (ch.campaign?.id !== s.campaignId || ch.campaign.status !== 'approved'))
        fail('forbidden', `${ch.sheet!.name} is not an approved character in this campaign`);
      if (ch.sceneId) fail('invalid', ch.sceneId === s.id ? `${ch.sheet!.name} is already here` : `${ch.sheet!.name} is on another scene`);
      size = characterStats(ch.sheet!).sizeFt;
    }
    if (!fits(board(c).map, i.pos, size)) fail('blocked', 'that space is not open floor');
    if (occupantsAt(board(c), i.pos, size).length) fail('occupied', 'that space is taken');
    scene(c, { type: 'token.placed', token: { id, kind: monster ? 'monster' : 'character', pos: { x: i.pos.x, y: i.pos.y }, side, hidden: i.hidden === true }, monster });
    if (!monster) c.emit({ stream: 'character', id, event: { type: 'character.placed', sceneId: s.id } });
    if (s.mode === 'combat' && i.joinCombat !== false) joinCombat(c, view(c, id));
  },

  'token.remove'(c, i) {
    gmOnly(c);
    noPending(c);
    const who = view(c, i.tokenId);
    const cb = c.w.scene.combat;
    let patch: { order: string[]; turnIndex: number } | null = null;
    let wasCurrent = false;
    if (cb && cb.order.includes(who.id)) {
      const idx = cb.order.indexOf(who.id);
      const order = cb.order.filter((id) => id !== who.id);
      let turnIndex = cb.turnIndex;
      wasCurrent = idx === turnIndex;
      if (idx < turnIndex) turnIndex -= 1;
      if (turnIndex >= order.length) turnIndex = 0;
      patch = { order, turnIndex };
    }
    scene(c, { type: 'token.removed', tokenId: who.id, combat: patch });
    if (who.kind === 'character') c.emit({ stream: 'character', id: who.id, event: { type: 'character.left', sceneId: c.w.scene.id } });
    if (wasCurrent && patch?.order.length) startTurnFrom(c, patch.turnIndex, cb!.round);
  },

  'combat.start'(c, i) {
    gmOnly(c);
    inMode(c, 'free');
    // Roll in a fixed order (the given list, else placement order), never
    // object-key order: JSONB storage reorders keys, and replays must hand
    // out dice identically.
    const ids = i.participants ?? c.w.scene.tokenOrder.filter((id) => {
      const x = view(c, id);
      return isAlive(x) && !x.death.dead;
    });
    if (!Array.isArray(ids) || !ids.length) fail('invalid', 'nobody to fight');
    if (new Set(ids).size !== ids.length) fail('invalid', 'participants listed twice');
    const who = ids.map((id) => view(c, id));
    const surprised = i.surprised ?? [];
    if (!Array.isArray(surprised) || surprised.some((id) => !ids.includes(id))) fail('invalid', 'only participants can be surprised');
    const rolls = who.map((x) => rollInitiative(c, x));
    const order = sortOrder(rolls.map((r) => ({ id: r.creatureId, total: r.total, bonus: r.bonus, tiebreak: r.tiebreak })));
    scene(c, { type: 'combat.started', rolls, order, surprised: sortIds(new Set(surprised)) });
    startTurnFrom(c, 0, 1);
  },

  'combat.join'(c, i) {
    gmOnly(c);
    inMode(c, 'combat');
    joinCombat(c, view(c, i.creatureId));
  },

  'combat.end'(c) {
    gmOnly(c);
    inMode(c, 'combat');
    scene(c, { type: 'combat.ended' });
  },

  move(c, i) {
    const who = view(c, i.creatureId);
    if (c.w.scene.mode === 'combat' && who.inCombat) {
      acting(c, who.id);
      combatMove(c, who.id, i.path, []);
      return;
    }
    // Free movement: no turn order, no speed limit; walls and creatures still block.
    noPending(c);
    control(c, who);
    if (c.w.scene.locked && c.actor.role !== 'gm') fail('locked', 'the GM has locked movement');
    if (effectiveSpeed(who) === 0) fail('cannot_move', `${who.name} cannot move right now`);
    const check = checkPath(board(c), who, i.path);
    scene(c, { type: 'moved', creatureId: who.id, from: { ...who.pos }, path: i.path.map((p) => ({ x: p.x, y: p.y })), costFt: check.costFt });
  },

  stand(c, i) {
    const who = view(c, i.creatureId);
    if (!who.conditions.includes('prone')) fail('invalid', `${who.name} is not prone`);
    if (c.w.scene.mode === 'combat' && who.inCombat) {
      acting(c, who.id);
      const cost = Math.floor(effectiveSpeed(who) / 2);
      if (effectiveSpeed(who) === 0 || cost > movementBudget(who)) fail('not_enough_movement', 'standing up takes half your speed');
      scene(c, { type: 'stood', creatureId: who.id, costFt: cost });
    } else {
      noPending(c);
      control(c, who);
      if (effectiveSpeed(who) === 0) fail('cannot_move', `${who.name} cannot stand right now`);
      scene(c, { type: 'stood', creatureId: who.id, costFt: 0 });
    }
    removeCondition(c, who, 'prone');
  },

  action(c, i) {
    const who = acting(c, i.creatureId);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    if (!['dash', 'dodge', 'disengage'].includes(i.action)) fail('invalid', 'unknown action');
    scene(c, { type: 'action.taken', creatureId: who.id, action: i.action });
  },

  attack(c, i) {
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'attacks happen in combat; ask the GM to start it');
    const a = acting(c, i.attackerId);
    if (a.turn.attacksMade === 0 && a.turn.actionUsed) fail('no_action', `${a.name} has already used their action`);
    if (a.turn.attacksMade >= a.attacksPerAction) fail('no_attacks_left', `${a.name} has no attacks left this action`);
    view(c, i.targetId);
    resolveAttack(c, a.id, i.targetId, i.attackId, false);
  },

  'reaction.respond'(c, i) {
    const p = c.w.scene.pending ?? fail('invalid', 'no reaction is waiting');
    if (p.id !== i.reactionId) fail('invalid', 'that reaction prompt is closed');
    if (!p.reactors.includes(i.creatureId)) fail('invalid', 'that creature was not asked');
    if (p.answers[i.creatureId]) fail('invalid', 'already answered');
    const who = view(c, i.creatureId);
    control(c, who);
    let attackId: string | null = null;
    if (i.take === true) {
      attackId = i.attackId ?? reactionAttack(c, who.id, p.moverId);
      const attack = who.attacks.find((x) => x.id === attackId);
      if (!attackId || !attack) fail('out_of_reach', `${who.name} has no attack that can reach`);
      if (attack!.kind !== 'melee') fail('invalid', 'an opportunity attack is a melee attack');
      attackContext(board(c), who.id, p.moverId, attackId!);
    } else if (i.take !== false) fail('invalid', 'take is true or false');
    answer(c, p.id, who.id, { take: attackId !== null, attackId, by: who.controller === c.actor.userId ? 'controller' : 'gm' });
    maybeResolve(c);
  },

  'reaction.expire'(c, i) {
    const p = c.w.scene.pending ?? fail('invalid', 'no reaction is waiting');
    if (p.id !== i.reactionId) fail('invalid', 'that reaction prompt is closed');
    if (c.actor.role !== 'gm' && (p.deadline === null || c.now < p.deadline)) fail('invalid', 'the reaction prompt has not timed out yet');
    for (const r of p.reactors) if (!p.answers[r]) answer(c, p.id, r, { take: false, attackId: null, by: 'timeout' });
    maybeResolve(c);
  },

  'turn.end'(c, i) {
    acting(c, i.creatureId);
    const cb = c.w.scene.combat!;
    startTurnFrom(c, cb.turnIndex + 1, cb.round);
  },

  heal(c, i) {
    gmOnly(c);
    const t = view(c, i.targetId);
    if (!Number.isInteger(i.amount) || i.amount < 1 || i.amount > 10000) fail('invalid', 'amount must be a positive whole number');
    heal(c, t, i.amount);
  },

  'gm.set'(c, i) {
    gmOnly(c);
    gmSet(c, view(c, i.targetId), i.set, typeof i.reason === 'string' ? i.reason.slice(0, 500) : null);
  },

  'gm.turn'(c, i) {
    gmOnly(c);
    inMode(c, 'combat');
    noPending(c);
    const cb = c.w.scene.combat!;
    const idx = cb.order.indexOf(i.creatureId);
    if (idx === -1) fail('unknown_creature', 'that creature is not in the fight');
    scene(c, { type: 'turn.started', creatureId: i.creatureId, round: cb.round, turnIndex: idx });
  },

  'action.undo'(c) {
    gmOnly(c);
    const entry = c.w.scene.undo.at(-1) ?? fail('invalid', 'nothing to undo this turn');
    scene(c, { type: 'action.undone', label: entry.label, restore: structuredClone(entry.restore) });
    for (const id of sortIds(Object.keys(entry.characters))) {
      const ch = c.w.characters[id];
      if (!ch?.live) continue;
      const after = structuredClone(entry.characters[id]!);
      c.emit({ stream: 'character', id, event: { type: 'vitals.set', targetId: id, before: pickVitals(ch.live), after, cause: 'undo', reason: `undo ${entry.label}` } });
    }
  },
};
