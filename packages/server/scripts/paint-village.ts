/*
 * Paints the village map's picture from its plan (src/village.ts): grass,
 * dirt roads and a cobbled square, timber houses with their floors and
 * furnishings, fields, an orchard and woods, and the brook in its gully
 * with the ford, the mill wheel and the stair down. Graywatch's own art.
 * Called by paint-maps.ts.
 */

import {
  ALTAR,
  ANVIL,
  BROOK_HALF,
  brookCentre,
  BUILDINGS,
  COUNTER,
  FIELDS,
  FORGE,
  GULLY,
  HAY,
  INN_WALL,
  LADDER,
  PLAZA,
  RAMPS,
  rng,
  ROADS,
  TREES,
  VILLAGE_SIZE,
  WELL,
  WHEEL,
  type Box,
  type Building,
} from '../src/village';

/** Pixels per foot. */
const S = 12;

const shade = (base: [number, number, number], k: number) => `rgb(${base.map((c) => Math.max(0, Math.min(255, Math.round(c * k)))).join(',')})`;
const f = (n: number) => Math.round(n * S * 10) / 10;

export function paintVillage(seed: number): string {
  const N = VILLAGE_SIZE;
  const r = rng(seed);
  const out: string[] = [];
  const add = (s: string) => out.push(s);
  const rect = (b: Box, attrs: string) => add(`<rect x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}" ${attrs}/>`);

  add(`<svg xmlns="http://www.w3.org/2000/svg" width="${N * S}" height="${N * S}" viewBox="0 0 ${N * S} ${N * S}">`);
  add(`<defs>
    <filter id="soft"><feGaussianBlur stdDeviation="8"/></filter>
    <filter id="softer"><feGaussianBlur stdDeviation="18"/></filter>
    <filter id="edge"><feGaussianBlur stdDeviation="3"/></filter>
    <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d6c82"/><stop offset="0.5" stop-color="#2f5d75"/><stop offset="1" stop-color="#3d6c82"/></linearGradient>
    <radialGradient id="coals" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="#ffd27a"/><stop offset="0.4" stop-color="#e8622a"/><stop offset="0.85" stop-color="#5a2010"/><stop offset="1" stop-color="#2e1c14"/></radialGradient>
    <radialGradient id="canopy" cx="38%" cy="35%" r="70%"><stop offset="0" stop-color="#7fa357"/><stop offset="0.55" stop-color="#4d7436"/><stop offset="1" stop-color="#2f4d24"/></radialGradient>
    <radialGradient id="hay" cx="40%" cy="38%" r="65%"><stop offset="0" stop-color="#ecd28a"/><stop offset="0.7" stop-color="#c9a24e"/><stop offset="1" stop-color="#8a6a2e"/></radialGradient>
    <linearGradient id="rampN" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/></linearGradient>
    <linearGradient id="rampS" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/></linearGradient>
  </defs>`);

  /* Grass: a meadow green, patchy, with tufts. */
  add(`<rect width="100%" height="100%" fill="#6c8746"/>`);
  for (let k = 0; k < 320; k++) {
    const c = ['#5d7a3c', '#7b9752', '#86955a', '#65823f', '#738f4a'][Math.floor(r() * 5)];
    add(`<ellipse cx="${f(r() * N)}" cy="${f(r() * N)}" rx="${f(4 + r() * 14)}" ry="${f(3 + r() * 10)}" fill="${c}" opacity="0.5" filter="url(#soft)"/>`);
  }
  for (let k = 0; k < 7000; k++) {
    const x = r() * N * S;
    const y = r() * N * S;
    const c = r() < 0.5 ? '#4f6c33' : '#93ad62';
    add(`<path d="M${x.toFixed(1)} ${y.toFixed(1)}l${(r() * 4 - 2).toFixed(1)} ${(-3 - r() * 5).toFixed(1)}" stroke="${c}" stroke-width="1.4" opacity="0.7"/>`);
  }

  /* Fields: furrowed soil with rows of crops, a rail fence round them. */
  for (const fl of FIELDS) {
    rect(fl, 'fill="#7b6844"');
    for (let y = fl.y + 1.5; y < fl.y + fl.h - 1; y += 2) {
      add(`<line x1="${f(fl.x + 1)}" y1="${f(y)}" x2="${f(fl.x + fl.w - 1)}" y2="${f(y)}" stroke="#5e4e32" stroke-width="5"/>`);
      for (let x = fl.x + 1.5; x < fl.x + fl.w - 1; x += 1.6 + r() * 0.8)
        add(`<circle cx="${f(x)}" cy="${f(y - 0.5)}" r="${(4 + r() * 3).toFixed(1)}" fill="${shade([150, 150, 70], 0.8 + r() * 0.35)}"/>`);
    }
    const rail = 'stroke="#6b4a2a" stroke-width="5" stroke-linecap="round"';
    const gate0 = fl.x + fl.gate;
    add(`<line x1="${f(fl.x + 0.5)}" y1="${f(fl.y + 0.5)}" x2="${f(gate0)}" y2="${f(fl.y + 0.5)}" ${rail}/>`);
    add(`<line x1="${f(gate0 + 6)}" y1="${f(fl.y + 0.5)}" x2="${f(fl.x + fl.w - 0.5)}" y2="${f(fl.y + 0.5)}" ${rail}/>`);
    add(`<line x1="${f(fl.x + 0.5)}" y1="${f(fl.y + fl.h - 0.5)}" x2="${f(fl.x + fl.w - 0.5)}" y2="${f(fl.y + fl.h - 0.5)}" ${rail}/>`);
    add(`<line x1="${f(fl.x + 0.5)}" y1="${f(fl.y + 0.5)}" x2="${f(fl.x + 0.5)}" y2="${f(fl.y + fl.h - 0.5)}" ${rail}/>`);
    add(`<line x1="${f(fl.x + fl.w - 0.5)}" y1="${f(fl.y + 0.5)}" x2="${f(fl.x + fl.w - 0.5)}" y2="${f(fl.y + fl.h - 0.5)}" ${rail}/>`);
    for (let x = fl.x; x <= fl.x + fl.w; x += 6)
      for (const y of [fl.y, fl.y + fl.h - 1])
        if (y !== fl.y || x <= gate0 || x >= gate0 + 6) add(`<rect x="${f(x)}" y="${f(y)}" width="${f(1)}" height="${f(1)}" fill="#4a321c"/>`);
  }

  /* Roads: packed dirt, soft at the verges, cart ruts down the middle. */
  for (const rd of ROADS)
    add(`<rect x="${f(rd.x - 2)}" y="${f(rd.y - 2)}" width="${f(rd.w + 4)}" height="${f(rd.h + 4)}" fill="#8a7550" filter="url(#edge)"/>`);
  for (const rd of ROADS) rect(rd, 'fill="#a58a5f"');
  for (const rd of ROADS) {
    const across = rd.w > rd.h;
    for (const o of [0.35, 0.65]) {
      const p = across ? `M0 ${f(rd.y + rd.h * o)} L${f(N)} ${f(rd.y + rd.h * o)}` : `M${f(rd.x + rd.w * o)} 0 L${f(rd.x + rd.w * o)} ${f(N)}`;
      add(`<path d="${p}" stroke="#8a714b" stroke-width="10" opacity="0.6" fill="none"/>`);
    }
    for (let k = 0; k < 500; k++) {
      const x = rd.x + r() * rd.w;
      const y = rd.y + r() * rd.h;
      add(`<circle cx="${f(x)}" cy="${f(y)}" r="${(1 + r() * 2.2).toFixed(1)}" fill="${shade([120, 104, 78], 0.8 + r() * 0.5)}"/>`);
    }
  }

  /* The square: cobbles, and the well in it. */
  add(
    `<rect x="${f(PLAZA.x - 1)}" y="${f(PLAZA.y - 1)}" width="${f(PLAZA.w + 2)}" height="${f(PLAZA.h + 2)}" rx="${f(4)}" fill="#6f6658" filter="url(#edge)"/>`,
  );
  for (let y = PLAZA.y; y < PLAZA.y + PLAZA.h; y += 2)
    for (let x = PLAZA.x + ((y / 2) % 2 ? 1 : 0); x < PLAZA.x + PLAZA.w; x += 2)
      add(`<rect x="${f(x) + 1.5}" y="${f(y) + 1.5}" width="${f(2) - 3}" height="${f(2) - 3}" rx="6" fill="${shade([150, 142, 128], 0.78 + r() * 0.35)}"/>`);
  add(`<circle cx="${f(WELL.x + 0.6)}" cy="${f(WELL.y + 0.8)}" r="${f(WELL.r + 0.4)}" fill="#000" opacity="0.35" filter="url(#edge)"/>`);
  add(`<circle cx="${f(WELL.x)}" cy="${f(WELL.y)}" r="${f(WELL.r)}" fill="#8b857a" stroke="#4d4a44" stroke-width="4"/>`);
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    add(
      `<line x1="${f(WELL.x + Math.cos(ang) * (WELL.r - 1.3))}" y1="${f(WELL.y + Math.sin(ang) * (WELL.r - 1.3))}" x2="${f(WELL.x + Math.cos(ang) * WELL.r)}" y2="${f(WELL.y + Math.sin(ang) * WELL.r)}" stroke="#5e594f" stroke-width="2"/>`,
    );
  }
  add(`<circle cx="${f(WELL.x)}" cy="${f(WELL.y)}" r="${f(WELL.r - 1.4)}" fill="#1f3340"/>`);
  add(`<line x1="${f(WELL.x - WELL.r - 0.5)}" y1="${f(WELL.y)}" x2="${f(WELL.x + WELL.r + 0.5)}" y2="${f(WELL.y)}" stroke="#5a3c22" stroke-width="7"/>`);

  /* The gully: the brook's low ground, banks in shadow, and the water winding through. */
  const g = GULLY;
  add(`<rect x="0" y="${f(g.y)}" width="${f(N)}" height="${f(g.h)}" fill="#6a5a40"/>`);
  for (let k = 0; k < 900; k++)
    add(
      `<circle cx="${f(r() * N)}" cy="${f(g.y + r() * g.h)}" r="${(1.5 + r() * 4).toFixed(1)}" fill="${shade([110, 100, 84], 0.7 + r() * 0.5)}" opacity="0.8"/>`,
    );
  const bank = (y: number, down: boolean) => {
    add(`<rect x="0" y="${f(down ? y : y - 2.5)}" width="${f(N)}" height="${f(2.5)}" fill="#000" opacity="0.3" filter="url(#edge)"/>`);
    let d = `M0 ${f(y)}`;
    for (let x = 0; x <= N; x += 2) d += ` L${f(x)} ${f(y + (r() - 0.5) * 0.5)}`;
    add(`<path d="${d}" stroke="#3b3022" stroke-width="5" fill="none"/>`);
    for (let x = 0; x < N; x += 1.3)
      add(`<path d="M${f(x)} ${f(y)} l${(r() * 6 - 3).toFixed(1)} ${down ? -(4 + r() * 6) : 4 + r() * 6}" stroke="#4f6c33" stroke-width="2"/>`);
  };
  bank(g.y, true);
  bank(g.y + g.h, false);
  const top: string[] = [];
  const bottom: string[] = [];
  for (let x = 0; x <= N; x += 2) {
    top.push(`${f(x)} ${f(brookCentre(x) - BROOK_HALF)}`);
    bottom.unshift(`${f(x)} ${f(brookCentre(x) + BROOK_HALF)}`);
  }
  add(`<path d="M${top.join(' L')} L${bottom.join(' L')} Z" fill="#2c5568" opacity="0.6" filter="url(#edge)"/>`);
  add(`<path d="M${top.join(' L')} L${bottom.join(' L')} Z" fill="url(#water)"/>`);
  for (let k = 0; k < 160; k++) {
    const x = r() * N;
    const y = brookCentre(x) + (r() - 0.5) * 2 * (BROOK_HALF - 1);
    add(`<path d="M${f(x)} ${f(y)} q${f(1)} ${f(-0.4)} ${f(2.2)} 0" stroke="#9cc3d6" stroke-width="1.6" fill="none" opacity="0.7"/>`);
  }
  for (let k = 0; k < 220; k++) {
    const x = r() * N;
    const side = r() < 0.5 ? -1 : 1;
    const y = brookCentre(x) + side * (BROOK_HALF + 0.3);
    add(`<path d="M${f(x)} ${f(y)} l${(r() * 4 - 2).toFixed(1)} ${(-6 - r() * 8).toFixed(1)}" stroke="#5d7a3c" stroke-width="2"/>`);
  }

  /* The ford: the road running down into the gully and up again, stones across the water. */
  for (const [i, rp] of RAMPS.entries()) {
    rect(rp, 'fill="#9a8057"');
    rect(rp, `fill="url(#${i === 0 ? 'rampN' : 'rampS'})"`);
    for (const x of [rp.x, rp.x + rp.w]) add(`<line x1="${f(x)}" y1="${f(rp.y)}" x2="${f(x)}" y2="${f(rp.y + rp.h)}" stroke="#3b3022" stroke-width="5"/>`);
  }
  for (let x = RAMPS[0]!.x + 1.5; x < RAMPS[0]!.x + RAMPS[0]!.w - 1; x += 3.2)
    for (let y = g.y + 8.5; y < g.y + 18; y += 3)
      add(
        `<ellipse cx="${f(x + (r() - 0.5))}" cy="${f(y + (r() - 0.5))}" rx="${f(1.1)}" ry="${f(0.8)}" fill="${shade([140, 134, 120], 0.8 + r() * 0.3)}" stroke="#4d4a44" stroke-width="1.5"/>`,
      );

  /* The mill wheel in the water, and the stair down from the yard. */
  add(`<rect x="${f(WHEEL.x + 0.6)}" y="${f(WHEEL.y + 0.8)}" width="${f(WHEEL.w)}" height="${f(WHEEL.h)}" fill="#000" opacity="0.35" filter="url(#edge)"/>`);
  rect(WHEEL, 'fill="#5a3c22" stroke="#2e1e10" stroke-width="3"');
  for (let x = WHEEL.x + 1; x < WHEEL.x + WHEEL.w; x += 1.25)
    add(`<line x1="${f(x)}" y1="${f(WHEEL.y)}" x2="${f(x)}" y2="${f(WHEEL.y + WHEEL.h)}" stroke="#7a5432" stroke-width="5"/>`);
  add(`<rect x="${f(WHEEL.x - 1)}" y="${f(WHEEL.y + WHEEL.h / 2 - 0.4)}" width="${f(WHEEL.w + 2)}" height="${f(0.8)}" fill="#3a3a3a"/>`);
  add(`<line x1="${f(WHEEL.x + WHEEL.w / 2)}" y1="${f(WHEEL.y - 4)}" x2="${f(WHEEL.x + WHEEL.w / 2)}" y2="${f(WHEEL.y)}" stroke="#3a3a3a" stroke-width="7"/>`);
  rect(LADDER, 'fill="#4a3a28"');
  for (const x of [LADDER.x + 0.4, LADDER.x + LADDER.w - 0.4])
    add(`<line x1="${f(x)}" y1="${f(LADDER.y)}" x2="${f(x)}" y2="${f(LADDER.y + LADDER.h)}" stroke="#6b4a2a" stroke-width="7"/>`);
  for (let y = LADDER.y + 0.5; y < LADDER.y + LADDER.h; y += 1)
    add(`<rect x="${f(LADDER.x + 0.5)}" y="${f(y)}" width="${f(LADDER.w - 1)}" height="${f(0.6)}" fill="#8a6440" stroke="#4a321c" stroke-width="1.5"/>`);

  /* Buildings: a shadow, a floor, then walls and doors on top. */
  for (const b of BUILDINGS)
    add(`<rect x="${f(b.x + 1.2)}" y="${f(b.y + 1.6)}" width="${f(b.w)}" height="${f(b.h)}" fill="#000" opacity="0.4" filter="url(#soft)"/>`);
  for (const b of BUILDINGS) floor(b);
  /* Furnishings. */
  furnish();
  for (const b of BUILDINGS) walls(b);

  /* Hay ricks. */
  for (const h of HAY) {
    add(`<circle cx="${f(h.x + 0.7)}" cy="${f(h.y + 0.9)}" r="${f(h.r)}" fill="#000" opacity="0.35" filter="url(#edge)"/>`);
    add(`<circle cx="${f(h.x)}" cy="${f(h.y)}" r="${f(h.r)}" fill="url(#hay)" stroke="#7a5a26" stroke-width="2"/>`);
    for (let k = 0; k < 14; k++) {
      const a = r() * Math.PI * 2;
      const d = r() * h.r * 0.8;
      add(
        `<path d="M${f(h.x + Math.cos(a) * d)} ${f(h.y + Math.sin(a) * d)} l${(r() * 10 - 5).toFixed(1)} ${(r() * 10 - 5).toFixed(1)}" stroke="#a5843e" stroke-width="1.5"/>`,
      );
    }
  }

  /* Trees last, their crowns over everything: a shadow, the crown in layers, apples in the orchard. */
  for (const t of TREES) add(`<circle cx="${f(t.x + t.r * 0.35)}" cy="${f(t.y + t.r * 0.45)}" r="${f(t.r)}" fill="#000" opacity="0.38" filter="url(#soft)"/>`);
  for (const t of TREES) {
    add(`<circle cx="${f(t.x)}" cy="${f(t.y)}" r="${f(t.r)}" fill="#2f4d24"/>`);
    for (let k = 0; k < 7; k++) {
      const a = r() * Math.PI * 2;
      const d = r() * t.r * 0.5;
      add(`<circle cx="${f(t.x + Math.cos(a) * d)}" cy="${f(t.y + Math.sin(a) * d)}" r="${f(t.r * (0.45 + r() * 0.25))}" fill="url(#canopy)" opacity="0.9"/>`);
    }
    if (t.x > 160 && t.y < 45)
      for (let k = 0; k < 6; k++) {
        const a = r() * Math.PI * 2;
        const d = r() * t.r * 0.75;
        add(`<circle cx="${f(t.x + Math.cos(a) * d)}" cy="${f(t.y + Math.sin(a) * d)}" r="4" fill="#b8402a"/>`);
      }
  }

  /* A little dark at the edges. */
  add(`<rect width="100%" height="100%" fill="none" stroke="#000" stroke-width="80" opacity="0.22" filter="url(#softer)"/>`);
  add('</svg>');
  return out.join('\n');

  function floor(b: Building) {
    const inside = { x: b.x, y: b.y, w: b.w, h: b.h };
    if (b.kind === 'chapel') {
      rect(inside, 'fill="#8d877a"');
      for (let y = b.y + 1; y < b.y + b.h - 1; y += 3)
        for (let x = b.x + 1 + ((y - b.y) % 6 ? 1.5 : 0); x < b.x + b.w - 1; x += 3)
          add(
            `<rect x="${f(x) + 1}" y="${f(y) + 1}" width="${f(Math.min(3, b.x + b.w - 1 - x)) - 2}" height="${f(3) - 2}" fill="${shade([160, 154, 140], 0.8 + r() * 0.3)}"/>`,
          );
      return;
    }
    if (b.kind === 'smithy') {
      rect(inside, 'fill="#6e6252"');
      for (let k = 0; k < 120; k++)
        add(`<circle cx="${f(b.x + r() * b.w)}" cy="${f(b.y + r() * b.h)}" r="${(1 + r() * 3).toFixed(1)}" fill="#4a4036" opacity="0.6"/>`);
      return;
    }
    /* Planks running east–west, staggered joins. */
    rect(inside, 'fill="#7a5a3a"');
    for (let y = b.y + 1; y < b.y + b.h - 1; y += 1.5) {
      let x = b.x + 1 - r() * 6;
      while (x < b.x + b.w - 1) {
        const len = 5 + r() * 7;
        const x0 = Math.max(x, b.x + 1);
        const x1 = Math.min(x + len, b.x + b.w - 1);
        if (x1 > x0)
          add(
            `<rect x="${f(x0) + 0.5}" y="${f(y) + 0.5}" width="${f(x1 - x0) - 1}" height="${f(Math.min(1.5, b.y + b.h - 1 - y)) - 1}" fill="${shade([150, 112, 72], 0.82 + r() * 0.28)}"/>`,
          );
        x += len;
      }
    }
  }

  function walls(b: Building) {
    const wall = 'fill="#3e2a1a"';
    const cap = 'fill="#6b4a2e"';
    const segs: Box[] = [];
    if (b.open !== 'n') segs.push({ x: b.x, y: b.y, w: b.w, h: 1 });
    if (b.open !== 's') segs.push({ x: b.x, y: b.y + b.h - 1, w: b.w, h: 1 });
    if (b.open !== 'w') segs.push({ x: b.x, y: b.y, w: 1, h: b.h });
    if (b.open !== 'e') segs.push({ x: b.x + b.w - 1, y: b.y, w: 1, h: b.h });
    for (const s of segs) rect(s, wall);
    for (const s of segs) rect({ x: s.x + 0.2, y: s.y + 0.2, w: s.w - 0.4, h: s.h - 0.4 }, cap);
    /* Timber posts at the corners and every 8 ft. */
    for (const s of segs)
      for (let k = 0; k <= Math.max(s.w, s.h); k += 8) {
        const x = s.w > 1 ? Math.min(s.x + k, s.x + s.w - 1) : s.x;
        const y = s.h > 1 ? Math.min(s.y + k, s.y + s.h - 1) : s.y;
        add(`<rect x="${f(x) - 2}" y="${f(y) - 2}" width="${f(1) + 4}" height="${f(1) + 4}" fill="#2a1c10"/>`);
      }
    for (const d of b.doors) door(b, d.side, d.at, d.w, d.open);
    if (b.kind === 'inn') {
      const iw = INN_WALL;
      rect({ x: iw.x, y: iw.y, w: 1, h: iw.h }, wall);
      rect({ x: iw.x + 0.2, y: iw.y, w: 0.6, h: iw.h }, cap);
      door({ ...b, x: iw.x, w: 1 }, 'w', iw.door.at, iw.door.w, iw.door.open);
    }
  }

  function door(b: Box, side: string, at: number, w: number, open: boolean) {
    const along = side === 'n' || side === 's';
    const x = along ? b.x + at : side === 'w' ? b.x : b.x + b.w - 1;
    const y = along ? (side === 'n' ? b.y : b.y + b.h - 1) : b.y + at;
    const gap = { x, y, w: along ? w : 1, h: along ? 1 : w };
    if (!open) {
      rect(gap, 'fill="#8a5a30" stroke="#3a2614" stroke-width="2"');
      for (let k = 1; k < w; k++)
        add(
          along
            ? `<line x1="${f(x + k)}" y1="${f(y)}" x2="${f(x + k)}" y2="${f(y + 1)}" stroke="#4e3420" stroke-width="2"/>`
            : `<line x1="${f(x)}" y1="${f(y + k)}" x2="${f(x + 1)}" y2="${f(y + k)}" stroke="#4e3420" stroke-width="2"/>`,
        );
      return;
    }
    rect(gap, 'fill="#5e4a34"');
    /* The leaf swung inward against the wall. */
    const inward = side === 'n' || side === 'w' ? 1 : -1;
    const leaf = along ? { x, y: y + (inward > 0 ? 1 : -w + 1), w: 0.6, h: w - 0.4 } : { x: x + (inward > 0 ? 1 : -w + 1), y, w: w - 0.4, h: 0.6 };
    rect(leaf, 'fill="#8a5a30" stroke="#3a2614" stroke-width="1.5"');
  }

  function furnish() {
    const table = (x: number, y: number, rad: number) => {
      add(`<circle cx="${f(x + 0.3)}" cy="${f(y + 0.4)}" r="${f(rad)}" fill="#000" opacity="0.3" filter="url(#edge)"/>`);
      add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(rad)}" fill="#6b4a2a" stroke="#3a2614" stroke-width="2"/>`);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + 0.4;
        add(
          `<circle cx="${f(x + Math.cos(a) * (rad + 1.1))}" cy="${f(y + Math.sin(a) * (rad + 1.1))}" r="${f(0.55)}" fill="#5a3c22" stroke="#2e1e10" stroke-width="1.5"/>`,
        );
      }
    };
    const bed = (x: number, y: number, w: number, h: number, quilt: string) => {
      rect({ x, y, w, h }, 'fill="#5a3c22" stroke="#2e1e10" stroke-width="2"');
      rect({ x: x + 0.3, y: y + 0.3, w: w - 0.6, h: 1.4 }, 'fill="#e8dfc8"');
      rect({ x: x + 0.3, y: y + 1.9, w: w - 0.6, h: h - 2.2 }, `fill="${quilt}"`);
    };
    const hearth = (x: number, y: number) => {
      add(`<rect x="${f(x)}" y="${f(y)}" width="${f(4)}" height="${f(2.2)}" fill="#7d786d" stroke="#3d3a35" stroke-width="2"/>`);
      add(`<rect x="${f(x + 0.8)}" y="${f(y + 0.5)}" width="${f(2.4)}" height="${f(1.2)}" fill="url(#coals)"/>`);
    };
    const barrel = (x: number, y: number) => {
      add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(1)}" fill="#7a5230" stroke="#2e1e10" stroke-width="2"/>`);
      add(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.6)}" fill="none" stroke="#3a3a3a" stroke-width="1.5"/>`);
    };
    /* Cottages: a hearth on the back wall, a bed, a table. */
    for (const b of BUILDINGS.filter((x) => x.kind === 'cottage')) {
      hearth(b.x + b.w / 2 - 2, b.y + 1);
      bed(b.x + 2, b.y + 2.5, 4.5, 7, ['#8a3a2a', '#3a5a7a', '#6a7a3a', '#7a4a6a'][Math.floor(r() * 4)]!);
      table(b.x + b.w - 7, b.y + b.h - 7, 2);
      barrel(b.x + b.w - 3, b.y + 3);
    }
    /* The inn: the bar (it blocks), tables in the common room, beds in the back room. */
    const inn = BUILDINGS.find((b) => b.kind === 'inn')!;
    rect(COUNTER, 'fill="#5a3c22" stroke="#2e1e10" stroke-width="2"');
    rect({ x: COUNTER.x + 0.3, y: COUNTER.y + 0.3, w: COUNTER.w - 0.6, h: 0.6 }, 'fill="#8a6440"');
    for (const [x, y] of [
      [128, 117],
      [140, 116],
      [128, 129],
      [141, 131],
    ] as const)
      table(x, y, 2);
    for (let k = 0; k < 4; k++) barrel(inn.x + 3 + k * 2.4, inn.y + 3.2);
    hearth(inn.x + 30, inn.y + 1);
    bed(INN_WALL.x + 3, inn.y + 3, 5, 8, '#7a3a3a');
    bed(INN_WALL.x + 11, inn.y + 3, 5, 8, '#3a5a6a');
    bed(INN_WALL.x + 3, inn.y + inn.h - 11, 5, 8, '#5a6a3a');
    bed(INN_WALL.x + 11, inn.y + inn.h - 11, 5, 8, '#6a5a3a');
    /* The chapel: the altar (it blocks) and pews. */
    const ch = BUILDINGS.find((b) => b.kind === 'chapel')!;
    rect(ALTAR, 'fill="#cfc8b6" stroke="#6a6458" stroke-width="2"');
    rect({ x: ALTAR.x + 3.5, y: ALTAR.y + 0.6, w: 3, h: 1.8 }, 'fill="#c9a24a"');
    for (let y = ch.y + 9; y < ch.y + ch.h - 6; y += 4)
      for (const x of [ch.x + 3, ch.x + ch.w / 2 + 2]) rect({ x, y, w: ch.w / 2 - 5, h: 1.4 }, 'fill="#6b4a2a" stroke="#3a2614" stroke-width="1.5"');
    /* The smithy: the forge's coals (hazard), the anvil (it blocks), a quench tub. */
    rect({ x: FORGE.x - 0.8, y: FORGE.y - 0.8, w: FORGE.w + 1.6, h: FORGE.h + 1.6 }, 'fill="#5d5950" stroke="#2e2c28" stroke-width="3"');
    rect(FORGE, 'fill="url(#coals)"');
    add(`<circle cx="${f(ANVIL.x)}" cy="${f(ANVIL.y)}" r="${f(ANVIL.r)}" fill="#3a3a3e" stroke="#18181a" stroke-width="2"/>`);
    add(`<rect x="${f(ANVIL.x - 1.4)}" y="${f(ANVIL.y - 0.5)}" width="${f(2.8)}" height="${f(1)}" rx="4" fill="#5a5a60"/>`);
    add(`<circle cx="${f(146)}" cy="${f(50)}" r="${f(1.6)}" fill="#2c4a5a" stroke="#5a3c22" stroke-width="4"/>`);
    /* The mill: millstones and sacks of grain. */
    const mill = BUILDINGS.find((b) => b.kind === 'mill')!;
    add(`<circle cx="${f(mill.x + 12)}" cy="${f(mill.y + 12)}" r="${f(5)}" fill="#8b857a" stroke="#4d4a44" stroke-width="3"/>`);
    add(`<circle cx="${f(mill.x + 12)}" cy="${f(mill.y + 12)}" r="${f(1)}" fill="#4d4a44"/>`);
    for (let k = 0; k < 6; k++)
      add(
        `<ellipse cx="${f(mill.x + 22 + (k % 3) * 2.4)}" cy="${f(mill.y + 4 + Math.floor(k / 3) * 2.6)}" rx="${f(1.1)}" ry="${f(1.3)}" fill="#cbb98e" stroke="#8a7650" stroke-width="1.5"/>`,
      );
  }
}
