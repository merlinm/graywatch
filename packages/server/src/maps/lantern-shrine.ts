import { blob, disc, minus, path, Plan, rect, ring, union, type PlannedMap, type Shape } from './plan';

/* The feet in both shapes. */
const both = (a: Shape, b: Shape): Shape => ({ box: a.box, has: (x, y) => a.has(x, y) && b.has(x, y) });

/** A felari lantern shrine on a grassy hilltop at night: the round shrine and its great lantern, standing stones, gorse, the keeper's hut. */
export const LANTERN_SHRINE: PlannedMap = {
  id: 'lantern-shrine',
  name: 'Lantern shrine on a hill',
  width: 200,
  height: 200,
  about:
    'A felari lantern shrine on a hilltop at night: a round stone shrine whose great lantern stands dark on its plinth, a ring of standing stones, a path climbing through gorse, a few wind-bent trees and the keeper’s hut.',
  plan: () => {
    const p = new Plan({ w: 200, h: 200, ground: 'grass', light: 'dark', seed: 402 });
    const hill = blob(100, 96, 76, 31, 0.1);
    const crown = blob(100, 88, 40, 32, 0.12);
    const slope = minus(hill, crown);
    /* The slope: gorse and heather, hard going off the path. */
    p.paint(hill, 'meadow');
    p.rough(both(slope, union(blob(46, 70, 18, 33), blob(150, 120, 20, 34), blob(66, 140, 16, 35), blob(150, 50, 12, 36))), 'undergrowth');
    p.rough(both(slope, union(blob(36, 110, 7, 37), blob(126, 160, 6, 38))), 'rubble');
    /* The path up from the south, in turns, to the shrine's door; a track over the crown to the hut. */
    const way = path(
      [
        [112, 200],
        [100, 178],
        [118, 160],
        [102, 140],
        [108, 124],
        [100, 104],
      ],
      6,
    );
    p.floor(way, 'dirt');
    p.floor(
      path(
        [
          [112, 92],
          [132, 76],
          [146, 66],
        ],
        4,
      ),
      'dirt',
    );
    p.paint(disc(100, 88, 22), 'grass');
    /* The standing stones in a ring about the shrine. */
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + 0.2;
      if (Math.abs(a - Math.PI / 2) < 0.3) continue;
      p.prop('gravestone', 100 + Math.cos(a) * 30, 88 + Math.sin(a) * 30, { w: 6, h: 3, rot: Math.round((a * 180) / Math.PI + 90) });
    }
    p.prop('boulder', 74, 62, { r: 3 }).prop('rock', 128, 112);
    /* The shrine: a round stone house, open by an arch to the south and a narrow one to the north. */
    p.wall(disc(100, 86, 14), 'stonewall');
    p.floor(disc(100, 86, 11), 'marble');
    p.floor(both(ring(100, 86, 10, 15), rect(97, 96, 6, 6)), 'flagstone');
    p.floor(both(ring(100, 86, 10, 15), rect(98, 70, 4, 6)), 'flagstone');
    p.prop('circle', 100, 86, { r: 8, tint: '#e8c26a' });
    /* The great lantern on its plinth, cat-statues guarding the arch. */
    p.prop('statue', 100, 86, { r: 3 });
    p.prop('crystal', 100, 86, { r: 1.6, tint: '#ffe2a0', unlit: true });
    p.light(100, 86, { name: 'Great lantern', bright: 30, dim: 30, lit: false });
    p.prop('statue', 94, 104, { r: 1.8 }).prop('statue', 106, 104, { r: 1.8 });
    p.prop('bench', 92, 80, { w: 2, h: 5 }).prop('bench', 108, 80, { w: 2, h: 5 });
    /* The keeper's hut: one room, a lamp in the window. */
    p.room(rect(140, 52, 24, 18), { floor: 'planks', wall: 'stonewall', doors: [{ side: 'w', at: 10, w: 3 }] });
    p.prop('bed', 159, 57, { w: 3, h: 6 }).prop('table', 150, 58, { w: 5, h: 3 }).prop('chair', 150, 62).prop('shelf', 150, 54, { w: 8, h: 1.5 });
    p.prop('chest', 160, 66).prop('barrel', 144, 66);
    p.hazard(rect(141, 55, 2, 4), 'lava');
    p.light(150, 60, { name: 'Keeper’s lamp', bright: 5, dim: 10 }).light(142, 57, { name: 'Banked fire', bright: 0, dim: 10 });
    p.prop('crate', 168, 60).prop('crate', 168, 64).prop('barrel', 136, 50);
    /* Heights: the low ground, the slope, the crown. */
    p.level(rect(0, 0, 200, 200), 'low');
    p.level(hill, 'medium');
    p.level(crown, 'high');
    /* Gorse (yellow-flowered) on the slope; a few wind-bent trees, the wood below. */
    p.scatter('bush', slope, 34, { gap: 8, onlyOn: ',' });
    for (const pr of p.props.filter((q) => q.kind === 'bush')) p.prop('mushrooms', pr.x, pr.y, { r: 2.2, tint: '#e6c13a' });
    p.scatter('bush', minus(crown, disc(100, 86, 20)), 4, { gap: 12 });
    p.prop('tree', 72, 104, { r: 6 }).prop('tree', 132, 98, { r: 5 }).prop('deadtree', 60, 80, { r: 5 });
    const low = minus(rect(0, 0, 200, 200), blob(100, 96, 82, 31, 0.1), way);
    p.scatter('tree', low, 26, { gap: 15, r: [6, 9] });
    p.scatter('pine', low, 8, { gap: 15, r: [4, 6] });
    p.scatter('rock', slope, 8, { gap: 14 });
    /* Moonlight on the open crown. */
    p.light(70, 120, { name: 'Moonlight', bright: 0, dim: 20 }).light(134, 120, { name: 'Moonlight', bright: 0, dim: 20 });
    return p;
  },
};
