import { disc, Plan, rect, type PlannedMap } from './plan';

/** Inside a castle's great hall: long tables, the lord's dais and throne, hearths, a gallery and the kitchens. */
export const GREAT_HALL: PlannedMap = {
  id: 'great-hall',
  name: 'Great hall',
  width: 150,
  height: 100,
  about:
    'A castle’s great hall by firelight: long tables between pillars, a throne on a raised dais, hearths, a minstrels’ gallery up a stair tower and the kitchens behind.',
  plan: () => {
    const p = new Plan({ w: 150, h: 100, ground: 'flagstone', solid: 'stonewall', light: 'dim', seed: 202 });
    /* The hall, and its great doors to the west. */
    p.floor(rect(10, 18, 126, 62), 'flagstone');
    p.floor(rect(0, 43, 10, 8), 'flagstone');
    p.door(rect(8, 43, 2, 8));
    /* The kitchen and the buttery off the north side. */
    p.floor(rect(12, 2, 44, 13), 'tile');
    p.door(rect(26, 15, 5, 3), true);
    p.floor(rect(60, 2, 24, 13), 'tile');
    p.door(rect(68, 15, 4, 3));
    /* Hearths in the north and south walls; the kitchen fire. */
    p.floor(rect(92, 15, 10, 3), 'flagstone').hazard(rect(93, 15, 8, 2), 'lava');
    p.light(97, 17, { name: 'Hearth', bright: 15, dim: 20 });
    p.floor(rect(14, 80, 10, 3), 'flagstone').hazard(rect(15, 81, 8, 2), 'lava');
    p.light(19, 80, { name: 'Hearth', bright: 15, dim: 20 });
    p.hazard(rect(13, 3, 7, 4), 'lava');
    p.light(16, 6, { name: 'Kitchen fire', bright: 10, dim: 15 });
    /* The minstrels' gallery along the south, railed, and the stair tower. */
    p.floor(rect(30, 80, 70, 10), 'planks');
    p.block(rect(30, 80, 70, 1), 'timber');
    p.floor(disc(112, 88, 7), 'flagstone');
    p.door(rect(110, 80, 4, 1));
    /* The dais at the east end, carpeted. */
    p.paint(rect(114, 28, 22, 42), 'carpet');
    p.paint(rect(40, 45, 70, 8), 'carpet');
    /* Heights: the hall floor low; the dais and gallery high; steps between. */
    p.level(rect(0, 0, 150, 100), 'low');
    p.level(rect(114, 28, 22, 42), 'high');
    p.level(rect(30, 80, 70, 10), 'high');
    p.stairs(rect(108, 38, 6, 22));
    p.stairs(rect(98, 84, 9, 6));
    /* The high table, the throne and braziers on the dais. */
    p.prop('table', 121, 49, { w: 4, h: 20 });
    p.prop('throne', 129, 49).prop('chair', 126, 42).prop('chair', 126, 56);
    p.prop('brazier', 117, 31).prop('brazier', 117, 66).prop('brazier', 132, 31).prop('brazier', 132, 66);
    /* Long tables and benches down the hall. */
    for (const y of [38, 60]) {
      p.prop('table', 60, y, { w: 46, h: 4 });
      p.prop('bench', 60, y - 4, { w: 46, h: 2 }).prop('bench', 60, y + 4, { w: 46, h: 2 });
    }
    /* Two rows of pillars, braziers between. */
    for (const x of [24, 44, 64, 84, 100]) p.prop('column', x, 26).prop('column', x, 72);
    p.prop('brazier', 34, 49).prop('brazier', 88, 49);
    p.prop('torch', 12, 40).prop('torch', 12, 54);
    /* The kitchen and buttery. */
    p.prop('table', 38, 8, { w: 12, h: 4 }).prop('barrel', 52, 4).prop('barrel', 52, 8).prop('crate', 28, 4);
    for (const x of [63, 67, 71, 75]) p.prop('barrel', x, 4);
    p.prop('shelf', 78, 12, { w: 8, h: 2 }).prop('crate', 63, 11);
    p.light(72, 8, { name: 'Lantern', bright: 5, dim: 10 });
    /* The gallery and the tower. */
    p.prop('bench', 50, 86, { w: 10, h: 2 }).prop('chair', 70, 86).prop('chest', 40, 87);
    p.light(65, 85, { name: 'Lantern', bright: 10, dim: 15 });
    p.prop('torch', 112, 93);
    return p;
  },
};
