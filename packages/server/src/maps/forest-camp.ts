import { blob, minus, Plan, path, rect, union, wander, type PlannedMap } from './plan';

/** A campsite in a forest clearing at night: tents round a fire, a stream to the west, thick woods all round. */
export const FOREST_CAMP: PlannedMap = {
  id: 'forest-camp',
  name: 'Forest camp at night',
  width: 200,
  height: 200,
  about: 'Four tents round a campfire in a moonlit clearing, a fallen trunk, a stream with a ford and a pool, a mossy rise and dense woods pressing in.',
  plan: () => {
    const p = new Plan({ w: 200, h: 200, ground: 'grass', light: 'dark', seed: 304 });
    const clearing = blob(108, 100, 34, 44, 0.25);
    const rise = blob(160, 162, 22, 45, 0.2);
    const trails = union(
      path(
        [
          [108, 100],
          [70, 80],
          [44, 76],
          [0, 70],
        ],
        8,
      ),
      path(
        [
          [108, 100],
          [130, 140],
          [148, 156],
        ],
        7,
      ),
      path(
        [
          [108, 100],
          [118, 40],
          [126, 0],
        ],
        7,
      ),
    );
    /* Undergrowth everywhere the clearing, the trails and the rise are not. */
    p.rough(minus(rect(0, 0, 200, 200), clearing, trails, rise), 'undergrowth');
    p.floor(clearing, 'grass')
      .floor(trails, 'dirt')
      .floor(blob(108, 100, 18, 46, 0.2), 'dirt');
    p.floor(rise, 'moss');
    /* The stream down the west side, a ford where the trail crosses and a pool at the bend. */
    const stream = wander(
      [
        [34, 0],
        [46, 50],
        [36, 100],
        [26, 150],
        [44, 200],
      ],
      9,
      47,
    );
    p.water(stream);
    p.water(blob(32, 124, 8, 48, 0.3), true);
    p.floor(rect(30, 68, 30, 12), 'dirt').water(
      path(
        [
          [30, 74],
          [60, 74],
        ],
        10,
      ),
    );
    p.scatter('reeds', blob(36, 120, 16, 49), 5, { gap: 6, onlyOn: '~,' });
    p.scatter('rock', rect(30, 60, 30, 24), 4, { gap: 6, onlyOn: '~' });
    /* The rise: higher ground with a path up, a lookout's seat on top. */
    p.level(rect(0, 0, 200, 200), 'low');
    p.level(rise, 'high');
    p.stairs(rect(134, 140, 12, 12));
    p.prop('boulder', 162, 156, { r: 4 }).prop('boulder', 172, 170).prop('bench', 154, 170);
    /* The camp: tents with their flaps toward the fire, bedrolls and gear. */
    p.prop('campfire', 108, 100, { r: 2.5 });
    p.prop('tent', 108, 76, { tint: '#8a6a3a' });
    p.prop('tent', 108, 124, { rot: 180, tint: '#5a6a4a' });
    p.prop('tent', 132, 100, { rot: 90, tint: '#7a4a3a' });
    p.prop('tent', 84, 100, { rot: 270, tint: '#6a6a7a' });
    p.prop('bench', 100, 92, { rot: 45 }).prop('bench', 116, 108, { rot: 45 }).prop('chest', 122, 88).prop('barrel', 94, 112).prop('crate', 97, 114);
    p.prop('cart', 80, 124, { rot: 20 }).prop('haystack', 128, 120);
    /* The fallen trunk across the north of the clearing: low enough to see over, too awkward to climb. */
    p.block(
      path(
        [
          [84, 58],
          [100, 64],
          [112, 64],
        ],
        3,
      ),
      'timber',
    );
    /* The woods: big trees and pines, thick in the undergrowth, a few at the clearing's edge. */
    p.scatter('tree', rect(0, 0, 200, 200), 40, { gap: 15, r: [6, 9], onlyOn: ',' });
    p.scatter('pine', rect(0, 0, 200, 200), 40, { gap: 9, r: [4, 6], onlyOn: ',' });
    p.scatter('bush', clearing, 6, { gap: 10 });
    p.scatter('pine', rise, 3, { gap: 10 });
    p.scatter('mushrooms', rect(150, 10, 50, 60), 3, { gap: 12, onlyOn: ',', tint: '#9fe0c0' });
    /* Lights: the fire, a lantern at two tents, moonlight through the canopy, foxfire in the woods. */
    p.light(120, 80, { name: 'Lantern on a pole', bright: 10, dim: 10 }).light(96, 122, { name: 'Lantern on a pole', bright: 10, dim: 10 });
    p.light(44, 74, { name: 'Moonlight on the ford', bright: 0, dim: 20 }).light(162, 162, { name: 'Moonlight on the rise', bright: 0, dim: 25 });
    p.light(170, 40, { name: 'Foxfire', bright: 0, dim: 10 }).light(36, 124, { name: 'Moonlit pool', bright: 0, dim: 15 });
    p.light(122, 30, { name: 'Moonlight on the trail', bright: 0, dim: 15 });
    return p;
  },
};
