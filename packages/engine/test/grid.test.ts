import { describe, expect, it } from 'vitest';
import { checkPath, coveredCells, distanceFt, findPath, fits, mapFromRows, monster, monsterInit, overlaps, walkCosts, withinFt } from '../src';
import { sq, Table } from './helpers';

const at = (x: number, y: number, sizeFt = 5) => ({ pos: { x, y }, sizeFt });

describe('bases are circles on a 1 ft grid', () => {
  it('a Medium base covers the cells under its circle, centred on the middle of the cell its position names', () => {
    const cells = coveredCells({ x: 12, y: 7 }, 5);
    expect(cells).toHaveLength(21);
    expect(Math.min(...cells.map((c) => c.x))).toBe(10);
    expect(Math.max(...cells.map((c) => c.x))).toBe(14);
    expect(Math.min(...cells.map((c) => c.y))).toBe(5);
    expect(Math.max(...cells.map((c) => c.y))).toBe(9);
  });

  it('bases overlap only when the circles do; touching is fine', () => {
    expect(overlaps(at(0, 0), at(5, 0))).toBe(false);
    expect(overlaps(at(0, 0), at(4, 0))).toBe(true);
    expect(overlaps(at(0, 0), at(3, 3))).toBe(true); /* 4.24 ft apart */
    expect(overlaps(at(0, 0), at(4, 3))).toBe(false); /* exactly 5 ft */
    expect(overlaps(at(0, 0, 10), at(7, 0))).toBe(true); /* a Large ogre (radius 5) and a Medium creature (2.5) */
    expect(overlaps(at(0, 0, 10), at(8, 0))).toBe(false);
  });

  it('a base may lie 1 ft over a wall on any side: a Medium creature needs a 3 ft opening; 2 ft stops it', () => {
    const wall = (gap: number) => mapFromRows(Array.from({ length: 12 }, (_, y) => '.'.repeat(10) + (y >= 4 && y < 4 + gap ? '.' : '#') + '.'.repeat(10)));
    /* A wall down column 10 with an opening of `gap` cells starting at row 4. */
    expect(fits(wall(2), { x: 10, y: 5 }, 5)).toBe(false);
    expect(fits(wall(3), { x: 10, y: 5 }, 5)).toBe(true);
    /* The same 1 ft either side of a wall, and above or below one. */
    const solid = wall(0);
    expect(fits(solid, { x: 8, y: 6 }, 5)).toBe(true);
    expect(fits(solid, { x: 12, y: 6 }, 5)).toBe(true);
    expect(fits(solid, { x: 9, y: 6 }, 5)).toBe(false);
    expect(fits(solid, { x: 11, y: 6 }, 5)).toBe(false);
    const floor = mapFromRows([
      '.'.repeat(12),
      ...Array.from({ length: 5 }, () => '.'.repeat(12)),
      '#'.repeat(12),
      ...Array.from({ length: 5 }, () => '.'.repeat(12)),
    ]);
    expect(fits(floor, { x: 6, y: 4 }, 5)).toBe(true);
    expect(fits(floor, { x: 6, y: 8 }, 5)).toBe(true);
    expect(fits(floor, { x: 6, y: 5 }, 5)).toBe(false);
    expect(fits(floor, { x: 6, y: 7 }, 5)).toBe(false);
  });
});

describe('distance between creatures', () => {
  it('counts the gap between bases plus half a square, so neighbours on a grid are within 5 ft', () => {
    expect(withinFt(at(0, 0), at(5, 0), 5)).toBe(true); /* touching */
    expect(withinFt(at(0, 0), at(5, 5), 5)).toBe(true); /* "diagonal square": 2.07 ft gap */
    expect(withinFt(at(0, 0), at(7, 0), 5)).toBe(true); /* 2 ft gap */
    expect(withinFt(at(0, 0), at(8, 0), 5)).toBe(false); /* 3 ft gap */
    expect(withinFt(at(0, 0), at(10, 0), 5)).toBe(false); /* two squares away */
    expect(withinFt(at(0, 0), at(10, 0), 10)).toBe(true);
    expect(distanceFt(at(0, 0), at(5, 5))).toBe(5);
    expect(distanceFt(at(0, 0), at(10, 0))).toBe(8); /* 5 ft gap + 2.5, rounded up */
    expect(distanceFt(at(0, 0), at(30, 40))).toBe(48);
  });

  it('measures from the edge of large bases', () => {
    expect(withinFt(at(0, 0, 10), at(10, 0), 5)).toBe(true); /* 2.5 ft gap */
    expect(withinFt(at(0, 0, 10), at(11, 0), 5)).toBe(false);
    expect(distanceFt(at(0, 0, 10), at(20, 0))).toBe(15);
  });

  it('agrees with withinFt at every whole-foot offset', () => {
    for (let x = 0; x <= 40; x++)
      for (let y = 0; y <= 40; y += 3)
        for (const ft of [5, 10, 30]) expect(withinFt(at(0, 0), at(x, y, 10), ft)).toBe(distanceFt(at(0, 0), at(x, y, 10)) <= ft);
  });
});

describe('movement paths', () => {
  it('costs Euclidean feet between waypoints, rounded up at the end', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    const ana = t.c('ana');
    expect(checkPath(t.board, ana, [sq(2, 1)]).costFt).toBe(5);
    expect(checkPath(t.board, ana, [sq(2, 2)]).costFt).toBe(8); /* 7.07 */
    expect(checkPath(t.board, ana, [sq(2, 2), sq(1, 3)]).costFt).toBe(15); /* 14.14 */
    expect(
      checkPath(t.board, ana, [
        { x: 10, y: 9 },
        { x: 13, y: 9 },
      ]).costFt,
    ).toBe(7); /* from (7, 7): 3.61 + 3 */
  });

  it('doubles the cost of every foot the centre spends in difficult terrain', () => {
    const t = new Table();
    t.hero('ana', 1, 2);
    const ana = t.c('ana');
    expect(checkPath(t.board, ana, [sq(2, 2)]).costFt).toBe(5);
    /* sq(2,2) → sq(3,2): the centre crosses into the difficult squares after 2 ft, so 2 + 3 × 2. */
    expect(checkPath(t.board, ana, [sq(2, 2), sq(3, 2)]).costFt).toBe(13);
    expect(() => checkPath(t.board, ana, [sq(0, 2)])).toThrow(/wall/);
    expect(() => checkPath(t.board, ana, [sq(2, 2), sq(2, 2)])).toThrow(/repeats/);
    expect(() => checkPath(t.board, ana, [{ x: 12.5, y: 12 }])).toThrow(/integer/);
  });

  it('crawling while prone costs an extra foot per foot', () => {
    const t = new Table();
    t.hero('ana', 1, 1, { conditions: ['prone'] });
    expect(checkPath(t.board, t.c('ana'), [sq(2, 1)]).costFt).toBe(10);
  });

  it('lets allies pass through and stop on each other, walls still bound them, and hostiles block', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.hero('bo', 2, 1);
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 2, 4);
    const ana = t.c('ana');
    expect(checkPath(t.board, ana, [sq(3, 1)]).costFt).toBe(10);
    expect(checkPath(t.board, ana, [sq(2, 1)]).costFt).toBe(5);
    expect(checkPath(t.board, ana, [{ x: 13, y: 7 }]).costFt).toBe(6); /* 1 ft into bo's base */
    expect(() => checkPath(t.board, ana, [sq(2, 0)])).toThrow(/wall/);
    expect(() => checkPath(t.board, ana, [sq(1, 4), sq(3, 4)])).toThrow(/blocks/);
    expect(() => checkPath(t.board, t.c('g'), [sq(3, 3)])).toThrow(/wall/);
  });

  it('finds where a move first leaves reach, with the travelled part and the rest (combat only)', () => {
    const t = new Table();
    t.hero('ana', 5, 1);
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 6, 1);
    expect(checkPath(t.board, t.c('ana'), [sq(4, 1)], { provoke: true }).firstLeave).toBeNull(); /* not in a fight */
    t.start([10, 5]);
    const r = checkPath(t.board, t.c('ana'), [sq(4, 1), sq(3, 1)], { provoke: true });
    expect(r.provokedBy).toEqual(['g']);
    expect(r.costFt).toBe(10);
    expect(r.firstLeave).toEqual({ leaves: ['g'], travelled: [{ x: 25, y: 7 }], costFt: 2, remaining: [sq(4, 1), sq(3, 1)] });
    /* Stepping to the "diagonal square" stays within reach. */
    expect(checkPath(t.board, t.c('ana'), [sq(5, 2)], { provoke: true }).firstLeave).toBeNull();
    expect(checkPath(t.board, t.c('ana'), [sq(4, 1)], { provoke: true, ignore: ['g'] }).firstLeave).toBeNull();
  });

  it('finds a short path around walls and straightens it into few waypoints', () => {
    const t = new Table();
    t.hero('ana', 2, 4);
    const found = findPath(t.board, 'ana', sq(5, 2))!;
    expect(found).not.toBeNull();
    expect(checkPath(t.board, t.c('ana'), found.path).costFt).toBe(found.costFt);
    expect(found.path.length).toBeLessThanOrEqual(3);
    expect(found.costFt).toBeLessThanOrEqual(25); /* around the wall: 15 east and a 10 ft climb, give or take a corner */
    expect(findPath(t.board, 'ana', sq(5, 2), 10)).toBeNull();
    expect(findPath(t.board, 'ana', sq(0, 0))).toBeNull();
  });

  it('straightens no corner through difficult ground the walk went round: the path costs what the walk does', () => {
    /* A patch of difficult ground between ana and a point beyond it: the walk skirts it; a straight line would wade through. */
    const t = new Table({ rows: ['.........', '..,,,,...', '..,,,,...', '..,,,,...', '.........'] });
    t.hero('ana', 0, 3);
    const to = sq(8, 1);
    const { width } = t.board.map;
    const walked = Math.ceil(walkCosts(t.board, 'ana', 200)!.costFt[to.y * width + to.x]! - 1e-9);
    const found = findPath(t.board, 'ana', to, walked)!;
    expect(found).not.toBeNull();
    expect(found.costFt).toBeLessThanOrEqual(walked);
    expect(checkPath(t.board, t.c('ana'), found.path).costFt).toBe(found.costFt);
  });

  it('finds nothing in a sealed room, and goes round a hostile standing in the way', () => {
    /* A closed room in the east; the corridor in the west is one square wide, with a way round below. */
    const t = new Table({
      rows: ['#########', '#...#...#', '#.#.#...#', '#...#####', '#########'],
    });
    t.hero('ana', 1, 1);
    expect(findPath(t.board, 'ana', sq(6, 2))).toBeNull();
    const straight = findPath(t.board, 'ana', sq(3, 1))!;
    expect(straight.costFt).toBe(10);
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 2, 1);
    const round = findPath(t.board, 'ana', sq(3, 1))!;
    expect(round.costFt).toBeGreaterThanOrEqual(20); /* down, across and back up: corners cut */
    expect(checkPath(t.board, t.c('ana'), round.path).costFt).toBe(round.costFt);
  });
});
