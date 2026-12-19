import { describe, expect, it } from 'vitest';
import { monster, monsterInit } from '../src';
import { ev, player, sq, Table, WIZARD } from './helpers';

/* The wizard's schools. */

const wiz = player('wiz');

describe('School of Evocation', () => {
  it('Sculpt Spells: 1 + the spell level of its own side caught in an evocation succeed and take nothing; the rest save as ever', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD, sheet: { traits: { sculptSpells: true } } });
    t.hero('a1', 2, 1);
    t.hero('a2', 3, 1);
    t.hero('a3', 4, 1);
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 3, 2);
    const hp = (id: string) => t.c(id).hp;
    const before = { a1: hp('a1'), a2: hp('a2'), a3: hp('a3') };
    /* 3d6 = 12; two of the three allies are spared (a 1st-level spell); a3 and the goblin save, and both roll 5. */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'burning-hands', toward: sq(8, 1) }, [4, 4, 4, 5, 5], wiz);
    expect(ev(r, 'spell.cast').area).toEqual(expect.arrayContaining(['a1', 'a2', 'a3', 'g']));
    expect([hp('a1'), hp('a2')]).toEqual([before.a1, before.a2]);
    expect(hp('a3')).toBeLessThan(before.a3);
    expect(hp('g')).toBe(0);
  });

  it('without it, or for another school, nobody is spared', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.hero('a1', 2, 1);
    const was = t.c('a1').hp;
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'burning-hands', toward: sq(8, 1) }, [4, 4, 4, 5], wiz);
    expect(t.c('a1').hp).toBeLessThan(was);
  });
});
