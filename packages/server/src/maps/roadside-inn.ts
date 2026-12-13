import { blob, minus, path, Plan, rect, union, type PlannedMap } from './plan';

/** A roadside inn in the evening: common room and bar, kitchen, rooms to let, a stable yard, the road outside. */
export const ROADSIDE_INN: PlannedMap = {
  id: 'roadside-inn',
  name: 'Roadside inn',
  width: 150,
  height: 120,
  about:
    'A coaching inn at evening: a hearth-warmed common room with a long bar, the kitchen, two rooms to let, a fenced stable yard with a cart and hay, and the muddy road outside.',
  plan: () => {
    const p = new Plan({ w: 150, h: 120, ground: 'grass', light: 'dim', seed: 206 });
    /* The road past the front, rutted and muddy at the edges. */
    const road = path(
      [
        [0, 104],
        [60, 100],
        [150, 106],
      ],
      14,
    );
    p.paint(road, 'road');
    p.rough(union(blob(30, 106, 4, 61), blob(96, 98, 4, 62), blob(132, 110, 3, 63)), 'mud');
    p.paint(rect(42, 82, 10, 14), 'dirt');
    p.scatter('tree', minus(rect(0, 112, 150, 8), road), 6, { gap: 18, r: [5, 7] });
    p.scatter('bush', minus(rect(0, 84, 150, 36), road, rect(40, 80, 14, 20)), 8, { gap: 10 });
    /* The inn: timber walls, plank floors. */
    p.room(rect(8, 8, 84, 74), {
      wall: 'timber',
      t: 2,
      floor: 'planks',
      doors: [
        { side: 's', at: 36, w: 5, open: true },
        { side: 'e', at: 50, w: 4 },
      ],
    });
    /* Two rooms to let along the north. */
    p.room(rect(8, 8, 24, 22), { wall: 'timber', t: 2, floor: 'planks', doors: [{ side: 's', at: 10, w: 4 }] });
    p.room(rect(30, 8, 32, 22), { wall: 'timber', t: 2, floor: 'planks', doors: [{ side: 's', at: 10, w: 4, open: true }] });
    p.prop('bed', 14, 16, { w: 5, h: 8 }).prop('chest', 26, 13).prop('rug', 20, 22, { w: 8, h: 5, tint: '#6a4a3a' });
    p.prop('bed', 37, 16, { w: 5, h: 8 }).prop('bed', 54, 16, { w: 5, h: 8 }).prop('chest', 46, 12).prop('table', 46, 22, { w: 4, h: 3 });
    p.light(20, 19, { name: 'Candle', bright: 5, dim: 5 });
    p.light(46, 20, { name: 'Candle', bright: 5, dim: 5 });
    /* The kitchen: tiled, the cooking fire, a back door to the yard. */
    p.room(rect(60, 8, 32, 30), {
      wall: 'timber',
      t: 2,
      floor: 'tile',
      doors: [
        { side: 's', at: 4, w: 4, open: true },
        { side: 'e', at: 12, w: 4 },
      ],
    });
    p.hazard(rect(80, 10, 8, 4), 'lava');
    p.light(84, 14, { name: 'Cooking fire', bright: 10, dim: 15 });
    p.prop('table', 74, 24, { w: 10, h: 4 }).prop('barrel', 65, 13).prop('barrel', 65, 17).prop('shelf', 72, 11, { w: 6, h: 2 });
    /* The bar: a long counter, kegs behind it. */
    p.block(union(rect(58, 46, 26, 2), rect(58, 40, 2, 8)), 'timber');
    for (const x of [72, 76, 80]) p.prop('barrel', x, 40);
    p.light(72, 46, { name: 'Lantern', bright: 10, dim: 15 });
    /* The hearth on the west wall, the tables of the common room. */
    p.hazard(rect(10, 52, 3, 8), 'lava');
    p.light(12, 56, { name: 'Hearth', bright: 15, dim: 20 });
    p.prop('rug', 22, 56, { w: 10, h: 14, tint: '#7a3a2a' });
    for (const [x, y] of [
      [26, 40],
      [44, 42],
      [36, 58],
      [24, 72],
      [48, 70],
      [66, 62],
      [80, 70],
    ] as const)
      p.prop('roundtable', x, y)
        .prop('chair', x - 4, y)
        .prop('chair', x + 4, y);
    p.light(36, 50, { name: 'Lantern', bright: 10, dim: 15 });
    p.light(64, 72, { name: 'Lantern', bright: 10, dim: 15 });
    p.light(46, 84, { name: 'Lantern', bright: 5, dim: 15 });
    /* The stable yard: fenced, open to the road. */
    p.paint(rect(93, 7, 52, 84), 'dirt');
    p.block(minus(union(rect(92, 6, 54, 1), rect(145, 6, 1, 86), rect(92, 91, 54, 1), rect(92, 6, 1, 3), rect(92, 82, 1, 10)), rect(108, 91, 20, 1)), 'timber');
    p.paint(rect(108, 92, 20, 5), 'dirt');
    p.rough(union(blob(104, 72, 6, 64), blob(130, 56, 5, 65)), 'mud');
    p.room(rect(112, 8, 32, 26), { wall: 'timber', t: 2, floor: 'dirt' });
    p.gapIn(rect(118, 32, 20, 2), 'dirt');
    for (const x of [120, 128, 136]) p.block(rect(x, 10, 1, 12), 'timber');
    p.prop('haystack', 116, 16, { r: 3 }).prop('haystack', 140, 16, { r: 3 }).prop('barrel', 132, 14);
    p.light(128, 28, { name: 'Lantern', bright: 5, dim: 10 });
    p.prop('cart', 104, 50, { rot: 10 }).prop('haystack', 136, 76, { r: 4 }).prop('haystack', 128, 82, { r: 3 });
    p.water(rect(98, 22, 3, 10));
    p.prop('well', 122, 58).prop('crate', 138, 42).prop('crate', 140, 46).prop('barrel', 100, 84);
    p.light(110, 86, { name: 'Lantern', bright: 5, dim: 15 });
    return p;
  },
};
