import { describe, expect, it } from 'vitest';
import { monster, monsterInit, weapon, weaponAttack, type Attack, type ConditionalDamage } from '../src';
import { ev, player, Table } from './helpers';

/* Brands on a hero's gear, as the scene sees them: the conditionals and traits the sheet derives from them. */

const h = player('h');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const ABL = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
const sword = (conditional: ConditionalDamage[] = [], more: Partial<Attack> = {}): Attack => ({
  ...weaponAttack(weapon('longsword')!, { abilities: ABL, profBonus: 2, proficient: true }),
  conditional,
  ...more,
});
const bow = () => weaponAttack(weapon('shortbow')!, { abilities: ABL, profBonus: 2, proficient: true });

describe('brands', () => {
  it('Adamantine armor: a critical hit on its wearer is a plain hit', () => {
    const t = new Table();
    t.hero('h', 2, 2, { sheet: { traits: { adamantine: true } } });
    t.monster(mob('goblin', 'g'), 3, 2);
    t.start([1, 20]);
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'h', attackId: 'scimitar' }, [20, 4]);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'hit' });
  });

  it('an Arrow-catching shield: +2 AC against ranged attacks only', () => {
    const t = new Table();
    t.hero('h', 2, 2, { ac: 15, sheet: { traits: { arrowCatching: true } } });
    t.monster(mob('goblin', 'g'), 3, 2);
    t.monster(mob('goblin', 'g2'), 8, 2);
    t.start([1, 20, 19]);
    /* 11 + 4 = 15 hits AC 15 in melee... */
    let r = t.do({ type: 'attack', attackerId: 'g', targetId: 'h', attackId: 'scimitar' }, [11, 4]);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'hit' });
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* ...but not AC 17 from afar. */
    r = t.do({ type: 'attack', attackerId: 'g2', targetId: 'h', attackId: 'shortbow' }, [11]);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'miss' });
  });

  it('Vicious: 7 more on a natural 20 only', () => {
    const t = new Table();
    t.hero('h', 2, 2, { attacks: [sword([{ id: 'vicious', name: 'Vicious', dice: '7', natural20: true }])] });
    t.monster(mob('goblin', 'g', 80), 3, 2);
    t.start([20, 1]);
    let r = t.do({ type: 'attack', attackerId: 'h', targetId: 'g', attackId: 'longsword' }, [19, 4], h);
    expect(ev(r, 'damage.dealt')?.parts).toHaveLength(1);
    t.do({ type: 'turn.end', creatureId: 'h' }, [], h);
    t.do({ type: 'turn.end', creatureId: 'g' });
    r = t.do({ type: 'attack', attackerId: 'h', targetId: 'g', attackId: 'longsword' }, [20, 4, 5], h);
    expect(ev(r, 'damage.dealt')?.parts).toContainEqual(expect.objectContaining({ raw: 7 }));
  });

  it('Life-stealing: on a natural 20, 3d6 necrotic and as many temporary hit points; never on undead', () => {
    const ls: ConditionalDamage = {
      id: 'life-stealing',
      name: 'Life-stealing',
      dice: '3d6',
      type: 'necrotic',
      natural20: true,
      lifeSteal: true,
      not: ['construct', 'undead'],
    };
    const t = new Table();
    t.hero('h', 2, 2, { attacks: [sword([ls])] });
    t.monster(mob('goblin', 'g', 80), 3, 2);
    t.monster(mob('zombie', 'z', 80), 2, 1);
    t.start([20, 1, 1]);
    /* A crit doubles the dice: 2d8 + 3, then 6d6 necrotic. */
    let r = t.do({ type: 'attack', attackerId: 'h', targetId: 'g', attackId: 'longsword' }, [20, 4, 4, 2, 2, 2, 2, 2, 2], h);
    expect(ev(r, 'damage.dealt')?.parts).toContainEqual(expect.objectContaining({ type: 'necrotic', raw: 12 }));
    expect(t.c('h').tempHp).toBe(12);
    t.do({ type: 'turn.end', creatureId: 'h' }, [], h);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'z' });
    r = t.do({ type: 'attack', attackerId: 'h', targetId: 'z', attackId: 'longsword' }, [20, 4, 4], h);
    expect(ev(r, 'damage.dealt')?.parts).toHaveLength(1);
    expect(t.c('h').tempHp).toBe(12);
  });

  it('Wounding: a wound once a turn; the wounds bleed 1d4 necrotic each at the turn start, and a DC 15 Con save closes them', () => {
    const t = new Table();
    t.hero('h', 2, 2, {
      attacks: [sword([{ id: 'wounding', name: 'Wounding', dice: '0', oncePerTurn: true, wound: true }])],
      sheet: { attacksPerAction: 2 },
    });
    t.monster(mob('goblin', 'g', 80), 3, 2);
    t.start([20, 1]);
    let r = t.do({ type: 'attack', attackerId: 'h', targetId: 'g', attackId: 'longsword' }, [15, 4], h);
    expect(ev(r, 'damage.dealt')?.parts).toHaveLength(1);
    t.do({ type: 'attack', attackerId: 'h', targetId: 'g', attackId: 'longsword' }, [15, 4], h);
    expect(
      t
        .c('g')
        .effects.filter((f) => f.mods.wounds)
        .map((f) => f.mods.wounds),
    ).toEqual([1]);
    /* The goblin's turn starts: 1d4 bleeds, then it saves (5 fails). */
    r = t.do({ type: 'turn.end', creatureId: 'h' }, [3, 5], h);
    expect(ev(r, 'wounds.bled')).toMatchObject({ creatureId: 'g', wounds: 1 });
    expect(t.c('g').hp).toBe(80 - 14 - 3);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* A second wound, on the next turn: 2d4, and a 19 closes them. */
    t.do({ type: 'attack', attackerId: 'h', targetId: 'g', attackId: 'longsword' }, [15, 4], h);
    expect(t.c('g').effects.find((f) => f.mods.wounds)?.name).toBe('Wounded (2)');
    r = t.do({ type: 'turn.end', creatureId: 'h' }, [1, 1, 19], h);
    expect(ev(r, 'wounds.bled')).toMatchObject({ wounds: 2 });
    expect(t.c('g').effects.some((f) => f.mods.wounds)).toBe(false);
  });

  it('Defending: once a turn, some of the bonus moved to AC until the next turn; its attacks lose it', () => {
    const t = new Table();
    t.hero('h', 2, 2, { ac: 16, attacks: [sword([], { toHit: 8 }), bow()], sheet: { traits: { defending: { bonus: 3, attackIds: ['longsword'] } } } });
    t.hero('k', 5, 2);
    t.monster(mob('goblin', 'g', 80), 3, 2);
    t.start([20, 15, 1]);
    expect(t.refuse({ type: 'defend.shift', creatureId: 'h', amount: 4 }, h)).toBe('invalid');
    t.do({ type: 'defend.shift', creatureId: 'h', amount: 2 }, [], h);
    expect(t.refuse({ type: 'defend.shift', creatureId: 'h', amount: 1 }, h)).toBe('invalid');
    expect(t.c('h').ac).toBe(18);
    let r = t.do({ type: 'attack', attackerId: 'h', targetId: 'g', attackId: 'longsword' }, [10, 4], h);
    expect(ev(r, 'attack.rolled')).toMatchObject({ toHit: 6 });
    expect(ev(r, 'damage.dealt')?.parts[0]).toMatchObject({ raw: 5 });
    t.do({ type: 'turn.end', creatureId: 'h' }, [], h);
    expect(t.refuse({ type: 'defend.shift', creatureId: 'k', amount: 1 }, player('k'))).toBe('invalid');
    t.do({ type: 'turn.end', creatureId: 'k' }, [], player('k'));
    expect(t.c('h').ac).toBe(18);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Its next turn: the AC is back. */
    expect(t.c('h').ac).toBe(16);
    r = t.do({ type: 'attack', attackerId: 'h', targetId: 'g', attackId: 'longsword' }, [10, 4], h);
    expect(ev(r, 'attack.rolled')).toMatchObject({ toHit: 8 });
  });
});
