import { blob, disc, Plan, rect, wander, type PlannedMap } from './plan';

/** A cave warren in a hillside: a mouth among trees, a stream, a goblin camp and the chief's den. */
export const GOBLIN_WARREN: PlannedMap = {
  id: 'goblin-warren',
  name: 'Goblin warren',
  width: 160,
  height: 120,
  about: 'Caves behind a wooded hillside: a guarded mouth, a stream to wade, a campfire hall and the chief’s den up a ladder.',
  plan: () => {
    const p = new Plan({ w: 160, h: 120, ground: 'cave', solid: 'rock', light: 'dark', seed: 11 });
    /* Outside: the slope and its trees along the south. */
    p.floor(rect(0, 100, 160, 20), 'grass');
    p.floor(blob(30, 104, 14, 3, 0.25), 'dirt');
    /* The mouth and the passages. */
    p.floor(
      wander(
        [
          [30, 104],
          [34, 86],
          [52, 72],
        ],
        9,
        1,
      ),
      'cave',
    );
    p.floor(blob(62, 62, 20, 5), 'cave');
    p.floor(
      wander(
        [
          [78, 58],
          [104, 50],
          [126, 40],
        ],
        8,
        2,
      ),
      'cave',
    );
    p.floor(blob(132, 32, 15, 6), 'cave');
    p.floor(
      wander(
        [
          [56, 46],
          [44, 26],
          [30, 18],
        ],
        7,
        3,
      ),
      'cave',
    );
    p.floor(blob(26, 16, 11, 8), 'cave');
    /* The stream crosses the hall; a pool in the store cave. */
    p.water(
      wander(
        [
          [40, 36],
          [62, 64],
          [92, 82],
        ],
        4,
        4,
        0.2,
      ),
    );
    p.water(blob(26, 16, 4, 9, 0.2));
    p.rough(blob(104, 50, 5, 12), 'rubble');
    /*
     * The chief's den sits higher: a short ladder up from the passage (3 ft
     * from low to high, so the engine plays it as a ladder, not a ramp).
     */
    p.floor(rect(108, 40, 12, 9), 'cave');
    p.level(rect(0, 0, 160, 120), 'low');
    p.level(rect(116, 0, 44, 90), 'high');
    p.level(rect(113, 38, 3, 13), 'medium');
    p.prop('ladder', 114.5, 44.5, { w: 3, h: 4, rot: 90 });
    /* The hall: a campfire, bedrolls, stores. */
    p.prop('campfire', 62, 58);
    for (const [x, y] of [
      [52, 50],
      [72, 50],
      [54, 70],
      [70, 70],
    ] as const)
      p.prop('bed', x, y, { w: 3, h: 6, tint: '#7a6a4a' });
    p.prop('crate', 76, 62).prop('barrel', 79, 66).prop('bones', 46, 62, { r: 3 });
    p.scatter('stalagmite', blob(62, 62, 20, 5), 6, { gap: 9 });
    p.scatter('mushrooms', blob(26, 16, 11, 8), 3, { gap: 5, tint: '#8fd0a0' });
    for (const [x, y] of [
      [24, 10],
      [30, 22],
    ] as const)
      p.prop('crate', x, y);
    p.prop('barrel', 20, 18);
    /* The den: the chief's seat, a chest, braziers. */
    p.prop('rug', 134, 30, { w: 12, h: 8, tint: '#5a3a2a' });
    p.prop('throne', 136, 24).prop('chest', 128, 24).prop('brazier', 124, 32).prop('brazier', 142, 36);
    /* Guards at the mouth: a torch. */
    p.prop('torch', 40, 90);
    p.scatter('tree', rect(0, 104, 160, 16), 14, { gap: 13, r: [6, 8] });
    p.scatter('bush', rect(0, 100, 160, 20), 10, { gap: 8 });
    return p;
  },
};
