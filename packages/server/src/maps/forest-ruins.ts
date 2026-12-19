import { blob, disc, minus, path, Plan, rect, ring, union, wander, type PlannedMap } from './plan';

const SIDE = 1000;

/** Deep woods at dusk, with a ruined temple at their heart. */
export const FOREST_RUINS: PlannedMap = {
  id: 'forest-ruins',
  name: 'Forest ruins',
  width: SIDE,
  height: SIDE,
  about:
    'A dense forest at dusk, 200 squares a side: an overgrown road to a ruined temple and its sanctum, a ravine with a rope bridge and a fallen-log crossing, a stream, a ruined tower, an old graveyard with a mausoleum, a bandit camp behind a broken palisade, and a hunter’s lodge.',
  plan: () => {
    const p = new Plan({ w: SIDE, h: SIDE, ground: 'grass', light: 'dim', seed: 1006 });
    const r = p.r;
    for (let k = 0; k < 24; k++) p.paint(blob(r() * SIDE, r() * SIDE, 30 + r() * 60, 800 + k, 0.4), 'moss');
    /* The overgrown road, from the south edge to the temple, and a track east. */
    const road = path(
      [
        [500, 1000],
        [470, 820],
        [520, 640],
        [500, 540],
      ],
      12,
    );
    p.floor(road, 'road');
    const track = path(
      [
        [560, 420],
        [760, 400],
        [1000, 360],
      ],
      9,
    );
    p.floor(track, 'dirt');
    for (let k = 0; k < 6; k++) p.rough(blob(480 + r() * 40, 560 + k * 75, 6, 810 + k, 0.4), 'undergrowth');
    /* The stream, north to south-west; the ravine across the north-west, with two crossings. */
    p.water(
      wander(
        [
          [300, 0],
          [260, 300],
          [360, 560],
          [300, 800],
          [180, 1000],
        ],
        12,
        820,
        0.3,
      ),
    );
    p.gap(
      wander(
        [
          [0, 180],
          [200, 140],
          [420, 60],
          [520, 0],
        ],
        20,
        821,
        0.3,
      ),
    );
    p.floor(rect(196, 106, 10, 66), 'planks');
    p.block(rect(194, 106, 2, 66), 'timber').block(rect(206, 106, 2, 66), 'timber');
    p.floor(rect(372, 50, 8, 56), 'planks');

    /* The temple: a broken enclosure wall round a pillared court, the sanctum within. */
    const court = { x: 380, y: 330, w: 240, h: 200 };
    p.room(rect(court.x, court.y, court.w, court.h), { wall: 'stonewall', t: 4, floor: 'flagstone' });
    for (const g of [rect(490, 526, 20, 4), rect(380, 400, 4, 30), rect(616, 380, 4, 50), rect(440, 330, 30, 4), rect(560, 330, 24, 4)]) p.floor(g, 'rubble');
    for (let k = 0; k < 7; k++) p.rough(blob(court.x + 20 + r() * (court.w - 40), court.y + 20 + r() * (court.h - 40), 5 + r() * 6, 830 + k, 0.45), 'rubble');
    for (let y = court.y + 30; y < court.y + court.h - 20; y += 30)
      for (const x of [court.x + 30, court.x + court.w - 30]) if (r() < 0.75) p.prop('column', x, y, { r: 3 });
    p.prop('statue', 470, 500, { r: 3 }).prop('statue', 530, 500, { r: 3 }).prop('boulder', 420, 460, { r: 4 });
    p.room(rect(450, 360, 100, 110), { wall: 'stonewall', t: 3, floor: 'marble', doors: [{ side: 's', at: 45, w: 10, open: true }] });
    p.prop('altar', 500, 378).prop('brazier', 486, 378).prop('brazier', 514, 378).prop('rug', 500, 420, { w: 10, h: 60, tint: '#4e6b3a' });
    p.rough(blob(530, 440, 8, 840, 0.4), 'rubble');
    /* The ruined tower in the north-east. */
    p.wall(minus(ring(800, 200, 22, 28), rect(790, 222, 20, 10)), 'stonewall');
    p.floor(disc(800, 200, 22), 'flagstone');
    p.rough(blob(796, 194, 8, 841, 0.4), 'rubble');
    p.prop('ladder', 808, 196).prop('crate', 790, 210);
    /* The old graveyard in the south-west, and its mausoleum. */
    const yard = { x: 120, y: 700, w: 170, h: 130 };
    p.floor(rect(yard.x, yard.y, yard.w, yard.h), 'grass');
    p.block(
      minus(rect(yard.x, yard.y, yard.w, yard.h), rect(yard.x + 2, yard.y + 2, yard.w - 4, yard.h - 4), rect(yard.x + yard.w - 2, yard.y + 50, 2, 20)),
      'stonewall',
    );
    p.scatter('gravestone', rect(yard.x + 8, yard.y + 8, yard.w - 70, yard.h - 16), 34, { gap: 7 });
    p.room(rect(yard.x + yard.w - 54, yard.y + 30, 44, 54), { wall: 'stonewall', t: 2, floor: 'flagstone', doors: [{ side: 'w', at: 24, w: 5 }] });
    p.prop('sarcophagus', yard.x + yard.w - 32, yard.y + 50).prop('sarcophagus', yard.x + yard.w - 24, yard.y + 64);
    /* The bandit camp in the south-east: a broken palisade, tents, fires. */
    const camp = { x: 700, y: 700, w: 180, h: 150 };
    p.floor(rect(camp.x, camp.y, camp.w, camp.h), 'dirt');
    p.line(camp.x, camp.y, camp.x + 70, camp.y, { t: 2, wall: 'palisade' }).line(camp.x + 100, camp.y, camp.x + camp.w, camp.y, { t: 2, wall: 'palisade' });
    p.line(camp.x + camp.w, camp.y, camp.x + camp.w, camp.y + camp.h, { t: 2, wall: 'palisade' });
    p.line(camp.x, camp.y + camp.h, camp.x + 120, camp.y + camp.h, { t: 2, wall: 'palisade' });
    for (const [x, y, t] of [
      [730, 730, '#7a4b2a'],
      [780, 725, '#5a5a2a'],
      [840, 740, '#7a2a2a'],
      [740, 810, '#4a4a6a'],
      [850, 815, '#6a5a3a'],
    ] as const)
      p.prop('tent', x, y, { tint: t });
    p.prop('campfire', 790, 775).prop('campfire', 820, 800);
    p.prop('cart', 870, 760, { rot: 80 }).prop('crate', 760, 790).prop('crate', 764, 796).prop('barrel', 860, 790).prop('cage', 720, 780);
    /* The hunter's lodge in the west. */
    p.floor(disc(120, 480, 40), 'grass');
    p.room(rect(100, 460, 40, 30), { wall: 'timber', floor: 'planks', doors: [{ side: 'e', at: 12, w: 4 }] });
    p.prop('table', 112, 470).prop('bed', 104, 476).prop('shelf', 112, 463, { w: 10, h: 2 }).prop('campfire', 160, 476, { unlit: true });

    /* The forest itself, everywhere the ruins, the road and the clearings leave free. */
    const clear = union(
      rect(court.x - 20, court.y - 20, court.w + 40, court.h + 40),
      disc(800, 200, 40),
      rect(yard.x - 10, yard.y - 10, yard.w + 20, yard.h + 20),
      rect(camp.x - 10, camp.y - 10, camp.w + 20, camp.h + 20),
      disc(120, 480, 44),
      road,
      track,
    );
    const forest = minus(rect(0, 0, SIDE, SIDE), clear);
    p.scatter('tree', forest, 1200, { gap: 17, r: [5, 8] });
    p.scatter('pine', minus(rect(0, 0, SIDE, 300), clear), 160, { gap: 12 });
    p.scatter('bush', forest, 300, { gap: 9 });
    for (let k = 0; k < 30; k++) p.rough(minus(blob(r() * SIDE, r() * SIDE, 12 + r() * 20, 850 + k, 0.4), clear), 'undergrowth');
    p.scatter('deadtree', forest, 30, { gap: 40 });
    p.scatter('mushrooms', forest, 25, { gap: 30, tint: '#c9a35a' });
    return p;
  },
};
