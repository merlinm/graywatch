import { blob, path, Plan, rect, union, wander, type PlannedMap } from './plan';

/** A small cave hideout: a lookout ledge over the mouth, bedrolls, a locked store of loot, a back way out. */
export const BANDIT_HIDEOUT: PlannedMap = {
  id: 'bandit-hideout',
  name: 'Bandit hideout',
  width: 100,
  height: 100,
  about: 'A bandits’ cave by night: a campfire in the hall, a lookout ledge above the mouth, loot behind a door, and a back way out.',
  plan: () => {
    const p = new Plan({ w: 100, h: 100, ground: 'cave', solid: 'rock', light: 'dark', seed: 808 });
    /* The hillside outside, and the cave mouth. */
    p.floor(rect(0, 90, 100, 10), 'grass');
    p.floor(blob(40, 94, 9, 1, 0.3), 'dirt');
    p.floor(
      wander(
        [
          [40, 96],
          [44, 80],
          [48, 68],
        ],
        9,
        2,
      ),
      'cave',
    );
    /* The hall, the sleeping nook and the store. */
    const hall = union(blob(46, 54, 20, 3, 0.25), blob(64, 58, 12, 4, 0.25));
    p.floor(hall, 'cave');
    const nook = blob(20, 28, 11, 5, 0.25);
    p.floor(nook, 'cave');
    p.floor(
      wander(
        [
          [24, 32],
          [36, 44],
        ],
        8,
        6,
      ),
      'cave',
    );
    const store = blob(78, 20, 10, 7, 0.2);
    p.floor(store, 'cave');
    p.floor(
      path(
        [
          [76, 28],
          [76, 52],
        ],
        5,
      ),
      'cave',
    );
    p.door(rect(74, 38, 5, 1));
    /* The back way out, north through a crack. */
    p.floor(
      wander(
        [
          [18, 22],
          [14, 8],
          [16, 0],
        ],
        6,
        8,
        0.25,
      ),
      'cave',
    );
    /* The lookout ledge above the mouth. */
    const ledge = blob(60, 84, 9, 9, 0.2);
    p.floor(ledge, 'cave');
    p.level(rect(0, 0, 100, 100), 'low');
    p.level(ledge, 'high');
    p.stairs(rect(59, 67, 7, 10));
    /* Wet and broken ground. */
    p.water(blob(34, 62, 4, 10, 0.3));
    p.rough(blob(14, 10, 3, 12, 0.3), 'rubble');
    /* The hall: the fire, a table of cards, barrels. */
    p.prop('campfire', 48, 52);
    p.prop('table', 58, 46, { w: 6, h: 3 }).prop('chair', 54, 46).prop('chair', 62, 46);
    p.prop('barrel', 30, 48).prop('barrel', 32, 45).prop('crate', 66, 64).prop('stalagmite', 40, 40).prop('stalagmite', 56, 66);
    /* Bedrolls in the nook. */
    for (const [x, y] of [
      [14, 26],
      [20, 34],
      [26, 24],
    ] as const)
      p.prop('bed', x, y, { w: 3, h: 6, tint: '#6b5a3c' });
    p.light(20, 28, { name: 'Candle stub', bright: 0, dim: 10 });
    /* The loot. */
    p.prop('hoard', 78, 18, { r: 4 }).prop('chest', 72, 16).prop('chest', 84, 22).prop('crate', 82, 14);
    /* The lookout: a hooded lantern, shuttered. */
    p.prop('crate', 65, 86);
    p.light(62, 84, { name: 'Hooded lantern', bright: 15, dim: 15, lit: false });
    p.scatter('bush', rect(0, 90, 100, 10), 6, { gap: 10 });
    p.prop('pine', 8, 95).prop('pine', 92, 96).prop('pine', 78, 96);
    return p;
  },
};
