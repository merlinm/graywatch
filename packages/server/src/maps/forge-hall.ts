import { blob, Plan, rect, type PlannedMap } from './plan';

/** A forge hall cut in the rock: lava channels and their bridges, forges, an overseer's gallery. */
export const FORGE_HALL: PlannedMap = {
  id: 'forge-hall',
  name: 'Forge hall',
  width: 200,
  height: 150,
  about: 'A deep forge hall lit by its own lava channels: stone bridges between the forges, and an overseer’s gallery above it all.',
  plan: () => {
    const p = new Plan({ w: 200, h: 150, ground: 'flagstone', solid: 'rock', light: 'dark', seed: 505 });
    /* The hall, with its great doors west and a postern east. */
    p.floor(rect(0, 40, 8, 10), 'flagstone');
    p.floor(rect(192, 98, 8, 5), 'flagstone');
    p.room(rect(8, 18, 184, 114), {
      t: 2,
      wall: 'stonewall',
      doors: [
        { side: 'w', at: 22, w: 10, open: true },
        { side: 'e', at: 80, w: 5 },
      ],
    });
    /* The lava: a feed from the north wall, a channel across the hall. */
    p.hazard(rect(96, 20, 8, 48), 'lava');
    p.hazard(rect(10, 68, 180, 8), 'lava');
    /* Stone bridges. */
    for (const x of [28, 112, 152]) p.floor(rect(x, 66, 12, 12), 'cobble');
    p.floor(rect(94, 38, 12, 8), 'cobble');
    /* Quenching troughs and slag heaps. */
    p.water(rect(54, 87, 10, 3))
      .water(rect(134, 87, 10, 3))
      .water(rect(46, 52, 3, 8));
    p.rough(blob(176, 92, 6, 1, 0.3), 'rubble');
    p.rough(blob(20, 30, 5, 2, 0.3), 'rubble');
    p.rough(blob(140, 30, 5, 3, 0.3), 'rubble');
    /* The overseer's gallery along the south wall, up a stair. */
    const gallery = rect(10, 112, 180, 18);
    p.level(rect(0, 0, 200, 150), 'low');
    p.level(gallery, 'high');
    p.paint(gallery, 'marble');
    p.stairs(rect(90, 102, 20, 10));
    /* Columns holding up the roof. */
    for (const x of [24, 56, 144, 176]) for (const y of [36, 96]) p.prop('column', x, y, { r: 2.5 });
    for (const x of [40, 160]) p.prop('column', x, 122, { r: 2.5 });
    /* Forges and anvils on both banks. */
    for (const x of [40, 64, 136, 164]) p.prop('forge', x, 60).prop('anvil', x, 54);
    for (const x of [60, 80, 140]) p.prop('forge', x, 84).prop('anvil', x + 6, 92);
    /* Stores: ore carts, coal, finished work. */
    p.prop('cart', 120, 30, { rot: 90 }).prop('crate', 70, 26).prop('crate', 74, 26).prop('barrel', 80, 24);
    p.prop('barrel', 170, 24).prop('barrel', 174, 24).prop('shelf', 120, 100, { w: 10, h: 2 });
    p.prop('chest', 30, 100).prop('crate', 24, 104).prop('table', 118, 92, { w: 8, h: 4 });
    /* The gallery: the overseer's table and seat, braziers. */
    p.prop('table', 130, 120, { w: 10, h: 4 }).prop('throne', 130, 126).prop('chair', 126, 116).prop('chair', 134, 116);
    p.prop('statue', 70, 122, { r: 3 }).prop('statue', 150, 122, { r: 3 });
    p.prop('brazier', 20, 120).prop('brazier', 184, 120).prop('brazier', 100, 124);
    /* The glow off the lava. */
    for (let x = 16; x < 190; x += 22) p.light(x, 72, { name: 'Lava glow', bright: 10, dim: 15 });
    p.light(100, 26, { name: 'Lava glow', bright: 10, dim: 15 }).light(100, 54, { name: 'Lava glow', bright: 10, dim: 15 });
    return p;
  },
};
