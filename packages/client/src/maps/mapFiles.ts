/* Map files and pictures as the browser reads them, for "Add a map" and the maps page. */

import { upload } from '../art';
import { isUvtt, MapFileError, uvttToMapFile } from '@graywatch/engine';

/** What "From a map file…" offers: Graywatch map files, and Universal VTT maps (Dungeondraft's .dd2vtt and the like). */
export const MAP_FILE_ACCEPT = '.json,.dd2vtt,.uvtt,.df2vtt';

/** A map's name from its file's: without the extension, dashes and underscores as spaces. */
export const mapNameOf = (fileName: string) =>
  fileName
    .replace(/(\.graywatch-map)?\.(json|dd2vtt|df2vtt|uvtt)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .slice(0, 80);

/** A map file (GET /scenes/<c>/<s>/map-file) as read here; the server checks the rest. */
export type MapFileData = {
  format: string;
  version: number;
  name?: string;
  /* The full form (from "Download map"). */
  widthFt?: number;
  heightFt?: number;
  picture?: { builtin: string } | { mime: string; data: string } | null;
  /* The authoring form (/map-format.html): a character per 5 ft square, and where the squares are on the picture. */
  rows?: unknown;
  grid?: { pixelsPerSquare?: unknown; originX?: unknown; originY?: unknown };
  [k: string]: unknown;
};

/** Squares across and down in a map file, either form. */
export function squaresOf(d: MapFileData): [number, number] {
  if (Array.isArray(d.rows)) return [typeof d.rows[0] === 'string' ? d.rows[0].length : 0, d.rows.length];
  return [Math.round((d.widthFt ?? 0) / 5), Math.round((d.heightFt ?? 0) / 5)];
}

/** The part of a picture a map file's grid covers, as the map upload's query; none when the file has no grid. */
export function gridCrop(d: MapFileData, w: number, h: number): string {
  const pps = Number(d.grid?.pixelsPerSquare);
  if (!(pps > 0)) return '';
  const [c, r] = squaresOf(d);
  const part = [Number(d.grid?.originX) || 0, Number(d.grid?.originY) || 0, c * pps, r * pps].map((v) => Math.round(v * 100) / 100);
  return `?crop=${part.join(',')}&of=${w},${h}&ft=${c * 5},${r * 5}`;
}

export function imageSize(file: File): Promise<[number, number]> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve([img.naturalWidth, img.naturalHeight]);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      reject(new Error('That file is not a picture this browser can read.'));
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

export const fileOf = (p: { mime: string; data: string }) => {
  const bin = atob(p.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], 'map', { type: p.mime });
};

/**
 * A map file's own picture, ready to send: the server takes at most 10 MB
 * and keeps at most 4096 px a side, so a bigger one (a Dungeondraft export
 * at a fine grid) is drawn here at 4096 px as WebP first.
 */
export async function mapPictureOf(p: { mime: string; data: string }): Promise<File> {
  const file = fileOf(p);
  if (file.size <= 9 << 20) return file;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return file;
  }
  const k = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.85));
  return blob && blob.size < file.size ? new File([blob], 'map.webp', { type: blob.type }) : file;
}

/** Opens the file picker for one file of these types; null if cancelled. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Reads a chosen file as a map file; throws a message for the GM when it is not one. */
/**
 * A map file's pictures carried in it (as "Download map" writes them) go up to the account's own
 * pictures first, each once, and the file names them instead: the server keeps no other art.
 */
export async function withOwnImages(d: MapFileData): Promise<MapFileData> {
  if (!Array.isArray(d.images)) return d;
  const sent = new Map<string, string>();
  const images: unknown[] = [];
  for (const m of d.images as { art?: unknown }[]) {
    const art = m?.art as { mime?: unknown; data?: unknown } | undefined;
    if (!art || typeof art !== 'object' || typeof art.mime !== 'string' || typeof art.data !== 'string') {
      images.push(m);
      continue;
    }
    let own = sent.get(art.data);
    if (!own) {
      const name = typeof (m as { name?: unknown }).name === 'string' ? `?name=${encodeURIComponent((m as { name: string }).name)}` : '';
      own = (await upload<{ art: string }>(`/images${name}`, fileOf({ mime: art.mime, data: art.data }))).art;
      sent.set(art.data, own);
    }
    images.push({ ...m, art: own });
  }
  return { ...d, images };
}

export async function readMapFileData(f: File): Promise<MapFileData> {
  let data: MapFileData;
  try {
    data = JSON.parse(await f.text()) as MapFileData;
  } catch {
    throw new Error('That file is not a Graywatch map file or a Universal VTT map (.dd2vtt).');
  }
  if (isUvtt(data)) {
    try {
      return uvttToMapFile(data, mapNameOf(f.name)) as unknown as MapFileData;
    } catch (err) {
      if (err instanceof MapFileError) throw new Error(`That Universal VTT map cannot be read: ${err.message}.`);
      throw err;
    }
  }
  if (data?.format !== 'graywatch-map') throw new Error('That file is not a Graywatch map file or a Universal VTT map (.dd2vtt).');
  if (data.version !== 1 && data.version !== 2) throw new Error('That map file was made by a newer Graywatch: it cannot be read here yet.');
  return data;
}
