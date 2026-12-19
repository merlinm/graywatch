import { describe, expect, it } from 'vitest';
import { ev, player, Table } from './helpers';

/* The rogue's own (SRD): Reliable Talent. */

const ana = player('ana');

describe('Reliable Talent', () => {
  it('a kept d20 of 9 or lower counts as 10 on a skill it is proficient in, and only there', () => {
    const t = new Table();
    t.hero('ana', 1, 1, { sheet: { traits: { reliableTalent: true } } });
    const sheet = t.w.characters.ana!.sheet!;
    sheet.skills.acrobatics = { ...sheet.skills.acrobatics!, proficient: true, bonus: 5 };
    sheet.skills.arcana = { ...sheet.skills.arcana!, proficient: false, bonus: 1 };
    const low = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'skill', key: 'acrobatics' } }, [3], ana), 'dice.rolled');
    expect(low).toMatchObject({ expr: '1d20+5', total: 15, label: 'Acrobatics check (Reliable Talent: 3 counts as 10)' });
    /* A high roll stands as it is. */
    const high = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'skill', key: 'acrobatics' } }, [14], ana), 'dice.rolled');
    expect(high).toMatchObject({ total: 19, label: 'Acrobatics check' });
    /* With disadvantage, the die kept is the one that counts. */
    const dis = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'skill', key: 'acrobatics' }, mode: 'disadvantage' }, [2, 16], ana), 'dice.rolled');
    expect(dis.total).toBe(15);
    /* Not proficient, or not a skill: the d20 as it fell. */
    expect(ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'skill', key: 'arcana' } }, [3], ana), 'dice.rolled').total).toBe(4);
    expect(ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'ability', key: 'dex' } }, [3], ana), 'dice.rolled').total).toBe(3 + sheet.mods.dex);
  });
});
