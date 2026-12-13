import { blob, ellipse, Plan, path, rect, wander, type PlannedMap } from './plan';

/** A snowy pass: a road winding between cliffs, a ledge road above with a ruined waystation, a rockfall and a frozen tarn. */
export const MOUNTAIN_PASS: PlannedMap = {
  id: 'mountain-pass',
  name: 'Snowy mountain pass',
  width: 400,
  height: 200,
  about:
    'A road winds through a snowbound pass between cliffs; ramps climb to a ledge road and a ruined waystation above, while a rockfall and drifts choke the way below.',
  plan: () => {
    const p = new Plan({ w: 400, h: 200, ground: 'snow', solid: 'rock', light: 'bright', seed: 307 });
    /* The pass below. */
    const valley = wander(
      [
        [-10, 140],
        [80, 128],
        [160, 146],
        [240, 130],
        [320, 120],
        [410, 108],
      ],
      66,
      71,
      0.3,
    );
    p.floor(valley, 'snow');
    p.floor(blob(300, 160, 26, 72, 0.3), 'snow');
    /* The ledge road above, wider round the waystation. */
    const ledge = wander(
      [
        [24, 46],
        [120, 36],
        [200, 46],
        [290, 40],
        [372, 52],
      ],
      20,
      73,
      0.25,
    );
    const yard = ellipse(204, 44, 34, 26);
    p.floor(ledge, 'snow').floor(yard, 'snow');
    p.level(rect(0, 0, 400, 200), 'low');
    p.level(ledge, 'high').level(yard, 'high');
    /* Ramps cut up the cliff from the pass to the ledge. */
    p.stairs(
      path(
        [
          [62, 52],
          [72, 104],
        ],
        9,
      ),
    );
    p.stairs(
      path(
        [
          [352, 56],
          [340, 96],
        ],
        9,
      ),
    );
    /* The road. */
    p.paint(
      path(
        [
          [0, 140],
          [80, 130],
          [160, 146],
          [240, 132],
          [320, 122],
          [400, 110],
        ],
        12,
      ),
      'road',
    );
    /* Drifts against the cliffs, and the rockfall across the road. */
    for (const [x, y, r, s] of [
      [30, 160, 16, 74],
      [120, 116, 14, 75],
      [200, 170, 18, 76],
      [270, 104, 12, 77],
      [380, 134, 14, 78],
      [100, 40, 10, 79],
      [300, 38, 10, 80],
    ] as const)
      p.rough(blob(x, y, r, s, 0.4), 'snow');
    p.rough(blob(168, 142, 20, 81, 0.35), 'rubble');
    p.wall(blob(160, 152, 7, 82, 0.4), 'rock');
    for (const [x, y, r] of [
      [170, 132, 4],
      [178, 148, 3],
      [158, 138, 3.5],
      [174, 156, 2.5],
      [152, 160, 3],
    ] as const)
      p.prop('boulder', x, y, { r });
    /* The frozen tarn in the bay south of the road. */
    p.rough(blob(300, 166, 16, 83, 0.25), 'ice');
    p.water(blob(300, 168, 6, 84, 0.3), true);
    /* The ruined waystation: broken walls, a fallen column, a cold hearth. */
    p.room(rect(186, 28, 38, 30), { floor: 'flagstone', wall: 'stonewall', t: 2, doors: [{ side: 's', at: 16, w: 6, open: true }] });
    p.gapIn(rect(186, 36, 2, 8), 'rubble')
      .gapIn(rect(210, 28, 10, 2), 'rubble')
      .gapIn(rect(222, 44, 2, 10), 'rubble');
    p.rough(rect(188, 30, 8, 6), 'rubble')
      .rough(rect(212, 30, 8, 5), 'rubble')
      .rough(rect(218, 46, 5, 8), 'rubble');
    p.prop('column', 196, 50).prop('column', 214, 50).prop('pillar', 196, 36);
    p.prop('brazier', 205, 40, { unlit: true }).prop('bones', 200, 46).prop('chest', 214, 38).prop('crate', 191, 52);
    /* Pines along the slopes and on the ledge. */
    p.scatter('pine', valley, 30, { gap: 12, r: [4, 6], onlyOn: '.,' });
    p.scatter('pine', ledge, 10, { gap: 14, r: [4, 5], onlyOn: '.,' });
    p.scatter('rock', valley, 12, { gap: 14 });
    p.prop('cart', 110, 132, { rot: 100 }).prop('crate', 118, 138).prop('barrel', 104, 140);
    return p;
  },
};
