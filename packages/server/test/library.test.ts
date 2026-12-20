import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAP_LIMITS, MAX_OBJECTS, TERRAIN, validateMap } from '@graywatch/engine';
import { MAP_LIBRARY } from '../src/mapLibrary';
import { LIBRARY_PLANS } from '../src/maps';
import { reachable } from '../src/maps/check';

const ART = fileURLToPath(new URL('../../client/public/art/', import.meta.url));

describe('the planned map library', () => {
  it('has unique ids, listed in the library', () => {
    const ids = MAP_LIBRARY.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of LIBRARY_PLANS) expect(ids).toContain(m.id);
  });

  for (const m of LIBRARY_PLANS)
    it(`${m.id}: plays, as big as it says, with its picture, the same each time`, () => {
      const p = m.plan();
      const { map, steps } = p.build();
      expect([map.width, map.height]).toEqual([m.width, m.height]);
      expect(m.width).toBeGreaterThanOrEqual(100);
      expect(m.width).toBeLessThanOrEqual(MAP_LIMITS.maxFt);
      expect(m.height).toBeGreaterThanOrEqual(100);
      expect(m.height).toBeLessThanOrEqual(MAP_LIMITS.maxFt);
      validateMap({ id: 'x', ...map });
      expect([...new Set(map.terrain)].every((c) => TERRAIN[c])).toBe(true);
      expect(p.lights.length).toBeLessThanOrEqual(MAX_OBJECTS);
      expect(existsSync(`${ART}map-${m.id}.webp`)).toBe(true);
      expect(m.plan().build()).toEqual({ map, steps });
      /* Most of the open ground can be reached from the rest (doors opened, ramps climbed). */
      expect(reachable(p)).toBeGreaterThan(0.95);
    });
});
