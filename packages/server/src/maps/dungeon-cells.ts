import { blob, disc, Plan, rect, type PlannedMap } from './plan';

/** A gaol under a keep: guardroom, a row of cells, the question room, stairs up. */
export const DUNGEON_CELLS: PlannedMap = {
  id: 'dungeon-cells',
  name: 'Dungeon cells',
  width: 150,
  height: 150,
  about: 'A torchlit gaol below a keep: a guardroom at the foot of the stairs, a corridor of locked cells, and the question room beyond.',
  plan: () => {
    const p = new Plan({ w: 150, h: 150, ground: 'flagstone', solid: 'stonewall', light: 'dark', seed: 303 });
    /* The guardroom at the foot of the stairs. */
    const guard = rect(4, 18, 50, 40);
    p.room(guard, {
      doors: [
        { side: 'e', at: 15, w: 5, open: true },
        { side: 's', at: 18, w: 5 },
      ],
    });
    /* The corridor of cells: five to the north, five to the south. */
    p.floor(rect(53, 33, 95, 8), 'flagstone');
    for (let i = 0; i < 5; i++) {
      const x = 55 + i * 17;
      p.room(rect(x, 6, 18, 27), { floor: 'flagstone', doors: [{ side: 's', at: 7, open: i === 3 }] });
      p.room(rect(x, 40, 18, 23), { floor: 'flagstone', doors: [{ side: 'n', at: 7, open: i === 1 }] });
    }
    /* The west passage down to the stores and the question room. */
    p.floor(rect(22, 57, 9, 48), 'flagstone');
    p.floor(rect(22, 94, 18, 6), 'flagstone');
    p.room(rect(2, 104, 34, 42), { doors: [{ side: 'n', at: 20, w: 5 }] });
    const question = rect(40, 84, 70, 46);
    p.room(question, {
      t: 2,
      doors: [
        { side: 'w', at: 10, w: 5 },
        { side: 'e', at: 16, w: 5, open: true },
      ],
    });
    /* The east passage loops round from the cells. */
    p.floor(rect(141, 33, 7, 76), 'flagstone');
    p.floor(rect(110, 100, 38, 7), 'flagstone');
    /* Damp and decay: a puddle, a fallen ceiling in one cell. */
    p.water(blob(26, 80, 4, 1, 0.3));
    p.water(blob(144, 70, 3, 2, 0.3));
    p.rough(blob(98, 18, 6, 3), 'rubble');
    /* Heights: the gaol lies low; the stairs climb to the keep. */
    p.level(rect(0, 0, 150, 150), 'low');
    p.level(rect(9, 0, 13, 6), 'high');
    p.stairs(rect(9, 6, 13, 13));
    p.floor(rect(9, 0, 13, 6), 'flagstone');
    /* The interrogator's dais. */
    p.level(rect(86, 88, 20, 12), 'medium');
    p.paint(rect(86, 88, 20, 12), 'tile');
    /* Guardroom: a table, a rack of arms, stores. */
    p.prop('table', 28, 36, { w: 10, h: 5 });
    for (const [x, y] of [
      [22, 33],
      [26, 41],
      [30, 31],
      [34, 41],
    ] as const)
      p.prop('chair', x, y);
    p.prop('shelf', 6, 32, { w: 12, h: 2, rot: 90 }).prop('barrel', 7, 53).prop('barrel', 10, 54).prop('crate', 48, 52);
    p.prop('bed', 46, 24, { w: 4, h: 7 }).prop('chest', 40, 21);
    p.prop('brazier', 30, 48);
    /* The cells: cots, straw, what is left of prisoners. */
    for (let i = 0; i < 5; i++) {
      const x = 55 + i * 17;
      if (i !== 2) p.prop('bed', x + 4, 12, { w: 3, h: 6, tint: '#7a6a4a' });
      p.prop('bed', x + 13, 54, { w: 3, h: 6, tint: '#7a6a4a' });
    }
    p.prop('bones', 64, 24, { r: 2 }).prop('bones', 116, 50, { r: 2 }).prop('chest', 133, 10);
    for (const x of [62, 96, 130]) p.prop('torch', x, 37);
    p.prop('torch', 144, 90).prop('torch', 26, 70);
    /* The question room: rack, cage, hot coals, a pit below. */
    p.prop('table', 60, 100, { w: 10, h: 4 }).prop('cage', 52, 120).prop('cage', 64, 120);
    p.prop('throne', 96, 92).prop('table', 96, 97, { w: 8, h: 2 });
    p.hazard(disc(80, 112, 3.5), 'lava');
    p.light(80, 112, { name: 'Coal pit', bright: 10, dim: 15 });
    p.gap(disc(100, 118, 3));
    p.prop('shelf', 64, 87, { w: 10, h: 2 }).prop('chest', 104, 126);
    p.prop('brazier', 48, 92).prop('brazier', 104, 108);
    /* The stores: barrels and crates, unlit. */
    for (const [x, y] of [
      [8, 110],
      [12, 110],
      [8, 114],
      [28, 140],
      [24, 140],
    ] as const)
      p.prop('barrel', x, y);
    p.prop('crate', 26, 112).prop('crate', 30, 112).prop('crate', 8, 138).prop('shelf', 18, 142, { w: 10, h: 2 });
    return p;
  },
};
