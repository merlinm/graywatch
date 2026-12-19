/*
 * Paints the built-in library maps (src/maps) from their plans: each foot's
 * ground material as a texture, shading by walls and heights, a warm glow
 * about lights, and props drawn on top. Writes WebP into client/public/art
 * as map-<id>.webp. Graywatch's own art; the same plan always paints the
 * same picture.
 *
 *   pnpm --filter @graywatch/server exec tsx scripts/paint-library.ts [id ...] [--png DIR] [--terrain DIR]
 *
 * --png writes a PNG preview (at most 1600 px) instead of the WebP;
 * --terrain writes what the engine plays, one colour per terrain code.
 */

import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { LIBRARY_PLANS } from '../src/maps';
import { pockets, reachable } from '../src/maps/check';
import { MATERIALS, type Plan, type Prop } from '../src/maps/plan';
import { HEIGHT_CODE } from '@graywatch/engine';

/** Height codes by rank: low 0, middle 1, high 2; a ramp -1. */
const RANK: Record<string, number> = { [HEIGHT_CODE.low]: 0, [HEIGHT_CODE.ramp]: -1, [HEIGHT_CODE.middle]: 1, [HEIGHT_CODE.high]: 2 };

const OUT = fileURLToPath(new URL('../../client/public/art/', import.meta.url));

/** Pixels to a foot: smaller for big maps, so pictures stay a few MB at most. */
export const pxPerFt = (w: number, h: number) => (Math.max(w, h) <= 150 ? 16 : Math.max(w, h) <= 250 ? 12 : Math.max(w, h) <= 500 ? 8 : 4);

/* ------------------------------------------------------------ noise */

function hash(x: number, y: number, s: number) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, s: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, s);
  const b = hash(ix + 1, iy, s);
  const c = hash(ix, iy + 1, s);
  const d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x: number, y: number, s: number, oct = 3) {
  let t = 0;
  let amp = 0.5;
  let f = 1;
  for (let o = 0; o < oct; o++) {
    t += amp * vnoise(x * f, y * f, s + o * 17);
    f *= 2.03;
    amp *= 0.5;
  }
  return t / (1 - 0.5 ** oct);
}

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/* Cells of a jittered grid, nearest and second nearest: cobbles and cave floor cracks. */
function cells(x: number, y: number, size: number, s: number) {
  const gx = Math.floor(x / size);
  const gy = Math.floor(y / size);
  let d1 = 1e9;
  let d2 = 1e9;
  let id = 0;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = (gx + i + 0.15 + 0.7 * hash(gx + i, gy + j, s)) * size;
      const cy = (gy + j + 0.15 + 0.7 * hash(gx + i, gy + j, s + 1)) * size;
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < d1) ((d2 = d1), (d1 = d), (id = hash(gx + i, gy + j, s + 2)));
      else if (d < d2) d2 = d;
    }
  return { edge: Math.sqrt(d2) - Math.sqrt(d1), id };
}

/* ------------------------------------------------------------ materials */

type Tex = (x: number, y: number, s: number, px: number) => RGB;
const M = (n: string) => MATERIALS.indexOf(n as (typeof MATERIALS)[number]);

const flat =
  (base: string, var_: number, scale = 1.3, dark?: string): Tex =>
  (x, y, s) => {
    const n = fbm(x / scale, y / scale, s);
    const c = hex(base);
    return dark ? mix(hex(dark), c, n) : mul(c, 1 - var_ / 2 + var_ * n);
  };

const TEX: Record<string, Tex> = {
  grass: (x, y, s) => {
    const n = fbm(x / 6, y / 6, s);
    const fine = vnoise(x * 3, y * 3, s + 5);
    return mul(mix(hex('#4f6b2f'), hex('#7a9440'), n), 0.9 + 0.2 * fine);
  },
  meadow: (x, y, s) => {
    const n = fbm(x / 5, y / 5, s);
    const c = mul(mix(hex('#6d8a3c'), hex('#97ad55'), n), 0.92 + 0.16 * vnoise(x * 3, y * 3, s + 5));
    const f = hash(Math.floor(x * 2), Math.floor(y * 2), s + 9);
    return f > 0.985 ? hex(f > 0.993 ? '#e8d870' : '#d9dde8') : c;
  },
  dirt: flat('#7a5f3d', 0.3, 2.5),
  road: (x, y, s) => mul(mix(hex('#8a7352'), hex('#a48d68'), fbm(x / 3, y / 3, s)), 0.9 + 0.15 * vnoise(x * 4, y * 4, s + 3)),
  sand: flat('#cdb27c', 0.18, 4),
  snow: (x, y, s) => mul(mix(hex('#cfd8e2'), hex('#f4f7fa'), fbm(x / 5, y / 5, s)), 0.97 + 0.05 * vnoise(x * 5, y * 5, s)),
  mud: flat('#4d3d2a', 0.35, 2),
  flagstone: (x, y, s) => {
    const row = Math.floor(y / 2.5);
    const ox = row % 2 ? 1.25 : 0;
    const col = Math.floor((x + ox) / 2.5);
    const fx = (x + ox) / 2.5 - col;
    const fy = y / 2.5 - row;
    const gap = fx < 0.03 || fx > 0.97 || fy < 0.03 || fy > 0.97;
    const tone = 0.82 + 0.3 * hash(col, row, s);
    const c = mul(hex('#9d968a'), tone * (0.9 + 0.18 * fbm(x * 1.2, y * 1.2, s + 3)));
    return gap ? mul(c, 0.55) : c;
  },
  cobble: (x, y, s) => {
    const c = cells(x, y, 1.3, s);
    const base = mul(hex('#8f877b'), 0.8 + 0.35 * c.id);
    return c.edge < 0.12 ? mul(hex('#5a544a'), 0.9) : mul(base, 0.92 + 0.12 * vnoise(x * 4, y * 4, s));
  },
  planks: (x, y, s) => {
    const row = Math.floor(y);
    const off = hash(row, 0, s) * 8;
    const len = Math.floor((x + off) / 8);
    const seamY = y - row < 0.06;
    const seamX = (x + off) / 8 - len < 0.012;
    const tone = 0.85 + 0.25 * hash(len, row, s + 1);
    const grain = 0.9 + 0.12 * vnoise(x / 2, y * 9, s + 2);
    const c = mul(hex('#8a6239'), tone * grain);
    return seamY || seamX ? mul(c, 0.5) : c;
  },
  carpet: (x, y, s) => mul(hex('#7a2626'), 0.85 + 0.2 * fbm(x * 2, y * 2, s)),
  cave: (x, y, s) => {
    const n = fbm(x / 4, y / 4, s);
    const c = cells(x, y, 3, s + 4);
    const base = mix(hex('#4e4840'), hex('#6e665a'), n);
    return c.edge < 0.08 ? mul(base, 0.75) : mul(base, 0.95 + 0.1 * vnoise(x * 3, y * 3, s));
  },
  rubble: (x, y, s) => {
    const n = fbm(x / 3, y / 3, s);
    const c = cells(x, y, 0.9, s + 6);
    const base = mix(hex('#4f4a42'), hex('#6c665b'), n);
    return c.edge < 0.1 ? mul(base, 0.55) : mul(base, 0.85 + 0.35 * c.id);
  },
  undergrowth: (x, y, s) => {
    const n = fbm(x / 2, y / 2, s);
    const b = vnoise(x * 1.5, y * 1.5, s + 4);
    return mul(mix(hex('#2f4a22'), hex('#577a32'), n), 0.8 + 0.3 * b);
  },
  crops: (x, y, s) => {
    const stripe = Math.abs(Math.sin((y * Math.PI) / 2));
    const n = fbm(x / 6, y / 6, s);
    return mul(mix(hex('#8f8a3a'), hex('#b5a94e'), n), 0.75 + 0.3 * stripe);
  },
  shallows: (x, y, s) => {
    const n = fbm(x / 4, y / 4, s);
    const rip = 0.5 + 0.5 * Math.sin(x * 1.3 + fbm(x / 3, y / 3, s + 3) * 6);
    return mul(mix(hex('#3f6f7e'), hex('#5f8f94'), n), 0.92 + 0.1 * rip);
  },
  deep: (x, y, s) => {
    const n = fbm(x / 6, y / 6, s);
    const rip = 0.5 + 0.5 * Math.sin(x * 0.9 + y * 0.3 + fbm(x / 4, y / 4, s + 3) * 7);
    return mul(mix(hex('#1c3c58'), hex('#2d5576'), n), 0.9 + 0.12 * rip);
  },
  ice: (x, y, s) => {
    const c = cells(x, y, 4, s);
    const base = mix(hex('#9fc3d8'), hex('#d6e9f2'), fbm(x / 5, y / 5, s));
    return c.edge < 0.05 ? mul(base, 1.08) : base;
  },
  lava: (x, y, s) => {
    const n = fbm(x / 3, y / 3, s);
    const c = cells(x, y, 2.5, s + 2);
    const crust = c.edge > 0.5 ? 0 : 1;
    return mix(hex('#3a1608'), mix(hex('#d8401a'), hex('#ffb340'), n), 0.35 + 0.65 * crust);
  },
  chasm: (x, y, s) => mul(hex('#14110f'), 0.8 + 0.4 * fbm(x / 3, y / 3, s)),
  stairs: (x, y, s) => mul(hex('#8e877c'), 0.9 + 0.15 * fbm(x, y, s)),
  rock: (x, y, s) => {
    const n = fbm(x / 5, y / 5, s);
    return mul(mix(hex('#2a2622'), hex('#433c35'), n), 0.9 + 0.15 * vnoise(x * 2, y * 2, s + 1));
  },
  stonewall: (x, y, s) => {
    const row = Math.floor(y);
    const col = Math.floor((x + (row % 2) * 1) / 2);
    const fx = (x + (row % 2)) / 2 - col;
    const fy = y - row;
    const gap = fx < 0.04 || fy < 0.08;
    const c = mul(hex('#5b5750'), 0.85 + 0.25 * hash(col, row, s));
    return gap ? mul(c, 0.6) : c;
  },
  brick: (x, y, s) => {
    const row = Math.floor(y * 2);
    const col = Math.floor((x + (row % 2) * 0.5) / 1);
    const fx = x + (row % 2) * 0.5 - col;
    const fy = y * 2 - row;
    const gap = fx < 0.07 || fy < 0.12;
    const c = mul(hex('#7d3f2c'), 0.85 + 0.25 * hash(col, row, s));
    return gap ? hex('#4a3a30') : c;
  },
  timber: (x, y, s) => mul(hex('#4a3320'), 0.85 + 0.25 * vnoise(x * 6, y / 2, s)),
  palisade: (x, y, s) => {
    const c = cells(x, y, 1.1, s);
    return c.edge < 0.12 ? hex('#2a1d12') : mul(hex('#6b4a2c'), 0.8 + 0.35 * c.id);
  },
  hedge: (x, y, s) => mul(mix(hex('#1f3a18'), hex('#3d6128'), fbm(x * 1.5, y * 1.5, s)), 0.85 + 0.3 * vnoise(x * 4, y * 4, s + 2)),
  tile: (x, y, s) => {
    const cx = Math.floor(x / 2.5);
    const cy = Math.floor(y / 2.5);
    const fx = x / 2.5 - cx;
    const fy = y / 2.5 - cy;
    const gap = fx < 0.025 || fy < 0.025;
    const c = (cx + cy) % 2 ? hex('#b9ab90') : hex('#8c7f68');
    return gap ? mul(c, 0.6) : mul(c, 0.92 + 0.12 * fbm(x, y, s));
  },
  marble: (x, y, s) => {
    const v = Math.abs(Math.sin((x + y) * 0.4 + fbm(x / 4, y / 4, s) * 8));
    const cx = Math.floor(x / 5);
    const cy = Math.floor(y / 5);
    const gap = x / 5 - cx < 0.012 || y / 5 - cy < 0.012;
    const c = mix(hex('#c9c4b9'), hex('#ece8df'), v ** 0.3);
    return gap ? mul(c, 0.7) : c;
  },
  moss: (x, y, s) => mul(mix(hex('#3e5630'), hex('#63773e'), fbm(x / 2, y / 2, s)), 0.9 + 0.15 * vnoise(x * 3, y * 3, s)),
};

const WALLS = new Set(['rock', 'stonewall', 'brick', 'timber', 'palisade', 'hedge'].map(M));

/* ------------------------------------------------------------ shading */

/** Distance in feet (to 6) from each cell to the nearest cell where `is` holds: a two-pass chamfer. */
function distanceTo(w: number, h: number, is: (i: number) => boolean, cap = 6) {
  const d = new Float32Array(w * h).fill(cap);
  for (let i = 0; i < w * h; i++) if (is(i)) d[i] = 0;
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i]!;
      if (x > 0) v = Math.min(v, d[i - 1]! + 1);
      if (y > 0) v = Math.min(v, d[i - w]! + 1);
      if (x > 0 && y > 0) v = Math.min(v, d[i - w - 1]! + D);
      if (x < w - 1 && y > 0) v = Math.min(v, d[i - w + 1]! + D);
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i]!;
      if (x < w - 1) v = Math.min(v, d[i + 1]! + 1);
      if (y < h - 1) v = Math.min(v, d[i + w]! + 1);
      if (x < w - 1 && y < h - 1) v = Math.min(v, d[i + w + 1]! + D);
      if (x > 0 && y < h - 1) v = Math.min(v, d[i + w - 1]! + D);
      d[i] = v;
    }
  return d;
}

/** Bilinear sample of a per-cell field at a point in feet. */
function sample(f: Float32Array, w: number, h: number, x: number, y: number) {
  const fx = Math.max(0, Math.min(w - 1.001, x - 0.5));
  const fy = Math.max(0, Math.min(h - 1.001, y - 0.5));
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const i = iy * w + ix;
  const a = f[i]!;
  const b = f[Math.min(i + 1, w * h - 1)]!;
  const c = f[Math.min(i + w, w * h - 1)]!;
  const d = f[Math.min(i + w + 1, w * h - 1)]!;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/* ------------------------------------------------------------ the ground */

function ground(p: Plan, S: number): Buffer {
  const { w, h } = p;
  const W = w * S;
  const H = h * S;
  const out = Buffer.alloc(W * H * 3);
  const mat = p.material;
  const isWall = (i: number) => WALLS.has(mat[i]!) || p.terrain[i] === '#';
  const toWall = distanceTo(w, h, isWall, 4);
  const hc = p.heights;
  /* Heights by rank: low 0, middle 1, high 2; a ramp is -1. Ground below the plan's top level is shaded, more for each level down. */
  const lev = (i: number) => (hc ? (RANK[hc[i]!] ?? 1) : 1);
  const top = hc ? Math.max(...[...new Set(hc)].map((c) => RANK[c] ?? 1)) : 1;
  /* Shade ground beside higher: a cliff's shadow (by the rank below), and beside a ramp or anything higher, lightly. */
  const toHigher = hc ? [0, 1].map((r) => distanceTo(w, h, (i) => lev(i) > r, 3)) : null;
  const toMid = hc ? [0, 1].map((r) => distanceTo(w, h, (i) => lev(i) > r || lev(i) < 0, 3)) : null;
  /* Stairs: which way the steps run (across x or y). */
  const stepsAcrossX = new Uint8Array(w * h);
  const stairs = M('stairs');
  for (let i = 0; i < w * h; i++) {
    if (mat[i] !== stairs) continue;
    const x = i % w;
    const y = (i - x) / w;
    let l = x;
    while (l > 0 && mat[y * w + l - 1] === stairs) l--;
    let r = x;
    while (r < w - 1 && mat[y * w + r + 1] === stairs) r++;
    const a = l > 0 ? lev(y * w + l - 1) : -1;
    const b = r < w - 1 ? lev(y * w + r + 1) : -1;
    stepsAcrossX[i] = a >= 0 && b >= 0 && a !== b ? 1 : 0;
  }
  /* Smooth outlines: a pixel is wall (or water) where the field of wall cells, sampled between cell centres, passes one half. */
  const wallF = new Float32Array(w * h);
  const waterF = new Float32Array(w * h);
  const WATER = new Set([M('shallows'), M('deep')]);
  for (let i = 0; i < w * h; i++) {
    wallF[i] = isWall(i) ? 1 : 0;
    waterF[i] = WATER.has(mat[i]!) ? 1 : 0;
  }
  /* The material of a neighbour that passes a test, for a pixel whose smoothed class differs from its cell's. */
  const near = (cx: number, cy: number, x: number, y: number, ok: (i: number) => boolean) => {
    let best = -1;
    let bd = 9;
    for (let j = -1; j <= 1; j++)
      for (let k = -1; k <= 1; k++) {
        const nx = cx + k;
        const ny = cy + j;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (!ok(n)) continue;
        const d = (nx + 0.5 - x) ** 2 + (ny + 0.5 - y) ** 2;
        if (d < bd) ((bd = d), (best = n));
      }
    return best;
  };
  const s0 = p.seed * 101;
  for (let py = 0; py < H; py++) {
    const y = (py + 0.5) / S;
    const cy = Math.min(h - 1, Math.floor(y));
    for (let px = 0; px < W; px++) {
      const x = (px + 0.5) / S;
      const cx = Math.min(w - 1, Math.floor(x));
      let i = cy * w + cx;
      const wallPx = sample(wallF, w, h, x, y) > 0.5;
      if (wallPx !== isWall(i)) {
        const n = near(cx, cy, x, y, (j) => isWall(j) === wallPx);
        if (n >= 0) i = n;
      } else if (!wallPx) {
        const wet = sample(waterF, w, h, x, y) > 0.5;
        if (wet !== (waterF[i] === 1)) {
          const n = near(cx, cy, x, y, (j) => !isWall(j) && (waterF[j] === 1) === wet);
          if (n >= 0) i = n;
        }
      }
      const m = mat[i]!;
      const name = MATERIALS[m]!;
      let c = TEX[name]!(x, y, s0 + m * 7, px);
      if (m === stairs) {
        const f = stepsAcrossX[i] ? x - Math.floor(x) : y - Math.floor(y);
        c = mul(c, f < 0.12 ? 0.55 : 0.85 + 0.2 * f);
      }
      if (wallPx) {
        /* A wall's rim: a dark line along its edge. */
        const e = 1.4 / S;
        const edge =
          sample(wallF, w, h, x + e, y) <= 0.5 ||
          sample(wallF, w, h, x - e, y) <= 0.5 ||
          sample(wallF, w, h, x, y + e) <= 0.5 ||
          sample(wallF, w, h, x, y - e) <= 0.5;
        if (edge) c = mul(c, 0.45);
      } else {
        const d = sample(toWall, w, h, x, y);
        c = mul(c, 1 - 0.38 * Math.max(0, 1 - d / 3.2) ** 1.6);
        if (hc) {
          const l = lev(i);
          if (l >= 0 && l < top) {
            c = mul(c, 0.78 ** (top - l));
            const dh = sample(toHigher![l]!, w, h, x, y);
            c = mul(c, 1 - 0.45 * Math.max(0, 1 - dh / 2.5));
            const dm = sample(toMid![l]!, w, h, x, y);
            c = mul(c, 1 - 0.2 * Math.max(0, 1 - dm / 1.5));
          } else if (l < 0 && m !== stairs) c = mul(c, 0.9);
        }
      }
      const o = (py * W + px) * 3;
      out[o] = Math.max(0, Math.min(255, c[0]));
      out[o + 1] = Math.max(0, Math.min(255, c[1]));
      out[o + 2] = Math.max(0, Math.min(255, c[2]));
    }
  }
  return out;
}

/* ------------------------------------------------------------ props */

function props(p: Plan, S: number): string {
  const W = p.w * S;
  const H = p.h * S;
  const r = (() => {
    let seed = p.seed * 31 + 7;
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
  const out: string[] = [];
  const add = (s: string) => out.push(s);
  const f = (n: number) => (n * S).toFixed(1);
  add(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  add(`<defs>
    <radialGradient id="canopy" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#6f9a45"/><stop offset="0.7" stop-color="#3f6a2a"/><stop offset="1" stop-color="#28461c"/></radialGradient>
    <radialGradient id="pine" cx="45%" cy="40%" r="70%"><stop offset="0" stop-color="#4f7a4a"/><stop offset="1" stop-color="#1d3a24"/></radialGradient>
    <radialGradient id="stone" cx="38%" cy="35%" r="70%"><stop offset="0" stop-color="#b3ada2"/><stop offset="0.7" stop-color="#7b766c"/><stop offset="1" stop-color="#4a4640"/></radialGradient>
    <radialGradient id="fire" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff2b0"/><stop offset="0.4" stop-color="#ffa630"/><stop offset="1" stop-color="#b8320f"/></radialGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffcf70" stop-opacity="0.45"/><stop offset="1" stop-color="#ffcf70" stop-opacity="0"/></radialGradient>
    <radialGradient id="water" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#6aa7c4"/><stop offset="1" stop-color="#2f6585"/></radialGradient>
    <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(S * 0.6).toFixed(1)}"/></filter>
  </defs>`);
  const shadow = (x: number, y: number, rx: number, ry = rx) =>
    add(`<ellipse cx="${f(x + 0.6)}" cy="${f(y + 0.8)}" rx="${f(rx)}" ry="${f(ry)}" fill="#000" opacity="0.35" filter="url(#blur)"/>`);
  const box = (pr: Prop, fill: string, stroke = '#2b2118', inner?: (w: number, h: number) => string) => {
    const w = pr.w!;
    const h = pr.h!;
    add(`<g transform="translate(${f(pr.x)} ${f(pr.y)}) rotate(${pr.rot ?? 0})">`);
    add(`<rect x="${f(-w / 2 + 0.4)}" y="${f(-h / 2 + 0.6)}" width="${f(w)}" height="${f(h)}" fill="#000" opacity="0.3" filter="url(#blur)"/>`);
    add(
      `<rect x="${f(-w / 2)}" y="${f(-h / 2)}" width="${f(w)}" height="${f(h)}" rx="${f(0.25)}" fill="${fill}" stroke="${stroke}" stroke-width="${(S * 0.15).toFixed(1)}"/>`,
    );
    if (inner) add(inner(w, h));
    add(`</g>`);
  };
  /* Trees last but one, so canopies hang over everything else; lights' glow on top of all. */
  const order = (k: Prop['kind']) => (k === 'tree' || k === 'pine' || k === 'deadtree' ? 2 : k === 'rug' || k === 'circle' ? 0 : 1);
  const list = [...p.props].sort((a, b) => order(a.kind) - order(b.kind));
  for (const pr of list) {
    const { x, y } = pr;
    const R = pr.r ?? 2;
    switch (pr.kind) {
      case 'tree': {
        shadow(x + 1, y + 1, R);
        const n = 7;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + r();
          add(`<circle cx="${f(x + Math.cos(a) * R * 0.45)}" cy="${f(y + Math.sin(a) * R * 0.45)}" r="${f(R * (0.5 + r() * 0.15))}" fill="url(#canopy)"/>`);
        }
        add(`<circle cx="${f(x - R * 0.1)}" cy="${f(y - R * 0.1)}" r="${f(R * 0.5)}" fill="url(#canopy)"/>`);
        break;
      }
      case 'pine': {
        shadow(x + 1, y + 1, R);
        for (let k = 3; k >= 1; k--) {
          const rr = (R * k) / 3;
          const pts = Array.from({ length: 10 }, (_, j) => {
            const a = (j / 10) * Math.PI * 2;
            const d = j % 2 ? rr : rr * 0.65;
            return `${f(x + Math.cos(a) * d)},${f(y + Math.sin(a) * d)}`;
          }).join(' ');
          add(`<polygon points="${pts}" fill="url(#pine)" stroke="#173020" stroke-width="${(S * 0.1).toFixed(1)}"/>`);
        }
        break;
      }
      case 'deadtree': {
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.9)}" fill="#4a3826"/>`);
        for (let k = 0; k < 6; k++) {
          const a = r() * Math.PI * 2;
          const l = R * (0.6 + r() * 0.4);
          add(
            `<path d="M${f(x)} ${f(y)} Q${f(x + Math.cos(a + 0.4) * l * 0.5)} ${f(y + Math.sin(a + 0.4) * l * 0.5)} ${f(x + Math.cos(a) * l)} ${f(y + Math.sin(a) * l)}" stroke="#3b2c1e" stroke-width="${(S * 0.35).toFixed(1)}" fill="none" stroke-linecap="round"/>`,
          );
        }
        break;
      }
      case 'bush':
      case 'reeds': {
        const col = pr.kind === 'reeds' ? '#7d8a45' : '#3e5f2a';
        for (let k = 0; k < 6; k++)
          add(
            `<circle cx="${f(x + (r() - 0.5) * R)}" cy="${f(y + (r() - 0.5) * R)}" r="${f(R * (0.35 + r() * 0.2))}" fill="${col}" opacity="0.92" stroke="#203318" stroke-width="${(S * 0.08).toFixed(1)}"/>`,
          );
        break;
      }
      case 'boulder':
      case 'rock':
      case 'stalagmite': {
        shadow(x, y, R);
        const pts = Array.from({ length: 9 }, (_, j) => {
          const a = (j / 9) * Math.PI * 2;
          const d = R * (0.8 + r() * 0.25);
          return `${f(x + Math.cos(a) * d)},${f(y + Math.sin(a) * d)}`;
        }).join(' ');
        add(`<polygon points="${pts}" fill="url(#stone)" stroke="#3b3732" stroke-width="${(S * 0.12).toFixed(1)}"/>`);
        if (pr.kind === 'stalagmite') add(`<circle cx="${f(x - R * 0.15)}" cy="${f(y - R * 0.15)}" r="${f(R * 0.3)}" fill="#c9c2b4"/>`);
        break;
      }
      case 'pillar':
      case 'column':
      case 'statue': {
        shadow(x, y, R);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R)}" fill="url(#stone)" stroke="#3b3732" stroke-width="${(S * 0.15).toFixed(1)}"/>`);
        if (pr.kind === 'column')
          add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R * 0.7)}" fill="none" stroke="#5d5850" stroke-width="${(S * 0.1).toFixed(1)}"/>`);
        if (pr.kind === 'statue')
          add(`<circle cx="${f(x)}" cy="${f(y - R * 0.1)}" r="${f(R * 0.45)}" fill="#a29c90" stroke="#4d4943" stroke-width="${(S * 0.08).toFixed(1)}"/>`);
        break;
      }
      case 'table':
        box(
          pr,
          '#7a5534',
          '#3a2716',
          (w, h) =>
            `<rect x="${f(-w / 2 + 0.3)}" y="${f(-h / 2 + 0.3)}" width="${f(w - 0.6)}" height="${f(h - 0.6)}" fill="none" stroke="#5d3f25" stroke-width="${(S * 0.08).toFixed(1)}"/>`,
        );
        break;
      case 'roundtable':
        shadow(x, y, R);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R)}" fill="#7a5534" stroke="#3a2716" stroke-width="${(S * 0.15).toFixed(1)}"/>`);
        break;
      case 'chair':
        add(
          `<rect x="${f(x - R)}" y="${f(y - R)}" width="${f(2 * R)}" height="${f(2 * R)}" rx="${f(0.2)}" fill="#6b4a2c" stroke="#3a2716" stroke-width="${(S * 0.1).toFixed(1)}"/>`,
        );
        break;
      case 'bench':
        box(pr, '#6b4a2c');
        break;
      case 'bed':
        box(
          pr,
          '#6b4a2c',
          '#3a2716',
          (w, h) =>
            `<rect x="${f(-w / 2 + 0.3)}" y="${f(-h / 2 + 0.3)}" width="${f(w - 0.6)}" height="${f(h - 0.6)}" fill="${pr.tint ?? '#c9b99a'}"/><rect x="${f(-w / 2 + 0.6)}" y="${f(-h / 2 + 0.5)}" width="${f(w - 1.2)}" height="${f(1.3)}" rx="${f(0.3)}" fill="#eee6d6"/>`,
        );
        break;
      case 'barrel':
        shadow(x, y, R);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R)}" fill="#7d5532" stroke="#2e2014" stroke-width="${(S * 0.15).toFixed(1)}"/>`);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R * 0.65)}" fill="none" stroke="#3b2a1a" stroke-width="${(S * 0.1).toFixed(1)}"/>`);
        break;
      case 'crate':
        box(
          pr,
          '#9a7444',
          '#3a2716',
          (w, h) =>
            `<path d="M${f(-w / 2)} ${f(-h / 2)} L${f(w / 2)} ${f(h / 2)} M${f(w / 2)} ${f(-h / 2)} L${f(-w / 2)} ${f(h / 2)}" stroke="#5d4426" stroke-width="${(S * 0.12).toFixed(1)}"/>`,
        );
        break;
      case 'chest':
        box(pr, '#6d4422', '#2b1a0c', (w, h) => `<rect x="${f(-w / 2)}" y="${f(-h * 0.1)}" width="${f(w)}" height="${f(h * 0.2)}" fill="#c9a440"/>`);
        break;
      case 'shelf':
        box(pr, '#5a3c22', '#2b1a0c', (w, h) =>
          Array.from(
            { length: Math.floor(w) },
            (_, k) =>
              `<rect x="${f(-w / 2 + k + 0.1)}" y="${f(-h / 2 + 0.2)}" width="${f(0.7)}" height="${f(h - 0.4)}" fill="${['#7a2e2e', '#2e4a7a', '#3e6a35', '#8a7a3a'][k % 4]}"/>`,
          ).join(''),
        );
        break;
      case 'altar':
        box(
          pr,
          '#a9a297',
          '#4a4640',
          (w) => `<rect x="${f(-w / 2 + 0.6)}" y="${f(-0.4)}" width="${f(w - 1.2)}" height="${f(0.8)}" fill="${pr.tint ?? '#8a2a2a'}"/>`,
        );
        break;
      case 'throne':
        box(
          pr,
          '#8a6a2a',
          '#3a2a10',
          (w, h) => `<rect x="${f(-w / 2 + 0.6)}" y="${f(-h / 2 + 0.6)}" width="${f(w - 1.2)}" height="${f(h - 1.2)}" fill="${pr.tint ?? '#7a2020'}"/>`,
        );
        break;
      case 'brazier':
        shadow(x, y, R);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R)}" fill="#3a3530" stroke="#1d1a17" stroke-width="${(S * 0.15).toFixed(1)}"/>`);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R * 0.7)}" fill="url(#fire)"/>`);
        break;
      case 'campfire':
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          add(`<circle cx="${f(x + Math.cos(a) * R)}" cy="${f(y + Math.sin(a) * R)}" r="${f(0.45)}" fill="url(#stone)"/>`);
        }
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R * 0.75)}" fill="url(#fire)"/>`);
        break;
      case 'torch':
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.6)}" fill="url(#fire)" stroke="#3a2716" stroke-width="${(S * 0.08).toFixed(1)}"/>`);
        break;
      case 'well':
        shadow(x, y, R);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R)}" fill="url(#stone)" stroke="#3b3732" stroke-width="${(S * 0.15).toFixed(1)}"/>`);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R * 0.6)}" fill="#0f1a22"/>`);
        break;
      case 'fountain':
        shadow(x, y, R);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R)}" fill="url(#stone)" stroke="#3b3732" stroke-width="${(S * 0.15).toFixed(1)}"/>`);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R * 0.82)}" fill="url(#water)"/>`);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R * 0.2)}" fill="url(#stone)"/>`);
        break;
      case 'tent': {
        const w = pr.w!;
        const h = pr.h!;
        const tint = pr.tint ?? '#b59a6a';
        add(`<g transform="translate(${f(x)} ${f(y)}) rotate(${pr.rot ?? 0})">`);
        add(`<rect x="${f(-w / 2 + 0.6)}" y="${f(-h / 2 + 0.9)}" width="${f(w)}" height="${f(h)}" fill="#000" opacity="0.3" filter="url(#blur)"/>`);
        add(
          `<polygon points="${f(-w / 2)},${f(-h / 2)} ${f(0)},${f(-h / 2)} ${f(0)},${f(h / 2)} ${f(-w / 2)},${f(h / 2)}" fill="${tint}" stroke="#4a3a22" stroke-width="${(S * 0.15).toFixed(1)}"/>`,
        );
        add(
          `<polygon points="${f(0)},${f(-h / 2)} ${f(w / 2)},${f(-h / 2)} ${f(w / 2)},${f(h / 2)} ${f(0)},${f(h / 2)}" fill="${tint}" opacity="0.8" stroke="#4a3a22" stroke-width="${(S * 0.15).toFixed(1)}"/>`,
        );
        add(`<line x1="0" y1="${f(-h / 2)}" x2="0" y2="${f(h / 2)}" stroke="#4a3a22" stroke-width="${(S * 0.2).toFixed(1)}"/>`);
        add(`<polygon points="${f(-1.5)},${f(h / 2)} 0,${f(h / 2 - 2.5)} ${f(1.5)},${f(h / 2)}" fill="#2a2016"/>`);
        add(`</g>`);
        break;
      }
      case 'cart':
        box(pr, '#7a5a34', '#2b1a0c', (w, h) => `<rect x="${f(-w / 2 - 0.5)}" y="${f(-h / 4)}" width="${f(w + 1)}" height="${f(0.6)}" fill="#2b1a0c"/>`);
        break;
      case 'haystack':
        shadow(x, y, R);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R)}" fill="#c9a94e" stroke="#8a7030" stroke-width="${(S * 0.15).toFixed(1)}"/>`);
        add(`<circle cx="${f(x - R * 0.2)}" cy="${f(y - R * 0.2)}" r="${f(R * 0.5)}" fill="#ddc06a"/>`);
        break;
      case 'sarcophagus':
        box(
          pr,
          '#8f897d',
          '#3b3732',
          (w, h) => `<rect x="${f(-w / 2 + 0.4)}" y="${f(-h / 2 + 0.4)}" width="${f(w - 0.8)}" height="${f(h - 0.8)}" rx="${f(0.6)}" fill="#a49d90"/>`,
        );
        break;
      case 'gravestone':
        box(pr, '#8f897d', '#3b3732');
        break;
      case 'anvil':
        add(
          `<rect x="${f(x - R)}" y="${f(y - R * 0.6)}" width="${f(2 * R)}" height="${f(1.2 * R)}" rx="${f(0.3)}" fill="#3a3d42" stroke="#15171a" stroke-width="${(S * 0.12).toFixed(1)}"/>`,
        );
        break;
      case 'forge':
        box(
          pr,
          '#4a3d33',
          '#1d1712',
          (w, h) => `<rect x="${f(-w / 2 + 0.8)}" y="${f(-h / 2 + 0.8)}" width="${f(w - 1.6)}" height="${f(h - 1.6)}" fill="url(#fire)"/>`,
        );
        break;
      case 'crystal': {
        const tint = pr.tint ?? '#8fd8ff';
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R * 3)}" fill="${tint}" opacity="0.18" filter="url(#blur)"/>`);
        for (let k = 0; k < 4; k++) {
          const a = r() * Math.PI * 2;
          const l = R * (0.6 + r() * 0.5);
          const bx = x + Math.cos(a) * R * 0.3;
          const by = y + Math.sin(a) * R * 0.3;
          add(
            `<polygon points="${f(bx - 0.4)},${f(by)} ${f(bx + Math.cos(a) * l)},${f(by + Math.sin(a) * l)} ${f(bx + 0.4)},${f(by)}" fill="${tint}" stroke="#ffffff" stroke-opacity="0.7" stroke-width="${(S * 0.08).toFixed(1)}"/>`,
          );
        }
        break;
      }
      case 'mushrooms':
        for (let k = 0; k < 7; k++)
          add(
            `<circle cx="${f(x + (r() - 0.5) * R * 1.6)}" cy="${f(y + (r() - 0.5) * R * 1.6)}" r="${f(0.3 + r() * 0.5)}" fill="${pr.tint ?? '#c9a6d8'}" stroke="#3a2a40" stroke-width="${(S * 0.05).toFixed(1)}"/>`,
          );
        break;
      case 'bones':
        for (let k = 0; k < 6; k++) {
          const bx = x + (r() - 0.5) * R * 1.6;
          const by = y + (r() - 0.5) * R * 1.6;
          const a = r() * 180;
          add(
            `<rect x="${f(bx - 0.5)}" y="${f(by - 0.1)}" width="${f(1)}" height="${f(0.2)}" rx="${f(0.1)}" fill="#e3ddc9" transform="rotate(${a.toFixed(0)} ${f(bx)} ${f(by)})"/>`,
          );
        }
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.35)}" fill="#e3ddc9"/>`);
        break;
      case 'circle': {
        const tint = pr.tint ?? '#c9b6ff';
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R)}" fill="none" stroke="${tint}" stroke-width="${(S * 0.25).toFixed(1)}" opacity="0.85"/>`);
        add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(R * 0.8)}" fill="none" stroke="${tint}" stroke-width="${(S * 0.12).toFixed(1)}" opacity="0.7"/>`);
        const star = Array.from({ length: 5 }, (_, j) => {
          const a = -Math.PI / 2 + (j * 4 * Math.PI) / 5;
          return `${f(x + Math.cos(a) * R * 0.8)},${f(y + Math.sin(a) * R * 0.8)}`;
        }).join(' ');
        add(`<polygon points="${star}" fill="none" stroke="${tint}" stroke-width="${(S * 0.12).toFixed(1)}" opacity="0.7"/>`);
        break;
      }
      case 'stall': {
        const tint = pr.tint ?? ['#a33a2a', '#2a5a8a', '#c9a440', '#3e7a3a'][Math.floor(r() * 4)]!;
        box(pr, '#7a5534', '#3a2716', (w, h) =>
          Array.from(
            { length: 4 },
            (_, k) => `<rect x="${f(-w / 2 + (k * w) / 4)}" y="${f(-h / 2)}" width="${f(w / 8)}" height="${f(h)}" fill="${tint}" opacity="0.85"/>`,
          ).join(''),
        );
        break;
      }
      case 'boat':
        add(`<g transform="translate(${f(x)} ${f(y)}) rotate(${pr.rot ?? 0})">`);
        add(
          `<path d="M0 ${f(-pr.h! / 2)} Q${f(pr.w! / 2)} ${f(-pr.h! / 4)} ${f(pr.w! / 2)} ${f(pr.h! / 2)} L${f(-pr.w! / 2)} ${f(pr.h! / 2)} Q${f(-pr.w! / 2)} ${f(-pr.h! / 4)} 0 ${f(-pr.h! / 2)}Z" fill="#7a5534" stroke="#2b1a0c" stroke-width="${(S * 0.2).toFixed(1)}"/>`,
        );
        for (let k = 1; k < 4; k++)
          add(
            `<line x1="${f(-pr.w! / 2 + 0.5)}" y1="${f(-pr.h! / 2 + (k * pr.h!) / 4)}" x2="${f(pr.w! / 2 - 0.5)}" y2="${f(-pr.h! / 2 + (k * pr.h!) / 4)}" stroke="#4a321c" stroke-width="${(S * 0.25).toFixed(1)}"/>`,
          );
        add(`</g>`);
        break;
      case 'rug':
        add(`<g transform="translate(${f(x)} ${f(y)}) rotate(${pr.rot ?? 0})">`);
        add(
          `<rect x="${f(-pr.w! / 2)}" y="${f(-pr.h! / 2)}" width="${f(pr.w!)}" height="${f(pr.h!)}" fill="${pr.tint ?? '#7a2a2a'}" stroke="#c9a440" stroke-width="${(S * 0.2).toFixed(1)}"/>`,
        );
        add(
          `<rect x="${f(-pr.w! / 2 + 0.8)}" y="${f(-pr.h! / 2 + 0.8)}" width="${f(pr.w! - 1.6)}" height="${f(pr.h! - 1.6)}" fill="none" stroke="#c9a440" stroke-width="${(S * 0.08).toFixed(1)}"/>`,
        );
        add(`</g>`);
        break;
      case 'hoard':
        for (let k = 0; k < 220; k++) {
          const a = r() * Math.PI * 2;
          const d = R * Math.sqrt(r());
          add(
            `<circle cx="${f(x + Math.cos(a) * d)}" cy="${f(y + Math.sin(a) * d)}" r="${f(0.3 + r() * 0.3)}" fill="${r() < 0.85 ? '#e0b83a' : r() < 0.5 ? '#d04040' : '#40a0d0'}" stroke="#7a5a10" stroke-width="${(S * 0.04).toFixed(1)}"/>`,
          );
        }
        break;
      case 'web':
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          add(
            `<line x1="${f(x)}" y1="${f(y)}" x2="${f(x + Math.cos(a) * R)}" y2="${f(y + Math.sin(a) * R)}" stroke="#e8e8e8" stroke-opacity="0.6" stroke-width="${(S * 0.06).toFixed(1)}"/>`,
          );
        }
        for (let k = 1; k <= 4; k++)
          add(
            `<circle cx="${f(x)}" cy="${f(y)}" r="${f((R * k) / 4)}" fill="none" stroke="#e8e8e8" stroke-opacity="0.5" stroke-width="${(S * 0.05).toFixed(1)}"/>`,
          );
        break;
      case 'cage':
        box(pr, 'none', '#2a2a2e', (w, h) =>
          Array.from(
            { length: Math.floor(w) },
            (_, k) =>
              `<line x1="${f(-w / 2 + k + 0.5)}" y1="${f(-h / 2)}" x2="${f(-w / 2 + k + 0.5)}" y2="${f(h / 2)}" stroke="#2a2a2e" stroke-width="${(S * 0.12).toFixed(1)}"/>`,
          ).join(''),
        );
        break;
      case 'ladder':
        box(pr, 'none', '#5a3c22', (w, h) =>
          Array.from(
            { length: Math.floor(h) },
            (_, k) =>
              `<line x1="${f(-w / 2)}" y1="${f(-h / 2 + k + 0.5)}" x2="${f(w / 2)}" y2="${f(-h / 2 + k + 0.5)}" stroke="#7a5534" stroke-width="${(S * 0.2).toFixed(1)}"/>`,
          ).join(''),
        );
        break;
    }
  }
  add(`</svg>`);
  return out.join('\n');
}

/* Doors: planks across each run of door cells. Open doors are drawn swung against the jamb. */
function doors(p: Plan, S: number): string {
  const out: string[] = [];
  const seen = new Uint8Array(p.w * p.h);
  const isDoor = (x: number, y: number) => x >= 0 && y >= 0 && x < p.w && y < p.h && (p.terrain[y * p.w + x] === '+' || p.terrain[y * p.w + x] === '/');
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      if (seen[y * p.w + x] || !isDoor(x, y)) continue;
      let x1 = x;
      while (isDoor(x1 + 1, y)) x1++;
      let y1 = y;
      while (isDoor(x, y1 + 1)) y1++;
      for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) seen[yy * p.w + xx] = 1;
      const open = p.terrain[y * p.w + x] === '/';
      const w = (x1 - x + 1) * S;
      const h = (y1 - y + 1) * S;
      const X = x * S;
      const Y = y * S;
      if (!open) {
        out.push(`<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="#6b4626" stroke="#2b1a0c" stroke-width="${(S * 0.18).toFixed(1)}"/>`);
        const across = w >= h;
        const n = Math.max(2, Math.round((across ? w : h) / S));
        for (let k = 1; k < n; k++)
          out.push(
            across
              ? `<line x1="${X + (k * w) / n}" y1="${Y}" x2="${X + (k * w) / n}" y2="${Y + h}" stroke="#3b2614" stroke-width="${(S * 0.08).toFixed(1)}"/>`
              : `<line x1="${X}" y1="${Y + (k * h) / n}" x2="${X + w}" y2="${Y + (k * h) / n}" stroke="#3b2614" stroke-width="${(S * 0.08).toFixed(1)}"/>`,
          );
      } else {
        /* The threshold, and the leaf swung open against one side. */
        out.push(`<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="#5a4a38" opacity="0.6"/>`);
        if (w >= h)
          out.push(
            `<rect x="${X}" y="${Y + h}" width="${S * 0.5}" height="${w * 0.9}" fill="#6b4626" stroke="#2b1a0c" stroke-width="${(S * 0.12).toFixed(1)}"/>`,
          );
        else
          out.push(
            `<rect x="${X + w}" y="${Y}" width="${h * 0.9}" height="${S * 0.5}" fill="#6b4626" stroke="#2b1a0c" stroke-width="${(S * 0.12).toFixed(1)}"/>`,
          );
      }
    }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.w * S}" height="${p.h * S}">${out.join('')}</svg>`;
}

/* A warm glow about each light: brighter on darker maps. */
function glow(p: Plan, S: number): string {
  const k = p.lightLevel === 'dark' ? 0.55 : p.lightLevel === 'dim' ? 0.4 : 0.22;
  const out = p.lights
    .filter((l) => l.lit !== false)
    .map((l) => {
      const R = (l.brightFt + l.dimFt * 0.5) * S;
      return `<circle cx="${(l.pos.x * S).toFixed(0)}" cy="${(l.pos.y * S).toFixed(0)}" r="${R.toFixed(0)}" fill="url(#g)"/>`;
    });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.w * S}" height="${p.h * S}"><defs><radialGradient id="g"><stop offset="0" stop-color="#ffc870" stop-opacity="${k}"/><stop offset="0.5" stop-color="#ffb050" stop-opacity="${k * 0.45}"/><stop offset="1" stop-color="#ff9a40" stop-opacity="0"/></radialGradient></defs>${out.join('')}</svg>`;
}

/** The picture of a plan, as an image pipeline. */
export async function picture(p: Plan) {
  const S = pxPerFt(p.w, p.h);
  const raw = ground(p, S);
  const layers = [doors(p, S), props(p, S), glow(p, S)].map((svg) => ({ input: Buffer.from(svg), top: 0, left: 0 }));
  const base = await sharp(raw, { raw: { width: p.w * S, height: p.h * S, channels: 3 } })
    .png()
    .toBuffer();
  return sharp(base, { limitInputPixels: false }).composite(layers);
}

const TERRAIN_RGB: Record<string, RGB> = {
  '.': [200, 200, 190],
  '#': [30, 30, 30],
  ',': [150, 170, 90],
  '~': [90, 150, 210],
  '+': [160, 80, 30],
  '/': [230, 150, 80],
  o: [200, 60, 60],
  '^': [255, 140, 0],
};

/** What the engine plays, one colour per terrain code, low ground darker, medium in between, 4 px to a foot. */
async function terrainPicture(p: Plan) {
  const S = 4;
  const buf = Buffer.alloc(p.w * S * p.h * S * 3);
  for (let y = 0; y < p.h * S; y++)
    for (let x = 0; x < p.w * S; x++) {
      const i = Math.floor(y / S) * p.w + Math.floor(x / S);
      const lev = p.heights ? (RANK[p.heights[i]!] ?? 1) : 1;
      const c = mul(TERRAIN_RGB[p.terrain[i]!] ?? [255, 0, 255], lev < 0 ? 0.78 : lev === 2 ? 1 : lev === 1 ? 0.78 : 0.55);
      const o = (y * p.w * S + x) * 3;
      ((buf[o] = c[0]), (buf[o + 1] = c[1]), (buf[o + 2] = c[2]));
    }
  const lights = p.lights.map((l) => `<circle cx="${l.pos.x * S}" cy="${l.pos.y * S}" r="${S * 1.5}" fill="#ff0" stroke="#000"/>`).join('');
  return sharp(buf, { raw: { width: p.w * S, height: p.h * S, channels: 3 } }).composite([
    { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${p.w * S}" height="${p.h * S}">${lights}</svg>`), top: 0, left: 0 },
  ]);
}

/** A small copy for lists (the client's thumbUrl asks for it). */
export async function thumb(img: Buffer, file: string) {
  await sharp(img, { limitInputPixels: false }).resize({ width: 480, height: 480, fit: 'inside' }).webp({ quality: 72 }).toFile(file);
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k: string) => {
    const i = args.indexOf(k);
    if (i < 0) return undefined;
    const v = args[i + 1]!;
    args.splice(i, 2);
    return v;
  };
  const png = opt('--png');
  const terrain = opt('--terrain');
  const ids = args;
  for (const m of LIBRARY_PLANS) {
    if (ids.length && !ids.includes(m.id)) continue;
    const t0 = Date.now();
    const p = m.plan();
    if (terrain) {
      mkdirSync(terrain, { recursive: true });
      await (await terrainPicture(p)).png().toFile(`${terrain}/${m.id}-terrain.png`);
    }
    if (png) {
      mkdirSync(png, { recursive: true });
      const img = await picture(p);
      const big = await img.png().toBuffer();
      await sharp(big, { limitInputPixels: false })
        .resize({ width: Math.min(1600, p.w * pxPerFt(p.w, p.h)), height: Math.min(1600, p.h * pxPerFt(p.w, p.h)), fit: 'inside' })
        .png()
        .toFile(`${png}/${m.id}.png`);
    }
    if (!png && !terrain) {
      const img = await picture(p);
      const big = await img.png().toBuffer();
      await sharp(big, { limitInputPixels: false }).webp({ quality: 78 }).toFile(`${OUT}map-${m.id}.webp`);
      await thumb(big, `${OUT}map-${m.id}.thumb.webp`);
    }
    const cut = pockets(p, 20).slice(0, 5);
    console.log(
      `${m.id}: ${p.w} x ${p.h} ft, ${p.lights.length} lights, ${(reachable(p) * 100).toFixed(1)}% reachable${cut.length ? `; cut off: ${cut.map((c) => `${c.size} ft² at ${c.x},${c.y}`).join(', ')}` : ''} (${Date.now() - t0} ms)`,
    );
    if (p.w !== m.width || p.h !== m.height) console.log(`  ${m.id}: says ${m.width} x ${m.height} but the plan is ${p.w} x ${p.h}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();
