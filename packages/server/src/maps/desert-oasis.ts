import { blob, Plan, path, rect, type PlannedMap } from './plan';

/** An oasis among dunes: a pool ringed with palms, a merchant camp of tents and a ruined temple on its plinth. */
export const DESERT_OASIS: PlannedMap = {
  id: 'desert-oasis',
  name: 'Desert oasis',
  width: 300,
  height: 300,
  about:
    'A spring-fed pool among rolling dunes: palms and reeds round the water, a merchant caravan camped by its fire, and the broken walls and columns of an old temple on a raised plinth.',
  plan: () => {
    const p = new Plan({ w: 300, h: 300, ground: 'sand', light: 'bright', seed: 309 });
    /* The dunes: hills with gentle flanks you can walk up anywhere. */
    p.level(rect(0, 0, 300, 300), 'low');
    for (const [x, y, r, s] of [
      [46, 46, 36, 91],
      [252, 252, 40, 92],
      [56, 258, 30, 93],
      [278, 170, 20, 94],
      [146, 30, 22, 95],
    ] as const) {
      p.level(blob(x, y, r, s, 0.3), 'medium');
      p.level(blob(x, y, r * 0.55, s, 0.3), 'high');
    }
    /* Soft drifted sand along the dune crests. */
    p.rough(blob(46, 46, 14, 96, 0.4), 'sand').rough(blob(252, 252, 16, 97, 0.4), 'sand');
    /* The oasis: grass round a pool, deep at the spring, shallow at the edges. */
    p.floor(blob(150, 165, 48, 98, 0.25), 'grass');
    p.paint(blob(150, 165, 56, 98, 0.25), 'meadow').floor(blob(150, 165, 44, 98, 0.25), 'grass');
    p.water(blob(150, 165, 26, 99, 0.3));
    p.water(blob(152, 166, 14, 100, 0.3), true);
    p.scatter('reeds', blob(150, 165, 30, 99, 0.3), 10, { gap: 7, onlyOn: '~.' });
    p.scatter('tree', blob(150, 165, 46, 98, 0.25), 14, { gap: 13, r: [5, 7] });
    p.scatter('bush', blob(150, 165, 50, 98, 0.25), 8, { gap: 10 });
    /* The caravan track across the sands. */
    p.paint(
      path(
        [
          [0, 140],
          [80, 150],
          [100, 140],
          [200, 112],
          [300, 100],
        ],
        8,
      ),
      'dirt',
    );
    /* The merchant camp west of the pool: tents round a fire, goods and carts. */
    p.prop('campfire', 82, 160, { r: 2.5 });
    p.prop('tent', 82, 138, { tint: '#c9a46a' }).prop('tent', 82, 182, { rot: 180, tint: '#a04a3a' });
    p.prop('tent', 60, 160, { rot: 270, tint: '#d8c8a0' }).prop('tent', 104, 184, { rot: 180, tint: '#4a6a8a', w: 12, h: 14 });
    p.prop('rug', 82, 160, { w: 14, h: 10, tint: '#8a3a2a' });
    p.prop('cart', 104, 138, { rot: 90 }).prop('cart', 60, 186, { rot: 20 }).prop('crate', 96, 150).prop('crate', 98, 154).prop('barrel', 68, 146);
    p.prop('chest', 70, 172).prop('barrel', 92, 170).prop('haystack', 44, 140).prop('stall', 112, 160, { rot: 90 });
    /* The ruined temple on its plinth: broken walls, a colonnade, a fallen statue. */
    p.level(rect(194, 34, 76, 66), 'high');
    p.floor(rect(194, 34, 76, 66), 'flagstone');
    p.stairs(rect(220, 100, 24, 8));
    p.wall(rect(198, 38, 30, 3))
      .wall(rect(238, 38, 28, 3))
      .wall(rect(198, 38, 3, 22))
      .wall(rect(198, 70, 3, 14));
    p.wall(rect(263, 38, 3, 16))
      .wall(rect(263, 62, 3, 26))
      .wall(rect(198, 88, 14, 3))
      .wall(rect(250, 88, 16, 3));
    p.wall(rect(222, 50, 20, 2)).wall(rect(222, 50, 2, 12));
    for (const x of [212, 222, 242, 252]) p.prop('column', x, 78, { r: 2 });
    p.prop('column', 232, 64, { r: 2 }).prop('altar', 232, 44, { w: 8, h: 4 }).prop('statue', 250, 60, { r: 3 });
    p.rough(blob(206, 64, 7, 101, 0.4), 'rubble')
      .rough(blob(258, 54, 6, 102, 0.4), 'rubble')
      .rough(blob(232, 90, 6, 103, 0.4), 'rubble');
    p.prop('boulder', 207, 66, { r: 2 }).prop('boulder', 230, 94, { r: 2 });
    /* Fallen columns and old stones half buried in the sand below. */
    p.prop('column', 184, 120, { r: 2 }).prop('column', 284, 118, { r: 2 }).prop('boulder', 190, 70).prop('rock', 280, 60);
    /* A half-buried shrine wall to the south, columns still standing in a row. */
    p.wall(rect(130, 250, 34, 3))
      .wall(rect(130, 250, 3, 16))
      .wall(rect(172, 250, 12, 3))
      .wall(rect(181, 253, 3, 10));
    for (const x of [136, 148, 160, 172]) p.prop('column', x, 238, { r: 2 });
    p.rough(blob(156, 262, 8, 104, 0.4), 'rubble')
      .prop('boulder', 166, 266, { r: 2 })
      .prop('statue', 150, 230, { r: 2.5 });
    p.scatter('rock', rect(0, 0, 300, 300), 12, { gap: 30 });
    p.scatter('bones', rect(0, 200, 120, 100), 2, { gap: 40 });
    return p;
  },
};
