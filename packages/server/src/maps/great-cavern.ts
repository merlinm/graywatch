import { joinAll } from './big';
import { blob, disc, minus, Plan, rect, wander, type PlannedMap, type Shape } from './plan';

const SIDE = 1000;
const N = 5;
const CELL = SIDE / N;

/* The feet two shapes share. */
const both = (a: Shape, b: Shape): Shape => minus(a, minus(a, b));

/** A cave system: caverns of every size joined by winding tunnels. */
export const GREAT_CAVERN: PlannedMap = {
  id: 'great-cavern',
  name: 'Great cavern',
  width: SIDE,
  height: SIDE,
  about:
    'A cave system 200 squares a side: twenty-five caverns joined by winding tunnels, an underground lake ringed by shallows, a chasm with a natural bridge, a glowing crystal grotto, a mushroom forest and lava vents in the deep south-east.',
  plan: () => {
    const p = new Plan({ w: SIDE, h: SIDE, ground: 'cave', solid: 'rock', light: 'dark', seed: 1003 });
    const r = p.r;
    /* A cavern in each cell of a 5 by 5 lattice, nudged off the grid. */
    const caves = Array.from({ length: N * N }, (_, k) => {
      const i = k % N;
      const j = Math.floor(k / N);
      const rad = 34 + Math.floor(r() * 40);
      return {
        x: Math.round(i * CELL + CELL / 2 + (r() - 0.5) * (CELL - 2 * rad - 30)),
        y: Math.round(j * CELL + CELL / 2 + (r() - 0.5) * (CELL - 2 * rad - 30)),
        rad,
      };
    });
    const shapes = caves.map((c, k) => blob(c.x, c.y, c.rad, 300 + k, 0.3));
    for (const s of shapes) p.floor(s, 'cave');
    /* Tunnels between neighbours (diagonals too): all joined, a few loops. */
    const edges: [number, number, number][] = [];
    for (let a = 0; a < caves.length; a++)
      for (let b = a + 1; b < caves.length; b++) {
        const d = Math.hypot(caves[a]!.x - caves[b]!.x, caves[a]!.y - caves[b]!.y);
        if (d < CELL * 1.5) edges.push([a, b, d * (0.8 + r() * 0.4)]);
      }
    for (const [a, b] of joinAll(caves.length, edges, r, 0.2)) {
      const [ca, cb] = [caves[a]!, caves[b]!];
      const bend: [number, number] = [(ca.x + cb.x) / 2 + (r() - 0.5) * 50, (ca.y + cb.y) / 2 + (r() - 0.5) * 50];
      p.floor(wander([[ca.x, ca.y], bend, [cb.x, cb.y]], 12 + Math.floor(r() * 8), a * 31 + b, 0.3), 'cave');
    }
    /* The way in, from the west edge. */
    const door = caves[2 * N]!;
    p.floor(
      wander(
        [
          [0, door.y + 10],
          [door.x, door.y],
        ],
        14,
        77,
        0.25,
      ),
      'cave',
    );

    /* The lake in the middle cavern: deep at the heart, shallows round it, so one can wade the edge. */
    const lake = caves[2 * N + 2]!;
    p.floor(blob(lake.x, lake.y, 80, 401, 0.2), 'cave');
    p.water(blob(lake.x, lake.y, 66, 402, 0.2));
    p.water(blob(lake.x, lake.y, 42, 403, 0.2), true);
    p.prop('boat', lake.x - 50, lake.y + 20, { rot: 40 });
    /* A chasm across the cavern north of it, with a natural bridge. */
    const ch = caves[N + 2]!;
    p.gap(
      both(
        wander(
          [
            [ch.x - ch.rad - 10, ch.y - 10],
            [ch.x + ch.rad + 10, ch.y + 12],
          ],
          14,
          404,
          0.3,
        ),
        shapes[N + 2]!,
      ),
    );
    p.floor(rect(ch.x - 6, ch.y - 30, 12, 60), 'rock');
    p.floor(rect(ch.x - 5, ch.y - 30, 10, 60), 'cave');
    /* The crystal grotto (north-east): crystals that glow. */
    const grotto = caves[N - 1]!;
    p.scatter('crystal', shapes[N - 1]!, 10, { gap: 12, tint: '#7fd8ff' });
    for (const [dx, dy] of [
      [-15, -10],
      [12, 14],
      [20, -18],
    ] as const)
      p.light(grotto.x + dx, grotto.y + dy, { name: 'Glowing crystals', bright: 10, dim: 20 });
    /* The mushroom forest (south-west). */
    const shrooms = caves[(N - 1) * N]!;
    p.scatter('mushrooms', shapes[(N - 1) * N]!, 30, { gap: 7, r: [1.5, 3.5], tint: '#b27ad8' });
    p.light(shrooms.x, shrooms.y, { name: 'Glowing fungus', bright: 5, dim: 15 });
    /* Lava vents (south-east): burning ground, and its glow. */
    const vent = caves[N * N - 1]!;
    p.hazard(blob(vent.x + 8, vent.y + 6, vent.rad / 3, 405, 0.4));
    p.hazard(disc(vent.x - vent.rad / 2, vent.y - 8, 5));
    p.light(vent.x + 8, vent.y + 6, { name: 'Lava', bright: 20, dim: 30 });
    /* Everywhere: stalagmites, boulders, rubble, and bones in the deep. */
    caves.forEach((c, k) => {
      if (k === 2 * N + 2) return;
      p.scatter('stalagmite', shapes[k]!, Math.floor(c.rad / 6), { gap: 9 });
      p.scatter('boulder', shapes[k]!, Math.floor(c.rad / 15), { gap: 16, r: [2, 4] });
      if (r() < 0.35) p.rough(blob(c.x + (r() - 0.5) * c.rad, c.y + (r() - 0.5) * c.rad, c.rad / 4, 500 + k, 0.4), 'rubble');
      if (r() < 0.2) p.prop('bones', c.x, c.y, { r: 2.5 });
    });
    /* A camp of earlier explorers near the way in. */
    p.prop('campfire', door.x + 10, door.y - 12)
      .prop('tent', door.x - 14, door.y - 20, { tint: '#6c5a3a' })
      .prop('crate', door.x + 18, door.y - 22);
    return p;
  },
};
