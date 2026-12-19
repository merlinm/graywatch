/*
 * What the selected creature can do to a creature or a point, and why not.
 * Each option is a dry run of the real intent through the same engine the
 * server uses, so the reasons shown are the reasons the server would give.
 * Nothing is rolled for real: the dry run's dice are thrown away.
 */

import {
  slotCap,
  aimsAtPoint,
  aimsToward,
  attackContext,
  checkPath,
  decideScene,
  seededRng,
  spell,
  targetCount,
  type Actor,
  type Board,
  type Cell,
  type Creature,
  type SceneIntent,
  type SpellDef,
  type World,
} from '@graywatch/engine';

export interface Option {
  label: string;
  /** Extra detail: range, long range, advantage. Never the target's AC or odds. */
  note: string;
  /** Why it cannot be done now; null when it can. */
  reason: string | null;
  /** What picking it does; none for a row that only opens `sub`. */
  intent?: SceneIntent;
  /** A further menu (the spells of one slot level). */
  sub?: Option[];
}

/** An attack's edge: advantage or disadvantage, and why (each side's reasons; both at once cancel). */
export interface Edge {
  mode: 'advantage' | 'disadvantage';
  why: string[];
}

/**
 * The edge the first attack roll of an intent would have (an attack, or a
 * spell's attack): a dry run as the GM, so no roll of the player's own is
 * waited for. Null with neither (or both), or no attack roll in it.
 */
export function edgeOf(world: World, intent: SceneIntent): Edge | null {
  const r = decideScene(world, intent, { actor: { userId: 'preview', role: 'gm' }, rng: seededRng(1), now: Date.now() });
  if (!r.ok) return null;
  for (const x of r.events) {
    if (x.event.type !== 'attack.rolled') continue;
    const { advantage, disadvantage } = x.event;
    if (advantage.length && !disadvantage.length) return { mode: 'advantage', why: advantage };
    if (disadvantage.length && !advantage.length) return { mode: 'disadvantage', why: disadvantage };
    return null;
  }
  return null;
}

/** Runs an intent without keeping anything: null if allowed, else the reason. */
export function dryRun(world: World, actor: Actor, intent: SceneIntent): string | null {
  const r = decideScene(world, intent, { actor, rng: seededRng(1), now: Date.now() });
  return r.ok ? null : r.error.message;
}

const longRange = (a: { kind: string; rangeFt?: [number, number] }, dist: number) => a.kind === 'ranged' && !!a.rangeFt && dist > a.rangeFt[0];

/**
 * Is the next attack `who` makes a Follow-Through (Kengo Disciple): its
 * attacks with the Attack action spent, and Haste's extra one too?
 */
export function followThroughNow(who: Creature): boolean {
  const t = who.turn;
  if (!who.traits?.kengo?.followThrough || t.followThrough || t.attacksMade === 0 || t.attacksMade < who.attacksPerAction) return false;
  return !(who.hasted && !t.hasteUsed);
}

/** The attacks `who` has against `target` (or only the one named), each allowed or not, with why. */
export function attackOptions(world: World, actor: Actor, board: Board, who: Creature, target: Creature, only?: string): Option[] {
  const follow = followThroughNow(who);
  return who.attacks
    .filter((a) => only === undefined || a.id === only)
    .map((a) => {
      const intent: SceneIntent = { type: 'attack', attackerId: who.id, targetId: target.id, attackId: a.id, ...(follow ? { followThrough: true } : {}) };
      let note = a.kind === 'ranged' && a.rangeFt ? `${a.rangeFt[0]}/${a.rangeFt[1]} ft` : `reach ${a.reachFt ?? 5} ft`;
      try {
        const ctx = attackContext(board, who.id, target.id, a.id);
        const bits = [`${ctx.distanceFt} ft`];
        if (longRange(a, ctx.distanceFt)) bits.push('long range');
        if (ctx.advantage.length) bits.push(`advantage: ${ctx.advantage.join(', ')}`);
        const dis = ctx.disadvantage.filter((d) => !/long range/i.test(d) || !longRange(a, ctx.distanceFt));
        if (dis.length) bits.push(`disadvantage: ${dis.join(', ')}`);
        note = bits.join(' · ');
      } catch {
        /* the dry run below gives the reason */
      }
      return { label: follow ? `${a.name} · Follow-Through (1 ki)` : a.name, note, reason: dryRun(world, actor, intent), intent };
    });
}

/** Everyone `who` can attack with an attack right now, nearest first. */
export function attackTargets(world: World, actor: Actor, board: Board, who: Creature, attackId: string): { target: Creature; option: Option }[] {
  return Object.values(board.creatures)
    .filter((t) => t.id !== who.id && t.hp > 0)
    .map((t) => ({ target: t, option: attackOptions(world, actor, board, who, t, attackId)[0] }))
    .filter((x): x is { target: Creature; option: Option } => !!x.option && !x.option.reason)
    .sort((a, b) => Math.hypot(a.target.pos.x - who.pos.x, a.target.pos.y - who.pos.y) - Math.hypot(b.target.pos.x - who.pos.x, b.target.pos.y - who.pos.y));
}

const rangeText = (s: SpellDef) => (s.rangeFt === 'self' ? 'self' : s.rangeFt === 'touch' ? 'touch' : `${s.rangeFt} ft`);
const lowestSlot = (who: Creature, s: SpellDef) => {
  if (s.level === 0) return 0;
  for (let l = s.level; l < (who.spellcasting?.slots.length ?? 0); l++) if ((who.spellcasting!.slots[l] ?? 0) - (who.slotsUsed[l] ?? 0) > 0) return l;
  return s.level;
};

/**
 * The spells `who` could cast at a creature or a point. A creature: single-
 * target and dart spells aim at it, areas centre on it (or point at it).
 * A point: only area spells.
 */
export function spellOptions(world: World, actor: Actor, who: Creature, at: { creature: Creature } | { point: Cell }): Option[] {
  const spells = (who.spellcasting?.spells ?? []).map((id) => spell(id)).filter((s): s is SpellDef => !!s);
  const out: Option[] = [];
  for (const s of spells) {
    const slot = lowestSlot(who, s);
    const t = s.target;
    let intent: SceneIntent;
    if ('creature' in at) {
      const id = at.creature.id;
      if (t.kind === 'self' || t.kind === 'foes') {
        if (id !== who.id) continue;
        intent = { type: 'cast', casterId: who.id, spellId: s.id, slot };
      } else if (t.kind === 'darts') intent = { type: 'cast', casterId: who.id, spellId: s.id, slot, targets: Array(targetCount(s, slot)).fill(id) };
      else if (t.kind === 'creatures') intent = { type: 'cast', casterId: who.id, spellId: s.id, slot, targets: [id] };
      else if (aimsAtPoint(t)) intent = { type: 'cast', casterId: who.id, spellId: s.id, slot, point: at.creature.pos };
      else intent = { type: 'cast', casterId: who.id, spellId: s.id, slot, toward: at.creature.pos };
    } else {
      if (aimsAtPoint(t)) intent = { type: 'cast', casterId: who.id, spellId: s.id, slot, point: at.point };
      else if (aimsToward(t)) intent = { type: 'cast', casterId: who.id, spellId: s.id, slot, toward: at.point };
      else continue;
    }
    let reason = dryRun(world, actor, intent);
    /* A spell for several targets is fine with one picked so far: the rest are chosen next. */
    if (reason && /takes( up to)? \d+ target/.test(reason)) reason = null;
    const area = areaText(s);
    out.push({ label: s.name, note: [s.level ? `level ${slot}` : 'cantrip', rangeText(s), area].filter(Boolean).join(' · '), reason, intent });
  }
  return out;
}

/*
 * Errors about the caster (turn, action, slot, mode), as against the target:
 * those are what keeps a spell from the cast menu. The target is chosen after.
 */
const CASTER_CODES = new Set([
  'unknown_spell',
  'not_your_turn',
  'wrong_mode',
  'reaction_pending',
  'forbidden',
  'incapacitated',
  'no_action',
  'no_slot',
  'no_ki',
  'locked',
]);

/** Why `who` cannot cast the spell with a slot of this level now, whatever it is aimed at; null if it can. */
export function castReady(world: World, actor: Actor, who: Creature, s: SpellDef, slot: number): string | null {
  const t = s.target;
  const aim = aimsAtPoint(t) ? { point: who.pos } : aimsToward(t) ? { toward: { x: who.pos.x + 5, y: who.pos.y } } : { targets: [] as string[] };
  const r = decideScene(world, { type: 'cast', casterId: who.id, spellId: s.id, slot, ...aim }, { actor, rng: seededRng(1), now: Date.now() });
  return r.ok || !CASTER_CODES.has(r.error.code) ? null : r.error.message;
}

/**
 * The cast menu: one row per slot level `who` has (and Cantrips), each
 * opening the spells that level can cast, lower-level ones upcast with it.
 * Picking a spell starts aiming it; nothing is cast from the menu itself.
 * Spells that cannot be cast now (their action spent, no slot left) are left out.
 */
export function castMenu(world: World, actor: Actor, who: Creature): Option[] {
  const sc = who.spellcasting;
  if (!sc) return [];
  const known = sc.spells.map((id) => spell(id)).filter((s): s is SpellDef => !!s);
  const rows: Option[] = [];
  const spellsAt = (level: number) =>
    known
      .filter((s) => (level === 0 ? s.level === 0 : s.level > 0 && s.level <= level))
      .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name))
      /* A spell with forms to pick (Protection from Energy's damage type) is listed once per form. */
      .flatMap((s): Option[] =>
        (s.variants?.length ? s.variants : [null]).map((v) => ({
          label: v ? `${s.name}: ${v.label}` : s.name,
          note: [level > 0 && s.level < level ? `level ${s.level}, upcast` : '', rangeText(s), areaText(s)].filter(Boolean).join(' · '),
          reason: castReady(world, actor, who, s, level),
          intent: { type: 'cast', casterId: who.id, spellId: s.id, slot: level, ...(v ? { variant: v.id } : {}) },
        })),
      )
      /* Only what can be cast now: not a spell whose action is spent, nor one out of combat range of use. */
      .filter((o) => !o.reason);
  const cantrips = spellsAt(0);
  if (cantrips.length) rows.push({ label: 'Cantrips', note: 'no slot', reason: null, sub: cantrips });
  for (let l = 1; l < sc.slots.length; l++) {
    const max = slotCap(who, l);
    if (!max) continue;
    const sub = spellsAt(l);
    if (!sub.length) continue;
    const left = max - (who.slotsUsed[l] ?? 0);
    if (left <= 0) continue;
    rows.push({ label: `Level ${l}`, note: `${left} of ${max} slots left`, reason: null, sub });
  }
  return rows;
}

function areaText(s: SpellDef): string {
  const t = s.target;
  if (t.kind === 'sphere') return `${t.radiusFt} ft radius`;
  if (t.kind === 'cone') return `${t.lengthFt} ft cone`;
  if (t.kind === 'cube' || t.kind === 'square') return `${t.sizeFt} ft cube`;
  if (t.kind === 'line') return `${t.lengthFt} ft line`;
  const z = s.steps.find((st) => st.op === 'zone');
  if (z?.op === 'zone') return `${z.radiusFt} ft radius`;
  return '';
}

/** Where a move first leaves an enemy's reach, and who would get an opportunity attack. */
export function provocation(board: Board, who: Creature, path: Cell[], inFight: boolean): { at: Cell; by: string[] } | null {
  if (!inFight || who.turn.disengaged || !path.length) return null;
  try {
    const check = checkPath(board, who, path, { provoke: true });
    const leave = check.firstLeave;
    if (!leave) return null;
    return { at: leave.travelled.at(-1) ?? who.pos, by: check.provokedBy };
  } catch {
    return null;
  }
}
