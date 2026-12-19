import { describe, expect, it } from 'vitest';
import { monster, monsterInit, SRD_CONTENT } from '../src';
import { CLERIC, ev, player, sq, Table } from './helpers';

/* The cleric's own (SRD): Divine Intervention. */

const cl = player('cl');

/** A 10th-level cleric's sheet, by hand, with Divine Intervention as the content has it. */
function cleric(t: Table) {
  t.hero('cl', 1, 1);
  const sheet = t.w.characters.cl!.sheet!;
  const def = SRD_CONTENT.classes.find((k) => k.id === 'srd51:class:cleric')!;
  const f = def.levels['10']!.grants.features!.find((x) => x.id === 'divine-intervention')!;
  Object.assign(sheet, { classId: def.id, level: 10, classes: [{ classId: def.id, level: 10, subclass: null }] });
  sheet.features.push({ ...f, source: def.id });
}

describe('Divine Intervention', () => {
  it('answered at or under the cleric level: the GM says how, and the call waits seven days', () => {
    const t = new Table();
    cleric(t);
    const used = ev(t.do({ type: 'feature.use', creatureId: 'cl', featureId: 'divine-intervention' }, [7], cl), 'feature.used');
    expect(used.rolled).toMatchObject({ dice: '1d100', total: 7 });
    expect(used.rolled!.text).toMatch(/deity answers .*seven days/);
    /* Spent past its one use: a long rest leaves it so. */
    expect(t.c('cl').usesSpent?.['divine-intervention']).toBe(2);
    expect(t.refuse({ type: 'feature.use', creatureId: 'cl', featureId: 'divine-intervention' }, cl)).toBe('invalid');
  });

  it('over the level: no answer, and it comes back with a long rest', () => {
    const t = new Table();
    cleric(t);
    const used = ev(t.do({ type: 'feature.use', creatureId: 'cl', featureId: 'divine-intervention' }, [55], cl), 'feature.used');
    expect(used.rolled!.text).toMatch(/no answer \(it needed 10 or lower\)/);
    expect(t.c('cl').usesSpent?.['divine-intervention']).toBe(1);
  });
});

/* Life Domain: Preserve Life and Blessed Healer. */

const DIVINITY = { id: 'channel-divinity', name: 'Channel Divinity', summary: '', automated: true, uses: { max: 1, per: 'short' }, source: 'test' };
const life = (traits: object) => ({ spellcasting: CLERIC, sheet: { traits, features: [DIVINITY] } as never });

describe('Life Domain', () => {
  it('Preserve Life: the most hurt first, none past half its maximum; foes and the far-off get nothing', () => {
    const t = new Table();
    t.hero('cl', 1, 1, life({ preserveLife: { pool: 15 } }));
    t.hero('a', 2, 1, { hp: 2 });
    t.hero('b', 1, 2, { hp: 8 });
    t.hero('far', 8, 4, { hp: 1 });
    t.hero('foe', 2, 2, { hp: 1 }, { side: 'foe' });
    t.do({ type: 'preserve.life', creatureId: 'cl' }, [], cl);
    /* 20 max hit points: half is 10. a takes 8 to reach it, b 2; the rest of the pool is lost. */
    expect([t.c('a').hp, t.c('b').hp, t.c('far').hp, t.c('foe').hp]).toEqual([10, 10, 1, 1]);
    expect(t.c('cl').usesSpent?.['channel-divinity']).toBe(1);
    expect(t.refuse({ type: 'preserve.life', creatureId: 'cl' }, cl)).toBe('invalid');
  });

  it('Preserve Life: a short pool goes to the most hurt', () => {
    const t = new Table();
    t.hero('cl', 1, 1, life({ preserveLife: { pool: 5 } }));
    t.hero('a', 2, 1, { hp: 2 });
    t.hero('b', 1, 2, { hp: 6 });
    t.do({ type: 'preserve.life', creatureId: 'cl' }, [], cl);
    expect([t.c('a').hp, t.c('b').hp]).toEqual([7, 6]);
  });

  it('Blessed Healer: healing another with a slot heals the cleric 2 + the slot level', () => {
    const t = new Table();
    t.hero('cl', 1, 1, { ...life({ blessedHealer: true }), hp: 5 });
    t.hero('a', 2, 1, { hp: 5 });
    t.do({ type: 'cast', casterId: 'cl', spellId: 'cure-wounds', targets: ['a'] }, [4], cl);
    expect(t.c('a').hp).toBe(9);
    expect(t.c('cl').hp).toBe(8);
    /* On itself alone: nothing more. */
    t.do({ type: 'cast', casterId: 'cl', spellId: 'cure-wounds', targets: ['cl'] }, [4], cl);
    expect(t.c('cl').hp).toBe(12);
  });
});

/* Tide Domain: Riptide, Storm Surge, Crashing Wave. */

describe('Tide Domain', () => {
  const tide = (more: object) => ({ sheet: { traits: { tide: { dc: 13, ...more } }, features: [DIVINITY] } as never });
  const gob = (id: string) => monsterInit(monster('goblin')!, { id, hp: 40 });

  it('Riptide: the creatures picked save or take cold and are dragged 15 ft; half and stay on a success', () => {
    const t = new Table({ rows: ['##############', '#............#', '#............#', '##############'] });
    t.hero('cl', 1, 1, tide({ riptide: '2d8' }));
    t.monster(gob('g'), 4, 1);
    t.monster(gob('g2'), 5, 2);
    t.monster(gob('far'), 12, 1);
    expect(t.refuse({ type: 'riptide', creatureId: 'cl', targetIds: ['far'] }, cl)).toBe('out_of_range');
    /* 2d8 = 8; g fails (2), g2 succeeds (19). */
    t.do({ type: 'riptide', creatureId: 'cl', targetIds: ['g', 'g2'], pull: false }, [4, 4, 2, 19], cl);
    expect(t.c('g').hp).toBe(32);
    expect(t.c('g').pos).toEqual(sq(7, 1));
    expect(t.c('g2').hp).toBe(36);
    expect(t.c('g2').pos).toEqual(sq(5, 2));
    expect(t.c('cl').usesSpent?.['channel-divinity']).toBe(1);
  });

  it('Storm Surge: everyone within 10 ft, friend or foe, saves or is hurt and thrown back; once a short rest', () => {
    const t = new Table({ rows: ['##############', '#............#', '#............#', '##############'] });
    t.hero('cl', 3, 1, tide({ surge: true }));
    t.monster(gob('g'), 4, 1);
    t.monster(gob('far'), 9, 1);
    /* 3d6 = 9; the goblin fails. */
    t.do({ type: 'storm.surge', creatureId: 'cl' }, [3, 3, 3, 2], cl);
    expect(t.c('g').hp).toBe(31);
    expect(t.c('g').pos).toEqual(sq(6, 1));
    expect(t.c('far').hp).toBe(40);
    expect(t.refuse({ type: 'storm.surge', creatureId: 'cl' }, cl)).toBe('invalid');
  });

  it('Crashing Wave: once a turn the cold hit drives the target 5 ft; against a wall it falls prone', () => {
    const wave = { id: 'crashing-wave', name: 'Crashing Wave', dice: '1d8', type: 'cold' as const, oncePerTurn: true };
    const t = new Table({ rows: ['######', '#....#', '######'] });
    t.hero('cl', 2, 1);
    t.w.characters.cl!.sheet!.attacks = t.w.characters.cl!.sheet!.attacks.map((a) => ({ ...a, conditional: [wave] }));
    t.monster(gob('g'), 3, 1);
    t.start([15, 10]);
    const sword = t.c('cl').attacks.find((a) => a.kind === 'melee')!.id;
    t.do({ type: 'attack', attackerId: 'cl', targetId: 'g', attackId: sword }, [15, 4, 5], cl);
    expect(t.c('g').pos).toEqual(sq(4, 1));
    expect(t.c('g').conditions).not.toContain('prone');

    const w = new Table({ rows: ['######', '#....#', '######'] });
    w.hero('cl', 3, 1);
    w.w.characters.cl!.sheet!.attacks = w.w.characters.cl!.sheet!.attacks.map((a) => ({ ...a, conditional: [wave] }));
    w.monster(gob('g'), 4, 1);
    w.start([15, 10]);
    w.do({ type: 'attack', attackerId: 'cl', targetId: 'g', attackId: sword }, [15, 4, 5], cl);
    expect(w.c('g').pos.x).toBeLessThan(25);
    expect(w.c('g').conditions).toContain('prone');
  });
});

/* Hearth Domain: Hearth's Welcome, Hearthfire, Banked Coals, Shared Flame. */

describe('Hearth Domain', () => {
  const hearth = (more: object) => ({ sheet: { traits: { hearth: { dc: 13, ...more } }, features: [DIVINITY] } as never });
  const gob = (id: string) => monsterInit(monster('goblin')!, { id, hp: 40 });

  it('Hearthfire: every enemy within 15 ft saves or burns, half on a success; friends and the far are spared', () => {
    const t = new Table({ rows: ['##############', '#............#', '#............#', '##############'] });
    t.hero('cl', 1, 1, hearth({ fire: '2d10' }));
    t.hero('ally', 2, 1);
    t.monster(gob('g'), 3, 1);
    t.monster(gob('g2'), 4, 2);
    t.monster(gob('far'), 9, 1);
    /* 2d10 = 10; g fails (2), g2 succeeds (19). */
    t.do({ type: 'hearthfire', creatureId: 'cl' }, [5, 5, 2, 19], cl);
    expect(t.c('g').hp).toBe(30);
    expect(t.c('g2').hp).toBe(35);
    expect(t.c('far').hp).toBe(40);
    expect(t.c('ally').hp).toBe(t.c('ally').maxHp);
    expect(t.c('cl').usesSpent?.['channel-divinity']).toBe(1);
  });

  it('Banked Coals: the cleric and its side within 10 ft have +2 AC and resist fire; not past it', () => {
    const t = new Table({ rows: ['##############', '#............#', '##############'] });
    t.hero('ally', 3, 1);
    t.hero('far', 8, 1);
    const before = { ally: t.c('ally').ac, far: t.c('far').ac };
    t.hero('cl', 1, 1, hearth({ guard: true }));
    expect(t.c('ally').ac).toBe(before.ally + 2);
    expect(t.c('ally').resist).toContain('fire');
    expect(t.c('far').ac).toBe(before.far);
    expect(t.c('far').resist).not.toContain('fire');
  });

  it("Hearth's Welcome: a healing spell also gives temporary hit points", () => {
    const t = new Table();
    t.hero('cl', 1, 1, { spellcasting: CLERIC, sheet: { traits: { hearth: { dc: 13, welcome: 3 } }, features: [] } as never });
    t.hero('ally', 2, 1, { hp: 5 });
    t.do({ type: 'cast', casterId: 'cl', spellId: 'cure-wounds', targets: ['ally'] }, [4], cl);
    expect(t.c('ally').hp).toBe(9);
    expect(t.c('ally').tempHp).toBe(3);
  });

  it('Shared Flame: once a turn the fire hit gives the striker 1d8 temporary hit points', () => {
    const flame = { id: 'shared-flame', name: 'Shared Flame', dice: '1d8', type: 'fire' as const, oncePerTurn: true };
    const t = new Table({ rows: ['######', '#....#', '######'] });
    t.hero('cl', 1, 1);
    t.w.characters.cl!.sheet!.attacks = t.w.characters.cl!.sheet!.attacks.map((a) => ({ ...a, conditional: [flame] }));
    t.monster(gob('g'), 2, 1);
    t.start([15, 10]);
    const sword = t.c('cl').attacks.find((a) => a.kind === 'melee')!.id;
    t.do({ type: 'attack', attackerId: 'cl', targetId: 'g', attackId: sword }, [15, 4, 5, 6], cl);
    expect(t.c('cl').tempHp).toBe(6);
  });
});

/* Crossroads Domain: Wrong Turn, Crossing, Paralysis of Choice. */

describe('Crossroads Domain', () => {
  const way = (more: object) => ({ sheet: { traits: { crossroads: { dc: 13, ...more } }, features: [DIVINITY] } as never });
  const gob = (id: string) => monsterInit(monster('goblin')!, { id, hp: 40 });

  it('Wrong Turn: every enemy within 30 ft saves or takes psychic and moves at half speed; half the damage on a success', () => {
    const t = new Table({ rows: ['##############', '#............#', '#............#', '##############'] });
    t.hero('cl', 1, 1, way({ turn: '2d8' }));
    t.monster(gob('g'), 4, 1);
    t.monster(gob('g2'), 5, 2);
    const speed = t.c('g').speedFt;
    /* 2d8 = 8; g fails (2), g2 succeeds (19). */
    t.do({ type: 'wrong.turn', creatureId: 'cl' }, [4, 4, 2, 19], cl);
    expect(t.c('g').hp).toBe(32);
    expect(t.c('g').speedFt).toBe(speed / 2);
    expect(t.c('g2').hp).toBe(36);
    expect(t.c('g2').speedFt).toBe(speed);
    expect(t.c('cl').usesSpent?.['channel-divinity']).toBe(1);
  });

  it('Crossing: swap places with an ally within 30 ft, once a short rest; never with a foe', () => {
    const t = new Table({ rows: ['##############', '#............#', '##############'] });
    t.hero('cl', 1, 1, way({ crossing: true }));
    t.hero('ally', 6, 1);
    t.monster(gob('g'), 3, 1);
    expect(t.refuse({ type: 'crossing', creatureId: 'cl', targetId: 'g' }, cl)).toBe('invalid');
    t.do({ type: 'crossing', creatureId: 'cl', targetId: 'ally' }, [], cl);
    expect(t.c('cl').pos).toEqual(sq(6, 1));
    expect(t.c('ally').pos).toEqual(sq(1, 1));
    expect(t.refuse({ type: 'crossing', creatureId: 'cl', targetId: 'ally' }, cl)).toBe('invalid');
  });

  it('Paralysis of Choice: the force hit leaves the target no speed on its next turn', () => {
    const choice = { id: 'paralysis-of-choice', name: 'Paralysis of Choice', dice: '1d8', type: 'force' as const, oncePerTurn: true };
    const t = new Table({ rows: ['######', '#....#', '######'] });
    t.hero('cl', 1, 1);
    t.w.characters.cl!.sheet!.attacks = t.w.characters.cl!.sheet!.attacks.map((a) => ({ ...a, conditional: [choice] }));
    t.monster(gob('g'), 2, 1);
    t.start([15, 10]);
    const sword = t.c('cl').attacks.find((a) => a.kind === 'melee')!.id;
    t.do({ type: 'attack', attackerId: 'cl', targetId: 'g', attackId: sword }, [15, 4, 5], cl);
    expect(t.c('g').speedFt).toBe(0);
  });
});
