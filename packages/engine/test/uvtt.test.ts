import { describe, expect, it } from 'vitest';
import { doorsOf, isUvtt, MapFileError, readMapFile, uvttToMapFile } from '../src';

/* A small Dungeondraft-style export: 4 × 3 squares, a wall across the top with a door in it, a diagonal wall, a light. */
const DD = {
  format: 0.3,
  resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 4, y: 3 }, pixels_per_grid: 70 },
  line_of_sight: [
    [
      { x: 0, y: 1 },
      { x: 1, y: 1 },
    ],
    [
      { x: 2, y: 1 },
      { x: 4, y: 1 },
    ],
    [
      { x: 0, y: 2 },
      { x: 1, y: 3 },
    ],
  ],
  objects_line_of_sight: [
    [
      { x: 3, y: 2 },
      { x: 3.8, y: 2 },
      { x: 3.8, y: 2.8 },
      { x: 3, y: 2.8 },
      { x: 3, y: 2 },
    ],
  ],
  portals: [
    {
      position: { x: 1.5, y: 1 },
      bounds: [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
      ],
      rotation: 0,
      closed: true,
      freestanding: false,
    },
  ],
  environment: { baked_lighting: true, ambient_light: 'ff202020' },
  lights: [{ position: { x: 3.5, y: 2.5 }, range: 6, intensity: 1, color: 'ffeccd8b', shadows: true }],
  image: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
};

describe('Universal VTT maps', () => {
  it('draws walls, doors and lights into a map file that plays', () => {
    expect(isUvtt(DD)).toBe(true);
    expect(isUvtt({ format: 'graywatch-map' })).toBe(false);
    const f = uvttToMapFile(DD, 'Cellar');
    expect([f.widthFt, f.heightFt, f.name, f.light]).toEqual([20, 15, 'Cellar', 'dark']);
    expect(f.picture).toEqual({ mime: 'image/png', data: DD.image });
    expect(f.lights).toEqual([{ pos: { x: 17, y: 12 }, name: 'Light', brightFt: 15, dimFt: 15, lit: true }]);
    const { map } = readMapFile(f);
    const at = (x: number, y: number) => map.terrain[y * map.width + x];
    /* The wall along y = 5 ft, the door in it from 5 to 10 ft. */
    expect([at(0, 5), at(4, 5), at(12, 5), at(19, 5)]).toEqual(['#', '#', '#', '#']);
    expect([at(5, 5), at(9, 5), at(10, 5)]).toEqual(['+', '+', '#']);
    expect(at(2, 7)).toBe('.');
    /* A closed object (a pillar) is solid, not a ring. */
    expect([at(15, 10), at(17, 12), at(14, 12)]).toEqual(['#', '#', '.']);
    const doors = doorsOf({ id: 'm', ...map });
    expect(doors).toMatchObject([{ x: 5, y: 5, w: 5, h: 1 }]);
    /* The diagonal wall leaves no gap a step or a line of sight slips through. */
    for (let y = 10; y < 14; y++)
      for (let x = 0; x < 4; x++) if (at(x, y) === '#' && at(x + 1, y + 1) === '#') expect(at(x + 1, y) === '#' || at(x, y + 1) === '#').toBe(true);
  });

  it('refuses one too big or unreadable', () => {
    expect(() => uvttToMapFile({ resolution: { map_size: { x: 300, y: 10 } } }, 'x')).toThrow(MapFileError);
    expect(() => uvttToMapFile({ resolution: { map_size: { x: 'a', y: 10 } } }, 'x')).toThrow(/grid size/);
    expect(() => uvttToMapFile({ format: 'graywatch-map' }, 'x')).toThrow(/Universal VTT/);
  });
});
