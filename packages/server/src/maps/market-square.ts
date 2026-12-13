import { disc, Plan, rect, ring, type PlannedMap, type WallMaterial } from './plan';

type Side = 'n' | 's' | 'e' | 'w';

/** A town market: a cobbled square round a fountain, rows of stalls, shops on every side and alleys between them. */
export const MARKET_SQUARE: PlannedMap = {
  id: 'market-square',
  name: 'Market square',
  width: 250,
  height: 250,
  about: 'A busy cobbled market round a fountain: stalls and carts, shops facing in on every side, a guildhall on a raised terrace and narrow alleys behind.',
  plan: () => {
    const p = new Plan({ w: 250, h: 250, ground: 'cobble', light: 'bright', seed: 302 });
    /* The back lanes round the edge and the four streets in. */
    p.paint(rect(0, 0, 250, 8), 'road')
      .paint(rect(0, 242, 250, 8), 'road')
      .paint(rect(0, 0, 8, 250), 'road')
      .paint(rect(242, 0, 8, 250), 'road');
    /* A shop: a room with a door onto the square, a few fittings inside. */
    const shop = (x: number, y: number, w: number, h: number, side: Side, open: boolean, wall: WallMaterial, back?: Side) => {
      const at = side === 'n' || side === 's' ? Math.floor(w / 2) - 2 : Math.floor(h / 2) - 2;
      const doors = [{ side, at, open, w: 5 }];
      if (back) doors.push({ side: back, at: 4, open: false, w: 4 });
      p.room(rect(x, y, w, h), { floor: wall === 'brick' ? 'tile' : 'planks', wall, t: 2, doors });
      const cx = x + w / 2;
      const cy = y + h / 2;
      /* A counter across the room, shelves along the back. */
      if (side === 'n' || side === 's') {
        p.prop('table', cx, side === 's' ? cy - 2 : cy + 2, { w: Math.min(14, w - 10), h: 3 });
        p.prop('shelf', cx, side === 's' ? y + 4 : y + h - 4, { w: Math.min(16, w - 8) });
      } else {
        p.prop('table', side === 'e' ? cx - 2 : cx + 2, cy, { w: 3, h: Math.min(14, h - 10) });
        p.prop('shelf', side === 'e' ? x + 4 : x + w - 4, cy, { w: 2, h: Math.min(16, h - 8) });
      }
      p.prop('barrel', x + 5, y + 5).prop('crate', x + w - 6, y + h - 6);
    };
    /* North: the guildhall in the middle, shops either side. */
    shop(12, 12, 44, 34, 's', true, 'timber', 'n');
    shop(64, 12, 30, 34, 's', false, 'brick');
    shop(156, 12, 30, 34, 's', true, 'brick');
    shop(194, 12, 44, 34, 's', false, 'timber', 'n');
    /* South row. */
    shop(12, 204, 40, 34, 'n', true, 'brick', 's');
    shop(60, 204, 44, 34, 'n', false, 'timber');
    shop(146, 204, 44, 34, 'n', true, 'timber');
    shop(198, 204, 40, 34, 'n', false, 'brick', 's');
    /* West and east rows. */
    shop(12, 56, 36, 50, 'e', true, 'timber', 'w');
    shop(12, 144, 36, 52, 'e', false, 'brick');
    shop(202, 56, 36, 50, 'w', false, 'brick');
    shop(202, 144, 36, 52, 'w', true, 'timber', 'e');
    /* The guildhall: a long hall on a terrace above the square, steps down at its front. */
    p.room(rect(102, 8, 46, 38), { floor: 'marble', wall: 'stonewall', t: 2, doors: [{ side: 's', at: 20, w: 6, open: true }] });
    p.prop('rug', 125, 26, { w: 8, h: 22, tint: '#6a2a3a' }).prop('table', 125, 18, { w: 16, h: 4 });
    p.prop('chair', 119, 14).prop('chair', 125, 14).prop('chair', 131, 14).prop('column', 108, 40).prop('column', 142, 40);
    p.floor(rect(98, 46, 54, 14), 'flagstone');
    p.level(rect(0, 0, 250, 250), 'low');
    p.level(rect(102, 8, 46, 40), 'high').level(rect(98, 46, 54, 14), 'high');
    p.stairs(rect(108, 60, 34, 6));
    p.prop('statue', 102, 54).prop('statue', 148, 54);
    /* The fountain in the middle, a flagged ring round it. */
    p.floor(disc(125, 130, 22), 'flagstone');
    p.paint(ring(125, 130, 20, 22), 'cobble');
    p.prop('fountain', 125, 130, { r: 9 });
    p.prop('bench', 125, 146).prop('bench', 125, 114).prop('bench', 109, 130, { rot: 90 }).prop('bench', 141, 130, { rot: 90 });
    /* The stalls: an outer ring of rows with lanes between. */
    for (const [x, y, rot] of [
      [80, 80, 0],
      [100, 80, 0],
      [150, 80, 0],
      [170, 80, 0],
      [80, 180, 0],
      [100, 180, 0],
      [150, 180, 0],
      [170, 180, 0],
      [70, 110, 90],
      [70, 150, 90],
      [180, 110, 90],
      [180, 150, 90],
      [96, 104, 45],
      [154, 156, 45],
      [125, 92, 0],
      [125, 170, 0],
    ] as const)
      p.prop('stall', x, y, { rot });
    p.prop('crate', 89, 76).prop('crate', 160, 76).prop('barrel', 112, 185).prop('barrel', 138, 186).prop('crate', 63, 128);
    p.prop('cart', 92, 160, { rot: 30 }).prop('cart', 162, 100, { rot: -20 }).prop('cart', 225, 125, { rot: 90 });
    p.prop('haystack', 168, 160)
      .prop('crate', 132, 94)
      .prop('crate', 118, 168)
      .prop('barrel', 121, 168)
      .prop('table', 146, 112, { rot: 45 })
      .prop('well', 30, 125);
    /* Mud and spilled straw in the alleys. */
    p.rough(rect(56, 16, 8, 26), 'mud')
      .rough(rect(186, 16, 8, 26), 'mud')
      .rough(rect(104, 208, 10, 24), 'mud')
      .rough(rect(16, 106, 28, 8), 'mud');
    p.prop('barrel', 58, 30).prop('crate', 190, 36).prop('barrel', 214, 112).prop('crate', 30, 136);
    /* A watch lantern on each corner (they show even by day). */
    for (const [x, y] of [
      [56, 50],
      [194, 50],
      [56, 200],
      [194, 200],
    ] as const)
      p.prop('torch', x, y);
    return p;
  },
};
