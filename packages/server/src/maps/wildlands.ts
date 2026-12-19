import { blob, disc, minus, path, Plan, rect, ring, wander, type PlannedMap } from './plan';

const SIDE = 1000;

/** Open country for travel and skirmishes: a river, a road, woods, a farm and a few landmarks. */
export const WILDLANDS: PlannedMap = {
  id: 'wildlands',
  name: 'Wildlands',
  width: SIDE,
  height: SIDE,
  about:
    'Open country 200 squares a side, in daylight: a broad river with a timber bridge and two fords, a crossroads, three woods thick with undergrowth, a walled farm with its fields, a reedy pond, a standing-stone circle on a rise, a rocky outcrop and a ruined watchtower.',
  plan: () => {
    const p = new Plan({ w: SIDE, h: SIDE, ground: 'grass', light: 'bright', seed: 1004 });
    /* Meadow patches over the grass. */
    for (let k = 0; k < 14; k++) p.paint(blob(80 + ((k * 137) % 860), 60 + ((k * 263) % 880), 40 + (k % 4) * 15, 600 + k, 0.4), 'meadow');
    /* The river, west to east: deep in its channel, shallow along its banks. */
    const course: [number, number][] = [
      [0, 330],
      [180, 380],
      [360, 350],
      [540, 420],
      [720, 400],
      [860, 470],
      [1000, 450],
    ];
    p.water(wander(course, 46, 601, 0.2));
    p.water(wander(course, 24, 602, 0.15), true);
    /* The road: north to south across the bridge, and a track east to west at the crossroads. */
    const road: [number, number][] = [
      [470, 0],
      [500, 180],
      [520, 380],
      [540, 620],
      [500, 1000],
    ];
    p.floor(path(road, 14), 'road');
    p.floor(
      path(
        [
          [0, 640],
          [300, 610],
          [538, 620],
          [800, 690],
          [1000, 700],
        ],
        10,
      ),
      'road',
    );
    p.floor(rect(510, 356, 22, 108), 'planks');
    p.block(rect(508, 356, 2, 108), 'planks').block(rect(532, 356, 2, 108), 'planks');
    /* Two fords: the deep channel gives way to shallows. */
    p.water(rect(170, 330, 40, 100));
    p.water(rect(840, 420, 40, 100));
    /* Three woods: trees, pines and thick undergrowth, with a few glades. */
    const woods = [blob(180, 140, 150, 610, 0.3), blob(820, 180, 170, 611, 0.3), blob(200, 840, 160, 612, 0.3)];
    woods.forEach((w, k) => {
      p.paint(w, 'undergrowth');
      p.rough(blob([180, 820, 200][k]! + 30, [140, 180, 840][k]! - 20, 50, 620 + k, 0.4), 'undergrowth');
      p.scatter(k === 1 ? 'pine' : 'tree', w, 160, { gap: 15, r: [5, 8] });
      p.scatter('bush', w, 40, { gap: 10 });
    });
    /* The farm, south-east of the crossroads: a hedged yard, a farmhouse and a barn, fields beyond. */
    p.line(600, 720, 760, 720, { t: 2, wall: 'hedge' }).line(600, 720, 600, 860, { t: 2, wall: 'hedge' });
    p.line(760, 720, 760, 860, { t: 2, wall: 'hedge' }).line(600, 860, 760, 860, { t: 2, wall: 'hedge' });
    p.floor(rect(670, 718, 20, 4), 'dirt').floor(rect(598, 780, 4, 16), 'dirt');
    p.paint(rect(602, 722, 156, 136), 'dirt');
    p.room(rect(620, 740, 50, 34), { wall: 'timber', floor: 'planks', doors: [{ side: 's', at: 20, w: 5 }] });
    p.prop('table', 640, 752).prop('bed', 628, 746).prop('bed', 662, 746).prop('barrel', 664, 766);
    p.room(rect(690, 760, 54, 70), { wall: 'timber', floor: 'dirt', doors: [{ side: 'w', at: 30, w: 10, open: true }] });
    p.prop('haystack', 712, 780).prop('haystack', 726, 806).prop('cart', 706, 812, { rot: 90 });
    p.prop('well', 640, 820);
    for (const [x, y] of [
      [780, 730],
      [880, 730],
      [780, 820],
      [880, 820],
    ] as const)
      p.rough(rect(x, y, 90, 80), 'crops');
    /* A reedy pond west of the road. */
    p.water(blob(330, 520, 46, 630, 0.25));
    p.water(blob(334, 522, 24, 631, 0.25), true);
    p.scatter('reeds', ring(330, 520, 40, 52), 14, { gap: 6, onlyOn: '.~' });
    /* A standing-stone circle on a rise, east of the road in the north. */
    p.level(disc(680, 90, 44), 'high');
    p.stairs(rect(676, 134, 8, 12));
    p.prop('circle', 680, 90, { r: 22 });
    for (let k = 0; k < 9; k++) p.prop('rock', 680 + 28 * Math.cos((k / 9) * 2 * Math.PI), 90 + 28 * Math.sin((k / 9) * 2 * Math.PI), { r: 2.5 });
    /* A rocky outcrop in the south. */
    const crag = blob(420, 860, 60, 640, 0.35);
    p.paint(crag, 'rubble');
    p.scatter('boulder', crag, 22, { gap: 9, r: [2.5, 5] });
    /* A ruined watchtower on the east track. */
    p.wall(minus(ring(930, 600, 14, 18), rect(918, 610, 10, 10)), 'stonewall');
    p.paint(disc(930, 600, 14), 'flagstone');
    p.rough(blob(926, 596, 6, 641, 0.4), 'rubble');
    p.prop('ladder', 934, 598);
    /* Travellers' camp by the west road. */
    p.prop('campfire', 120, 600).prop('tent', 100, 585, { tint: '#8a6d3b' }).prop('tent', 140, 582, { tint: '#3b5d8a' }).prop('cart', 96, 620, { rot: 15 });
    p.scatter('rock', rect(0, 0, SIDE, SIDE), 60, { gap: 30 });
    return p;
  },
};
