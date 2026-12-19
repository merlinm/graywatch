import { corridor, cx, cy, inset, joinAll, type Box } from './big';
import { blob, disc, Plan, rect, type PlannedMap } from './plan';

const SIDE = 1000;
const N = 7;
const CELL = 140;
const EDGE = (SIDE - N * CELL) / 2;

type Theme = 'hall' | 'barracks' | 'store' | 'shrine' | 'crypt' | 'rubble' | 'pit' | 'cell' | 'library';
const THEMES: Theme[] = ['hall', 'barracks', 'store', 'shrine', 'crypt', 'rubble', 'pit', 'cell', 'library', 'store', 'barracks', 'hall'];

/** A dungeon on the grandest scale: halls on a web of corridors, a flooded quarter, a throne hall at the heart. */
export const SUNKEN_FORTRESS: PlannedMap = {
  id: 'sunken-fortress',
  name: 'Sunken fortress',
  width: SIDE,
  height: SIDE,
  about:
    'A vast underground stronghold, 200 squares a side: some fifty halls, barracks, shrines, crypts and storerooms on a web of corridors, a flooded quarter to the south-east, and a pillared throne hall at its heart.',
  plan: () => {
    const p = new Plan({ w: SIDE, h: SIDE, ground: 'flagstone', solid: 'stonewall', light: 'dark', seed: 1001 });
    const r = p.r;
    const mid = Math.floor(N / 2);
    /* A room in each cell of the lattice, of its own size and place; the middle one is the throne hall. */
    const rooms: Box[] = [];
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const big = i === mid && j === mid;
        const w = big ? 120 : 36 + Math.floor(r() * 9) * 8;
        const h = big ? 120 : 36 + Math.floor(r() * 9) * 8;
        const x = EDGE + i * CELL + 10 + Math.floor(r() * (CELL - 20 - w + 1));
        const y = EDGE + j * CELL + 10 + Math.floor(r() * (CELL - 20 - h + 1));
        rooms.push({ x, y, w, h });
      }
    for (const b of rooms) p.floor(rect(b.x, b.y, b.w, b.h), 'flagstone');
    /* Corridors between neighbours: every room reached, some loops; most mouths have a door. */
    const edges: [number, number, number][] = [];
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        if (i < N - 1) edges.push([j * N + i, j * N + i + 1, r()]);
        if (j < N - 1) edges.push([j * N + i, (j + 1) * N + i, r()]);
      }
    for (const [a, b] of joinAll(rooms.length, edges, r, 0.3)) {
      const roll = r();
      corridor(p, rooms[a]!, rooms[b]!, { wide: roll < 0.15 ? 15 : 10, doors: roll < 0.55 ? 'shut' : roll < 0.8 ? 'open' : 'none' });
    }
    /* The way in: a stair up to the surface from the middle of the south side. */
    const gate = rooms[(N - 1) * N + mid]!;
    p.floor(rect(cx(gate) - 7, gate.y + gate.h, 15, SIDE - gate.y - gate.h), 'flagstone');
    p.paint(rect(cx(gate) - 7, SIDE - 20, 15, 20), 'stairs');
    p.door(rect(cx(gate) - 7, gate.y + gate.h, 15, 1), true);

    /* The throne hall: two rows of columns, a dais, braziers. */
    const throne = rooms[mid * N + mid]!;
    for (let k = 0; k < 6; k++) for (const dx of [-30, 30]) p.prop('column', cx(throne) + dx, throne.y + 18 + k * 17, { r: 3 });
    p.paint(rect(cx(throne) - 20, throne.y + 4, 40, 14), 'marble');
    p.prop('throne', cx(throne), throne.y + 10).prop('rug', cx(throne), cy(throne) + 10, { w: 16, h: 80, tint: '#7a2430' });
    for (const dx of [-14, 14]) p.prop('brazier', cx(throne) + dx, throne.y + 12);
    p.prop('statue', throne.x + 8, throne.y + 8).prop('statue', throne.x + throne.w - 8, throne.y + 8);

    /* Whether any foot of a row of w feet is open (a corridor's mouth). */
    const opening = (x: number, y: number, w: number) => Array.from({ length: w }, (_, k) => p.terrain[y * SIDE + x + k]).some((t) => t !== '#');
    /* The rest by theme. */
    rooms.forEach((b, k) => {
      if (k === mid * N + mid) return;
      const inner = inset(b, 6);
      const area = rect(inner.x, inner.y, inner.w, inner.h);
      const theme = THEMES[Math.floor(r() * THEMES.length)]!;
      switch (theme) {
        case 'hall':
          for (let x = b.x + 10; x < b.x + b.w - 8; x += 16) for (const y of [b.y + 10, b.y + b.h - 10]) p.prop('pillar', x, y, { r: 2 });
          p.prop('table', cx(b), cy(b), { w: Math.min(30, b.w - 20), h: 5 });
          break;
        case 'barracks':
          for (let x = b.x + 6; x < b.x + b.w - 6; x += 8) p.prop('bed', x, b.y + 6).prop('chest', x, b.y + 12);
          p.prop('table', cx(b), cy(b) + 6).prop('barrel', b.x + b.w - 5, b.y + b.h - 5);
          break;
        case 'store':
          p.scatter('crate', area, Math.floor((b.w * b.h) / 220), { gap: 6 });
          p.scatter('barrel', area, Math.floor((b.w * b.h) / 300), { gap: 5 });
          break;
        case 'shrine':
          p.paint(rect(b.x, b.y, b.w, b.h), 'tile');
          p.prop('altar', cx(b), b.y + 8)
            .prop('brazier', cx(b) - 10, b.y + 8)
            .prop('brazier', cx(b) + 10, b.y + 8);
          p.prop('rug', cx(b), cy(b) + 6, { w: 8, h: b.h - 24, tint: '#33406a' });
          break;
        case 'crypt':
          for (let x = b.x + 8; x < b.x + b.w - 8; x += 12) for (let y = b.y + 10; y < b.y + b.h - 8; y += 14) p.prop('sarcophagus', x, y);
          break;
        case 'rubble':
          p.rough(blob(cx(b), cy(b), Math.min(b.w, b.h) / 3, k + 7, 0.4), 'rubble');
          p.scatter('boulder', area, 4, { gap: 10, r: [2, 3.5] });
          break;
        case 'pit':
          p.gap(disc(cx(b), cy(b), Math.min(b.w, b.h) / 2 - 12));
          p.prop('bones', b.x + 6, b.y + 6, { r: 2 });
          break;
        case 'cell':
          /* Cells along the north wall, barred (shut doors). */
          for (let x = b.x; x + 12 <= b.x + b.w; x += 12)
            if (!opening(x, b.y - 1, 13)) p.room(rect(x, b.y, 13, 14), { wall: 'stonewall', floor: 'flagstone', doors: [{ side: 's', at: 4, w: 5 }] });
          p.prop('cage', cx(b), cy(b) + 10).prop('table', b.x + 8, b.y + b.h - 8);
          break;
        case 'library':
          p.paint(rect(b.x, b.y, b.w, b.h), 'planks');
          for (let y = b.y + 8; y < b.y + b.h - 8; y += 10) p.prop('shelf', cx(b) - 10, y).prop('shelf', cx(b) + 10, y);
          p.prop('roundtable', b.x + 8, b.y + b.h - 8);
          break;
      }
      /* A torch by the door of every third room. */
      if (k % 3 === 0) p.prop('torch', b.x + 2, b.y + 2);
    });

    /* The flooded quarter: knee-deep water through the south-east halls and corridors, deep in its sumps. */
    p.water(blob(800, 800, 170, 31, 0.25));
    for (const k of [N * (N - 2) + N - 2, N * (N - 1) + N - 1, N * (N - 2) + N - 1]) p.water(disc(cx(rooms[k]!), cy(rooms[k]!), 8), true);
    return p;
  },
};
