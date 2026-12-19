import { describe, expect, it } from 'vitest';
import { SRD_CONTENT } from '../src';
import { CLERIC, ev, player, Table } from './helpers';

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
