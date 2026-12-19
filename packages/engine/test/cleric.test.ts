import { describe, expect, it } from 'vitest';
import { SRD_CONTENT } from '../src';
import { ev, player, Table } from './helpers';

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
