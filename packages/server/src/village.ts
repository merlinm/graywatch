/*
 * The demo's third map: Millbrook, a small village, 200 x 200 ft. Unlike
 * the dungeon maps (rows of 5 ft squares) it is laid out in feet, so its
 * walls are 1 ft thick, and it has heights: the brook runs in a gully
 * across the south, with the road fording it down two ramps and a ladder
 * down from the mill yard. The same plan builds the terrain here and the
 * picture in scripts/paint-maps.ts: repaint after changing it.
 */

import type { GridMap, Height } from '@graywatch/engine';

export const VILLAGE_SIZE = 200;

export const VILLAGE = { name: 'Millbrook village', picture: 'map-millbrook.webp' };

/** A rectangle in feet: x and y its corner, w and h its size. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Door {
  side: 'n' | 's' | 'e' | 'w';
  /** Feet along the wall from its west or north corner. */
  at: number;
  w: number;
  open: boolean;
}

export interface Building extends Box {
  kind: 'cottage' | 'chapel' | 'inn' | 'smithy' | 'mill';
  doors: Door[];
  /** A side left without a wall (the smithy's open front). */
  open?: Door['side'];
}

export interface Tree {
  x: number;
  y: number;
  /** The canopy's radius as painted; only the trunk (1.5 ft) blocks. */
  r: number;
}

export const ROADS: Box[] = [
  { x: 92, y: 0, w: 16, h: 200 },
  { x: 0, y: 84, w: 200, h: 12 },
];
export const PLAZA: Box = { x: 74, y: 68, w: 46, h: 42 };
export const WELL = { x: 100, y: 77, r: 3 };

export const BUILDINGS: Building[] = [
  { kind: 'cottage', x: 16, y: 10, w: 36, h: 26, doors: [{ side: 's', at: 14, w: 4, open: true }] },
  { kind: 'chapel', x: 38, y: 40, w: 26, h: 40, doors: [{ side: 'e', at: 26, w: 5, open: true }] },
  { kind: 'cottage', x: 124, y: 14, w: 32, h: 24, doors: [{ side: 'w', at: 10, w: 4, open: false }] },
  { kind: 'smithy', x: 122, y: 46, w: 30, h: 20, doors: [], open: 's' },
  { kind: 'cottage', x: 160, y: 58, w: 28, h: 22, doors: [{ side: 's', at: 10, w: 4, open: true }] },
  { kind: 'cottage', x: 16, y: 98, w: 32, h: 20, doors: [{ side: 'e', at: 8, w: 4, open: false }] },
  {
    kind: 'inn',
    x: 116,
    y: 104,
    w: 56,
    h: 38,
    doors: [
      { side: 'w', at: 14, w: 5, open: true },
      { side: 's', at: 44, w: 4, open: false },
    ],
  },
  { kind: 'cottage', x: 66, y: 122, w: 22, h: 20, doors: [{ side: 'n', at: 9, w: 4, open: true }] },
  { kind: 'mill', x: 30, y: 120, w: 32, h: 26, doors: [{ side: 's', at: 10, w: 5, open: true }] },
];
/** The inn's inner wall, between the common room and the back room, with its door. */
export const INN_WALL = { x: 152, y: 104, h: 38, door: { at: 16, w: 4, open: false } };

/* Things that block, inside or around the buildings. */
export const FORGE: Box = { x: 126, y: 49, w: 8, h: 6 };
export const ANVIL = { x: 140, y: 58, r: 1.5 };
export const COUNTER: Box = { x: 122, y: 107, w: 20, h: 2 };
export const ALTAR: Box = { x: 46, y: 43, w: 10, h: 3 };
export const HAY = [
  { x: 112, y: 178, r: 3 },
  { x: 88, y: 190, r: 3 },
  { x: 72, y: 150 - 4, r: 2.5 },
];

/* The brook's gully: low ground right across, the road fording it down two ramps. */
export const GULLY = { y: 150, h: 25 };
export const brookCentre = (x: number) => 163 + 2.2 * Math.sin(x / 23) + 1.2 * Math.sin(x / 7.3);
export const BROOK_HALF = 3;
export const RAMPS: Box[] = [
  { x: 92, y: 150, w: 16, h: 8 },
  { x: 92, y: 168, w: 16, h: 7 },
];
/** A wooden stair down from the mill yard: 5 ft from top to bottom, so a ladder. */
export const LADDER: Box = { x: 64, y: 150, w: 6, h: 5 };
export const WHEEL: Box = { x: 40, y: 153, w: 10, h: 8 };

export const FIELDS: (Box & { gate: number })[] = [
  { x: 8, y: 180, w: 76, h: 17, gate: 32 },
  { x: 116, y: 180, w: 76, h: 17, gate: 34 },
];

/** A small seeded generator (mulberry32), so the plan and its picture always match. */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The trees: an orchard in the north-east, a wood down the west edge, a few by the houses and along the brook. */
export const TREES: Tree[] = (() => {
  const out: Tree[] = [];
  for (const x of [166, 178, 190]) for (const y of [12, 24, 36]) out.push({ x, y, r: 5 });
  const r = rng(77);
  const clear = (x: number, y: number) =>
    ![...BUILDINGS, ...ROADS, PLAZA, ...FIELDS].some((b) => x > b.x - 6 && x < b.x + b.w + 6 && y > b.y - 6 && y < b.y + b.h + 6) &&
    !(y > GULLY.y - 5 && y < GULLY.y + GULLY.h + 3) &&
    !out.some((t) => Math.hypot(t.x - x, t.y - y) < 9);
  const tryAt = (x: number, y: number, rad: number) => {
    if (clear(x, y)) out.push({ x, y, r: rad });
  };
  for (let k = 0; k < 60; k++) tryAt(3 + r() * 11, 4 + r() * 140, 5 + r() * 3);
  for (let k = 0; k < 30; k++) tryAt(60 + r() * 30, 3 + r() * 30, 4.5 + r() * 2.5);
  for (let k = 0; k < 30; k++) tryAt(176 + r() * 21, 90 + r() * 55, 5 + r() * 3);
  for (let k = 0; k < 25; k++) tryAt(r() * 200, 176 + r() * 3, 4 + r() * 2);
  return out;
})();

export interface Village {
  map: Omit<GridMap, 'id'>;
  /** Heights to paint once the scene is open, in order (everything else is high ground). */
  heights: { from: { x: number; y: number }; to: { x: number; y: number }; level: Height }[];
}

/** Builds the village's terrain (one code per foot) and its heights from the plan. */
export function buildVillage(): Village {
  const N = VILLAGE_SIZE;
  const t: string[] = new Array(N * N).fill('.');
  const set = (x: number, y: number, c: string) => {
    if (x >= 0 && y >= 0 && x < N && y < N) t[y * N + x] = c;
  };
  const fill = (b: Box, c: string) => {
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) set(x, y, c);
  };
  const disc = (cx: number, cy: number, r: number, c: string) => {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) set(x, y, c);
  };

  /* The brook: shallow water winding along the gully floor. */
  for (let x = 0; x < N; x++) {
    const c = brookCentre(x);
    for (let y = Math.floor(c - BROOK_HALF); y < Math.ceil(c + BROOK_HALF); y++) set(x, y, '~');
  }
  /* The ford's ramps are dry road. */
  for (const r of RAMPS) fill(r, '.');

  /* Fields: crops (heavy going) inside a rail fence, a gate in the north side. */
  for (const f of FIELDS) {
    fill(f, ',');
    for (let x = f.x; x < f.x + f.w; x++) {
      if (x < f.x + f.gate || x >= f.x + f.gate + 6) set(x, f.y, 'o');
      set(x, f.y + f.h - 1, 'o');
    }
    for (let y = f.y; y < f.y + f.h; y++) (set(f.x, y, 'o'), set(f.x + f.w - 1, y, 'o'));
  }

  /* Buildings: 1 ft walls, doors in them. */
  for (const b of BUILDINGS) {
    for (let x = b.x; x < b.x + b.w; x++) {
      if (b.open !== 'n') set(x, b.y, '#');
      if (b.open !== 's') set(x, b.y + b.h - 1, '#');
    }
    for (let y = b.y; y < b.y + b.h; y++) {
      if (b.open !== 'w') set(b.x, y, '#');
      if (b.open !== 'e') set(b.x + b.w - 1, y, '#');
    }
    for (const d of b.doors) {
      const c = d.open ? '/' : '+';
      for (let k = d.at; k < d.at + d.w; k++)
        if (d.side === 'n') set(b.x + k, b.y, c);
        else if (d.side === 's') set(b.x + k, b.y + b.h - 1, c);
        else if (d.side === 'w') set(b.x, b.y + k, c);
        else set(b.x + b.w - 1, b.y + k, c);
    }
  }
  for (let y = INN_WALL.y; y < INN_WALL.y + INN_WALL.h; y++) set(INN_WALL.x, y, '#');
  for (let k = INN_WALL.door.at; k < INN_WALL.door.at + INN_WALL.door.w; k++) set(INN_WALL.x, INN_WALL.y + k, INN_WALL.door.open ? '/' : '+');

  /* What stands in the way: the well, the forge's hearth (hot coals), the anvil, the bar, the altar, hay, the mill wheel, tree trunks. */
  disc(WELL.x, WELL.y, WELL.r, 'o');
  fill(FORGE, '^');
  disc(ANVIL.x, ANVIL.y, ANVIL.r, 'o');
  fill(COUNTER, 'o');
  fill(ALTAR, 'o');
  for (const h of HAY) disc(h.x, h.y, h.r, 'o');
  fill(WHEEL, 'o');
  for (const tr of TREES) disc(tr.x, tr.y, 1.5, 'o');

  const g = GULLY;
  const last = (b: Box) => ({ x: b.x + b.w - 1, y: b.y + b.h - 1 });
  return {
    map: { width: N, height: N, terrain: t.join('') },
    heights: [
      { from: { x: 0, y: g.y }, to: { x: N - 1, y: g.y + g.h - 1 }, level: 'low' },
      ...RAMPS.map((r) => ({ from: { x: r.x, y: r.y }, to: last(r), level: 'medium' as Height })),
      { from: { x: LADDER.x, y: LADDER.y }, to: last(LADDER), level: 'medium' },
    ],
  };
}
