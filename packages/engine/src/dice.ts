import type { Rng } from './rng';

/** Standard notation: `2d6+3`, `1d20-1`, `4d6kh3`, `2d20kl1`, `d%`, `1d8+1d6+2`. */
export interface DiceTerm {
  sign: 1 | -1;
  count: number;
  sides: number;
  keep?: { mode: 'h' | 'l'; n: number };
}
export interface ConstTerm {
  sign: 1 | -1;
  value: number;
}
export type ParsedTerm = DiceTerm | ConstTerm;

export interface RolledDiceTerm extends DiceTerm {
  rolls: number[];
  /** Indexes into `rolls` that count toward the total. */
  kept: number[];
}
export type RolledTerm = RolledDiceTerm | ConstTerm;

export interface DiceResult {
  expr: string;
  total: number;
  terms: RolledTerm[];
}

export class DiceError extends Error {}

const MAX_COUNT = 100;
const MAX_SIDES = 1000;

export const isDice = (t: ParsedTerm): t is DiceTerm => 'sides' in t;

export function parseDice(expr: string): ParsedTerm[] {
  const e = expr
    .trim()
    .toLowerCase()
    .replace(/\s*([+-])\s*/g, '$1');
  if (!e || e.length > 80 || /\s/.test(e)) throw new DiceError(`invalid dice expression "${expr}"`);
  const re = /([+-])?(?:(\d*)d(\d+|%)(?:k([hl])(\d+))?|(\d+))/y;
  const terms: ParsedTerm[] = [];
  let pos = 0;
  while (pos < e.length) {
    re.lastIndex = pos;
    const m = re.exec(e);
    if (!m) throw new DiceError(`invalid dice expression "${expr}" at "${e.slice(pos)}"`);
    if (terms.length && !m[1]) throw new DiceError(`missing operator in "${expr}"`);
    pos = re.lastIndex;
    const sign = m[1] === '-' ? -1 : 1;
    if (m[6] !== undefined) {
      terms.push({ sign, value: Number(m[6]) });
      continue;
    }
    const count = m[2] ? Number(m[2]) : 1;
    const sides = m[3] === '%' ? 100 : Number(m[3]);
    if (count < 1 || count > MAX_COUNT) throw new DiceError(`dice count must be 1-${MAX_COUNT}`);
    if (sides < 1 || sides > MAX_SIDES) throw new DiceError(`die size must be 1-${MAX_SIDES}`);
    const term: DiceTerm = { sign, count, sides };
    if (m[4]) {
      const n = Number(m[5]);
      if (n < 1 || n > count) throw new DiceError(`cannot keep ${n} of ${count} dice`);
      term.keep = { mode: m[4] as 'h' | 'l', n };
    }
    terms.push(term);
  }
  return terms;
}

export interface RollOptions {
  /** Critical hit: roll every die twice as many times (keep-rules are not doubled). */
  doubleDice?: boolean;
  /** Dice that land this or lower are rolled again once, and the new roll stands (Great Weapon Fighting: 2). */
  rerollBelow?: number;
  /** Dice added to the first dice term after any doubling (Savage Attacks on a critical hit). */
  extraDice?: number;
}

export function rollDice(expr: string, rng: Rng, opts: RollOptions = {}): DiceResult {
  const parsed = parseDice(expr);
  let total = 0;
  let extra = opts.extraDice ?? 0;
  const terms: RolledTerm[] = parsed.map((t) => {
    if (!isDice(t)) {
      total += t.sign * t.value;
      return t;
    }
    const count = (opts.doubleDice && !t.keep ? t.count * 2 : t.count) + (t.keep ? 0 : extra);
    if (!t.keep) extra = 0;
    const below = opts.rerollBelow ?? 0;
    const rolls = Array.from({ length: count }, () => {
      const n = rng.int(t.sides);
      return n <= below ? rng.int(t.sides) : n;
    });
    let kept = rolls.map((_, i) => i);
    if (t.keep) {
      const { mode, n } = t.keep;
      kept = [...kept].sort((a, b) => (mode === 'h' ? rolls[b]! - rolls[a]! : rolls[a]! - rolls[b]!)).slice(0, n);
      kept.sort((a, b) => a - b);
    }
    total += t.sign * kept.reduce((s, i) => s + rolls[i]!, 0);
    return { ...t, count, rolls, kept };
  });
  return { expr, total, terms };
}

/**
 * Empowered Spell: rolls again up to `n` of the dice, the worst first (those
 * under their average only), and the new rolls stand. Changes the results in
 * place; dice under a keep rule are left alone.
 */
export function rerollWorst(results: DiceResult[], n: number, rng: Rng): void {
  const low: { r: DiceResult; t: RolledDiceTerm; i: number; by: number }[] = [];
  for (const r of results)
    for (const t of r.terms)
      if ('rolls' in t && !t.keep) t.rolls.forEach((v, i) => (v < (t.sides + 1) / 2 ? low.push({ r, t, i, by: v - (t.sides + 1) / 2 }) : null));
  for (const x of low.sort((a, b) => a.by - b.by).slice(0, Math.max(0, n))) {
    const again = rng.int(x.t.sides);
    x.r.total += x.t.sign * (again - x.t.rolls[x.i]!);
    x.t.rolls[x.i] = again;
  }
}

/** Flat list of every die that counted, for compact event payloads. */
export const keptRolls = (r: DiceResult): number[] => r.terms.flatMap((t) => ('rolls' in t ? t.kept.map((i) => t.rolls[i]!) : []));

/**
 * How a d20 is rolled: one die, two keeping the higher (advantage) or the
 * lower (disadvantage), or three (double advantage or disadvantage: a ruling,
 * the rules themselves only ever give one of each).
 */
export type RollMode = 'normal' | 'advantage' | 'disadvantage' | 'double-advantage' | 'double-disadvantage';
export const ROLL_MODES: readonly RollMode[] = ['double-disadvantage', 'disadvantage', 'normal', 'advantage', 'double-advantage'];
export const isRollMode = (m: unknown): m is RollMode => ROLL_MODES.includes(m as RollMode);
/** How many d20s the mode rolls. */
export const d20Count = (m: RollMode): number => (m === 'normal' ? 1 : m.startsWith('double-') ? 3 : 2);
/** Advantage, single or double: the highest die is kept. */
export const favoured = (m: RollMode): boolean => m === 'advantage' || m === 'double-advantage';
/** Disadvantage, single or double: the lowest die is kept. */
export const hindered = (m: RollMode): boolean => m === 'disadvantage' || m === 'double-disadvantage';
/** The die kept of those rolled. */
export const keptD20 = (m: RollMode, rolls: number[]): number => (favoured(m) ? Math.max(...rolls) : hindered(m) ? Math.min(...rolls) : rolls[0]!);
/** The dice expression for a d20 in this mode: 1d20, 2d20kh1, 3d20kl1. */
export const d20Expr = (m: RollMode): string => (m === 'normal' ? '1d20' : `${d20Count(m)}d20k${favoured(m) ? 'h' : 'l'}1`);
/** "double advantage", in words. */
export const modeName = (m: RollMode): string => m.replace('-', ' ');

/** Any advantage and any disadvantage cancel out, however many sources of each. */
export function resolveMode(adv: number | boolean, dis: number | boolean): RollMode {
  const a = Boolean(adv);
  const d = Boolean(dis);
  return a === d ? 'normal' : a ? 'advantage' : 'disadvantage';
}

export interface D20Roll {
  mode: RollMode;
  rolls: number[];
  natural: number;
  /** A natural 1 was rolled again (Lucky): the last of `rolls` is the new die. */
  lucky?: true;
}

export function rollD20(rng: Rng, mode: RollMode = 'normal'): D20Roll {
  const rolls = Array.from({ length: d20Count(mode) }, () => rng.int(20));
  return { mode, rolls, natural: keptD20(mode, rolls) };
}

/** Probability that d20 + bonus >= target, honouring natural 1 / natural 20. */
export function d20Chance(bonus: number, target: number, mode: RollMode = 'normal', nat: boolean = true): number {
  let hits = 0;
  for (let n = 1; n <= 20; n++) {
    const ok = nat ? n === 20 || (n !== 1 && n + bonus >= target) : n + bonus >= target;
    if (ok) hits++;
  }
  const p = hits / 20;
  const n = d20Count(mode);
  if (favoured(mode)) return 1 - (1 - p) ** n;
  if (hindered(mode)) return p ** n;
  return p;
}
