/*
 * Map files: a map as a GM downloads it and adds it to another campaign.
 * Its terrain and heights travel run-length encoded; what the GM changed
 * in play (heights, doors, the light, placed lights) comes back as the
 * intents that made it, so a map from a file is an ordinary scene.
 */

import { doorOpen, doorsOf, HEIGHT_CODE, mapFromRows, MAP_LIMITS, TERRAIN } from './grid';
import type { GridMap, Height, LightLevel, MapLight, SceneIntent, SceneState } from './types';

export const MAP_FILE_FORMAT = 'graywatch-map';

export interface MapFile {
  format: typeof MAP_FILE_FORMAT;
  version: 1;
  exported: string;
  engineVersion: string;
  name: string;
  widthFt: number;
  heightFt: number;
  /** One terrain code per foot, row by row, run-length encoded (rleEncode). */
  terrain: string;
  /** One height per foot (L low, M medium, H high), run-length encoded; null: flat. */
  heights: string | null;
  /** Doors by key: true open, false shut; only those the map does not draw that way. */
  doors: Record<string, boolean>;
  light: LightLevel;
  lights: Omit<MapLight, 'id' | 'kind'>[];
  /** The picture: `builtin/<file>`, or the image itself. Missing: none. */
  picture?: { builtin: string } | { mime: string; data: string } | null;
}

const RUN = /(\d*)(\D)/g;

/** Runs of a repeated character as <count><char>; a count of 1 is left out. Characters must not be digits. */
export function rleEncode(s: string): string {
  let out = '';
  for (let i = 0; i < s.length;) {
    let j = i + 1;
    while (j < s.length && s[j] === s[i]) j++;
    out += (j - i > 1 ? String(j - i) : '') + s[i];
    i = j;
  }
  return out;
}

/** The string rleEncode encoded, or null if it is not one or would pass `max` characters. */
export function rleDecode(s: unknown, max: number): string | null {
  if (typeof s !== 'string') return null;
  const parts: string[] = [];
  let length = 0;
  let used = 0;
  for (const m of s.matchAll(RUN)) {
    if (m.index !== used) return null;
    used += m[0].length;
    const n = m[1] ? Number(m[1]) : 1;
    if (!Number.isSafeInteger(n) || n < 1 || (length += n) > max) return null;
    parts.push(m[2]!.repeat(n));
  }
  return used === s.length ? parts.join('') : null;
}

const TO_LETTER: Record<string, string> = { [HEIGHT_CODE.low]: 'L', [HEIGHT_CODE.medium]: 'M', [HEIGHT_CODE.high]: 'H' };
const FROM_LETTER: Record<string, Height> = { L: 'low', M: 'medium', H: 'high' };

/**
 * Rectangles that paint `heights` (one letter per foot) over a map that is
 * all high: runs along each row, merged down while the rows below repeat them.
 */
export function heightRects(heights: string, width: number, height: number): { from: { x: number; y: number }; to: { x: number; y: number }; level: Height }[] {
  const done = new Uint8Array(heights.length);
  const out: { from: { x: number; y: number }; to: { x: number; y: number }; level: Height }[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = heights[y * width + x]!;
      if (c === 'H' || done[y * width + x]) continue;
      let x1 = x;
      while (x1 + 1 < width && heights[y * width + x1 + 1] === c && !done[y * width + x1 + 1]) x1++;
      let y1 = y;
      const rowMatches = (r: number) => {
        for (let k = x; k <= x1; k++) if (heights[r * width + k] !== c || done[r * width + k]) return false;
        return true;
      };
      while (y1 + 1 < height && rowMatches(y1 + 1)) y1++;
      for (let r = y; r <= y1; r++) for (let k = x; k <= x1; k++) done[r * width + k] = 1;
      out.push({ from: { x, y }, to: { x: x1, y: y1 }, level: FROM_LETTER[c]! });
    }
  /* A map with heights that are all high still has heights. */
  if (!out.length) out.push({ from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, level: 'high' });
  return out;
}

/** A scene's map as a file (without its picture, which the server adds). */
export function mapFileOf(scene: SceneState, map: GridMap, engineVersion: string): MapFile {
  const doors: Record<string, boolean> = {};
  const drawn = doorsOf(map);
  for (const [key, open] of Object.entries(scene.doors ?? {})) {
    const d = drawn.find((x) => x.key === key);
    if (d && doorOpen(map, d) !== open) doors[key] = open;
  }
  return {
    format: MAP_FILE_FORMAT,
    version: 1,
    exported: new Date().toISOString(),
    engineVersion,
    name: scene.name,
    widthFt: map.width,
    heightFt: map.height,
    terrain: rleEncode(map.terrain),
    heights: scene.heights
      ? rleEncode(
          scene.heights
            .split('')
            .map((c) => TO_LETTER[c] ?? 'H')
            .join(''),
        )
      : null,
    doors,
    light: scene.light ?? 'bright',
    lights: (scene.objects ?? []).filter((o) => o.kind === 'light').map(({ pos, name, brightFt, dimFt, lit }) => ({ pos, name, brightFt, dimFt, lit })),
  };
}

export class MapFileError extends Error {}

/**
 * Reads a map file's map: its size and terrain, and the intents that put
 * back its heights, doors, light and lights once the scene is open.
 * Throws MapFileError when it is not one that can be played.
 */
export function readMapFile(f: unknown): { name: string; map: Omit<GridMap, 'id'>; steps: SceneIntent[] } {
  const bad = (m: string): never => {
    throw new MapFileError(m);
  };
  if (!f || typeof f !== 'object') bad('that is not a Graywatch map file');
  const x = f as Record<string, unknown>;
  if (x.format !== MAP_FILE_FORMAT) bad('that is not a Graywatch map file');
  if (x.version !== 1) bad('that map file was made by a newer Graywatch');
  if (x.rows !== undefined) return readRows(x, bad);
  const ft = (v: unknown, what: string) =>
    Number.isInteger(v) && (v as number) >= 5 && (v as number) <= MAP_LIMITS.maxFt ? (v as number) : bad(`its ${what} is not 5 to ${MAP_LIMITS.maxFt} ft`);
  const width = ft(x.widthFt, 'width');
  const height = ft(x.heightFt, 'height');
  const terrain = rleDecode(x.terrain, width * height);
  if (terrain === null || terrain.length !== width * height) bad('its terrain is not readable');
  for (const c of new Set(terrain)) if (!TERRAIN[c!]) bad(`its terrain has an unknown code "${c}"`);
  const map = { width, height, terrain: terrain! };
  const steps: SceneIntent[] = [];
  if (x.heights !== null && x.heights !== undefined) {
    const h = rleDecode(x.heights, width * height);
    if (h === null || h.length !== width * height || /[^LMH]/.test(h)) bad('its heights are not readable');
    for (const r of heightRects(h!, width, height)) steps.push({ type: 'scene.height', ...r });
  }
  const drawn = doorsOf({ id: '', ...map });
  if (x.doors && typeof x.doors === 'object')
    for (const [key, open] of Object.entries(x.doors as Record<string, unknown>)) {
      const d = drawn.find((dd) => dd.key === key);
      if (d && typeof open === 'boolean' && doorOpen({ id: '', ...map }, d) !== open) steps.push({ type: 'scene.door', door: key, open });
    }
  if (x.light === 'dim' || x.light === 'dark') steps.push({ type: 'scene.light', level: x.light });
  if (Array.isArray(x.lights)) {
    /* A new scene numbers its objects ob1, ob2, …: a light put out is put out again by that id. */
    let n = 0;
    for (const l of x.lights.slice(0, 200) as Record<string, unknown>[]) {
      if (!l || typeof l !== 'object') continue;
      const pos = l.pos as { x: number; y: number };
      steps.push({
        type: 'object.add',
        kind: 'light',
        pos,
        name: String(l.name ?? 'Light').slice(0, 40),
        brightFt: l.brightFt as number,
        dimFt: l.dimFt as number,
      });
      n++;
      if (l.lit === false) steps.push({ type: 'object.set', id: `ob${n}`, lit: false });
    }
  }
  const name = typeof x.name === 'string' ? x.name.trim().slice(0, 80) : '';
  return { name, map, steps };
}

/**
 * The authoring form (docs: /map-format.html): one character per 5 ft
 * square in `rows`, and optionally one height letter per square in
 * `heightRows`. Easy to write by hand or have an AI write; checked here
 * line by line so a mistake says where it is.
 */
function readRows(x: Record<string, unknown>, bad: (m: string) => never): { name: string; map: Omit<GridMap, 'id'>; steps: SceneIntent[] } {
  const max = MAP_LIMITS.maxFt / 5;
  const grid = (v: unknown, what: string, ok: (c: string) => boolean, list: string): string[] => {
    if (!Array.isArray(v) || v.length === 0) bad(`${what} must be a list of text rows`);
    const rows = v as unknown[];
    if (rows.length > max) bad(`${what} has ${rows.length} rows: at most ${max} (${MAP_LIMITS.maxFt} ft)`);
    const w = typeof rows[0] === 'string' ? rows[0].length : 0;
    if (w < 1 || w > max) bad(`${what} row 1 has ${w} squares: 1 to ${max}`);
    rows.forEach((r, i) => {
      if (typeof r !== 'string') bad(`${what} row ${i + 1} is not text`);
      if ((r as string).length !== w) bad(`${what} row ${i + 1} has ${(r as string).length} squares, expected ${w} like row 1`);
      const c = [...(r as string)].findIndex((ch) => !ok(ch));
      if (c >= 0) bad(`${what} row ${i + 1}, square ${c + 1}: "${(r as string)[c]}" is not one of ${list}`);
    });
    return rows as string[];
  };
  const rows = grid(x.rows, 'rows', (c) => !!TERRAIN[c] && !/\d/.test(c), Object.keys(TERRAIN).join(' '));
  const map = mapFromRows(rows, { scale: 5 });
  const steps: SceneIntent[] = [];
  if (x.heightRows !== undefined && x.heightRows !== null) {
    const h = grid(x.heightRows, 'heightRows', (c) => c === 'L' || c === 'M' || c === 'H', 'L M H');
    if (h.length !== rows.length || h[0]!.length !== rows[0]!.length) bad(`heightRows must be ${rows[0]!.length} × ${rows.length} like rows`);
    const feet = mapFromRows(h, { scale: 5 }).terrain;
    for (const r of heightRects(feet, map.width, map.height)) steps.push({ type: 'scene.height', ...r });
  }
  if (x.light === 'dim' || x.light === 'dark') steps.push({ type: 'scene.light', level: x.light });
  const name = typeof x.name === 'string' ? x.name.trim().slice(0, 80) : '';
  return { name, map: { width: map.width, height: map.height, terrain: map.terrain }, steps };
}
