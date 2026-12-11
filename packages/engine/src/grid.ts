import { INCAPACITATING, RuleError, type Board, type Cell, type Creature, type GridMap } from './types';

export interface TerrainInfo {
  name: string;
  walkable: boolean;
  difficult: boolean;
  blocksSight: boolean;
}

/**
 * Terrain codes for GridMap.terrain. Maps imported from images are reduced
 * to these; the image stays only as a background picture.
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
};

export function validateMap(map: GridMap): void {
  const { width, height, terrain } = map;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 200 || height > 200)
    throw new RuleError('invalid', 'map must be 1-200 squares per side');
  if (terrain.length !== width * height) throw new RuleError('invalid', `terrain must have ${width * height} cells`);
  for (const ch of terrain) if (!TERRAIN[ch]) throw new RuleError('invalid', `unknown terrain code "${ch}"`);
  if (map.diagonal !== '5e' && map.diagonal !== 'alternating') throw new RuleError('invalid', 'unknown diagonal rule');
}

/** Builds a map from rows of terrain codes, e.g. ['#####', '#..,#', '#####']. */
export function mapFromRows(rows: string[], diagonal: GridMap['diagonal'] = '5e'): GridMap {
  const width = rows[0]?.length ?? 0;
  if (rows.some((r) => r.length !== width)) throw new RuleError('invalid', 'rows must have equal length');
  return { width, height: rows.length, terrain: rows.join(''), diagonal };
}

export function terrainAt(map: GridMap, x: number, y: number): TerrainInfo | null {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  return TERRAIN[map.terrain[y * map.width + x]!] ?? null;
}

export function footprint(pos: Cell, size: number): Cell[] {
  const cells: Cell[] = [];
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) cells.push({ x: pos.x + dx, y: pos.y + dy });
  return cells;
}

/** Squares between two creatures' nearest cells, then converted to feet. */
export function distanceFt(map: GridMap, a: Pick<Creature, 'pos' | 'size'>, b: Pick<Creature, 'pos' | 'size'>): number {
  const gap = (a0: number, as: number, b0: number, bs: number) => Math.max(0, b0 - (a0 + as - 1), a0 - (b0 + bs - 1));
  const dx = gap(a.pos.x, a.size, b.pos.x, b.size);
  const dy = gap(a.pos.y, a.size, b.pos.y, b.size);
  const squares = map.diagonal === 'alternating' ? Math.max(dx, dy) + Math.floor(Math.min(dx, dy) / 2) : Math.max(dx, dy);
  return squares * 5;
}

export const isAlive = (c: Creature) => !c.death.dead && !(c.kind === 'monster' && c.hp === 0);
export const isIncapacitated = (c: Creature) => c.conditions.some((k) => INCAPACITATING.includes(k));
export const isHostile = (a: Creature, b: Creature) => a.side !== b.side && a.side !== 'neutral' && b.side !== 'neutral';

/** Walking speed after conditions. */
export function effectiveSpeed(c: Creature): number {
  if (!isAlive(c) || c.hp === 0) return 0;
  if (isIncapacitated(c) || c.conditions.includes('grappled') || c.conditions.includes('restrained')) return 0;
  return c.speedFt;
}

export function movementBudget(c: Creature): number {
  return Math.max(0, effectiveSpeed(c) * (c.turn.dashed ? 2 : 1) - c.turn.movementUsedFt);
}

export function meleeReach(c: Creature): number | null {
  const melee = c.attacks.filter((a) => a.kind === 'melee');
  return melee.length ? Math.max(...melee.map((a) => a.reachFt ?? 5)) : null;
}

/** Can `c` stand with its top-left corner at `pos`? Ignores other creatures. */
export function fits(map: GridMap, pos: Cell, size: number): boolean {
  return footprint(pos, size).every((p) => terrainAt(map, p.x, p.y)?.walkable === true);
}

function overlaps(a: Cell, as: number, b: Cell, bs: number): boolean {
  return a.x < b.x + bs && b.x < a.x + as && a.y < b.y + bs && b.y < a.y + as;
}

/** Living creatures (other than `self`) whose space overlaps `pos`. */
export function occupantsAt(board: Board, pos: Cell, size: number, selfId?: string): Creature[] {
  return Object.values(board.creatures)
    .filter((o) => o.id !== selfId && isAlive(o) && overlaps(pos, size, o.pos, o.size))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

interface StepInfo {
  cost: number;
  diagonal: boolean;
}

/**
 * Cost to move one square. `diagonalsSoFar` matters only for the alternating
 * rule (every second diagonal costs 10 ft). Difficult terrain and crawling
 * while prone each add 5 ft per square, and stack.
 */
function stepCost(board: Board, c: Creature, from: Cell, to: Cell, diagonalsSoFar: number): StepInfo | RuleError {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || (dx === 0 && dy === 0))
    return new RuleError('invalid', `path step ${from.x},${from.y} → ${to.x},${to.y} is not to an adjacent square`);
  const cells = footprint(to, c.size);
  let difficult = false;
  for (const p of cells) {
    const t = terrainAt(board.map, p.x, p.y);
    if (!t) return new RuleError('blocked', `square ${p.x},${p.y} is off the map`);
    if (!t.walkable) return new RuleError('blocked', `square ${p.x},${p.y} is ${t.name}`);
    if (t.difficult) difficult = true;
  }
  const hostile = occupantsAt(board, to, c.size, c.id).find((o) => isHostile(c, o));
  if (hostile) return new RuleError('blocked', `${hostile.name} blocks the way`);
  const diagonal = dx !== 0 && dy !== 0;
  let cost = diagonal && board.map.diagonal === 'alternating' && diagonalsSoFar % 2 === 1 ? 10 : 5;
  if (difficult) cost += 5;
  if (c.conditions.includes('prone')) cost += 5;
  return { cost, diagonal };
}

export interface PathStep {
  cell: Cell;
  costFt: number;
  /** Hostile creatures whose reach this step leaves: each may take an opportunity attack. */
  leaves: string[];
}

export interface PathCheck {
  costFt: number;
  steps: PathStep[];
  /** Everyone provoked anywhere along the path. */
  provokedBy: string[];
}

export interface PathOptions {
  /** Look for opportunity attacks (combat, mover in the fight, not disengaged). */
  provoke?: boolean;
  /** Creatures already asked about this move; leaving their reach again is not a new trigger. */
  ignore?: string[];
}

/** Validates a path (squares after the start, in order) and prices it. Throws RuleError. */
export function checkPath(board: Board, c: Creature, path: Cell[], opts: PathOptions = {}): PathCheck {
  if (!Array.isArray(path) || path.length === 0) throw new RuleError('invalid', 'path is empty');
  if (path.length > 200) throw new RuleError('invalid', 'path is too long');
  let from = c.pos;
  let cost = 0;
  let diagonals = 0;
  const steps: PathStep[] = [];
  const provoked = new Set<string>();
  const ignore = new Set(opts.ignore ?? []);
  const threats = opts.provoke
    ? Object.values(board.creatures)
        .filter((o) => o.id !== c.id && !ignore.has(o.id) && canReact(o) && isHostile(c, o) && meleeReach(o) !== null)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    : [];
  for (const to of path) {
    if (!Number.isInteger(to?.x) || !Number.isInteger(to?.y)) throw new RuleError('invalid', 'path squares need integer x and y');
    const step = stepCost(board, c, from, to, diagonals);
    if (step instanceof RuleError) throw step;
    cost += step.cost;
    if (step.diagonal) diagonals++;
    const leaves: string[] = [];
    for (const o of threats) {
      const reach = meleeReach(o)!;
      const before = distanceFt(board.map, { pos: from, size: c.size }, o) <= reach;
      const after = distanceFt(board.map, { pos: to, size: c.size }, o) <= reach;
      if (before && !after) {
        leaves.push(o.id);
        provoked.add(o.id);
      }
    }
    steps.push({ cell: { x: to.x, y: to.y }, costFt: step.cost, leaves });
    from = to;
  }
  const blocker = occupantsAt(board, from, c.size, c.id)[0];
  if (blocker) throw new RuleError('occupied', `cannot end movement in ${blocker.name}'s space`);
  return { costFt: cost, steps, provokedBy: [...provoked].sort() };
}

/** Can this creature take a reaction right now? */
export function canReact(o: Creature): boolean {
  return o.inCombat && !o.surprised && !o.turn.reactionUsed && isAlive(o) && o.hp > 0 && !isIncapacitated(o);
}

/**
 * Cheapest path to `to` for previews and click-to-move. Dijkstra over
 * (square, diagonal parity) so the alternating rule prices correctly.
 * The server never trusts this; it re-checks the path with checkPath.
 */
export function findPath(board: Board, creatureId: string, to: Cell, maxCostFt = Infinity): { path: Cell[]; costFt: number } | null {
  const c = board.creatures[creatureId];
  if (!c) return null;
  const { width, height } = board.map;
  const key = (x: number, y: number, parity: number) => (y * width + x) * 2 + parity;
  const dist = new Map<number, number>();
  const prev = new Map<number, number>();
  const startKey = key(c.pos.x, c.pos.y, 0);
  dist.set(startKey, 0);
  const open: [number, number][] = [[0, startKey]];
  const target = (x: number, y: number) => x === to.x && y === to.y;
  let found: number | null = null;
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i]![0] < open[bi]![0]) bi = i;
    const [d, k] = open.splice(bi, 1)[0]!;
    if (d > (dist.get(k) ?? Infinity)) continue;
    const cell = Math.floor(k / 2);
    const parity = k % 2;
    const x = cell % width;
    const y = Math.floor(cell / width);
    if (target(x, y)) {
      if (occupantsAt(board, { x, y }, c.size, c.id).length === 0) {
        found = k;
        break;
      }
      continue;
    }
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const step = stepCost(board, c, { x, y }, { x: nx, y: ny }, parity);
        if (step instanceof RuleError) continue;
        const nd = d + step.cost;
        if (nd > maxCostFt) continue;
        const nk = key(nx, ny, step.diagonal ? 1 - parity : parity);
        if (nd < (dist.get(nk) ?? Infinity)) {
          dist.set(nk, nd);
          prev.set(nk, k);
          open.push([nd, nk]);
        }
      }
  }
  if (found === null) return null;
  const path: Cell[] = [];
  for (let k: number | undefined = found; k !== undefined && k !== startKey; k = prev.get(k)) {
    const cell = Math.floor(k / 2);
    path.unshift({ x: cell % width, y: Math.floor(cell / width) });
  }
  return { path, costFt: dist.get(found)! };
}
