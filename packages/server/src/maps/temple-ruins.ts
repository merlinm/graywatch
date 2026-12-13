import { blob, minus, path, Plan, rect, union, type PlannedMap, type Shape } from './plan';

/* The feet in both shapes. */
const both = (a: Shape, b: Shape): Shape => ({ box: a.box, has: (x, y) => a.has(x, y) && b.has(x, y) });

/** An overgrown temple: broken walls and columns, a reflecting pool down the nave, an altar on a stepped dais. */
export const TEMPLE_RUINS: PlannedMap = {
  id: 'temple-ruins',
  name: 'Temple ruins',
  width: 200,
  height: 200,
  about:
    'A forgotten temple swallowed by the forest: broken walls and fallen columns, rubble and brush, a still reflecting pool down the nave and an altar on a stepped dais.',
  plan: () => {
    const p = new Plan({ w: 200, h: 200, ground: 'grass', light: 'bright', seed: 207 });
    const floor = rect(53, 33, 94, 134);
    /* The old processional way from the south, its paving half gone. */
    const way = path(
      [
        [100, 200],
        [100, 168],
      ],
      14,
    );
    p.paint(way, 'flagstone');
    /* The temple floor: marble, mossy and cracked. */
    p.floor(floor, 'marble');
    p.paint(both(floor, union(blob(64, 150, 10, 73), blob(136, 46, 8, 74), blob(130, 120, 7, 75), blob(60, 70, 6, 76))), 'moss');
    /* The walls, broken through in many places. */
    const outline = minus(rect(50, 30, 100, 140), floor);
    p.wall(
      both(
        outline,
        union(
          rect(50, 30, 46, 3),
          rect(110, 30, 40, 3),
          rect(50, 30, 3, 40),
          rect(50, 86, 3, 34),
          rect(50, 138, 3, 32),
          rect(147, 30, 3, 26),
          rect(147, 70, 3, 60),
          rect(147, 148, 3, 22),
          rect(50, 167, 36, 3),
          rect(114, 167, 36, 3),
        ),
      ),
    );
    /* The screen wall between the nave and the sanctum. */
    p.wall(union(rect(53, 78, 22, 3), rect(124, 78, 23, 3), rect(84, 78, 6, 3), rect(110, 78, 6, 3)));
    /* Rubble where the walls fell, brush pushing up through the floor. */
    p.rough(union(blob(103, 32, 6, 77), blob(50, 78, 6, 78), blob(149, 62, 5, 79), blob(52, 128, 5, 80), blob(149, 140, 5, 81), blob(78, 79, 4, 82)), 'rubble');
    p.rough(union(blob(70, 112, 6, 83), blob(132, 98, 6, 84), blob(126, 154, 7, 85), blob(66, 46, 5, 86)), 'undergrowth');
    /* The stepped dais and the altar. */
    p.level(rect(0, 0, 200, 200), 'low');
    p.level(rect(84, 42, 32, 18), 'high');
    p.stairs(minus(rect(80, 38, 40, 26), rect(84, 42, 32, 18)));
    p.prop('altar', 100, 49).prop('brazier', 89, 47).prop('brazier', 111, 47);
    p.prop('statue', 92, 43, { r: 2 }).prop('statue', 108, 43, { r: 2 });
    /* The reflecting pool down the nave. */
    p.water(rect(88, 100, 24, 46));
    p.water(rect(91, 103, 18, 40), true);
    /* The columns, some still standing, some fallen to rubble. */
    const fallen = new Set(['66,110', '134,140', '134,65', '66,155']);
    for (const x of [66, 134])
      for (const y of [50, 65, 95, 110, 125, 140, 155]) {
        if (fallen.has(`${x},${y}`)) {
          p.rough(blob(x + 2, y + 2, 4, x + y), 'rubble');
          p.prop('rock', x + 3, y + 4, { r: 2 }).prop('rock', x - 1, y + 1, { r: 1.5 });
        } else p.prop('column', x, y, { r: 2.5 });
      }
    p.prop('statue', 86, 172, { r: 2.5 }).prop('rock', 114, 174, { r: 2.5 });
    /* Trees breaking through, and the forest all round. */
    p.prop('tree', 124, 90, { r: 7 }).prop('tree', 79, 124, { r: 6 }).prop('tree', 126, 160, { r: 6 });
    const outside = minus(rect(0, 0, 200, 200), rect(44, 24, 112, 152), way);
    p.scatter('tree', outside, 30, { gap: 15, r: [6, 9] });
    p.scatter('bush', outside, 16, { gap: 9 });
    p.rough(union(blob(30, 100, 8, 87), blob(172, 70, 7, 88), blob(170, 180, 8, 89), blob(20, 20, 8, 90)), 'undergrowth');
    p.scatter('bush', floor, 6, { gap: 14 });
    return p;
  },
};
