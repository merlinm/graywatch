import { blob, Plan, rect, type PlannedMap } from './plan';

const SIDE = 1000;
const N = 25;
const CELL = SIDE / N;
const PASS = 8;

/** A maze of narrow burial passages with chambers along the way. */
export const CATACOMBS: PlannedMap = {
  id: 'catacombs',
  name: 'Catacombs',
  width: SIDE,
  height: SIDE,
  about:
    'Miles of narrow burial passages, 200 squares a side: a true maze with a few loops, bones in the wall niches, iron gates, a dozen burial chambers and ossuaries, a waterlogged reach to the west, and the old kings’ tomb in the north-east.',
  plan: () => {
    const p = new Plan({ w: SIDE, h: SIDE, ground: 'flagstone', solid: 'rock', light: 'dark', seed: 1002 });
    const r = p.r;
    const at = (i: number, j: number) => [i * CELL + CELL / 2, j * CELL + CELL / 2] as const;
    /* A maze by depth-first carving; then some walls knocked through for loops. */
    const seen = new Uint8Array(N * N);
    /* The kings' tomb takes cells 19-23 across, 2-5 down: the maze goes round it. */
    for (let j = 2; j <= 5; j++) for (let i = 19; i <= 23; i++) seen[j * N + i] = 1;
    const open: [number, number, number, number][] = [];
    const stack: [number, number][] = [[Math.floor(N / 2), 0]];
    seen[Math.floor(N / 2)] = 1;
    while (stack.length) {
      const [i, j] = stack[stack.length - 1]!;
      const next = (
        [
          [i + 1, j],
          [i - 1, j],
          [i, j + 1],
          [i, j - 1],
        ] as [number, number][]
      ).filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N && !seen[b * N + a]);
      if (!next.length) {
        stack.pop();
        continue;
      }
      const [a, b] = next[Math.floor(r() * next.length)]!;
      seen[b * N + a] = 1;
      open.push([i, j, a, b]);
      stack.push([a, b]);
    }
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        if (i < N - 1 && r() < 0.08) open.push([i, j, i + 1, j]);
        if (j < N - 1 && r() < 0.08) open.push([i, j, i, j + 1]);
      }
    const h = PASS / 2;
    for (const [i, j, a, b] of open) {
      const [x0, y0] = at(i, j);
      const [x1, y1] = at(a, b);
      p.floor(rect(Math.min(x0, x1) - h, Math.min(y0, y1) - h, Math.abs(x1 - x0) + PASS, Math.abs(y1 - y0) + PASS), 'flagstone');
      const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
      const roll = r();
      /* An iron gate across some passages; niches of bones in the sides of others. */
      if (roll < 0.06) p.door(y0 === y1 ? rect(mx, my - h, 1, PASS) : rect(mx - h, my, PASS, 1));
      else if (roll < 0.3) {
        const niche = y0 === y1 ? rect(mx - 3, my - h - 4, 6, 4) : rect(mx - h - 4, my - 3, 4, 6);
        p.floor(niche, 'flagstone');
        p.prop('bones', y0 === y1 ? mx : mx - h - 2, y0 === y1 ? my - h - 2 : my, { r: 1.5 });
      }
    }
    /* The way down: steps from the north edge into the maze. */
    const [ex] = at(Math.floor(N / 2), 0);
    p.floor(rect(ex - 5, 0, 10, CELL / 2), 'flagstone').paint(rect(ex - 5, 0, 10, 12), 'stairs');

    /* Burial chambers over the maze, two or three cells across: the passages run into them. */
    const chambers: { x: number; y: number; w: number; h: number; kind: number }[] = [];
    for (let k = 0; k < 14 && chambers.length < 12; k++) {
      const s = 2 + Math.floor(r() * 2);
      const i = 1 + Math.floor(r() * (N - s - 2));
      const j = 2 + Math.floor(r() * (N - s - 3));
      const c = { x: i * CELL + 8, y: j * CELL + 8, w: s * CELL - 16, h: s * CELL - 16, kind: chambers.length % 4 };
      if (c.x + c.w > 740 && c.y < 260) continue;
      if (chambers.some((o) => c.x < o.x + o.w + 30 && o.x < c.x + c.w + 30 && c.y < o.y + o.h + 30 && o.y < c.y + c.h + 30)) continue;
      chambers.push(c);
    }
    for (const c of chambers) {
      p.floor(rect(c.x, c.y, c.w, c.h), c.kind === 2 ? 'tile' : 'flagstone');
      const midX = c.x + c.w / 2;
      const midY = c.y + c.h / 2;
      if (c.kind === 0) for (let x = c.x + 8; x < c.x + c.w - 6; x += 10) for (let y = c.y + 10; y < c.y + c.h - 8; y += 14) p.prop('sarcophagus', x, y);
      else if (c.kind === 1) {
        p.scatter('bones', rect(c.x + 4, c.y + 4, c.w - 8, c.h - 8), 14, { gap: 6, r: [1.5, 3] });
        p.prop('shelf', midX, c.y + 3, { w: c.w - 12, h: 2 }).prop('shelf', midX, c.y + c.h - 3, { w: c.w - 12, h: 2 });
      } else if (c.kind === 2) {
        p.prop('altar', midX, c.y + 8)
          .prop('brazier', midX - 8, c.y + 8)
          .prop('brazier', midX + 8, c.y + 8);
        p.prop('rug', midX, midY + 6, { w: 8, h: c.h - 26, tint: '#3d2c52' });
      } else {
        for (const [dx, dy] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const)
          p.prop('column', midX + dx * (c.w / 2 - 10), midY + dy * (c.h / 2 - 10), { r: 2.5 });
        p.rough(blob(midX, midY, Math.min(c.w, c.h) / 4, c.x, 0.4), 'rubble');
      }
    }
    /* The old kings' tomb: a great vault in the north-east, behind a pair of doors. */
    const tomb = { x: 768, y: 88, w: 184, h: 144 };
    p.floor(rect(at(18, 3)[0] - 4, at(18, 3)[1] - 4, tomb.x + 4 - at(18, 3)[0] + 4, 8), 'flagstone');
    p.floor(rect(at(21, 6)[0] - 4, tomb.y + tomb.h - 4, 8, at(21, 6)[1] - tomb.y - tomb.h + 8), 'flagstone');
    p.room(rect(tomb.x, tomb.y, tomb.w, tomb.h), {
      wall: 'stonewall',
      t: 3,
      floor: 'marble',
      doors: [
        { side: 'w', at: at(18, 3)[1] - 4 - tomb.y, w: 8 },
        { side: 's', at: at(21, 6)[0] - 4 - tomb.x, w: 8 },
      ],
    });
    for (let x = tomb.x + 24; x < tomb.x + tomb.w - 16; x += 28) for (const y of [tomb.y + 24, tomb.y + tomb.h - 24]) p.prop('column', x, y, { r: 3 });
    p.prop('sarcophagus', tomb.x + tomb.w / 2, tomb.y + tomb.h / 2, { w: 6, h: 10 });
    for (const dx of [-30, 30]) p.prop('statue', tomb.x + tomb.w / 2 + dx, tomb.y + tomb.h / 2, { r: 3 });
    p.prop('hoard', tomb.x + tomb.w - 20, tomb.y + tomb.h / 2, { r: 4 });
    for (const dx of [-12, 12]) p.prop('brazier', tomb.x + tomb.w / 2 + dx, tomb.y + 12);
    /* A waterlogged reach to the west: knee-deep over the passages there. */
    p.water(blob(150, 620, 150, 21, 0.3));
    return p;
  },
};
