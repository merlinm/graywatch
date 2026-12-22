import { areaMask, inArea } from './areas';
import { INCAPACITATING, RuleError, type Board, type Cell, type Creature, type GridMap, type Height, type MapImage, type Side } from './types';

/*
 * Geometry. The map is a grid of 1 ft cells; cell (x, y) covers the square
 * [x, x+1) × [y, y+1). Movement is gridless: a creature stands at a point in
 * whole feet (the centre of its base), and its base is a circle whose
 * diameter follows its size. Distances are Euclidean.
 *
 * Every check that decides an outcome uses integer arithmetic (squared
 * distances, doubled coordinates), so replays never depend on floating point.
 */

export interface TerrainInfo {
  name: string;
  walkable: boolean;
  difficult: boolean;
  blocksSight: boolean;
  /** Ice: a Dexterity save for every 5 ft crossed on it, or fall prone (see SLIP_DC). */
  slippery?: boolean;
}

/**
 * Terrain codes for GridMap.terrain, one per 1 ft cell. Maps converted from
 * images are reduced to these; the image stays only as a background picture.
 */
export const TERRAIN: Record<string, TerrainInfo> = {
  '.': { name: 'floor', walkable: true, difficult: false, blocksSight: false },
  '#': { name: 'wall', walkable: false, difficult: false, blocksSight: true },
  ',': { name: 'difficult', walkable: true, difficult: true, blocksSight: false },
  '~': { name: 'shallow water', walkable: true, difficult: true, blocksSight: false },
  '+': { name: 'closed door', walkable: false, difficult: false, blocksSight: true },
  '/': { name: 'open door', walkable: true, difficult: false, blocksSight: false },
  o: { name: 'obstacle', walkable: false, difficult: false, blocksSight: false },
  '^': { name: 'hazard', walkable: true, difficult: false, blocksSight: false },
  '=': { name: 'ice', walkable: true, difficult: true, blocksSight: false, slippery: true },
};

/** The Dexterity save a creature makes for each 5 ft it crosses on ice painted on the map. */
export const SLIP_DC = 10;

/* ------------------------------------------------------------ heights */

/*
 * Codes per foot. Before there were three levels, '2' was called high and
 * '1' medium: stored heights keep their codes, so an old map reads as
 * middle ground with low ground and ramps, exactly as it played.
 */
export const HEIGHT_CODE: Record<Height, string> = { low: '0', ramp: '1', middle: '2', high: '3' };
const HEIGHT_OF: Record<string, Height> = { '0': 'low', '1': 'ramp', '2': 'middle', '3': 'high' };
/** The code for a height as an event or a file names it: `legacy` (from before three levels) reads high as middle and medium as a ramp. */
export function heightCode(level: string, legacy: boolean): string | undefined {
  if (legacy) return level === 'high' ? HEIGHT_CODE.middle : level === 'medium' ? HEIGHT_CODE.ramp : level === 'low' ? HEIGHT_CODE.low : undefined;
  return HEIGHT_CODE[level as Height];
}
/** Each level's rank: low 0, middle 1, high 2. A ramp has none: it is between. */
export const LEVEL_RANK: Record<Exclude<Height, 'ramp'>, number> = { low: 0, middle: 1, high: 2 };
const RANK_OF_CODE: Record<string, number> = { '0': 0, '2': 1, '3': 2 };
/** How much bigger a token is drawn for each level up: higher ground is nearer the eye. */
export const LEVEL_SHRINK = 0.1;
/** Heights were once kept by 5 ft square; older scenes and events still say so. */
export const LEGACY_HEIGHT_SQUARE = 5;
/** A ramp this short or shorter (in feet, from top to bottom: along the way up) is a ladder, however wide. */
export const LADDER_FT = 5;

/** Cells across and down the map's height grid: one per foot, as the terrain. */
export function heightGrid(map: { width: number; height: number }): { cols: number; rows: number } {
  return { cols: map.width, rows: map.height };
}

/**
 * Heights in the 1 ft grid. Heights kept by 5 ft square (scenes from before
 * heights went to 1 ft) are spread to the feet each square covers; anything
 * else is returned as it is.
 */
export function upgradeHeights(map: { width: number; height: number }, heights: string | null | undefined): string | null {
  if (!heights) return heights ?? null;
  const { width, height } = map;
  const S = LEGACY_HEIGHT_SQUARE;
  const cols = Math.ceil(width / S);
  if (heights.length === width * height || heights.length !== cols * Math.ceil(height / S)) return heights;
  const out: string[] = new Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[y * width + x] = heights[Math.floor(y / S) * cols + Math.floor(x / S)]!;
  return out.join('');
}

/** The height of the foot a point (in feet) is in; null on a flat map. Unpainted ground of a map with heights is middle. */
export function heightAt(scene: { map: { width: number; height: number }; heights?: string | null }, p: Cell): Height | null {
  if (!scene.heights) return null;
  return HEIGHT_OF[scene.heights[heightSquare(scene.map, p)]!] ?? 'middle';
}

/**
 * Where a creature standing at `p` is, for the rules: its level's rank
 * (low 0, middle 1, high 2) and whether it is on a ramp or a ladder. On a
 * ramp it counts as the lower level the ramp joins. A flat map is all middle.
 */
export function standing(board: Pick<Board, 'map' | 'heights'>, p: Cell): { rank: number; ramp: boolean } {
  if (!board.heights) return { rank: 1, ramp: false };
  const i = heightSquare(board.map, p);
  const code = board.heights[i]!;
  if (code !== HEIGHT_CODE.ramp) return { rank: RANK_OF_CODE[code] ?? 1, ramp: false };
  laddersList(board.map, board.heights);
  const low = ladderMemo!.low[i]!;
  return { rank: low ? low - 1 : 1, ramp: true };
}

/**
 * How big a token at `p` is drawn, against its size on the middle level:
 * the same on every map, a tenth bigger on high ground and a tenth smaller
 * on low (on a ramp, half a level above the lowest it joins). A flat map is
 * all middle.
 */
export function tokenScale(board: Pick<Board, 'map' | 'heights'>, p: Cell): number {
  if (!board.heights) return 1;
  const s = standing(board, p);
  return 1 + LEVEL_SHRINK * (s.rank + (s.ramp ? 0.5 : 0) - 1);
}

/**
 * How wide a creature's token is drawn, in feet, on the middle level: its
 * base less the foot on each side that bases not on one side may crowd into
 * (CROWD_FT), so foes never look to overlap; a tiny one keeps 3/5 of its base.
 */
export const drawnFt = (sizeFt: number) => Math.max(sizeFt - 2 * CROWD_FT, sizeFt * 0.6);

/** Can a melee attack go between creatures standing at `a` and `b`? Not across levels, unless one of them is on a ramp or a ladder. */
export function meleeAcross(board: Pick<Board, 'map' | 'heights'>, a: Cell, b: Cell): boolean {
  if (!board.heights) return true;
  const x = standing(board, a);
  const y = standing(board, b);
  return x.ramp || y.ramp || x.rank === y.rank;
}

/** A ranged weapon attack's bonus to hit from higher ground: +2 for each level the attacker stands above the target. */
export const HIGH_GROUND_PER_LEVEL = 2;
export function highGround(board: Pick<Board, 'map' | 'heights'>, from: Cell, to: Cell): number {
  if (!board.heights) return 0;
  return HIGH_GROUND_PER_LEVEL * Math.max(0, standing(board, from).rank - standing(board, to).rank);
}

/** The index of the height cell a point (in feet) is in; past the edge counts as the edge. */
export function heightSquare(map: { width: number; height: number }, p: Cell): number {
  const { cols, rows } = heightGrid(map);
  return Math.min(rows - 1, Math.max(0, Math.floor(p.y))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(p.x)));
}

/** One ladder: its cells, its bounds in feet, and which way it climbs. */
export interface Ladder {
  cells: number[];
  x: number;
  y: number;
  w: number;
  h: number;
  /** True: it climbs east–west (higher ground on one side, lower on the other); false: north–south. */
  eastWest: boolean;
}

/** A ramp cell's way up: none (not a directed ramp), north–south or east–west. */
export const RAMP_NONE = 0;
export const RAMP_NS = 1;
export const RAMP_EW = 2;

let ladderMemo: { key: string; w: number; h: number; list: Ladder[]; set: ReadonlySet<number>; axis: Uint8Array; low: Uint8Array } | null = null;

/**
 * Ramps and ladders: ramp ground, joined side to side, that touches two
 * levels; it joins the lowest and the highest it touches (low to high
 * at once, if those are what its ends meet). One at most LADDER_FT from top to bottom (along the
 * way from one to the other), however wide, is a ladder (no sides: on and off from any edge); a wider one is a
 * directed ramp, entered only at its ends (see rampAxis). Ramp ground
 * that touches only one level is ordinary ground.
 */
export function laddersList(map: { width: number; height: number }, heights: string | null | undefined): Ladder[] {
  if (!heights) return [];
  if (ladderMemo && ladderMemo.w === map.width && ladderMemo.h === map.height && ladderMemo.key === heights) {
    /*
     * Equal, but perhaps another copy (a reload parses a new string): keep
     * this one, so the next compare is by reference, not 40,000 characters.
     */
    ladderMemo.key = heights;
    return ladderMemo.list;
  }
  const { cols, rows } = heightGrid(map);
  const med = HEIGHT_CODE.ramp;
  const seen = new Uint8Array(cols * rows);
  const list: Ladder[] = [];
  const axis = new Uint8Array(cols * rows);
  /* For each ramp cell, 1 + the rank of the lowest level its ramp touches (0: not a ramp). */
  const lowest = new Uint8Array(cols * rows);
  for (let start = 0; start < cols * rows; start++) {
    if (seen[start] || heights[start] !== med) continue;
    /* One ramp: its cells, and the level cells beside it, summed by rank (x, y, count). */
    const ramp: number[] = [];
    const sums = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    let x0 = cols,
      y0 = rows,
      x1 = -1,
      y1 = -1;
    const todo = [start];
    seen[start] = 1;
    while (todo.length) {
      const i = todo.pop()!;
      ramp.push(i);
      const x = i % cols;
      const y = (i - x) / cols;
      ((x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y)));
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ] as const) {
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const n = ny * cols + nx;
        const code = heights[n];
        if (code === med) {
          if (!seen[n]) ((seen[n] = 1), todo.push(n));
        } else {
          const s = sums[RANK_OF_CODE[code!] ?? 1]!;
          ((s[0]! += nx), (s[1]! += ny), s[2]!++);
        }
      }
    }
    const ranks = [0, 1, 2].filter((r) => sums[r]![2]);
    if (ranks.length) for (const i of ramp) lowest[i] = ranks[0]! + 1;
    if (ranks.length < 2) continue;
    const [hx, hy, hn] = sums[ranks[ranks.length - 1]!]!;
    const [lx, ly, ln] = sums[ranks[0]!]!;
    /* The way from the higher end to the lower: across rows (north–south) or across columns (east–west). */
    const northSouth = Math.abs(hy! / hn! - ly! / ln!) >= Math.abs(hx! / hn! - lx! / ln!);
    const along = northSouth ? y1 - y0 + 1 : x1 - x0 + 1;
    if (along <= LADDER_FT) list.push({ cells: ramp, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, eastWest: !northSouth });
    else for (const i of ramp) axis[i] = northSouth ? RAMP_NS : RAMP_EW;
  }
  ladderMemo = { key: heights, w: map.width, h: map.height, list, set: new Set(list.flatMap((l) => l.cells)), axis, low: lowest };
  return list;
}

/** The cells of every ladder (see laddersList). */
export function laddersOf(map: { width: number; height: number }, heights: string | null | undefined): ReadonlySet<number> {
  if (!heights) return new Set();
  laddersList(map, heights);
  return ladderMemo!.set;
}

/** Each height cell's ramp direction (RAMP_NONE, RAMP_NS, RAMP_EW); ladders and level ground are none. */
export function rampAxis(map: { width: number; height: number }, heights: string): Uint8Array {
  laddersList(map, heights);
  return ladderMemo!.axis;
}

/** Is the point (in feet) on a ladder? */
export function onLadder(board: Pick<Board, 'map' | 'heights'>, p: Cell): boolean {
  return !!board.heights && laddersOf(board.map, board.heights).has(heightSquare(board.map, p));
}

/** Map size limits, in feet per side. Adjustable: nothing else depends on the number. */
export const MAP_LIMITS = { maxFt: 1000 };

/** Base diameter in feet by size category. */
export const SIZE_FT = { tiny: 5, small: 5, medium: 5, large: 10, huge: 15, gargantuan: 20 } as const;
export type SizeCategory = keyof typeof SIZE_FT;

export function validateMap(map: GridMap, limits = MAP_LIMITS): void {
  const { width, height, terrain } = map;
  if (!map.id || typeof map.id !== 'string') throw new RuleError('invalid', 'map needs an id');
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > limits.maxFt || height > limits.maxFt)
    throw new RuleError('invalid', `map must be 1-${limits.maxFt} ft per side`);
  if (typeof terrain !== 'string' || terrain.length !== width * height) throw new RuleError('invalid', `terrain must have ${width * height} cells`);
  for (let i = 0; i < terrain.length; i++) if (!TERRAIN[terrain[i]!]) throw new RuleError('invalid', `unknown terrain code "${terrain[i]}"`);
}

/**
 * Builds a map from rows of terrain codes. `scale` blows each character up
 * into scale × scale cells, so ['#####', '#...#', '#####'] with scale 5 is a
 * 25 × 15 ft room with 5 ft walls.
 */
export function mapFromRows(rows: string[], opts: { scale?: number; id?: string } = {}): GridMap {
  const scale = opts.scale ?? 1;
  const w = rows[0]?.length ?? 0;
  if (rows.some((r) => r.length !== w)) throw new RuleError('invalid', 'rows must have equal length');
  const out: string[] = [];
  for (const r of rows) {
    const line = [...r].map((ch) => ch.repeat(scale)).join('');
    for (let i = 0; i < scale; i++) out.push(line);
  }
  return { id: opts.id ?? 'map', width: w * scale, height: rows.length * scale, terrain: out.join('') };
}

/**
 * A door: door cells (shut or open) that touch side by side, named by the
 * index of its first cell, row-major. Shut, a door is a wall; the GM opens
 * and shuts it (scene.door), and the scene keeps what it did (SceneState.doors).
 */
export interface Door {
  key: string;
  /** Its bounds in feet. */
  x: number;
  y: number;
  w: number;
  h: number;
  cells: number[];
}

const DOOR_CODES = new Set(['+', '/']);
const doorCache = new WeakMap<GridMap, Door[]>();

export function doorsOf(map: GridMap): Door[] {
  const hit = doorCache.get(map);
  if (hit) return hit;
  const { width: W, terrain: t } = map;
  const seen = new Uint8Array(t.length);
  const doors: Door[] = [];
  for (let i = 0; i < t.length; i++) {
    if (seen[i] || !DOOR_CODES.has(t[i]!)) continue;
    const cells: number[] = [];
    const todo = [i];
    seen[i] = 1;
    while (todo.length) {
      const j = todo.pop()!;
      cells.push(j);
      const x = j % W;
      for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W])
        if (k >= 0 && k < t.length && !seen[k] && DOOR_CODES.has(t[k]!)) ((seen[k] = 1), todo.push(k));
    }
    cells.sort((a, b) => a - b);
    const xs = cells.map((j) => j % W);
    const ys = cells.map((j) => (j - (j % W)) / W);
    const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
    doors.push({ key: String(cells[0]), x: x0, y: y0, w: Math.max(...xs) - x0 + 1, h: Math.max(...ys) - y0 + 1, cells });
  }
  doorCache.set(map, doors);
  return doors;
}

const openedCache = new WeakMap<GridMap, { sig: string; map: GridMap }>();

/** The map with the scene's doors as the GM left them; the same object while nothing changes. */
export function withDoors(map: GridMap, doors: Record<string, boolean> | null | undefined): GridMap {
  if (!doors || !Object.keys(doors).length) return map;
  const sig = Object.keys(doors)
    .sort()
    .map((k) => `${k}${doors[k] ? '/' : '+'}`)
    .join(',');
  const hit = openedCache.get(map);
  if (hit?.sig === sig) return hit.map;
  const t = map.terrain.split('');
  for (const d of doorsOf(map)) if (d.key in doors) for (const j of d.cells) t[j] = doors[d.key] ? '/' : '+';
  const out = { ...map, terrain: t.join('') };
  doorCache.set(out, doorsOf(map));
  openedCache.set(map, { sig, map: out });
  return out;
}

/** Whether a door stands open on this map. */
export const doorOpen = (map: GridMap, d: Door): boolean => map.terrain[d.cells[0]!] === '/';

export function terrainAt(map: GridMap, x: number, y: number): TerrainInfo | null {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  return TERRAIN[map.terrain[y * map.width + x]!] ?? null;
}

/**
 * The 1 ft cells under a base of diameter `d` standing at `pos`: those whose
 * centres lie inside the circle. A position names a 1 ft cell and the base
 * is centred on that cell's middle (pos + ½ ft), as the map draws it.
 */
export function coveredCells(pos: Cell, d: number): Cell[] {
  const cells: Cell[] = [];
  const r = Math.ceil(d / 2);
  for (let y = pos.y - r; y <= pos.y + r; y++)
    for (let x = pos.x - r; x <= pos.x + r; x++) {
      const dx = 2 * (x - pos.x);
      const dy = 2 * (y - pos.y);
      if (dx * dx + dy * dy < d * d) cells.push({ x, y });
    }
  return cells;
}

/** How far, in feet, a base may lie over a wall or the map's edge on every side: maps' walls are drawn roughly. */
export const WALL_SLACK_FT = 1;

/** The cells that must be open floor for a base of diameter `d` at `pos`: its footprint less WALL_SLACK_FT all round (never less than its middle cell). */
export function footCells(pos: Cell, d: number): Cell[] {
  return coveredCells(pos, Math.max(1, d - 2 * WALL_SLACK_FT));
}

/** Can a base of diameter `d` stand at `pos`? Its footing (footCells) must be walkable. Ignores creatures. */
export function fits(map: GridMap, pos: Cell, d: number): boolean {
  return footCells(pos, d).every((p) => terrainAt(map, p.x, p.y)?.walkable === true);
}

type Body = Pick<Creature, 'pos' | 'sizeFt'>;

const dist2 = (a: Cell, b: Cell) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** Do two bases overlap? (Touching is not overlapping.) */
export function overlaps(a: Body, b: Body): boolean {
  const sum = a.sizeFt + b.sizeFt;
  return 4 * dist2(a.pos, b.pos) < sum * sum;
}

/** How far bases not on one side may overlap (house rule): a foot, so tokens may crowd a little in a melee. */
export const CROWD_FT = 1;

/** Are two bases in each other's way: overlapping by more than CROWD_FT? */
export function crowds(a: Body, b: Body): boolean {
  const sum = a.sizeFt + b.sizeFt - 2 * CROWD_FT;
  return sum > 0 && 4 * dist2(a.pos, b.pos) < sum * sum;
}

/**
 * Distances between creatures. A creature's distance to another is the gap
 * between their bases plus half a square (2.5 ft). This keeps the feel of a
 * 5 ft grid: bases that touch, or that sit diagonally (a 2.07 ft gap), are
 * within 5 ft, so reach 5 ft covers every "neighbouring square", and a 1 ft
 * nudge does not break adjacency. A base two squares away (5 ft gap) is 7.5 ft
 * away: inside 10 ft reach, outside 5 ft.
 *
 * Within `ft` ⟺ gap ≤ ft − 2.5 ⟺ 2·dist ≤ 2ft − 5 + dA + dB (integers).
 */
export function withinFt(a: Body, b: Body, ft: number): boolean {
  const limit = 2 * ft - 5 + a.sizeFt + b.sizeFt;
  return limit >= 0 && 4 * dist2(a.pos, b.pos) <= limit * limit;
}

/** Distance between two creatures in whole feet (never below 5), for messages: withinFt(a, b, ft) ⟺ distanceFt(a, b) ≤ ft for ft ≥ 5. */
export function distanceFt(a: Body, b: Body): number {
  const gap = Math.sqrt(dist2(a.pos, b.pos)) - (a.sizeFt + b.sizeFt) / 2;
  return Math.max(5, Math.ceil(gap + 2.5 - 1e-9));
}

export const isAlive = (c: Creature) => !c.death.dead && !(c.kind === 'monster' && c.hp === 0);
export const isIncapacitated = (c: Creature) => c.conditions.some((k) => INCAPACITATING.includes(k));

/** Who has charmed this creature: the caster of a charming spell, or the source the GM named. It cannot attack them. */
export function charmedBy(c: Creature): string[] {
  if (!c.conditions.includes('charmed')) return [];
  return c.effects.flatMap((fx) => (!fx.conditions.includes('charmed') ? [] : fx.gm ? (fx.gm.by ? [fx.gm.by.id] : []) : [fx.caster.id]));
}
export const isHostile = (a: Creature, b: Creature) => a.side !== b.side && a.side !== 'neutral' && b.side !== 'neutral';

/** The GM's walking pace (the scene's `pace`): walks out of combat play this many hundredths as fast, in 1-2-5 steps (100: as ever). Only drawing: no rule reads it. */
export const PACE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000] as const;

/** Walking speed after conditions. */
export function effectiveSpeed(c: Creature): number {
  if (!isAlive(c) || c.hp === 0) return 0;
  if (isIncapacitated(c) || c.conditions.includes('grappled') || c.conditions.includes('restrained')) return 0;
  return c.speedFt;
}

/** Movement left this turn. */
export function movementBudget(c: Creature): number {
  /* Bracing Shot: the movement was given up for the turn. */
  if (c.turn.braced) return 0;
  return Math.max(0, effectiveSpeed(c) * (1 + (c.turn.dashed ? 1 : 0) + (c.turn.hasteDashed ? 1 : 0) + (c.turn.bonusDashed ? 1 : 0)) - c.turn.movementUsedFt);
}

export function meleeReach(c: Creature): number | null {
  const melee = c.attacks.filter((a) => a.kind === 'melee');
  return melee.length ? Math.max(...melee.map((a) => a.reachFt ?? 5)) : null;
}

/**
 * Living creatures (other than `self`) in the way of a base of diameter `d`
 * at `pos`. Bases may overlap by no more than CROWD_FT, except for creatures
 * on the same side as `side` (when given): friends may overlap freely, even
 * stand on one spot.
 * Walls and the map's edge still bound them (fits, checkPath).
 */
export function occupantsAt(board: Board, pos: Cell, d: number, selfId?: string, side?: Side): Creature[] {
  return Object.values(board.creatures)
    .filter((o) => o.id !== selfId && !o.ethereal && !o.swarm && isAlive(o) && o.side !== side && crowds({ pos, sizeFt: d }, o))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Can this creature take a reaction right now? */
export function canReact(o: Creature): boolean {
  return o.inCombat && !o.summon && !o.surprised && !o.turn.reactionUsed && !o.slowed && !o.stifled && isAlive(o) && o.hp > 0 && !isIncapacitated(o);
}

/* ------------------------------------------------------------------ */
/* Paths. A path is a list of waypoints (whole feet); the creature    */
/* moves in straight lines between them. Each segment is sampled one  */
/* foot at a time and the base checked at every sample.               */
/* ------------------------------------------------------------------ */

/** Points along a segment, one per foot of its longer axis, excluding the start. Deterministic. */
export function samples(a: Cell, b: Cell): Cell[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  const out: Cell[] = [];
  for (let k = 1; k <= n; k++) out.push({ x: a.x + Math.round((k * dx) / n) || 0, y: a.y + Math.round((k * dy) / n) || 0 });
  return out;
}

/** Terrain that stops spells: walls and closed doors. Low obstacles (crates, rubble) don't. */
export const stopsSpells = (map: GridMap, x: number, y: number) => {
  const t = terrainAt(map, x, y);
  return !t || (!t.walkable && t.blocksSight);
};

/**
 * Is there a clear line from the middle of cell `from` (a position) to the
 * middle of cell `to`? Walked in half-foot steps; a step is stopped only if every cell
 * touching it stops spells, so a line grazing a wall face or slipping past a
 * corner gets through.
 */
export function lineOfEffect(map: GridMap, from: Cell, to: Cell): boolean {
  const ax = 2 * from.x + 1;
  const ay = 2 * from.y + 1;
  const bx = 2 * to.x + 1;
  const by = 2 * to.y + 1;
  const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  for (let k = 1; k < n; k++) {
    const sx = ax + Math.round((k * (bx - ax)) / n);
    const sy = ay + Math.round((k * (by - ay)) / n);
    const xs = sx % 2 === 0 ? [sx / 2 - 1, sx / 2] : [(sx - 1) / 2];
    const ys = sy % 2 === 0 ? [sy / 2 - 1, sy / 2] : [(sy - 1) / 2];
    if (xs.every((x) => ys.every((y) => stopsSpells(map, x, y)))) return false;
  }
  return true;
}

/** Extra cost per foot at a point: difficult terrain, or overgrowth (the dearer: they do not add up). */
const extraAt = (board: Board, p: Cell): number => Math.max(difficultAt(board.map, p) ? 1 : 0, growthAt(board, p));

/**
 * The ground a zone spread over: the open cells within `radiusFt` of its
 * point that it can reach across open ground, so ice and overgrowth stop at
 * walls and closed doors but flow round pillars, and through a doorway only
 * as far as the way round leaves room. A cell counts if its straight
 * distance plus the detour to reach it is within the radius. Kept, per map
 * and terrain, as moves ask often.
 */
export function groundCells(map: GridMap, at: Cell, radiusFt: number): Set<number> {
  const key = `${map.id}|${at.x},${at.y}|${radiusFt}`;
  const hit = GROUND.get(key);
  if (hit && hit.terrain === map.terrain && hit.width === map.width) return hit.cells;
  const cells = new Set<number>();
  const { width, height } = map;
  const x0 = Math.max(0, at.x - radiusFt);
  const x1 = Math.min(width - 1, at.x + radiusFt);
  const y0 = Math.max(0, at.y - radiusFt);
  const y1 = Math.min(height - 1, at.y + radiusFt);
  const open = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && !stopsSpells(map, x, y);
  /* The shortest way over open ground, in steps of 1 and √2, against the same measure straight. */
  const octile = (x: number, y: number) => {
    const dx = Math.abs(x - at.x);
    const dy = Math.abs(y - at.y);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  const dist = new Map<number, number>();
  const heap = new Heap();
  if (open(at.x, at.y)) {
    dist.set(at.y * width + at.x, 0);
    heap.push([0, at.y * width + at.x]);
  }
  while (heap.size) {
    const [d, k] = heap.pop();
    if (d > dist.get(k)!) continue;
    const x = k % width;
    const y = (k - x) / width;
    const euclid = Math.hypot(x - at.x, y - at.y);
    if (euclid + d - octile(x, y) > radiusFt + 1e-9) continue;
    cells.add(k);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || !open(x + dx, y + dy)) continue;
        /* Not squeezing diagonally between two walls. */
        if (dx && dy && !open(x + dx, y) && !open(x, y + dy)) continue;
        const nk = (y + dy) * width + x + dx;
        const nd = d + (dx && dy ? Math.SQRT2 : 1);
        if (nd < (dist.get(nk) ?? Infinity)) {
          dist.set(nk, nd);
          heap.push([nd, nk]);
        }
      }
  }
  if (GROUND.size >= 64) GROUND.clear();
  GROUND.set(key, { terrain: map.terrain, width, cells });
  return cells;
}
const GROUND = new Map<string, { terrain: string; width: number; cells: Set<number> }>();

/** Is a point on a zone's ground? */
export const onGround = (map: GridMap, at: Cell, radiusFt: number, p: Cell): boolean =>
  (p.x - at.x) ** 2 + (p.y - at.y) ** 2 <= radiusFt ** 2 && groundCells(map, at, radiusFt).has(p.y * map.width + p.x);

/** Overgrown ground (Plant Growth, Spike Growth) the point is on: what a foot there costs on top of itself. */
/** The swarms hostile to a creature (Circle of the Hive), whose ground is difficult for it. */
function swarmsAgainst(board: Board, c: Creature): Creature[] {
  return Object.values(board.creatures).filter((o) => o.swarm && o.id !== c.id && isAlive(o) && isHostile(c, o));
}

/** What a foot of a picture's ground costs on top of itself. Hidden ground costs nothing: a player's move is never refused for what they cannot see. */
const slowsBy = (m: MapImage): number => (m.hidden ? 0 : (m.effect?.costFt ?? 0));

export function growthAt(board: Board, p: Cell): number {
  let n = 0;
  for (const z of board.zones ?? []) if (z.kind === 'growth' && z.at && z.costFt && onGround(board.map, z.at, z.radiusFt, p)) n = Math.max(n, z.costFt);
  for (const m of board.areas ?? []) if (slowsBy(m) > n && inArea(board.map, m, p)) n = slowsBy(m);
  return n;
}

/** How far, in feet, a move from `from` along `path` went with its centre on a zone's ground. */
export function feetInside(map: GridMap, from: Cell, path: Cell[], at: Cell, radiusFt: number): number {
  let feet = 0;
  let a = from;
  for (const b of path) {
    const pts = samples(a, b);
    const step = pts.length ? Math.hypot(b.x - a.x, b.y - a.y) / pts.length : 0;
    for (const p of pts) if (onGround(map, at, radiusFt, p)) feet += step;
    a = b;
  }
  return feet;
}

/** The flat cost, in feet, of getting onto a ladder: paid each time a step goes from off it to on it. */
export const LADDER_PENALTY_FT = 10;
const ladderStep = (board: Board, a: Cell, b: Cell): number => (onLadder(board, b) && !onLadder(board, a) ? LADDER_PENALTY_FT : 0);

/** Difficult terrain under the creature's centre (the cell its position names). */
function difficultAt(map: GridMap, p: Cell): boolean {
  return !!terrainAt(map, p.x, p.y)?.difficult;
}

/**
 * Can a step go from one point to its neighbour, as far as heights go? Not
 * over a ledge (two levels side by side: the way between is a ramp or a ladder),
 * and not onto or off a ramp across its sides: a ramp is entered and left
 * only at its ends, along its way up. Ladders have no sides. A diagonal
 * step must be possible as two straight ones, one way round or the other.
 */
function heightStepOk(board: Board, a: Cell, b: Cell): boolean {
  if (!board.heights) return true;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx && dy) {
    const c1 = { x: b.x, y: a.y };
    const c2 = { x: a.x, y: b.y };
    return (straightStepOk(board, a, c1) && straightStepOk(board, c1, b)) || (straightStepOk(board, a, c2) && straightStepOk(board, c2, b));
  }
  return straightStepOk(board, a, b);
}

function straightStepOk(board: Board, a: Cell, b: Cell, axis = rampAxis(board.map, board.heights!)): boolean {
  const ha = heightAt(board, a);
  const hb = heightAt(board, b);
  /* A ledge: two different levels side by side. */
  if (ha !== hb && ha !== 'ramp' && hb !== 'ramp') return false;
  const ra = axis[heightSquare(board.map, a)]!;
  const rb = axis[heightSquare(board.map, b)]!;
  if (ra === rb) return true;
  const dir = ra || rb;
  return dir === RAMP_NS ? a.y !== b.y : a.x !== b.x;
}

/**
 * Would a base at `p` stand across a ledge or a ramp's side? Its footing
 * (footCells: the base less the wall slack) must hold no two neighbouring
 * cells a step couldn't join (see heightStepOk), so a creature can't hang
 * half off a ramp's side or half over a drop: ledges are walls for bases.
 */
function straddles(board: Board, p: Cell, d: number): boolean {
  if (!board.heights) return false;
  const cells = footCells(p, d);
  const w = board.map.width;
  const inside = new Set(cells.map((q) => q.y * w + q.x));
  for (const q of cells) {
    if (inside.has(q.y * w + q.x + 1) && !straightStepOk(board, q, { x: q.x + 1, y: q.y })) return true;
    if (inside.has((q.y + 1) * w + q.x) && !straightStepOk(board, q, { x: q.x, y: q.y + 1 })) return true;
  }
  return false;
}

/** Why the creature can't stand at `p` mid-move, or null if it can. Allies can be passed; hostiles block. */
function blockedAt(board: Board, c: Creature, p: Cell): RuleError | null {
  for (const cell of footCells(p, c.sizeFt)) {
    const t = terrainAt(board.map, cell.x, cell.y);
    if (!t) return new RuleError('blocked', `${p.x},${p.y} runs off the map`);
    if (!t.walkable) return new RuleError('blocked', `${t.name} at ${cell.x},${cell.y} is in the way`);
  }
  if (straddles(board, p, c.sizeFt))
    return new RuleError('blocked', `${c.name} can't stand across a ledge or a ramp's side at ${p.x},${p.y}: heights change only along a ramp or a ladder`);
  /* Tarantella: a dancer tumbles through enemies' spaces. */
  const hostile = c.tumbling ? undefined : occupantsAt(board, p, c.sizeFt, c.id).find((o) => isHostile(c, o));
  if (hostile) return new RuleError('blocked', `${hostile.name} blocks the way`);
  return null;
}

/**
 * Where a creature shoved `ft` feet straight away from `from` ends up
 * (Thunderwave). It goes a foot at a time and stops at the last point its
 * base fits: before a wall, a ledge or a ramp's side (heights change only
 * along a ramp), the map's edge, or another creature (no shoving through or
 * onto anyone). `stoppedBy` names what cut it short; null if it went the
 * whole way. A creature right on `from` goes nowhere. With `pull` it is
 * dragged toward `from` instead (Binding Chain), stopping against whoever stands there.
 * `hard`: it was stopped by a wall, the map's edge or a creature (`into`), not a drop.
 */
export function pushTo(
  board: Board,
  c: Creature,
  from: Cell,
  ft: number,
  pull = false,
): { to: Cell; ft: number; stoppedBy: string | null; into: string | null; hard: boolean } {
  const dx = pull ? from.x - c.pos.x : c.pos.x - from.x;
  const dy = pull ? from.y - c.pos.y : c.pos.y - from.y;
  const len = Math.hypot(dx, dy);
  /* Illuminated Bulwark: a conscious Radiant Star paladin holds its place. */
  /* Hold the Breach: a raging Siegebreaker is not moved either. */
  /* Immovable: nor a Defender, nor a Sigil Knight with Quake lit. */
  const fixed =
    (!!c.traits?.illuminatedBulwark ||
      !!c.traits?.defender?.immovable ||
      !!c.sigils?.includes('quake') ||
      !!c.traits?.circle?.unmoved ||
      (!!c.traits?.holdBreach && c.raging !== undefined)) &&
    c.hp > 0 &&
    !c.conditions.includes('unconscious');
  if (!len || ft <= 0 || fixed) return { to: { ...c.pos }, ft: 0, stoppedBy: null, into: null, hard: false };
  let at = c.pos;
  let stoppedBy: string | null = null;
  let into: string | null = null;
  let hard = false;
  for (let k = 1; k <= ft; k++) {
    const p = { x: Math.round(c.pos.x + (dx / len) * k), y: Math.round(c.pos.y + (dy / len) * k) };
    if (p.x === at.x && p.y === at.y) continue;
    const ground = footCells(p, c.sizeFt).map((q) => terrainAt(board.map, q.x, q.y));
    const wall = ground.find((t) => !t?.walkable);
    if (ground.some((t) => !t)) [stoppedBy, hard] = ['the edge of the map', true];
    else if (wall) [stoppedBy, hard] = [wall.name, true];
    else if (straddles(board, p, c.sizeFt) || !heightStepOk(board, at, p)) stoppedBy = 'a drop';
    else {
      const other = Object.values(board.creatures).find(
        (o) => o.id !== c.id && !o.ethereal && !o.swarm && isAlive(o) && crowds({ pos: p, sizeFt: c.sizeFt }, o),
      );
      if (other) [stoppedBy, into, hard] = [other.name, other.id, true];
    }
    if (stoppedBy) break;
    at = p;
  }
  return { to: { ...at }, ft: Math.round(Math.hypot(at.x - c.pos.x, at.y - c.pos.y)), stoppedBy, into, hard };
}

export interface PathOptions {
  /** Look for opportunity attacks (combat, mover in the fight, not disengaged). */
  provoke?: boolean;
  /** Creatures already asked about this move; leaving their reach again is not a new trigger. */
  ignore?: string[];
}

/** Where a move first leaves a hostile's reach: it halts at the last point still inside. */
export interface LeavePoint {
  leaves: string[];
  /** Waypoints travelled before halting (ends at the halt point); empty if it halts where it started. */
  travelled: Cell[];
  costFt: number;
  /** The rest of the move, from the end of the interrupted segment. */
  remaining: Cell[];
}

export interface PathCheck {
  costFt: number;
  /** Everyone provoked anywhere along the path. */
  provokedBy: string[];
  firstLeave: LeavePoint | null;
}

const isPoint = (p: unknown): p is Cell => !!p && Number.isInteger((p as Cell).x) && Number.isInteger((p as Cell).y);

/**
 * Validates a path and prices it: the length of each straight segment, each
 * foot costing one more for difficult terrain and one more for crawling
 * (stacking), plus LADDER_PENALTY_FT each time it gets onto a ladder.
 * Throws RuleError. The total is rounded up to the foot.
 */
/** The map with shallow water as plain floor, once per map: a monk's Unarmored Movement runs over it. */
const dryCache = new WeakMap<GridMap, GridMap>();
function dryMap(map: GridMap): GridMap {
  let dry = dryCache.get(map);
  if (!dry) dryCache.set(map, (dry = map.terrain.includes('~') ? { ...map, terrain: map.terrain.replaceAll('~', '.') } : map));
  return dry;
}

/** The map with its own difficult ground and shallow water as plain floor, once per map: Land's Stride walks them at no extra cost. */
const strideCache = new WeakMap<GridMap, GridMap>();
function strideMap(map: GridMap): GridMap {
  let open = strideCache.get(map);
  if (!open) strideCache.set(map, (open = /[,~]/.test(map.terrain) ? { ...map, terrain: map.terrain.replace(/[,~]/g, '.') } : map));
  return open;
}

/**
 * The board as a creature's moves meet it: flat, for one that climbs (Spider
 * Climb); dry, for one that runs on water; open, for one with Land's Stride
 * (the map's own rough ground; ice and spell-grown overgrowth still slow it).
 */
function climbs(board: Board, c: Creature): Board {
  let b = c.climbing && board.heights ? { ...board, heights: null } : board;
  const map = c.traits?.landsStride ? strideMap(b.map) : c.traits?.monk?.wallRun || c.swimming ? dryMap(b.map) : b.map;
  if (map !== b.map) b = { ...b, map };
  /* Pictures of water, and for Land's Stride any ground no spell laid but ice, are as easy for it as those painted on the map. */
  const [stride, water] = [!!c.traits?.landsStride, !!c.traits?.monk?.wallRun || !!c.swimming];
  if ((stride || water) && b.areas?.length)
    b = { ...b, areas: b.areas.filter((m) => !(m.effect?.water && (stride || water)) && !(stride && !m.source && !m.effect?.slipDc)) };
  return b;
}

export function checkPath(board: Board, c: Creature, path: Cell[], opts: PathOptions = {}): PathCheck {
  if (!Array.isArray(path) || path.length === 0) throw new RuleError('invalid', 'path is empty');
  if (path.length > 100) throw new RuleError('invalid', 'too many waypoints');
  /* A climber (Spider Climb) goes up and down as if the ground were flat. */
  const ground = climbs(board, c);
  const ignore = new Set(opts.ignore ?? []);
  const threats = opts.provoke
    ? Object.values(board.creatures)
        .filter((o) => o.id !== c.id && !ignore.has(o.id) && canReact(o) && isHostile(c, o) && meleeReach(o) !== null && !charmedBy(o).includes(c.id))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    : [];
  /* In reach, and not across a ledge (no melee between levels but from a ramp). */
  const inReach = (p: Cell, o: Creature) => withinFt({ pos: p, sizeFt: c.sizeFt }, o, meleeReach(o)!) && meleeAcross(board, p, o.pos);
  const crawl = c.conditions.includes('prone') ? 1 : 0;
  /* A hostile swarm's ground (Circle of the Hive) is difficult, as the map's own: the dearer counts, they do not add up. */
  const swarms = swarmsAgainst(board, c);
  const extra = (b: Board, p: Cell) => Math.max(extraAt(b, p), swarms.some((o) => crowds({ pos: p, sizeFt: c.sizeFt }, o)) ? 1 : 0);
  const provoked = new Set<string>();
  let firstLeave: LeavePoint | null = null;
  let from = c.pos;
  let total = 0;
  let length = 0;
  /* A creature standing where it can't (put there with pathfinding off, or walled in since) walks out freely until it first reaches open ground. */
  let stuck = blockedAt(ground, c, c.pos) !== null;
  for (let w = 0; w < path.length; w++) {
    const to = path[w]!;
    if (!isPoint(to)) throw new RuleError('invalid', 'waypoints need integer x and y (feet)');
    const pts = samples(from, to);
    if (!pts.length) throw new RuleError('invalid', 'a waypoint repeats the one before it');
    const segLen = Math.sqrt(dist2(from, to));
    length += segLen;
    if (length > 1000) throw new RuleError('invalid', 'path is too long');
    let prev = from;
    let mults = 0;
    let flat = 0;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k]!;
      const blocked = blockedAt(ground, c, p);
      if (!stuck) {
        if (blocked) throw blocked;
        if (!heightStepOk(ground, prev, p))
          throw new RuleError('blocked', `a ledge at ${p.x},${p.y} is in the way: heights change only by a ramp, entered at its ends, or a ladder`);
      }
      stuck &&= blocked !== null;
      mults += 1 + extra(ground, p) + crawl;
      const climb = ladderStep(ground, prev, p);
      flat += climb;
      const leaves = threats.filter((o) => inReach(prev, o) && !inReach(p, o)).map((o) => o.id);
      for (const id of leaves) provoked.add(id);
      if (leaves.length && !firstLeave) {
        const travelled = [...path.slice(0, w).map((q) => ({ x: q.x, y: q.y }))];
        if (k > 0) travelled.push({ x: prev.x, y: prev.y });
        const partial = total + flat - climb + (segLen * (mults - (1 + extra(ground, p) + crawl))) / pts.length;
        firstLeave = {
          leaves,
          travelled,
          costFt: Math.ceil(partial - 1e-9),
          remaining: path.slice(w).map((q) => ({ x: q.x, y: q.y })),
        };
      }
      prev = p;
    }
    total += (segLen * mults) / pts.length + flat;
    from = to;
  }
  const blocker = occupantsAt(board, from, c.sizeFt, c.id, c.side)[0];
  if (blocker) throw new RuleError('occupied', `cannot end movement in ${blocker.name}'s space`);
  return { costFt: Math.ceil(total - 1e-9), provokedBy: [...provoked].sort(), firstLeave };
}

/** Binary min-heap of [priority, key]. */
class Heap {
  private h: [number, number][] = [];
  get size() {
    return this.h.length;
  }
  push(item: [number, number]) {
    const h = this.h;
    h.push(item);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p]![0] <= h[i]![0]) break;
      [h[p], h[i]] = [h[i]!, h[p]!];
      i = p;
    }
  }
  pop(): [number, number] {
    const h = this.h;
    const top = h[0]!;
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && h[l]![0] < h[m]![0]) m = l;
        if (r < h.length && h[r]![0] < h[m]![0]) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i]!, h[m]!];
        i = m;
      }
    }
    return top;
  }
}

/*
 * The ground under a base of one size, worked out once per map, heights and
 * size and kept: findPath runs on every hover, and these never change
 * between moves. Each array has a byte per 1 ft cell.
 *   stand  the base fits there (footCells walkable, not across a ledge)
 *   steps  bit d set: heights allow the step to neighbour d (STEPS order)
 *   slow   difficult terrain under the centre
 *   ladder on a ladder
 *   part   which connected stretch of standing ground it is in (0: none),
 *          ignoring creatures: different parts can never be joined
 */
interface Ground {
  stand: Uint8Array;
  steps: Uint8Array;
  slow: Uint8Array;
  ladder: Uint8Array;
  part: Int32Array;
}

/** The eight neighbours, in the order findPath has always tried them. */
const STEPS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

const groundMemo = new WeakMap<GridMap, { heights: string | null; sizeFt: number; ground: Ground }[]>();

function groundFor(board: Board, sizeFt: number): Ground {
  const heights = board.heights ?? null;
  let kept = groundMemo.get(board.map);
  if (!kept) groundMemo.set(board.map, (kept = []));
  /* Heights are a long string: compared, not hashed (the same string, as a rule, so a quick compare). */
  let hit = kept.find((e) => e.sizeFt === sizeFt && e.heights === heights);
  if (hit) hit.heights = heights; /* this copy from now on: the next compare is by reference */
  else {
    if (kept.length >= 8) kept.shift();
    kept.push((hit = { heights, sizeFt, ground: buildGround(board, sizeFt) }));
  }
  return hit.ground;
}

function buildGround(board: Board, sizeFt: number): Ground {
  const { width: w, height: h } = board.map;
  const n = w * h;
  const walk = new Uint8Array(n);
  const slow = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const t = TERRAIN[board.map.terrain[i]!];
    walk[i] = t?.walkable ? 1 : 0;
    slow[i] = t?.difficult ? 1 : 0;
  }
  /* Straight steps heights allow: east (x to x+1) and south (y to y+1); the reverse is the same step. */
  const east = new Uint8Array(n).fill(1);
  const south = new Uint8Array(n).fill(1);
  const ladder = new Uint8Array(n);
  if (board.heights) {
    const axis = rampAxis(board.map, board.heights);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (x + 1 < w) east[i] = straightStepOk(board, { x, y }, { x: x + 1, y }, axis) ? 1 : 0;
        if (y + 1 < h) south[i] = straightStepOk(board, { x, y }, { x, y: y + 1 }, axis) ? 1 : 0;
      }
    for (const i of laddersOf(board.map, board.heights)) if (i < n) ladder[i] = 1;
  }
  /* A straight step between neighbouring cells i and j (|dx| + |dy| = 1). */
  const straight = (i: number, j: number) => (j === i + 1 ? east[i] : j === i - 1 ? east[j] : j === i + w ? south[i] : south[j]) === 1;

  const foot = footCells({ x: 0, y: 0 }, sizeFt);
  const stand = new Uint8Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let ok = true;
      for (const f of foot) {
        const fx = x + f.x;
        const fy = y + f.y;
        if (fx < 0 || fy < 0 || fx >= w || fy >= h || !walk[fy * w + fx]) {
          ok = false;
          break;
        }
      }
      if (ok && board.heights) {
        /* Not across a ledge or a ramp's side (straddles): every pair of neighbouring foot cells joined by a step. */
        for (const f of foot) {
          const i = (y + f.y) * w + x + f.x;
          if ((foot.some((o) => o.x === f.x + 1 && o.y === f.y) && !east[i]) || (foot.some((o) => o.x === f.x && o.y === f.y + 1) && !south[i])) {
            ok = false;
            break;
          }
        }
      }
      stand[y * w + x] = ok ? 1 : 0;
    }

  /* Which neighbours heights let a step reach; a diagonal must work as two straight steps, one way round or the other. */
  const steps = new Uint8Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let bits = 0;
      STEPS.forEach(([dx, dy], d) => {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
        const j = ny * w + nx;
        const ok = dx && dy ? (straight(i, y * w + nx) && straight(y * w + nx, j)) || (straight(i, ny * w + x) && straight(ny * w + x, j)) : straight(i, j);
        if (ok) bits |= 1 << d;
      });
      steps[i] = bits;
    }

  const part = new Int32Array(n);
  let label = 0;
  const todo: number[] = [];
  for (let s = 0; s < n; s++) {
    if (!stand[s] || part[s]) continue;
    part[s] = ++label;
    todo.push(s);
    while (todo.length) {
      const i = todo.pop()!;
      for (let d = 0; d < 8; d++) {
        if (!(steps[i]! & (1 << d))) continue;
        const j = i + STEPS[d]![1] * w + STEPS[d]![0];
        if (stand[j] && !part[j]) ((part[j] = label), todo.push(j));
      }
    }
  }
  return { stand, steps, slow, ladder, part };
}

/** The ground under a 1 ft base: where it may stand, and which neighbours heights let a step reach (bit d: STEPS[d]; 4 east, 6 south). Kept per map and heights. */
export function stepsGround(board: Board): { walk: Uint8Array; steps: Uint8Array } {
  const g = groundFor(board, 1);
  return { walk: g.stand, steps: g.steps };
}

/** What a walk costs a creature: the ground for its size, where hostiles bar the way, the slow ground (overgrowth too), and a crawl's extra foot. */
function walking(board: Board, c: Creature, ground = climbs(board, c)) {
  const { width, height } = board.map;
  const g = groundFor(ground, c.sizeFt);
  /* Points where a hostile's base would be in the way (overlapping by more than CROWD_FT, as occupantsAt): marked once, around each hostile. */
  const foe = new Uint8Array(width * height);
  for (const o of Object.values(board.creatures)) {
    if (o.id === c.id || o.ethereal || o.swarm || c.tumbling || !isAlive(o) || !isHostile(c, o)) continue;
    const r = Math.ceil((c.sizeFt + o.sizeFt) / 2);
    for (let y = Math.max(0, o.pos.y - r); y <= Math.min(height - 1, o.pos.y + r); y++)
      for (let x = Math.max(0, o.pos.x - r); x <= Math.min(width - 1, o.pos.x + r); x++)
        if (crowds({ pos: { x, y }, sizeFt: c.sizeFt }, o)) foe[y * width + x] = 1;
  }
  const crawl = c.conditions.includes('prone') ? 1 : 0;
  /* Overgrowth on the map's own difficult ground: laid over a copy, as it comes and goes with spells. */
  let slow = g.slow;
  for (const z of board.zones ?? []) {
    if (z.kind !== 'growth' || !z.at || !z.costFt) continue;
    if (slow === g.slow) slow = Uint8Array.from(g.slow);
    for (const i of groundCells(board.map, z.at, z.radiusFt)) slow[i] = Math.max(slow[i]!, z.costFt);
  }
  for (const m of ground.areas ?? []) {
    const n = slowsBy(m);
    if (!n) continue;
    if (slow === g.slow) slow = Uint8Array.from(g.slow);
    const k = areaMask(board.map, m);
    for (let y = 0; y < k.h; y++)
      for (let x = 0; x < k.w; x++) {
        const i = (k.y0 + y) * width + k.x0 + x;
        if (k.bits[y * k.w + x] && slow[i]! < n) slow[i] = n;
      }
  }
  /* A hostile swarm's ground (Circle of the Hive): hard going. */
  for (const o of swarmsAgainst(board, c)) {
    if (slow === g.slow) slow = Uint8Array.from(g.slow);
    const r = Math.ceil((c.sizeFt + o.sizeFt) / 2);
    for (let y = Math.max(0, o.pos.y - r); y <= Math.min(height - 1, o.pos.y + r); y++)
      for (let x = Math.max(0, o.pos.x - r); x <= Math.min(width - 1, o.pos.x + r); x++)
        if (crowds({ pos: { x, y }, sizeFt: c.sizeFt }, o)) slow[y * width + x] = Math.max(slow[y * width + x]!, 1);
  }
  return { g, foe, slow, crawl };
}

/**
 * How far each point of the map is for a creature to walk, in feet, as the
 * path search counts it (Infinity: not within `maxCostFt`, or no way there),
 * and which points a hostile stands on: for shading what a move can't reach.
 */
export function walkCosts(board: Board, creatureId: string, maxCostFt: number): { costFt: Float64Array; foe: Uint8Array } | null {
  const c = board.creatures[creatureId];
  const { width, height } = board.map;
  if (!c || c.pos.x < 0 || c.pos.y < 0 || c.pos.x >= width || c.pos.y >= height) return null;
  const { g, foe, slow, crawl } = walking(board, c);
  const open_ = (i: number) => g.stand[i] === 1 && foe[i] === 0;
  const dist = new Float64Array(width * height).fill(Infinity);
  const start = c.pos.y * width + c.pos.x;
  dist[start] = 0;
  const open = new Heap();
  open.push([0, start]);
  while (open.size) {
    const [d, k] = open.pop();
    if (d > dist[k]! + 1e-9) continue;
    const x = k % width;
    const y = (k - x) / width;
    const stuck = !open_(k);
    const bits = g.steps[k]!;
    for (let s = 0; s < 8; s++) {
      const [dx, dy] = STEPS[s]!;
      const nx = x + dx;
      const ny = y + dy;
      if (stuck ? nx < 0 || ny < 0 || nx >= width || ny >= height : !(bits & (1 << s))) continue;
      const nk = ny * width + nx;
      if (!stuck && !open_(nk)) continue;
      const nd = d + (dx && dy ? Math.SQRT2 : 1) * (1 + slow[nk]! + crawl) + (g.ladder[nk] && !g.ladder[k] ? LADDER_PENALTY_FT : 0);
      if (nd < dist[nk]! && nd <= maxCostFt + 1e-9) {
        dist[nk] = nd;
        open.push([nd, nk]);
      }
    }
  }
  return { costFt: dist, foe };
}

/**
 * A short path to `to` for previews and click-to-move: A* over whole-foot
 * points, then straightened into as few waypoints as the walls allow. The
 * server never trusts it; it re-checks the path with checkPath.
 *
 * The ground (where a base fits, which steps heights allow, what is
 * connected) comes from groundFor, so a search only looks at creatures: a
 * point is open if the base fits and no hostile's base is in its way. A
 * target on ground not connected to the start fails at once, and the search
 * never goes past what the budget could pay for.
 */
export function findPath(board: Board, creatureId: string, to: Cell, maxCostFt = Infinity): { path: Cell[]; costFt: number } | null {
  const c = board.creatures[creatureId];
  if (!c || !isPoint(to)) return null;
  const ground = climbs(board, c);
  if (to.x === c.pos.x && to.y === c.pos.y) return null;
  if (blockedAt(ground, c, to) || occupantsAt(board, to, c.sizeFt, c.id, c.side).length) return null;
  const { width, height } = board.map;
  const { g, foe, slow, crawl } = walking(board, c, ground);
  const start = c.pos.y * width + c.pos.x;
  const goal = to.y * width + to.x;
  if (c.pos.x >= 0 && c.pos.y >= 0 && c.pos.x < width && c.pos.y < height && g.part[start] && g.part[start] !== g.part[goal]) return null;
  const open_ = (i: number) => g.stand[i] === 1 && foe[i] === 0;
  const dist = new Float64Array(width * height).fill(Infinity);
  const prev = new Int32Array(width * height).fill(-1);
  const h = (x: number, y: number) => Math.sqrt((x - to.x) * (x - to.x) + (y - to.y) * (y - to.y));
  dist[start] = 0;
  const open = new Heap();
  open.push([h(c.pos.x, c.pos.y), start]);
  let found = false;
  while (open.size) {
    const [f, k] = open.pop();
    const x = k % width;
    const y = (k - x) / width;
    const d = dist[k]!;
    if (f - h(x, y) > d + 1e-9) continue;
    if (k === goal) {
      found = true;
      break;
    }
    if (d > maxCostFt) continue;
    /* From where it can't stand (only ever on the way out from a stuck start: see checkPath), any step goes. */
    const stuck = !open_(k);
    const bits = g.steps[k]!;
    for (let s = 0; s < 8; s++) {
      const [dx, dy] = STEPS[s]!;
      const nx = x + dx;
      const ny = y + dy;
      if (stuck ? nx < 0 || ny < 0 || nx >= width || ny >= height : !(bits & (1 << s))) continue;
      const nk = ny * width + nx;
      if (!stuck && !open_(nk)) continue;
      const step = (dx && dy ? Math.SQRT2 : 1) * (1 + slow[nk]! + crawl) + (g.ladder[nk] && !g.ladder[k] ? LADDER_PENALTY_FT : 0);
      const nd = d + step;
      if (nd < dist[nk]!) {
        dist[nk] = nd;
        prev[nk] = k;
        const nf = nd + h(nx, ny);
        /* The rest costs at least the straight distance: past the budget, it can't be paid for. */
        if (nf <= maxCostFt + 1e-9) open.push([nf, nk]);
      }
    }
  }
  if (!found) return null;
  const nodes: Cell[] = [];
  for (let k = goal; k !== -1; k = prev[k]!) nodes.unshift({ x: k % width, y: Math.floor(k / width) });
  /*
   * Can the base go straight from a to b? Every sample open, each foot of it a step heights allow, and it costs no more than the
   * walk it cuts short (a straight line through difficult ground the walk went round would overspend the movement).
   */
  const clear = (a: Cell, b: Cell) => {
    let pk = a.y * width + a.x;
    let px = a.x;
    let py = a.y;
    const pts = samples(a, b);
    let mults = 0;
    let flat = 0;
    for (const p of pts) {
      if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) return false;
      const k = p.y * width + p.x;
      mults += 1 + slow[k]! + crawl;
      if (g.ladder[k] && !g.ladder[pk]) flat += LADDER_PENALTY_FT;
      if (!open_(pk)) {
        ((pk = k), (px = p.x), (py = p.y));
        continue;
      }
      if (!open_(k)) return false;
      const s = (p.y - py + 1) * 3 + (p.x - px + 1);
      const d = s < 4 ? s : s - 1;
      if (k !== pk && !(g.steps[pk]! & (1 << d))) return false;
      ((pk = k), (px = p.x), (py = p.y));
    }
    const straight = (Math.sqrt(dist2(a, b)) * mults) / pts.length + flat;
    return straight <= dist[b.y * width + b.x]! - dist[a.y * width + a.x]! + 1e-6;
  };
  /* Straighten: from each anchor, jump to the furthest node in a clear straight line. */
  const path: Cell[] = [];
  let i = 0;
  while (i < nodes.length - 1) {
    let j = nodes.length - 1;
    while (j > i + 1 && !clear(nodes[i]!, nodes[j]!)) j--;
    path.push(nodes[j]!);
    i = j;
  }
  try {
    const { costFt } = checkPath(board, c, path);
    return costFt <= maxCostFt ? { path, costFt } : null;
  } catch {
    return null;
  }
}
