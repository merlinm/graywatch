/*
 * Map pieces drawn as tokens (MapImage look 'token'): the sizes they come in
 * and where they stand on the squares. The engine keeps them so, and the
 * client snaps them the same way while they are dragged or sized. A piece
 * can give light and be a sign: the signs and placed lights of old become
 * such pieces (adoptedPieces).
 */

import { TERRAIN } from './grid';
import { IMAGE_LIMITS, TILE_FT, type Cell, type GridMap, type ImageLayer, type ImageLook, type MapImage, type MapLabel, type MapLight } from './types';

/** The sizes a token piece comes in, in feet a side: a quarter square (a key, a candle), then whole squares as a creature's. */
export const TOKEN_SIDES = [2.5, 5, 10, 15, 20, 25, 30] as const;

/**
 * How a library picture is first placed (the account's own; Graywatch's come
 * with theirs): its size in feet, look, layer and whether it is scenery. Any
 * left out is worked out as before (its size from its own shape).
 */
export interface PicturePlace {
  w?: number;
  h?: number;
  look?: ImageLook;
  layer?: ImageLayer;
  scenery?: boolean;
  /** It repeats in tiles this many feet a side (MapImage.tile). */
  tile?: number;
}

/** A picture's placing as kept: only what is valid of what was given. */
export function picturePlace(v: unknown): PicturePlace {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const ft = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= IMAGE_LIMITS.minFt && x <= IMAGE_LIMITS.maxFt;
  const out: PicturePlace = {};
  if (ft(o.w) && ft(o.h)) [out.w, out.h] = [Math.round((o.w as number) * 10) / 10, Math.round((o.h as number) * 10) / 10];
  if (o.look === 'picture' || o.look === 'token') out.look = o.look;
  if (o.layer === 'floor' || o.layer === 'over') out.layer = o.layer;
  if (typeof o.scenery === 'boolean') out.scenery = o.scenery;
  if (Number.isInteger(o.tile) && (o.tile as number) >= TILE_FT.min && (o.tile as number) <= TILE_FT.max && out.look !== 'token') out.tile = o.tile as number;
  if (out.look === 'token' && out.w !== undefined) out.w = out.h = tokenSide(Math.max(out.w, out.h!));
  return out;
}

/** The token size nearest `ft`. */
export function tokenSide(ft: number): number {
  let best: number = TOKEN_SIDES[0];
  for (const s of TOKEN_SIDES) if (Math.abs(s - ft) < Math.abs(best - ft)) best = s;
  return best;
}

/**
 * A token piece's middle along one side of the map, on the squares as a
 * creature of that size stands: odd sizes in a square's middle, even ones on
 * a corner; a quarter-square piece in the middle of a quarter. Kept whole on
 * a map `max` feet across.
 */
export function tokenAt(v: number, side: number, max: number): number {
  const s = side < 5 ? Math.floor(v / 2.5) * 2.5 + 1.25 : (side / 5) % 2 === 1 ? Math.floor(v / 5) * 5 + 2.5 : Math.round(v / 5) * 5;
  return Math.min(Math.max(s, side / 2), Math.max(side / 2, max - side / 2));
}

/** The art of a new sign or lantern, and the size of those made from the signs and lights of old. */
export const SIGN_ART = 'builtin/props/signpost.svg';
export const LANTERN_ART = 'builtin/props/lantern.svg';
const SIGN_SIDE = 5;
const LANTERN_SIDE = 2.5;

/**
 * The square a piece's light shines from: the one under its middle, or, if
 * that one blocks sight (a lamp against a wall), the nearest that does not
 * under the piece.
 */
export function lightCell(map: GridMap, m: Pick<MapImage, 'x' | 'y' | 'w'>): Cell {
  const clamp = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  const at = { x: clamp(m.x, map.width), y: clamp(m.y, map.height) };
  const open = (c: Cell) => {
    const t = TERRAIN[map.terrain[c.y * map.width + c.x]!];
    return !!t && !t.blocksSight;
  };
  if (open(at)) return at;
  const r = Math.max(1, Math.ceil(m.w / 2));
  let best: Cell | null = null;
  let bestD = Infinity;
  for (let y = at.y - r; y <= at.y + r; y++)
    for (let x = at.x - r; x <= at.x + r; x++) {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height || !open({ x, y })) continue;
      const d = (x + 0.5 - m.x) ** 2 + (y + 0.5 - m.y) ** 2;
      if (d < bestD) [best, bestD] = [{ x, y }, d];
    }
  return best ?? at;
}

/** The lights pieces give, as the sight rules read placed lights: hidden pieces give none. */
export function pieceLights(map: GridMap, images: readonly MapImage[] | undefined): MapLight[] {
  const out: MapLight[] = [];
  for (const m of images ?? []) if (m.light && !m.hidden) out.push({ id: m.id, kind: 'light', pos: lightCell(map, m), name: m.name ?? 'Light', ...m.light });
  return out;
}

/**
 * The pieces that carry a map's signs and placed lights of old: a sign a
 * 5-ft signpost named with its line, a light a quarter-square lantern; each
 * stands as near its old spot as the squares allow, stays put in play
 * (scenery), and keeps whether it is hidden or lit. In the order given:
 * signs, then lights.
 */
export function adoptedPieces(
  map: { width: number; height: number },
  signs: readonly Omit<MapLabel, 'id'>[],
  lights: readonly Omit<MapLight, 'id' | 'kind'>[],
): Omit<MapImage, 'id'>[] {
  const place = (pos: Cell, side: number) => ({
    x: tokenAt(pos.x + 0.5, side, map.width),
    y: tokenAt(pos.y + 0.5, side, map.height),
    w: side,
    h: side,
  });
  return [
    ...signs
      .filter((l) => l.kind === 'sign')
      .map((l) => ({
        art: SIGN_ART,
        ...place(l.pos, SIGN_SIDE),
        name: l.text,
        ...(l.hidden ? { hidden: true } : {}),
        scenery: true,
        look: 'token' as const,
        sign: l.more ? { more: l.more } : {},
      })),
    ...lights.map((l) => ({
      art: LANTERN_ART,
      ...place(l.pos, LANTERN_SIDE),
      name: l.name,
      scenery: true,
      look: 'token' as const,
      light: { brightFt: l.brightFt, dimFt: l.dimFt, lit: l.lit },
    })),
  ];
}

/**
 * Where a new picture goes in a map's drawing order: floor scenery (a floor, a path, ice) under every loose floor
 * picture, so crates and tables stay on top, but over the scenery laid before it; anything else on top (the end).
 */
export function newImageAt(images: readonly Pick<MapImage, 'scenery' | 'layer' | 'look'>[], m: Pick<MapImage, 'scenery' | 'layer' | 'look'>): number {
  const floorScenery = (x: typeof m) => !!x.scenery && x.layer !== 'over' && x.look !== 'token';
  if (!floorScenery(m)) return images.length;
  const loose = images.findIndex((x) => !x.scenery && x.layer !== 'over' && x.look !== 'token');
  return loose < 0 ? images.length : loose;
}
