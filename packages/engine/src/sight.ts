/*
 * Sight: what can be seen from where, for the fog of war. Walls and shut
 * doors stand in the way (TERRAIN's blocksSight; off the map counts as a
 * wall); a wall's own face is seen. In bright or dim light sight has no
 * limit. In the dark a cell is seen when it is in line of sight and lit (by
 * a light a creature carries, which walls stop too) or within darkvision.
 *
 * The walk is symmetric shadowcasting over 1 ft cells: if a cell can be
 * seen from another, that one can be seen from it.
 */

import { coveredCells, TERRAIN } from './grid';
import { LIGHTS, type Board, type Cell, type Creature, type GridMap, type LightKind, type LightLevel } from './types';

/*
 * What stands in the way of sight, one byte per cell (1: a wall, a shut
 * door): worked out once per map's terrain, as a look walks most of the map.
 */
const opaqueSeen = new Map<string, Uint8Array>();
function opaqueOf(map: GridMap): Uint8Array {
  let o = opaqueSeen.get(map.terrain);
  if (o) return o;
  o = new Uint8Array(map.width * map.height);
  for (let i = 0; i < o.length; i++) {
    const t = TERRAIN[map.terrain[i]!];
    o[i] = !t || t.blocksSight ? 1 : 0;
  }
  if (opaqueSeen.size >= 8) opaqueSeen.delete(opaqueSeen.keys().next().value!);
  opaqueSeen.set(map.terrain, o);
  return o;
}

/* The quadrants: a cell at (depth, col) is (o.x + col·ax + depth·bx, o.y + col·ay + depth·by). */
const QUADRANTS = [
  [1, 0, 0, -1],
  [1, 0, 0, 1],
  [0, 1, 1, 0],
  [0, 1, -1, 0],
] as const;

/**
 * Marks in `out` (one byte per cell, row-major) every cell seen from the
 * middle of cell `o`, out to `rangeFt` (Infinity: no limit).
 */
export function viewshed(map: GridMap, o: Cell, rangeFt: number, out: Uint8Array): void {
  const { width: w, height: h } = map;
  if (o.x < 0 || o.y < 0 || o.x >= w || o.y >= h) return;
  const opaque = opaqueOf(map);
  out[o.y * w + o.x] = 1;
  const r2 = rangeFt * rangeFt;
  const maxDepth = Number.isFinite(rangeFt) ? Math.ceil(rangeFt) : Math.max(w, h);
  for (const [ax, ay, bx, by] of QUADRANTS) {
    const rows: [number, number, number][] = [[1, -1, 1]];
    while (rows.length) {
      const [depth, s0, end] = rows.pop()!;
      if (depth > maxDepth) continue;
      let start = s0;
      const lo = Math.floor(depth * start + 0.5);
      const hi = Math.ceil(depth * end - 0.5);
      let prevWall = -1;
      for (let col = lo; col <= hi; col++) {
        const x = o.x + col * ax + depth * bx;
        const y = o.y + col * ay + depth * by;
        const inside = x >= 0 && y >= 0 && x < w && y < h;
        const wall = inside ? opaque[y * w + x]! : 1;
        if (inside) {
          const dx = x - o.x;
          const dy = y - o.y;
          if (dx * dx + dy * dy <= r2 && (wall || (col >= depth * start && col <= depth * end))) out[y * w + x] = 1;
        }
        if (prevWall === 1 && !wall) start = (2 * col - 1) / (2 * depth);
        if (prevWall === 0 && wall) rows.push([depth + 1, start, (2 * col - 1) / (2 * depth)]);
        prevWall = wall;
      }
      if (prevWall === 0) rows.push([depth + 1, start, end]);
    }
  }
}

/** How far a creature sees unaided in this light: no limit unless it is dark, then its darkvision (0: nothing past its own square). */
export const sightRangeFt = (c: Pick<Creature, 'darkvisionFt'>, light: LightLevel): number => (light === 'dark' ? (c.darkvisionFt ?? 0) : Infinity);

/**
 * The party proper: characters, and creatures a player runs (a summons, a hireling).
 * A friendly creature the GM runs is on their side but neither sees for them nor is always seen.
 */
export const partyMember = (c: Creature): boolean => c.side === 'party' && (c.kind === 'character' || !!c.controller);

/** The creatures whose eyes clear the fog: the party's, unless hidden by the GM, unconscious or dead. */
export const partyEyes = (board: Board): Creature[] =>
  Object.values(board.creatures).filter((c) => partyMember(c) && !c.hidden && !c.death.dead && !c.conditions.includes('unconscious'));

/* Where a light reaches, cleared after each use: a map's worth of bytes needn't be made anew for every light. */
let shineScratch = new Uint8Array(0);

/** Where a light shines: 2 bright, 1 dim, 0 not at all (keeps the brighter of what `out` has). */
export function shine(map: GridMap, o: Cell, reachOf: { brightFt: number; dimFt: number }, out: Uint8Array): void {
  const { brightFt, dimFt } = reachOf;
  const reach = brightFt + dimFt;
  if (shineScratch.length !== out.length) shineScratch = new Uint8Array(out.length);
  const lit = shineScratch;
  viewshed(map, o, reach, lit);
  const w = map.width;
  const b2 = brightFt * brightFt;
  /* Read back what the light reached, clearing the scratch as it goes (a look marks nothing past its reach). */
  for (let y = Math.max(0, o.y - reach); y <= Math.min(map.height - 1, o.y + reach); y++)
    for (let x = Math.max(0, o.x - reach); x <= Math.min(w - 1, o.x + reach); x++) {
      const i = y * w + x;
      if (!lit[i]) continue;
      lit[i] = 0;
      const v = (x - o.x) ** 2 + (y - o.y) ** 2 <= b2 ? 2 : 1;
      if (v > out[i]!) out[i] = v;
    }
}

/** How lit each cell is by the lights creatures carry and those placed on the map (and any extra ones: a light carried along a path): 2 bright, 1 dim, 0 none. Hidden creatures' lights do not show. */
export function lightCells(board: Board, extra: { light: LightKind; at: Cell }[] = []): Uint8Array {
  const out = new Uint8Array(board.map.width * board.map.height);
  for (const c of Object.values(board.creatures)) if (c.light && !c.hidden) shine(board.map, c.pos, LIGHTS[c.light], out);
  for (const o of board.objects ?? []) if (o.kind === 'light' && o.lit) shine(board.map, o.pos, o, out);
  for (const e of extra) shine(board.map, e.at, LIGHTS[e.light], out);
  return out;
}

/** How far one sees without a light shining there: in dim light, and in the dark: nothing, but by darkvision (which reaches farther where it is longer). */
export const DIM_SIGHT_FT = 60;
export const DARK_SIGHT_FT = 0;

/**
 * Every cell the party sees now, from where each of them stands (and any extra points: a path walked, carrying its light; in bright light an
 * extra point may look only so far, `rangeFt`). `lit`: lightCells, if
 * already worked out. `whose`: only these of the party look (a player's own tokens). `known`: cells already revealed ('1' each), whose
 * being seen by a light's grace needn't be found out again (the fog's reveal asks only what is new).
 */
export function partySight(
  board: Board,
  light: LightLevel,
  extra: { creature: Creature; at: Cell; rangeFt?: number }[] = [],
  lit?: Uint8Array,
  whose?: (c: Creature) => boolean,
  known?: string | null,
): Uint8Array {
  const out = new Uint8Array(board.map.width * board.map.height);
  const eyes = partyEyes(board).filter((c) => !whose || whose(c));
  const looks: { creature: Creature; at: Cell; rangeFt?: number }[] = [...eyes.map((c) => ({ creature: c, at: c.pos })), ...extra];
  if (light === 'bright') {
    for (const e of looks) viewshed(board.map, e.at, e.rangeFt ?? Infinity, out);
    return out;
  }
  /*
   * A light one of those looking carries shines from where it looks: what it lights there is in that look's line of sight and within the
   * light's reach, so that look sees it, by looking as far as the light reaches. Only the other lights are worked out as lit cells, and
   * looked for from every look. (With `lit` given, its cells are all of them.)
   */
  const carried = (e: { creature: Creature }) => (lit || !e.creature.light ? 0 : LIGHTS[e.creature.light].brightFt + LIGHTS[e.creature.light].dimFt);
  let shining = lit;
  if (!shining) {
    const creatures = { ...board.creatures };
    for (const c of eyes) if (c.light) creatures[c.id] = { ...c, light: null };
    shining = lightCells({ ...board, creatures });
  }
  const w = board.map.width;
  /* The lit cells (not yet known), and the box around them. */
  const litAt: number[] = [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < shining.length; i++) {
    if (!shining[i] || known?.charCodeAt(i) === 49) continue;
    litAt.push(i);
    const x = i % w;
    const y = (i - x) / w;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const los = litAt.length ? new Uint8Array(out.length) : null;
  for (const e of looks) {
    /* By its own eyes: what is in line of sight within its sight (darkvision, the dim light's own, the light it carries). */
    const dv = Math.max(e.creature.darkvisionFt ?? 0, light === 'dim' ? DIM_SIGHT_FT : DARK_SIGHT_FT, carried(e));
    viewshed(board.map, e.at, dv, out);
    if (!los) continue;
    /* By the lights: the lit cells in line of sight, looking no farther than the farthest of them. */
    const reach = Math.hypot(Math.max(e.at.x - x0, x1 - e.at.x), Math.max(e.at.y - y0, y1 - e.at.y));
    los.fill(0);
    viewshed(board.map, e.at, reach, los);
    for (const i of litAt) if (los[i]) out[i] = 1;
  }
  return out;
}

/** Runs of cells newly seen (start, length, start, length, …): set in `seen`, not yet in `revealed` ('1' per revealed cell; null: none). */
export function newlyRevealed(seen: Uint8Array, revealed: string | null | undefined): number[] {
  const runs: number[] = [];
  let start = -1;
  for (let i = 0; i <= seen.length; i++) {
    const fresh = i < seen.length && seen[i] === 1 && revealed?.charCodeAt(i) !== 49;
    if (fresh && start < 0) start = i;
    else if (!fresh && start >= 0) {
      runs.push(start, i - start);
      start = -1;
    }
  }
  return runs;
}

/** The revealed string with runs added. */
export function addRuns(revealed: string | null | undefined, size: number, runs: number[]): string {
  const a = revealed && revealed.length === size ? revealed.split('') : Array<string>(size).fill('0');
  for (let k = 0; k < runs.length; k += 2) for (let i = runs[k]!; i < runs[k]! + runs[k + 1]!; i++) a[i] = '1';
  return a.join('');
}

/** Is any part of the creature's base in sight? */
export function inSight(sight: Uint8Array, map: GridMap, c: Pick<Creature, 'pos' | 'sizeFt'>): boolean {
  return coveredCells(c.pos, c.sizeFt).some((p) => p.x >= 0 && p.y >= 0 && p.x < map.width && p.y < map.height && sight[p.y * map.width + p.x] === 1);
}

/**
 * What a viewer makes of each cell, for drawing: 0 never seen, 1 seen before
 * (remembered), 2 in sight in bright light, 3 in sight in dim light, 4 in
 * sight in the dark (darkvision only). `sight` null: no fog, all in sight.
 */
export function viewCells(sight: Uint8Array | null, revealed: string | null | undefined, lit: Uint8Array | null, light: LightLevel): Uint8Array {
  const n = lit?.length ?? sight!.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (sight && !sight[i]) out[i] = revealed?.charCodeAt(i) === 49 ? 1 : 0;
    else if (light === 'bright') out[i] = 2;
    else {
      const l = lit?.[i] ?? 0;
      out[i] = l === 2 ? 2 : l === 1 || light === 'dim' ? 3 : 4;
    }
  }
  return out;
}

/** The board as the party sees it under fog: other creatures only where some part of them is in sight. */
export function seenBoard(board: Board, sight: Uint8Array): Board {
  const creatures: Board['creatures'] = {};
  for (const [id, c] of Object.entries(board.creatures)) if (partyMember(c) || inSight(sight, board.map, c)) creatures[id] = c;
  return { ...board, creatures };
}
