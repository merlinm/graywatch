import { blob, minus, path, Plan, rect, union, type PlannedMap } from './plan';

/** A frontier outpost at dusk: a log palisade ringed by a ditch, watchtowers, barracks, a stable and the campfire. */
export const PALISADE_OUTPOST: PlannedMap = {
  id: 'palisade-outpost',
  name: 'Palisade outpost',
  width: 200,
  height: 200,
  about:
    'A frontier fort at dusk: a muddy ditch crossed by a bridge to the shut gate, a log palisade with four watchtowers, barracks, a stable and a campfire.',
  plan: () => {
    const p = new Plan({ w: 200, h: 200, ground: 'grass', light: 'dim', seed: 203 });
    /* The forest edge all round, and the track in from the south. */
    const outside = minus(rect(0, 0, 200, 200), rect(28, 28, 144, 144));
    p.paint(
      path(
        [
          [100, 200],
          [98, 186],
          [100, 168],
        ],
        10,
      ),
      'road',
    );
    p.scatter('pine', minus(outside, rect(86, 168, 28, 32)), 34, { gap: 13, r: [4, 6] });
    p.scatter('deadtree', minus(outside, rect(86, 168, 28, 32)), 5, { gap: 20 });
    p.scatter('bush', outside, 10, { gap: 10 });
    /* The ditch: heavy mud sloping to a wet bottom. */
    p.rough(minus(rect(33, 33, 134, 134), rect(43, 43, 114, 114)), 'mud');
    p.water(union(rect(37, 60, 3, 22), rect(120, 37, 26, 3), rect(160, 110, 3, 30), rect(52, 160, 20, 3)));
    /* Inside the stockade: trampled earth. */
    p.floor(rect(47, 47, 106, 106), 'dirt');
    p.wall(minus(rect(45, 45, 110, 110), rect(47, 47, 106, 106)), 'palisade');
    /* The gate, shut for the night, and the bridge over the ditch. */
    p.door(rect(96, 153, 8, 2));
    p.floor(rect(94, 155, 12, 14), 'planks');
    p.block(rect(94, 155, 1, 14), 'timber').block(rect(105, 155, 1, 14), 'timber');
    p.prop('torch', 91, 158).prop('torch', 109, 158);
    /* Heights: the ground around, a low ditch bottom, raised tower platforms. */
    p.level(rect(0, 0, 200, 200), 'medium');
    p.level(minus(rect(36, 36, 128, 128), rect(40, 40, 120, 120)), 'low');
    p.level(rect(94, 155, 12, 14), 'medium');
    /* Four watchtowers in the corners: railed platforms up a ladder. */
    const towers = [
      [47, 47, 's'],
      [143, 47, 's'],
      [47, 143, 'n'],
      [143, 143, 'n'],
    ] as const;
    for (const [x, y, side] of towers) {
      p.floor(rect(x, y, 10, 10), 'planks');
      p.block(minus(rect(x, y, 10, 10), rect(x + 1, y + 1, 8, 8)), 'timber');
      p.level(rect(x, y, 10, 10), 'high');
      const ly = side === 's' ? y + 9 : y - 2;
      p.floor(rect(x + 4, side === 's' ? y + 9 : y, 3, 1), 'planks');
      p.stairs(rect(x + 4, ly, 3, 3));
      p.prop('ladder', x + 5.5, side === 's' ? y + 10.5 : y - 0.5, { w: 3, h: 4 });
      p.prop('torch', x + 5, y + 5);
    }
    /* The barracks: bunks in two rows, a door to the yard. */
    p.room(rect(62, 50, 44, 26), { wall: 'timber', t: 2, floor: 'planks', doors: [{ side: 's', at: 20, w: 4, open: true }] });
    for (const x of [68, 78, 88, 98]) p.prop('bed', x, 56, { w: 4, h: 6 }).prop('bed', x, 69, { w: 4, h: 6 });
    p.light(84, 63, { name: 'Lantern', bright: 5, dim: 10 });
    /* The stable: stalls, hay, open on the yard. */
    p.room(rect(118, 62, 32, 40), { wall: 'timber', t: 2, floor: 'dirt' });
    p.gapIn(rect(118, 74, 2, 16), 'dirt');
    for (const y of [72, 82, 92]) p.block(rect(134, y, 14, 1), 'timber');
    p.prop('haystack', 142, 68, { r: 3 }).prop('haystack', 142, 96, { r: 3 }).prop('barrel', 124, 66);
    p.light(126, 82, { name: 'Lantern', bright: 5, dim: 10 });
    /* The campfire, logs to sit on, tents for the overflow. */
    p.prop('campfire', 100, 110);
    p.prop('bench', 100, 102, { w: 8, h: 2 }).prop('bench', 100, 118, { w: 8, h: 2 }).prop('bench', 91, 110, { w: 8, h: 2, rot: 90 });
    p.prop('tent', 70, 100, { tint: '#8a7a5a' }).prop('tent', 70, 122, { tint: '#6a6a4a' });
    /* Supplies stacked by the walls. */
    p.scatter('crate', rect(112, 120, 26, 18), 6, { gap: 5 });
    p.scatter('barrel', rect(112, 120, 26, 18), 4, { gap: 5 });
    p.prop('cart', 128, 110, { rot: 90 });
    p.prop('crate', 52, 80).prop('crate', 52, 84).prop('barrel', 56, 82);
    p.rough(blob(118, 142, 6, 9), 'mud');
    return p;
  },
};
