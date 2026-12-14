/* Map files and pictures as the browser reads them, for "Add a map" and the maps page. */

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
export async function readMapFileData(f: File): Promise<MapFileData> {
  let data: MapFileData;
  try {
    data = JSON.parse(await f.text()) as MapFileData;
  } catch {
    throw new Error('That file is not a Graywatch map file.');
  }
  if (data?.format !== 'graywatch-map') throw new Error('That file is not a Graywatch map file.');
  if (data.version !== 1 && data.version !== 2) throw new Error('That map file was made by a newer Graywatch: it cannot be read here yet.');
  return data;
}
