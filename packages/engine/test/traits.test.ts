import { describe, expect, it } from 'vitest';
import { monster, monsterInit, weapon, weaponAttack, type Attack, type CreatureTraits } from '../src';
import { CLERIC, ev, player, sq, Table, WIZARD } from './helpers';

/* Features that once said "with the GM" and now run in the engine. */

const ana = player('ana');
const wiz = player('wiz');
const cleric = player('cleric');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const abilities = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
const sword = (over: Partial<Attack> = {}): Attack => ({
  ...weaponAttack(weapon('longsword')!, { abilities, profBonus: 2, proficient: true }),
  ...over,
});
const traits = (t: CreatureTraits) => ({ sheet: { traits: t } });
const SNEAK = { id: 'sneak-attack', name: 'Sneak Attack', dice: '1d6', oncePerTurn: true, when: 'advantage-or-ally' as const };

describe('weapon riders', () => {
  it('Savage Attacks: one more weapon die on a critical hit', () => {
    const t = new Table();
    t.hero('ana', 2, 1, { attacks: [sword({ critExtraDice: 1 })] });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 10]);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [20, 3, 4, 5], ana);
    expect(ev(r, 'damage.dealt').parts[0]).toMatchObject({ rolls: [3, 4, 5], raw: 3 + 4 + 5 + 3 });
  });

  it('Great Weapon Fighting: a 1 or 2 on the damage die is rolled again', () => {
    const t = new Table();
    t.hero('ana', 2, 1, { attacks: [sword({ rerollBelow: 2 })] });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 10]);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 2, 6], ana);
    expect(ev(r, 'damage.dealt').total).toBe(6 + 3);
  });

  it('Sneak Attack: needs an ally beside the target (or advantage), and lands once a turn', () => {
    const alone = new Table();
    alone.hero('ana', 2, 1, { attacks: [sword({ conditional: [SNEAK] })] });
    alone.monster(mob('goblin', 'g', 40), 3, 1);
    alone.start([15, 10]);
    const a = alone.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 4], ana);
    expect(ev(a, 'damage.dealt').parts).toHaveLength(1);

    const t = new Table();
    t.hero('ana', 2, 1, { attacks: [sword({ conditional: [SNEAK] })] });
    t.hero('bo', 4, 1);
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 1, 10]);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 4, 6], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ extras: ['sneak-attack'] });
    expect(ev(r, 'damage.dealt').parts.map((p) => [p.type, p.raw])).toEqual([
      ['slashing', 7],
      ['slashing', 6],
    ]);
    expect(t.w.scene.combat!.turns.ana!.usedOnce).toEqual(['sneak-attack']);
  });

  it('Colossus Slayer: only against a wounded target', () => {
    const t = new Table();
    const slayer = { id: 'colossus-slayer', name: 'Colossus Slayer', dice: '1d8', oncePerTurn: true, when: 'wounded' as const };
    t.hero('ana', 2, 1, { attacks: [sword({ conditional: [slayer] })] });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 10]);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 4], ana);
    expect(ev(r, 'damage.dealt').parts).toHaveLength(1);
  });

  it('Lucky: a natural 1 is rolled again', () => {
    const t = new Table();
    t.hero('ana', 2, 1, traits({ lucky: true }));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 10]);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [1, 17, 4], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ roll: { rolls: [1, 17], natural: 17, lucky: true }, outcome: 'hit' });
  });

  it("Dark One's Blessing: temporary hit points for dropping a foe", () => {
    const t = new Table();
    t.hero('ana', 2, 1, traits({ tempHpOnKill: 5 }));
    t.monster(mob('goblin', 'g', 3), 3, 1);
    t.start([15, 10]);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 4], ana);
    expect(ev(r, 'tempHp.gained')).toMatchObject({ targetId: 'ana', before: 0, after: 5 });
    expect(t.c('ana').tempHp).toBe(5);
  });
});

describe('saving throws', () => {
  /* A mage's fireball: 8d6 = 24, DC 14 Dexterity; Ana has Dex +1. */
  function fireball(o: Parameters<Table['hero']>[3], d20s: number[]) {
    const t = new Table();
    t.hero('ana', 1, 1, o);
    t.monster(mob('mage', 'mage'), 8, 1);
    t.start([1, 20]);
    const r = t.do({ type: 'cast', casterId: 'mage', spellId: 'fireball', point: sq(1, 1) }, [3, 3, 3, 3, 3, 3, 3, 3, ...d20s]);
    return { t, r };
  }

  it('Danger Sense: advantage on Dexterity saves, unless blinded', () => {
    const { r } = fireball(traits({ saveAdvantage: [{ abilities: ['dex'], unlessBlinded: true, source: 'Danger Sense' }] }), [2, 18]);
    expect(ev(r, 'save.rolled')).toMatchObject({ roll: { mode: 'advantage', natural: 18 }, success: true });
    const blind = fireball({ conditions: ['blinded'], ...traits({ saveAdvantage: [{ abilities: ['dex'], unlessBlinded: true, source: 'x' }] }) }, [2]);
    expect(ev(blind.r, 'save.rolled')).toMatchObject({ roll: { natural: 2 }, success: false });
  });

  it('Gnome Cunning: advantage on saves against magic', () => {
    const { r } = fireball(traits({ saveAdvantage: [{ vs: 'magic', source: 'Gnome Cunning' }] }), [2, 18]);
    expect(ev(r, 'save.rolled')).toMatchObject({ roll: { mode: 'advantage' }, success: true });
  });

  it('Evasion: no damage on a success, half on a failure', () => {
    const ok = fireball(traits({ evasion: true }), [18]);
    expect(ok.t.c('ana').hp).toBe(20);
    const bad = fireball(traits({ evasion: true }), [2]);
    expect(bad.t.c('ana').hp).toBe(20 - 12);
  });

  it('immunity to a condition: a wolf cannot knock down what will not fall', () => {
    const t = new Table();
    t.hero('ana', 2, 1, { sheet: { conditionImmune: ['prone'] } });
    t.monster(mob('wolf', 'w'), 3, 1);
    t.start([1, 20]);
    t.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 2, 2]);
    expect(t.c('ana').conditions).toEqual([]);
  });
});

describe('spells', () => {
  it('Empowered Evocation: the modifier is added to an evocation', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD, ...traits({ spellDamage: [{ school: 'evocation', bonus: 3, source: 'Empowered Evocation' }] }) });
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.start([15, 10]);
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g'] }, [14, 6, 7], wiz);
    expect(ev(r, 'damage.dealt').total).toBe(6 + 7 + 3);
  });

  it('Disciple of Life: healing spells heal 2 + the slot level more', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC, ...traits({ healBonus: 2 }) });
    t.hero('ana', 2, 1, { hp: 5 });
    const r = t.do({ type: 'cast', casterId: 'cleric', spellId: 'cure-wounds', targets: ['ana'] }, [6], cleric);
    /* Wis 10: 1d8 + 0, then 2 + slot 1. */
    expect(ev(r, 'hp.healed')).toMatchObject({ amount: 6 + 3 });
  });

  it('Cure Wounds reaches a dying ally next to the caster, and not one across the room', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.hero('ana', 2, 1, { hp: 0, conditions: ['unconscious', 'prone'] });
    t.hero('bo', 8, 1, { hp: 3 });
    expect(t.refuse({ type: 'cast', casterId: 'cleric', spellId: 'cure-wounds', targets: ['bo'] }, cleric)).toBe('out_of_range');
    const r = t.do({ type: 'cast', casterId: 'cleric', spellId: 'cure-wounds', targets: ['ana'] }, [4], cleric);
    expect(ev(r, 'hp.healed')).toMatchObject({ amount: 4 });
    expect(t.c('ana').hp).toBe(4);
    expect(t.c('ana').conditions).not.toContain('unconscious');
  });

  it('Fey Ancestry: magic cannot put them to sleep', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.hero('ana', 5, 1, { hp: 3, ...traits({ noMagicSleep: true }) });
    t.monster(mob('goblin', 'g'), 6, 1);
    t.start([15, 1, 10]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'sleep', point: sq(5, 1) }, [1, 1, 1, 1, 1], wiz);
    expect(t.c('ana').effects).toEqual([]);
  });
});
