/*
 * Paints the demo maps' pictures from their terrain rows: flagstone floor,
 * brick walls, water, rubble, doors, pillars and a glowing pit, 64 px to a
 * 5 ft square, written as WebP into client/public/art. Graywatch's own art.
 *
 *   pnpm --filter @graywatch/server exec tsx scripts/paint-maps.ts
 *
 * The same rows always paint the same picture (seeded randomness).
 */

import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { CRYPT, OSSUARY, type DemoMap } from '../src/demoMaps';
import { VILLAGE } from '../src/village';
import { thumb } from './paint-library';
import { paintVillage } from './paint-village';

const PX = 64;
const OUT = fileURLToPath(new URL('../../client/public/art/', import.meta.url));

/** A small seeded generator (mulberry32), so repaints match. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shade = (base: [number, number, number], k: number) => `rgb(${base.map((c) => Math.max(0, Math.min(255, Math.round(c * k)))).join(',')})`;

function paint(map: DemoMap, seed: number): string {
  const rows = map.rows;
  const h = rows.length;
  const w = rows[0]!.length;
  const r = rng(seed);
  const at = (x: number, y: number) => rows[y]?.[x] ?? '#';
  const solid = (c: string) => c === '#' || c === '+';
  const out: string[] = [];
  const add = (s: string) => out.push(s);

  add(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * PX}" height="${h * PX}" viewBox="0 0 ${w * PX} ${h * PX}">`);
  add(`<defs>
    <radialGradient id="pillar" cx="40%" cy="38%" r="65%"><stop offset="0" stop-color="#b9b4a8"/><stop offset="0.7" stop-color="#7d786d"/><stop offset="1" stop-color="#4d4a44"/></radialGradient>
    <radialGradient id="pit" cx="50%" cy="50%" r="55%"><stop offset="0" stop-color="#ffb347"/><stop offset="0.35" stop-color="#d4501e"/><stop offset="0.75" stop-color="#5a1a0c"/><stop offset="1" stop-color="#2a1410"/></radialGradient>
    <linearGradient id="water" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3f6f8e"/><stop offset="1" stop-color="#2b5470"/></linearGradient>
    <filter id="soft"><feGaussianBlur stdDeviation="6"/></filter>
  </defs>`);

  /* Floor everywhere first: four flagstones to a square, each its own tone. */
  const stone: [number, number, number] = [176, 166, 146];
  add(`<rect width="100%" height="100%" fill="#5e574b"/>`);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let i = 0; i < 4; i++) {
        const sx = x * PX + (i % 2) * (PX / 2);
        const sy = y * PX + Math.floor(i / 2) * (PX / 2);
        add(`<rect x="${sx + 1.5}" y="${sy + 1.5}" width="${PX / 2 - 3}" height="${PX / 2 - 3}" rx="3" fill="${shade(stone, 0.82 + r() * 0.3)}"/>`);
        if (r() < 0.12) {
          const cx = sx + 6 + r() * 20;
          const cy = sy + 6 + r() * 20;
          add(`<path d="M${cx} ${cy} l${4 + r() * 6} ${2 + r() * 5} l${2 + r() * 5} ${-3 + r() * 6}" stroke="#6a6152" stroke-width="1.2" fill="none"/>`);
        }
      }

  /* Water: a pool over the floor, soft at its shores, with ripples. */
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (at(x, y) === '~')
        add(`<rect x="${x * PX - 4}" y="${y * PX - 4}" width="${PX + 8}" height="${PX + 8}" fill="#2b5470" opacity="0.55" filter="url(#soft)"/>`);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (at(x, y) === '~') {
        add(`<rect x="${x * PX}" y="${y * PX}" width="${PX}" height="${PX}" fill="url(#water)" opacity="0.92"/>`);
        for (let k = 0; k < 2; k++)
          add(
            `<ellipse cx="${x * PX + 10 + r() * 44}" cy="${y * PX + 10 + r() * 44}" rx="${6 + r() * 10}" ry="${2 + r() * 3}" fill="none" stroke="#8fb8d2" stroke-width="1.3" opacity="0.6"/>`,
          );
      }

  /* Rubble: broken stones strewn over the floor. */
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (at(x, y) === ',')
        for (let k = 0; k < 9; k++) {
          const cx = x * PX + 6 + r() * 52;
          const cy = y * PX + 6 + r() * 52;
          const s = 3 + r() * 7;
          add(
            `<polygon points="${cx - s},${cy} ${cx - s / 3},${cy - s} ${cx + s},${cy - s / 2} ${cx + s / 2},${cy + s} ${cx - s / 2},${cy + s * 0.8}" fill="${shade([128, 120, 104], 0.75 + r() * 0.4)}" stroke="#3e3a33" stroke-width="1"/>`,
          );
        }

  /* The pit: dark with a glow at its heart. */
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (at(x, y) === '^')
        add(`<rect x="${x * PX + 3}" y="${y * PX + 3}" width="${PX - 6}" height="${PX - 6}" rx="12" fill="url(#pit)" stroke="#2a1a14" stroke-width="3"/>`);

  /* Shadows the walls cast on the floor beside them. */
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (solid(at(x, y)))
        add(`<rect x="${x * PX - 10}" y="${y * PX - 10}" width="${PX + 20}" height="${PX + 20}" fill="#000" opacity="0.28" filter="url(#soft)"/>`);

  /* Walls: dark brick courses. */
  const brick: [number, number, number] = [74, 70, 78];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (at(x, y) !== '#') continue;
      add(`<rect x="${x * PX}" y="${y * PX}" width="${PX}" height="${PX}" fill="#26252b"/>`);
      for (let row = 0; row < 4; row++) {
        const off = (row + y) % 2 ? PX / 4 : 0;
        for (let b = -1; b < 2; b++) {
          const bx = x * PX + off + b * (PX / 2);
          const x0 = Math.max(bx, x * PX);
          const x1 = Math.min(bx + PX / 2, (x + 1) * PX);
          if (x1 - x0 < 4) continue;
          add(`<rect x="${x0 + 1}" y="${y * PX + row * 16 + 1}" width="${x1 - x0 - 2}" height="14" fill="${shade(brick, 0.8 + r() * 0.4)}"/>`);
        }
      }
    }

  /* Doors: planks across a closed one; an open one shows its leaf swung back. */
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = at(x, y);
      if (c !== '+' && c !== '/') continue;
      const across = solid(at(x - 1, y)) && solid(at(x + 1, y));
      const X = x * PX;
      const Y = y * PX;
      if (c === '+') {
        add(`<rect x="${X}" y="${Y}" width="${PX}" height="${PX}" fill="#26252b"/>`);
        const [dx, dy, dw, dh] = across ? [X, Y + 18, PX, 28] : [X + 18, Y, 28, PX];
        add(`<rect x="${dx}" y="${dy}" width="${dw}" height="${dh}" fill="#7a5230" stroke="#3a2614" stroke-width="2"/>`);
        for (let k = 1; k < 4; k++)
          add(
            across
              ? `<line x1="${dx + (k * PX) / 4}" y1="${dy}" x2="${dx + (k * PX) / 4}" y2="${dy + dh}" stroke="#4e3420" stroke-width="2"/>`
              : `<line x1="${dx}" y1="${dy + (k * PX) / 4}" x2="${dx + dw}" y2="${dy + (k * PX) / 4}" stroke="#4e3420" stroke-width="2"/>`,
          );
        add(`<circle cx="${across ? X + PX - 12 : X + 32}" cy="${across ? Y + 32 : Y + PX - 12}" r="3" fill="#c9a650"/>`);
      } else {
        const [fx, fy, fw, fh] = across ? [X, Y + 22, 5, 20] : [X + 22, Y, 20, 5];
        add(`<rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" fill="#3a2614"/>`);
        add(
          across
            ? `<rect x="${X + 4}" y="${Y + 4}" width="8" height="${PX - 8}" fill="#7a5230" stroke="#3a2614" stroke-width="1.5" transform="rotate(-12 ${X + 8} ${Y + 32})"/>`
            : `<rect x="${X + 4}" y="${Y + 4}" width="${PX - 8}" height="8" fill="#7a5230" stroke="#3a2614" stroke-width="1.5" transform="rotate(12 ${X + 32} ${Y + 8})"/>`,
        );
      }
    }

  /* Pillars: round stone columns with their shadow. */
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (at(x, y) === 'o') {
        const cx = x * PX + PX / 2;
        const cy = y * PX + PX / 2;
        add(`<circle cx="${cx + 6}" cy="${cy + 7}" r="25" fill="#000" opacity="0.35" filter="url(#soft)"/>`);
        add(`<circle cx="${cx}" cy="${cy}" r="25" fill="#5d5950"/>`);
        add(`<circle cx="${cx}" cy="${cy}" r="20" fill="url(#pillar)" stroke="#3d3a35" stroke-width="2"/>`);
      }

  /* A little dark at the edges of the picture. */
  add(`<rect width="100%" height="100%" fill="none" stroke="#000" stroke-width="40" opacity="0.25" filter="url(#soft)"/>`);
  add('</svg>');
  return out.join('\n');
}

async function main() {
  for (const [i, map] of [CRYPT, OSSUARY].entries()) {
    const file = OUT + map.picture;
    await sharp(Buffer.from(paint(map, 1000 + i)))
      .webp({ quality: 82 })
      .toFile(file);
    await thumb(await sharp(file).png().toBuffer(), file.replace(/\.webp$/, '.thumb.webp'));
    console.log(`painted ${file}`);
  }
  const file = OUT + VILLAGE.picture;
  await sharp(Buffer.from(paintVillage(3000)), { limitInputPixels: false })
    .webp({ quality: 80 })
    .toFile(file);
  await thumb(await sharp(file).png().toBuffer(), file.replace(/\.webp$/, '.thumb.webp'));
  console.log(`painted ${file}`);
}

void main();
