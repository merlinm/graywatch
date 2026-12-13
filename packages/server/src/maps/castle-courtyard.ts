import { blob, disc, minus, path, Plan, rect, union, type PlannedMap } from './plan';

/** A castle's curtain wall with corner towers and a wall-walk, its gatehouse, the bailey and the keep. */
export const CASTLE_COURTYARD: PlannedMap = {
  id: 'castle-courtyard',
  name: 'Castle courtyard',
  width: 300,
  height: 300,
  about: 'A walled castle by day: a shut gatehouse, a busy bailey of stables, smithy, barracks and well, the keep, and a wall-walk climbed by stairs.',
  plan: () => {
    const p = new Plan({ w: 300, h: 300, ground: 'grass', light: 'bright', seed: 201 });
    /* Outside: a road up to the gate, trees and scrub about the walls. */
    p.paint(
      path(
        [
          [150, 300],
          [150, 276],
        ],
        14,
      ),
      'road',
    );
    p.scatter('tree', union(rect(0, 0, 300, 24), rect(0, 0, 22, 300), rect(278, 0, 22, 300)), 22, { gap: 16, r: [6, 9] });
    p.scatter('tree', rect(0, 282, 300, 18), 8, { gap: 20, r: [6, 8] });
    p.scatter('bush', minus(rect(0, 270, 300, 30), rect(124, 236, 52, 64)), 10, { gap: 10 });
    /* The bailey: beaten earth, a cobbled way from the gate to the keep. */
    p.floor(rect(50, 50, 200, 200), 'dirt');
    p.paint(
      path(
        [
          [150, 250],
          [150, 120],
        ],
        14,
      ),
      'cobble',
    );
    p.paint(disc(150, 175, 16), 'cobble');
    /* The curtain wall: a parapet, the wall-walk and an inner face. */
    const band = minus(rect(40, 40, 220, 220), rect(50, 50, 200, 200));
    p.wall(band);
    const corners = [
      [45, 45],
      [255, 45],
      [45, 255],
      [255, 255],
    ] as const;
    for (const [x, y] of corners) p.wall(disc(x, y, 14));
    for (const [x, y] of corners) p.floor(disc(x, y, 10), 'flagstone');
    const walk = minus(rect(42, 42, 216, 216), rect(48, 48, 204, 204));
    p.floor(walk, 'flagstone');
    /* The gatehouse across the south wall: a passage, a shut outer gate, an open inner one, guardrooms. */
    p.wall(rect(126, 240, 48, 36));
    p.floor(rect(144, 240, 12, 36), 'cobble');
    p.door(rect(144, 272, 12, 2));
    p.door(rect(144, 242, 12, 2), true);
    p.floor(rect(129, 246, 12, 26), 'flagstone');
    p.floor(rect(159, 246, 12, 26), 'flagstone');
    p.door(rect(141, 256, 3, 4), true);
    p.door(rect(156, 256, 3, 4));
    p.prop('table', 135, 262, { w: 6, h: 4 }).prop('chest', 165, 250).prop('barrel', 167, 266);
    p.prop('torch', 140, 278).prop('torch', 160, 278);
    /* Heights: the bailey and outside are low; the wall-walk and towers high. */
    p.level(rect(0, 0, 300, 300), 'low');
    p.level(union(band, ...corners.map(([x, y]) => disc(x, y, 14))), 'high');
    p.level(rect(126, 240, 48, 36), 'low');
    /* Stairs up to the wall-walk on the west, east and north. */
    p.stairs(rect(48, 150, 10, 6));
    p.stairs(rect(242, 150, 10, 6));
    p.stairs(rect(210, 48, 6, 10));
    /* The keep: a great square tower, its hall door open, a postern shut. */
    p.room(rect(105, 58, 90, 64), {
      wall: 'stonewall',
      t: 4,
      floor: 'flagstone',
      doors: [
        { side: 's', at: 41, w: 8, open: true },
        { side: 'e', at: 40, w: 4 },
      ],
    });
    p.line(150, 62, 150, 92, { t: 2 });
    p.door(rect(149, 80, 2, 5));
    p.prop('rug', 130, 96, { w: 20, h: 12, tint: '#7a2a2a' });
    p.prop('throne', 130, 70).prop('table', 130, 84, { w: 14, h: 4 });
    for (const x of [115, 145, 160, 185]) p.prop('column', x, 104);
    p.prop('bed', 170, 70, { w: 6, h: 8 }).prop('chest', 180, 70).prop('shelf', 182, 88, { w: 2, h: 10 });
    p.prop('statue', 135, 128).prop('statue', 165, 128);
    /* The barracks, north-west: bunks along the walls. */
    p.room(rect(58, 58, 40, 56), { wall: 'timber', t: 2, floor: 'planks', doors: [{ side: 'e', at: 40, w: 4 }] });
    for (const y of [64, 74, 84, 94]) p.prop('bed', 64, y + 2, { w: 6, h: 4 }).prop('bed', 90, y + 2, { w: 6, h: 4 });
    p.prop('table', 78, 104, { w: 10, h: 4 }).prop('chest', 64, 106);
    /* The stables, south-west: open to the yard, stalls and hay. */
    p.room(rect(58, 168, 36, 66), { wall: 'timber', t: 2, floor: 'dirt', doors: [] });
    p.gapIn(rect(92, 190, 2, 14), 'dirt');
    for (const y of [180, 192, 204, 216]) p.block(rect(60, y, 14, 1), 'timber');
    p.prop('haystack', 66, 186, { r: 3 }).prop('haystack', 67, 210, { r: 3 }).prop('barrel', 88, 176).prop('cart', 112, 206, { rot: 20 });
    p.rough(blob(106, 190, 8, 2), 'mud');
    /* The smithy, east: open on the yard, the forge and anvil. */
    p.room(rect(206, 160, 36, 30), { wall: 'brick', t: 2, floor: 'flagstone', doors: [] });
    p.gapIn(rect(206, 166, 2, 18), 'flagstone');
    p.prop('forge', 230, 168).prop('anvil', 222, 176).prop('barrel', 236, 184).prop('crate', 214, 184);
    p.prop('crate', 200, 200).prop('crate', 204, 203).prop('barrel', 198, 206);
    /* The well in the middle of the yard, a practice ground with targets. */
    p.prop('well', 150, 175);
    p.paint(rect(178, 208, 50, 28), 'sand');
    for (const x of [188, 204, 220]) p.prop('statue', x, 214, { r: 1.5 });
    p.prop('crate', 222, 230).prop('barrel', 186, 230);
    p.scatter('barrel', rect(60, 125, 40, 30), 4, { gap: 6 });
    p.prop('tree', 210, 120, { r: 8 }).prop('bush', 196, 132).prop('bush', 226, 112);
    return p;
  },
};
