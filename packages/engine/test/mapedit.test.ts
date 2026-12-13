/* The map editor's tools, on small maps drawn as rows. */

import { describe, expect, it } from 'vitest';
import { doorsOf, mapEdit } from '../src';

const of = (rows: string[]) => ({ width: rows[0]!.length, height: rows.length, terrain: rows.join('') });
const rows = (t: { width: number }, s: string) => s.match(new RegExp(`.{${t.width}}`, 'g'))!;

describe('map editor', () => {
  it('brushes whole squares along a drag, or single feet', () => {
    const t = of(['..........', '..........', '..........', '..........']);
    expect(rows(t, mapEdit.brush(t, { x: 0, y: 0 }, { x: 7, y: 1 }, 2, '#'))).toEqual(['########..', '########..', '..........', '..........']);
    expect(rows(t, mapEdit.brush(t, { x: 0, y: 0 }, { x: 3, y: 3 }, 1, '~'))).toEqual(['~.........', '~~........', '.~~.......', '..~~......']);
    expect(mapEdit.brush(t, { x: 0, y: 0 }, { x: 0, y: 0 }, 1, '.')).toBe(t.terrain);
  });

  it('draws walls corner to corner, joined at the corners, and on the map at its far edges', () => {
    const t = of(['.....', '.....', '.....', '.....']);
    let s = mapEdit.line(t, { x: 0, y: 0 }, { x: 5, y: 0 }, '#');
    s = mapEdit.line({ ...t, terrain: s }, { x: 5, y: 0 }, { x: 5, y: 4 }, '#');
    expect(rows(t, s)).toEqual(['#####', '....#', '....#', '....#']);
    /* A slanting wall leaves no corner to slip through. */
    const d = rows(t, mapEdit.line(t, { x: 0, y: 0 }, { x: 3, y: 3 }, '#'));
    expect(d).toEqual(['#....', '##...', '.##..', '..##.']);
    expect(mapEdit.snapCorner(t, { x: 2.6, y: 3.9 }, 5)).toEqual({ x: 5, y: 4 });
    expect(mapEdit.snapCorner(t, { x: 2.4, y: 3.9 }, 1)).toEqual({ x: 2, y: 4 });
  });

  it('makes a room: floor inside a wall', () => {
    const t = of(['ooooooo', 'ooooooo', 'ooooooo', 'ooooooo', 'ooooooo']);
    expect(rows(t, mapEdit.room(t, { x: 5, y: 4 }, { x: 1, y: 0 }))).toEqual(['o#####o', 'o#...#o', 'o#...#o', 'o#...#o', 'o#####o']);
  });

  it('fills what is joined, and opens and shuts doors', () => {
    const t = of(['..#..', '..#..', '..+..', '..+..', '..#..']);
    expect(rows(t, mapEdit.fill(t, { x: 0, y: 0 }, ','))).toEqual([',,#..', ',,#..', ',,+..', ',,+..', ',,#..']);
    const opened = mapEdit.toggleDoor(t, { x: 2, y: 3 })!;
    expect(rows(t, opened)).toEqual(['..#..', '..#..', '../..', '../..', '..#..']);
    expect(mapEdit.toggleDoor({ ...t, terrain: opened }, { x: 2, y: 2 })).toBe(t.terrain);
    expect(mapEdit.toggleDoor(t, { x: 0, y: 0 })).toBeNull();
    expect(doorsOf({ id: 'm', ...t, terrain: opened })).toHaveLength(1);
  });
});
