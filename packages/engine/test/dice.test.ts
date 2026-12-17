import { describe, expect, it } from 'vitest';
import { d20Chance, DiceError, keptRolls, parseDice, resolveMode, rollD20, rollDice, scriptedRng, seededRng } from '../src';

describe('dice notation', () => {
  it('parses standard expressions', () => {
    expect(parseDice('2d6+3')).toEqual([
      { sign: 1, count: 2, sides: 6 },
      { sign: 1, value: 3 },
    ]);
    expect(parseDice('d%')).toEqual([{ sign: 1, count: 1, sides: 100 }]);
    expect(parseDice('4d6kh3')[0]).toEqual({ sign: 1, count: 4, sides: 6, keep: { mode: 'h', n: 3 } });
    expect(parseDice('1d8 - 1')).toEqual([
      { sign: 1, count: 1, sides: 8 },
      { sign: -1, value: 1 },
    ]);
  });

  it('rejects nonsense and abuse', () => {
    for (const bad of ['', 'd', '2d', '3d6 4', '1000d6', '1d0', '4d6kh5', 'fireball']) expect(() => parseDice(bad)).toThrow(DiceError);
  });

  it('rolls and keeps', () => {
    const r = rollDice('4d6kh3+1', scriptedRng([2, 6, 1, 5]));
    expect(r.total).toBe(6 + 5 + 2 + 1);
    expect(keptRolls(r)).toEqual([2, 6, 5]);
  });

  it('doubles dice on a critical hit but not modifiers', () => {
    const r = rollDice('2d6+3', scriptedRng([1, 2, 3, 4]), { doubleDice: true });
    expect(r.total).toBe(1 + 2 + 3 + 4 + 3);
  });

  it('rolls d20 with advantage and disadvantage', () => {
    expect(rollD20(scriptedRng([4, 17]), 'advantage')).toEqual({ mode: 'advantage', rolls: [4, 17], natural: 17 });
    expect(rollD20(scriptedRng([4, 17]), 'disadvantage').natural).toBe(4);
    /* Double: three dice, the highest or the lowest kept. */
    expect(rollD20(scriptedRng([4, 17, 9]), 'double-advantage')).toEqual({ mode: 'double-advantage', rolls: [4, 17, 9], natural: 17 });
    expect(rollD20(scriptedRng([12, 17, 9]), 'double-disadvantage').natural).toBe(9);
    expect(resolveMode(2, 1)).toBe('normal');
    expect(resolveMode(1, 0)).toBe('advantage');
  });

  it('computes hit chances with natural 1 and 20', () => {
    expect(d20Chance(5, 15)).toBeCloseTo(0.55);
    expect(d20Chance(0, 30)).toBeCloseTo(0.05);
    expect(d20Chance(20, 2)).toBeCloseTo(0.95);
    expect(d20Chance(5, 15, 'advantage')).toBeCloseTo(1 - 0.45 ** 2);
    expect(d20Chance(5, 15, 'double-advantage')).toBeCloseTo(1 - 0.45 ** 3);
    expect(d20Chance(5, 15, 'double-disadvantage')).toBeCloseTo(0.55 ** 3);
  });

  it('seeded rng stays in range', () => {
    const rng = seededRng(42);
    for (let i = 0; i < 1000; i++) {
      const v = rng.int(6);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
    }
  });
});
