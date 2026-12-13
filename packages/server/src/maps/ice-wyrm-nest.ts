import { blob, minus, path, Plan, rect, union, wander, type PlannedMap, type Shape } from './plan';

/* The feet in both shapes. */
const both = (a: Shape, b: Shape): Shape => ({ box: a.box, has: (x, y) => a.has(x, y) && b.has(x, y) });

/** A young white dragon's lair above the pass: a frozen cave mouth on a ledge, ice floors, a crevasse, a frozen waterfall, the hollow. */
export const ICE_WYRM_NEST: PlannedMap = {
  id: 'ice-wyrm-nest',
  name: 'Ice wyrm’s nest',
  width: 300,
  height: 300,
  about:
    'A young white dragon’s lair high above the pass: a cave mouth hung with icicles on a narrow cliff ledge, slick ice floors among icicle pillars, a deep crevasse crossed by one snow bridge, a frozen waterfall with an ice ramp beside it, the bones and broken shields of relief columns, and the dragon’s hollow above, all in pale light through the ice.',
  plan: () => {
    const p = new Plan({ w: 300, h: 300, ground: 'ice', solid: 'rock', light: 'dim', seed: 405 });
    /* The ledge along the cliff face, and the drop to the pass below it. */
    const ledge = wander(
      [
        [-10, 272],
        [70, 266],
        [150, 262],
        [230, 270],
        [310, 264],
      ],
      24,
      61,
      0.3,
    );
    p.floor(ledge, 'snow');
    p.gap(
      wander(
        [
          [-10, 296],
          [150, 290],
          [310, 296],
        ],
        22,
        62,
        0.3,
      ),
    );
    p.rough(union(blob(40, 266, 8, 63, 0.4), blob(250, 268, 7, 64, 0.4)), 'snow');
    /* The cave mouth and the lower cave, its floor slick ice; a side chamber west. */
    const mouth = blob(150, 238, 20, 65, 0.2);
    const lower = blob(150, 196, 50, 66, 0.22);
    const west = blob(80, 182, 26, 67, 0.25);
    p.floor(mouth, 'snow');
    p.floor(
      path(
        [
          [112, 186],
          [96, 184],
        ],
        14,
      ),
      'ice',
    );
    p.floor(lower, 'ice').floor(west, 'ice');
    p.rough(union(lower, west), 'ice');
    /* Firm snow trodden in a track from the mouth to the bridge and on to the ramp. */
    p.floor(
      path(
        [
          [150, 250],
          [148, 226],
          [150, 200],
          [170, 176],
          [196, 160],
        ],
        6,
      ),
      'snow',
    );
    /* The crevasse across the lower cave, crossed by a snow bridge. */
    p.gap(
      both(
        wander(
          [
            [56, 206],
            [110, 212],
            [150, 204],
            [196, 210],
            [214, 196],
          ],
          9,
          68,
          0.3,
        ),
        union(lower, west),
      ),
    );
    p.floor(rect(146, 196, 7, 16), 'snow');
    /* The upper gallery and the dragon's hollow at its back. */
    const upper = blob(160, 92, 46, 69, 0.2);
    const hollow = blob(150, 58, 26, 70, 0.15);
    p.floor(upper, 'snow').floor(hollow, 'snow');
    p.rough(minus(upper, hollow, blob(160, 110, 12, 71, 0.3)), 'ice');
    /* The step between the gallery and the lower cave: a frozen waterfall down its face, an ice ramp at its east end. */
    const stepLine: [number, number][] = [
      [104, 140],
      [130, 134],
      [156, 138],
      [184, 136],
    ];
    const step = both(wander(stepLine, 20, 74, 0.2), rect(112, 0, 76, 300));
    p.floor(step, 'ice');
    p.paint(
      path(
        [
          [160, 92],
          [150, 112],
          [140, 130],
        ],
        8,
      ),
      'ice',
    );
    const face = both(wander(stepLine, 7, 75, 0.3), rect(112, 0, 76, 300));
    p.wall(face, 'rock');
    p.paint(face, 'ice');
    p.rough(blob(140, 150, 10, 72, 0.3), 'ice');
    /* Heights: the ledge and the lower cave low, the gallery, the hollow and the top of the step high, the ramp between. */
    p.level(rect(0, 0, 300, 300), 'low');
    p.level(union(upper, hollow, both(step, rect(0, 0, 300, 136))), 'high');
    p.floor(rect(186, 124, 16, 26), 'snow');
    p.stairs(rect(186, 124, 16, 26));
    /* The ramp's foot opens south onto the lower cave: a ramp is climbed from its ends, not its sides. */
    p.floor(rect(184, 150, 20, 10), 'snow');
    /* Icicle pillars, glinting in the pale light. */
    for (const [x, y, r] of [
      [128, 232, 1.4],
      [172, 234, 1.4],
      [138, 222, 1.1],
      [162, 220, 1.2],
      [118, 176, 2],
      [186, 184, 1.8],
      [130, 168, 1.6],
      [70, 170, 2],
      [92, 196, 1.6],
      [128, 92, 2],
      [190, 78, 2],
      [178, 112, 1.6],
      [140, 112, 1.8],
      [196, 102, 1.4],
    ] as const)
      if (r >= 1.6) p.wall(blob(x, y, r * 1.4, Math.round(x * 7 + y), 0.3), 'rock').paint(blob(x, y, r * 1.4, Math.round(x * 7 + y), 0.3), 'ice');
      else p.prop('crystal', x, y, { r: r * 2, tint: '#6fbfea', unlit: true });
    p.scatter('stalagmite', union(lower, upper), 8, { gap: 14, onlyOn: '.,' });
    /* What is left of the relief columns: bones, broken shields, a smashed sledge, spilled stores. */
    for (const [x, y] of [
      [140, 244],
      [166, 228],
      [124, 190],
      [178, 196],
      [82, 172],
      [176, 72],
    ] as const)
      p.prop('bones', x, y, { r: 3 });
    for (const [x, y] of [
      [136, 240],
      [170, 232],
      [128, 186],
      [182, 192],
      [86, 168],
      [96, 178],
      [168, 82],
    ] as const)
      p.prop('roundtable', x, y, { r: 1.2 });
    p.prop('cart', 74, 190, { rot: 60 }).prop('crate', 66, 176, { rot: 25 }).prop('barrel', 88, 192).prop('crate', 160, 186, { rot: 40 });
    /* The hollow: the wyrm's scraped bed, the loot it keeps, a frozen pool. */
    p.prop('hoard', 150, 52, { r: 8 });
    p.prop('bones', 134, 62, { r: 3 }).prop('bones', 166, 64, { r: 3 }).prop('chest', 140, 44, { rot: 20 }).prop('roundtable', 160, 42, { r: 1.2 });
    p.rough(blob(194, 90, 8, 73, 0.3), 'ice');
    p.scatter('boulder', ledge, 6, { gap: 24, r: [2, 3.5] });
    /* Pale light through the ice of the roof and walls; daylight at the mouth. */
    for (const [x, y] of [
      [150, 58],
      [190, 90],
      [130, 100],
      [150, 190],
      [84, 182],
      [190, 196],
      [134, 146],
    ] as const)
      p.light(x, y, { name: 'Light through the ice', bright: 0, dim: 20 });
    p.light(150, 258, { name: 'Daylight at the cave mouth', bright: 15, dim: 20 });
    return p;
  },
};
