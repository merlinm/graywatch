import { blob, disc, path, Plan, rect, ring, union, type PlannedMap, type Shape } from './plan';

/* The feet in both shapes. */
const both = (a: Shape, b: Shape): Shape => ({ box: a.box, has: (x, y) => a.has(x, y) && b.has(x, y) });

/** The ground floor of a wizard's round tower: library, summoning chamber, laboratory, a stair up, a garden with a pond. */
export const WIZARD_TOWER: PlannedMap = {
  id: 'wizard-tower',
  name: 'Wizard’s tower',
  width: 100,
  height: 100,
  about:
    'A mage’s round tower at dusk: a library, a summoning circle ringed by glowing crystals, an alchemy laboratory, a stair to the landing above and a walled garden with a pond.',
  plan: () => {
    const p = new Plan({ w: 100, h: 100, ground: 'grass', light: 'dim', seed: 205 });
    const cx = 50;
    const cy = 42;
    const inside = disc(cx, cy, 30);
    /* The garden: a path to the door, flower beds, a pond, hedges. */
    p.paint(rect(0, 70, 100, 30), 'meadow');
    p.paint(
      path(
        [
          [50, 100],
          [50, 72],
        ],
        6,
      ),
      'cobble',
    );
    p.wall(union(rect(0, 80, 40, 3), rect(60, 80, 40, 3)), 'hedge');
    p.wall(union(rect(4, 6, 3, 40), rect(93, 6, 3, 40)), 'hedge');
    p.rough(union(rect(12, 86, 14, 10), rect(30, 86, 10, 6)), 'crops');
    p.water(blob(76, 92, 7, 51, 0.2));
    p.water(blob(77, 93, 3, 52, 0.2), true);
    p.prop('reeds', 68, 90).prop('reeds', 84, 87);
    p.prop('tree', 10, 12, { r: 7 }).prop('tree', 90, 64, { r: 6 }).prop('tree', 8, 66, { r: 6 });
    p.prop('bush', 30, 76).prop('bush', 70, 76).prop('bush', 88, 12).prop('statue', 40, 94);
    p.light(44, 84, { name: 'Lantern', bright: 5, dim: 15 });
    p.light(56, 96, { name: 'Lantern', bright: 5, dim: 15 });
    /* The tower: thick round walls, inner walls between three rooms. */
    p.wall(disc(cx, cy, 33.5));
    p.floor(inside, 'flagstone');
    p.paint(both(inside, rect(0, 0, 34, 100)), 'planks');
    p.paint(both(inside, rect(66, 0, 34, 100)), 'tile');
    p.wall(both(union(rect(33, 0, 2, 100), rect(65, 0, 2, 100)), inside));
    p.door(rect(33, 40, 2, 4));
    p.door(rect(65, 46, 2, 4), true);
    p.door(both(rect(48, 66, 4, 12), ring(cx, cy, 29.5, 34)));
    /* The stair up to the landing, along the north wall. */
    const landing = both(rect(36, 10, 28, 8), inside);
    p.paint(landing, 'planks');
    p.level(rect(0, 0, 100, 100), 'low');
    p.level(landing, 'high');
    p.stairs(rect(44, 18, 12, 6));
    p.light(50, 14, { name: 'Floating light', bright: 5, dim: 10 });
    /* The summoning chamber: the circle, glowing crystals about it. */
    p.prop('circle', 50, 46, { r: 9, tint: '#9a6aff' });
    p.light(50, 46, { name: 'Summoning circle', bright: 5, dim: 10 });
    for (const [x, y] of [
      [39, 34],
      [61, 34],
      [39, 58],
      [61, 58],
    ] as const)
      p.prop('crystal', x, y, { tint: '#a080ff' });
    /* The library: shelves, a reading table. */
    for (const y of [26, 32, 52, 58]) p.prop('shelf', 28, y, { w: 6, h: 2 });
    p.prop('roundtable', 26, 43).prop('chair', 22, 43).prop('chair', 30, 43);
    p.prop('rug', 26, 43, { w: 10, h: 8, tint: '#3a4a7a' });
    p.light(26, 43, { name: 'Floating light', bright: 5, dim: 10 });
    /* The laboratory: workbenches, a bubbling spill, stores. */
    p.prop('table', 73, 32, { w: 8, h: 4 }).prop('table', 73, 56, { w: 8, h: 4 });
    p.hazard(disc(76, 44, 2.5), 'lava');
    p.light(76, 44, { name: 'Alchemical fire', bright: 5, dim: 10 });
    p.prop('barrel', 80, 38).prop('barrel', 81, 50).prop('crate', 72, 58).prop('chest', 72, 24);
    p.prop('crystal', 70, 44, { tint: '#60e0c0' });
    p.light(70, 22, { name: 'Floating light', bright: 5, dim: 10 });
    return p;
  },
};
