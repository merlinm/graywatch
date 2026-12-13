import { blob, disc, ellipse, minus, Plan, path, rect, type PlannedMap } from './plan';

/* A fence: a rail one foot wide round a rectangle, with gates left open on the sides given. */
function fence(p: Plan, x: number, y: number, w: number, h: number, gates: { side: 'n' | 's' | 'e' | 'w'; at: number; w?: number }[]) {
  p.block(rect(x, y, w, 1), 'timber')
    .block(rect(x, y + h - 1, w, 1), 'timber')
    .block(rect(x, y, 1, h), 'timber')
    .block(rect(x + w - 1, y, 1, h), 'timber');
  for (const g of gates) {
    const gw = g.w ?? 6;
    const r =
      g.side === 'n'
        ? rect(x + g.at, y, gw, 1)
        : g.side === 's'
          ? rect(x + g.at, y + h - 1, gw, 1)
          : g.side === 'w'
            ? rect(x, y + g.at, 1, gw)
            : rect(x + w - 1, y + g.at, 1, gw);
    p.floor(r, 'dirt');
  }
}

/** A farming village where two roads meet: a tavern, a smithy, cottages, a pond, fields and a knoll. */
export const CROSSROADS_VILLAGE: PlannedMap = {
  id: 'crossroads-village',
  name: 'Crossroads village',
  width: 300,
  height: 300,
  about: 'A farming hamlet where two roads cross: a tavern and a smithy on the green, cottages, a duck pond, fenced fields and a lookout knoll.',
  plan: () => {
    const p = new Plan({ w: 300, h: 300, ground: 'grass', light: 'bright', seed: 301 });
    /* Meadow patches to break up the grass. */
    p.paint(blob(60, 230, 40, 31, 0.4), 'meadow').paint(blob(250, 60, 35, 32, 0.4), 'meadow');
    /* The roads and the green where they meet. */
    p.floor(
      path(
        [
          [146, 0],
          [150, 120],
          [150, 180],
          [156, 300],
        ],
        14,
      ),
      'road',
    );
    p.floor(
      path(
        [
          [0, 142],
          [120, 150],
          [180, 150],
          [300, 158],
        ],
        14,
      ),
      'road',
    );
    p.floor(disc(150, 150, 24), 'cobble');
    p.prop('well', 150, 150, { r: 4 });
    /* The tavern: a common room with a hearth and a bar, a kitchen behind. */
    const tav = rect(172, 92, 64, 44);
    p.room(tav, {
      floor: 'planks',
      wall: 'timber',
      doors: [
        { side: 's', at: 14, w: 5, open: true },
        { side: 'e', at: 30 },
      ],
    });
    p.wall(rect(173, 114, 33, 1), 'timber').wall(rect(205, 93, 1, 21), 'timber');
    p.door(rect(190, 114, 5, 1));
    p.block(rect(210, 100, 2, 22), 'planks');
    p.prop('shelf', 222, 94, { w: 12 }).prop('barrel', 230, 98).prop('barrel', 230, 103).prop('barrel', 230, 108);
    for (const [x, y] of [
      [182, 124],
      [196, 126],
      [222, 126],
    ] as const)
      p.prop('roundtable', x, y)
        .prop('chair', x - 4, y)
        .prop('chair', x + 4, y);
    p.prop('table', 220, 116).prop('brazier', 176, 128);
    p.prop('table', 186, 100, { w: 6, h: 3 }).prop('crate', 178, 96).prop('barrel', 198, 97);
    p.prop('cart', 245, 110).prop('haystack', 252, 125);
    /* The smithy: a stone shop, its forge open to a yard on the road. */
    p.room(rect(92, 162, 40, 30), {
      floor: 'flagstone',
      wall: 'stonewall',
      t: 2,
      doors: [
        { side: 'n', at: 26, w: 6, open: true },
        { side: 'w', at: 12 },
      ],
    });
    p.prop('forge', 104, 176, { w: 8, h: 5 }).prop('anvil', 114, 178).prop('anvil', 104, 184);
    p.prop('barrel', 127, 168).prop('crate', 126, 186).prop('shelf', 112, 165, { w: 10 });
    p.floor(rect(80, 192, 52, 14), 'dirt');
    p.prop('cart', 92, 198, { rot: 90 }).prop('crate', 120, 199).prop('crate', 124, 201);
    /* Cottages along the roads, each with a door to the road. */
    const cot: [number, number, number, number, 'n' | 's' | 'e' | 'w'][] = [
      [96, 100, 30, 22, 's'],
      [100, 52, 26, 20, 'e'],
      [176, 40, 28, 22, 'w'],
      [172, 176, 26, 22, 'n'],
      [40, 108, 28, 20, 's'],
      [176, 240, 26, 20, 'w'],
    ];
    for (const [x, y, w, h, side] of cot) {
      p.room(rect(x, y, w, h), {
        floor: 'planks',
        wall: 'timber',
        doors: [{ side, at: side === 'n' || side === 's' ? Math.floor(w / 2) - 2 : Math.floor(h / 2) - 2, open: side === 'w' }],
      });
      p.prop('bed', x + 4, y + 6)
        .prop('table', x + w - 8, y + h - 6, { w: 6, h: 3 })
        .prop('chest', x + 9, y + 3);
    }
    /* The duck pond, its deep middle and reeds. */
    p.water(blob(64, 60, 26, 33, 0.3));
    p.water(blob(64, 60, 14, 34, 0.25), true);
    p.scatter('reeds', blob(64, 60, 27, 33, 0.3), 9, { gap: 7, onlyOn: '~' });
    /* Fields to the south-east and south-west, fenced, with gates on the lanes. */
    p.paint(rect(207, 191, 78, 44), 'dirt');
    for (let y = 194; y < 232; y += 8) p.rough(rect(210, y, 72, 5), 'crops');
    fence(p, 206, 190, 80, 46, [
      { side: 'w', at: 20 },
      { side: 'n', at: 36 },
    ]);
    fence(p, 212, 248, 72, 40, [{ side: 'n', at: 10 }]);
    p.scatter('haystack', rect(217, 252, 62, 32), 5, { gap: 14 });
    p.paint(rect(15, 213, 78, 48), 'dirt');
    for (let x = 18; x < 90; x += 9) p.rough(rect(x, 216, 5, 42), 'crops');
    fence(p, 14, 212, 80, 50, [
      { side: 'e', at: 20 },
      { side: 'n', at: 36 },
    ]);
    p.floor(rect(94, 232, 58, 6), 'dirt');
    /* The lookout knoll: a hill to the north-east, steps up its south side. */
    p.level(rect(0, 0, 300, 300), 'low');
    p.level(ellipse(252, 52, 30, 22), 'high');
    p.stairs(rect(248, 70, 8, 10));
    p.paint(ellipse(252, 52, 28, 20), 'meadow');
    p.prop('statue', 252, 48).prop('bench', 252, 56);
    /* Trees round the edges, bushes by the cottages. */
    p.scatter('tree', rect(0, 0, 300, 30), 10, { gap: 16, r: [6, 9] });
    p.scatter('tree', rect(0, 262, 200, 38), 7, { gap: 16, r: [6, 9] });
    p.scatter('tree', rect(262, 80, 38, 100), 4, { gap: 16, r: [6, 9] });
    p.scatter('tree', rect(0, 160, 80, 45), 4, { gap: 16, r: [6, 8] });
    p.scatter('bush', minus(rect(80, 30, 140, 110), rect(170, 90, 68, 48), rect(94, 50, 34, 26), rect(94, 98, 34, 26), rect(174, 38, 32, 26)), 10, { gap: 10 });
    p.prop('cart', 135, 128, { rot: 80 }).prop('haystack', 128, 136);
    return p;
  },
};
