import { disc, minus, path, Plan, rect, union, wander, type PlannedMap, type Shape } from './plan';

/* The feet in both shapes. */
const both = (a: Shape, b: Shape): Shape => ({ box: a.box, has: (x, y) => a.has(x, y) && b.has(x, y) });

/** The fortress holding the pass at night: curtain walls from cliff to cliff, the gatehouse, the yard and its buildings, the dark beacon tower. */
export const GRAY_WATCH: PlannedMap = {
  id: 'gray-watch',
  name: 'The Gray Watch',
  width: 320,
  height: 360,
  about:
    'The stone fortress that holds the pass, by night in deep snow: curtain walls and wall-walks from cliff to cliff, a shut gatehouse on the pass road, barracks, chapel, stables and the commander’s quarters about the yard, the ice cellar stair, and the beacon tower whose High Light stands cold.',
  plan: () => {
    const p = new Plan({ w: 320, h: 360, ground: 'snow', solid: 'rock', light: 'dark', seed: 403 });
    /* The pass above and below the fortress, between cliffs. */
    p.floor(
      wander(
        [
          [168, -10],
          [150, 40],
          [160, 92],
        ],
        150,
        21,
        0.2,
      ),
      'snow',
    );
    p.floor(
      wander(
        [
          [160, 270],
          [172, 320],
          [154, 370],
        ],
        150,
        22,
        0.2,
      ),
      'snow',
    );
    /* The yard. */
    const yard = rect(56, 108, 208, 154);
    p.floor(yard, 'snow');
    /* The curtain walls, cliff to cliff: a parapet, the walk and the inner face. */
    const north = rect(40, 92, 240, 16);
    const south = rect(40, 262, 240, 16);
    p.wall(north).wall(south);
    const walkN = rect(56, 95, 206, 8);
    const walkS = rect(56, 267, 208, 8);
    p.floor(walkN, 'flagstone').floor(walkS, 'flagstone');
    /* Towers where the walls meet the cliffs; the tall beacon tower at the north-east. */
    const towers: [number, number, number][] = [
      [56, 100, 13],
      [262, 100, 18],
      [56, 270, 11],
      [264, 270, 11],
    ];
    for (const [x, y, r] of towers) {
      const shell = minus(disc(x, y, r), disc(x, y, r - 4));
      p.wall(shell);
      p.floor(disc(x, y, r - 4), 'flagstone');
      p.door(both(both(shell, union(walkN, walkS)), rect(60, 0, 200, 360)), true);
    }
    /* The gatehouse on the pass road: a vaulted way, the outer gate shut, the inner open, a guardroom either side. */
    p.wall(rect(134, 78, 52, 38));
    p.floor(rect(153, 78, 14, 38), 'cobble');
    p.door(rect(153, 80, 14, 2));
    p.door(rect(153, 112, 14, 2), true);
    p.floor(rect(137, 84, 13, 26), 'flagstone').floor(rect(170, 84, 13, 26), 'flagstone');
    p.door(rect(150, 94, 3, 4), true).door(rect(167, 94, 3, 4));
    p.prop('table', 143, 100, { w: 4, h: 6 }).prop('chair', 147, 98).prop('chest', 176, 106).prop('barrel', 180, 88).prop('bed', 176, 94, { w: 4, h: 7 });
    p.prop('torch', 151, 78, { unlit: true }).prop('torch', 169, 78, { unlit: true });
    /* The Vale gate in the south wall, barred. */
    p.floor(rect(153, 262, 14, 16), 'cobble');
    p.door(rect(153, 274, 14, 2));
    /* The pass road through both gates; trodden ways across the yard. */
    p.paint(
      path(
        [
          [168, 0],
          [156, 40],
          [160, 78],
        ],
        12,
      ),
      'road',
    );
    p.paint(
      path(
        [
          [160, 278],
          [170, 320],
          [156, 360],
        ],
        12,
      ),
      'road',
    );
    p.paint(
      union(
        path(
          [
            [160, 116],
            [160, 262],
          ],
          10,
        ),
        path(
          [
            [118, 150],
            [204, 150],
          ],
          6,
        ),
        path(
          [
            [114, 220],
            [206, 216],
          ],
          6,
        ),
      ),
      'cobble',
    );
    /* Heights: the yard and gatehouse low; the walls, walks and towers high, climbed by four stairs. */
    p.level(rect(0, 0, 320, 360), 'low');
    p.level(union(north, south, ...towers.map(([x, y, r]) => disc(x, y, r))), 'high');
    p.level(rect(134, 78, 52, 38), 'low').level(rect(153, 262, 14, 16), 'low');
    p.stairs(rect(122, 103, 6, 14)).stairs(rect(192, 103, 6, 14));
    p.stairs(rect(122, 253, 6, 14)).stairs(rect(192, 253, 6, 14));
    /* The barracks: bunks along both walls, a stove, a table. */
    p.room(rect(62, 120, 54, 58), { floor: 'planks', wall: 'stonewall', t: 2, doors: [{ side: 'e', at: 28, w: 4 }] });
    for (const y of [128, 138, 148, 158, 168]) p.prop('bed', 69, y, { w: 6, h: 3.5 }).prop('bed', 109, y, { w: 6, h: 3.5 });
    p.prop('table', 89, 148, { w: 6, h: 12 }).prop('bench', 84, 148, { w: 2, h: 10 }).prop('bench', 94, 148, { w: 2, h: 10 });
    p.prop('chest', 78, 124).prop('chest', 100, 124).prop('shelf', 89, 123, { w: 8, h: 2 });
    p.hazard(rect(87, 172, 4, 3), 'lava');
    p.light(89, 172, { name: 'Barracks stove', bright: 5, dim: 15 });
    /* The stables: stalls along the west, open to the yard. */
    p.room(rect(62, 196, 52, 56), { floor: 'dirt', wall: 'timber', t: 2, doors: [] });
    p.gapIn(rect(112, 206, 2, 34), 'dirt');
    for (const y of [206, 218, 230, 242]) p.block(rect(64, y, 16, 1), 'timber');
    p.prop('haystack', 72, 200, { r: 3 }).prop('haystack', 70, 236, { r: 3 }).prop('barrel', 104, 200).prop('barrel', 108, 246).prop('crate', 104, 246);
    p.prop('cart', 128, 236, { rot: 15 }).prop('cart', 134, 198, { rot: 95 });
    p.prop('crate', 124, 204).prop('crate', 124, 208).prop('crate', 128, 206).prop('barrel', 196, 176).prop('barrel', 199, 179);
    /* The ice cellar stair, cut down into the west cliff, to a shut door. */
    p.stairs(rect(38, 182, 18, 8));
    p.door(rect(36, 182, 2, 8));
    p.prop('torch', 57, 180, { unlit: true });
    /* The commander's quarters: a study with his desk and strongbox, the bedchamber behind. */
    p.room(rect(204, 122, 54, 50), { floor: 'planks', wall: 'stonewall', t: 2, doors: [{ side: 'w', at: 26, w: 4 }] });
    p.line(233, 123, 233, 170, { t: 2 });
    p.door(rect(232, 136, 2, 4));
    p.prop('rug', 218, 150, { w: 12, h: 8, tint: '#3a4a6a' }).prop('table', 218, 132, { w: 8, h: 4 }).prop('chair', 218, 136);
    p.prop('shelf', 210, 126, { w: 2, h: 10 }).prop('chest', 226, 166, { w: 4, h: 3 }).prop('roundtable', 222, 158, { r: 2 });
    p.prop('bed', 248, 130, { w: 5, h: 8 })
      .prop('chest', 248, 140)
      .prop('shelf', 246, 166, { w: 10, h: 2 })
      .prop('rug', 246, 152, { w: 8, h: 6, tint: '#5a2a2a' });
    /* The chapel: benches before the altar, a few candles kept burning. */
    p.room(rect(206, 190, 52, 56), { floor: 'flagstone', wall: 'stonewall', t: 2, doors: [{ side: 'w', at: 24, w: 6 }] });
    p.prop('altar', 250, 218, { w: 4, h: 10, tint: '#c9a440' }).prop('statue', 252, 200, { r: 2 }).prop('statue', 252, 236, { r: 2 });
    for (const x of [218, 228, 238]) p.prop('bench', x, 206, { w: 2, h: 10 }).prop('bench', x, 230, { w: 2, h: 10 });
    p.light(247, 218, { name: 'Chapel candles', bright: 5, dim: 10 });
    /* The beacon tower's top: the great iron basket of the High Light, cold, its wood stacked ready, the hatch down. */
    p.prop('well', 262, 98, { r: 5 });
    p.prop('crate', 254, 108).prop('crate', 258, 109).prop('ladder', 270, 104, { w: 3, h: 5 });
    p.light(262, 98, { name: 'High Light', bright: 60, dim: 60, lit: false });
    /* The yard: the well, braziers at the inner gate, woodpiles, drifts against the walls. */
    p.prop('well', 160, 186, { r: 4 });
    p.prop('brazier', 148, 122).prop('brazier', 172, 122);
    p.light(118, 146, { name: 'Lantern by the barracks door', bright: 5, dim: 10 });
    p.prop('crate', 140, 250).prop('crate', 144, 250).prop('barrel', 136, 246).prop('crate', 188, 124).prop('barrel', 192, 128);
    for (const [x, y, r] of [
      [70, 114, 8],
      [250, 180, 6],
      [236, 256, 6],
      [130, 182, 5],
      [60, 186, 4],
    ] as const)
      p.rough(disc(x, y, r), 'snow');
    /* Outside: drifts, boulders and pines on the pass below the cliffs. */
    const outside = union(rect(0, 0, 320, 76), rect(0, 282, 320, 78));
    p.scatter('pine', outside, 22, { gap: 14, r: [4, 6] });
    p.scatter('boulder', outside, 8, { gap: 20, r: [2, 4] });
    for (const [x, y, r] of [
      [110, 40, 14],
      [210, 30, 12],
      [120, 320, 14],
      [214, 300, 12],
    ] as const)
      p.rough(disc(x, y, r), 'snow');
    return p;
  },
};
