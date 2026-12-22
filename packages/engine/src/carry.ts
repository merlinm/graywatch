/*
 * Pieces the GM carries about (a boat, a cart): their shapes, what rides
 * them, where they fit, and the way they go.
 *
 * A piece's shape is its art's outline, worked out once from the picture
 * (cells of the art that are drawn, with what they wall in) and kept on it,
 * so a rowboat's empty corners are not part of it. Without one, the whole
 * box is.
 *
 * A carry goes as a token's move does: the client plans a way (planCarry)
 * and the engine checks it (checkCarry), with the same sweep. The piece goes
 * straight between waypoints, the top of its picture to the fore, and turns
 * where it stands at each. Walls, closed doors, the map's edge and ledges
 * stop it, and so do creatures not of its riders' side (its friends it may
 * pass, but not end on). Its riders go with it and are not checked.
 */

import { footCells, isAlive, samples, stepsGround } from './grid';
import { RuleError, type Board, type Cell, type MapImage } from './types';

/** At most so many cells along a shape's longer side. */
export const SHAPE_MAX = 32;

/** A piece's position and its turn (degrees clockwise). */
export interface Pose {
  x: number;
  y: number;
  rot: number;
}

export interface Shape {
  cols: number;
  rows: number;
  bits: Uint8Array;
}

const shapeMemo = new Map<string, Shape | null>();

/** A shape from its stored form, `<cols>x<rows>:<hex>` (bits row by row, the first in the top bit of the first digit). Null if it is not one. */
export function readShape(s: string | undefined): Shape | null {
  if (!s) return null;
  let hit = shapeMemo.get(s);
  if (hit !== undefined) return hit;
  hit = null;
  const m = /^(\d{1,2})x(\d{1,2}):([0-9a-f]{1,256})$/.exec(s);
  if (m) {
    const [cols, rows] = [Number(m[1]), Number(m[2])];
    const hex = m[3]!;
    if (cols >= 1 && rows >= 1 && cols <= SHAPE_MAX && rows <= SHAPE_MAX && hex.length === Math.ceil((cols * rows) / 4)) {
      const bits = new Uint8Array(cols * rows);
      for (let i = 0; i < bits.length; i++) bits[i] = (parseInt(hex[i >> 2]!, 16) >> (3 - (i & 3))) & 1;
      hit = { cols, rows, bits };
    }
  }
  if (shapeMemo.size > 500) shapeMemo.clear();
  shapeMemo.set(s, hit);
  return hit;
}

/** Whether a value is a shape as pieces keep it. */
export const isShape = (s: unknown): s is string => typeof s === 'string' && readShape(s) !== null;

/** A shape's stored form from its cells, `on(i, j)` for column i and row j. */
export function writeShape(cols: number, rows: number, on: (i: number, j: number) => boolean): string {
  let hex = '';
  for (let k = 0; k < cols * rows; k += 4) {
    let d = 0;
    for (let b = 0; b < 4; b++) {
      const i = k + b;
      d = (d << 1) | (i < cols * rows && on(i % cols, Math.floor(i / cols)) ? 1 : 0);
    }
    hex += d.toString(16);
  }
  return `${cols}x${rows}:${hex}`;
}

/**
 * A shape from an art's drawn cells (`solid`, row by row): those, and the
 * empty ones they wall in (not reached from the edge through empty cells).
 */
export function shapeFromSolid(cols: number, rows: number, solid: ArrayLike<number>): string {
  const outside = new Uint8Array(cols * rows);
  const todo: number[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      if ((i === 0 || j === 0 || i === cols - 1 || j === rows - 1) && !solid[j * cols + i] && !outside[j * cols + i]) {
        outside[j * cols + i] = 1;
        todo.push(j * cols + i);
      }
  while (todo.length) {
    const k = todo.pop()!;
    const [i, j] = [k % cols, Math.floor(k / cols)];
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const [a, b] = [i + di, j + dj];
      if (a < 0 || b < 0 || a >= cols || b >= rows) continue;
      const n = b * cols + a;
      if (!solid[n] && !outside[n]) ((outside[n] = 1), todo.push(n));
    }
  }
  /* Nothing drawn at all: the whole box. */
  if (outside.every((v) => v === 1)) return writeShape(cols, rows, () => true);
  return writeShape(cols, rows, (i, j) => !outside[j * cols + i]);
}

type Placed = Pick<MapImage, 'x' | 'y' | 'w' | 'h' | 'rot' | 'shape'>;

/** Whether a point (feet) in a piece's own frame (from its middle, unturned) is on it. */
function onShape(shape: Shape | null, w: number, h: number, ax: number, ay: number): boolean {
  const u = ax / w + 0.5;
  const v = ay / h + 0.5;
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return false;
  if (!shape) return true;
  return shape.bits[Math.floor(v * shape.rows) * shape.cols + Math.floor(u * shape.cols)] === 1;
}

/** Whether a point (feet) on the map is on a piece, as it is turned: where its art is drawn, or anywhere in its box if it has no shape. */
export function onPiece(m: Placed, px: number, py: number): boolean {
  const a = ((m.rot ?? 0) * Math.PI) / 180;
  const [dx, dy] = [px - m.x, py - m.y];
  return onShape(readShape(m.shape), m.w, m.h, dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a));
}

/** A piece that carries what stands on it: loose (not scenery), and not itself a token. */
export const carries = (m: Pick<MapImage, 'scenery' | 'look'>) => !m.scenery && m.look !== 'token';

/** What rides a piece: the creatures whose middle is on it, and the token pieces likewise. */
export function ridersOf(
  piece: MapImage,
  creatures: readonly { id: string; pos: Cell }[],
  images: readonly MapImage[],
): { creatures: string[]; pieces: string[] } {
  if (!carries(piece)) return { creatures: [], pieces: [] };
  return {
    creatures: creatures.filter((cr) => onPiece(piece, cr.pos.x + 0.5, cr.pos.y + 0.5)).map((cr) => cr.id),
    pieces: images.filter((m) => m.id !== piece.id && m.look === 'token' && !m.scenery && onPiece(piece, m.x, m.y)).map((m) => m.id),
  };
}

/** The shortest way round from one turn to another, in degrees (-180 to 180). */
export const turnBy = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/** The turn (degrees clockwise from up) that faces a step. */
export const facing = (dx: number, dy: number) => {
  const r = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return r < 0 ? r + 360 : r;
};

/** A piece's footprint at one turn: cells under it, and the pairs of them side by side (east, south) that heights must join. */
interface Footprint {
  /** The furthest of its cells from the anchor, in squares out. */
  reach: number;
  cells: Int32Array;
  east: Int32Array;
  south: Int32Array;
}

/**
 * Everything a carry looks at, worked out once: the piece, its footprint at
 * each turn (cells relative to the cell under its middle, `anchor`), and the
 * ground. `free`: cells it may pass over; `end`: those it may end on (its
 * friends' too barred).
 */
interface Carrying {
  board: Board;
  start: Pose;
  /** The cell under the middle at the start; positions go in whole feet from it. */
  ax: number;
  ay: number;
  fx: number;
  fy: number;
  w: number;
  h: number;
  shape: Shape | null;
  free: Uint8Array;
  end: Uint8Array;
  steps: Uint8Array | null;
  memo: Map<number, Footprint>;
  /* How far each cell is from anything that stops it (squares out, the map's edge too), once asked for: where it is far enough, it fits at any turn. */
  clear?: Uint8Array;
  reach: number;
  riders: { creatures: string[]; pieces: string[] };
}

function footprint(k: Carrying, rot: number): Footprint {
  const key = Math.round(rot * 100);
  let fp = k.memo.get(key);
  if (fp) return fp;
  const a = (rot * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const r = Math.ceil(Math.hypot(k.w, k.h) / 2) + 1;
  const cells: number[] = [];
  const set = new Set<number>();
  const key2 = (i: number, j: number) => (j + 512) * 1024 + i + 512;
  for (let j = -r; j <= r; j++)
    for (let i = -r; i <= r; i++) {
      /* The cell's middle from the piece's middle. */
      const [dx, dy] = [i + 0.5 - k.fx, j + 0.5 - k.fy];
      if (onShape(k.shape, k.w, k.h, dx * cos + dy * sin, -dx * sin + dy * cos)) (cells.push(i, j), set.add(key2(i, j)));
    }
  /* Too thin to cover a cell's middle: the cell under its middle. */
  if (!cells.length) (cells.push(0, 0), set.add(key2(0, 0)));
  const east: number[] = [];
  const south: number[] = [];
  for (let n = 0; n < cells.length; n += 2) {
    const [i, j] = [cells[n]!, cells[n + 1]!];
    if (set.has(key2(i + 1, j))) east.push(i, j);
    if (set.has(key2(i, j + 1))) south.push(i, j);
  }
  let reach = 0;
  for (const v of cells) reach = Math.max(reach, Math.abs(v));
  fp = { reach, cells: Int32Array.from(cells), east: Int32Array.from(east), south: Int32Array.from(south) };
  k.memo.set(key, fp);
  return fp;
}

/* The bits of the eastward and southward steps in stepsGround's step mask. */
const EAST_BIT = 1 << 4;
const SOUTH_BIT = 1 << 6;

/** Does the piece fit with its anchor at (ax, ay), turned so? */
function fitsAt(k: Carrying, ax: number, ay: number, rot: number, last = false): boolean {
  const { width, height } = k.board.map;
  const fp = footprint(k, rot);
  if (!last && k.clear && k.clear[ay * width + ax]! > fp.reach) return true;
  const grid = last ? k.end : k.free;
  const c = fp.cells;
  for (let n = 0; n < c.length; n += 2) {
    const [x, y] = [ax + c[n]!, ay + c[n + 1]!];
    if (x < 0 || y < 0 || x >= width || y >= height || !grid[y * width + x]) return false;
  }
  /* Not across a ledge or a ramp's side: every two of its cells side by side joined by a step. */
  if (k.steps) {
    for (let n = 0; n < fp.east.length; n += 2) if (!(k.steps[(ay + fp.east[n + 1]!) * width + ax + fp.east[n]!]! & EAST_BIT)) return false;
    for (let n = 0; n < fp.south.length; n += 2) if (!(k.steps[(ay + fp.south[n + 1]!) * width + ax + fp.south[n]!]! & SOUTH_BIT)) return false;
  }
  return true;
}

/** The sixteen ways the search goes, clockwise from up: the eight neighbours and the knight's steps between them. */
const DIRS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -2],
  [1, -1],
  [2, -1],
  [1, 0],
  [2, 1],
  [1, 1],
  [1, 2],
  [0, 1],
  [-1, 2],
  [-1, 1],
  [-2, 1],
  [-1, 0],
  [-2, -1],
  [-1, -1],
  [-1, -2],
];
const HEADINGS = DIRS.map(([dx, dy]) => facing(dx, dy));
/** The cells a step each way is checked at (samples: the end, and the one between for a knight's step). */
const STEP_CELLS = DIRS.map(([dx, dy]) => samples({ x: 0, y: 0 }, { x: dx, y: dy }).map((p) => [p.x, p.y] as const));

const STEP_FT = DIRS.map(([dx, dy]) => Math.hypot(dx, dy));
const STEP_MID = STEP_CELLS.map((c) => (c.length > 1 ? c[0]! : null));

/** For each cell, how many squares out the nearest cell not `open` (or the map's edge) is, up to `cap`. */
function clearance(open: Uint8Array, width: number, height: number, cap: number): Uint8Array {
  const out = new Uint8Array(width * height);
  const todo: number[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const edge = Math.min(x + 1, y + 1, width - x, height - y);
      if (!open[i]) out[i] = 0;
      else {
        out[i] = Math.min(edge, cap, 255);
        if (edge === 1) todo.push(i);
      }
    }
  for (let i = 0; i < out.length; i++) if (!open[i]) todo.push(i);
  /* Outward from what stops it, a square at a time (eight ways round). */
  for (let head = 0; head < todo.length; head++) {
    const i = todo[head]!;
    const [x, y] = [i % width, Math.floor(i / width)];
    const d = out[i]! + 1;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const [nx, ny] = [x + dx, y + dy];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (out[j]! > d) ((out[j] = d), todo.push(j));
      }
  }
  return out;
}

/**
 * The turns a piece is checked at, turning the short way from `a` to `b`:
 * each of the sixteen headings it passes, the end, and halfway between each
 * two of those (so the search, a heading at a time, and the check of a
 * whole turn look at the same ones).
 */
function turnStops(a: number, b: number): number[] {
  const d = turnBy(a, b);
  if (Math.abs(d) < 1e-6) return [];
  const passed = HEADINGS.map((hd) => turnBy(a, hd))
    .filter((x) => (d > 0 ? x > 1e-6 && x < d - 1e-6 : x < -1e-6 && x > d + 1e-6))
    .sort((x, y) => (d > 0 ? x - y : y - x));
  const marks = [0, ...passed, d];
  const out: number[] = [];
  for (let n = 1; n < marks.length; n++) out.push(a + (marks[n - 1]! + marks[n]!) / 2, a + marks[n]!);
  return out.map((r) => ((r % 360) + 360) % 360);
}

function turnFits(k: Carrying, ax: number, ay: number, a: number, b: number): boolean {
  return turnStops(a, b).every((r) => fitsAt(k, ax, ay, r));
}

/** Everything a carry of `pieceId` looks at, or null if it is not a piece that carries. */
function carrying(board: Board, images: readonly MapImage[], pieceId: string): Carrying | null {
  const piece = images.find((m) => m.id === pieceId);
  if (!piece || !carries(piece)) return null;
  const { width, height } = board.map;
  const creatures = Object.values(board.creatures);
  const riders = ridersOf(piece, creatures, images);
  /* Its side: its riders', if they are all of one. */
  const sides = new Set(riders.creatures.map((id) => board.creatures[id]!.side));
  const side = sides.size === 1 ? [...sides][0] : undefined;
  const ground = stepsGround(board);
  const free = Uint8Array.from(ground.walk);
  const end = Uint8Array.from(ground.walk);
  for (const o of creatures) {
    if (riders.creatures.includes(o.id) || o.ethereal || !isAlive(o)) continue;
    const friend = side !== undefined && o.side === side;
    for (const q of footCells(o.pos, o.sizeFt)) {
      if (q.x < 0 || q.y < 0 || q.x >= width || q.y >= height) continue;
      end[q.y * width + q.x] = 0;
      if (!friend) free[q.y * width + q.x] = 0;
    }
  }
  const [ax, ay] = [Math.floor(piece.x), Math.floor(piece.y)];
  const k: Carrying = {
    board,
    start: { x: piece.x, y: piece.y, rot: piece.rot ?? 0 },
    ax,
    ay,
    fx: piece.x - ax,
    fy: piece.y - ay,
    w: piece.w,
    h: piece.h,
    shape: readShape(piece.shape),
    free,
    end,
    steps: board.heights ? ground.steps : null,
    memo: new Map(),
    reach: Math.ceil(Math.hypot(piece.w, piece.h) / 2) + 1,
    riders,
  };
  /*
   * What it stands on now does not hold it: it may always leave. Put where
   * it doesn't fit (over a wall, as the GM may set it down), it gets out as
   * a token does: anything within its reach of where it is lets it by.
   */
  if (!fitsAt(k, ax, ay, k.start.rot)) {
    for (let y = Math.max(0, ay - k.reach); y <= Math.min(height - 1, ay + k.reach); y++)
      for (let x = Math.max(0, ax - k.reach); x <= Math.min(width - 1, ax + k.reach); x++) if (Math.hypot(x - ax, y - ay) <= k.reach) free[y * width + x] = 1;
    k.steps = null;
  }
  return k;
}

/** How a carry goes: the piece's pose at each waypoint (the first is where it starts), and what rides it. */
export interface CarryCheck {
  poses: Pose[];
  costFt: number;
  riders: { creatures: string[]; pieces: string[] };
}

/** At most so many waypoints in a carry, and feet along it. */
export const CARRY_LIMITS = { waypoints: 100, ft: 2000 } as const;

/**
 * Checks a carry of a piece along `path` (where its middle goes, in whole
 * feet from where it is): at each waypoint it turns the short way to face
 * the next, then goes straight on, checked a foot at a time, and it must fit
 * where it ends. Throws RuleError.
 */
export function checkCarry(board: Board, images: readonly MapImage[], pieceId: string, path: unknown): CarryCheck {
  return checkWith(carrying(board, images, pieceId) ?? fail('invalid', 'only a loose picture is carried'), path);
}

function checkWith(k: Carrying, path: unknown): CarryCheck {
  if (!Array.isArray(path) || !path.length) fail('invalid', 'path is empty');
  if (path.length > CARRY_LIMITS.waypoints) fail('invalid', 'too many waypoints');
  const poses: Pose[] = [k.start];
  let [cx, cy] = [k.ax, k.ay];
  let rot = k.start.rot;
  let ft = 0;
  for (let n = 0; n < path.length; n++) {
    const q = path[n] as { x?: unknown; y?: unknown } | null;
    if (!q || typeof q.x !== 'number' || typeof q.y !== 'number') fail('invalid', 'waypoints are points (feet)');
    const [dx, dy] = [q.x - k.start.x, q.y - k.start.y];
    if (Math.abs(dx - Math.round(dx)) > 1e-6 || Math.abs(dy - Math.round(dy)) > 1e-6) fail('invalid', 'a piece goes in whole feet');
    const to = { x: k.ax + Math.round(dx), y: k.ay + Math.round(dy) };
    if (to.x === cx && to.y === cy) fail('invalid', 'a waypoint repeats the one before it');
    ft += Math.hypot(to.x - cx, to.y - cy);
    if (ft > CARRY_LIMITS.ft) fail('invalid', 'path is too long');
    const face = facing(to.x - cx, to.y - cy);
    if (!turnFits(k, cx, cy, rot, face)) fail('blocked', `no room to turn at ${cx},${cy}`);
    const pts = samples({ x: cx, y: cy }, to);
    for (let s = 0; s < pts.length; s++) {
      const p = pts[s]!;
      if (!fitsAt(k, p.x, p.y, face, n === path.length - 1 && s === pts.length - 1))
        fail('blocked', s === pts.length - 1 && n === path.length - 1 ? `no room to stop at ${p.x},${p.y}` : `something is in the way at ${p.x},${p.y}`);
    }
    [cx, cy, rot] = [to.x, to.y, face];
    poses.push({ x: k.start.x + (to.x - k.ax), y: k.start.y + (to.y - k.ay), rot: Math.round(face * 10) / 10 });
  }
  return { poses, costFt: Math.ceil(ft - 1e-9), riders: k.riders };
}

/** Can it turn where it stands, from `rot`, to face (tx, ty), and go straight there (fitting at the end, `last`, as it ends a carry)? */
function runFits(k: Carrying, cx: number, cy: number, rot: number, tx: number, ty: number, last: boolean): boolean {
  const face = facing(tx - cx, ty - cy);
  if (!turnFits(k, cx, cy, rot, face)) return false;
  const pts = samples({ x: cx, y: cy }, { x: tx, y: ty });
  for (let s = 0; s < pts.length; s++) if (!fitsAt(k, pts[s]!.x, pts[s]!.y, face, last && s === pts.length - 1)) return false;
  return true;
}

function fail(code: 'invalid' | 'blocked', message: string): never {
  throw new RuleError(code, message);
}

/** How many search states a plan may look at before it gives up. */
export const CARRY_SEARCH_LIMIT = 250_000;
/** The search leans toward the goal this much (a way found sooner, a little longer than the best; it is straightened after). */
const LEAN = 1.5;
/** A turn costs as much as a foot's going per sixteenth. */
const TURN_FT = 1;

/**
 * A way for a piece to go so its middle ends at `to` (feet; rounded to the
 * whole feet it moves in), for the GM's preview and right click: a search
 * over where it is and which of sixteen ways it faces, then straightened
 * where straight runs fit. Null if there is none (or the search gave up).
 * The server checks what is sent with checkCarry.
 */
export function planCarry(
  board: Board,
  images: readonly MapImage[],
  pieceId: string,
  to: { x: number; y: number },
): { path: { x: number; y: number }[]; ft: number } | null {
  const k = carrying(board, images, pieceId);
  if (!k) return null;
  const { width, height } = board.map;
  const gx = k.ax + Math.round(to.x - k.start.x);
  const gy = k.ay + Math.round(to.y - k.start.y);
  if (gx === k.ax && gy === k.ay) return null;
  if (gx < 0 || gy < 0 || gx >= width || gy >= height) return null;
  const n = width * height;
  if (!k.steps) k.clear = clearance(k.free, width, height, k.reach + 1);
  /* Fits, by state (cell × 16 headings, then the 16 halfway turns): 0 not known, 1 yes, 2 no. */
  const fit = new Uint8Array(n * 32);
  const fits = (cell: number, t: number) => {
    let v = fit[cell * 32 + t]!;
    if (!v) {
      const rot = t < 16 ? HEADINGS[t]! : (HEADINGS[t - 16]! + turnBy(HEADINGS[t - 16]!, HEADINGS[(t - 15) % 16]!) / 2) % 360;
      v = fitsAt(k, cell % width, Math.floor(cell / width), rot) ? 1 : 2;
      fit[cell * 32 + t] = v;
    }
    return v === 1;
  };
  /* Straight there, as it faces: no search needed. */
  const goalAt = { x: k.start.x + (gx - k.ax), y: k.start.y + (gy - k.ay) };
  if (runFits(k, k.ax, k.ay, k.start.rot, gx, gy, true)) return { path: [goalAt], ft: Math.round(Math.hypot(gx - k.ax, gy - k.ay)) };
  const ends = HEADINGS.map((r) => fitsAt(k, gx, gy, r, true));
  if (!ends.some(Boolean)) return null;
  const goalFits = (h: number) => ends[h]!;
  const dist = new Float64Array(n * 16).fill(Infinity);
  const prev = new Int32Array(n * 16).fill(-1);
  /*
   * How far the goal is: walked from it over open ground, its middle's way
   * (in the sixteen steps), which the piece can only better by going where
   * it couldn't; straight across, where its middle stands on no ground.
   */
  const near = new Float64Array(n).fill(Infinity);
  {
    const q = new MinHeap();
    near[gy * width + gx] = 0;
    q.push(0, gy * width + gx);
    while (q.size) {
      const [d, cell] = q.pop();
      if (d > near[cell]!) continue;
      const x = cell % width;
      const y = (cell - x) / width;
      for (let h = 0; h < 16; h++) {
        const dir = DIRS[h]!;
        const nx = x + dir[0];
        const ny = y + dir[1];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const nc = ny * width + nx;
        if (!k.free[nc]) continue;
        /* A knight's step: the cell between too. */
        const mid = STEP_MID[h]!;
        if (mid && !k.free[(y + mid[1]) * width + x + mid[0]]) continue;
        const nd = d + STEP_FT[h]!;
        if (nd < near[nc]!) ((near[nc] = nd), q.push(nd, nc));
      }
    }
  }
  const heur = (cell: number) => {
    const d = near[cell]!;
    return d < Infinity ? d : Math.hypot((cell % width) - gx, Math.floor(cell / width) - gy);
  };
  const open = new MinHeap();
  const start = k.ay * width + k.ax;
  for (let h = 0; h < 16; h++) {
    if (!turnFits(k, k.ax, k.ay, k.start.rot, HEADINGS[h]!)) continue;
    const d = (Math.abs(turnBy(k.start.rot, HEADINGS[h]!)) / 22.5) * TURN_FT;
    dist[start * 16 + h] = d;
    open.push(d + LEAN * heur(start), start * 16 + h);
  }
  const goal = gy * width + gx;
  let found = -1;
  /* Near the goal, a straight last run from where it has got to, at whatever angle (the sixteen ways are too coarse for a long piece in a tight spot). */
  let shortcut = false;
  let tries = 0;
  const nearFt = Math.max(10, 2 * k.reach);
  let looked = 0;
  while (open.size) {
    const [f, s] = open.pop();
    const cell = Math.floor(s / 16);
    const h = s % 16;
    const d = dist[s]!;
    if (f - LEAN * heur(cell) > d + 1e-9) continue;
    if (cell === goal && goalFits(h)) {
      found = s;
      break;
    }
    if (cell !== goal && tries < 400 && heur(cell) <= nearFt) {
      tries++;
      const x0 = cell % width;
      const y0 = Math.floor(cell / width);
      if (runFits(k, x0, y0, prev[s] === -1 && cell === start ? k.start.rot : HEADINGS[h]!, gx, gy, true)) {
        found = s;
        shortcut = true;
        break;
      }
    }
    if (++looked > CARRY_SEARCH_LIMIT) return null;
    const [x, y] = [cell % width, Math.floor(cell / width)];
    /* On, the way it faces: checked at each foot between, as checkCarry does. */
    const [dx, dy] = DIRS[h]!;
    if (STEP_CELLS[h]!.every(([sx, sy]) => x + sx >= 0 && y + sy >= 0 && x + sx < width && y + sy < height && fits((y + sy) * width + x + sx, h))) {
      const ns = ((y + dy) * width + x + dx) * 16 + h;
      const nd = d + Math.hypot(dx, dy);
      if (nd < dist[ns]!) ((dist[ns] = nd), (prev[ns] = s), open.push(nd + LEAN * heur(Math.floor(ns / 16)), ns));
    }
    /* Or a sixteenth of a turn either way, where it stands. */
    for (const t of [(h + 1) % 16, (h + 15) % 16]) {
      const half = t === (h + 1) % 16 ? 16 + h : 16 + t;
      if (!fits(cell, half) || !fits(cell, t)) continue;
      const ns = cell * 16 + t;
      const nd = d + TURN_FT;
      if (nd < dist[ns]!) ((dist[ns] = nd), (prev[ns] = s), open.push(nd + LEAN * heur(cell), ns));
    }
  }
  if (found < 0) return null;
  /* The cells it goes through, in order (turns where it stands left out). */
  const cells: number[] = [];
  for (let s = found; s !== -1; s = prev[s]!) {
    const cell = Math.floor(s / 16);
    if (cells[0] !== cell) cells.unshift(cell);
  }
  if (shortcut) cells.push(goal);
  const at = (cell: number) => ({ x: k.start.x + ((cell % width) - k.ax), y: k.start.y + (Math.floor(cell / width) - k.ay) });
  /* Where it changes course, and the end. */
  const corners: number[] = [];
  for (let i = 1; i < cells.length; i++) {
    const last = i === cells.length - 1;
    if (last) corners.push(cells[i]!);
    else {
      const [a, b, c] = [cells[i - 1]!, cells[i]!, cells[i + 1]!];
      if (
        (b % width) - (a % width) !== (c % width) - (b % width) ||
        Math.floor(b / width) - Math.floor(a / width) !== Math.floor(c / width) - Math.floor(b / width)
      )
        corners.push(b);
    }
  }
  const tryPath = (p: { x: number; y: number }[]) => {
    try {
      return checkWith(k, p);
    } catch (e) {
      if (e instanceof RuleError) return null;
      throw e;
    }
  };
  const raw = corners.map(at);
  /* Straightened: from each corner, on to the furthest later one it can reach in one run (the rest then checked as a whole). */
  const straight: { x: number; y: number }[] = [];
  let i = -1;
  while (i < raw.length - 1) {
    let j = raw.length - 1;
    for (; j > i + 1; j--) if (tryPath([...straight, raw[j]!]) && (j === raw.length - 1 || tryPath([...straight, raw[j]!, raw[j + 1]!]))) break;
    straight.push(raw[j]!);
    i = j;
  }
  const best = [straight, raw].find((p) => p.length <= CARRY_LIMITS.waypoints && tryPath(p));
  if (!best) return null;
  return { path: best, ft: tryPath(best)!.costFt };
}

class MinHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, val: number) {
    const { k, v } = this;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p]! <= key) break;
      k[i] = k[p]!;
      v[i] = v[p]!;
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): [number, number] {
    const { k, v } = this;
    const top: [number, number] = [k[0]!, v[0]!];
    const lk = k.pop()!;
    const lv = v.pop()!;
    const n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const m = l + 1 < n && k[l + 1]! < k[l]! ? l + 1 : l;
        if (k[m]! >= lk) break;
        k[i] = k[m]!;
        v[i] = v[m]!;
        i = m;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
}

/** Where a point that rides a piece ends up when the piece goes from one pose to another (feet). */
export function rideTo(p: { x: number; y: number }, from: Pose, to: Pose): { x: number; y: number } {
  const a = (turnBy(from.rot, to.rot) * Math.PI) / 180;
  const [ox, oy] = [p.x - from.x, p.y - from.y];
  return { x: to.x + ox * Math.cos(a) - oy * Math.sin(a), y: to.y + ox * Math.sin(a) + oy * Math.cos(a) };
}
