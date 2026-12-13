import { blob, minus, path, Plan, rect, wander, type PlannedMap, type Shape } from './plan';

/* The feet two shapes share. */
const both = (a: Shape, b: Shape): Shape => minus(a, minus(a, b));

/** An abandoned mine: shored galleries, a chasm and its plank bridge, a flooded lower level. */
export const OLD_MINE: PlannedMap = {
  id: 'old-mine',
  name: 'Old mine',
  width: 250,
  height: 200,
  about: 'Abandoned workings: timber-shored galleries, a plank bridge over a chasm, and a flooded lower gallery down the haul ramp.',
  plan: () => {
    const p = new Plan({ w: 250, h: 200, ground: 'dirt', solid: 'rock', light: 'dark', seed: 202 });
    /* The adit from the hillside, and the upper gallery. */
    p.floor(
      wander(
        [
          [0, 40],
          [44, 40],
        ],
        10,
        1,
        0.2,
      ),
      'dirt',
    );
    const upper = rect(40, 18, 84, 44);
    p.floor(upper, 'dirt');
    /* The foreman's shack in the gallery's corner. */
    p.room(rect(104, 19, 19, 14), { wall: 'timber', floor: 'planks', doors: [{ side: 's', at: 4, open: true }] });
    /* East to the cavern and its chasm. */
    p.floor(
      path(
        [
          [122, 42],
          [156, 50],
          [172, 64],
        ],
        10,
      ),
      'dirt',
    );
    const cavern = blob(186, 86, 38, 3, 0.3);
    p.floor(cavern, 'cave');
    p.gap(
      both(
        wander(
          [
            [180, 20],
            [188, 86],
            [178, 150],
          ],
          14,
          4,
          0.3,
        ),
        cavern,
      ),
    );
    p.floor(rect(166, 81, 40, 6), 'planks');
    /* The far vein: a dead-end working beyond the bridge. */
    p.floor(
      wander(
        [
          [212, 104],
          [224, 146],
        ],
        9,
        5,
      ),
      'cave',
    );
    const vein = blob(222, 164, 18, 6, 0.25);
    p.floor(vein, 'cave');
    p.rough(blob(214, 168, 7, 7), 'rubble');
    /* The haul ramp down to the lower gallery. */
    p.floor(rect(64, 62, 12, 48), 'dirt');
    p.floor(rect(30, 128, 110, 46), 'dirt');
    p.floor(
      wander(
        [
          [138, 150],
          [160, 166],
        ],
        9,
        8,
      ),
      'dirt',
    );
    const sump = blob(166, 170, 15, 9, 0.25);
    p.floor(sump, 'cave');
    p.water(blob(168, 172, 13, 9, 0.25));
    p.water(blob(171, 175, 7, 10, 0.25), true);
    p.water(blob(128, 168, 9, 15, 0.3));
    /* Rubble from old collapses. */
    p.rough(blob(30, 40, 5, 11), 'rubble');
    p.rough(blob(70, 88, 6, 12), 'rubble');
    p.rough(blob(40, 136, 8, 13), 'rubble');
    p.rough(blob(150, 64, 5, 14), 'rubble');
    /* Heights: the lower gallery and the sump lie low. */
    p.level(rect(20, 126, 122, 14), 'low').level(rect(20, 140, 172, 50), 'low');
    p.stairs(rect(64, 110, 12, 18));
    /* Timber shoring: posts along the galleries. */
    for (const x of [52, 70, 88]) for (const y of [28, 50]) p.wall(rect(x, y, 2, 2), 'timber');
    for (const x of [44, 62, 82, 100, 118]) for (const y of [136, 164]) p.wall(rect(x, y, 2, 2), 'timber');
    for (const y of [72, 92]) p.wall(rect(63, y, 2, 2), 'timber').wall(rect(75, y, 2, 2), 'timber');
    /* Carts, stores and the miners' leavings. */
    p.prop('cart', 60, 40, { rot: 90 }).prop('cart', 70, 100).prop('cart', 96, 150, { rot: 80 });
    p.prop('crate', 46, 22).prop('crate', 50, 22).prop('barrel', 46, 57).prop('barrel', 50, 58);
    p.prop('table', 113, 24).prop('chest', 118, 30).prop('shelf', 108, 21, { w: 6, h: 2 });
    p.prop('crate', 132, 133).prop('barrel', 136, 135).prop('bones', 52, 154, { r: 2 });
    p.prop('cart', 226, 158, { rot: 30 }).prop('crate', 232, 168).prop('bones', 220, 176, { r: 3 });
    p.scatter('boulder', minus(cavern, rect(156, 74, 60, 20)), 6, { gap: 14, r: [2, 3.5] });
    p.scatter('stalagmite', vein, 4, { gap: 8 });
    p.scatter('crystal', vein, 3, { gap: 8, tint: '#e8c25a' });
    p.scatter('rock', upper, 5, { gap: 10 });
    /* Lanterns left hanging, and a torch at the shack. */
    const lantern = { name: 'Lantern', bright: 15, dim: 15 };
    for (const [x, y] of [
      [58, 30],
      [90, 52],
      [162, 84],
      [208, 84],
      [64, 140],
      [112, 150],
    ] as const)
      p.light(x, y, lantern);
    p.light(186, 84, { name: 'Lantern (out)', bright: 15, dim: 15, lit: false });
    p.prop('torch', 112, 35);
    return p;
  },
};
