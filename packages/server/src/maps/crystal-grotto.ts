import { blob, path, Plan, rect, union, wander, type PlannedMap } from './plan';

/** Caverns about an underground lake, lit only by glowing crystals. */
export const CRYSTAL_GROTTO: PlannedMap = {
  id: 'crystal-grotto',
  name: 'Crystal grotto',
  width: 200,
  height: 200,
  about: 'A dark lake cavern ringed by glowing crystals: wade the ford to the island, or climb to the crystal shrine above.',
  plan: () => {
    const p = new Plan({ w: 200, h: 200, ground: 'cave', solid: 'rock', light: 'dark', seed: 101 });
    /* The great cavern and its lake. */
    const cavern = blob(100, 108, 60, 21, 0.18);
    p.floor(cavern, 'cave');
    /* The way in from the south. */
    p.floor(
      wander(
        [
          [98, 160],
          [104, 180],
          [98, 199],
        ],
        11,
        22,
      ),
      'cave',
    );
    /* The shrine up north, reached by a stair cut in the passage. */
    p.floor(blob(100, 24, 17, 23, 0.2), 'cave');
    p.floor(rect(94, 34, 12, 24), 'cave');
    /* Side caves west and east. */
    const west = blob(26, 68, 16, 24, 0.25);
    const east = blob(174, 150, 16, 25, 0.25);
    p.floor(west, 'cave').floor(east, 'cave');
    p.floor(
      wander(
        [
          [32, 74],
          [52, 92],
        ],
        9,
        26,
      ),
      'cave',
    );
    p.floor(
      wander(
        [
          [148, 128],
          [168, 146],
        ],
        9,
        27,
      ),
      'cave',
    );
    /* The lake: shallows about deep water, an island, and a ford across. */
    p.water(blob(100, 110, 38, 28, 0.28));
    p.water(blob(100, 110, 31, 28, 0.28), true);
    p.floor(blob(110, 104, 10, 29, 0.2), 'moss');
    p.water(
      path(
        [
          [58, 118],
          [80, 112],
          [102, 106],
        ],
        8,
      ),
    );
    p.water(blob(26, 68, 5, 30, 0.2));
    p.rough(blob(168, 150, 6, 31), 'rubble');
    p.rough(blob(60, 70, 7, 32), 'rubble');
    /* Heights: the cavern lies low; the shrine and its landing are high. */
    p.level(rect(0, 0, 200, 200), 'low');
    p.level(rect(0, 0, 200, 40), 'high');
    p.stairs(rect(94, 40, 12, 10));
    /* Crystals: the only light. */
    const blue = '#7fd8ff';
    const violet = '#c49bff';
    for (const [x, y, t] of [
      [60, 80, blue],
      [72, 66, violet],
      [128, 66, blue],
      [146, 84, violet],
      [152, 110, blue],
      [140, 146, violet],
      [118, 156, blue],
      [78, 156, violet],
      [56, 140, blue],
      [50, 104, violet],
      [114, 100, blue],
      [106, 96, violet],
      [18, 62, blue],
      [34, 60, violet],
      [24, 78, blue],
      [180, 142, violet],
      [168, 158, blue],
      [184, 156, violet],
      [90, 18, violet],
      [110, 18, violet],
      [100, 12, blue],
      [104, 176, blue],
    ] as const)
      p.prop('crystal', x, y, { r: 2.5, tint: t });
    /* Larger glows: the shrine's heart and the island's cluster. */
    p.light(100, 16, { name: 'Crystal heart', bright: 15, dim: 20 });
    p.light(110, 100, { name: 'Island crystals', bright: 10, dim: 15 });
    p.prop('altar', 100, 26, { w: 8, h: 4 });
    p.prop('circle', 100, 26, { r: 10, tint: violet });
    p.scatter('stalagmite', union(cavern, east, west), 14, { gap: 12 });
    p.scatter('mushrooms', west, 3, { gap: 6, tint: '#8fd0c0' });
    p.prop('boat', 70, 126, { w: 5, h: 12, rot: 60 });
    p.prop('bones', 112, 108, { r: 2 }).prop('chest', 108, 110);
    p.prop('bones', 176, 146, { r: 3 });
    return p;
  },
};
