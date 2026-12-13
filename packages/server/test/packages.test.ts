/* The built-in campaigns' prepared fights: every monster known, on its map, on open floor, and not on another. */

import { describe, expect, it } from 'vitest';
import { campaignPackages } from '../src/lore';
import { encounterProblems } from '../src/packageCheck';

describe('the built-in campaigns’ fights', () => {
  it('place known monsters on open floor of their maps', () => {
    expect(encounterProblems()).toEqual([]);
  });

  it('prepare at least four set-piece battles in each campaign', () => {
    for (const p of campaignPackages()) expect([p.id, p.scenes.reduce((n, s) => n + (s.encounters ?? []).length, 0) >= 4]).toEqual([p.id, true]);
  });
});
