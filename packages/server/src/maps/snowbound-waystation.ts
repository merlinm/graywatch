import { blob, minus, path, Plan, rect, union, type PlannedMap } from './plan';

/** A stone waystation on a snowy mountain road at night: a walled yard, the common room and its hearth, bunks, a stable and a cart shed, a cairn outside. */
export const SNOWBOUND_WAYSTATION: PlannedMap = {
  id: 'snowbound-waystation',
  name: 'Snowbound waystation',
  width: 250,
  height: 200,
  about:
    'A stone waystation on the mountain road on a snowing night: a walled yard behind a barred gate, a common room warmed by its hearth, a bunk room, a stable and an open cart shed, and outside a waymarker cairn, deep drifts and dark pines.',
  plan: () => {
    const p = new Plan({ w: 250, h: 200, ground: 'snow', light: 'dark', seed: 406 });
    /* The road, trodden through the snow. */
    const road = path(
      [
        [0, 166],
        [70, 156],
        [126, 152],
        [180, 158],
        [250, 146],
      ],
      12,
    );
    p.paint(road, 'road');
    p.paint(
      path(
        [
          [126, 152],
          [126, 138],
        ],
        10,
      ),
      'road',
    );
    /* The yard wall, a gate in its south side barred for the night. */
    p.room(rect(60, 36, 140, 102), { floor: 'snow', wall: 'stonewall', t: 3 });
    p.door(rect(120, 135, 12, 3));
    p.paint(
      path(
        [
          [126, 134],
          [104, 100],
          [100, 82],
        ],
        6,
      ),
      'cobble',
    );
    /* The common room against the north wall: the hearth, tables and benches, a door to the yard. */
    p.room(rect(63, 39, 66, 44), { floor: 'flagstone', wall: 'stonewall', t: 2, doors: [{ side: 's', at: 34, w: 4 }] });
    p.hazard(rect(86, 41, 10, 3), 'lava');
    p.light(91, 43, { name: 'Hearth', bright: 15, dim: 20 });
    p.prop('rug', 91, 52, { w: 12, h: 6, tint: '#7a3a2a' });
    p.prop('table', 78, 62, { w: 10, h: 4 }).prop('bench', 78, 57, { w: 10, h: 2 }).prop('bench', 78, 67, { w: 10, h: 2 });
    p.prop('table', 108, 62, { w: 10, h: 4 }).prop('bench', 108, 57, { w: 10, h: 2 }).prop('bench', 108, 67, { w: 10, h: 2 });
    p.prop('barrel', 68, 44).prop('barrel', 68, 48).prop('shelf', 120, 44, { w: 10, h: 2 }).prop('chest', 122, 76).prop('crate', 68, 76);
    p.light(93, 74, { name: 'Lantern', bright: 10, dim: 15 });
    /* The bunk room beside it. */
    p.room(rect(127, 39, 38, 44), { floor: 'planks', wall: 'stonewall', t: 2, doors: [{ side: 'w', at: 18, w: 4 }] });
    for (const y of [46, 56, 66]) p.prop('bed', 134, y, { w: 6, h: 3.5 }).prop('bed', 158, y, { w: 6, h: 3.5 });
    p.prop('chest', 146, 78).prop('chest', 140, 78).prop('table', 146, 50, { w: 3, h: 3 });
    p.light(146, 50, { name: 'Candle', bright: 5, dim: 5 });
    /* The stable in the north-east corner, open to the yard. */
    p.room(rect(164, 39, 33, 62), { floor: 'dirt', wall: 'timber', t: 2, doors: [] });
    p.gapIn(rect(164, 70, 2, 24), 'dirt');
    for (const y of [52, 66, 80]) p.block(rect(182, y, 13, 1), 'timber');
    p.prop('haystack', 188, 46, { r: 3 }).prop('haystack', 189, 94, { r: 3 }).prop('barrel', 172, 44).prop('barrel', 175, 44);
    /* The cart shed on the west wall, open to the yard. */
    p.room(rect(63, 92, 32, 43), { floor: 'dirt', wall: 'timber', t: 2, doors: [] });
    p.gapIn(rect(93, 98, 2, 32), 'dirt');
    p.prop('cart', 76, 110, { rot: 5 }).prop('crate', 68, 128).prop('crate', 72, 128).prop('barrel', 88, 128).prop('crate', 86, 98);
    /* The yard: a trough, the woodpile, drifts heaped against the walls. */
    p.block(rect(150, 110, 10, 3), 'timber');
    p.prop('crate', 184, 126).prop('crate', 188, 126).prop('crate', 186, 122).prop('cart', 170, 118, { rot: 80 });
    p.rough(union(blob(110, 92, 6, 81, 0.4), blob(186, 108, 7, 82, 0.4), blob(150, 128, 6, 83, 0.4)), 'snow');
    p.light(126, 132, { name: 'Lantern over the gate', bright: 10, dim: 15 });
    /* Outside: the cairn by the road, drifts and pines. */
    p.prop('boulder', 214, 168, { r: 4 }).prop('rock', 210, 164).prop('rock', 219, 172).prop('rock', 217, 164).prop('rock', 210, 172);
    p.prop('statue', 214, 168, { r: 1.5 });
    const outside = minus(rect(0, 0, 250, 200), rect(56, 32, 148, 110), road);
    for (const [x, y, r, s] of [
      [30, 120, 16, 84],
      [220, 60, 18, 85],
      [40, 40, 14, 86],
      [150, 186, 16, 87],
      [60, 184, 12, 88],
      [236, 110, 10, 89],
      [24, 180, 10, 90],
    ] as const)
      p.rough(minus(blob(x, y, r, s, 0.4), road), 'snow');
    p.scatter('pine', outside, 26, { gap: 15, r: [4, 7] });
    p.scatter('boulder', outside, 6, { gap: 24, r: [2, 3] });
    return p;
  },
};
