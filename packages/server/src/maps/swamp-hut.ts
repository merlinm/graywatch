import { blob, Plan, path, rect, wander, type PlannedMap } from './plan';

/** A fog-bound swamp: mud, shallows and black pools, dead trees, and a witch's hut on a hummock reached by a plank walk. */
export const SWAMP_HUT: PlannedMap = {
  id: 'swamp-hut',
  name: 'Witch’s hut in the swamp',
  width: 250,
  height: 250,
  about:
    'A foggy swamp of sucking mud, reed-choked shallows and deep black pools; a plank walk winds to a witch’s hut on a raised hummock, will-o’-wisps drifting over the water.',
  plan: () => {
    const p = new Plan({ w: 250, h: 250, ground: 'moss', light: 'dim', seed: 306 });
    /* Mud everywhere, firmer tussocks of grass here and there. */
    p.rough(rect(0, 0, 250, 250), 'mud');
    for (const [x, y, r, s] of [
      [30, 30, 18, 61],
      [210, 200, 20, 62],
      [60, 140, 14, 63],
      [120, 210, 15, 64],
      [215, 40, 14, 65],
      [100, 50, 12, 66],
    ] as const)
      p.floor(blob(x, y, r, s, 0.35), 'moss');
    /* Shallows wandering through, and deep pools in them. */
    p.water(
      wander(
        [
          [0, 90],
          [60, 100],
          [100, 150],
          [150, 160],
          [250, 140],
        ],
        26,
        67,
      ),
    );
    p.water(blob(80, 200, 26, 68, 0.35))
      .water(blob(190, 120, 22, 69, 0.3))
      .water(blob(150, 20, 22, 70, 0.3));
    p.water(blob(84, 204, 12, 71, 0.3), true)
      .water(blob(140, 156, 10, 72, 0.3), true)
      .water(blob(30, 94, 9, 73, 0.3), true);
    p.water(blob(152, 16, 10, 74, 0.3), true);
    /* The hummock: dry raised ground ringed by a ditch of water. */
    const hump = blob(168, 82, 28, 75, 0.15);
    p.water(blob(168, 82, 34, 75, 0.15));
    p.floor(hump, 'grass');
    p.level(rect(0, 0, 250, 250), 'low');
    p.level(hump, 'high');
    /* The plank walk from the south-west to the hummock's steps, and a rougher path from the north-east. */
    p.floor(
      path(
        [
          [0, 226],
          [40, 214],
          [64, 170],
          [104, 130],
          [140, 120],
          [152, 112],
        ],
        5,
      ),
      'planks',
    );
    p.stairs(rect(148, 102, 8, 8));
    p.floor(
      path(
        [
          [250, 30],
          [214, 44],
          [196, 60],
        ],
        5,
      ),
      'planks',
    );
    p.stairs(rect(186, 56, 8, 8));
    /* The hut: one crooked room, a cauldron fire outside, bones and cages about. */
    p.room(rect(156, 70, 26, 22), {
      floor: 'planks',
      wall: 'timber',
      doors: [
        { side: 's', at: 4, open: true },
        { side: 'e', at: 4 },
      ],
    });
    p.prop('bed', 177, 76, { w: 3, h: 6 }).prop('shelf', 168, 73, { w: 10 }).prop('table', 165, 82, { w: 6, h: 3 }).prop('chest', 178, 87);
    p.prop('rug', 168, 82, { w: 8, h: 6, tint: '#3a4a2a' }).prop('mushrooms', 160, 75, { r: 2, tint: '#b0e0a0' });
    p.prop('campfire', 172, 100, { r: 2 }).prop('cage', 186, 100, { w: 5, h: 5 }).prop('bones', 154, 96).prop('barrel', 182, 92);
    p.light(168, 80, { name: 'Witch’s lamp', bright: 10, dim: 15 });
    /* Reeds, dead trees and hanging webs. */
    p.scatter('reeds', rect(0, 0, 250, 250), 55, { gap: 10, onlyOn: '~,' });
    p.scatter('deadtree', rect(0, 0, 250, 250), 32, { gap: 16, r: [5, 8], onlyOn: ',.' });
    p.scatter('bush', rect(0, 0, 250, 250), 10, { gap: 14, onlyOn: '.' });
    p.prop('web', 62, 40, { r: 5 }).prop('bones', 200, 196).prop('boulder', 30, 30).prop('mushrooms', 212, 204, { tint: '#9fe0d0' });
    p.prop('boat', 122, 146, { rot: 80, tint: '#4a3a2a' });
    /* Will-o'-wisps over the water, foxfire on the tussocks, lanterns on the walk. */
    for (const [x, y] of [
      [84, 204],
      [140, 156],
      [30, 94],
      [152, 16],
      [196, 124],
    ] as const)
      p.light(x, y, { name: 'Will-o’-wisp', bright: 5, dim: 15 });
    p.light(212, 204, { name: 'Foxfire', bright: 0, dim: 10 }).light(100, 50, { name: 'Foxfire', bright: 0, dim: 10 });
    p.light(64, 170, { name: 'Lantern on a post', bright: 10, dim: 10 }).light(140, 120, { name: 'Lantern on a post', bright: 10, dim: 10 });
    p.light(214, 44, { name: 'Lantern on a post', bright: 10, dim: 10 });
    return p;
  },
};
