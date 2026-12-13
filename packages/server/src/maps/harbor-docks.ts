import { Plan, rect, wander, type PlannedMap } from './plan';

/** A harbour by night: warehouses on the quay, three piers over deep water, boats tied up and a slipway down to a shingle beach. */
export const HARBOR_DOCKS: PlannedMap = {
  id: 'harbor-docks',
  name: 'Harbour docks at night',
  width: 300,
  height: 250,
  about: 'A lantern-lit quay at night: three warehouses, piers running out over black water, moored boats, stacked cargo and a slipway down to the beach.',
  plan: () => {
    const p = new Plan({ w: 300, h: 250, ground: 'cobble', light: 'dark', seed: 303 });
    /* The sea: deep everywhere past the quay, shallows over the beach in the west. */
    p.water(rect(0, 112, 300, 138), true);
    p.floor(rect(0, 104, 34, 30), 'sand');
    p.water(
      wander(
        [
          [16, 130],
          [14, 170],
          [20, 250],
        ],
        28,
        41,
        0.2,
      ),
    );
    p.floor(rect(0, 118, 26, 14), 'sand');
    p.paint(rect(0, 100, 300, 12), 'flagstone');
    /* The street behind the quay. */
    p.paint(rect(0, 72, 300, 28), 'road');
    /* Piers: planks over the water. */
    p.floor(rect(50, 112, 12, 104), 'planks');
    p.floor(rect(134, 112, 12, 72), 'planks').floor(rect(112, 184, 56, 26), 'planks');
    p.floor(rect(226, 112, 12, 118), 'planks').floor(rect(238, 150, 24, 10), 'planks');
    /* Boats tied up along the piers. */
    p.prop('boat', 72, 150, { w: 8, h: 22 }).prop('boat', 40, 190, { rot: 8 }).prop('boat', 124, 140);
    p.prop('boat', 156, 148, { w: 8, h: 22 }).prop('boat', 214, 196, { rot: -6 }).prop('boat', 250, 180, { w: 10, h: 26, tint: '#3a2a20' });
    p.prop('boat', 190, 228, { rot: 70 });
    /* The harbourmaster's hut at the end of the middle pier. */
    p.room(rect(124, 190, 32, 18), { floor: 'planks', wall: 'timber', doors: [{ side: 'n', at: 14, open: true }] });
    p.prop('table', 134, 199, { w: 6, h: 3 }).prop('chest', 150, 203).prop('shelf', 134, 205, { w: 10 });
    p.light(140, 186, { name: 'Pier lantern', bright: 15, dim: 15 }).light(140, 199, { name: 'Harbourmaster’s lamp', bright: 10, dim: 10 });
    /* Warehouses. */
    p.room(rect(16, 12, 74, 58), {
      floor: 'planks',
      wall: 'timber',
      t: 2,
      doors: [
        { side: 's', at: 30, w: 10, open: true },
        { side: 'e', at: 8 },
      ],
    });
    p.room(rect(112, 8, 78, 60), {
      floor: 'flagstone',
      wall: 'brick',
      t: 2,
      doors: [
        { side: 's', at: 34, w: 10 },
        { side: 'w', at: 40 },
      ],
    });
    p.room(rect(212, 12, 74, 58), {
      floor: 'planks',
      wall: 'timber',
      t: 2,
      doors: [
        { side: 's', at: 14, w: 10, open: true },
        { side: 'w', at: 10 },
      ],
    });
    /* Their cargo: stacks of crates and rows of barrels with aisles. */
    for (let x = 24; x < 84; x += 12) for (const y of [20, 26]) p.prop('crate', x, y, { w: 4, h: 4 });
    for (let y = 40; y < 62; y += 5) p.prop('barrel', 24, y).prop('barrel', 28, y);
    p.prop('cart', 70, 52, { rot: 90 }).prop('crate', 58, 44).prop('crate', 62, 46);
    for (let x = 120; x < 184; x += 10) p.prop('shelf', x + 3, 18, { w: 2, h: 10 });
    for (let x = 120; x < 184; x += 10) p.prop('shelf', x + 3, 38, { w: 2, h: 10 });
    p.prop('chest', 176, 58).prop('chest', 170, 58).prop('table', 126, 58, { w: 6, h: 3 });
    for (let x = 220; x < 280; x += 7) p.prop('barrel', x, 20);
    p.prop('haystack', 268, 50).prop('crate', 250, 40, { w: 5, h: 5 }).prop('crate', 256, 46).prop('crate', 238, 54).prop('cart', 222, 44);
    p.rough(rect(240, 22, 30, 10), 'rubble');
    /* A collapsed stack spilled across the street. */
    p.rough(rect(184, 78, 18, 10), 'rubble');
    /* Cargo on the quay, nets and a tar fire for the watch. */
    for (const [x, y] of [
      [30, 92],
      [34, 94],
      [100, 90],
      [104, 90],
      [176, 94],
      [204, 92],
      [270, 94],
      [274, 90],
    ] as const)
      p.prop('crate', x, y);
    for (const [x, y] of [
      [86, 104],
      [90, 106],
      [164, 104],
      [256, 104],
      [260, 106],
      [62, 82],
    ] as const)
      p.prop('barrel', x, y);
    p.prop('cart', 120, 84, { rot: 90 }).prop('campfire', 190, 104, { r: 2 }).prop('bench', 196, 98).prop('crate', 56, 140).prop('barrel', 230, 220);
    p.prop('crate', 232, 160).prop('barrel', 258, 154).prop('crate', 250, 153);
    /* The slipway: the quay drops to the beach in the west. */
    p.level(rect(0, 0, 300, 250), 'high');
    p.level(rect(0, 112, 34, 138), 'low');
    p.stairs(rect(6, 104, 16, 8));
    p.block(rect(22, 104, 12, 8), 'flagstone');
    p.paint(rect(22, 104, 12, 8), 'stonewall');
    p.prop('boat', 12, 150, { rot: 10, tint: '#5a4030' });
    p.scatter('rock', rect(0, 116, 30, 40), 4, { gap: 8, onlyOn: '.~' });
    /* Lanterns along the quay, on the warehouses and the pier heads. */
    for (const x of [20, 76, 120, 170, 220, 280]) p.light(x, 108, { name: 'Quay lantern', bright: 15, dim: 15 });
    p.light(56, 214, { name: 'Pier-end lantern', bright: 10, dim: 15 }).light(232, 228, { name: 'Pier-end lantern', bright: 10, dim: 15 });
    p.light(52, 72, { name: 'Lamp over the door', bright: 10, dim: 15 }).light(151, 70, { name: 'Lamp over the door', bright: 10, dim: 15 });
    p.light(226, 72, { name: 'Lamp over the door', bright: 10, dim: 15 });
    p.prop('torch', 40, 40).prop('torch', 150, 30).prop('torch', 250, 30);
    return p;
  },
};
