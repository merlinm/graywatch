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

describe('spellcasting classes', () => {
  const CLERIC = 'srd51:class:cleric';
  const WIZARD = 'srd51:class:wizard';
  const sp = (...ids: string[]) => ids.map((id) => `srd51:spell:${id}`);
  const caster = (classId: string, choices: Record<string, string[]>, prepared?: string[]): CharacterBuild => ({
    race: 'srd51:race:human',
    subrace: null,
    classId,
    background: 'srd51:background:acolyte',
    abilities: {
      method: 'standard-array',
      base: classId === CLERIC ? { str: 12, dex: 13, con: 14, int: 10, wis: 15, cha: 8 } : { str: 10, dex: 13, con: 14, int: 15, wis: 12, cha: 8 },
    },
    choices: { 'background/languages': ['elvish', 'giant'], 'race/language': ['dwarvish'], ...choices },
    details: { name: 'Mira' },
    prepared,
  });
  const asi = (n: number) => ({ [`class@${n}/asi`]: ['abilities'], [`class@${n}/asi=abilities/scores`]: ['int', 'wis'] });
  const clericPicks = {
    'class/skills': ['history', 'medicine'],
    'class/cantrips': sp('sacred-flame', 'guidance', 'light'),
    'class/domain': ['life'],
    'class/equip-1': ['mace'],
    'class/equip-2': ['chain-mail'],
    'class/equip-3': ['crossbow'],
    'class/equip-4': ['priests'],
    ...asi(4),
    'class@4/cantrips': sp('spare-the-dying'),
    ...asi(8),
    'class@10/cantrips': sp('thaumaturgy'),
    ...asi(12),
  };

  it('a Life cleric: slots, cantrips, domain spells always prepared, and what it may prepare', () => {
    const one = deriveSheet(caster(CLERIC, clericPicks, sp('bless', 'shield-of-faith', 'healing-word')));
    expect(one.errors).toEqual([]);
    expect(one.complete).toBe(true);
    expect(one.sheet.armorProf).toContain('heavy');
    expect(one.sheet.spellcasting).toMatchObject({ ability: 'wis', saveDc: 13, attackBonus: 5, slots: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0] });
    /* Wis 16 (+3) + level 1 = 4 prepared; bless is a domain spell, so it is dropped from the prepared list. */
    expect(one.sheet.casting).toMatchObject({ prepares: 'list', maxSpellLevel: 1, preparedMax: 4, always: sp('bless', 'cure-wounds') });
    expect(one.sheet.casting!.prepared).toEqual(sp('shield-of-faith', 'healing-word'));
    expect(one.sheet.spellcasting!.spells).toEqual(expect.arrayContaining(sp('sacred-flame', 'cure-wounds', 'healing-word')));
    expect(one.sheet.casting!.preparable).not.toContain('srd51:spell:spiritual-weapon');

    const twelve = deriveSheet(caster(CLERIC, clericPicks), { levels: levels(CLERIC, 12) });
    expect(twelve.errors).toEqual([]);
    expect(twelve.pending).toEqual([]);
    expect(twelve.sheet.spellcasting!.slots).toEqual([0, 4, 3, 3, 3, 2, 1, 0, 0, 0]);
    expect(twelve.sheet.cantrips).toHaveLength(5);
    expect(twelve.sheet.casting!.always).toHaveLength(10);
    expect(twelve.sheet.casting!.preparable).toContain('srd51:spell:harm');
    expect(twelve.sheet.features.find((f) => f.id === 'channel-divinity')?.uses).toEqual({ max: 2, per: 'short' });
    expect(twelve.sheet.features.map((f) => f.id)).toEqual(expect.arrayContaining(['preserve-life', 'blessed-healer', 'divine-strike', 'divine-intervention']));
    expect(twelve.sheet.features.find((f) => f.id === 'destroy-undead')?.summary).toMatch(/rating is 2 or lower/);
  });

  it('a wizard: a spellbook to prepare from, two more spells a level, no repeats', () => {
    const book1 = sp('magic-missile', 'shield', 'sleep', 'burning-hands', 'mage-armor', 'detect-magic');
    const picks: Record<string, string[]> = {
      'class/skills': ['arcana', 'investigation'],
      'class/cantrips': sp('fire-bolt', 'ray-of-frost', 'light'),
      'class/spellbook': book1,
      'class/equip-1': ['quarterstaff'],
      'class/equip-2': ['pouch'],
      'class/equip-3': ['scholars'],
      'class@2/spellbook': sp('thunderwave', 'grease'),
      'class@2/tradition': ['evocation'],
      'class@3/spellbook': sp('scorching-ray', 'misty-step'),
    };
    const three = deriveSheet(caster(WIZARD, picks, sp('magic-missile', 'shield', 'misty-step', 'fireball')), { levels: levels(WIZARD, 3) });
    expect(three.errors).toEqual([]);
    expect(three.sheet.spellcasting).toMatchObject({ ability: 'int', saveDc: 13, slots: [0, 4, 2, 0, 0, 0, 0, 0, 0, 0] });
    expect(three.sheet.casting).toMatchObject({ prepares: 'spellbook', maxSpellLevel: 2, preparedMax: 6 });
    expect(three.sheet.casting!.spellbook).toHaveLength(10);
    /* Fireball is not in the spellbook. */
    expect(three.sheet.casting!.prepared).toEqual(sp('magic-missile', 'shield', 'misty-step'));
    expect(three.sheet.features.map((f) => f.id)).toEqual(expect.arrayContaining(['arcane-recovery', 'sculpt-spells']));

    const tooHigh = deriveSheet(caster(WIZARD, { ...picks, 'class@2/spellbook': sp('thunderwave', 'misty-step') }), { levels: levels(WIZARD, 2) });
    expect(tooHigh.errors.map((e) => e.message)).toContain('Two spells for your spellbook: "Misty Step" is not an option');
    const twice = deriveSheet(caster(WIZARD, { ...picks, 'class@2/spellbook': sp('shield', 'grease') }), { levels: levels(WIZARD, 2) });
    expect(twice.errors.map((e) => e.message)).toContain('Shield is already in your spellbook: pick another spell');
  });
});
