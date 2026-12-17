import { blob, disc, minus, path, Plan, rect, union, type PlannedMap } from './plan';

/**
 * The demo battle's map: a ruined stone lookout in a forest clearing, on a
 * low rise with steps up its south side. A track comes in from the south,
 * where the party arrives; the raiders hold the ruin and its campfire. A
 * fallen tree, boulders and brush give cover on the way up.
 */
export const BROKEN_LOOKOUT: PlannedMap = {
  id: 'broken-lookout',
  name: 'The broken lookout',
  width: 100,
  height: 100,
  about:
    'A ruined stone lookout on a low rise in a forest clearing: broken walls, a raiders’ campfire, a track up from the south, a fallen tree and boulders for cover.',
  plan: () => {
    const p = new Plan({ w: 100, h: 100, ground: 'grass', light: 'bright', seed: 317 });
    const clearing = blob(50, 52, 33, 41, 0.18);
    const woods = minus(rect(0, 0, 100, 100), clearing);
    p.paint(clearing, 'meadow');
    p.rough(woods, 'undergrowth');
    /* The track up from the south to the steps. */
    const track = path(
      [
        [46, 100],
        [50, 84],
        [44, 68],
        [50, 52],
      ],
      6,
    );
    p.floor(track, 'dirt');
    /* The rise and the ruin on it: flagstones inside broken walls, the walls open where they fell. */
    const rise = blob(50, 34, 21, 42, 0.12);
    p.paint(rise, 'grass');
    const keep = rect(36, 20, 28, 24);
    p.floor(keep, 'flagstone');
    const shell = minus(keep, rect(38, 22, 24, 20));
    p.wall(minus(shell, rect(46, 42, 9, 2), rect(36, 28, 2, 7), rect(62, 24, 2, 5), rect(52, 20, 8, 2)), 'stonewall');
    p.rough(union(blob(50, 45, 4, 43), blob(34, 31, 3, 44), blob(66, 26, 3, 45), blob(56, 17, 3, 46)), 'rubble');
    /* Heights: the clearing low, the rise one level up, steps on the track. */
    p.level(rect(0, 0, 100, 100), 'low');
    p.level(rise, 'middle');
    p.stairs(
      minus(
        path(
          [
            [50, 60],
            [50, 50],
          ],
          8,
        ),
        minus(rise, rect(0, 52, 100, 10)),
      ),
    );
    /* The raiders' camp in the ruin. */
    p.prop('campfire', 50, 31).prop('bed', 41, 24, { w: 3, h: 6 }).prop('bed', 58, 36, { w: 3, h: 6 });
    p.prop('crate', 40, 38).prop('barrel', 43, 39).prop('chest', 60, 23);
    /* Cover on the way up: a dead tree, boulders and brush. */
    p.prop('deadtree', 30, 66, { r: 5 }).prop('rock', 34, 70).prop('rock', 27, 62);
    p.prop('boulder', 68, 64, { r: 4 }).prop('boulder', 74, 58, { r: 3 }).prop('boulder', 25, 50, { r: 3 });
    p.prop('bush', 62, 76).prop('bush', 38, 80).prop('bush', 72, 42).prop('bush', 28, 40);
    /* The woods all round, kept off the track, the ruin and the boulders. */
    const glade = union(
      path(
        [
          [46, 100],
          [50, 84],
          [44, 68],
        ],
        20,
      ),
      rect(28, 8, 44, 44),
      disc(68, 64, 12),
    );
    p.scatter('tree', minus(woods, glade), 40, { gap: 10, r: [4, 6], onlyOn: ',' });
    p.scatter('pine', minus(woods, glade), 14, { gap: 9, r: [4, 5], onlyOn: ',' });
    p.scatter('rock', minus(clearing, rise, track, disc(30, 66, 12)), 4, { gap: 14 });
    return p;
  },
};
