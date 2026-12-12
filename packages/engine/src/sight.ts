/*
 * Sight: what can be seen from where, for the fog of war. Walls and shut
 * doors stand in the way (TERRAIN's blocksSight; off the map counts as a
 * wall); a wall's own face is seen. In bright or dim light sight has no
 * limit; in the dark only darkvision sees, out to its range.
 *
 * The walk is symmetric shadowcasting over 1 ft cells: if a cell can be
 * seen from another, that one can be seen from it.
 */

import { coveredCells, terrainAt } from './grid';
import type { Board, Cell, Creature, GridMap, LightLevel } from './types';

const blocks = (map: GridMap, x: number, y: number) => {
  const t = terrainAt(map, x, y);
  return !t || t.blocksSight;
};

/**
 * Marks in `out` (one byte per cell, row-major) every cell seen from the
 * middle of cell `o`, out to `rangeFt` (Infinity: no limit).
 */
export function viewshed(map: GridMap, o: Cell, rangeFt: number, out: Uint8Array): void {
  const { width: w, height: h } = map;
  if (o.x < 0 || o.y < 0 || o.x >= w || o.y >= h) return;
  out[o.y * w + o.x] = 1;
  const r2 = rangeFt * rangeFt;
  const maxDepth = Number.isFinite(rangeFt) ? Math.ceil(rangeFt) : Math.max(w, h);
  /* Each quadrant turns (depth, col) into a cell. */
  const quadrants: ((d: number, c: number) => [number, number])[] = [
    (d, c) => [o.x + c, o.y - d],
    (d, c) => [o.x + c, o.y + d],
    (d, c) => [o.x + d, o.y + c],
    (d, c) => [o.x - d, o.y + c],
  ];
  for (const at of quadrants) {
    const rows: [number, number, number][] = [[1, -1, 1]];
    while (rows.length) {
      const [depth, s0, end] = rows.pop()!;
      if (depth > maxDepth) continue;
      let start = s0;
      const lo = Math.floor(depth * start + 0.5);
      const hi = Math.ceil(depth * end - 0.5);
      let prevWall: boolean | null = null;
      for (let col = lo; col <= hi; col++) {
        const [x, y] = at(depth, col);
        const wall = blocks(map, x, y);
        const inside = x >= 0 && y >= 0 && x < w && y < h;
        const dx = x - o.x;
        const dy = y - o.y;
        if (inside && dx * dx + dy * dy <= r2 && (wall || (col >= depth * start && col <= depth * end))) out[y * w + x] = 1;
        if (prevWall === true && !wall) start = (2 * col - 1) / (2 * depth);
        if (prevWall === false && wall) rows.push([depth + 1, start, (2 * col - 1) / (2 * depth)]);
        prevWall = wall;
      }
      if (prevWall === false) rows.push([depth + 1, start, end]);
    }
  }
}

/** How far a creature sees in this light: no limit unless it is dark, then its darkvision (0: nothing past its own square). */
export const sightRangeFt = (c: Pick<Creature, 'darkvisionFt'>, light: LightLevel): number => (light === 'dark' ? (c.darkvisionFt ?? 0) : Infinity);

/** The creatures whose eyes clear the fog: the party's, unless hidden by the GM, unconscious or dead. */
export const partyEyes = (board: Board): Creature[] =>
  Object.values(board.creatures).filter((c) => c.side === 'party' && !c.hidden && !c.death.dead && !c.conditions.includes('unconscious'));

/** Every cell the party sees now, from where each of them stands (and any extra points: a path walked). */
export function partySight(board: Board, light: LightLevel, extra: { creature: Creature; at: Cell }[] = []): Uint8Array {
  const out = new Uint8Array(board.map.width * board.map.height);
  for (const c of partyEyes(board)) viewshed(board.map, c.pos, sightRangeFt(c, light), out);
  for (const e of extra) viewshed(board.map, e.at, sightRangeFt(e.creature, light), out);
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

/** Each cell for a viewer under fog: 0 never seen, 1 seen before (remembered), 2 in sight now. */
export function fogCells(sight: Uint8Array, revealed: string | null | undefined): Uint8Array {
  const out = new Uint8Array(sight.length);
  for (let i = 0; i < sight.length; i++) out[i] = sight[i] === 1 ? 2 : revealed?.charCodeAt(i) === 49 ? 1 : 0;
  return out;
}

/** The board as the party sees it under fog: other creatures only where some part of them is in sight. */
export function seenBoard(board: Board, sight: Uint8Array): Board {
  const creatures: Board['creatures'] = {};
  for (const [id, c] of Object.entries(board.creatures)) if (c.side === 'party' || inSight(sight, board.map, c)) creatures[id] = c;
  return { ...board, creatures };
}
