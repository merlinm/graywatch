/*
 * The GM's map editor: what each of its tools does to a map's terrain (one
 * code per foot, row by row). Each takes the terrain and returns it changed,
 * the same string when nothing changed. Corners are points on the grid lines
 * (0 to the map's width or height); cells are feet.
 */

import type { Cell } from './types';

export interface Terrain {
  width: number;
  height: number;
  terrain: string;
}

/** A point on the grid lines, in whole feet. */
export interface Corner {
  x: number;
  y: number;
}

/** The nearest corner on a grid of `step` feet to a point in feet, on the map. */
export function snapCorner(t: Terrain, p: { x: number; y: number }, step: number): Corner {
  const snap = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v / step) * step));
  return { x: snap(p.x, t.width), y: snap(p.y, t.height) };
}

function put(t: Terrain, cells: Iterable<number>, code: string): string {
  let out: string[] | null = null;
  for (const i of cells) {
    if (i < 0 || i >= t.terrain.length || t.terrain[i] === code) continue;
    out ??= t.terrain.split('');
    out[i] = code;
  }
  return out ? out.join('') : t.terrain;
}

/** The cells of the `step` ft square holding a cell (squares counted from the map's top left). */
export function squareCells(t: Terrain, at: Cell, step: number): number[] {
  const x0 = Math.floor(at.x / step) * step;
  const y0 = Math.floor(at.y / step) * step;
  const cells: number[] = [];
  for (let y = y0; y < Math.min(t.height, y0 + step); y++) for (let x = x0; x < Math.min(t.width, x0 + step); x++) cells.push(y * t.width + x);
  return cells;
}

/** Cells along a line from one cell to another, each touching the next by a side (no gaps a corner could slip through). */
function cellLine(a: Cell, b: Cell): Cell[] {
  const out: Cell[] = [{ x: a.x, y: a.y }];
  const nx = Math.abs(b.x - a.x);
  const ny = Math.abs(b.y - a.y);
  const sx = Math.sign(b.x - a.x);
  const sy = Math.sign(b.y - a.y);
  let { x, y } = a;
  /* A step along x or along y, whichever the line crosses next. */
  for (let ix = 0, iy = 0; ix < nx || iy < ny;) {
    if (iy >= ny || (ix < nx && (1 + 2 * ix) * ny < (1 + 2 * iy) * nx)) ((x += sx), ix++);
    else ((y += sy), iy++);
    out.push({ x, y });
  }
  return out;
}

/** The brush: the squares (of `step` ft) along a drag from one cell to the next, painted `code`. */
export function brush(t: Terrain, from: Cell, to: Cell, step: number, code: string): string {
  const f = { x: Math.floor(from.x / step), y: Math.floor(from.y / step) };
  const g = { x: Math.floor(to.x / step), y: Math.floor(to.y / step) };
  const cells: number[] = [];
  for (const s of cellLine(f, g)) cells.push(...squareCells(t, { x: s.x * step, y: s.y * step }, step));
  return put(t, cells, code);
}

/** The cell a corner stands for: the foot below and right of it, or above and left at the map's far edges. */
const cornerCell = (t: Terrain, c: Corner): Cell => ({ x: Math.min(t.width - 1, c.x), y: Math.min(t.height - 1, c.y) });

/** The cells of a 1 ft line from one corner to another (a wall, a door). */
export function lineCells(t: Terrain, from: Corner, to: Corner): number[] {
  return cellLine(cornerCell(t, from), cornerCell(t, to)).map((c) => c.y * t.width + c.x);
}

/** A 1 ft line of `code` from one corner to another: a wall along the grid, or a door across a gap. */
export function line(t: Terrain, from: Corner, to: Corner, code: string): string {
  return put(t, lineCells(t, from, to), code);
}

/** A room from corner to corner: floor inside, a 1 ft wall round it. */
export function room(t: Terrain, a: Corner, b: Corner): string {
  const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  if (x0 === x1 || y0 === y1) return line(t, a, b, '#');
  const p = cornerCell(t, { x: x0, y: y0 });
  const q = cornerCell(t, { x: x1, y: y1 });
  const inside: number[] = [];
  for (let y = p.y + 1; y < q.y; y++) for (let x = p.x + 1; x < q.x; x++) inside.push(y * t.width + x);
  const floored = { ...t, terrain: put(t, inside, '.') };
  const walls = [
    ...lineCells(t, { x: x0, y: y0 }, { x: x1, y: y0 }),
    ...lineCells(t, { x: x1, y: y0 }, { x: x1, y: y1 }),
    ...lineCells(t, { x: x0, y: y1 }, { x: x1, y: y1 }),
    ...lineCells(t, { x: x0, y: y0 }, { x: x0, y: y1 }),
  ];
  return put(floored, walls, '#');
}

/** The cells joined to `start` by their sides whose codes pass `like`. */
function region(t: Terrain, start: number, like: (code: string) => boolean): number[] {
  const { width: W, terrain: s } = t;
  const seen = new Uint8Array(s.length);
  const cells: number[] = [];
  const todo = [start];
  seen[start] = 1;
  while (todo.length) {
    const i = todo.pop()!;
    cells.push(i);
    const x = i % W;
    for (const k of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W])
      if (k >= 0 && k < s.length && !seen[k] && like(s[k]!)) ((seen[k] = 1), todo.push(k));
  }
  return cells;
}

/** Fills the cells like the one clicked, joined to it by their sides, with `code`. */
export function fill(t: Terrain, at: Cell, code: string): string {
  const start = at.y * t.width + at.x;
  const was = t.terrain[start];
  if (was === undefined || was === code) return t.terrain;
  return put(
    t,
    region(t, start, (c) => c === was),
    code,
  );
}

/** Opens a shut door or shuts an open one: every door cell joined to the one clicked. Null if it is no door. */
export function toggleDoor(t: Terrain, at: Cell): string | null {
  const start = at.y * t.width + at.x;
  const was = t.terrain[start];
  if (was !== '+' && was !== '/') return null;
  return put(
    t,
    region(t, start, (c) => c === '+' || c === '/'),
    was === '+' ? '/' : '+',
  );
}
