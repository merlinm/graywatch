/*
 * Checks for a plan while it is laid out: how much of its open ground one
 * can walk to from the rest (doors opened; heights change only from high to
 * medium to low and back, as ramps and ladders allow). A map with sealed-off
 * pockets usually has a wall or a rock in the wrong place.
 */

import type { Plan } from './plan';

/** The share of walkable feet in the largest connected region. */
export function reachable(p: Plan): number {
  const { w, h } = p;
  const walk = (i: number) => {
    const c = p.terrain[i];
    return c === '.' || c === ',' || c === '~' || c === '/' || c === '+' || c === '^';
  };
  const lev = (i: number) => (p.heights ? Number(p.heights[i]) : 2);
  const seen = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  let total = 0;
  for (let s = 0; s < w * h; s++) {
    if (!walk(s)) continue;
    total++;
    if (seen[s]! >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const todo = [s];
    seen[s] = id;
    while (todo.length) {
      const i = todo.pop()!;
      n++;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= w * h || seen[j]! >= 0 || !walk(j) || Math.abs(lev(i) - lev(j)) > 1) continue;
        seen[j] = id;
        todo.push(j);
      }
    }
    sizes.push(n);
  }
  return total ? Math.max(...sizes) / total : 1;
}

/** The pockets cut off from the largest region: their size and one foot in each, for fixing a plan. */
export function pockets(p: Plan, min = 4): { size: number; x: number; y: number }[] {
  const { w, h } = p;
  const walk = (i: number) => '.,~/+^'.includes(p.terrain[i]!);
  const lev = (i: number) => (p.heights ? Number(p.heights[i]) : 2);
  const seen = new Int32Array(w * h).fill(-1);
  const out: { size: number; x: number; y: number }[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!walk(s) || seen[s]! >= 0) continue;
    let n = 0;
    const todo = [s];
    seen[s] = s;
    while (todo.length) {
      const i = todo.pop()!;
      n++;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= w * h || seen[j]! >= 0 || !walk(j) || Math.abs(lev(i) - lev(j)) > 1) continue;
        seen[j] = s;
        todo.push(j);
      }
    }
    if (n >= min) out.push({ size: n, x: s % w, y: Math.floor(s / w) });
  }
  return out.sort((a, b) => b.size - a.size).slice(1);
}
