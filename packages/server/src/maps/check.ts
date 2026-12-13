/*
 * Checks for a plan while it is laid out: how much of its open ground one
 * can walk to from the rest (doors opened), by the engine's rules for
 * heights: never straight from high to low ground, and onto or off a ramp
 * only at its ends, along its way up (a ladder, at most LADDER_FT from top
 * to bottom, has no sides). A map with sealed-off pockets usually has a wall,
 * a rock or a ramp in the wrong place.
 */

import { HEIGHT_CODE, RAMP_NS, rampAxis } from '@graywatch/engine';
import type { Plan } from './plan';

const WALK = new Set(['.', ',', '~', '/', '+', '^']);

/** The regions of walkable feet, joined as the engine lets a step join them: a region id per foot (-1: not walkable). */
function regions(p: Plan): { id: Int32Array; sizes: number[]; first: number[] } {
  const { w, h } = p;
  const n = w * h;
  const heights = p.heights ? p.heights.join('') : null;
  const axis = heights ? rampAxis({ width: w, height: h }, heights) : null;
  const high = HEIGHT_CODE.high;
  const low = HEIGHT_CODE.low;
  /* Can a straight step join neighbouring feet i and j (as the engine's straightStepOk)? */
  const step = (i: number, j: number) => {
    if (!heights || !axis) return true;
    const a = heights[i];
    const b = heights[j];
    if ((a === high && b === low) || (a === low && b === high)) return false;
    const ra = axis[i]!;
    const rb = axis[j]!;
    if (ra === rb) return true;
    const vertical = Math.abs(i - j) === w;
    return (ra || rb) === RAMP_NS ? vertical : !vertical;
  };
  const id = new Int32Array(n).fill(-1);
  const sizes: number[] = [];
  const first: number[] = [];
  for (let s = 0; s < n; s++) {
    if (id[s]! >= 0 || !WALK.has(p.terrain[s]!)) continue;
    const r = sizes.length;
    let count = 0;
    const todo = [s];
    id[s] = r;
    while (todo.length) {
      const i = todo.pop()!;
      count++;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || id[j]! >= 0 || !WALK.has(p.terrain[j]!) || !step(i, j)) continue;
        id[j] = r;
        todo.push(j);
      }
    }
    sizes.push(count);
    first.push(s);
  }
  return { id, sizes, first };
}

/** The share of walkable feet in the largest connected region. */
export function reachable(p: Plan): number {
  const { sizes } = regions(p);
  const total = sizes.reduce((a, b) => a + b, 0);
  return total ? Math.max(...sizes) / total : 1;
}

/** The pockets cut off from the largest region: their size and one foot in each, for fixing a plan. */
export function pockets(p: Plan, min = 4): { size: number; x: number; y: number }[] {
  const { sizes, first } = regions(p);
  return sizes
    .map((size, r) => ({ size, x: first[r]! % p.w, y: Math.floor(first[r]! / p.w) }))
    .filter((r) => r.size >= min)
    .sort((a, b) => b.size - a.size)
    .slice(1);
}
