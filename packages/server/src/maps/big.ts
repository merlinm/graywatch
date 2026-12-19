/*
 * Helpers for the biggest library maps (1000 ft a side), laid out by rule
 * rather than foot by foot: a web of rooms or caverns, joined so that every
 * one can be reached, with a few loops so there is more than one way round.
 */

import { rect, type Plan } from './plan';

/** A room or a cavern by its box (feet). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const cx = (b: Box) => Math.round(b.x + b.w / 2);
export const cy = (b: Box) => Math.round(b.y + b.h / 2);

/**
 * The edges that join every node (a spanning tree, cheapest first), and then
 * a share of the others, picked by the plan's own generator. Edges are pairs
 * of node indexes with a cost.
 */
export function joinAll(n: number, edges: [number, number, number][], r: () => number, loops = 0.25): [number, number][] {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const sorted = [...edges].sort((a, b) => a[2] - b[2]);
  const tree: [number, number][] = [];
  const rest: [number, number][] = [];
  for (const [a, b] of sorted) {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) {
      parent[ra] = rb;
      tree.push([a, b]);
    } else rest.push([a, b]);
  }
  return [...tree, ...rest.filter(() => r() < loops)];
}

/**
 * A corridor `wide` feet across between two rooms side by side (a west of b)
 * or one above the other (a north of b): out of a, a jog halfway, into b. With
 * `doors`, a door (shut or open) fills each mouth.
 */
export function corridor(p: Plan, a: Box, b: Box, o: { wide?: number; floor?: Parameters<Plan['floor']>[1]; doors?: 'shut' | 'open' | 'none' } = {}) {
  const k = o.wide ?? 10;
  const half = Math.floor(k / 2);
  const floor = o.floor ?? 'flagstone';
  const across = b.x >= a.x + a.w;
  if (across) {
    const [y1, y2] = [cy(a), cy(b)];
    const x0 = a.x + a.w;
    const x1 = b.x;
    const mx = Math.round((x0 + x1) / 2);
    p.floor(rect(x0, y1 - half, mx - x0 + half, k), floor);
    p.floor(rect(mx - half, Math.min(y1, y2) - half, k, Math.abs(y2 - y1) + k), floor);
    p.floor(rect(mx - half, y2 - half, x1 - mx + half, k), floor);
    if (o.doors && o.doors !== 'none') p.door(rect(x0, y1 - half, 1, k), o.doors === 'open').door(rect(x1 - 1, y2 - half, 1, k), o.doors === 'open');
  } else {
    const [x1, x2] = [cx(a), cx(b)];
    const y0 = a.y + a.h;
    const y1 = b.y;
    const my = Math.round((y0 + y1) / 2);
    p.floor(rect(x1 - half, y0, k, my - y0 + half), floor);
    p.floor(rect(Math.min(x1, x2) - half, my - half, Math.abs(x2 - x1) + k, k), floor);
    p.floor(rect(x2 - half, my - half, k, y1 - my + half), floor);
    if (o.doors && o.doors !== 'none') p.door(rect(x1 - half, y0, k, 1), o.doors === 'open').door(rect(x2 - half, y1 - 1, k, 1), o.doors === 'open');
  }
}

/** A box shrunk by m feet on every side. */
export const inset = (b: Box, m: number): Box => ({ x: b.x + m, y: b.y + m, w: b.w - 2 * m, h: b.h - 2 * m });
