import { keptRolls, rollD20, rollDice, type D20Roll } from './dice';
import { checkPath, effectiveSpeed, fits, isAlive, movementBudget, occupantsAt, validateMap } from './grid';
import type { Rng } from './rng';
import { adjustDamage, attackContext, saveContext } from './rules';
import {
  RuleError,
  type Actor,
  type Combatant,
  type Condition,
  type DamagePart,
  type DamageRecord,
  type EncounterState,
  type GameEvent,
  type Intent,
  type OverrideFields,
  type TurnBudget,
} from './types';

/* ================================================================== */
/* apply: the only way state changes. Pure, no rules, no randomness.  */
/* ================================================================== */

export const freshTurn = (): TurnBudget => ({
  actionUsed: false,
  bonusUsed: false,
  reactionUsed: false,
  movementUsedFt: 0,
  attacksMade: 0,
  dashed: false,
  disengaged: false,
  dodging: false,
});

const freshDeath = () => ({ successes: 0, failures: 0, stable: false, dead: false });

export function emptyEncounter(id: string): EncounterState {
  return {
    id,
    name: '',
    status: 'new',
    round: 0,
    turnIndex: 0,
    order: [],
    combatants: {},
    map: { width: 1, height: 1, terrain: '.', diagonal: '5e' },
    version: 0,
  };
}

export function apply(state: EncounterState, event: GameEvent): EncounterState {
  const next = structuredClone(state);
  applyInPlace(next, event);
  return next;
}

export function replay(id: string, events: GameEvent[]): EncounterState {
  const s = emptyEncounter(id);
  for (const e of events) applyInPlace(s, e);
  return s;
}

function must(s: EncounterState, id: string): Combatant {
  const c = s.combatants[id];
  if (!c) throw new Error(`event refers to unknown combatant ${id}`);
  return c;
}

function applyInPlace(s: EncounterState, e: GameEvent): void {
  switch (e.type) {
    case 'encounter.created':
      s.id = e.id;
      s.name = e.name;
      s.map = structuredClone(e.map);
      s.status = 'setup';
      break;
    case 'combatant.added':
      s.combatants[e.combatant.id] = structuredClone(e.combatant);
      s.order = [...e.order];
      s.turnIndex = e.turnIndex;
      break;
    case 'combatant.removed':
      delete s.combatants[e.combatantId];
      s.order = [...e.order];
      s.turnIndex = e.turnIndex;
      break;
    case 'initiative.rolled':
      for (const r of e.rolls) must(s, r.combatantId).initiative = r.total;
      s.order = [...e.order];
      break;
    case 'encounter.started':
      s.status = 'active';
      s.round = 1;
      s.turnIndex = 0;
      break;
    case 'encounter.ended':
      s.status = 'ended';
      break;
    case 'turn.started': {
      s.round = e.round;
      s.turnIndex = e.turnIndex;
      const c = must(s, e.combatantId);
      c.turn = freshTurn();
      break;
    }
    case 'moved': {
      const c = must(s, e.combatantId);
      c.pos = { ...e.path[e.path.length - 1]! };
      c.turn.movementUsedFt += e.costFt;
      break;
    }
    case 'stood': {
      const c = must(s, e.combatantId);
      c.conditions = c.conditions.filter((k) => k !== 'prone');
      c.turn.movementUsedFt += e.costFt;
      break;
    }
    case 'action.taken': {
      const c = must(s, e.combatantId);
      c.turn.actionUsed = true;
      if (e.action === 'dash') c.turn.dashed = true;
      if (e.action === 'dodge') c.turn.dodging = true;
      if (e.action === 'disengage') c.turn.disengaged = true;
      break;
    }
    case 'attack.rolled': {
      const a = must(s, e.attackerId);
      a.turn.actionUsed = true;
      a.turn.attacksMade += 1;
      break;
    }
    case 'damage.dealt': {
      const t = must(s, e.targetId);
      t.tempHp = e.tempHpAfter;
      t.hp = e.hpAfter;
      break;
    }
    case 'save.rolled':
      break;
    case 'condition.added': {
      const t = must(s, e.targetId);
      if (!t.conditions.includes(e.condition)) t.conditions = [...t.conditions, e.condition];
      break;
    }
    case 'condition.removed': {
      const t = must(s, e.targetId);
      t.conditions = t.conditions.filter((k) => k !== e.condition);
      break;
    }
    case 'combatant.downed': {
      const c = must(s, e.combatantId);
      if (e.dying) c.death = freshDeath();
      break;
    }
    case 'death.save': {
      const c = must(s, e.combatantId);
      c.death.successes = e.successes;
      c.death.failures = e.failures;
      c.death.stable = false;
      break;
    }
    case 'death.outcome': {
      const c = must(s, e.combatantId);
      if (e.outcome === 'stable') c.death.stable = true;
      else c.death.dead = true;
      break;
    }
    case 'hp.healed': {
      const t = must(s, e.targetId);
      t.hp = e.hpAfter;
      if (e.hpBefore === 0 && e.hpAfter > 0) t.death = freshDeath();
      break;
    }
    case 'gm.override': {
      const c = must(s, e.combatantId);
      const wasDown = c.hp === 0;
      Object.assign(c, structuredClone(e.after));
      if (wasDown && c.hp > 0) c.death = freshDeath();
      break;
    }
    default: {
      const never: never = e;
      throw new Error(`unknown event ${(never as GameEvent).type}`);
    }
  }
  s.version += 1;
}

/* ================================================================== */
/* decide: validate an intent against the rules and produce events.   */
/* ================================================================== */

export interface DecideContext {
  actor: Actor;
  rng: Rng;
}

export type DecideResult =
  | { ok: true; events: GameEvent[]; state: EncounterState }
  | { ok: false; error: { code: RuleError['code']; message: string } };

type Emit = (e: GameEvent) => void;

interface Ctx extends DecideContext {
  s: EncounterState;
  emit: Emit;
}

export function decide(state: EncounterState, intent: Intent, ctx: DecideContext): DecideResult {
  const s = structuredClone(state);
  const events: GameEvent[] = [];
  const emit: Emit = (e) => {
    events.push(e);
    applyInPlace(s, e);
  };
  try {
    const handler = HANDLERS[intent?.type as Intent['type']] as ((c: Ctx, i: Intent) => void) | undefined;
    if (!handler) throw new RuleError('invalid', `unknown intent "${String(intent?.type)}"`);
    handler({ ...ctx, s, emit }, intent);
  } catch (err) {
    if (err instanceof RuleError) return { ok: false, error: { code: err.code, message: err.message } };
    throw err;
  }
  return { ok: true, events, state: s };
}

/* ---------------- guards ---------------- */

const fail = (code: RuleError['code'], msg: string): never => {
  throw new RuleError(code, msg);
};

function gmOnly(c: Ctx) {
  if (c.actor.role !== 'gm') fail('forbidden', 'only the GM can do that');
}

function status(c: Ctx, ...allowed: EncounterState['status'][]) {
  if (!allowed.includes(c.s.status)) fail('wrong_status', `not allowed while the encounter is ${c.s.status}`);
}

function get(c: Ctx, id: string): Combatant {
  return c.s.combatants[id] ?? fail('unknown_combatant', `no combatant "${id}"`);
}

/** The combatant must be the one whose turn it is, and the actor must control it (or be GM). */
function acting(c: Ctx, id: string): Combatant {
  status(c, 'active');
  const who = get(c, id);
  if (c.s.order[c.s.turnIndex] !== id) fail('not_your_turn', `it is not ${who.name}'s turn`);
  if (c.actor.role !== 'gm' && who.controller !== c.actor.userId) fail('forbidden', `you do not control ${who.name}`);
  return who;
}

/* ---------------- shared resolution steps ---------------- */

function rollInitiative(c: Ctx, who: Combatant) {
  const roll = rollD20(c.rng);
  return { combatantId: who.id, roll, bonus: who.initiativeBonus, total: roll.natural + who.initiativeBonus, tiebreak: c.rng.int(1000) };
}

function sortOrder(c: Ctx, entries: { id: string; total: number; bonus: number; tiebreak: number }[]): string[] {
  return [...entries]
    .sort((a, b) => b.total - a.total || b.bonus - a.bonus || b.tiebreak - a.tiebreak)
    .map((e) => e.id);
}

function addCondition(c: Ctx, target: Combatant, condition: Condition, sourceId: string | null) {
  if (target.conditionImmune.includes(condition)) return;
  if (!target.conditions.includes(condition)) c.emit({ type: 'condition.added', targetId: target.id, condition, sourceId });
}

function removeCondition(c: Ctx, target: Combatant, condition: Condition) {
  if (target.conditions.includes(condition)) c.emit({ type: 'condition.removed', targetId: target.id, condition });
}

function rollDamage(c: Ctx, target: Combatant, parts: DamagePart[], crit: boolean): DamageRecord[] {
  return parts.map((p) => {
    const r = rollDice(p.dice, c.rng, { doubleDice: crit });
    const raw = Math.max(0, r.total + p.bonus);
    return { type: p.type, dice: p.dice, rolls: keptRolls(r), bonus: p.bonus, raw, ...adjustDamage(target, p, raw) };
  });
}

/** Applies damage, then handles dropping to 0 HP, dying, death and massive damage. */
function dealDamage(c: Ctx, sourceId: string | null, targetId: string, parts: DamageRecord[], crit: boolean) {
  const t = get(c, targetId);
  const total = parts.reduce((n, p) => n + p.applied, 0);
  const absorbed = Math.min(t.tempHp, total);
  const toHp = total - absorbed;
  const hpBefore = t.hp;
  const hpAfter = Math.max(0, hpBefore - toHp);
  const overflow = toHp - hpBefore;
  c.emit({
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
      c.emit({ type: 'combatant.downed', combatantId: t.id, dying: false });
      c.emit({ type: 'death.outcome', combatantId: t.id, outcome: 'dead' });
    }
    return;
  }

  if (t.death.dead) return;
  if (hpBefore === 0) {
    // Damage while dying: a failed death save (two on a critical hit), or instant death.
    if (toHp >= t.maxHp) {
      c.emit({ type: 'death.outcome', combatantId: t.id, outcome: 'massive-damage' });
      return;
    }
    const failures = Math.min(3, t.death.failures + (crit ? 2 : 1));
    c.emit({ type: 'death.save', combatantId: t.id, cause: 'damage', roll: null, successes: t.death.successes, failures });
    if (failures >= 3) c.emit({ type: 'death.outcome', combatantId: t.id, outcome: 'dead' });
    return;
  }
  if (hpAfter === 0) {
    if (overflow >= t.maxHp) {
      c.emit({ type: 'combatant.downed', combatantId: t.id, dying: false });
      c.emit({ type: 'death.outcome', combatantId: t.id, outcome: 'massive-damage' });
      return;
    }
    c.emit({ type: 'combatant.downed', combatantId: t.id, dying: true });
    addCondition(c, t, 'unconscious', sourceId);
    addCondition(c, t, 'prone', sourceId);
  }
}

function heal(c: Ctx, target: Combatant, amount: number) {
  if (!isAlive(target) || target.death.dead) fail('target_dead', `${target.name} is dead`);
  const hpAfter = Math.min(target.maxHp, target.hp + amount);
  c.emit({ type: 'hp.healed', targetId: target.id, amount, hpBefore: target.hp, hpAfter });
  if (target.hp > 0) removeCondition(c, target, 'unconscious');
}

function savingThrow(c: Ctx, target: Combatant, ability: Combatant['saveProfs'][number], dc: number): boolean {
  const sc = saveContext(target, ability);
  let roll: D20Roll | null = null;
  let total = 0;
  let success = false;
  if (!sc.autoFail) {
    roll = rollD20(c.rng, sc.mode);
    total = roll.natural + sc.bonus;
    success = total >= dc;
  }
  c.emit({ type: 'save.rolled', targetId: target.id, ability, dc, roll, bonus: sc.bonus, total, success, autoFail: sc.autoFail });
  return success;
}

/** Starts the turn at `index`, skipping the dead; rolls death saves for the dying. */
function startTurnFrom(c: Ctx, index: number, round: number) {
  const n = c.s.order.length;
  if (!n) return;
  let i = index;
  let r = round;
  for (let tries = 0; tries < n; tries++) {
    if (i >= n) {
      i = 0;
      r += 1;
    }
    const who = c.s.combatants[c.s.order[i]!];
    if (who && !who.death.dead && isAlive(who)) break;
    i += 1;
  }
  if (i >= n) {
    i = 0;
    r += 1;
  }
  const id = c.s.order[i]!;
  c.emit({ type: 'turn.started', combatantId: id, round: r, turnIndex: i });
  const who = get(c, id);
  if (who.kind === 'character' && who.hp === 0 && !who.death.dead && !who.death.stable) deathSave(c, who);
}

function deathSave(c: Ctx, who: Combatant) {
  const roll = rollD20(c.rng);
  let { successes, failures } = who.death;
  if (roll.natural === 20) {
    c.emit({ type: 'death.save', combatantId: who.id, cause: 'roll', roll, successes, failures });
    heal(c, who, 1);
    return;
  }
  if (roll.natural === 1) failures += 2;
  else if (roll.natural >= 10) successes += 1;
  else failures += 1;
  successes = Math.min(3, successes);
  failures = Math.min(3, failures);
  c.emit({ type: 'death.save', combatantId: who.id, cause: 'roll', roll, successes, failures });
  if (failures >= 3) c.emit({ type: 'death.outcome', combatantId: who.id, outcome: 'dead' });
  else if (successes >= 3) c.emit({ type: 'death.outcome', combatantId: who.id, outcome: 'stable' });
}

/* ---------------- intent handlers ---------------- */

type Handlers = { [K in Intent['type']]: (c: Ctx, i: Extract<Intent, { type: K }>) => void };

const OVERRIDABLE: (keyof OverrideFields)[] = ['name', 'hp', 'maxHp', 'tempHp', 'ac', 'pos', 'conditions', 'speedFt', 'hidden', 'controller', 'side'];

const HANDLERS: Handlers = {
  'encounter.create'(c, i) {
    gmOnly(c);
    status(c, 'new');
    validateMap(i.map);
    const name = String(i.name ?? '').trim().slice(0, 120) || 'Encounter';
    c.emit({ type: 'encounter.created', id: c.s.id, name, map: i.map });
  },

  'combatant.add'(c, i) {
    gmOnly(c);
    status(c, 'setup', 'active');
    const init = i.combatant;
    if (!init?.id || typeof init.id !== 'string' || init.id.length > 64) fail('invalid', 'combatant needs an id');
    if (c.s.combatants[init.id]) fail('invalid', `combatant "${init.id}" already exists`);
    if (!Number.isInteger(init.size) || init.size < 1 || init.size > 4) fail('invalid', 'size must be 1-4 squares');
    if (!fits(c.s.map, init.pos, init.size)) fail('blocked', 'that space is not open floor');
    if (occupantsAt(c.s, init.pos, init.size).length) fail('occupied', 'that space is taken');
    if (!(init.maxHp > 0) || init.hp < 0 || init.hp > init.maxHp) fail('invalid', 'bad hit points');
    const combatant: Combatant = {
      ...structuredClone(init),
      tempHp: init.tempHp ?? 0,
      conditions: init.conditions ?? [],
      hidden: init.hidden ?? false,
      initiative: null,
      turn: freshTurn(),
      death: freshDeath(),
    };
    let order = c.s.order;
    let turnIndex = c.s.turnIndex;
    if (c.s.status === 'active') {
      // Joining mid-fight: roll initiative now and slot in without changing whose turn it is.
      const r = rollInitiative(c, combatant);
      combatant.initiative = r.total;
      const current = order[turnIndex];
      const entries = [...order.map((id) => c.s.combatants[id]!), combatant].map((x) => ({
        id: x.id,
        total: x.initiative ?? 0,
        bonus: x.initiativeBonus,
        tiebreak: x.id === combatant.id ? r.tiebreak : 500,
      }));
      order = sortOrder(c, entries);
      turnIndex = current ? order.indexOf(current) : 0;
    } else {
      order = [...order, combatant.id];
    }
    c.emit({ type: 'combatant.added', combatant, order, turnIndex });
  },

  'combatant.remove'(c, i) {
    gmOnly(c);
    get(c, i.combatantId);
    const idx = c.s.order.indexOf(i.combatantId);
    const order = c.s.order.filter((id) => id !== i.combatantId);
    let turnIndex = c.s.turnIndex;
    const wasCurrent = c.s.status === 'active' && idx === turnIndex;
    if (idx !== -1 && idx < turnIndex) turnIndex -= 1;
    if (turnIndex >= order.length) turnIndex = 0;
    c.emit({ type: 'combatant.removed', combatantId: i.combatantId, order, turnIndex });
    if (wasCurrent && order.length) startTurnFrom(c, turnIndex, c.s.round);
  },

  'encounter.start'(c) {
    gmOnly(c);
    status(c, 'setup');
    // Roll in `order` (the order they were added), never object-key order:
    // JSONB storage reorders keys, and replays must hand out dice identically.
    const all = c.s.order.map((id) => get(c, id));
    if (!all.length) fail('invalid', 'add combatants first');
    const rolls = all.map((x) => rollInitiative(c, x));
    const order = sortOrder(c, rolls.map((r) => ({ id: r.combatantId, total: r.total, bonus: r.bonus, tiebreak: r.tiebreak })));
    c.emit({ type: 'initiative.rolled', rolls, order });
    c.emit({ type: 'encounter.started' });
    startTurnFrom(c, 0, 1);
  },

  'encounter.end'(c) {
    gmOnly(c);
    status(c, 'setup', 'active');
    c.emit({ type: 'encounter.ended' });
  },

  move(c, i) {
    const who = acting(c, i.combatantId);
    if (effectiveSpeed(who) === 0) fail('cannot_move', `${who.name} cannot move right now`);
    const { costFt, provokedBy } = checkPath(c.s, who, i.path);
    const left = movementBudget(who);
    if (costFt > left) fail('not_enough_movement', `that move costs ${costFt} ft; ${left} ft left`);
    c.emit({ type: 'moved', combatantId: who.id, from: { ...who.pos }, path: i.path.map((p) => ({ x: p.x, y: p.y })), costFt, provokedBy });
  },

  stand(c, i) {
    const who = acting(c, i.combatantId);
    if (!who.conditions.includes('prone')) fail('invalid', `${who.name} is not prone`);
    const cost = Math.floor(effectiveSpeed(who) / 2);
    if (effectiveSpeed(who) === 0 || cost > movementBudget(who)) fail('not_enough_movement', 'standing up takes half your speed');
    c.emit({ type: 'stood', combatantId: who.id, costFt: cost });
  },

  action(c, i) {
    const who = acting(c, i.combatantId);
    if (who.hp === 0 || (who.conditions.some((k) => ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'].includes(k))))
      fail('incapacitated', `${who.name} cannot act`);
    if (who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    if (!['dash', 'dodge', 'disengage'].includes(i.action)) fail('invalid', 'unknown action');
    c.emit({ type: 'action.taken', combatantId: who.id, action: i.action });
  },

  attack(c, i) {
    const a = acting(c, i.attackerId);
    if (a.turn.attacksMade === 0 && a.turn.actionUsed) fail('no_action', `${a.name} has already used their action`);
    if (a.turn.attacksMade >= a.attacksPerAction) fail('no_attacks_left', `${a.name} has no attacks left this action`);
    const ctx = attackContext(c.s, a.id, i.targetId, i.attackId);
    const t = get(c, i.targetId);
    const roll = rollD20(c.rng, ctx.mode);
    const total = roll.natural + ctx.attack.toHit;
    let outcome: 'hit' | 'crit' | 'miss' = roll.natural === 20 ? 'crit' : roll.natural === 1 ? 'miss' : total >= t.ac ? 'hit' : 'miss';
    if (outcome === 'hit' && ctx.autoCrit) outcome = 'crit';
    c.emit({
      type: 'attack.rolled',
      attackerId: a.id,
      targetId: t.id,
      attackId: ctx.attack.id,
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
    dealDamage(c, a.id, t.id, rollDamage(c, t, ctx.attack.damage, crit), crit);
    const rider = ctx.attack.onHit;
    const after = get(c, t.id);
    if (rider && isAlive(after) && !after.death.dead && !after.conditions.includes(rider.condition) && !after.conditionImmune.includes(rider.condition)) {
      if (!savingThrow(c, after, rider.save.ability, rider.save.dc)) addCondition(c, after, rider.condition, a.id);
    }
  },

  'turn.end'(c, i) {
    acting(c, i.combatantId);
    startTurnFrom(c, c.s.turnIndex + 1, c.s.round);
  },

  heal(c, i) {
    gmOnly(c);
    const t = get(c, i.targetId);
    if (!Number.isInteger(i.amount) || i.amount < 1 || i.amount > 10000) fail('invalid', 'amount must be a positive whole number');
    heal(c, t, i.amount);
  },

  'gm.override'(c, i) {
    gmOnly(c);
    const who = get(c, i.combatantId);
    const set = i.set ?? {};
    const keys = Object.keys(set) as (keyof OverrideFields)[];
    if (!keys.length) fail('invalid', 'nothing to change');
    for (const k of keys) if (!OVERRIDABLE.includes(k)) fail('invalid', `cannot override "${k}"`);
    const num = (v: unknown, min: number) => typeof v === 'number' && Number.isInteger(v) && v >= min;
    if ('hp' in set && !num(set.hp, 0)) fail('invalid', 'hp must be a whole number ≥ 0');
    if ('maxHp' in set && !num(set.maxHp, 1)) fail('invalid', 'maxHp must be ≥ 1');
    if ('tempHp' in set && !num(set.tempHp, 0)) fail('invalid', 'tempHp must be ≥ 0');
    if ('ac' in set && !num(set.ac, 0)) fail('invalid', 'ac must be ≥ 0');
    if ('speedFt' in set && !num(set.speedFt, 0)) fail('invalid', 'speed must be ≥ 0');
    if ('pos' in set) {
      const p = set.pos!;
      if (!num(p?.x, 0) || !num(p?.y, 0) || p.x + who.size > c.s.map.width || p.y + who.size > c.s.map.height)
        fail('invalid', 'position is off the map');
    }
    const before: OverrideFields = {};
    const after: OverrideFields = {};
    for (const k of keys) {
      (before as Record<string, unknown>)[k] = structuredClone(who[k]);
      (after as Record<string, unknown>)[k] = structuredClone(set[k]);
    }
    c.emit({ type: 'gm.override', combatantId: who.id, before, after, reason: i.reason?.slice(0, 500) ?? null });
  },
};
