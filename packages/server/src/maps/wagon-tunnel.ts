import { blob, minus, path, Plan, rect, union, wander, type PlannedMap } from './plan';

/** An old wagon road through the mountain: a hidden mouth behind a collapsed outbuilding, side chambers, a cistern, a fall, the exit onto the pass. */
export const WAGON_TUNNEL: PlannedMap = {
  id: 'wagon-tunnel',
  name: 'Wagon tunnel',
  width: 400,
  height: 220,
  about:
    'An old wagon road through the mountain: its mouth hidden behind the rubble of a collapsed outbuilding, a long rutted tunnel wide enough for a wagon, side chambers, a black cistern, a half-fallen stretch to squeeze past, and the way out onto the snowbound pass beyond, lit only by a few hooded lanterns.',
  plan: () => {
    const p = new Plan({ w: 400, h: 220, ground: 'dirt', solid: 'rock', light: 'dark', seed: 404 });
    /* Outside the west end: snow below the cliff, the ruined outbuilding against the rock. */
    const west = union(
      wander(
        [
          [6, -10],
          [16, 110],
          [4, 230],
        ],
        60,
        40,
        0.35,
      ),
      blob(34, 114, 42, 41, 0.25),
    );
    p.floor(west, 'snow');
    p.paint(
      path(
        [
          [0, 150],
          [30, 136],
          [44, 128],
        ],
        8,
      ),
      'road',
    );
    p.room(rect(44, 90, 36, 40), { floor: 'flagstone', wall: 'stonewall', t: 2, doors: [] });
    p.gapIn(rect(44, 112, 2, 12), 'rubble')
      .gapIn(rect(54, 128, 12, 2), 'rubble')
      .gapIn(rect(60, 90, 10, 2), 'rubble');
    p.rough(union(blob(56, 100, 8, 42, 0.4), blob(70, 116, 9, 43, 0.4), blob(50, 124, 6, 44, 0.4)), 'rubble');
    p.block(rect(58, 106, 14, 2), 'timber').block(rect(62, 96, 2, 10), 'timber');
    /* The hidden way: a low door in the outbuilding's back wall, into the rock. */
    p.door(rect(78, 102, 2, 10));
    /* The tunnel, rutted by wheels, wide enough for a wagon. */
    const route: [number, number][] = [
      [80, 107],
      [140, 96],
      [200, 118],
      [262, 104],
      [330, 116],
      [372, 110],
    ];
    p.floor(wander(route, 16, 45, 0.15), 'dirt');
    p.paint(path(route, 7), 'road');
    /* Exit onto the snowbound pass beyond. */
    const east = union(
      wander(
        [
          [396, -10],
          [388, 110],
          [398, 230],
        ],
        56,
        39,
        0.35,
      ),
      blob(392, 112, 30, 46, 0.25),
    );
    p.floor(east, 'snow');
    p.paint(
      path(
        [
          [372, 110],
          [400, 96],
        ],
        8,
      ),
      'road',
    );
    p.rough(blob(366, 118, 6, 47, 0.3), 'snow');
    /* The guards' chamber to the north: stores, a table, cots. */
    p.floor(
      path(
        [
          [124, 96],
          [124, 74],
        ],
        8,
      ),
      'dirt',
    );
    const guard = blob(122, 56, 20, 48, 0.2);
    p.floor(guard, 'cave');
    p.prop('table', 120, 54, { w: 8, h: 4 })
      .prop('chair', 116, 58)
      .prop('chair', 124, 58)
      .prop('bed', 106, 48, { w: 4, h: 7 })
      .prop('bed', 112, 44, { w: 4, h: 7, rot: 90 });
    p.prop('crate', 134, 46).prop('crate', 138, 50).prop('barrel', 136, 62).prop('barrel', 133, 66).prop('chest', 110, 64);
    p.light(122, 56, { name: 'Hooded lantern', bright: 15, dim: 15 });
    /* The cistern to the south: steps down to black water. */
    p.floor(
      path(
        [
          [206, 120],
          [212, 148],
        ],
        8,
      ),
      'dirt',
    );
    const cistern = blob(214, 170, 26, 49, 0.15);
    p.floor(cistern, 'flagstone');
    p.water(blob(216, 174, 19, 50, 0.15));
    p.water(blob(217, 176, 13, 51, 0.15), true);
    p.prop('pillar', 196, 160).prop('pillar', 234, 160).prop('pillar', 198, 190).prop('pillar', 234, 188);
    p.prop('barrel', 200, 150).prop('bones', 230, 152);
    /* A side working to the north-east: a broken wagon, old bones. */
    p.floor(
      path(
        [
          [300, 112],
          [304, 80],
        ],
        8,
      ),
      'dirt',
    );
    const working = blob(304, 62, 18, 52, 0.3);
    p.floor(working, 'cave');
    p.prop('cart', 300, 58, { rot: 70 }).prop('bones', 312, 70).prop('crate', 290, 66, { rot: 20 }).prop('web', 318, 52, { r: 5 });
    p.scatter('stalagmite', working, 3, { gap: 8 });
    /* The fall: a stretch half-choked with rubble and boulders, squeezed down to one file. */
    const fall = blob(262, 104, 14, 53, 0.25);
    p.rough(fall, 'rubble');
    p.wall(minus(blob(262, 96, 9, 54, 0.3), path(route, 6)), 'rock');
    p.prop('boulder', 252, 110, { r: 3 }).prop('boulder', 274, 112, { r: 2.5 }).prop('boulder', 266, 114, { r: 2 });
    p.rough(blob(156, 100, 5, 55, 0.3), 'rubble');
    /* Lanterns on hooks along the way, and the odd crate left behind. */
    p.light(104, 104, { name: 'Hooded lantern', bright: 15, dim: 15 }).light(206, 116, { name: 'Hooded lantern', bright: 15, dim: 15 });
    p.light(336, 112, { name: 'Hooded lantern', bright: 15, dim: 15 });
    p.prop('crate', 178, 104).prop('barrel', 182, 102).prop('crate', 322, 122);
    /* Pines and rocks outside both ends. */
    p.scatter('pine', west, 7, { gap: 14, r: [4, 6], onlyOn: '.' });
    p.scatter('pine', east, 5, { gap: 12, r: [4, 6], onlyOn: '.' });
    p.scatter('boulder', union(west, east), 5, { gap: 16, r: [2, 3], onlyOn: '.' });
    return p;
  },
};
