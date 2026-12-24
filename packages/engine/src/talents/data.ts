/* The trees and talents, and what taking them costs. */

import dataJson from './talents.json';
import { LADDER, MAX_LEVEL, MOST_STEPS, POINTS_PER_LEVEL, PRICE_IN_FOCUS, PRICE_OUTSIDE } from './numbers';
import type { Talent, TalentTree, TreeId } from './types';

export const TREES = dataJson.trees as TalentTree[];
export const TALENTS = dataJson.talents as Talent[];

const BY_ID = new Map(TALENTS.map((t) => [t.id, t]));
const TREE_BY_ID = new Map(TREES.map((t) => [t.id, t]));
export const talent = (id: string): Talent | undefined => BY_ID.get(id);
export const tree = (id: string): TalentTree | undefined => TREE_BY_ID.get(id as TreeId);
/** Talents whose tree is magic: Burden comes off what they roll. */
export const isMagic = (id: TreeId): boolean => TREE_BY_ID.get(id)?.group === 'magic';

/** The key a talent's use is counted by between rests, and its feature's id on the sheet. */
export const talentKey = (id: string) => `talent:${id}`;

export const pointsAt = (level: number) => POINTS_PER_LEVEL * Math.min(MAX_LEVEL, level);

export function priceOf(t: Talent, focuses: readonly TreeId[]): number {
  return (focuses.includes(t.tree) ? PRICE_IN_FOCUS : PRICE_OUTSIDE)[t.tier - 1]!;
}

/** The highest tier taken in each tree, and how many talents. */
export function standing(taken: readonly string[]): { mastery: Partial<Record<TreeId, number>>; ranks: Partial<Record<TreeId, number>> } {
  const mastery: Partial<Record<TreeId, number>> = {};
  const ranks: Partial<Record<TreeId, number>> = {};
  for (const id of taken) {
    const t = talent(id);
    if (!t) continue;
    mastery[t.tree] = Math.max(mastery[t.tree] ?? 0, t.tier);
    ranks[t.tree] = (ranks[t.tree] ?? 0) + 1;
  }
  return { mastery, ranks };
}

/**
 * Whether a talent has the one above it: tier 1 needs nothing, tier 2 either
 * of tier 1, tiers 3 and 4 the one above in their own branch, tier 5 any of
 * tier 4.
 */
export function reachable(t: Talent, taken: readonly string[]): boolean {
  if (t.tier === 1) return true;
  return taken.some((id) => {
    const u = talent(id);
    return !!u && u.tree === t.tree && u.tier === t.tier - 1 && (t.tier === 2 || t.tier === 5 || u.branch === t.branch);
  });
}

/** What is wrong with a set of talents at a level, in words; empty when it stands. */
export function talentProblems(taken: readonly string[], focuses: readonly TreeId[], level: number): string[] {
  const out: string[] = [];
  let spent = 0;
  for (const id of taken) {
    const t = talent(id);
    if (!t) {
      out.push(`there is no talent "${id.slice(0, 60)}"`);
      continue;
    }
    spent += priceOf(t, focuses);
    if (!reachable(t, taken)) out.push(`${t.name} needs the talent above it first`);
  }
  if (new Set(taken).size !== taken.length) out.push('a talent is taken once');
  const all = pointsAt(level);
  if (spent > all) out.push(`these talents cost ${spent} points; level ${level} gives ${all}`);
  return out;
}

/** A linked talent has its partner tree's talents. */
export const linkMet = (t: Talent, ranks: Partial<Record<TreeId, number>>): boolean => !!t.link && (ranks[t.link.tree] ?? 0) >= t.link.ranks;

/* ---------------- the dice ladder ---------------- */

const mean = (dice: string) => {
  const [n, d] = dice.split('d').map(Number);
  return d ? (n! * (d + 1)) / 2 : n!;
};

/** Where dice stand on the ladder: their own rung, or the nearest by average. */
export function rungOf(dice: string): number {
  const at = LADDER.indexOf(dice);
  if (at >= 0) return at;
  const m = mean(dice);
  return LADDER.reduce((best, d, k) => (Math.abs(mean(d) - m) < Math.abs(mean(LADDER[best]!) - m) ? k : best), 0);
}

/** Dice so many rungs up the ladder (down, when negative); never off its ends. */
export function stepDice(dice: string, steps: number): string {
  if (!steps) return dice;
  return LADDER[Math.max(0, Math.min(LADDER.length - 1, rungOf(dice) + steps))]!;
}

/** Talents and tags together: no more than so many steps either way. */
export const clampSteps = (n: number) => Math.max(-MOST_STEPS, Math.min(MOST_STEPS, n));

/** Several helpers' bonuses to one roll: the largest whole, and 1 for each other. */
export function pooled(ns: readonly number[]): number {
  const up = ns.filter((n) => n > 0);
  return up.length ? Math.max(...up) + up.length - 1 : 0;
}
