import { describe, expect, it } from 'vitest';
import { checkPath, distanceFt, findPath, mapFromRows, monster, monsterInit } from '../src';
import { Table } from './helpers';

describe('distance', () => {
  const map5e = mapFromRows(['.'.repeat(10)].concat(Array(9).fill('.'.repeat(10))));
  const alt = { ...map5e, diagonal: 'alternating' as const };
  const at = (x: number, y: number, size = 1) => ({ pos: { x, y }, size });

  it('uses nearest squares, 5 ft per square', () => {
    expect(distanceFt(map5e, at(0, 0), at(1, 1))).toBe(5);
    expect(distanceFt(map5e, at(0, 0), at(4, 3))).toBe(20);
    expect(distanceFt(alt, at(0, 0), at(4, 3))).toBe(25); // 4 + floor(3/2) squares
  });

  it('measures from the edge of large creatures', () => {
    expect(distanceFt(map5e, at(0, 0), at(2, 0, 2))).toBe(10);
    expect(distanceFt(map5e, at(3, 1), at(1, 0, 2))).toBe(5);
  });
});

describe('movement paths', () => {
  it('prices difficult terrain and blocks walls', () => {
    const t = new Table();
    t.hero('ana', 1, 2);
    const ana = t.c('ana');
    expect(checkPath(t.board, ana, [{ x: 2, y: 2 }]).costFt).toBe(5);
    expect(checkPath(t.board, ana, [{ x: 2, y: 2 }, { x: 3, y: 2 }]).costFt).toBe(15);
    expect(() => checkPath(t.board, ana, [{ x: 0, y: 2 }])).toThrow(/wall/);
    expect(() => checkPath(t.board, ana, [{ x: 3, y: 2 }])).toThrow(/adjacent/);
  });

  it('applies the alternating diagonal rule', () => {
    const t = new Table({ diagonal: 'alternating' });
    t.hero('ana', 5, 1);
    const diag = [{ x: 6, y: 2 }, { x: 7, y: 3 }, { x: 8, y: 4 }];
    expect(checkPath(t.board, t.c('ana'), diag).costFt).toBe(5 + 10 + 5);
  });

  it('lets allies pass through but not stop, and hostiles block', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.hero('bo', 2, 1);
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 2, 4);
    const ana = t.c('ana');
    expect(checkPath(t.board, ana, [{ x: 2, y: 1 }, { x: 3, y: 1 }]).costFt).toBe(10);
    expect(() => checkPath(t.board, ana, [{ x: 2, y: 1 }])).toThrow(/space/);
    const g = t.c('g');
    expect(() => checkPath(t.board, g, [{ x: 3, y: 3 }])).toThrow(/wall/);
    expect(() => checkPath(t.board, t.c('ana'), [{ x: 1, y: 2 }, { x: 1, y: 3 }, { x: 2, y: 4 }])).toThrow(/blocks/);
  });

  it('reports, step by step, whose reach a move leaves (combat only)', () => {
    const t = new Table();
    t.hero('ana', 5, 1);
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 6, 1);
    expect(checkPath(t.board, t.c('ana'), [{ x: 4, y: 1 }], { provoke: true }).provokedBy).toEqual([]); // not in a fight
    t.start([10, 5]);
    const r = checkPath(t.board, t.c('ana'), [{ x: 4, y: 1 }, { x: 3, y: 1 }], { provoke: true });
    expect(r.provokedBy).toEqual(['g']);
    expect(r.steps.map((s) => s.leaves)).toEqual([['g'], []]);
    expect(checkPath(t.board, t.c('ana'), [{ x: 5, y: 2 }], { provoke: true }).provokedBy).toEqual([]);
    expect(checkPath(t.board, t.c('ana'), [{ x: 4, y: 1 }], { provoke: true, ignore: ['g'] }).provokedBy).toEqual([]);
  });

  it('finds the cheapest path around walls and difficult terrain', () => {
    const t = new Table();
    t.hero('ana', 2, 4);
    const found = findPath(t.board, 'ana', { x: 5, y: 2 })!;
    expect(found).not.toBeNull();
    expect(checkPath(t.board, t.c('ana'), found.path).costFt).toBe(found.costFt);
    expect(found.costFt).toBe(20);
    expect(findPath(t.board, 'ana', { x: 0, y: 0 })).toBeNull();
  });
});
