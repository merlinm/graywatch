import { blob, Plan, rect, type PlannedMap } from './plan';

/** A buried tomb: stairs down to a pillared hall, burial niches, a trapped way to the sealed inner tomb. */
export const ANCIENT_TOMB: PlannedMap = {
  id: 'ancient-tomb',
  name: 'Ancient tomb',
  width: 200,
  height: 150,
  about: 'Stairs down into a pillared hall lined with burial niches, and a trapped passage to the sealed tomb of its lord.',
  plan: () => {
    const p = new Plan({ w: 200, h: 150, ground: 'flagstone', solid: 'stonewall', light: 'dark', seed: 404 });
    /* The landing at the top, and the pillared hall below. */
    p.floor(rect(0, 64, 10, 22), 'flagstone');
    const hall = rect(24, 35, 86, 80);
    p.room(hall, { t: 2, floor: 'flagstone' });
    /* Burial niches along the north and south walls. */
    const niches: [number, number][] = [];
    for (const x of [32, 56, 80]) {
      p.floor(rect(x, 19, 16, 16), 'flagstone').gapIn(rect(x + 3, 35, 10, 2), 'flagstone');
      p.floor(rect(x, 115, 16, 16), 'flagstone').gapIn(rect(x + 3, 113, 10, 2), 'flagstone');
      niches.push([x + 8, 26], [x + 8, 124]);
    }
    /* The trapped passage east, and the sealed tomb. */
    p.floor(rect(108, 70, 52, 10), 'tile');
    p.hazard(rect(128, 70, 12, 10), 'lava');
    const tomb = rect(158, 40, 38, 70);
    p.room(tomb, { t: 2, floor: 'marble', doors: [{ side: 'w', at: 32, w: 6 }] });
    /* Age and ruin: a fallen niche, a seep, cobwebs. */
    p.rough(blob(88, 26, 6, 1, 0.3), 'rubble');
    p.rough(blob(100, 100, 5, 2, 0.3), 'rubble');
    p.water(blob(34, 104, 6, 3, 0.25));
    p.prop('web', 30, 42, { r: 5 }).prop('web', 104, 108, { r: 4 }).prop('web', 152, 73, { r: 4 });
    /* Heights: all of it lies below the landing; the lord rests on a dais. */
    p.level(rect(0, 0, 200, 150), 'low');
    p.level(rect(0, 64, 10, 22), 'high');
    p.stairs(rect(10, 64, 16, 22));
    p.level(rect(176, 52, 18, 46), 'medium');
    p.paint(rect(176, 52, 18, 46), 'tile');
    /* The hall: two rows of columns, a statue at its head, braziers. */
    for (const x of [42, 60, 78, 96]) for (const y of [56, 94]) p.prop('column', x, y, { r: 2.5 });
    p.prop('statue', 69, 75, { r: 3 });
    p.prop('brazier', 34, 62).prop('brazier', 34, 88).prop('brazier', 104, 60).prop('brazier', 104, 90);
    for (const [x, y] of niches) p.prop('sarcophagus', x, y, { rot: 90 });
    p.prop('bones', 64, 30, { r: 2 }).prop('bones', 44, 120, { r: 2 }).prop('chest', 90, 126);
    p.prop('bones', 134, 74, { r: 2 });
    p.light(134, 75, { name: 'Smouldering trap pit', bright: 5, dim: 15 });
    /* The inner tomb: the lord's sarcophagus, guardians, grave goods. */
    p.prop('sarcophagus', 186, 75, { w: 5, h: 10 });
    p.prop('statue', 180, 58, { r: 2.5 }).prop('statue', 180, 92, { r: 2.5 });
    p.prop('statue', 168, 50, { r: 2.5 }).prop('statue', 168, 100, { r: 2.5 });
    p.prop('chest', 190, 60).prop('chest', 190, 90).prop('hoard', 172, 75, { r: 3 });
    p.prop('brazier', 192, 68).prop('brazier', 192, 82);
    p.prop('torch', 4, 66);
    return p;
  },
};
