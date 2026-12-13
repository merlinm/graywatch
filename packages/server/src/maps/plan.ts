/*
 * A small language for laying out built-in maps in feet. One plan makes both
 * what the engine plays (terrain, heights, doors, the light and placed
 * lights) and what scripts/paint-library.ts paints (the ground's material
 * under every foot, and props drawn on top), so the two always agree.
 *
 *   const p = new Plan({ w: 200, h: 150, ground: 'grass', light: 'dim', seed: 7 });
 *   p.room(rect(20, 20, 60, 40), { floor: 'planks', doors: [{ side: 's', at: 20 }] });
 *   p.prop('tree', 120, 60, { r: 7 });
 *   p.light(50, 40, { name: 'Hearth', bright: 20, dim: 20 });
 *
 * Shapes are tested at each foot's centre (x + 0.5, y + 0.5).
 */

import type { Height, LightLevel, MapLight, SceneIntent } from '@graywatch/engine';
import { heightRects } from '@graywatch/engine';

/* ------------------------------------------------------------ shapes */

export interface Shape {
  /** The feet it may touch: x0..x1, y0..y1 (inclusive). */
  box: { x0: number; y0: number; x1: number; y1: number };
  has(x: number, y: number): boolean;
}

const bounds = (x0: number, y0: number, x1: number, y1: number) => ({ x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1), y1: Math.ceil(y1) });

/** A rectangle: corner (x, y), size w × h feet. */
export const rect = (x: number, y: number, w: number, h: number): Shape & { x: number; y: number; w: number; h: number } => ({
  x,
  y,
  w,
  h,
  box: bounds(x, y, x + w - 1, y + h - 1),
  has: (px, py) => px >= x && px < x + w && py >= y && py < y + h,
});

/** A disc of radius r about (cx, cy). */
export const disc = (cx: number, cy: number, r: number): Shape => ({
  box: bounds(cx - r - 1, cy - r - 1, cx + r, cy + r),
  has: (px, py) => (px + 0.5 - cx) ** 2 + (py + 0.5 - cy) ** 2 <= r * r,
});

/** An ellipse of radii rx, ry about (cx, cy). */
export const ellipse = (cx: number, cy: number, rx: number, ry: number): Shape => ({
  box: bounds(cx - rx - 1, cy - ry - 1, cx + rx, cy + ry),
  has: (px, py) => ((px + 0.5 - cx) / rx) ** 2 + ((py + 0.5 - cy) / ry) ** 2 <= 1,
});

/** A ring: between radii r0 and r1. */
export const ring = (cx: number, cy: number, r0: number, r1: number): Shape => ({
  box: bounds(cx - r1 - 1, cy - r1 - 1, cx + r1, cy + r1),
  has: (px, py) => {
    const d = (px + 0.5 - cx) ** 2 + (py + 0.5 - cy) ** 2;
    return d <= r1 * r1 && d > r0 * r0;
  },
});

/** A polygon, by its corners. */
export function poly(pts: [number, number][]): Shape {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return {
    box: bounds(Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs), Math.max(...ys)),
    has: (px, py) => {
      const x = px + 0.5;
      const y = py + 0.5;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i]!;
        const [xj, yj] = pts[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    },
  };
}

const segDist2 = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax;
  const dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
};

/** A band `width` feet wide along a path through the points (a road, a river, a tunnel). */
export function path(pts: [number, number][], width: number): Shape {
  const r = width / 2;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return {
    box: bounds(Math.min(...xs) - r - 1, Math.min(...ys) - r - 1, Math.max(...xs) + r, Math.max(...ys) + r),
    has: (px, py) => {
      for (let i = 1; i < pts.length; i++) if (segDist2(px + 0.5, py + 0.5, pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1]) <= r * r) return true;
      return pts.length === 1 && (px + 0.5 - pts[0]![0]) ** 2 + (py + 0.5 - pts[0]![1]) ** 2 <= r * r;
    },
  };
}

/** A lumpy disc, for caves and ponds: its radius wanders by up to `rough` (0..1) of r. */
export function blob(cx: number, cy: number, r: number, seed: number, rough = 0.3): Shape {
  const k = rng(seed);
  const waves = [1, 2, 3, 5].map((f) => ({ f, a: (k() - 0.5) * rough * (2 / f), p: k() * Math.PI * 2 }));
  const radius = (a: number) => r * (1 + waves.reduce((s, w) => s + w.a * Math.sin(w.f * a + w.p), 0));
  const max = r * (1 + rough * 2);
  return {
    box: bounds(cx - max - 1, cy - max - 1, cx + max, cy + max),
    has: (px, py) => {
      const dx = px + 0.5 - cx;
      const dy = py + 0.5 - cy;
      return dx * dx + dy * dy <= radius(Math.atan2(dy, dx)) ** 2;
    },
  };
}

/** A winding band: a path whose sides wander (a cave passage, a stream). */
export function wander(pts: [number, number][], width: number, seed: number, rough = 0.35): Shape {
  const k = rng(seed);
  const p1 = k() * 9;
  const p2 = k() * 9;
  const base = path(pts, width * (1 + rough));
  const r = width / 2;
  return {
    box: base.box,
    has: (px, py) => {
      const x = px + 0.5;
      const y = py + 0.5;
      const w = r * (1 + rough * (0.6 * Math.sin(x / 9 + p1) + 0.4 * Math.sin(y / 6.3 + p2)));
      for (let i = 1; i < pts.length; i++) if (segDist2(x, y, pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1]) <= w * w) return true;
      return false;
    },
  };
}

export const union = (...s: Shape[]): Shape => ({
  box: bounds(
    Math.min(...s.map((x) => x.box.x0)),
    Math.min(...s.map((x) => x.box.y0)),
    Math.max(...s.map((x) => x.box.x1)),
    Math.max(...s.map((x) => x.box.y1)),
  ),
  has: (x, y) => s.some((q) => q.has(x, y)),
});

export const minus = (a: Shape, ...b: Shape[]): Shape => ({ box: a.box, has: (x, y) => a.has(x, y) && !b.some((q) => q.has(x, y)) });

/** A small seeded generator (mulberry32), so plans and pictures repeat exactly. */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------ materials */

/** What the ground looks like, foot by foot: the painter's palette. */
export const MATERIALS = [
  'grass',
  'meadow',
  'dirt',
  'road',
  'sand',
  'snow',
  'mud',
  'flagstone',
  'cobble',
  'planks',
  'carpet',
  'cave',
  'rubble',
  'undergrowth',
  'crops',
  'shallows',
  'deep',
  'ice',
  'lava',
  'chasm',
  'stairs',
  'rock',
  'stonewall',
  'brick',
  'timber',
  'palisade',
  'hedge',
  'tile',
  'marble',
  'moss',
] as const;
export type Material = (typeof MATERIALS)[number];
const MAT: Record<string, number> = Object.fromEntries(MATERIALS.map((m, i) => [m, i]));

/** The walls each material makes when it is used as one. */
export type WallMaterial = 'rock' | 'stonewall' | 'brick' | 'timber' | 'palisade' | 'hedge';

/* ------------------------------------------------------------ props */

export type PropKind =
  | 'tree'
  | 'pine'
  | 'deadtree'
  | 'bush'
  | 'boulder'
  | 'rock'
  | 'stalagmite'
  | 'pillar'
  | 'column'
  | 'statue'
  | 'table'
  | 'roundtable'
  | 'chair'
  | 'bench'
  | 'bed'
  | 'barrel'
  | 'crate'
  | 'chest'
  | 'shelf'
  | 'altar'
  | 'throne'
  | 'brazier'
  | 'campfire'
  | 'torch'
  | 'well'
  | 'fountain'
  | 'tent'
  | 'cart'
  | 'haystack'
  | 'sarcophagus'
  | 'gravestone'
  | 'anvil'
  | 'forge'
  | 'crystal'
  | 'mushrooms'
  | 'bones'
  | 'circle'
  | 'stall'
  | 'boat'
  | 'reeds'
  | 'rug'
  | 'hoard'
  | 'web'
  | 'cage'
  | 'ladder';

/** A prop as the painter draws it: where, how big, turned how far (degrees). */
export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  /** Radius for round props; for long ones, w × h. */
  r?: number;
  w?: number;
  h?: number;
  rot?: number;
  /** A colour hint: a tent's or a rug's cloth, a crystal's glow. */
  tint?: string;
}

/* What a prop does to the ground under it. */
const PROP_TERRAIN: Partial<Record<PropKind, { code: string; part: 'all' | 'core' }>> = {
  tree: { code: 'o', part: 'core' },
  pine: { code: 'o', part: 'core' },
  deadtree: { code: 'o', part: 'core' },
  bush: { code: ',', part: 'all' },
  boulder: { code: 'o', part: 'all' },
  rock: { code: 'o', part: 'all' },
  stalagmite: { code: 'o', part: 'all' },
  pillar: { code: '#', part: 'all' },
  column: { code: '#', part: 'all' },
  statue: { code: 'o', part: 'all' },
  table: { code: 'o', part: 'all' },
  roundtable: { code: 'o', part: 'all' },
  bed: { code: 'o', part: 'all' },
  barrel: { code: 'o', part: 'all' },
  crate: { code: 'o', part: 'all' },
  chest: { code: 'o', part: 'all' },
  shelf: { code: 'o', part: 'all' },
  altar: { code: 'o', part: 'all' },
  throne: { code: 'o', part: 'all' },
  brazier: { code: 'o', part: 'all' },
  campfire: { code: '^', part: 'all' },
  well: { code: 'o', part: 'all' },
  fountain: { code: 'o', part: 'all' },
  cart: { code: 'o', part: 'all' },
  haystack: { code: 'o', part: 'all' },
  sarcophagus: { code: 'o', part: 'all' },
  gravestone: { code: 'o', part: 'all' },
  anvil: { code: 'o', part: 'all' },
  forge: { code: '^', part: 'all' },
  crystal: { code: 'o', part: 'all' },
  stall: { code: 'o', part: 'all' },
  boat: { code: 'o', part: 'all' },
  reeds: { code: ',', part: 'all' },
  hoard: { code: ',', part: 'all' },
  web: { code: ',', part: 'all' },
  cage: { code: 'o', part: 'all' },
  bones: { code: ',', part: 'all' },
};

/* Default sizes, in feet. */
const PROP_SIZE: Partial<Record<PropKind, { r?: number; w?: number; h?: number }>> = {
  tree: { r: 7 },
  pine: { r: 5 },
  deadtree: { r: 4 },
  bush: { r: 3 },
  boulder: { r: 3 },
  rock: { r: 1.5 },
  stalagmite: { r: 1.5 },
  pillar: { r: 1.5 },
  column: { r: 2 },
  statue: { r: 2 },
  table: { w: 8, h: 4 },
  roundtable: { r: 3 },
  chair: { r: 1 },
  bench: { w: 6, h: 2 },
  bed: { w: 4, h: 7 },
  barrel: { r: 1.5 },
  crate: { w: 3, h: 3 },
  chest: { w: 3, h: 2 },
  shelf: { w: 8, h: 2 },
  altar: { w: 8, h: 4 },
  throne: { w: 4, h: 4 },
  brazier: { r: 1.5 },
  campfire: { r: 2 },
  torch: { r: 0.6 },
  well: { r: 3 },
  fountain: { r: 6 },
  tent: { w: 10, h: 12 },
  cart: { w: 5, h: 9 },
  haystack: { r: 3 },
  sarcophagus: { w: 3, h: 7 },
  gravestone: { w: 3, h: 1 },
  anvil: { r: 1.2 },
  forge: { w: 6, h: 4 },
  crystal: { r: 2 },
  mushrooms: { r: 3 },
  bones: { r: 2 },
  circle: { r: 8 },
  stall: { w: 8, h: 5 },
  boat: { w: 6, h: 16 },
  reeds: { r: 3 },
  rug: { w: 10, h: 6 },
  hoard: { r: 8 },
  web: { r: 6 },
  cage: { w: 6, h: 6 },
  ladder: { w: 3, h: 6 },
};

/* Props that give light, lit when the map opens: bright and dim radius in feet. */
const PROP_LIGHT: Partial<Record<PropKind, { name: string; bright: number; dim: number }>> = {
  brazier: { name: 'Brazier', bright: 10, dim: 10 },
  campfire: { name: 'Campfire', bright: 20, dim: 20 },
  torch: { name: 'Torch', bright: 20, dim: 20 },
  forge: { name: 'Forge', bright: 15, dim: 15 },
  crystal: { name: 'Glowing crystal', bright: 5, dim: 10 },
};

/* ------------------------------------------------------------ the plan */

export interface DoorSpec {
  side: 'n' | 's' | 'e' | 'w';
  /** Feet along the wall from its west or north corner. */
  at: number;
  w?: number;
  open?: boolean;
}

export interface RoomSpec {
  floor?: Material;
  wall?: WallMaterial;
  /** Wall thickness in feet (default 1). */
  t?: number;
  doors?: DoorSpec[];
}

export interface PlanOptions {
  w: number;
  h: number;
  ground: Material;
  /** Light over the whole map: bright (day), dim (dusk, a lantern-lit hall), dark (underground, night). */
  light?: LightLevel;
  seed?: number;
  /** Everything starts solid (a cave or a dungeon cut out of rock): this wall material. */
  solid?: WallMaterial;
}

export class Plan {
  readonly w: number;
  readonly h: number;
  readonly terrain: string[];
  readonly material: Uint8Array;
  /** Height codes ('0' low, '1' medium, '2' high), or null while the map is flat. */
  heights: string[] | null = null;
  readonly props: Prop[] = [];
  readonly lights: Omit<MapLight, 'id' | 'kind'>[] = [];
  readonly lightLevel: LightLevel;
  readonly seed: number;
  readonly r: () => number;

  constructor(o: PlanOptions) {
    this.w = o.w;
    this.h = o.h;
    this.lightLevel = o.light ?? 'bright';
    this.seed = o.seed ?? 1;
    this.r = rng(this.seed * 7919 + 13);
    this.terrain = new Array(o.w * o.h).fill(o.solid ? '#' : '.');
    this.material = new Uint8Array(o.w * o.h).fill(MAT[o.solid ?? o.ground]!);
  }

  private each(s: Shape, f: (i: number, x: number, y: number) => void) {
    const { x0, y0, x1, y1 } = s.box;
    for (let y = Math.max(0, y0); y <= Math.min(this.h - 1, y1); y++)
      for (let x = Math.max(0, x0); x <= Math.min(this.w - 1, x1); x++) if (s.has(x, y)) f(y * this.w + x, x, y);
  }

  /* Every foot of a shape that is not wall or rock. */
  private open(s: Shape, f: (i: number) => void) {
    this.each(s, (i) => {
      if (this.terrain[i] !== '#') f(i);
    });
  }

  /** Open ground of a material (cuts through walls and rock). */
  floor(s: Shape, m: Material = 'flagstone') {
    this.each(s, (i) => ((this.terrain[i] = '.'), (this.material[i] = MAT[m]!)));
    return this;
  }

  /** Paints a material without changing what the ground does. */
  paint(s: Shape, m: Material) {
    this.each(s, (i) => (this.material[i] = MAT[m]!));
    return this;
  }

  /** Heavy going: rubble, mud, undergrowth, snowdrifts, crops. Walls and rock stay as they are. */
  rough(s: Shape, m: Material = 'rubble') {
    this.open(s, (i) => ((this.terrain[i] = ','), (this.material[i] = MAT[m]!)));
    return this;
  }

  /** Shallow water (wade: heavy going) or deep (no way through on foot, but you see across). Not through walls or rock. */
  water(s: Shape, deep = false) {
    this.open(s, (i) => ((this.terrain[i] = deep ? 'o' : '~'), (this.material[i] = MAT[deep ? 'deep' : 'shallows']!)));
    return this;
  }

  /** Burning ground: lava, coals, a fire. Not through walls or rock. */
  hazard(s: Shape, m: Material = 'lava') {
    this.open(s, (i) => ((this.terrain[i] = '^'), (this.material[i] = MAT[m]!)));
    return this;
  }

  /** A drop or a void nobody walks into: a chasm, a well shaft. */
  gap(s: Shape, m: Material = 'chasm') {
    this.each(s, (i) => ((this.terrain[i] = 'o'), (this.material[i] = MAT[m]!)));
    return this;
  }

  /** Solid wall or rock filling a shape. */
  wall(s: Shape, m: WallMaterial = 'stonewall') {
    this.each(s, (i) => ((this.terrain[i] = '#'), (this.material[i] = MAT[m]!)));
    return this;
  }

  /** Something low in the way that you see over: a fence, a rail, a counter. */
  block(s: Shape, m?: Material) {
    this.each(s, (i) => {
      this.terrain[i] = 'o';
      if (m) this.material[i] = MAT[m]!;
    });
    return this;
  }

  /** A wall along a line, t feet thick. */
  line(x0: number, y0: number, x1: number, y1: number, o: { t?: number; wall?: WallMaterial } = {}) {
    return this.wall(
      path(
        [
          [x0, y0],
          [x1, y1],
        ],
        o.t ?? 1,
      ),
      o.wall,
    );
  }

  /** A rectangular room: walls t thick around a floor, with doors in the walls. */
  room(b: { x: number; y: number; w: number; h: number }, o: RoomSpec = {}) {
    const t = o.t ?? 1;
    this.wall(rect(b.x, b.y, b.w, b.h), o.wall);
    this.floor(rect(b.x + t, b.y + t, b.w - 2 * t, b.h - 2 * t), o.floor ?? 'flagstone');
    for (const d of o.doors ?? []) this.doorIn(b, d, t);
    return this;
  }

  /** A door through a room's wall (see room). */
  doorIn(b: { x: number; y: number; w: number; h: number }, d: DoorSpec, t = 1) {
    const w = d.w ?? 4;
    const r =
      d.side === 'n'
        ? rect(b.x + d.at, b.y, w, t)
        : d.side === 's'
          ? rect(b.x + d.at, b.y + b.h - t, w, t)
          : d.side === 'w'
            ? rect(b.x, b.y + d.at, t, w)
            : rect(b.x + b.w - t, b.y + d.at, t, w);
    return this.door(r, d.open ?? false);
  }

  /** A door filling a rectangle of wall: shut ('+') or open ('/'). A doorway with no door is floor instead. */
  door(s: Shape, open = false) {
    this.each(s, (i) => (this.terrain[i] = open ? '/' : '+'));
    return this;
  }

  /** An opening in a wall: floor of the material next to it. */
  gapIn(s: Shape, m: Material = 'flagstone') {
    return this.floor(s, m);
  }

  /** Heights: once any are set, everything not set is high ground. */
  level(s: Shape, level: Height) {
    if (!this.heights) this.heights = new Array(this.w * this.h).fill('2');
    const code = level === 'low' ? '0' : level === 'medium' ? '1' : '2';
    this.each(s, (i) => (this.heights![i] = code));
    return this;
  }

  /** Stairs or a ramp between high and low ground: medium height, painted as steps. */
  stairs(s: Shape) {
    this.level(s, 'medium');
    this.each(s, (i) => {
      if (this.terrain[i] === '#') this.terrain[i] = '.';
      this.material[i] = MAT.stairs!;
    });
    return this;
  }

  /** A prop: drawn by the painter, and in the way as PROP_TERRAIN says; a fire or a brazier also lights up. */
  prop(kind: PropKind, x: number, y: number, o: { r?: number; w?: number; h?: number; rot?: number; tint?: string; unlit?: boolean } = {}) {
    const size = PROP_SIZE[kind] ?? {};
    const p: Prop = { kind, x, y, ...size, ...(o.r !== undefined ? { r: o.r } : {}), ...(o.w !== undefined ? { w: o.w, h: o.h ?? size.h } : {}) };
    if (o.h !== undefined) p.h = o.h;
    if (o.rot) p.rot = o.rot;
    if (o.tint) p.tint = o.tint;
    this.props.push(p);
    const t = PROP_TERRAIN[kind];
    if (t) {
      let s: Shape;
      if (p.r !== undefined) {
        const core = kind === 'deadtree' ? 1 : kind === 'pine' ? 1.2 : Math.min(2, Math.max(1.2, p.r * 0.22));
        s = disc(x, y, t.part === 'core' ? core : p.r);
      } else {
        const rot = (((p.rot ?? 0) % 180) + 180) % 180;
        const [w, h] = rot > 45 && rot < 135 ? [p.h!, p.w!] : [p.w!, p.h!];
        s = rect(Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h));
      }
      this.each(s, (i) => {
        if (this.terrain[i] !== '#') this.terrain[i] = t.code;
      });
    }
    if (kind === 'tent') this.tent(p);
    const l = PROP_LIGHT[kind];
    if (l && !o.unlit) this.light(x, y, { name: l.name, bright: l.bright, dim: l.dim });
    return this;
  }

  /* A tent: cloth walls, its flap open on the south side (or as turned). */
  private tent(p: Prop) {
    const w = p.w!;
    const h = p.h!;
    const rot = (((p.rot ?? 0) % 360) + 360) % 360;
    const [bw, bh] = rot === 90 || rot === 270 ? [h, w] : [w, h];
    const b = { x: Math.round(p.x - bw / 2), y: Math.round(p.y - bh / 2), w: bw, h: bh };
    for (let y = b.y; y < b.y + b.h; y++)
      for (let x = b.x; x < b.x + b.w; x++) {
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
        const edge = x === b.x || y === b.y || x === b.x + b.w - 1 || y === b.y + b.h - 1;
        if (edge) this.terrain[y * this.w + x] = '#';
      }
    const side = rot === 0 ? 's' : rot === 90 ? 'w' : rot === 180 ? 'n' : 'e';
    const along = side === 's' || side === 'n' ? b.w : b.h;
    this.floor(
      side === 's'
        ? rect(b.x + Math.floor(along / 2) - 1, b.y + b.h - 1, 3, 1)
        : side === 'n'
          ? rect(b.x + Math.floor(along / 2) - 1, b.y, 3, 1)
          : side === 'w'
            ? rect(b.x, b.y + Math.floor(along / 2) - 1, 1, 3)
            : rect(b.x + b.w - 1, b.y + Math.floor(along / 2) - 1, 1, 3),
      MATERIALS[this.material[Math.min(this.h - 1, Math.max(0, Math.round(p.y))) * this.w + Math.min(this.w - 1, Math.max(0, Math.round(p.x)))]!]!,
    );
  }

  /** Props scattered over a shape, kept `gap` feet apart from each other: trees in a wood, rocks on a slope. */
  scatter(kind: PropKind, s: Shape, n: number, o: { gap?: number; r?: [number, number]; onlyOn?: string; tint?: string } = {}) {
    const gap = o.gap ?? 8;
    const placed: [number, number][] = [];
    const { x0, y0, x1, y1 } = s.box;
    for (let k = 0; k < n * 12 && placed.length < n; k++) {
      const x = x0 + this.r() * (x1 - x0);
      const y = y0 + this.r() * (y1 - y0);
      const fx = Math.floor(x);
      const fy = Math.floor(y);
      if (fx < 1 || fy < 1 || fx >= this.w - 1 || fy >= this.h - 1 || !s.has(fx, fy)) continue;
      if ((o.onlyOn ?? '.') !== '*' && !(o.onlyOn ?? '.').includes(this.terrain[fy * this.w + fx]!)) continue;
      if (placed.some(([px, py]) => (px - x) ** 2 + (py - y) ** 2 < gap * gap)) continue;
      placed.push([x, y]);
      const r = o.r ? o.r[0] + this.r() * (o.r[1] - o.r[0]) : undefined;
      this.prop(kind, Math.round(x * 2) / 2, Math.round(y * 2) / 2, { ...(r !== undefined ? { r } : {}), ...(o.tint ? { tint: o.tint } : {}) });
    }
    return this;
  }

  /** A placed light (a lantern, a glowing pool), lit when the map opens unless `lit` is false. */
  light(x: number, y: number, o: { name: string; bright: number; dim: number; lit?: boolean }) {
    this.lights.push({ pos: { x: Math.round(x), y: Math.round(y) }, name: o.name, brightFt: o.bright, dimFt: o.dim, lit: o.lit ?? true });
    return this;
  }

  /** The terrain code at a foot. */
  at(x: number, y: number) {
    return this.terrain[y * this.w + x];
  }

  /** What the engine plays: the map, then the intents that put back its heights, light and lights. */
  build(): { map: { width: number; height: number; terrain: string }; steps: SceneIntent[] } {
    const steps: SceneIntent[] = [];
    if (this.heights) {
      const letters = this.heights.map((c) => (c === '0' ? 'L' : c === '1' ? 'M' : 'H')).join('');
      for (const r of heightRects(letters, this.w, this.h)) steps.push({ type: 'scene.height', ...r });
    }
    if (this.lightLevel !== 'bright') steps.push({ type: 'scene.light', level: this.lightLevel });
    for (const l of this.lights.slice(0, 200)) {
      steps.push({ type: 'object.add', kind: 'light', pos: l.pos, name: l.name, brightFt: l.brightFt, dimFt: l.dimFt });
    }
    let n = 0;
    for (const l of this.lights.slice(0, 200)) {
      n++;
      if (!l.lit) steps.push({ type: 'object.set', id: `ob${n}`, lit: false });
    }
    return { map: { width: this.w, height: this.h, terrain: this.terrain.join('') }, steps };
  }
}

/** A built-in map: what the library lists, and the plan that lays it out. */
export interface PlannedMap {
  id: string;
  name: string;
  about: string;
  /** Its size in feet, as the plan makes it (a test checks they agree). */
  width: number;
  height: number;
  plan: () => Plan;
}
