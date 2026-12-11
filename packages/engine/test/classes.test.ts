/* Classes past 5th level: the monk, subclass features at later levels, feats. */

import { describe, expect, it } from 'vitest';
import { deriveSheet, type CharacterBuild } from '../src/character';

const MONK = 'srd51:class:monk';
const levels = (classId: string, n: number) => Array.from({ length: n }, () => ({ classId, hp: 5 }));

const monk = (extra: Record<string, string[]> = {}): CharacterBuild => ({
  race: 'srd51:race:human',
  subrace: null,
  classId: MONK,
  background: 'srd51:background:acolyte',
  abilities: { method: 'standard-array', base: { str: 10, dex: 15, con: 13, int: 8, wis: 14, cha: 12 } },
  choices: {
    'class/skills': ['acrobatics', 'stealth'],
    'class/tool': ['flute'],
    'class/equip-1': ['shortsword'],
    'class/equip-2': ['explorers'],
    'background/languages': ['elvish', 'giant'],
    'race/language': ['dwarvish'],
    ...extra,
  },
  details: { name: 'Ash' },
});

describe('monk', () => {
  it('is quick, hard to hit unarmored, and fights with Dexterity', () => {
    const { sheet, errors, complete } = deriveSheet(monk());
    expect(errors).toEqual([]);
    expect(complete).toBe(true);
    /* Human +1 to all: Dex 16 (+3), Wis 15 (+2). */
    expect(sheet.ac).toMatchObject({ value: 15 });
    expect(sheet.ac.breakdown).toMatch(/Wis 2 \(Unarmored Defense\)/);
    const unarmed = sheet.attacks.find((a) => a.id === 'unarmed')!;
    expect(unarmed).toMatchObject({ toHit: 5, damage: [{ dice: '1d4', bonus: 3, type: 'bludgeoning' }] });
    const sword = sheet.attacks.find((a) => a.source === 'srd51:weapon:shortsword')!;
    expect(sword.toHit).toBe(5);
    expect(sheet.speedFt).toBe(30);
  });

  it('gains ki, speed, a tradition and its later features', () => {
    const picks = { 'class@3/tradition': ['open-hand'], 'class@4/asi': ['abilities'], 'class@4/asi=abilities/scores': ['dex', 'wis'] };
    const at = (n: number) => deriveSheet(monk(picks), { levels: levels(MONK, n) });
    expect(at(2).sheet.speedFt).toBe(40);
    expect(at(2).sheet.features.find((f) => f.id === 'ki')?.uses).toEqual({ max: 2, per: 'short' });
    const six = at(6);
    expect(six.errors).toEqual([]);
    expect(six.sheet).toMatchObject({ speedFt: 45, attacksPerAction: 2, subclass: 'Way of the Open Hand' });
    expect(six.sheet.features.map((f) => f.id)).toEqual(expect.arrayContaining(['open-hand-technique', 'wholeness-of-body', 'stunning-strike']));
    expect(six.sheet.attacks.find((a) => a.id === 'unarmed')!.damage[0]!.dice).toBe('1d6');
    expect(at(11).sheet.attacks.find((a) => a.id === 'unarmed')!.damage[0]!.dice).toBe('1d8');
    expect(at(11).sheet.features.map((f) => f.id)).toContain('tranquility');
  });
});

describe('feats', () => {
  it('Grappler needs Strength 13', () => {
    const picks = { 'class@3/tradition': ['open-hand'], 'class@4/asi': ['srd51:feat:grappler'] };
    const { errors } = deriveSheet(monk(picks), { levels: levels(MONK, 4) });
    expect(errors.map((e) => e.message)).toContain('Feat: Grappler needs Strength 13 (you have 11)');
  });
});

describe('barbarian', () => {
  it('Fast Movement adds 10 ft outside heavy armor', () => {
    const build: CharacterBuild = {
      race: 'srd51:race:human',
      subrace: null,
      classId: 'srd51:class:barbarian',
      background: 'srd51:background:acolyte',
      abilities: { method: 'standard-array', base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } },
      choices: {
        'class/skills': ['athletics', 'survival'],
        'class/equip-1': ['greataxe'],
        'class/equip-2': ['handaxes'],
        'background/languages': ['elvish', 'giant'],
        'race/language': ['dwarvish'],
        'class@3/path': ['berserker'],
        'class@4/asi': ['str', 'con'],
      },
      details: { name: 'Korga' },
    };
    const six = deriveSheet(build, { levels: levels('srd51:class:barbarian', 6) });
    expect(six.errors).toEqual([]);
    expect(six.sheet.speedFt).toBe(40);
    expect(six.sheet.features.map((f) => f.id)).toContain('mindless-rage');
    expect(six.sheet.features.find((f) => f.id === 'rage')?.uses).toEqual({ max: 4, per: 'long' });
  });
});
