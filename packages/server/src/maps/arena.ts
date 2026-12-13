import { blob, disc, ellipse, minus, Plan, rect, union, type PlannedMap } from './plan';

/** A fighting arena: a sunken oval of sand below tiers of stands, gate ramps, pillars, a fire pit and holding pens. */
export const ARENA: PlannedMap = {
  id: 'arena',
  name: 'Arena',
  width: 250,
  height: 250,
  about:
    'A fighting arena: a sunken sand pit ringed by stands, gate ramps east and west, pillars and wreckage for cover, a burning pit at the centre and barred pens for beasts.',
  plan: () => {
    const p = new Plan({ w: 250, h: 250, ground: 'grass', light: 'bright', seed: 208 });
    const c = 125;
    const pit = ellipse(c, c, 80, 68);
    const pitWall = minus(ellipse(c, c, 84, 72), pit);
    const stands = minus(ellipse(c, c, 114, 108), ellipse(c, c, 84, 72));
    /* Outside: trodden earth by the gates and the stair arches. */
    p.paint(union(rect(0, 110, 30, 30), rect(220, 110, 30, 30), rect(110, 0, 30, 24), rect(110, 226, 30, 24)), 'dirt');
    /* The outer wall, the stands, the wall about the pit. */
    p.wall(minus(ellipse(c, c, 118, 112), ellipse(c, c, 114, 108)));
    p.floor(stands, 'flagstone');
    p.wall(pitWall);
    p.floor(pit, 'sand');
    /* Tiers of benches round the stands. */
    for (const k of [0.86, 0.93])
      for (let a = 0; a < 360; a += 9) {
        const t = (a * Math.PI) / 180;
        const x = c + Math.cos(t) * 114 * k;
        const y = c + Math.sin(t) * 108 * k;
        if (Math.abs(Math.sin(t)) < 0.12 || (x > 94 && x < 156 && (y < 62 || y > 188))) continue;
        p.prop('bench', Math.round(x), Math.round(y), { w: 7, h: 2, rot: a + 90 });
      }
    /* Arches through the outer wall up into the stands, north and south. */
    p.floor(union(rect(119, 8, 12, 12), rect(119, 230, 12, 12)), 'flagstone');
    /* The royal box over the north pens. */
    p.prop('rug', c, 26, { w: 20, h: 6, tint: '#8a2a2a' }).prop('throne', c, 26);
    /* Heights: the stands and outside are high; the pit and the pens low. */
    p.level(rect(0, 0, 250, 250), 'high');
    p.level(pit, 'low');
    /* Gate tunnels east and west: walled ramps down to the sand, a gate at each foot. */
    for (const [x0, ramp, gate, open] of [
      [5, 18, 43, true],
      [203, 205, 205, false],
    ] as const) {
      p.floor(rect(x0, 119, 42, 12), 'flagstone');
      p.wall(union(rect(x0, 117, 42, 2), rect(x0, 131, 42, 2)));
      p.stairs(rect(ramp, 119, 27, 12));
      p.door(rect(gate, 119, 2, 12), open);
      p.prop('brazier', x0 === 5 ? 3 : 247, 114).prop('brazier', x0 === 5 ? 3 : 247, 136);
    }
    /* Holding pens north and south: barred cells with doors onto the sand. */
    for (const [y, dy, py] of [
      [34, 54, 54],
      [195, 195, 190],
    ] as const) {
      for (const [x, at] of [
        [100, 10],
        [124, 12],
      ] as const) {
        p.room(rect(x, y, 26, 22), { wall: 'stonewall', t: 2, floor: 'flagstone' });
        p.floor(rect(x + at, py, 5, 6), 'sand');
        p.door(rect(x + at, dy, 5, 2), x === 100 && y === 195);
        p.prop('cage', x + 7, y + 11, { w: 8, h: 8 }).prop('bones', x + 18, y + 8);
        p.level(rect(x, y, 26, 22), 'low');
        p.level(rect(x + at, py, 5, 6), 'low');
      }
    }
    /* In the pit: the fire pit, pillars, wreckage to hide behind. */
    p.hazard(disc(c, c, 6), 'lava');
    p.light(c, c, { name: 'Fire pit', bright: 15, dim: 15 });
    for (const [x, y] of [
      [92, 100],
      [158, 100],
      [92, 150],
      [158, 150],
    ] as const)
      p.prop('column', x, y, { r: 3 });
    p.prop('cart', 70, 104, { rot: 30 }).prop('crate', 176, 144).prop('crate', 180, 147).prop('barrel', 175, 150);
    p.prop('boulder', 125, 90, { r: 3 }).prop('boulder', 125, 162, { r: 3 }).prop('rock', 68, 150, { r: 2 });
    p.rough(union(blob(75, 128, 7, 91), blob(178, 118, 6, 92), blob(110, 160, 6, 93)), 'rubble');
    /* Braziers round the rim of the stands. */
    for (const [x, y] of [
      [60, 80],
      [190, 80],
      [60, 170],
      [190, 170],
    ] as const)
      p.prop('brazier', x, y);
    /* Stalls and carts in the corners outside. */
    p.prop('stall', 24, 22, { tint: '#8a6a3a' }).prop('stall', 226, 228, { tint: '#3a6a8a' }).prop('cart', 222, 24, { rot: 60 });
    p.scatter('tree', union(rect(0, 0, 40, 40), rect(210, 210, 40, 40), rect(0, 210, 40, 40), rect(210, 0, 40, 40)), 8, { gap: 14, r: [5, 7] });
    return p;
  },
};
