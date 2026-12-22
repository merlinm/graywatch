/*
 * Ground that does something: a repeating picture (MapImage.tile) laid over
 * the map as ice, mud, lava, webs or gas, with what it does to creatures on
 * it (MapImage.effect). The GM lays some; some ground spells lay theirs
 * (MapImage.source). A creature is in an area while its centre is. Which
 * cells an area covers, what the art that comes with Graywatch does, and
 * reading an effect from outside are here; what happens to a creature is in
 * engine.ts, and what a foot of it costs in grid.ts.
 */

import { DiceError, isDice, parseDice } from './dice';
import { groundCells, samples, stopsSpells } from './grid';
import { ABILITIES, CONDITIONS, DAMAGE_TYPES, type AreaDamage, type AreaEffect, type Cell, type GridMap, type MapImage } from './types';

/** Slipping and thorns count every this many feet moved in an area. */
export const AREA_EVERY_FT = 5;
/** Limits on what an area may do: the most extra feet a foot costs, a save's DCs, how many kinds of damage at once. */
export const AREA_LIMITS = { costFt: 3, minDc: 1, maxDc: 30, damages: 6, dice: 40, bonus: 100, name: 60 } as const;

const slow = (name: string, more: Omit<AreaEffect, 'name'> = {}): AreaEffect => ({ name, costFt: 1, ...more });

/** What Graywatch's own tiles do when laid on a map, by their file. Those left out (floors, grass, smoke, fog) do nothing. */
export const AREA_PRESETS: Readonly<Record<string, AreaEffect>> = {
  'tile-ice': slow('Ice', { slipDc: 10 }),
  'tile-mud': slow('Mud'),
  'tile-bog': slow('Bog'),
  'tile-snow': slow('Snow'),
  'tile-rubble': slow('Rubble'),
  'tile-overgrowth': slow('Overgrowth'),
  'tile-water-shallow': slow('Shallow water', { water: true }),
  'tile-water-deep': { name: 'Deep water', costFt: 2, water: true },
  'tile-brambles': slow('Brambles', { thorns: [{ dice: '1d4', type: 'piercing' }] }),
  'tile-webs': slow('Webs', { save: { ability: 'dex', dc: 12 }, condition: 'restrained', lasts: 'save' }),
  'tile-fire': { name: 'Fire', damage: [{ dice: '1d10', type: 'fire' }] },
  'tile-acid': { name: 'Acid', damage: [{ dice: '2d6', type: 'acid' }] },
  'tile-lava': slow('Lava', { damage: [{ dice: '6d10', type: 'fire' }] }),
  'tile-poison-gas': { name: 'Poison gas', save: { ability: 'con', dc: 12 }, condition: 'poisoned' },
};

/** What a picture does when it is first laid down: its preset, if it is one of Graywatch's tiles that has one. */
export function presetEffect(art: string): AreaEffect | null {
  const file = /^builtin\/props\/([a-z0-9-]+)\.svg$/.exec(art)?.[1];
  const e = file ? AREA_PRESETS[file] : undefined;
  return e ? structuredClone(e) : null;
}

/** An effect given from outside, only as far as it is valid: null if it does nothing, or any part of it cannot be read. */
export function areaEffect(v: unknown): AreaEffect | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const whole = (x: unknown, min: number, max: number) => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
  const name = typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim().slice(0, AREA_LIMITS.name) : '';
  const out: AreaEffect = { name: name || 'Ground' };
  if (o.costFt) {
    if (!whole(o.costFt, 1, AREA_LIMITS.costFt)) return null;
    out.costFt = o.costFt as number;
  }
  if (o.slipDc != null) {
    if (!whole(o.slipDc, AREA_LIMITS.minDc, AREA_LIMITS.maxDc)) return null;
    out.slipDc = o.slipDc as number;
  }
  for (const k of ['thorns', 'damage'] as const) {
    if (o[k] == null || (Array.isArray(o[k]) && !o[k].length)) continue;
    const parts = damagesIn(o[k]);
    if (!parts) return null;
    out[k] = parts;
  }
  if (o.save != null) {
    const s = o.save as Record<string, unknown>;
    if (typeof s !== 'object' || !ABILITIES.includes(s.ability as never) || !whole(s.dc, AREA_LIMITS.minDc, AREA_LIMITS.maxDc)) return null;
    out.save = { ability: s.ability as (typeof ABILITIES)[number], dc: s.dc as number, ...(s.half === true ? { half: true } : {}) };
  }
  if (o.condition != null) {
    if (!CONDITIONS.includes(o.condition as never)) return null;
    out.condition = o.condition as (typeof CONDITIONS)[number];
    if (o.lasts === 'save') {
      if (!out.save) return null;
      out.lasts = 'save';
    }
  }
  if (o.reel === true) {
    if (!out.save) return null;
    out.reel = true;
  }
  if (o.water === true) out.water = true;
  /* A save against nothing. */
  if (!out.damage && !out.condition && !out.reel) delete out.save;
  return out.costFt || out.slipDc || out.thorns || out.damage || out.condition || out.reel ? out : null;
}

function damagesIn(v: unknown): AreaDamage[] | null {
  if (!Array.isArray(v) || v.length > AREA_LIMITS.damages) return null;
  const out: AreaDamage[] = [];
  for (const d of v as Record<string, unknown>[]) {
    if (!d || typeof d !== 'object' || typeof d.dice !== 'string' || !DAMAGE_TYPES.includes(d.type as never)) return null;
    const bonus = d.bonus ?? 0;
    if (typeof bonus !== 'number' || !Number.isInteger(bonus) || Math.abs(bonus) > AREA_LIMITS.bonus) return null;
    const dice = d.dice.trim().toLowerCase();
    try {
      const terms = parseDice(dice);
      if (terms.some((t) => t.sign < 0) || terms.reduce((n, t) => n + (isDice(t) ? t.count : 0), 0) > AREA_LIMITS.dice) return null;
    } catch (e) {
      if (e instanceof DiceError) return null;
      throw e;
    }
    out.push({ dice, type: d.type as AreaDamage['type'], ...(bonus ? { bonus } : {}) });
  }
  return out;
}

/** The average of some damage: which of two areas of one name is the worse. */
export const averageOf = (parts: readonly AreaDamage[] | undefined): number =>
  (parts ?? []).reduce(
    (n, d) => n + (d.bonus ?? 0) + parseDice(d.dice).reduce((m, t) => m + t.sign * (isDice(t) ? (t.count * (t.sides + 1)) / 2 : t.value), 0),
    0,
  );

/** Whether an area does anything to a creature besides slowing it: worth a warning before walking in. */
export const isHarmful = (e: AreaEffect): boolean => !!(e.slipDc || e.thorns || e.damage || e.condition || e.reel);

export type AreaPlace = Pick<MapImage, 'x' | 'y' | 'w' | 'h' | 'rot' | 'area' | 'spreads'>;

/**
 * Whether a point (feet) lies in a picture's area: its box; the round one
 * that fills it; or the cone in it, from the middle of its lower side out to
 * all its upper one; turned as it is turned.
 */
export function inShape(m: AreaPlace, px: number, py: number): boolean {
  const a = (-(m.rot ?? 0) * Math.PI) / 180;
  const [dx, dy] = [px - m.x, py - m.y];
  const x = dx * Math.cos(a) - dy * Math.sin(a);
  const y = dx * Math.sin(a) + dy * Math.cos(a);
  const [hw, hh] = [m.w / 2, m.h / 2];
  if (m.area === 'circle') return (x / hw) ** 2 + (y / hh) ** 2 <= 1 + 1e-9;
  if (Math.abs(x) > hw + 1e-9 || Math.abs(y) > hh + 1e-9) return false;
  return m.area !== 'cone' || Math.abs(x) <= (hw * (hh - y)) / (2 * hh) + 1e-9;
}

/** The cells an area covers: a box of them, one byte each. */
export interface AreaMask {
  x0: number;
  y0: number;
  w: number;
  h: number;
  bits: Uint8Array;
}

const MASKS = new Map<string, { terrain: string; mask: AreaMask }>();
const MASKS_MAX = 512;

/**
 * The cells an area covers on a map: those whose middle is in its shape and,
 * for one that stops at walls, that it can reach over open ground from its
 * middle (a cone: from its point). Kept, as moves ask often.
 */
export function areaMask(map: GridMap, m: AreaPlace): AreaMask {
  const key = `${map.id}|${map.width}x${map.height}|${m.x},${m.y},${m.w},${m.h},${m.rot ?? 0}|${m.area ?? ''}|${m.spreads ? 1 : 0}`;
  const terrain = m.spreads ? map.terrain : '';
  const hit = MASKS.get(key);
  if (hit && hit.terrain === terrain) return hit.mask;
  /* The box round it as it is turned. */
  const a = ((m.rot ?? 0) * Math.PI) / 180;
  const ex = (Math.abs(m.w * Math.cos(a)) + Math.abs(m.h * Math.sin(a))) / 2;
  const ey = (Math.abs(m.w * Math.sin(a)) + Math.abs(m.h * Math.cos(a))) / 2;
  const x0 = Math.max(0, Math.floor(m.x - ex));
  const y0 = Math.max(0, Math.floor(m.y - ey));
  const w = Math.max(0, Math.min(map.width, Math.ceil(m.x + ex)) - x0);
  const h = Math.max(0, Math.min(map.height, Math.ceil(m.y + ey)) - y0);
  const bits = new Uint8Array(w * h);
  const reached = m.spreads ? reachedFrom(map, m) : null;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!inShape(m, x0 + x + 0.5, y0 + y + 0.5)) continue;
      if (reached && !reached.has((y0 + y) * map.width + x0 + x)) continue;
      bits[y * w + x] = 1;
    }
  const mask = { x0, y0, w, h, bits };
  if (MASKS.size >= MASKS_MAX) MASKS.clear();
  MASKS.set(key, { terrain, mask });
  return mask;
}

/** The open ground an area that stops at walls can reach from where it starts, or from the open cell of it nearest there. */
function reachedFrom(map: GridMap, m: AreaPlace): Set<number> {
  const cone = m.area === 'cone';
  const a = ((m.rot ?? 0) * Math.PI) / 180;
  const back = cone ? m.h / 2 - 0.5 : 0;
  const o = { x: m.x - back * Math.sin(a), y: m.y + back * Math.cos(a) };
  const far = Math.ceil(m.area === 'circle' ? Math.max(m.w, m.h) / 2 : cone ? Math.hypot(m.h, m.w / 2) : Math.hypot(m.w, m.h) / 2);
  const at = { x: Math.floor(o.x), y: Math.floor(o.y) };
  if (!stopsSpells(map, at.x, at.y)) return groundCells(map, at, far);
  let best: Cell | null = null;
  let bestD = Infinity;
  for (let y = Math.max(0, at.y - far); y <= Math.min(map.height - 1, at.y + far); y++)
    for (let x = Math.max(0, at.x - far); x <= Math.min(map.width - 1, at.x + far); x++) {
      const d = (x - at.x) ** 2 + (y - at.y) ** 2;
      if (d >= bestD || stopsSpells(map, x, y) || !inShape(m, x + 0.5, y + 0.5)) continue;
      [best, bestD] = [{ x, y }, d];
    }
  return best ? groundCells(map, best, far) : new Set();
}

/** Whether a mask holds a cell. */
export const masked = (k: AreaMask, p: Cell): boolean => {
  const [x, y] = [p.x - k.x0, p.y - k.y0];
  return x >= 0 && y >= 0 && x < k.w && y < k.h && k.bits[y * k.w + x] === 1;
};

/** Whether a creature whose centre is at `p` is in an area. */
export const inArea = (map: GridMap, m: AreaPlace, p: Cell): boolean => masked(areaMask(map, m), p);

/**
 * How far, in feet, a move from `from` along `path` went with its centre
 * where `on` says; and whether it came in from outside.
 */
export function crossed(from: Cell, path: readonly Cell[], on: (p: Cell) => boolean): { feet: number; entered: boolean } {
  let feet = 0;
  let entered = false;
  let was = on(from);
  let a = from;
  for (const b of path) {
    const pts = samples(a, b);
    const step = pts.length ? Math.hypot(b.x - a.x, b.y - a.y) / pts.length : 0;
    for (const p of pts) {
      const now = on(p);
      if (now) feet += step;
      if (now && !was) entered = true;
      was = now;
    }
    a = b;
  }
  return { feet, entered };
}

/** The first point of a move where ground does something to the one who walks it besides slowing it (never mind whether it is saved against), and what ground it is. */
export function hazardOn(map: GridMap, areas: readonly MapImage[], from: Cell, path: readonly Cell[]): { at: Cell; name: string } | null {
  const bad = areas.filter((m) => m.effect && isHarmful(m.effect));
  if (!bad.length) return null;
  let was = from;
  let a = from;
  for (const b of path) {
    for (const p of samples(a, b)) {
      for (const m of bad) {
        if (!inArea(map, m, p)) continue;
        /* Fire hurts one who comes in; ice and brambles each foot of the way. */
        if (m.effect!.slipDc || m.effect!.thorns || !inArea(map, m, was)) return { at: p, name: m.effect!.name };
      }
      was = p;
    }
    a = b;
  }
  return null;
}
