import { blob, disc, minus, Plan, rect, wander, type PlannedMap } from './plan';

const SIDE = 1000;
/* Streets: centre lines and widths, north-south then east-west, inside the wall (30 to 970). */
const NS: [number, number][] = [
  [140, 14],
  [260, 14],
  [380, 14],
  [500, 24],
  [620, 14],
  [740, 14],
  [860, 14],
];
const EW: [number, number][] = [
  [150, 14],
  [300, 24],
  [440, 14],
  [568, 16],
  [672, 16],
  [800, 14],
  [900, 14],
];
const IN0 = 30;
const IN1 = 970;
type R = { x: number; y: number; w: number; h: number };
const overlaps = (a: R, b: R) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A walled city: streets and houses, a river and its docks, a market plaza, a keep, a temple. */
export const WALLED_CITY: PlannedMap = {
  id: 'walled-city',
  name: 'Walled city',
  width: SIDE,
  height: SIDE,
  about:
    'A whole walled city, 200 squares a side: a curtain wall with towers and four gates, two avenues meeting at a market plaza with its fountain, a river with three bridges and busy docks, streets of houses and shops each with its door, a castle keep with its great hall, a temple, a park and a graveyard.',
  plan: () => {
    const p = new Plan({ w: SIDE, h: SIDE, ground: 'cobble', light: 'bright', seed: 1005 });
    const r = p.r;
    /* Outside the walls, a strip of grass; the curtain wall, its corner towers and four gates. */
    p.floor(minus(rect(0, 0, SIDE, SIDE), rect(20, 20, SIDE - 40, SIDE - 40)), 'grass');
    p.wall(minus(rect(20, 20, SIDE - 40, SIDE - 40), rect(IN0, IN0, IN1 - IN0, IN1 - IN0)), 'stonewall');
    for (const [x, y] of [
      [25, 25],
      [975, 25],
      [25, 975],
      [975, 975],
    ] as const)
      p.wall(disc(x, y, 18), 'stonewall');
    for (const g of [rect(488, 20, 24, 10), rect(488, 970, 24, 10), rect(20, 288, 10, 24), rect(970, 288, 10, 24)]) p.door(g, true);
    for (const [x, y] of [
      [470, 25],
      [530, 25],
      [470, 975],
      [530, 975],
      [25, 270],
      [25, 330],
      [975, 270],
      [975, 330],
    ] as const)
      p.wall(disc(x, y, 9), 'stonewall');

    /* Streets: the avenues paved as road. */
    for (const [c, w] of NS) if (w > 20) p.paint(rect(c - w / 2, IN0, w, IN1 - IN0), 'road');
    for (const [c, w] of EW) if (w > 20) p.paint(rect(IN0, c - w / 2, IN1 - IN0, w), 'road');
    /* The river, west to east between the quays; three bridges. */
    p.water(
      wander(
        [
          [0, 620],
          [300, 612],
          [700, 626],
          [1000, 618],
        ],
        64,
        701,
        0.08,
      ),
    );
    p.water(
      wander(
        [
          [0, 620],
          [300, 612],
          [700, 626],
          [1000, 618],
        ],
        40,
        702,
        0.08,
      ),
      true,
    );
    for (const x of [260, 500, 740]) {
      p.floor(rect(x - 10, 576, 20, 88), 'flagstone');
      p.block(rect(x - 12, 580, 2, 80), 'stonewall').block(rect(x + 10, 580, 2, 80), 'stonewall');
    }

    /* The great places, kept out of the house blocks. */
    const plaza = { x: 400, y: 200, w: 200, h: 200 };
    const keep = { x: 650, y: 44, w: 300, h: 230 };
    const temple = { x: 40, y: 40, w: 210, h: 240 };
    const park = { x: 40, y: 690, w: 330, h: 270 };
    const graves = { x: 760, y: 820, w: 200, h: 140 };
    const docks = { x: IN0, y: 560, w: IN1 - IN0, h: 120 };
    const reserved = [plaza, keep, temple, park, graves, docks];

    /* The house blocks between the streets: a row of lots on each street side, each with its door on the street. */
    const cuts = (lines: [number, number][]) => {
      const edges = [IN0, ...lines.flatMap(([c, w]) => [c - w / 2, c + w / 2]), IN1];
      const out: [number, number][] = [];
      for (let k = 0; k < edges.length; k += 2) out.push([edges[k]!, edges[k + 1]!]);
      return out;
    };
    for (const [x0, x1] of cuts(NS))
      for (const [y0, y1] of cuts(EW)) {
        const b = { x: x0 + 2, y: y0 + 2, w: x1 - x0 - 4, h: y1 - y0 - 4 };
        if (b.w < 30 || b.h < 30 || reserved.some((q) => overlaps(q, b))) continue;
        const rows = b.h >= 70 ? 2 : 1;
        const depth = rows === 2 ? Math.floor(b.h / 2) - 4 : b.h - 8;
        for (let row = 0; row < rows; row++) {
          const y = row === 0 ? b.y : b.y + b.h - depth;
          /* Doors on the street; where the curtain wall stands in front, on the lane behind instead. */
          const face = row === 0 ? (b.y - 2 === IN0 ? 's' : 'n') : b.y + b.h + 2 === IN1 ? 'n' : 's';
          for (let x = b.x; x + 22 <= b.x + b.w;) {
            const w = Math.min(b.x + b.w - x, 22 + Math.floor(r() * 4) * 6);
            /* The last lot takes what is left. */
            const lotW = b.x + b.w - x - w < 22 ? b.x + b.w - x : w;
            const lot = rect(x, y, lotW, depth);
            const shop = r() < 0.25;
            p.room(lot, {
              wall: r() < 0.5 ? 'brick' : 'timber',
              floor: shop ? 'flagstone' : 'planks',
              doors: [{ side: face, at: Math.floor(lotW / 2) - 2, w: 4 }],
            });
            const mx = x + lotW / 2;
            const my = y + depth / 2;
            if (shop) p.prop('table', mx, my, { w: Math.min(10, lotW - 8), h: 3 }).prop('crate', x + 4, face === 'n' ? y + depth - 5 : y + 5);
            else {
              p.prop('bed', x + 4, face === 'n' ? y + depth - 6 : y + 6);
              if (r() < 0.6) p.prop('roundtable', mx + 3, my);
              if (r() < 0.4) p.prop('barrel', x + lotW - 4, face === 'n' ? y + depth - 4 : y + 4);
            }
            x += lotW;
          }
        }
      }

    /* The market plaza: flagstones, the fountain, stalls round it, a statue. */
    p.paint(rect(plaza.x, plaza.y, plaza.w, plaza.h), 'flagstone');
    p.prop('fountain', 500, 300, { r: 10 });
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 2 * Math.PI + 0.2;
      if (Math.abs(Math.cos(a)) > 0.92 || Math.abs(Math.sin(a)) > 0.92) continue;
      p.prop('stall', 500 + 70 * Math.cos(a), 300 + 70 * Math.sin(a), { rot: (a * 180) / Math.PI + 90, tint: ['#a33', '#36a', '#a83', '#393'][k % 4] });
    }
    p.prop('statue', 430, 230, { r: 3 }).prop('cart', 570, 370, { rot: 30 }).prop('well', 430, 370);

    /* The keep: its own wall and towers, a courtyard, the great hall, stables. */
    p.room(rect(keep.x, keep.y, keep.w, keep.h), { wall: 'stonewall', t: 6, floor: 'flagstone', doors: [{ side: 'w', at: 96, w: 14, open: true }] });
    for (const [x, y] of [
      [keep.x + 4, keep.y + 4],
      [keep.x + keep.w - 4, keep.y + 4],
      [keep.x + 4, keep.y + keep.h - 4],
      [keep.x + keep.w - 4, keep.y + keep.h - 4],
    ] as const)
      p.wall(disc(x, y, 14), 'stonewall');
    const hall = { x: 730, y: 70, w: 190, h: 100 };
    p.room(rect(hall.x, hall.y, hall.w, hall.h), { wall: 'stonewall', t: 3, floor: 'marble', doors: [{ side: 's', at: 89, w: 12 }] });
    for (let x = hall.x + 24; x < hall.x + hall.w - 16; x += 24) for (const y of [hall.y + 22, hall.y + hall.h - 22]) p.prop('column', x, y, { r: 2.5 });
    p.prop('throne', hall.x + hall.w / 2, hall.y + 10).prop('rug', hall.x + hall.w / 2, hall.y + 56, { w: 12, h: 80, tint: '#2f3f8a' });
    p.prop('table', hall.x + 60, hall.y + 50, { w: 30, h: 5 }).prop('table', hall.x + 130, hall.y + 50, { w: 30, h: 5 });
    p.room(rect(680, 200, 90, 50), { wall: 'timber', floor: 'dirt', doors: [{ side: 'n', at: 40, w: 10, open: true }] });
    p.prop('haystack', 700, 225).prop('haystack', 745, 230).prop('well', 860, 220).prop('anvil', 900, 200).prop('forge', 915, 210);

    /* The temple: a pillared nave in a walled garden. */
    p.paint(rect(temple.x, temple.y, temple.w, temple.h), 'grass');
    p.room(rect(70, 60, 150, 190), { wall: 'stonewall', t: 3, floor: 'marble', doors: [{ side: 's', at: 69, w: 12, open: true }] });
    for (let y = 90; y < 230; y += 26) for (const x of [110, 180]) p.prop('column', x, y, { r: 3 });
    p.prop('altar', 145, 78).prop('brazier', 130, 78).prop('brazier', 160, 78).prop('rug', 145, 160, { w: 10, h: 140, tint: '#d8c070' });
    p.scatter('tree', minus(rect(temple.x, temple.y, temple.w, temple.h), rect(66, 56, 158, 230)), 8, { gap: 20 });

    /* The park: lawns, trees, hedges and a pond. */
    p.paint(rect(park.x, park.y, park.w, park.h), 'grass');
    p.water(blob(200, 830, 40, 703, 0.25));
    p.scatter('tree', rect(park.x, park.y, park.w, park.h), 40, { gap: 22, r: [5, 8] });
    p.scatter('bush', rect(park.x, park.y, park.w, park.h), 25, { gap: 12 });
    p.line(60, 760, 160, 760, { t: 2, wall: 'hedge' }).line(240, 760, 340, 760, { t: 2, wall: 'hedge' });
    p.prop('bench', 200, 880).prop('bench', 120, 740).prop('statue', 300, 900, { r: 3 });

    /* The graveyard: a low wall, headstones, a chapel. */
    p.paint(rect(graves.x, graves.y, graves.w, graves.h), 'grass');
    p.block(
      minus(rect(graves.x, graves.y, graves.w, graves.h), rect(graves.x + 2, graves.y + 2, graves.w - 4, graves.h - 4), rect(graves.x + 90, graves.y, 20, 2)),
      'stonewall',
    );
    p.scatter('gravestone', rect(graves.x + 6, graves.y + 30, graves.w - 70, graves.h - 36), 40, { gap: 7 });
    p.room(rect(graves.x + graves.w - 56, graves.y + 20, 46, 60), { wall: 'stonewall', floor: 'flagstone', doors: [{ side: 'w', at: 28, w: 4 }] });
    p.prop('altar', graves.x + graves.w - 33, graves.y + 30);
    p.scatter('deadtree', rect(graves.x, graves.y, graves.w, graves.h), 4, { gap: 30 });

    /* The docks: planked quays on both banks, boats, cargo. */
    p.paint(rect(IN0, 576, IN1 - IN0, 12), 'planks').paint(rect(IN0, 652, IN1 - IN0, 12), 'planks');
    for (const x of [100, 380, 620, 880]) p.prop('boat', x, 608, { rot: 90 });
    p.scatter('crate', rect(IN0, 562, IN1 - IN0, 22), 24, { gap: 12 });
    p.scatter('barrel', rect(IN0, 656, IN1 - IN0, 20), 20, { gap: 12 });
    return p;
  },
};
