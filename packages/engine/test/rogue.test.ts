import { describe, expect, it } from 'vitest';
import { monster, monsterInit, weapon, weaponAttack, type Attack } from '../src';
import { ev, player, Table } from './helpers';

/* The rogue's own (SRD): Reliable Talent. */

const ana = player('ana');
const wiz = player('wiz');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const abilities = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
const SNEAK = { id: 'sneak-attack', name: 'Sneak Attack', dice: '1d6', oncePerTurn: true, when: 'advantage-or-ally' as const };
const sword = (over: Partial<Attack> = {}): Attack => ({
  ...weaponAttack(weapon('longsword')!, { abilities, profBonus: 2, proficient: true }),
  ...over,
});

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

/*
 * Stealth (house rule): a toggle the table agrees on. The engine does not judge hiding; while it is
 * on, the next attack has advantage and earns Sneak Attack, and that attack spends it, hit or miss.
 */
describe('Stealth', () => {
  const table = () => {
    const t = new Table();
    t.hero('ana', 2, 1, { attacks: [sword({ conditional: [SNEAK] })] });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 10]);
    return t;
  };
  const hiding = (t: Table) => t.c('ana').effects.some((fx) => fx.mods.stealth);

  it('goes on and off at any time, by its owner or the GM, and only for one with something stealth earns', () => {
    const t = table();
    t.do({ type: 'stealth.set', creatureId: 'ana', on: true }, [], ana);
    expect(hiding(t)).toBe(true);
    expect(t.refuse({ type: 'stealth.set', creatureId: 'ana', on: true }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'stealth.set', creatureId: 'ana', on: false }, wiz)).toBe('forbidden');
    t.do({ type: 'stealth.set', creatureId: 'ana', on: false });
    expect(hiding(t)).toBe(false);
    expect(t.refuse({ type: 'stealth.set', creatureId: 'ana', on: false }, ana)).toBe('invalid');
    /* The goblin has nothing that stealth earns. */
    expect(t.refuse({ type: 'stealth.set', creatureId: 'g', on: true })).toBe('invalid');
  });

  it('the next attack has advantage and earns Sneak Attack, and spends it', () => {
    const t = table();
    t.do({ type: 'stealth.set', creatureId: 'ana', on: true }, [], ana);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [3, 15, 4, 6], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ roll: { mode: 'advantage' }, extras: ['sneak-attack'] });
    expect(ev(r, 'damage.dealt').parts.map((p) => p.raw)).toEqual([7, 6]);
    expect(hiding(t)).toBe(false);
  });

  it('a miss spends it too', () => {
    const t = table();
    t.do({ type: 'stealth.set', creatureId: 'ana', on: true }, [], ana);
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [2, 3], ana);
    expect(hiding(t)).toBe(false);
  });

  it('earns Sneak Attack even when a disadvantage cancels the advantage', () => {
    const t = table();
    t.do({ type: 'gm.set', targetId: 'ana', set: { conditions: ['poisoned'] } });
    t.do({ type: 'stealth.set', creatureId: 'ana', on: true }, [], ana);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 4, 6], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ roll: { mode: 'normal' }, extras: ['sneak-attack'] });
  });

  it('engine off: the to-hit roll spends it, and the damage roll adds Sneak Attack unless left out', () => {
    const t = table();
    t.do({ type: 'scene.engine', on: false });
    const rolled = (r: ReturnType<typeof t.do>) => r.map((x) => x.event).flatMap((e) => (e.type === 'dice.rolled' ? [e.label] : []));
    t.do({ type: 'stealth.set', creatureId: 'ana', on: true }, [], ana);
    t.do({ type: 'attack.roll', creatureId: 'ana', attackId: 'longsword', mode: 'advantage' }, [3, 15], ana);
    expect(hiding(t)).toBe(false);
    expect(rolled(t.do({ type: 'damage.roll', creatureId: 'ana', attackId: 'longsword' }, [4, 6], ana))).toEqual([
      'Longsword: slashing damage',
      'Longsword: Sneak Attack (from stealth), slashing damage',
    ]);
    /* Once only: the next damage roll is the weapon's alone. */
    expect(rolled(t.do({ type: 'damage.roll', creatureId: 'ana', attackId: 'longsword' }, [4], ana))).toEqual(['Longsword: slashing damage']);
    /* Left out by the player. */
    t.do({ type: 'stealth.set', creatureId: 'ana', on: true }, [], ana);
    t.do({ type: 'attack.roll', creatureId: 'ana', attackId: 'longsword', mode: 'advantage' }, [3, 15], ana);
    expect(rolled(t.do({ type: 'damage.roll', creatureId: 'ana', attackId: 'longsword', sneak: false }, [4], ana))).toEqual(['Longsword: slashing damage']);
  });
});

describe('Sellsword', () => {
  it('Guarded Stance: a bonus action in a fight, +2 AC until the start of its next turn', () => {
    const t = new Table();
    t.hero('ana', 2, 1, { sheet: { traits: { guardedStance: true } } });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    expect(t.refuse({ type: 'guard.stance', creatureId: 'ana' }, ana)).toBe('wrong_mode');
    t.start([15, 10]);
    const ac = t.c('ana').ac;
    t.do({ type: 'guard.stance', creatureId: 'ana' }, [], ana);
    expect(t.c('ana').ac).toBe(ac + 2);
    expect(t.c('ana').turn.bonusUsed).toBe(true);
    expect(t.refuse({ type: 'guard.stance', creatureId: 'ana' }, ana)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    /* Still on guard through the goblin's turn; gone as hers starts again. */
    expect(t.c('ana').ac).toBe(ac + 2);
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.c('ana').ac).toBe(ac);
  });

  it('refused without the feature, or with only fists', () => {
    const t = new Table();
    t.hero('ana', 2, 1, { sheet: { traits: { guardedStance: true } }, attacks: [] });
    t.hero('bo', 4, 1);
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 12, 10]);
    expect(t.refuse({ type: 'guard.stance', creatureId: 'ana' }, ana)).toBe('invalid');
  });
});
