/*
 * Universal VTT maps (.dd2vtt, .df2vtt, .uvtt: Dungeondraft, Dungeon Fog,
 * Dungeon Alchemist and others) read as a Graywatch map file. Their walls
 * are lines in grid squares, drawn here into the feet they cross: a wall
 * a foot thick, closed around corners so neither sight nor a step slips
 * through diagonally. Portals are drawn last, over the walls: a shut one is
 * a shut door, an open one a window (a way for light and sight, not for
 * feet). Lights become the map's lights and the
 * picture goes with the map as it is: it covers the grid exactly.
 */

import { MAP_LIMITS } from './grid';
import { MAP_FILE_FORMAT, MAP_FILE_VERSION, MapFileError, rleEncode, type MapFile } from './mapfile';
import { MAX_OBJECTS, type LightLevel } from './types';

type Pt = { x: number; y: number };

/** True when `f` looks like a Universal VTT map rather than a Graywatch one. */
export function isUvtt(f: unknown): boolean {
  const r = (f as { resolution?: { map_size?: unknown } } | null)?.resolution;
  return !!r && typeof r === 'object' && !!r.map_size && typeof r.map_size === 'object';
}

const MIME: [string, string][] = [
  ['iVBOR', 'image/png'],
  ['/9j/', 'image/jpeg'],
  ['UklGR', 'image/webp'],
  ['R0lGOD', 'image/gif'],
];

/** A light's colour (Godot's ARGB or plain RGB hex) as how light it is, 0 to 1; undefined when unreadable. */
function lightness(hex: unknown): number | undefined {
  if (typeof hex !== 'string' || !/^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return undefined;
  const h = hex.replace('#', '');
  const rgb = h.length === 8 ? h.slice(2) : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(rgb.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/**
 * A Universal VTT map as a Graywatch map file, its picture in it. `name`
 * names it (the file has none). Throws MapFileError when it cannot be read
 * or is too big to play.
 */
export function uvttToMapFile(f: unknown, name: string): MapFile {
  const bad = (m: string): never => {
    throw new MapFileError(m);
  };
  if (!isUvtt(f)) bad('that is not a Universal VTT map');
  const x = f as Record<string, unknown>;
  const res = x.resolution as { map_origin?: Partial<Pt>; map_size: Partial<Pt> };
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const cols = Math.round(num(res.map_size.x));
  const rows = Math.round(num(res.map_size.y));
  if (!(cols >= 1 && rows >= 1)) bad('its grid size is not readable');
  const max = MAP_LIMITS.maxFt / 5;
  if (cols > max || rows > max) bad(`it is ${cols} × ${rows} squares: a map is at most ${max} × ${max}`);
  const ox = num(res.map_origin?.x) || 0;
  const oy = num(res.map_origin?.y) || 0;
  const W = cols * 5;
  const H = rows * 5;
  const t = new Array<string>(W * H).fill('.');

  const pt = (p: unknown): Pt | null => {
    const q = p as Partial<Pt> | null;
    const [px, py] = [num(q?.x), num(q?.y)];
    return Number.isNaN(px) || Number.isNaN(py) ? null : { x: (px - ox) * 5, y: (py - oy) * 5 };
  };
  const cell = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  /* Every foot a line from a to b crosses (as indexes into the terrain), with the corner foot taken where it steps diagonally. */
  const feetOf = (a: Pt, b: Pt): number[] => {
    const out: number[] = [];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 4));
    let [px, py] = [-1, -1];
    for (let i = 0; i <= steps; i++) {
      const [fx, fy] = [a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps];
      if (fx < 0 || fy < 0 || fx > W || fy > H) {
        px = -1;
        continue;
      }
      const [cx, cy] = [cell(fx, W), cell(fy, H)];
      if (cx === px && cy === py) continue;
      if (px >= 0 && cx !== px && cy !== py) out.push(py * W + cx);
      out.push(cy * W + cx);
      [px, py] = [cx, cy];
    }
    return out;
  };
  const line = (a: Pt, b: Pt, code: string) => {
    for (const j of feetOf(a, b)) t[j] = code;
  };
  const polylines = (v: unknown, code: string) => {
    if (!Array.isArray(v)) return;
    for (const l of v) {
      if (!Array.isArray(l)) continue;
      const pts = l.map(pt);
      for (let i = 1; i < pts.length; i++) if (pts[i - 1] && pts[i]) line(pts[i - 1]!, pts[i]!, code);
    }
  };
  polylines(x.line_of_sight, '#');
  polylines(x.objects_line_of_sight, '#');
  /* An object drawn as a closed outline (a pillar, a statue) is solid: no one stands inside it. */
  if (Array.isArray(x.objects_line_of_sight))
    for (const l of x.objects_line_of_sight) {
      const pts = Array.isArray(l) ? l.map(pt) : [];
      if (pts.length < 4 || pts.some((q) => !q)) continue;
      const ring = pts as Pt[];
      const [a, z] = [ring[0]!, ring[ring.length - 1]!];
      if (Math.hypot(a.x - z.x, a.y - z.y) > 0.5) continue;
      const xs = ring.map((q) => q.x);
      const ys = ring.map((q) => q.y);
      for (let cy = cell(Math.min(...ys), H); cy <= cell(Math.max(...ys), H); cy++)
        for (let cx = cell(Math.min(...xs), W); cx <= cell(Math.max(...xs), W); cx++) {
          const [px, py] = [cx + 0.5, cy + 0.5];
          let inside = false;
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [qi, qj] = [ring[i]!, ring[j]!];
            if (qi.y > py !== qj.y > py && px < ((qj.x - qi.x) * (py - qi.y)) / (qj.y - qi.y) + qi.x) inside = !inside;
          }
          if (inside) t[cy * W + cx] = '#';
        }
    }
  /*
   * Doors. Touching door feet make one door here, so each portal is kept a
   * door of its own: where it would touch another (doors meeting at a
   * corner), that foot is wall instead. Leaves side by side along one wall
   * stay together: a double door.
   */
  const doorAt = new Int32Array(W * H).fill(-1);
  const leaves: { code: string; along: string }[] = [];
  if (Array.isArray(x.portals))
    for (const p of x.portals as Record<string, unknown>[]) {
      const b = Array.isArray(p?.bounds) ? (p.bounds as unknown[]).map(pt) : [];
      if (b.length < 2 || !b[0] || !b[1]) continue;
      /* Its ends pulled in a hair: a door from 5 to 10 ft fills feet 5 to 9, and the wall goes on from 10. */
      const [ddx, ddy] = [b[1].x - b[0].x, b[1].y - b[0].y];
      const len = Math.hypot(ddx, ddy);
      const k = len > 0.1 ? 0.01 / len : 0;
      const feet = feetOf({ x: b[0].x + ddx * k, y: b[0].y + ddy * k }, { x: b[1].x - ddx * k, y: b[1].y - ddy * k });
      /* An open portal is a window (Dungeondraft writes its windows so): no way through, but light and sight pass. */
      if (p.closed === false) {
        for (const j of feet) if (doorAt[j]! < 0) t[j] = 'o';
        continue;
      }
      const code = '+';
      /* Which wall line it stands in: a row across, a column down, or none (aslant). */
      const along =
        Math.abs(ddy) * 4 < Math.abs(ddx) ? `row ${cell(b[0].y, H)}` : Math.abs(ddx) * 4 < Math.abs(ddy) ? `col ${cell(b[0].x, W)}` : `slant ${leaves.length}`;
      const n = leaves.push({ code, along }) - 1;
      const mate = (j: number) => {
        const o = doorAt[j]!;
        return o < 0 || o === n || (leaves[o]!.code === code && leaves[o]!.along === along);
      };
      for (const j of feet) {
        const cx = j % W;
        const near = [j, cx > 0 ? j - 1 : -1, cx < W - 1 ? j + 1 : -1, j - W, j + W].filter((q) => q >= 0 && q < W * H);
        if (near.every(mate)) {
          t[j] = code;
          if (doorAt[j]! < 0) doorAt[j] = n;
        } else if (doorAt[j]! < 0) t[j] = '#';
      }
    }

  /*
   * Where a light stands: its own foot, or, where that is wall or a door (a
   * torch hung on a wall, as Dungeondraft places them), the nearest open foot
   * within 3 ft, on the side its exact place leans to. A light inside a wall
   * would shine only through chinks, in thin beams.
   */
  const openFootNear = (at: Pt): Pt => {
    const [cx, cy] = [cell(at.x, W), cell(at.y, H)];
    const shut = (x: number, y: number) => '#+'.includes(t[y * W + x]!);
    if (!shut(cx, cy)) return { x: cx, y: cy };
    let best: Pt | null = null;
    let bestD = Infinity;
    for (let y = Math.max(0, cy - 3); y <= Math.min(H - 1, cy + 3); y++)
      for (let x = Math.max(0, cx - 3); x <= Math.min(W - 1, cx + 3); x++) {
        if (shut(x, y)) continue;
        const d = (x + 0.5 - at.x) ** 2 + (y + 0.5 - at.y) ** 2;
        if (d < bestD) [best, bestD] = [{ x, y }, d];
      }
    return best ?? { x: cx, y: cy };
  };
  const lights: MapFile['lights'] = [];
  if (Array.isArray(x.lights))
    for (const l of (x.lights as Record<string, unknown>[]).slice(0, MAX_OBJECTS)) {
      const at = pt(l?.position);
      /* Its range is in squares: to the nearest 5 ft, at most 120. */
      const reach = Math.min(120, Math.round(num(l?.range)) * 5);
      if (!at || !(reach >= 5) || at.x < 0 || at.y < 0 || at.x >= W || at.y >= H) continue;
      const bright = Math.round(reach / 10) * 5;
      lights.push({ pos: openFootNear(at), name: 'Light', brightFt: bright, dimFt: reach - bright, lit: true });
    }

  /* The map's own light, from its ambient light where it has one. */
  let light: LightLevel = 'bright';
  const env = x.environment as { ambient_light?: unknown } | undefined;
  const amb = lightness(env?.ambient_light);
  if (amb !== undefined) light = amb < 0.25 ? 'dark' : amb < 0.6 ? 'dim' : 'bright';

  let picture: MapFile['picture'] = null;
  if (typeof x.image === 'string' && x.image) {
    const data = x.image.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
    const mime = MIME.find(([head]) => data.startsWith(head))?.[1];
    if (mime) picture = { mime, data };
  }

  return {
    format: MAP_FILE_FORMAT,
    version: MAP_FILE_VERSION,
    exported: new Date().toISOString(),
    engineVersion: 'uvtt',
    name: name.trim().slice(0, 80),
    widthFt: W,
    heightFt: H,
    terrain: rleEncode(t.join('')),
    heights: null,
    doors: {},
    light,
    lights,
    picture,
  };
}
