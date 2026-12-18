/* The built-in campaigns' prepared fights and people: every creature known, on its map, on open floor, and not on another. */

import { describe, expect, it } from 'vitest';
import { campaignPackages } from '../src/lore';
import { encounterProblems, guideProblems } from '../src/packageCheck';

describe('the built-in campaigns’ fights', () => {
  it('place known monsters on open floor of their maps', () => {
    expect(encounterProblems()).toEqual([]);
  });

  it('prepare at least four set-piece battles in each campaign', () => {
    for (const p of campaignPackages()) expect([p.id, p.scenes.reduce((n, s) => n + (s.encounters ?? []).length, 0) >= 4]).toEqual([p.id, true]);
  });

  it('put the people the party meets on the maps, named', () => {
    for (const p of campaignPackages()) {
      const npcs = p.scenes.flatMap((s) => s.npcs ?? []);
      expect([p.id, npcs.length >= 10, npcs.every((n) => n.name.trim().length > 0 && (n.side ?? 'neutral') !== ('foe' as string))]).toEqual([p.id, true, true]);
    }
  });

  it('bring a GM guide each, its places on their maps and its people on them', () => {
    expect(guideProblems()).toEqual([]);
    for (const p of campaignPackages()) expect([p.id, p.guide !== undefined]).toEqual([p.id, true]);
  });
});
