import { blob, minus, Plan, rect, union, wander, type PlannedMap, type Shape } from './plan';

/* The feet two shapes share. */
const both = (a: Shape, b: Shape): Shape => minus(a, minus(a, b));

/** A volcanic cavern: a lava lake, a chasm, and a hoard on a high plateau. */
export const DRAGON_LAIR: PlannedMap = {
  id: 'dragon-lair',
  name: 'Dragon’s lair',
  width: 400,
  height: 400,
  about: 'A vast volcanic cavern under a mountain: a lava lake, a bottomless chasm, and the hoard heaped on a plateau up a long ramp.',
  plan: () => {
    const p = new Plan({ w: 400, h: 400, ground: 'cave', solid: 'rock', light: 'dark', seed: 707 });
    /* The cavern: a great hall and its lobes, the plateau lobe north-east. */
    const main = blob(190, 258, 92, 1, 0.35);
    const west = blob(105, 162, 56, 2, 0.4);
    const north = blob(302, 106, 70, 3, 0.3);
    const east = blob(288, 236, 55, 14, 0.4);
    const mid = blob(196, 158, 48, 15, 0.35);
    const lakeBed = blob(128, 276, 52, 18, 0.3);
    const cave = union(main, west, north, east, mid, lakeBed);
    p.floor(cave, 'cave');
    /* Pillars of rock standing in the cavern. */
    p.wall(blob(246, 268, 9, 16, 0.4), 'rock');
    p.wall(blob(332, 200, 8, 19, 0.4), 'rock');
    p.wall(blob(160, 220, 6, 20, 0.4), 'rock');
    /* The entrance tunnel from the mountainside. */
    p.floor(
      wander(
        [
          [200, 399],
          [210, 370],
          [196, 335],
        ],
        16,
        4,
      ),
      'cave',
    );
    p.rough(rect(186, 386, 28, 14), 'rubble');
    /* The chasm, splitting the floor from the west lobe toward the centre. */
    p.gap(
      both(
        wander(
          [
            [70, 110],
            [128, 150],
            [168, 200],
            [228, 214],
          ],
          14,
          5,
          0.3,
        ),
        cave,
      ),
    );
    /* The lava lake: a burning crust about a molten heart. */
    p.hazard(blob(126, 276, 44, 6, 0.3), 'lava');
    p.gap(both(blob(126, 278, 32, 7, 0.3), cave), 'lava');
    /* Lava cracks across the floor. */
    p.hazard(
      wander(
        [
          [160, 300],
          [210, 290],
          [250, 306],
          [280, 296],
        ],
        4,
        8,
        0.4,
      ),
      'lava',
    );
    p.hazard(blob(330, 120, 5, 9, 0.3), 'lava');
    /* Scree and ash. */
    p.rough(blob(250, 340, 16, 10, 0.3), 'rubble');
    p.rough(blob(60, 200, 12, 11, 0.3), 'rubble');
    p.rough(blob(240, 170, 10, 12, 0.3), 'rubble');
    p.water(blob(270, 240, 9, 13, 0.25));
    const plateau = blob(306, 96, 54, 17, 0.25);
    /* Heights: the floor lies low; the hoard plateau stands high, up a ramp. */
    p.level(rect(0, 0, 400, 400), 'low');
    p.level(both(plateau, cave), 'high');
    p.stairs(rect(290, 140, 20, 46));
    /* The hoard and the beast's leavings. */
    p.prop('hoard', 306, 86, { r: 16 });
    p.prop('chest', 288, 74).prop('chest', 322, 104).prop('chest', 296, 108).prop('statue', 280, 96, { r: 3 });
    p.prop('bones', 270, 120, { r: 4 }).prop('bones', 340, 80, { r: 3 }).prop('bones', 200, 220, { r: 5 });
    p.prop('bones', 150, 330, { r: 4 }).prop('bones', 230, 260, { r: 3 }).prop('bones', 90, 150, { r: 3 });
    p.prop('cart', 214, 360, { rot: 20 });
    /* Stalagmites and boulders to hide behind. */
    p.scatter('stalagmite', minus(cave, plateau, rect(284, 130, 32, 60), blob(126, 276, 46, 6, 0.3)), 34, { gap: 18, r: [2, 3.5] });
    p.scatter('boulder', minus(main, rect(180, 330, 40, 70)), 10, { gap: 30, r: [3, 5] });
    /* Light: the lava lake, the cracks, the vent; the chasm glows faintly. */
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      p.light(126 + Math.cos(a) * 36, 276 + Math.sin(a) * 36, { name: 'Lava glow', bright: 15, dim: 20 });
    }
    p.light(126, 278, { name: 'Lava lake', bright: 20, dim: 30 });
    for (const [x, y] of [
      [166, 300],
      [210, 290],
      [250, 305],
      [280, 296],
    ] as const)
      p.light(x, y, { name: 'Lava crack', bright: 5, dim: 15 });
    p.light(330, 120, { name: 'Lava vent', bright: 15, dim: 20 });
    for (const [x, y] of [
      [80, 118],
      [128, 152],
      [166, 196],
      [214, 212],
    ] as const)
      p.light(x, y, { name: 'Glow from the chasm', bright: 0, dim: 15 });
    /* Kobold sentries' fire inside the entrance. */
    p.prop('campfire', 196, 345);
    return p;
  },
};
