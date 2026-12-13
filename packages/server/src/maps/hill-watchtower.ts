import { blob, disc, minus, path, Plan, rect, ring, union, type PlannedMap, type Shape } from './plan';

/* The feet in both shapes. */
const both = (a: Shape, b: Shape): Shape => ({ box: a.box, has: (x, y) => a.has(x, y) && b.has(x, y) });

/** A round stone watchtower on a hilltop, ringed by a ruined wall, with paths up the brushy slope. */
export const HILL_WATCHTOWER: PlannedMap = {
  id: 'hill-watchtower',
  name: 'Hill watchtower',
  width: 150,
  height: 150,
  about: 'A lone round watchtower on a hilltop: brush-choked slopes climbed by two paths, broken wall stubs about the crown, boulders, trees and a pond below.',
  plan: () => {
    const p = new Plan({ w: 150, h: 150, ground: 'grass', light: 'bright', seed: 204 });
    const hill = blob(75, 74, 50, 21, 0.12);
    const crown = blob(75, 72, 27, 22, 0.1);
    const slope = minus(hill, crown);
    /* The slope: brush and scree, hard going off the paths. */
    p.paint(hill, 'meadow');
    p.rough(slope, 'undergrowth');
    p.rough(both(slope, union(blob(40, 60, 9, 23), blob(112, 92, 10, 24), blob(70, 116, 8, 25))), 'rubble');
    const paths = union(
      path(
        [
          [76, 150],
          [72, 126],
          [80, 108],
          [75, 92],
        ],
        6,
      ),
      path(
        [
          [150, 18],
          [124, 30],
          [106, 46],
          [96, 56],
        ],
        6,
      ),
    );
    p.floor(paths, 'dirt');
    /* The crown: a ruined ring wall, rubble where it fell. */
    p.paint(crown, 'grass');
    const wallRing = ring(75, 72, 21, 23.5);
    p.wall(both(wallRing, union(rect(48, 40, 22, 22), rect(86, 44, 18, 10), rect(94, 66, 10, 12), rect(50, 82, 14, 14), rect(84, 88, 12, 8))), 'stonewall');
    p.rough(both(ring(75, 72, 18, 27), union(blob(56, 52, 5, 26), blob(98, 60, 4, 27), blob(60, 92, 4, 28))), 'rubble');
    /* The tower: thick round walls, a door to the south. */
    p.wall(disc(75, 70, 12), 'stonewall');
    p.floor(disc(75, 70, 8.5), 'planks');
    p.door(both(rect(73, 76, 4, 8), ring(75, 70, 8.5, 12.5)), true);
    p.prop('ladder', 75, 64, { w: 3, h: 6 });
    p.prop('table', 70, 71, { w: 4, h: 6 }).prop('chest', 80, 66).prop('barrel', 81, 72).prop('bed', 69, 64, { w: 3, h: 6 });
    /* The watch fire and the lookouts' stores on the crown. */
    p.prop('campfire', 88, 80).prop('crate', 62, 72).prop('crate', 62, 76).prop('barrel', 65, 80);
    /* Heights: low ground below, the slope between, the crown on top. */
    p.level(rect(0, 0, 150, 150), 'low');
    p.level(hill, 'medium');
    p.level(crown, 'high');
    /* Boulders on the slope. */
    p.prop('boulder', 114, 104, { r: 6 }).prop('boulder', 106, 110, { r: 3 }).prop('boulder', 34, 84, { r: 5 });
    p.scatter('boulder', slope, 8, { gap: 12, r: [2, 4], onlyOn: ',' });
    p.scatter('rock', minus(crown, disc(75, 70, 14)), 5, { gap: 8 });
    /* The low ground: woods, and a pond in the south-west. */
    p.water(blob(24, 126, 13, 33, 0.25));
    p.water(blob(22, 128, 6, 34, 0.2), true);
    p.prop('reeds', 34, 116).prop('reeds', 12, 120);
    const low = minus(rect(0, 0, 150, 150), blob(75, 74, 56, 21, 0.12), blob(24, 126, 18, 33, 0.25), paths);
    p.scatter('tree', low, 18, { gap: 14, r: [6, 8] });
    p.scatter('bush', low, 10, { gap: 9 });
    p.scatter('tree', slope, 3, { gap: 20, r: [5, 6], onlyOn: ',' });
    return p;
  },
};
