/*
 * Map files: a map as a GM downloads it and adds it to another campaign.
 * Its terrain and heights travel run-length encoded; what the GM changed
 * in play (heights, doors, the light, placed lights) comes back as the
 * intents that made it, so a map from a file is an ordinary scene.
 */

import { areaEffect } from './areas';
import { doorOpen, doorsOf, HEIGHT_CODE, mapFromRows, MAP_LIMITS, TERRAIN } from './grid';
import { isShape } from './carry';
import {
  IMAGE_LIMITS,
  TILE_FT,
  PROP_ART,
  LABEL_LIMITS,
  MAX_OBJECTS,
  type GridMap,
  type MapImage,
  type PieceLight,
  type MapLabel,
  type Height,
  type LightLevel,
  type MapLight,
  type SceneIntent,
  type SceneState,
} from './types';

export const MAP_FILE_FORMAT = 'graywatch-map';
/** 2: heights in three levels (L low, M middle, H high, R ramp). 1: from before, when H was the ground (today's middle) and M a ramp. */
export const MAP_FILE_VERSION = 2;

export interface MapFile {
  format: typeof MAP_FILE_FORMAT;
  version: 1 | 2;
  exported: string;
  engineVersion: string;
  name: string;
  widthFt: number;
  heightFt: number;
  /** One terrain code per foot, row by row, run-length encoded (rleEncode). */
  terrain: string;
  /** One height per foot (L low, M middle, H high, R ramp; in version 1 files, H middle and M ramp), run-length encoded; null: flat. */
  heights: string | null;
  /** Doors by key: true open, false shut; only those the map does not draw that way. */
  doors: Record<string, boolean>;
  light: LightLevel;
  lights: Omit<MapLight, 'id' | 'kind'>[];
  /** Labels and signs on the map. Missing: none (files from before them). */
  labels?: Omit<MapLabel, 'id'>[];
  /**
   * Pictures placed on the map, in drawing order. Their art is the image
   * itself in a file downloaded or uploaded; c<n> (a campaign's picture) or
   * i<n> (a library map's own) where the server keeps it. Missing: none.
   */
  images?: (Omit<MapImage, 'id' | 'art'> & { art: string | { mime: string; data: string } })[];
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

const TO_LETTER: Record<string, string> = { [HEIGHT_CODE.low]: 'L', [HEIGHT_CODE.ramp]: 'R', [HEIGHT_CODE.middle]: 'M', [HEIGHT_CODE.high]: 'H' };
const FROM_LETTER: Record<1 | 2, Record<string, Height>> = {
  1: { L: 'low', M: 'ramp', H: 'middle' },
  2: { L: 'low', R: 'ramp', M: 'middle', H: 'high' },
};
const CODE_OF: Record<1 | 2, Record<string, string>> = {
  1: { L: HEIGHT_CODE.low, M: HEIGHT_CODE.ramp, H: HEIGHT_CODE.middle },
  2: { L: HEIGHT_CODE.low, R: HEIGHT_CODE.ramp, M: HEIGHT_CODE.middle, H: HEIGHT_CODE.high },
};

/** Heights as a scene keeps them (a code per foot) to a map file's letters (this version's). */
export function heightLetters(codes: string): string {
  return codes.replace(/./g, (c) => TO_LETTER[c] ?? 'M');
}

/** A map file's height letters, as a file of that version writes them, to the codes a scene keeps. */
export function heightCodes(letters: string, version: 1 | 2 = MAP_FILE_VERSION): string {
  const to = CODE_OF[version];
  return letters.replace(/./g, (c) => to[c] ?? HEIGHT_CODE.middle);
}

/** The letters a file's heights may use, by its version. */
const HEIGHT_LETTERS = { 1: /^[LMH]*$/, 2: /^[LMHR]*$/ } as const;

/**
 * Rectangles that paint `heights` (one letter per foot, as a file of that
 * version writes them) over a map that is all middle: runs along each row,
 * merged down while the rows below repeat them.
 */
export function heightRects(
  heights: string,
  width: number,
  height: number,
  version: 1 | 2 = MAP_FILE_VERSION,
): { from: { x: number; y: number }; to: { x: number; y: number }; level: Height }[] {
  const letters = FROM_LETTER[version];
  const ground = version === 1 ? 'H' : 'M';
  const done = new Uint8Array(heights.length);
  const out: { from: { x: number; y: number }; to: { x: number; y: number }; level: Height }[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = heights[y * width + x]!;
      if (c === ground || done[y * width + x]) continue;
      let x1 = x;
      while (x1 + 1 < width && heights[y * width + x1 + 1] === c && !done[y * width + x1 + 1]) x1++;
      let y1 = y;
      const rowMatches = (r: number) => {
        for (let k = x; k <= x1; k++) if (heights[r * width + k] !== c || done[r * width + k]) return false;
        return true;
      };
      while (y1 + 1 < height && rowMatches(y1 + 1)) y1++;
      for (let r = y; r <= y1; r++) for (let k = x; k <= x1; k++) done[r * width + k] = 1;
      out.push({ from: { x, y }, to: { x: x1, y: y1 }, level: letters[c]! });
    }
  /* A map with heights that are all middle still has heights. */
  if (!out.length) out.push({ from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, level: 'middle' });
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
    version: MAP_FILE_VERSION,
    exported: new Date().toISOString(),
    engineVersion,
    name: scene.name,
    widthFt: map.width,
    heightFt: map.height,
    terrain: rleEncode(map.terrain),
    heights: scene.heights ? rleEncode(heightLetters(scene.heights)) : null,
    doors,
    light: scene.light ?? 'bright',
    lights: (scene.objects ?? []).filter((o) => o.kind === 'light').map(({ pos, name, brightFt, dimFt, lit }) => ({ pos, name, brightFt, dimFt, lit })),
    labels: labelsOf(scene),
    images: placedImages(scene),
  };
}

/**
 * The pictures of a map file a map can hold: those whose art passes `art`
 * (the server has put stored pictures in place of any carried inside), and
 * whose middle is on the map, sizes kept in bounds. Others are left out.
 */
export function imagesIn(images: unknown, map: { width: number; height: number }, art: RegExp): Omit<MapImage, 'id'>[] {
  const out: Omit<MapImage, 'id'>[] = [];
  if (!Array.isArray(images)) return out;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const t = (v: number) => Math.round(v * 10) / 10;
  for (const m of images.slice(0, IMAGE_LIMITS.count) as Record<string, unknown>[]) {
    if (!m || typeof m !== 'object' || typeof m.art !== 'string' || !art.test(m.art)) continue;
    if (!num(m.x) || !num(m.y) || !num(m.w) || !num(m.h)) continue;
    const [x, y, w, h] = [m.x, m.y, m.w, m.h] as number[];
    if (x! < 0 || y! < 0 || x! > map.width || y! > map.height) continue;
    const side = (v: number) => Math.min(IMAGE_LIMITS.maxFt, Math.max(IMAGE_LIMITS.minFt, t(v)));
    const rot = num(m.rot) ? t((((m.rot as number) % 360) + 360) % 360) % 360 : 0;
    const name = typeof m.name === 'string' ? m.name.replace(/\s+/g, ' ').trim().slice(0, IMAGE_LIMITS.name) : '';
    out.push({
      art: m.art,
      x: t(x!),
      y: t(y!),
      w: side(w!),
      h: side(h!),
      ...(rot ? { rot } : {}),
      ...(m.layer === 'over' ? { layer: 'over' as const } : {}),
      ...(name ? { name } : {}),
      ...(m.hidden === true ? { hidden: true } : {}),
      ...(m.scenery === true ? { scenery: true } : {}),
      ...(m.look === 'token' ? { look: 'token' as const } : {}),
      ...lightIn(m.light),
      ...(Number.isInteger(m.tile) && (m.tile as number) >= TILE_FT.min && (m.tile as number) <= TILE_FT.max && m.look !== 'token'
        ? { tile: m.tile as number, ...areaIn(m) }
        : isShape(m.shape)
          ? { shape: m.shape }
          : {}),
      ...(m.sign && typeof m.sign === 'object' && name
        ? {
            sign:
              typeof (m.sign as { more?: unknown }).more === 'string' && (m.sign as { more: string }).more.trim()
                ? { more: (m.sign as { more: string }).more.trim().slice(0, LABEL_LIMITS.more) }
                : {},
          }
        : {}),
    });
  }
  return out;
}

/** A repeating picture's shape, edge and what it does, as a map file carries them, as far as they can be read. */
function areaIn(m: Record<string, unknown>): Pick<MapImage, 'area' | 'spreads' | 'ragged' | 'effect'> {
  const effect = areaEffect(m.effect);
  return {
    ...(m.area === 'circle' || m.area === 'cone' ? { area: m.area } : {}),
    ...(m.spreads === true ? { spreads: true } : {}),
    ...(m.ragged === true ? { ragged: true } : {}),
    ...(effect ? { effect } : {}),
  };
}

/** A piece's light as a map file carries it, if it can be read. */
function lightIn(l: unknown): { light?: PieceLight } {
  if (!l || typeof l !== 'object') return {};
  const { brightFt, dimFt, lit } = l as Record<string, unknown>;
  const ft = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 120;
  if (!ft(brightFt) || !ft(dimFt) || (brightFt as number) + (dimFt as number) === 0) return {};
  return { light: { brightFt: brightFt as number, dimFt: dimFt as number, lit: lit !== false } };
}

/** A scene's pictures as a map keeps them (without their ids): not the ground a spell laid and will take with it. */
export function placedImages(scene: SceneState): Omit<MapImage, 'id'>[] {
  return (scene.images ?? []).filter((m) => !m.source || m.source.kept).map(({ id: _id, source: _source, ...m }) => m);
}

/** The intents that put pictures on a new scene. */
export function imageSteps(images: Omit<MapImage, 'id'>[]): SceneIntent[] {
  return images.map((m) => ({ type: 'image.add', ...m }));
}

/** A scene's labels and signs as a map keeps them (without their ids). */
export function labelsOf(scene: SceneState): Omit<MapLabel, 'id'>[] {
  return (scene.labels ?? []).map(({ id: _id, ...l }) => l);
}

/** The intents that put a map's labels and signs on a new scene; any that cannot be read are left out. */
export function labelSteps(labels: unknown, map: { width: number; height: number }): SceneIntent[] {
  const steps: SceneIntent[] = [];
  if (!Array.isArray(labels)) return steps;
  for (const l of labels.slice(0, LABEL_LIMITS.count) as Record<string, unknown>[]) {
    if (!l || typeof l !== 'object' || (l.kind !== 'label' && l.kind !== 'sign') || typeof l.text !== 'string' || !l.text.trim()) continue;
    const pos = l.pos as { x: number; y: number } | undefined;
    if (!pos || !Number.isInteger(pos.x) || !Number.isInteger(pos.y) || pos.x < 0 || pos.y < 0 || pos.x >= map.width || pos.y >= map.height) continue;
    steps.push({
      type: 'label.add',
      kind: l.kind,
      pos: { x: pos.x, y: pos.y },
      text: l.text.slice(0, LABEL_LIMITS.text),
      ...(typeof l.more === 'string' && l.more.trim() ? { more: l.more.slice(0, LABEL_LIMITS.more) } : {}),
      ...(l.size === 's' || l.size === 'l' ? { size: l.size } : {}),
      ...(l.hidden === true ? { hidden: true } : {}),
    });
  }
  return steps;
}

/** The art a scene's picture may have: one of its campaign's, or one that comes with Graywatch. */
export const SCENE_ART = new RegExp(`^c\\d{1,9}$|${PROP_ART.source}`);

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
  if (x.version !== 1 && x.version !== 2) bad('that map file was made by a newer Graywatch');
  const version = x.version as 1 | 2;
  if (x.rows !== undefined) return readRows(x, bad, version);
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
    if (h === null || h.length !== width * height || !HEIGHT_LETTERS[version].test(h)) bad('its heights are not readable');
    for (const r of heightRects(h!, width, height, version)) steps.push({ type: 'scene.height', ...r });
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
    for (const l of x.lights.slice(0, MAX_OBJECTS) as Record<string, unknown>[]) {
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
  steps.push(...labelSteps(x.labels, map));
  steps.push(...imageSteps(imagesIn(x.images, map, SCENE_ART)));
  const name = typeof x.name === 'string' ? x.name.trim().slice(0, 80) : '';
  return { name, map, steps };
}

/**
 * The authoring form (docs: /map-format.html): one character per 5 ft
 * square in `rows`, and optionally one height letter per square in
 * `heightRows`. Easy to write by hand or have an AI write; checked here
 * line by line so a mistake says where it is.
 */
function readRows(x: Record<string, unknown>, bad: (m: string) => never, version: 1 | 2): { name: string; map: Omit<GridMap, 'id'>; steps: SceneIntent[] } {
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
    const h = grid(x.heightRows, 'heightRows', (c) => HEIGHT_LETTERS[version].test(c), version === 1 ? 'L M H' : 'L M H R');
    if (h.length !== rows.length || h[0]!.length !== rows[0]!.length) bad(`heightRows must be ${rows[0]!.length} × ${rows.length} like rows`);
    const feet = mapFromRows(h, { scale: 5 }).terrain;
    for (const r of heightRects(feet, map.width, map.height, version)) steps.push({ type: 'scene.height', ...r });
  }
  if (x.light === 'dim' || x.light === 'dark') steps.push({ type: 'scene.light', level: x.light });
  steps.push(...labelSteps(x.labels, map));
  steps.push(...imageSteps(imagesIn(x.images, map, SCENE_ART)));
  const name = typeof x.name === 'string' ? x.name.trim().slice(0, 80) : '';
  return { name, map: { width: map.width, height: map.height, terrain: map.terrain }, steps };
}
