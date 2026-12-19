import { describe, expect, it } from 'vitest';
import { characterStats, deriveSheet, monster, monsterInit } from '../src';
import { ev, player, sq, Table, WIZARD } from './helpers';

/* Ritual Casting (bard, cleric, druid, wizard) and the ranger's Hide in Plain Sight. */

const wiz = player('wiz');
const ra = player('ra');
const S = (id: string) => `srd51:spell:${id}`;

describe('Ritual Casting', () => {
  const caster = () => ({ spellcasting: { ...WIZARD, spells: [], slots: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0], rituals: [S('find-familiar')] } });

  it('a ritual spell, out of a fight, with no slot; not prepared, from the book; never in a fight', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, caster());
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: S('find-familiar'), point: sq(2, 1), variant: 'owl' }, wiz)).toBe('unknown_spell');
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: S('find-familiar'), point: sq(2, 1), variant: 'owl', ritual: true }, [], wiz);
    expect(ev(r, 'spell.cast')).toMatchObject({ slot: 1, ritual: true });
    expect(t.c('wiz').slotsUsed[1] ?? 0).toBe(0);
    expect(t.types(r)).not.toContain('slot.used');
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 8, 1);
    t.start([20, 1, 1]);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: S('find-familiar'), point: sq(3, 1), variant: 'cat', ritual: true }, wiz)).toBe('wrong_mode');
  });

  it('only a spell with the ritual tag, and no Metamagic with it', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: { ...caster().spellcasting, spells: [S('magic-missile')], rituals: [S('find-familiar'), S('magic-missile')] } });
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: S('magic-missile'), targets: ['wiz'], ritual: true }, wiz)).toBe('invalid');
  });

  it("a wizard's rituals are the ritual spells in the spellbook; a cleric's those prepared", () => {
    const stats = (classId: string, casting: object) =>
      characterStats({
        ...deriveSheet({
          race: 'srd51:race:human',
          subrace: null,
          classId,
          background: 'srd51:background:acolyte',
          abilities: { method: 'standard-array', base: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 } },
          choices: {},
          details: { name: 'x' },
        } as never).sheet,
        ...casting,
      } as never).spellcasting;
    const book = {
      casting: {
        list: 'wizard',
        ability: 'int',
        prepares: 'spellbook',
        maxSpellLevel: 1,
        preparedMax: 3,
        prepared: [S('shield')],
        always: [],
        spellbook: [S('shield'), S('find-familiar'), S('detect-magic')],
        preparable: [],
      },
    };
    expect(stats('srd51:class:wizard', book)?.rituals?.sort()).toEqual([S('detect-magic'), S('find-familiar')]);
    const prayers = { casting: { ...book.casting, list: 'cleric', prepares: 'list', prepared: [S('bless'), S('detect-magic')], spellbook: [] } };
    expect(stats('srd51:class:cleric', prayers)?.rituals).toEqual([S('detect-magic')]);
    /* A sorcerer has no Ritual Casting. */
    expect(stats('srd51:class:sorcerer', { casting: { ...prayers.casting, list: 'sorcerer' } })?.rituals).toBeUndefined();
  });
});

describe('Hide in Plain Sight', () => {
  it('+10 to Stealth checks till the ranger moves; a minute, so never in a fight', () => {
    const t = new Table();
    t.hero('ra', 1, 1, { sheet: { traits: { camouflage: true } } });
    t.do({ type: 'camouflage', creatureId: 'ra' }, [], ra);
    expect(t.c('ra').effects.some((fx) => fx.mods.stealthBonus === 10)).toBe(true);
    const plain = ev(t.do({ type: 'roll', check: { creatureId: 'ra', kind: 'skill', key: 'stealth' } }, [10], ra), 'dice.rolled');
    t.do({ type: 'move', creatureId: 'ra', path: [sq(2, 1)] }, [], ra);
    expect(t.c('ra').effects.some((fx) => fx.mods.stealthBonus)).toBe(false);
    const after = ev(t.do({ type: 'roll', check: { creatureId: 'ra', kind: 'skill', key: 'stealth' } }, [10], ra), 'dice.rolled');
    expect(plain.total - after.total).toBe(10);
    expect(plain.label).toContain('camouflaged');
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 8, 1);
    t.start([20, 1]);
    expect(t.refuse({ type: 'camouflage', creatureId: 'ra' }, ra)).toBe('wrong_mode');
  });
});
