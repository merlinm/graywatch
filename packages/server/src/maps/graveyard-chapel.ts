import { Plan, path, rect, type PlannedMap } from './plan';

/** A walled graveyard at night: a chapel, rows of graves, a mausoleum and a crypt sunk in the ground. */
export const GRAVEYARD_CHAPEL: PlannedMap = {
  id: 'graveyard-chapel',
  name: 'Graveyard and chapel',
  width: 200,
  height: 200,
  about:
    'A fenced graveyard by night: a small chapel with candles burning, rows of headstones and open graves, a sealed mausoleum and steps down to a sunken crypt.',
  plan: () => {
    const p = new Plan({ w: 200, h: 200, ground: 'grass', light: 'dark', seed: 308 });
    /* Overgrown corners outside the fence and along it. */
    p.rough(rect(0, 0, 200, 14), 'undergrowth')
      .rough(rect(0, 0, 14, 200), 'undergrowth')
      .rough(rect(186, 0, 14, 200), 'undergrowth');
    p.rough(rect(150, 140, 30, 34), 'undergrowth');
    /* The lane outside and the path in from the gate. */
    p.floor(rect(0, 184, 200, 16), 'road');
    p.floor(rect(96, 70, 8, 116), 'flagstone');
    p.floor(
      path(
        [
          [100, 120],
          [150, 120],
        ],
        5,
      ),
      'flagstone',
    );
    p.floor(
      path(
        [
          [100, 82],
          [44, 82],
          [44, 76],
        ],
        5,
      ),
      'flagstone',
    );
    /* The iron fence round it all: a gate on the lane, a gap where it has fallen at the back. */
    const fence = (s: ReturnType<typeof rect>) => p.block(s, 'stonewall');
    fence(rect(18, 178, 200 - 36, 2));
    fence(rect(18, 18, 200 - 36, 2));
    fence(rect(18, 18, 2, 162));
    fence(rect(180, 18, 2, 162));
    p.door(rect(95, 178, 10, 2), true);
    p.floor(rect(150, 18, 8, 2), 'grass').rough(rect(146, 16, 16, 6), 'rubble');
    /* The chapel: a nave with pews, an altar on a step, a vestry to the side. */
    p.room(rect(72, 24, 56, 48), {
      floor: 'flagstone',
      wall: 'stonewall',
      t: 2,
      doors: [
        { side: 's', at: 24, w: 8, open: true },
        { side: 'e', at: 8 },
      ],
    });
    p.wall(rect(108, 26, 2, 22)).door(rect(108, 36, 2, 4));
    for (let y = 46; y < 66; y += 6) p.prop('bench', 86, y, { w: 12 }).prop('bench', 114, y, { w: 12 });
    p.prop('altar', 92, 32, { w: 10, h: 4 }).prop('rug', 100, 52, { w: 6, h: 30, tint: '#5a1a1a' });
    p.prop('brazier', 82, 30).prop('brazier', 102, 30).prop('column', 80, 42).prop('column', 120, 42);
    p.prop('shelf', 118, 28, { w: 12 }).prop('chest', 122, 44);
    /* Headstones in rows either side of the path. */
    for (let y = 92; y < 170; y += 11)
      for (let x = 28; x < 90; x += 9) {
        p.prop('gravestone', x, y, { rot: (x * 7 + y) % 3 === 0 ? 8 : 0 });
      }
    for (let y = 132; y < 170; y += 11) for (let x = 112; x < 146; x += 9) p.prop('gravestone', x, y);
    for (let y = 66; y < 100; y += 11) for (let x = 146; x < 176; x += 9) p.prop('gravestone', x, y, { rot: x % 2 ? -6 : 0 });
    /* Open graves, freshly dug, with their spoil. */
    p.gap(rect(116, 92, 3, 7), 'chasm').gap(rect(126, 92, 3, 7), 'chasm');
    p.rough(rect(119, 92, 3, 7), 'dirt').rough(rect(129, 92, 3, 7), 'dirt');
    p.prop('bones', 136, 100, { r: 2 }).prop('cart', 140, 104, { rot: 90 });
    /* The mausoleum, its door shut fast. */
    p.room(rect(150, 106, 26, 28), { floor: 'marble', wall: 'stonewall', t: 2, doors: [{ side: 'w', at: 12, w: 4 }] });
    p.prop('sarcophagus', 164, 120, { w: 4, h: 10 }).prop('statue', 172, 112).prop('statue', 172, 128);
    /* The crypt: a sunken yard down steps, its door in the far wall. */
    p.level(rect(24, 28, 40, 40), 'low');
    p.floor(rect(24, 28, 40, 40), 'flagstone');
    p.room(rect(24, 28, 40, 18), { floor: 'flagstone', wall: 'stonewall', t: 2, doors: [{ side: 's', at: 18, w: 4 }] });
    p.prop('sarcophagus', 34, 36, { rot: 90 }).prop('sarcophagus', 54, 36, { rot: 90 }).prop('bones', 44, 38);
    p.stairs(rect(38, 68, 12, 8));
    p.prop('statue', 28, 64).prop('statue', 60, 64);
    /* Dead trees and a yew or two. */
    for (const [x, y, r] of [
      [30, 172, 6],
      [168, 30, 7],
      [164, 162, 5],
      [8, 100, 6],
      [192, 70, 5],
      [60, 100, 4],
    ] as const)
      p.prop('deadtree', x, y, { r });
    p.prop('tree', 140, 50, { r: 8 }).prop('tree', 8, 30, { r: 7 });
    p.scatter('bush', rect(20, 20, 160, 158), 8, { gap: 14 });
    /* Lights: lanterns at the gate and the crypt, candles in the chapel (its braziers), a ghost-light in the crypt. */
    p.light(90, 186, { name: 'Gate lantern', bright: 10, dim: 15 }).light(110, 186, { name: 'Gate lantern', bright: 10, dim: 15 });
    p.light(100, 120, { name: 'Lantern on a post', bright: 10, dim: 15 }).light(44, 72, { name: 'Lantern on a post', bright: 10, dim: 10 });
    p.light(146, 120, { name: 'Lantern by the mausoleum', bright: 5, dim: 15 }).light(44, 37, { name: 'Pale crypt-light', bright: 5, dim: 10 });
    p.light(100, 74, { name: 'Light from the chapel door', bright: 5, dim: 15 });
    p.light(30, 150, { name: 'Moonlight', bright: 0, dim: 20 }).light(160, 60, { name: 'Moonlight', bright: 0, dim: 20 });
    return p;
  },
};
