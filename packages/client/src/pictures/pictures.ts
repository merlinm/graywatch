/*
 * Pictures to place on maps: Graywatch's own (public/art/props, listed in
 * its index.json) and each account's library (GET /images). A placed
 * picture starts at its own size: a prop's from the index, one's own with
 * its long side 10 ft.
 */

import { PICTURE_CATEGORIES, type PictureCategory } from '@graywatch/engine';
import { api } from '../api';
import { artUrl, upload } from '../art';
import { startSize } from '../scene/MapImages';

export { PICTURE_CATEGORIES, type PictureCategory };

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
}

/** One in the account's library. */
export interface OwnPicture {
  art: string;
  name: string;
  category: PictureCategory;
  svg: boolean;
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
}

/** The categories placed as scenery by default; the rest are loose, things the GM moves about in play. */
export const SCENERY_CATEGORIES: readonly PictureCategory[] = ['nature', 'structures', 'dungeon', 'effects'];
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
  ...sceneryOf(p.category),
});

/** One's own picture, ready to place: its size from the picture's own shape. */
export function placeOwn(p: OwnPicture): Promise<Placeable> {
  return new Promise((resolve) => {
    const img = new Image();
    const done = (size: { w: number; h: number }) => resolve({ art: p.art, ...size, ...(p.name ? { name: p.name } : {}), ...sceneryOf(p.category) });
    img.onload = () => done(startSize(img.naturalWidth, img.naturalHeight));
    img.onerror = () => done({ w: 5, h: 5 });
    img.src = pictureSrc(p.art);
  });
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

/** Opens the file picker for any number of pictures; empty if cancelled. */
export function pickImages(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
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
