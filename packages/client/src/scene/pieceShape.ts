/*
 * A piece's shape from its art, for carrying it about (carry.ts in the
 * engine): the picture drawn small, as it lies on the map (stretched to its
 * size), a cell drawn where a quarter of it or more is mostly opaque. Faint
 * parts (a drawn shadow) are not the piece. Worked out once per picture and
 * shape of box.
 */

import { SHAPE_MAX, shapeFromSolid } from '@graywatch/engine';

const memo = new Map<string, Promise<string | null>>();

/** Pixels a cell's side when the art is drawn to look at. */
const SUB = 4;

/** The shape of a piece whose art is at `src`, laid `w` by `h` feet; null if the art can't be read. */
export function shapeOfArt(src: string, w: number, h: number): Promise<string | null> {
  const cols = w >= h ? SHAPE_MAX : Math.max(1, Math.round((SHAPE_MAX * w) / h));
  const rows = h >= w ? SHAPE_MAX : Math.max(1, Math.round((SHAPE_MAX * h) / w));
  const key = `${src}|${cols}x${rows}`;
  let got = memo.get(key);
  if (!got) {
    got = draw(src, cols, rows).catch(() => null);
    memo.set(key, got);
  }
  return got;
}

async function draw(src: string, cols: number, rows: number): Promise<string | null> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [cols * SUB, rows * SUB];
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
  const solid = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      let n = 0;
      for (let y = j * SUB; y < (j + 1) * SUB; y++) for (let x = i * SUB; x < (i + 1) * SUB; x++) if (px[(y * canvas.width + x) * 4 + 3]! >= 128) n++;
      solid[j * cols + i] = n * 4 >= SUB * SUB ? 1 : 0;
    }
  return shapeFromSolid(cols, rows, solid);
}
