import { blob, Plan, path, rect, wander, type PlannedMap, type Shape } from './plan';

/* The feet in both shapes. */
const both = (a: Shape, b: Shape): Shape => ({ box: a.box, has: (x, y) => a.has(x, y) && b.has(x, y) });

/** A river crossing: a stone bridge with a toll hut, a ford downstream reached down the banks, fields either side. */
export const RIVER_BRIDGE: PlannedMap = {
  id: 'river-bridge',
  name: 'River crossing',
  width: 300,
  height: 200,
  about:
    'A deep river in a sunken bed: the road crosses on a parapeted stone bridge past a toll hut, and a ford downstream is reached by ramps down the muddy banks.',
  plan: () => {
    const p = new Plan({ w: 300, h: 200, ground: 'grass', light: 'bright', seed: 305 });
    const course: [number, number][] = [
      [150, -10],
      [140, 60],
      [155, 120],
      [150, 210],
    ];
    const bed = path(course, 56);
    const river = wander(course, 28, 51, 0.2);
    /* Meadows and fields on the high ground. */
    p.paint(blob(60, 150, 40, 52, 0.4), 'meadow').paint(blob(250, 160, 36, 53, 0.4), 'meadow');
    p.paint(rect(196, 96, 90, 44), 'dirt');
    for (let y = 99; y < 136; y += 7) p.rough(rect(199, y, 84, 4), 'crops');
    p.wall(rect(194, 94, 94, 2), 'hedge')
      .wall(rect(194, 140, 94, 2), 'hedge')
      .wall(rect(286, 94, 2, 48), 'hedge');
    p.paint(rect(14, 14, 80, 40), 'dirt');
    for (let x = 17; x < 92; x += 7) p.rough(rect(x, 17, 4, 34), 'crops');
    p.wall(rect(12, 12, 84, 2), 'hedge')
      .wall(rect(12, 12, 2, 44), 'hedge')
      .wall(rect(12, 54, 60, 2), 'hedge');
    /* The riverbed: muddy banks below the fields, the deep river down the middle. */
    p.floor(bed, 'mud');
    p.rough(both(bed, blob(150, 30, 40, 54, 0.4)), 'mud');
    p.water(river, true);
    p.level(rect(0, 0, 300, 200), 'high');
    p.level(bed, 'low');
    /* The road and the bridge: a deck over the bed, parapets either side. */
    p.floor(
      path(
        [
          [0, 74],
          [100, 70],
          [200, 70],
          [300, 64],
        ],
        10,
      ),
      'road',
    );
    p.floor(rect(104, 65, 80, 10), 'flagstone');
    p.level(rect(104, 63, 80, 14), 'high');
    p.block(rect(104, 63, 80, 2), 'stonewall').block(rect(104, 75, 80, 2), 'stonewall');
    p.prop('pillar', 104, 64).prop('pillar', 183, 64).prop('pillar', 104, 76).prop('pillar', 183, 76);
    /* The toll hut and its bar across half the road. */
    p.room(rect(190, 42, 24, 18), {
      floor: 'planks',
      wall: 'stonewall',
      doors: [
        { side: 's', at: 4, open: true },
        { side: 'e', at: 8 },
      ],
    });
    p.prop('table', 202, 48, { w: 6, h: 3 }).prop('chest', 209, 55).prop('chair', 202, 52).prop('bed', 194, 50, { w: 3, h: 6 });
    p.block(rect(192, 65, 1, 5), 'timber');
    p.prop('barrel', 188, 62).prop('crate', 217, 58).prop('torch', 189, 62, { unlit: true });
    /* The ford downstream: shallows across the river, ramps down both banks, a track to it. */
    p.water(
      both(
        bed,
        path(
          [
            [110, 157],
            [150, 161],
            [196, 155],
          ],
          14,
        ),
      ),
    );
    p.stairs(rect(114, 150, 14, 18)).stairs(rect(176, 148, 14, 18));
    /* Anglers' steps down to the banks above the bridge. */
    p.stairs(rect(110, 22, 12, 10)).stairs(rect(166, 26, 12, 10));
    p.floor(
      path(
        [
          [100, 74],
          [100, 120],
          [116, 158],
        ],
        6,
      ),
      'dirt',
    );
    p.floor(
      path(
        [
          [186, 158],
          [189, 146],
          [189, 90],
          [196, 72],
        ],
        6,
      ),
      'dirt',
    );
    p.scatter('rock', both(bed, rect(120, 152, 60, 14)), 5, { gap: 7, onlyOn: '~' });
    /* Reeds and rocks along the banks, a boat drawn up. */
    p.scatter('reeds', bed, 14, { gap: 9, onlyOn: '.,' });
    p.scatter('boulder', bed, 4, { gap: 20, onlyOn: '.,' });
    p.prop('boat', 168, 110, { rot: 160 });
    /* Trees and bushes on the high ground. */
    p.scatter('tree', rect(0, 80, 110, 120), 10, { gap: 18, r: [6, 9] });
    p.scatter('tree', rect(190, 0, 110, 40), 5, { gap: 18, r: [6, 9] });
    p.scatter('tree', rect(190, 145, 110, 55), 5, { gap: 18, r: [6, 9] });
    p.scatter('bush', rect(0, 0, 300, 200), 14, { gap: 12 });
    p.prop('cart', 60, 66, { rot: 88 }).prop('haystack', 40, 62);
    return p;
  },
};
