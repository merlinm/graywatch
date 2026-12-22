/*
 * Pictures to place on maps: Graywatch's own (public/art/props, listed in
 * its index.json) and each account's library (GET /images). A placed
 * picture starts at its own size: a prop's from the index, one's own with
 * its long side 10 ft.
 */

import { PICTURE_CATEGORIES, presetEffect, type MapImage, type PictureCategory, type PicturePlace } from '@graywatch/engine';
import { api } from '../api';
import { artUrl, upload } from '../art';
import { startSize, type AreaDraw } from '../scene/MapImages';

export { PICTURE_CATEGORIES, type PictureCategory, type PicturePlace };

/*
 * A picture dragged from a picker onto a map. The drag carries only this
 * type; the picture itself waits here, as one's own needs its size worked
 * out first, and a drop takes it.
 */
export const PICTURE_DRAG = 'application/x-graywatch-picture';
let dragged: Promise<Placeable> | null = null;
export function dragPicture(dt: DataTransfer, p: Promise<Placeable>) {
  dragged = p;
  dt.setData(PICTURE_DRAG, '1');
  dt.effectAllowed = 'copy';
}
export function droppedPicture(): Promise<Placeable> | null {
  const p = dragged;
  dragged = null;
  return p;
}

export const CATEGORY_NAMES: Record<PictureCategory, string> = {
  ground: 'Ground and floors',
  furniture: 'Furniture',
  containers: 'Barrels, crates and chests',
  nature: 'Nature',
  structures: 'Buildings and structures',
  vehicles: 'Carts and boats',
  dungeon: 'Dungeon',
  effects: 'Marks and effects',
  other: 'Other',
};

/** One of Graywatch's own, as its index lists it. */
export interface Prop {
  file: string;
  name: string;
  category: PictureCategory;
  w: number;
  h: number;
  layer?: 'over';
  /** It repeats in tiles this many feet a side (MapImage.tile). */
  tile?: number;
}

/** One in the account's library. */
export interface OwnPicture {
  art: string;
  name: string;
  category: PictureCategory;
  svg: boolean;
  /** How it is first placed, as the GM set it. */
  place?: PicturePlace;
}

/** A picture ready to place: its art (Graywatch's builtin/props/…, or the account's a<account>.<n>), size and how it starts. */
export interface Placeable {
  art: string;
  w: number;
  h: number;
  layer?: 'over';
  name?: string;
  /** Placed as scenery (handled only while arranging the map), as its category has it. */
  scenery?: boolean;
  look?: 'token';
  /** It repeats in tiles this many feet a side: placed by covering an area with it. */
  tile?: number;
  /** For one that repeats: how it is drawn out (missing: corner to corner), and whether walls stop it. */
  draw?: AreaDraw;
  spreads?: boolean;
}

/** A repeating picture as it is first laid: its shape, an uneven edge unless it is a plain box, and what ground of its kind does. */
export function laidAs(p: Placeable): Partial<Pick<MapImage, 'tile' | 'area' | 'spreads' | 'ragged' | 'effect'>> {
  if (!p.tile || p.look) return {};
  const effect = presetEffect(p.art);
  const shaped = (!!p.draw && p.draw !== 'rect') || !!p.spreads;
  return {
    tile: p.tile,
    ...(p.draw === 'circle' || p.draw === 'cone' ? { area: p.draw } : {}),
    ...(p.spreads ? { spreads: true } : {}),
    ...(shaped ? { ragged: true } : {}),
    ...(effect ? { effect } : {}),
  };
}

/** The categories placed as scenery by default; the rest are loose, things the GM moves about in play. */
export const SCENERY_CATEGORIES: readonly PictureCategory[] = ['ground', 'nature', 'structures', 'dungeon', 'effects'];
const sceneryOf = (category: PictureCategory) => (SCENERY_CATEGORIES.includes(category) ? { scenery: true } : {});

let props: Promise<Prop[]> | null = null;
/** Graywatch's own pictures, read once. */
export function loadProps(): Promise<Prop[]> {
  props ??= fetch('/art/props/index.json')
    .then((r) => (r.ok ? (r.json() as Promise<{ props: Prop[] }>) : { props: [] }))
    .then((x) => x.props)
    .catch(() => {
      props = null;
      return [];
    });
  return props;
}

export const propArt = (p: Prop) => `builtin/props/${p.file}`;

export function loadOwn(): Promise<{ pictures: OwnPicture[]; max: number }> {
  return api('GET', '/images');
}

/** The picture's address to show it, small where the server keeps a small copy. */
export const pictureSrc = (art: string, small = false) => {
  const url = artUrl(art, null);
  return small && url.startsWith('/api/') ? `${url}?thumb` : url;
};

export const placeProp = (p: Prop): Placeable => ({
  art: propArt(p),
  w: p.w,
  h: p.h,
  name: p.name,
  ...(p.layer ? { layer: p.layer } : {}),
  ...(p.tile ? { tile: p.tile, scenery: true } : sceneryOf(p.category)),
});

/** One's own picture, ready to place: as the GM set it to be placed, else its size from the picture's own shape and scenery by its category. */
export function placeOwn(p: OwnPicture): Promise<Placeable> {
  const set = p.place ?? {};
  const how = (size: { w: number; h: number }): Placeable => ({
    art: p.art,
    ...size,
    ...(p.name ? { name: p.name } : {}),
    ...(set.scenery === undefined ? (set.tile ? { scenery: true } : sceneryOf(p.category)) : set.scenery ? { scenery: true } : {}),
    ...(set.look === 'token' ? { look: 'token' as const } : set.layer === 'over' ? { layer: 'over' as const } : {}),
    ...(set.tile && set.look !== 'token' ? { tile: set.tile } : {}),
  });
  if (set.tile && set.look !== 'token') return Promise.resolve(how({ w: set.w ?? set.tile, h: set.h ?? set.tile }));
  if (set.w && set.h) return Promise.resolve(how({ w: set.w, h: set.h }));
  return naturalSize(pictureSrc(p.art)).then((n) => how(n ? startSize(n.w, n.h) : { w: 5, h: 5 }));
}

/** A picture's own size in pixels; null if it can't be read. */
export function naturalSize(src: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Scenery unless it is one moved about in play, as its category has it. */
export const sceneryByCategory = (c: PictureCategory) => SCENERY_CATEGORIES.includes(c);

/** Adds one picture to the account's library with its name, category and how it is placed: the art it became. */
export async function uploadOwn(f: File, how: { name: string; category: PictureCategory; place: PicturePlace }): Promise<string> {
  const q = new URLSearchParams({ name: how.name, category: how.category, place: JSON.stringify(how.place) });
  return (await upload<{ art: string }>(`/images?${q}`, f)).art;
}

/** Sets one of the account's library pictures: its name, category and how it is placed. */
export function setOwn(art: string, how: { name: string; category: PictureCategory; place: PicturePlace }): Promise<unknown> {
  const [owner, n] = art.slice(1).split('.');
  return api('PATCH', `/images/${owner}/${n}`, how);
}

/** The GM's own library picture a picture on a campaign's map was copied from, if it is one: its art (a<me>.<n>), or null. */
export async function librarySource(art: string, campaignId: number | null): Promise<string | null> {
  if (/^a\d+\.\d+$/.test(art)) return art;
  if (!campaignId || !/^c\d+$/.test(art)) return null;
  try {
    return (await api<{ art: string }>('GET', `/campaigns/${campaignId}/assets/${art.slice(1)}/library`)).art;
  } catch {
    return null;
  }
}

/** A file's name as a picture's: without the extension, dashes and underscores as spaces. */
export const nameOfFile = (f: File) =>
  f.name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .slice(0, 60);

/** Adds pictures to the account's library, one after another: the art each became. Stops at the first refused. */
export async function addOwn(files: File[], category: PictureCategory): Promise<string[]> {
  const arts: string[] = [];
  for (const f of files) {
    const q = new URLSearchParams({ name: nameOfFile(f), category });
    arts.push((await upload<{ art: string }>(`/images?${q}`, f)).art);
  }
  return arts;
}

/** Opens the file picker for pictures (one, unless `many`); empty if cancelled. */
export function pickImages(many = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = many;
    input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/** Whether a picture matches the category picked and the words typed. */
export function matches(p: { name: string; category: PictureCategory }, category: PictureCategory | 'all', query: string): boolean {
  if (category !== 'all' && p.category !== category) return false;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const name = p.name.toLowerCase();
  return words.every((w) => name.includes(w));
}
