/*
 * The 3D view's raised pieces, built from the map itself: low walls (and
 * shut doors and obstacles) standing up from the ground, and the map's
 * levels (low, middle, high) as ground at three heights, joined by ramps
 * that slope from one to the other. All of it is worked out here as plain
 * numbers (heights in px above the board, which is the lowest level); the
 * board draws it as flat pieces in its 3D transform, and finds what the
 * pointer is on with the same numbers.
 */

import { HEIGHT_CODE } from '@graywatch/engine';

/** From one level to the next. */
export const LEVEL_FT = 5;
/** A wall stands this high above its ground: low enough to see over. */
export const WALL_FT = 3;
/** What stands up as a wall: walls, shut doors, obstacles. */
export const RAISED_CODES = new Set(['#', '+', 'o']);
/** What stands up when a map has too many sides to raise everything: walls and doors, not obstacles. */
export const WALL_CODES = new Set(['#', '+']);
/**
 * The most sides the 3D view raises. Each is an element the browser sorts
 * in depth on every frame, on the CPU whatever the graphics card, so a map
 * strewn with thousands of obstacle squares would crawl.
 */
export const FACE_BUDGET = 1500;

/** Ground at one height, or the tops of walls at one height: rows of cells (x, y, length), and their bounds. */
export interface Top {
  z: number;
  runs: [number, number, number][];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** A ramp: its cells, its bounds, which way it climbs, and its height at each end (north and south, or west and east). */
export interface Ramp {
  cells: number[];
  x0: number;
  y0: number;
  w: number;
  h: number;
  northSouth: boolean;
  zFrom: number;
  zTo: number;
}
/** A side of something raised, along one edge of the grid from `zLow` up to `zHigh`, facing `side`. */
export interface Face {
  /** Where the edge starts (the corner, in feet) and how long it runs; along x for n and s, along y for e and w. */
  x: number;
  y: number;
  len: number;
  side: 'n' | 's' | 'e' | 'w';
  zLow: number;
  zHigh: number;
  /** A ramp's side: its top at the far end of the run (zHigh is at the start); none for a level side. */
  zEnd?: number;
  /** The terrain it is the side of ('#', '+', 'o'), or '' for the side of higher ground. */
  code: string;
  /** What the viewer makes of the raised cell (as the fog's cells: 1 remembered, and so on); 2 with no fog. */
  tone: number;
}
/** What the 3D view left flat for want of budget: obstacles, everything, or nothing. */
export type RaisedLimit = 'obstacles' | 'all' | null;

export interface Raised {
  /** The ground's height at each cell (at its middle, on a ramp). */
  ground: Float32Array;
  /** The top's height at each cell: the ground, or the wall standing on it. */
  top: Float32Array;
  /** Each cell's ramp (index in `ramps`), or -1. */
  rampOf: Int32Array;
  tops: Top[];
  ramps: Ramp[];
  faces: Face[];
  /** The highest anything stands. */
  maxZ: number;
}

const RANK: Record<string, number> = { [HEIGHT_CODE.low]: 0, [HEIGHT_CODE.middle]: 1, [HEIGHT_CODE.high]: 2 };

/**
 * Builds the raised pieces. `px`: px per foot. `hidden(i)`: a cell the
 * viewer has never seen, which stays flat (nothing stands up out of the
 * fog to give away what is there). `tone(i)`: what the viewer makes of a
 * cell, for the sides' shading.
 */
export function buildRaised(
  map: { width: number; height: number; terrain: string },
  heights: string | null | undefined,
  px: number,
  hidden: (i: number) => boolean,
  tone: (i: number) => number,
  codes: Set<string> = RAISED_CODES,
): Raised | null {
  const { width: W, height: H, terrain } = map;
  const n = W * H;
  const rank = new Int8Array(n).fill(1);
  if (heights) for (let i = 0; i < n; i++) rank[i] = heights[i] === HEIGHT_CODE.ramp ? -1 : (RANK[heights[i]!] ?? 1);
  let minRank = 2;
  for (let i = 0; i < n; i++) if (rank[i]! >= 0 && rank[i]! < minRank) minRank = rank[i]!;
  const step = LEVEL_FT * px;
  const levelZ = (r: number) => (r - minRank) * step;

  /* Ramps: ramp ground joined side to side; one that touches two levels slopes from the lower to the higher, one that touches one is level with it. */
  const rampOf = new Int32Array(n).fill(-1);
  const ramps: Ramp[] = [];
  const seen = new Uint8Array(n);
  for (let start = 0; start < n; start++) {
    if (rank[start] !== -1 || seen[start]) continue;
    const cells: number[] = [];
    const sums = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    let x0 = W,
      y0 = H,
      x1 = -1,
      y1 = -1;
    const todo = [start];
    seen[start] = 1;
    while (todo.length) {
      const i = todo.pop()!;
      cells.push(i);
      const x = i % W;
      const y = (i - x) / W;
      ((x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y)));
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ] as const) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (rank[j] === -1) {
          if (!seen[j]) ((seen[j] = 1), todo.push(j));
        } else {
          const s = sums[rank[j]!]!;
          ((s[0]! += nx), (s[1]! += ny), s[2]!++);
        }
      }
    }
    const ranks = [0, 1, 2].filter((r) => sums[r]![2]);
    if (ranks.length < 2) {
      for (const i of cells) rank[i] = ranks[0] ?? 1;
      continue;
    }
    const hi = ranks[ranks.length - 1]!;
    const lo = ranks[0]!;
    const [hx, hy, hn] = sums[hi]!;
    const [lx, ly, ln] = sums[lo]!;
    const northSouth = Math.abs(hy! / hn! - ly! / ln!) >= Math.abs(hx! / hn! - lx! / ln!);
    /* Which end is high: north (west) if the higher ground beside it lies that way. */
    const highFirst = northSouth ? hy! / hn! < ly! / ln! : hx! / hn! < lx! / ln!;
    const k = ramps.length;
    for (const i of cells) rampOf[i] = k;
    ramps.push({ cells, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, northSouth, zFrom: levelZ(highFirst ? hi : lo), zTo: levelZ(highFirst ? lo : hi) });
  }

  const ground = new Float32Array(n);
  const top = new Float32Array(n);
  let maxZ = 0;
  for (let i = 0; i < n; i++) {
    if (hidden(i)) {
      rampOf[i] = -1;
      continue;
    }
    const k = rampOf[i]!;
    const x = i % W;
    const y = (i - x) / W;
    ground[i] = k >= 0 ? rampZ(ramps[k]!, x + 0.5, y + 0.5) : levelZ(rank[i]!);
    top[i] = ground[i]! + (codes.has(terrain[i]!) ? WALL_FT * px : 0);
    maxZ = Math.max(maxZ, top[i]!);
  }
  if (maxZ === 0) return null;
  /* Hidden cells are no part of a ramp. */
  for (const r of ramps) r.cells = r.cells.filter((i) => rampOf[i] !== -1);

  /* Tops: every raised cell that is not on a ramp, by its height, in rows. */
  const byZ = new Map<number, Top>();
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      const i = y * W + x;
      const z = top[i]!;
      if (z <= 0 || rampOf[i]! >= 0) {
        x++;
        continue;
      }
      let len = 1;
      while (x + len < W && top[i + len] === z && rampOf[i + len]! < 0) len++;
      let t = byZ.get(z);
      if (!t) byZ.set(z, (t = { z, runs: [], x0: W, y0: H, x1: -1, y1: -1 }));
      t.runs.push([x, y, len]);
      ((t.x0 = Math.min(t.x0, x)), (t.x1 = Math.max(t.x1, x + len - 1)), (t.y0 = Math.min(t.y0, y)), (t.y1 = Math.max(t.y1, y)));
      x += len;
    }
  }

  /*
   * Sides: wherever a cell's top stands above its neighbour's (or above the
   * board, at the map's edge), a side from the one down to the other; a
   * wall on raised ground is two, the wall above and the ground below.
   * Neighbouring sides that are alike join into one.
   */
  const faces: Face[] = [];
  const open = new Map<string, Face>();
  const add = (x: number, y: number, side: Face['side'], zLow: number, zHigh: number, code: string, t: number) => {
    if (zHigh - zLow < 0.5) return;
    const along = side === 'n' || side === 's';
    /* The edge's line, and where along it this foot of side starts. */
    const line = along ? (side === 'n' ? y : y + 1) : side === 'w' ? x : x + 1;
    const at = along ? x : y;
    const key = `${side}${line}:${zLow}:${zHigh}:${code}:${t}`;
    const f = open.get(key);
    if (f && (along ? f.x : f.y) + f.len === at) f.len++;
    else {
      const g: Face = { x: along ? x : line, y: along ? line : y, len: 1, side, zLow, zHigh, code, tone: t };
      faces.push(g);
      open.set(key, g);
    }
  };
  const below = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return 0;
    const j = y * W + x;
    return rampOf[j]! >= 0 ? ground[j]! : top[j]!;
  };
  /* Rows first (north and south sides run along x), then columns (east and west run along y), so each run grows in order. */
  for (const sides of [['n', 's'] as const, ['w', 'e'] as const]) {
    open.clear();
    const rows = sides[0] === 'n';
    for (let a = 0; a < (rows ? H : W); a++)
      for (let b = 0; b < (rows ? W : H); b++) {
        const x = rows ? b : a;
        const y = rows ? a : b;
        const i = y * W + x;
        if (rampOf[i]! >= 0 || top[i]! <= 0) continue;
        const wall = top[i]! > ground[i]!;
        for (const side of sides) {
          const lowZ = below(x + (side === 'e' ? 1 : side === 'w' ? -1 : 0), y + (side === 's' ? 1 : side === 'n' ? -1 : 0));
          if (wall) add(x, y, side, Math.max(lowZ, ground[i]!), top[i]!, terrain[i]!, tone(i));
          add(x, y, side, lowZ, Math.min(ground[i]!, top[i]!), '', tone(i));
        }
      }
  }
  /*
   * The sides of ramps: along each side of a ramp (not its ends), where the
   * ground beside it is lower, a side sloping with it. Runs join along the
   * way up, where the ground beside stays at one height.
   */
  ramps.forEach((r, k) => {
    const sides = r.northSouth ? (['w', 'e'] as const) : (['n', 's'] as const);
    for (const side of sides) {
      const cells = r.cells.map((i) => ({ x: i % W, y: Math.floor(i / W) })).sort((a, b) => (r.northSouth ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));
      let run: Face | null = null;
      for (const { x, y } of cells) {
        const nx = x + (side === 'e' ? 1 : side === 'w' ? -1 : 0);
        const ny = y + (side === 's' ? 1 : side === 'n' ? -1 : 0);
        const j = ny * W + nx;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && rampOf[j] === k) {
          run = null;
          continue;
        }
        const lowZ = below(nx, ny);
        const z0 = rampZ(r, x, y);
        const z1 = r.northSouth ? rampZ(r, x, y + 1) : rampZ(r, x + 1, y);
        if (Math.max(z0, z1) - lowZ < 0.5) {
          run = null;
          continue;
        }
        const line = r.northSouth ? (side === 'w' ? x : x + 1) : side === 'n' ? y : y + 1;
        const at = r.northSouth ? y : x;
        if (run && run.zLow === lowZ && (r.northSouth ? run.x === line && run.y + run.len === at : run.y === line && run.x + run.len === at)) {
          run.len++;
          run.zEnd = z1;
        } else {
          run = { x: r.northSouth ? line : x, y: r.northSouth ? y : line, len: 1, side, zLow: lowZ, zHigh: z0, zEnd: z1, code: '', tone: tone(y * W + x) };
          faces.push(run);
        }
      }
    }
  });
  return { ground, top, rampOf, tops: [...byZ.values()].sort((a, b) => b.z - a.z), ramps, faces, maxZ };
}

/** A ramp's height at a point (in feet), sloping evenly from one end to the other. */
export function rampZ(r: Ramp, x: number, y: number): number {
  const t = r.northSouth ? (y - r.y0) / r.h : (x - r.x0) / r.w;
  return r.zFrom + (r.zTo - r.zFrom) * Math.min(1, Math.max(0, t));
}

/** The ground's height under a point (in feet): on a ramp, where on its slope. */
export function groundZ(raised: Raised | null, width: number, x: number, y: number): number {
  if (!raised) return 0;
  const i = Math.floor(y) * width + Math.floor(x);
  const k = raised.rampOf[i] ?? -1;
  return k >= 0 ? rampZ(raised.ramps[k]!, x, y) : (raised.ground[i] ?? 0);
}

/** An outline of rows of cells (x, y, length), in px: for clipping to them. */
export function runsPath(runs: [number, number, number][], px: number, dx = 0, dy = 0): string {
  return runs.map(([x, y, len]) => `M${x * px - dx} ${y * px - dy}h${len * px}v${px}h${-len * px}Z`).join('');
}
