/*
 * Universal VTT maps (.dd2vtt, .df2vtt, .uvtt: Dungeondraft, Dungeon Fog,
 * Dungeon Alchemist and others) read as a Graywatch map file. Their walls
 * are lines in grid squares, drawn here into the feet they cross: a wall
 * a foot thick, closed around corners so neither sight nor a step slips
 * through diagonally. Doors (portals) are drawn last, over the walls, shut
 * or open as the file has them. Lights become the map's lights and the
 * picture goes with the map as it is: it covers the grid exactly.
 */

import { MAP_LIMITS } from './grid';
import { MAP_FILE_FORMAT, MAP_FILE_VERSION, MapFileError, rleEncode, type MapFile } from './mapfile';
import type { LightLevel } from './types';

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
  /* Every foot a line from a to b crosses, with the corner foot filled where it steps diagonally. */
  const line = (a: Pt, b: Pt, code: string) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 4));
    let [px, py] = [-1, -1];
    for (let i = 0; i <= steps; i++) {
      const [fx, fy] = [a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps];
      if (fx < 0 || fy < 0 || fx > W || fy > H) {
        px = -1;
        continue;
      }
      const [cx, cy] = [cell(fx, W), cell(fy, H)];
      if (px >= 0 && cx !== px && cy !== py) t[py * W + cx] = code;
      t[cy * W + cx] = code;
      [px, py] = [cx, cy];
    }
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
  if (Array.isArray(x.portals))
    for (const p of x.portals as Record<string, unknown>[]) {
      const b = Array.isArray(p?.bounds) ? (p.bounds as unknown[]).map(pt) : [];
      if (b.length < 2 || !b[0] || !b[1]) continue;
      /* Its ends pulled in a hair: a door from 5 to 10 ft fills feet 5 to 9, and the wall goes on from 10. */
      const len = Math.hypot(b[1].x - b[0].x, b[1].y - b[0].y);
      const k = len > 0.1 ? 0.01 / len : 0;
      const [dx, dy] = [(b[1].x - b[0].x) * k, (b[1].y - b[0].y) * k];
      line({ x: b[0].x + dx, y: b[0].y + dy }, { x: b[1].x - dx, y: b[1].y - dy }, p.closed === false ? '/' : '+');
    }

  const lights: MapFile['lights'] = [];
  if (Array.isArray(x.lights))
    for (const l of (x.lights as Record<string, unknown>[]).slice(0, 200)) {
      const at = pt(l?.position);
      /* Its range is in squares: to the nearest 5 ft, at most 120. */
      const reach = Math.min(120, Math.round(num(l?.range)) * 5);
      if (!at || !(reach >= 5) || at.x < 0 || at.y < 0 || at.x >= W || at.y >= H) continue;
      const bright = Math.round(reach / 10) * 5;
      lights.push({ pos: { x: cell(at.x, W), y: cell(at.y, H) }, name: 'Light', brightFt: bright, dimFt: reach - bright, lit: true });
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
