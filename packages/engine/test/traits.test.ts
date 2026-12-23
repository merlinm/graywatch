import { describe, expect, it } from 'vitest';
import {
  applyCharacter,
  attackContext,
  monster,
  monsterInit,
  movementBudget,
  replayScene,
  saveContext,
  weapon,
  weaponAttack,
  type Attack,
  type CharacterEvent,
  type CreatureTraits,
  type Metamagic,
  type SceneLogEvent,
  logLine,
} from '../src';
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
    expect(ev(r, 'attack.rolled')).toMatchObject({ extras: ['sneak-attack'], why: { 'sneak-attack': { by: 'ally', allyId: 'bo' } } });
    const rolled = ev(r, 'attack.rolled');
    expect(logLine({ type: rolled.type, payload: rolled } as never, { name: (id) => id, who: () => '', exactHp: () => true })).toContain(
      'with Sneak Attack (bo is beside the target)',
    );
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

  it('Dust to Dust: only against a target below half its hit points', () => {
    const dust = { id: 'dust-to-dust', name: 'Dust to Dust', dice: '1d8', type: 'force' as const, when: 'bloodied' as const };
    for (const [hp, parts] of [
      [20, 1],
      [19, 2],
    ] as const) {
      const t = new Table();
      t.hero('ana', 2, 1, { attacks: [sword({ conditional: [dust] })] });
      t.monster(mob('goblin', 'g', 40), 3, 1);
      t.do({ type: 'gm.set', targetId: 'g', set: { hp } });
      t.start([15, 10]);
      const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, parts === 2 ? [15, 4, 5] : [15, 4], ana);
      expect(ev(r, 'damage.dealt').parts).toHaveLength(parts);
    }
  });

  it('Lucky: a natural 1 is rolled again', () => {
    const t = new Table();
    t.hero('ana', 2, 1, traits({ lucky: true }));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 10]);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [1, 17, 4], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ roll: { rolls: [1, 17], natural: 17, lucky: true }, outcome: 'hit' });
  });

  it('Pack Tactics: advantage while an ally stands next to the foe', () => {
    const t = new Table();
    t.hero('ana', 2, 1, traits({ packTactics: true }));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 10]);
    const alone = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [12, 4], ana);
    expect(ev(alone, 'attack.rolled').advantage).not.toContain('pack tactics');

    const u = new Table();
    u.hero('ana', 2, 1, traits({ packTactics: true }));
    u.hero('bob', 4, 1, {});
    u.monster(mob('goblin', 'g', 40), 3, 1);
    u.start([15, 10, 5]);
    const pack = u.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [3, 12, 4], ana);
    expect(ev(pack, 'attack.rolled')).toMatchObject({ advantage: ['pack tactics'], roll: { natural: 12 } });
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

  it('Indomitable: a failed save is rolled again and the new roll stands, a use spent; not when switched off', () => {
    const firm = traits({ indomitable: { featureId: 'indomitable', name: 'Indomitable', uses: 1 } });
    const { r } = fireball(firm, [2, 18]);
    expect(ev(r, 'save.rolled')).toMatchObject({ roll: { natural: 18 }, success: true, rerolled: { name: 'Indomitable', roll: { natural: 2 } } });
    expect(ev(r, 'uses.spent')).toMatchObject({ targetId: 'ana', featureId: 'indomitable', used: 1 });
    const off = fireball({ ...firm, reactionOrders: { indomitable: 'never' } }, [2]);
    expect(ev(off.r, 'save.rolled')).toMatchObject({ roll: { natural: 2 }, success: false });
    expect(ev(off.r, 'save.rolled')).not.toHaveProperty('rerolled');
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

  it("an uploaded class's spell dice: added once a cast, of the spell's first type", () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD, ...traits({ spellDamage: [{ types: ['fire'], bonus: 0, dice: '1d6', source: 'Sear' }] }) });
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.start([15, 10]);
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g'] }, [14, 6, 7, 4], wiz);
    expect(ev(r, 'damage.dealt').total).toBe(6 + 7 + 4);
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

/** Every stream replays from its own events to exactly what the table holds. */
function replays(t: Table) {
  const sceneEvents = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
  expect(replayScene(t.w.scene.id, sceneEvents)).toEqual(t.w.scene);
  for (const id of Object.keys(t.initial)) {
    const evs = t.log.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
    expect(evs.reduce((s, e) => applyCharacter(s, e), t.initial[id]!)).toEqual(t.w.characters[id]);
  }
}

describe('Kengo Disciple', () => {
  const kai = player('kai');
  const KI = { id: 'ki', name: 'Ki', summary: 'ki', automated: false, uses: { max: 3, per: 'short' as const }, source: 'test' };
  const blade = { ...weaponAttack(weapon('shortsword')!, { abilities, profBonus: 2, proficient: true }), monk: true };
  const bow = weaponAttack(weapon('shortbow')!, { abilities, profBonus: 2, proficient: true });
  const kengo = (ki = 3) => ({
    attacks: [blade, bow],
    sheet: {
      traits: { kengo: { followThrough: true, bracingShot: { toHit: 2, damage: 5 }, whirlwind: true } },
      features: [{ ...KI, uses: { max: ki, per: 'short' as const } }],
    },
  });

  it('Follow-Through: its attacks spent, 1 ki for one more at someone new, once a turn', () => {
    const t = new Table();
    t.hero('kai', 2, 1, kengo());
    t.monster(mob('goblin', 'g1', 40), 3, 1);
    t.monster(mob('goblin', 'g2', 40), 3, 2);
    t.start([20, 1, 1]);
    /* Not before its attacks are made. */
    expect(t.refuse({ type: 'attack', attackerId: 'kai', targetId: 'g2', attackId: 'shortsword', followThrough: true }, kai)).toBe('invalid');
    t.do({ type: 'attack', attackerId: 'kai', targetId: 'g1', attackId: 'shortsword' }, [15, 1], kai);
    expect(t.refuse({ type: 'attack', attackerId: 'kai', targetId: 'g2', attackId: 'shortsword' }, kai)).toBe('no_attacks_left');
    /* Someone new, not the same goblin again. */
    expect(t.refuse({ type: 'attack', attackerId: 'kai', targetId: 'g1', attackId: 'shortsword', followThrough: true }, kai)).toBe('invalid');
    const r = t.do({ type: 'attack', attackerId: 'kai', targetId: 'g2', attackId: 'shortsword', followThrough: true }, [15, 1], kai);
    expect(ev(r, 'attack.rolled')).toMatchObject({ followThrough: true, targetId: 'g2' });
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'ki', used: 1 });
    expect(t.c('kai').usesSpent?.ki).toBe(1);
    expect(t.w.characters['kai']!.live!.usesSpent?.ki).toBe(1);
    expect(t.refuse({ type: 'attack', attackerId: 'kai', targetId: 'g2', attackId: 'shortsword', followThrough: true }, kai)).toBe('no_attacks_left');
    replays(t);
  });

  it('Follow-Through needs ki', () => {
    const t = new Table();
    t.hero('kai', 2, 1, kengo(0));
    t.monster(mob('goblin', 'g1', 40), 3, 1);
    t.monster(mob('goblin', 'g2', 40), 3, 2);
    t.start([20, 1, 1]);
    t.do({ type: 'attack', attackerId: 'kai', targetId: 'g1', attackId: 'shortsword' }, [15, 1], kai);
    expect(t.refuse({ type: 'attack', attackerId: 'kai', targetId: 'g2', attackId: 'shortsword', followThrough: true }, kai)).toBe('no_ki');
  });

  it('Bracing Shot: no moving this turn, but +2 to hit and +5 damage with ranged weapons', () => {
    const t = new Table();
    t.hero('kai', 1, 1, kengo());
    t.monster(mob('goblin', 'g', 40), 6, 1);
    expect(t.refuse({ type: 'brace', creatureId: 'kai' }, kai)).toBe('wrong_mode');
    t.start([20, 1]);
    t.do({ type: 'brace', creatureId: 'kai' }, [], kai);
    expect(movementBudget(t.c('kai'))).toBe(0);
    expect(t.refuse({ type: 'move', creatureId: 'kai', path: [sq(2, 1)] }, kai)).toBeTruthy();
    /* 10 + 3 + 2 = 15 hits AC 15; 1d6 (1) + 1 + 5. */
    const r = t.do({ type: 'attack', attackerId: 'kai', targetId: 'g', attackId: 'shortbow' }, [10, 1], kai);
    expect(ev(r, 'attack.rolled')).toMatchObject({ braced: true, toHit: 5, outcome: 'hit' });
    expect(ev(r, 'damage.dealt').total).toBe(7);
    t.do({ type: 'turn.end', creatureId: 'kai' }, [], kai);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* A new turn: movement back; and once moved, no bracing. */
    expect(movementBudget(t.c('kai'))).toBe(30);
    t.do({ type: 'move', creatureId: 'kai', path: [sq(2, 1)] }, [], kai);
    expect(t.refuse({ type: 'brace', creatureId: 'kai' }, kai)).toBe('invalid');
    replays(t);
  });

  it('Whirlwind: the action and 1 ki, two attacks on every enemy within reach; friends and the far-off are spared', () => {
    const t = new Table();
    t.hero('kai', 2, 2, kengo(1));
    t.hero('ana', 1, 2);
    t.monster(mob('goblin', 'g1', 40), 1, 1);
    t.monster(mob('goblin', 'g2', 40), 3, 2);
    t.monster(mob('goblin', 'g3', 40), 2, 3);
    t.monster(mob('goblin', 'far', 40), 6, 2);
    t.start([20, 1, 1, 1, 1, 1]);
    expect(t.refuse({ type: 'whirlwind', creatureId: 'kai', attackId: 'shortbow' }, kai)).toBe('invalid');
    /* Six attacks: the first hits (15, 1 damage), the rest miss. */
    const r = t.do({ type: 'whirlwind', creatureId: 'kai', attackId: 'shortsword' }, [15, 1, 1, 1, 1, 1, 1], kai);
    expect(ev(r, 'whirlwind.started')).toMatchObject({ targets: ['g1', 'g2', 'g3'] });
    const rolled = r.filter((e) => e.event.type === 'attack.rolled').map((e) => (e.event as { targetId: string }).targetId);
    expect(rolled).toEqual(['g1', 'g1', 'g2', 'g2', 'g3', 'g3']);
    expect(t.c('g1').hp).toBe(36);
    expect(t.c('kai').usesSpent?.ki).toBe(1);
    expect(t.refuse({ type: 'attack', attackerId: 'kai', targetId: 'g1', attackId: 'shortsword' }, kai)).toBe('no_action');
    replays(t);
  });

  it('Whirlwind needs ki left', () => {
    const t = new Table();
    t.hero('kai', 2, 2, kengo(0));
    t.monster(mob('goblin', 'g1', 40), 3, 2);
    t.start([20, 1]);
    expect(t.refuse({ type: 'whirlwind', creatureId: 'kai', attackId: 'shortsword' }, kai)).toBe('no_ki');
  });
});

describe('two-weapon fighting', () => {
  const light = (id: string) => weaponAttack(weapon(id)!, { abilities, profBonus: 2, proficient: true });
  const twin = (fullDamage = false) => ({
    attacks: [light('shortsword'), light('dagger')],
    sheet: { traits: { offHand: { attackId: 'dagger', ...(fullDamage ? { fullDamage } : {}) } } },
  });

  it('the off hand strikes as a bonus action after the Attack action, without its ability bonus to damage', () => {
    const t = new Table();
    t.hero('ana', 2, 1, twin());
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 10]);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'dagger', offHand: true }, ana)).toBe('invalid');
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortsword' }, [15, 4], ana);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'dagger', offHand: true }, [15, 2], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ attackId: 'dagger', offHand: true });
    expect(ev(r, 'damage.dealt').total).toBe(2);
    expect(t.c('ana').turn).toMatchObject({ bonusUsed: true, attacksMade: 1 });
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'dagger', offHand: true }, ana)).toBe('no_action');
    replays(t);
  });

  it('the Two-Weapon Fighting style keeps the ability bonus', () => {
    const t = new Table();
    t.hero('ana', 2, 1, twin(true));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([15, 10]);
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortsword' }, [15, 4], ana);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'dagger', offHand: true }, [15, 2], ana);
    expect(ev(r, 'damage.dealt').total).toBe(2 + 3);
    replays(t);
  });
});

describe('Crossbow Mechanic', () => {
  const xbow = weaponAttack(weapon('hand-crossbow')!, { abilities, profBonus: 2, proficient: true });
  const pair = { attacks: [{ ...xbow, doubleLoad: true }], sheet: { traits: { offHand: { attackId: xbow.id } } } };

  it('each crossbow fires two bolts once a fight (-2 to hit, its dice again), then one until an action reloads them', () => {
    const t = new Table();
    t.hero('ana', 2, 1, pair);
    t.monster(mob('goblin', 'g', 60), 6, 1);
    t.start([15, 10]);
    expect(t.refuse({ type: 'action', creatureId: 'ana', action: 'reload' }, ana)).toBe('invalid');
    /* Both bolts: d20 15, damage 1d6 4 + 1d6 3 (+1 Dex). */
    let r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: xbow.id }, [15, 4, 3], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ toHit: xbow.toHit - 2, doubleLoaded: xbow.id });
    expect(ev(r, 'damage.dealt').total).toBe(4 + 3 + 1);
    /* The off hand's crossbow holds its own two. */
    r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: xbow.id, offHand: true }, [15, 2, 5], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ offHand: true, doubleLoaded: `${xbow.id}:off` });
    expect(ev(r, 'damage.dealt').total).toBe(2 + 5);
    expect(t.w.scene.combat!.singleLoaded).toEqual({ ana: [xbow.id, `${xbow.id}:off`] });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* One bolt now. */
    r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: xbow.id }, [15, 4], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ toHit: xbow.toHit });
    expect(ev(r, 'attack.rolled').doubleLoaded).toBeUndefined();
    expect(t.refuse({ type: 'action', creatureId: 'ana', action: 'reload' }, ana)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'action', creatureId: 'ana', action: 'reload' }, [], ana);
    expect(t.w.scene.combat!.singleLoaded?.ana).toBeUndefined();
    expect(t.c('ana').turn.actionUsed).toBe(true);
    replays(t);
  });
});

describe('Fate Domain', () => {
  const fate = player('fate');
  const HALL = ['#########################', '#.......................#', '#.......................#', '#########################'];
  const CD = { id: 'channel-divinity', name: 'Channel Divinity', summary: 'cd', automated: false, uses: { max: 1, per: 'short' as const }, source: 'test' };
  const keeper = {
    sheet: {
      traits: { timeless: true, bonusDash: true, timeFlux: { dc: 15, rangeFt: 60 } },
      conditionImmune: ['paralyzed' as const],
      features: [CD],
    },
  };

  it('Control Time: a Dash as a bonus action, on top of the action', () => {
    const t = new Table({ rows: HALL });
    t.hero('fate', 1, 1, keeper);
    t.monster(mob('goblin', 'g'), 20, 1);
    t.start([20, 1]);
    t.do({ type: 'action', creatureId: 'fate', action: 'dash', bonus: true }, [], fate);
    expect(t.c('fate').turn).toMatchObject({ bonusUsed: true, actionUsed: false });
    expect(movementBudget(t.c('fate'))).toBe(60);
    expect(t.refuse({ type: 'action', creatureId: 'fate', action: 'dash', bonus: true }, fate)).toBe('no_action');
    t.do({ type: 'action', creatureId: 'fate', action: 'dash' }, [], fate);
    expect(movementBudget(t.c('fate'))).toBe(90);
    /* Not for those without it, nor for Dodge. */
    expect(t.refuse({ type: 'action', creatureId: 'fate', action: 'dodge', bonus: true }, fate)).toBe('invalid');
    replays(t);
  });

  it('Cunning Action: Dash or Disengage as a bonus action, beside the action', () => {
    const t = new Table({ rows: HALL });
    t.hero('fate', 1, 1, { sheet: { traits: { bonusDash: true, bonusDisengage: true } } });
    t.monster(mob('goblin', 'g'), 2, 1);
    t.start([20, 1]);
    t.do({ type: 'action', creatureId: 'fate', action: 'disengage', bonus: true }, [], fate);
    expect(t.c('fate').turn).toMatchObject({ bonusUsed: true, disengaged: true, actionUsed: false });
    expect(t.refuse({ type: 'action', creatureId: 'fate', action: 'dash', bonus: true }, fate)).toBe('no_action');
    t.do({ type: 'action', creatureId: 'fate', action: 'dash' }, [], fate);
    expect(t.c('fate').turn).toMatchObject({ actionUsed: true, dashed: true });
    replays(t);
  });

  it('Cunning Action (house rule): Dash and Disengage cost nothing, once a turn each', () => {
    const t = new Table({ rows: HALL });
    t.hero('fate', 1, 1, { sheet: { traits: { cunning: true } } });
    t.monster(mob('goblin', 'g'), 2, 1);
    t.start([20, 1]);
    t.do({ type: 'action', creatureId: 'fate', action: 'disengage', bonus: true }, [], fate);
    t.do({ type: 'action', creatureId: 'fate', action: 'dash', bonus: true }, [], fate);
    expect(t.c('fate').turn).toMatchObject({ bonusUsed: false, actionUsed: false, disengaged: true, bonusDashed: true });
    expect(t.refuse({ type: 'action', creatureId: 'fate', action: 'dash', bonus: true }, fate)).toBe('invalid');
    /* The action's own Dash still stacks on it. */
    t.do({ type: 'action', creatureId: 'fate', action: 'dash' }, [], fate);
    expect(t.c('fate').turn).toMatchObject({ actionUsed: true, dashed: true, bonusUsed: false });
    replays(t);
  });

  it('Fast Hands (house rule): the bonus action back once it is spent, once a turn', () => {
    const t = new Table({ rows: HALL });
    t.hero('fate', 1, 1, { sheet: { traits: { fastHands: true, bonusDash: true } } });
    t.monster(mob('goblin', 'g'), 2, 1);
    t.start([20, 1]);
    expect(t.refuse({ type: 'fast.hands', creatureId: 'fate' }, fate)).toBe('invalid');
    t.do({ type: 'action', creatureId: 'fate', action: 'dash', bonus: true }, [], fate);
    t.do({ type: 'fast.hands', creatureId: 'fate' }, [], fate);
    expect(t.c('fate').turn).toMatchObject({ bonusUsed: false, fastHanded: true, bonusDashed: true });
    t.do({ type: 'action', creatureId: 'fate', action: 'dodge' }, [], fate);
    expect(t.refuse({ type: 'fast.hands', creatureId: 'fate' }, fate)).toBe('invalid');
    replays(t);
  });

  it('Action Surge: once the action is spent, it comes back with its attacks; once a turn, a use each', () => {
    const t = new Table({ rows: HALL });
    t.hero('ana', 2, 1, { attacks: [sword()], sheet: { traits: { actionSurge: { featureId: 'action-surge', name: 'Action Surge', uses: 1 } } } });
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    /* Not before the action is spent. */
    expect(t.refuse({ type: 'action.surge', creatureId: 'ana' }, ana)).toBe('invalid');
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 4], ana);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, ana)).toBe('no_attacks_left');
    const r = t.do({ type: 'action.surge', creatureId: 'ana' }, [], ana);
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'action-surge', used: 1 });
    expect(t.c('ana').turn).toMatchObject({ actionUsed: false, attacksMade: 0, surged: true });
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 4], ana);
    /* Once a turn. */
    expect(t.refuse({ type: 'action.surge', creatureId: 'ana' }, ana)).toBe('invalid');
    /* Its one use is gone until a rest. */
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'action', creatureId: 'ana', action: 'dodge' }, [], ana);
    expect(t.refuse({ type: 'action.surge', creatureId: 'ana' }, ana)).toBe('invalid');
    replays(t);
  });

  it('Second Wind: a bonus action for 1d10 + fighter level, a use a rest; out of a fight, any time', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.hero('ana', 2, 1, { attacks: [sword()], sheet: { traits: { secondWind: { uses: 1, level: 3 } } } });
    t.start([15, 5]);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: t.c('g').attacks[0]!.id }, [18, 6]);
    t.do({ type: 'turn.end', creatureId: 'g' });
    const hp = t.c('ana').hp;
    expect(hp).toBeLessThan(t.c('ana').maxHp);
    const r = t.do({ type: 'second.wind', creatureId: 'ana' }, [6], ana);
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'second-wind', used: 1 });
    expect(ev(r, 'hp.healed')).toMatchObject({ amount: 9 });
    expect(t.c('ana').hp).toBe(Math.min(t.c('ana').maxHp, hp + 9));
    expect(t.c('ana').turn).toMatchObject({ bonusUsed: true, actionUsed: false });
    /* Its one use is gone until a rest. */
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.refuse({ type: 'second.wind', creatureId: 'ana' }, ana)).toBe('invalid');
    replays(t);
  });

  it('Control Time: Slow takes no hold', () => {
    const caster = { ...WIZARD, spells: ['srd51:spell:slow', 'srd51:spell:hold-person'], slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0] };
    const t = new Table({ rows: HALL });
    t.hero('fate', 1, 1, keeper);
    t.hero('ana', 2, 1);
    t.hero('wiz', 6, 1, { spellcasting: caster }, { side: 'foe' });
    t.start([1, 2, 20]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'slow', targets: ['fate', 'ana'] }, [1, 1], wiz);
    expect(t.c('ana').slowed).toBe(true);
    expect(t.c('fate').slowed).toBe(false);
    expect(t.c('fate').effects).toEqual([]);
  });

  it('Time Flux: foes within 60 ft save or are slowed, allies are hasted, for a round; once a rest', () => {
    const t = new Table({ rows: HALL });
    t.hero('fate', 1, 1, keeper);
    t.hero('ana', 3, 1);
    t.monster(mob('goblin', 'g1', 40), 8, 1);
    t.monster(mob('goblin', 'g2', 40), 9, 2);
    t.monster(mob('goblin', 'g3', 40), 20, 1); /* 95 ft off */
    t.start([20, 15, 10, 5, 1]);
    /* g1 fails (2), g2 saves (19). */
    const r = t.do({ type: 'timeflux', creatureId: 'fate' }, [2, 19], fate);
    expect(ev(r, 'timeflux.started')).toMatchObject({ foes: ['g1', 'g2'], allies: ['fate', 'ana'] });
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'channel-divinity', used: 1 });
    expect(t.c('fate').turn.actionUsed).toBe(true);
    expect(t.c('fate').hasted).toBe(true);
    expect(t.c('ana').hasted).toBe(true);
    expect(t.c('g1').slowed).toBe(true);
    expect(t.c('g2').slowed).toBe(false);
    expect(t.c('g3').slowed).toBe(false);
    /* It wears off as each ends its next turn, with no lethargy after. */
    t.do({ type: 'turn.end', creatureId: 'fate' }, [], fate);
    expect(t.c('fate').hasted).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], player('ana'));
    expect(t.c('ana').hasted).toBe(false);
    expect(t.c('ana').lethargic).toBe(false);
    t.do({ type: 'turn.end', creatureId: 'g1' });
    expect(t.c('g1').slowed).toBe(false);
    t.do({ type: 'turn.end', creatureId: 'g2' });
    t.do({ type: 'turn.end', creatureId: 'g3' });
    expect(t.c('fate').hasted).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'fate' }, [], fate);
    expect(t.c('fate').hasted).toBe(false);
    /* Its one use is spent. */
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], player('ana'));
    for (const g of ['g1', 'g2', 'g3']) t.do({ type: 'turn.end', creatureId: g });
    expect(t.refuse({ type: 'timeflux', creatureId: 'fate' }, fate)).toBe('invalid');
    replays(t);
  });
});

describe('automatic reactions (switched on or off by standing order)', () => {
  it('Uncanny Dodge halves a hit, for the reaction; off, it does not', () => {
    const t = new Table();
    t.monster(mob('goblin', 'g'), 2, 1);
    t.hero('ana', 1, 1, traits({ uncannyDodge: true }));
    t.start([15, 5]);
    const g = t.c('g').attacks[0]!.id;
    const ev1 = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: g }, [18, 6]);
    const dealt = ev(ev1, 'damage.dealt');
    expect(ev(ev1, 'reaction.used')).toMatchObject({ creatureId: 'ana', name: 'Uncanny Dodge' });
    expect(dealt.parts[0]!.raw).toBe(Math.floor((6 + dealt.parts[0]!.bonus) / 2));
    expect(t.c('ana').turn.reactionUsed).toBe(true);
    /* Switched off: the whole hit lands, and the reaction stays free. */
    const u = new Table();
    u.monster(mob('goblin', 'g'), 2, 1);
    u.hero('ana', 1, 1, { ...traits({ uncannyDodge: true }), reactionOrders: { 'uncanny-dodge': 'never' } });
    u.start([15, 5]);
    const ev2 = u.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: g }, [18, 6]);
    expect(ev2.some((e) => e.event.type === 'reaction.used')).toBe(false);
    expect(u.c('ana').turn.reactionUsed).toBe(false);
  });

  it('a guard steps in for the ally it picked, for its reaction, when that ally is within 5 ft', () => {
    const bo = player('bo');
    const guard = traits({ guard: { name: 'Protection', near: 'target' } });
    const t = new Table();
    t.monster(mob('goblin', 'g'), 3, 1);
    t.hero('ana', 2, 1);
    t.hero('bo', 2, 2, guard);
    t.start([15, 10, 5]);
    const g = t.c('g').attacks[0]!.id;
    const hit = { type: 'attack', attackerId: 'g', targetId: 'ana', attackId: g } as const;
    /* Not a foe, itself, or by someone else's say. */
    expect(t.refuse({ type: 'guard.set', creatureId: 'bo', allyId: 'g' }, bo)).toBe('invalid');
    expect(t.refuse({ type: 'guard.set', creatureId: 'bo', allyId: 'bo' }, bo)).toBe('invalid');
    expect(t.refuse({ type: 'guard.set', creatureId: 'bo', allyId: null }, bo)).toBe('invalid');
    expect(t.refuse({ type: 'guard.set', creatureId: 'bo', allyId: 'ana' }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'guard.set', creatureId: 'ana', allyId: 'bo' }, ana)).toBe('invalid');
    /* Picked on another's turn: free, and nothing is spent until it steps in. */
    t.do({ type: 'guard.set', creatureId: 'bo', allyId: 'ana' }, [], bo);
    expect(t.c('bo').turn.reactionUsed).toBe(false);
    expect(t.c('bo').guarding).toMatchObject({ id: 'ana', near: true });
    expect(t.c('ana').guardedBy).toEqual([{ id: 'bo', name: 'Protection', near: true }]);
    const evs = t.do(hit, [3, 2]);
    expect(ev(evs, 'attack.rolled').disadvantage).toContain("bo's Protection");
    expect(t.c('bo').turn.reactionUsed).toBe(true);
    const step = evs.find((e) => e.event.type === 'reaction.used')!;
    const names = { name: (id: string) => id, who: () => 'x', exactHp: () => true } as never;
    expect(logLine({ type: 'reaction.used', payload: step.event } as never, names)).toBe('bo steps in for ana (Protection, reaction)');
    /* Still its ward afterwards; stood down, no one's. */
    expect(t.c('bo').guarding?.id).toBe('ana');
    t.do({ type: 'guard.set', creatureId: 'bo', allyId: null }, [], bo);
    expect(t.c('ana').guardedBy).toBeUndefined();
  });

  it('a guard does nothing with no one picked, or its ally out of reach', () => {
    const guard = traits({ guard: { name: 'Protection', near: 'target' } });
    const attack = (x: number, y: number, pick: boolean) => {
      const t = new Table();
      t.monster(mob('goblin', 'g'), 3, 1);
      t.hero('ana', 2, 1);
      t.hero('bo', x, y, guard);
      t.start([15, 10, 5]);
      if (pick) t.do({ type: 'guard.set', creatureId: 'bo', allyId: 'ana' }, [], player('bo'));
      if (pick) expect(t.c('bo').guarding?.near).toBe(false);
      const g = t.c('g').attacks[0]!.id;
      expect(ev(t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: g }, [3]), 'attack.rolled').disadvantage).toEqual([]);
      expect(t.c('bo').turn.reactionUsed).toBe(false);
    };
    attack(2, 2, false);
    attack(4, 1, true);
  });
});

describe('Bardic Inspiration and Cutting Words', () => {
  const bard = player('bard');
  const INSPIRATION = {
    id: 'bardic-inspiration',
    name: 'Bardic Inspiration',
    summary: 's',
    automated: false,
    uses: { max: 2, per: 'long' as const },
    source: 'test',
  };
  const lore = (cut = true) => ({ sheet: { traits: { inspiration: { die: 'd6' }, ...(cut ? { cuttingWords: true } : {}) }, features: [INSPIRATION] } });

  it('a bonus action gives a die, spent on a miss it turns into a hit', () => {
    const t = new Table();
    t.hero('bard', 1, 1, lore(false));
    t.hero('ana', 2, 1, { attacks: [sword()] });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 15, 5]);
    expect(t.refuse({ type: 'inspire', casterId: 'bard', targetId: 'bard' }, bard)).toBe('invalid');
    t.do({ type: 'inspire', casterId: 'bard', targetId: 'ana' }, [], bard);
    expect(t.c('bard').turn.bonusUsed).toBe(true);
    expect(t.c('bard').usesSpent?.['bardic-inspiration']).toBe(1);
    expect(t.c('ana').effects[0]!.mods.inspired).toBe('d6');
    t.do({ type: 'turn.end', creatureId: 'bard' }, [], bard);
    /* 2 + 5 = 7 against AC 15: no d6 makes that up, so the die stays. */
    const a = ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [2], ana), 'attack.rolled');
    expect(a).toMatchObject({ outcome: 'miss', total: 7 });
    expect(a.inspired).toBeUndefined();
    expect(t.c('ana').effects).toHaveLength(1);
  });

  it('the die turns a missed attack into a hit and is gone', () => {
    const t = new Table();
    t.hero('bard', 1, 1, lore(false));
    t.hero('ana', 2, 1, { attacks: [sword()] });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 15, 5]);
    t.do({ type: 'inspire', casterId: 'bard', targetId: 'ana' }, [], bard);
    t.do({ type: 'turn.end', creatureId: 'bard' }, [], bard);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [8, 4, 5], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'hit', total: 8 + 5 + 4, inspired: { creatureId: 'bard', die: 'd6', roll: 4 } });
    expect(t.c('ana').effects).toEqual([]);
  });

  it('a failed save the die can turn round succeeds', () => {
    const t = new Table();
    t.hero('bard', 1, 1, lore(false));
    t.hero('ana', 2, 1);
    t.monster(mob('mage', 'mage'), 8, 1);
    t.do({ type: 'inspire', casterId: 'bard', targetId: 'ana' }, [], bard);
    t.start([1, 1, 20]);
    const r = t.do({ type: 'cast', casterId: 'mage', spellId: 'fireball', point: sq(2, 2) }, [3, 3, 3, 3, 3, 3, 3, 3, 20, 10, 6]);
    const saves = r.filter((e) => e.event.type === 'save.rolled').map((e) => e.event as Extract<SceneLogEvent, { type: 'save.rolled' }>);
    const s = saves.find((x) => x.targetId === 'ana')!;
    expect(s.inspired).toMatchObject({ creatureId: 'bard', roll: 6 });
    expect(s.success).toBe(true);
    expect(t.c('ana').effects).toEqual([]);
  });

  it("Cutting Words takes the bard's die off a hit it can turn into a miss, for the reaction; off, it does not", () => {
    const t = new Table();
    t.monster(mob('goblin', 'g'), 3, 1);
    t.hero('ana', 2, 1);
    t.hero('bard', 1, 3, lore());
    t.start([15, 10, 5]);
    const g = t.c('g').attacks[0]!.id;
    /* 13 + 4 = 17 against AC 16: a d6 can take that off. */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: g }, [13, 3]);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'miss', total: 14, cut: { creatureId: 'bard', die: 'd6', roll: 3 } });
    expect(ev(r, 'reaction.used')).toMatchObject({ creatureId: 'bard', name: 'Cutting Words', forId: 'ana' });
    expect(t.c('bard').turn.reactionUsed).toBe(true);
    expect(t.c('bard').usesSpent?.['bardic-inspiration']).toBe(1);

    const u = new Table();
    u.monster(mob('goblin', 'g'), 3, 1);
    u.hero('ana', 2, 1);
    u.hero('bard', 1, 3, { ...lore(), reactionOrders: { 'cutting-words': 'never' } });
    u.start([15, 10, 5]);
    expect(ev(u.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: g }, [13, 3]), 'attack.rolled').outcome).toBe('hit');
    expect(u.c('bard').turn.reactionUsed).toBe(false);
    /* A hit by more than the die could take off is left alone. */
    const v = new Table();
    v.monster(mob('goblin', 'g'), 3, 1);
    v.hero('ana', 2, 1);
    v.hero('bard', 1, 3, lore());
    v.start([15, 10, 5]);
    expect(ev(v.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: g }, [19, 3]), 'attack.rolled').cut).toBeUndefined();
  });
});

describe('College of Masks', () => {
  const bard = player('bard');
  const INSPIRATION = {
    id: 'bardic-inspiration',
    name: 'Bardic Inspiration',
    summary: 's',
    automated: false,
    uses: { max: 2, per: 'long' as const },
    source: 'test',
  };
  const masked = (dcBonus = 0, rally = 1) => ({ sheet: { traits: { inspiration: { die: 'd6' }, masks: { dcBonus, rally } }, features: [INSPIRATION] } });

  it('Mask of the Devil: foes in 30 ft save each turn or are frightened until their next; it spends a use and the action', () => {
    const t = new Table({ rows: ['#'.repeat(22), ...Array.from({ length: 4 }, () => `#${'.'.repeat(20)}#`), '#'.repeat(22)] });
    t.hero('bard', 1, 1, masked());
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.monster(mob('goblin', 'far', 40), 12, 1);
    t.start([20, 10, 5]);
    const r = t.do({ type: 'mask.don', creatureId: 'bard', mask: 'devil' }, [2], bard);
    expect(ev(r, 'save.rolled')).toMatchObject({ targetId: 'g', ability: 'wis', success: false });
    expect(t.c('g').conditions).toContain('frightened');
    expect(t.c('far').conditions).not.toContain('frightened');
    expect(t.c('bard').turn.actionUsed).toBe(true);
    expect(t.c('bard').usesSpent?.['bardic-inspiration']).toBe(1);
    expect(t.c('bard').concentration?.name).toBe('Mask of the Devil');
    /* The goblin's turn: the fear lapses, and it saves again (a 20 frees it). */
    t.do({ type: 'turn.end', creatureId: 'bard' }, [20], bard);
    expect(t.c('g').conditions).not.toContain('frightened');
  });

  it('Mask of the Jester: a failure leaves a foe prone and incapacitated; the mask ending frees it', () => {
    const t = new Table();
    t.hero('bard', 1, 1, masked(2));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 5]);
    const r = t.do({ type: 'mask.don', creatureId: 'bard', mask: 'jester' }, [12], bard);
    const b = t.c('bard');
    expect(ev(r, 'save.rolled').dc).toBe(8 + b.profBonus + Math.floor((b.abilities.cha - 10) / 2) + 2);
    expect(t.c('g').conditions).toEqual(expect.arrayContaining(['prone', 'incapacitated']));
    t.do({ type: 'effect.end', effectId: t.c('bard').concentration!.effectId });
    expect(t.c('g').conditions).not.toContain('incapacitated');
  });

  it('Mask of the Myrmidon: the bard and allies inside add 1d4 to attacks and more damage; foes do not', () => {
    const t = new Table();
    t.hero('bard', 1, 1, masked(2, 3));
    t.hero('ana', 2, 1, { attacks: [sword()] });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 15, 5]);
    t.do({ type: 'mask.don', creatureId: 'bard', mask: 'myrmidon' }, [], bard);
    expect(t.c('ana').rallied).toBe(3);
    expect(t.c('bard').attackDice).toHaveLength(1);
    expect(t.c('g').attackDice).toEqual([]);
    t.do({ type: 'turn.end', creatureId: 'bard' }, [], bard);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [10, 2, 4], ana);
    expect(ev(r, 'attack.rolled').total).toBe(10 + 5 + 2);
    expect(ev(r, 'damage.dealt').parts[0]).toMatchObject({ raw: 4 + 3 + 3 });
  });
});

describe('College of Song', () => {
  const bard = player('bard');
  const INSPIRATION = {
    id: 'bardic-inspiration',
    name: 'Bardic Inspiration',
    summary: 's',
    automated: false,
    uses: { max: 3, per: 'long' as const },
    source: 'test',
  };
  const singer = (max = 1, radiusFt = 30) => ({ sheet: { traits: { inspiration: { die: 'd6' }, verses: { radiusFt, max } }, features: [INSPIRATION] } });
  const FIELD = ['#'.repeat(22), ...Array.from({ length: 4 }, () => `#${'.'.repeat(20)}#`), '#'.repeat(22)];

  it('Verse of Valor: a bonus action and a use; allies within 30 ft ring 1d4 thunder on weapon hits, for 3 rounds', () => {
    const t = new Table({ rows: FIELD });
    t.hero('bard', 1, 1, singer());
    t.hero('ana', 2, 1, { attacks: [sword()] });
    t.hero('bo', 12, 1, { attacks: [sword()] });
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 15, 10, 5]);
    t.do({ type: 'verse.sing', creatureId: 'bard', verse: 'valor' }, [], bard);
    expect(t.c('bard').turn.bonusUsed).toBe(true);
    expect(t.c('bard').usesSpent?.['bardic-inspiration']).toBe(1);
    expect(t.c('bard').concentration).toBeNull();
    expect(t.c('ana').verses).toEqual(['valor']);
    expect(t.c('bo').verses).toBeUndefined();
    expect(t.c('g').verses).toBeUndefined();
    t.do({ type: 'turn.end', creatureId: 'bard' }, [], bard);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 4, 3], ana);
    expect(ev(r, 'damage.dealt').parts.map((p) => p.type)).toEqual(['slashing', 'thunder']);
    /* Three rounds on, as the bard's turn starts, it stops. */
    const toBard = () => {
      do t.do({ type: 'turn.end', creatureId: t.current! });
      while (t.current !== 'bard');
    };
    toBard();
    toBard();
    expect(t.c('ana').verses).toEqual(['valor']);
    toBard();
    expect(t.current).toBe('bard');
    expect(t.c('ana').verses).toBeUndefined();
  });

  it('Swiftness adds speed; Resolve gives temporary HP each turn and courage; one verse at a time, two with Encore', () => {
    const t = new Table({ rows: FIELD });
    t.hero('bard', 1, 1, singer());
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g', 80), 10, 1);
    t.do({ type: 'verse.sing', creatureId: 'bard', verse: 'swiftness' }, [], bard);
    expect(t.c('ana').speedFt).toBe(40);
    t.do({ type: 'verse.sing', creatureId: 'bard', verse: 'resolve' }, [], bard);
    expect(t.c('ana').verses).toEqual(['resolve']);
    expect(t.c('ana').speedFt).toBe(30);
    expect(t.c('ana').traits?.saveAdvantage?.some((x) => x.vs === 'frightened')).toBe(true);
    t.start([20, 15, 5]);
    expect(t.c('bard').tempHp).toBeGreaterThan(0);

    const u = new Table({ rows: FIELD });
    u.hero('bard', 1, 1, singer(2, 60));
    u.hero('ana', 11, 1);
    u.do({ type: 'verse.sing', creatureId: 'bard', verse: 'swiftness' }, [], bard);
    u.do({ type: 'verse.sing', creatureId: 'bard', verse: 'valor' }, [], bard);
    expect(u.c('ana').verses?.sort()).toEqual(['swiftness', 'valor']);
    u.do({ type: 'verse.sing', creatureId: 'bard', verse: 'resolve' }, [], bard);
    expect(u.c('ana').verses?.sort()).toEqual(['resolve', 'valor']);
  });

  it('a verse stops when the bard drops to 0 HP', () => {
    const t = new Table({ rows: FIELD });
    t.hero('bard', 1, 1, singer());
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g'), 1, 2);
    t.start([20, 15, 5]);
    t.do({ type: 'verse.sing', creatureId: 'bard', verse: 'valor' }, [], bard);
    t.do({ type: 'gm.set', targetId: 'bard', set: { hp: 1 } });
    t.do({ type: 'turn.end', creatureId: 'bard' }, [], bard);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'bard', attackId: t.c('g').attacks[0]!.id }, [18, 4]);
    expect(t.c('bard').hp).toBe(0);
    expect(t.c('ana').verses).toBeUndefined();
  });
});

describe('College of Dance', () => {
  const bard = player('bard');
  const INSPIRATION = {
    id: 'bardic-inspiration',
    name: 'Bardic Inspiration',
    summary: 's',
    automated: false,
    uses: { max: 4, per: 'long' as const },
    source: 'test',
  };
  const dancer = (armored = false) => ({
    attacks: [sword()],
    sheet: { traits: { inspiration: { die: 'd6' }, dances: { armored } }, features: [INSPIRATION] },
  });
  const FIELD = ['#'.repeat(22), ...Array.from({ length: 6 }, () => `#${'.'.repeat(20)}#`), '#'.repeat(22)];

  it('Ballet of the Warrior: no opportunity attacks, and a free strike at each enemy as it comes into reach', () => {
    const t = new Table({ rows: FIELD });
    t.hero('bard', 1, 1, dancer());
    t.monster(mob('goblin', 'a', 40), 2, 1);
    t.monster(mob('goblin', 'b', 40), 5, 3);
    t.start([20, 5, 4]);
    expect(t.refuse({ type: 'dance', creatureId: 'bard', dance: 'ballet' }, { ...bard, userId: 'nobody' })).toBe('forbidden');
    /* Dancing strikes the goblin already beside it (d20 15, damage 4). */
    const r = t.do({ type: 'dance', creatureId: 'bard', dance: 'ballet' }, [15, 4], bard);
    expect(ev(r, 'attack.rolled')).toMatchObject({ targetId: 'a', ballet: true });
    expect(t.c('bard').turn).toMatchObject({ bonusUsed: true, actionUsed: false, attacksMade: 0, ballet: true, danced: ['a'] });
    /* Away from a and past b: no opportunity attack, and b is struck as it comes into reach. */
    const m = t.do({ type: 'move', creatureId: 'bard', path: [sq(1, 3), sq(4, 3)] }, [15, 4], bard);
    expect(m.some((e) => e.event.type === 'reaction.pending')).toBe(false);
    expect(m.filter((e) => e.event.type === 'attack.rolled').map((e) => (e.event as { targetId: string }).targetId)).toEqual(['b']);
    expect(t.c('bard').pos).toEqual(sq(4, 3));
  });

  it('no dance in medium or heavy armor', () => {
    const t = new Table({ rows: FIELD });
    t.hero('bard', 1, 1, dancer(true));
    t.monster(mob('goblin', 'a', 40), 8, 1);
    t.start([20, 5]);
    expect(t.refuse({ type: 'dance', creatureId: 'bard', dance: 'waltz' }, bard)).toBe('invalid');
  });

  it('Waltz of the Mirror: attacks against the dancer at disadvantage; a melee miss is answered with a riposte', () => {
    const t = new Table({ rows: FIELD });
    t.hero('bard', 1, 1, dancer());
    t.monster(mob('goblin', 'g', 40), 2, 1);
    t.start([20, 5]);
    t.do({ type: 'dance', creatureId: 'bard', dance: 'waltz' }, [], bard);
    t.do({ type: 'turn.end', creatureId: 'bard' }, [], bard);
    /* The goblin rolls 3 and 2 (disadvantage): a miss; the riposte hits (15) for 4. */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'bard', attackId: t.c('g').attacks[0]!.id }, [3, 2, 15, 4]);
    const rolls = r.filter((e) => e.event.type === 'attack.rolled').map((e) => e.event as { attackerId: string; disadvantage: string[]; reaction: boolean });
    expect(rolls[0]!.disadvantage).toContain('target dancing (Waltz of the Mirror)');
    expect(rolls[1]).toMatchObject({ attackerId: 'bard', reaction: true });
    expect(ev(r, 'reaction.used')).toMatchObject({ creatureId: 'bard', name: 'Riposte' });
  });

  it("Tarantella: more speed, through enemies' spaces, and each one passed saves or falls prone", () => {
    const t = new Table({ rows: FIELD, settings: { monsterReactions: 'never' } });
    t.hero('bard', 1, 1, dancer());
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 5]);
    t.do({ type: 'dance', creatureId: 'bard', dance: 'tarantella' }, [], bard);
    expect(t.c('bard').speedFt).toBe(45);
    /* Straight through the goblin (its opportunity attack switched off here); it fails its save (2) and falls. */
    const r = t.do({ type: 'move', creatureId: 'bard', path: [sq(5, 1)] }, [2], bard);
    expect(ev(r, 'save.rolled')).toMatchObject({ targetId: 'g', ability: 'dex', success: false });
    expect(t.c('g').conditions).toContain('prone');
    t.do({ type: 'turn.end', creatureId: 'bard' }, [], bard);
    expect(t.c('bard').speedFt).toBe(30);
  });

  it('Pas de Deux: swaps places with an ally, whose next attack adds the die to roll and damage', () => {
    const t = new Table({ rows: FIELD });
    t.hero('bard', 1, 1, dancer());
    t.hero('ana', 4, 1, { attacks: [sword()] });
    t.monster(mob('goblin', 'g', 40), 5, 1);
    t.start([20, 15, 5]);
    t.do({ type: 'dance', creatureId: 'bard', dance: 'pas-de-deux', targetId: 'ana' }, [], bard);
    expect(t.c('bard').pos).toEqual(sq(4, 1));
    expect(t.c('ana').pos).toEqual(sq(1, 1));
    t.do({ type: 'turn.end', creatureId: 'bard' }, [], bard);
    t.do({ type: 'move', creatureId: 'ana', path: [sq(4, 2)] }, [], ana);
    /* 7 + 5 = 12 against AC 15; the die (5) makes it 17, a hit; damage 3 + 3 + 5. */
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [7, 5, 3], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'hit', partnered: { die: 'd6', roll: 5 } });
    expect(ev(r, 'damage.dealt').parts[0]).toMatchObject({ raw: 3 + 3 + 5 });
    expect(t.c('ana').effects).toEqual([]);
  });
});

describe('Circle of the Primeval Forest', () => {
  const dru = player('dru');
  const SONG = { id: 'song-of-the-dryad', name: 'Song of the Dryad', summary: 's', automated: true, uses: { max: 1, per: 'short' as const }, source: 'test' };
  const FIELD = ['#'.repeat(22), ...Array.from({ length: 10 }, () => `#${'.'.repeat(20)}#`), '#'.repeat(22)];
  const druid = (count: number, wolves: boolean) => ({ sheet: { traits: { dryadSong: { count, wolves, uses: 1 } }, features: [SONG] } });

  it('a bonus action calls an ethereal dryad that takes its turn after the druid and sings', () => {
    const t = new Table({ rows: FIELD });
    t.hero('dru', 1, 1, druid(1, false));
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 15, 5]);
    expect(t.refuse({ type: 'dryad.summon', creatureId: 'dru', points: [sq(19, 1)] }, dru)).toBe('out_of_range');
    const r = t.do({ type: 'dryad.summon', creatureId: 'dru', points: [sq(1, 4)] }, [10, 500], dru);
    const d = ev(r, 'dryads.summoned').dryads[0] as string;
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'song-of-the-dryad', used: 1 });
    expect(t.c('dru').turn.bonusUsed).toBe(true);
    expect(t.c(d)).toMatchObject({ ethereal: true, singer: true, controller: 'u-dru', side: 'party', art: 'builtin/dryad.svg' });
    expect(t.w.scene.combat!.order).toEqual(['dru', d, 'ana', 'g']);
    expect(t.refuse({ type: 'dryad.summon', creatureId: 'dru', points: [sq(1, 4)] }, dru)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'dru' }, [], dru);
    expect(t.current).toBe(d);
    /* Straight through the goblin, to stand on it; it sings as its action, and only once a turn. */
    t.do({ type: 'move', creatureId: d, path: [sq(3, 1)] }, [], dru);
    expect(t.c(d).pos).toEqual(sq(3, 1));
    t.do({ type: 'dryad.sing', creatureId: d, song: 'wolf' }, [], dru);
    expect(t.refuse({ type: 'dryad.sing', creatureId: d, song: 'spring' }, dru)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: d }, [], dru);
    /* Wolf: Ana, with the druid beside her, hits harder and surer. Nothing can target the dryad. */
    expect(attackContext(t.board, 'ana', 'g', t.c('ana').attacks[0]!.id).song).toBe(2);
    expect(attackContext(t.board, 'g', 'ana', 'scimitar').song).toBe(0);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: d, attackId: t.c('ana').attacks[0]!.id }, ana)).toBe('invalid');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Spring: Ana, down and dying, gets back up as her turn starts; no death save. */
    t.do({ type: 'turn.end', creatureId: 'dru' }, [], dru);
    t.do({ type: 'dryad.sing', creatureId: d, song: 'spring' }, [], dru);
    expect(t.c(d).effects.map((fx) => fx.mods.song)).toEqual(['spring']);
    t.do({ type: 'gm.set', targetId: 'ana', set: { hp: 0 } });
    t.do({ type: 'turn.end', creatureId: d }, [], dru);
    expect(t.c('ana').hp).toBe(3);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Eagle: 10 ft more speed for the turn, and 5 temporary hit points. */
    t.do({ type: 'turn.end', creatureId: 'dru' }, [], dru);
    t.do({ type: 'dryad.sing', creatureId: d, song: 'eagle' }, [], dru);
    const speed = t.c('ana').speedFt;
    t.do({ type: 'turn.end', creatureId: d }, [], dru);
    expect(t.c('ana').tempHp).toBe(5);
    expect(movementBudget(t.c('ana'))).toBe(speed + 10);
    /* Ending the druid's effect sends the dryad away. */
    const fx = t.c('dru').effects.find((x) => x.mods.summon === d)!;
    t.do({ type: 'effect.end', effectId: fx.id, targetId: 'dru' });
    expect(t.w.scene.tokens[d]).toBeUndefined();
    replays(t);
  });

  it('later: two dryads, each with a dire wolf, in the order after the druid; songs add up', () => {
    const t = new Table({ rows: FIELD });
    t.hero('dru', 1, 1, druid(2, true));
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 15, 5]);
    expect(t.refuse({ type: 'dryad.summon', creatureId: 'dru', points: [sq(1, 4)] }, dru)).toBe('invalid');
    const r = t.do({ type: 'dryad.summon', creatureId: 'dru', points: [sq(1, 4), sq(6, 4)] }, [10, 1, 10, 2, 10, 3, 10, 4], dru);
    const { dryads, wolves } = ev(r, 'dryads.summoned') as { dryads: string[]; wolves: string[] };
    expect(dryads).toHaveLength(2);
    expect(wolves).toHaveLength(2);
    expect(t.w.scene.combat!.order).toEqual(['dru', dryads[0], wolves[0], dryads[1], wolves[1], 'ana', 'g']);
    expect(t.c(wolves[0]!)).toMatchObject({ name: 'Dire Wolf', controller: 'u-dru', sizeFt: 10 });
    t.do({ type: 'turn.end', creatureId: 'dru' }, [], dru);
    t.do({ type: 'dryad.sing', creatureId: dryads[0]!, song: 'wolf' }, [], dru);
    t.do({ type: 'turn.end', creatureId: dryads[0]! }, [], dru);
    t.do({ type: 'turn.end', creatureId: wolves[0]! }, [], dru);
    t.do({ type: 'dryad.sing', creatureId: dryads[1]!, song: 'wolf' }, [], dru);
    expect(attackContext(t.board, 'ana', 'g', t.c('ana').attacks[0]!.id).song).toBe(4);
    replays(t);
  });
});

describe('Font of Magic', () => {
  const sorc = player('sorc');
  const FONT = { id: 'font-of-magic', name: 'Font of Magic', summary: 's', automated: true, uses: { max: 4, per: 'long' as const }, source: 'test' };
  const SORCERER = { ...WIZARD, spells: ['srd51:spell:magic-missile'], slots: [0, 4, 2, 0, 0, 0, 0, 0, 0, 0] };

  it('makes a slot from points for the bonus action, burns a slot into points, never past the most it holds', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, { spellcasting: SORCERER, sheet: { features: [FONT] } });
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.start([20, 5]);
    expect(t.c('sorc').sorceryMax).toBe(4);
    /* A 3rd-level slot takes 5: too dear. A 2nd takes 3. */
    expect(t.refuse({ type: 'font', creatureId: 'sorc', make: 3 }, sorc)).toBe('invalid');
    expect(t.refuse({ type: 'font', creatureId: 'sorc', make: 6 }, sorc)).toBe('invalid');
    expect(t.refuse({ type: 'font', creatureId: 'sorc', burn: 1 }, sorc)).toBe('invalid');
    t.do({ type: 'font', creatureId: 'sorc', make: 2 }, [], sorc);
    expect(t.c('sorc').turn.bonusUsed).toBe(true);
    expect(t.c('sorc').usesSpent?.['font-of-magic']).toBe(3);
    expect(t.c('sorc').slotsUsed[2]).toBe(-1);
    expect(t.refuse({ type: 'font', creatureId: 'sorc', burn: 1 }, sorc)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Three 2nd-level slots now: burn one for 2 points (1 + 2 = 3 left). */
    t.do({ type: 'font', creatureId: 'sorc', burn: 2 }, [], sorc);
    expect(t.c('sorc').usesSpent?.['font-of-magic']).toBe(1);
    expect(t.c('sorc').slotsUsed[2]).toBe(0);
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* A 2nd-level slot for 2 more would make 5 of 4: it gives only 1. */
    t.do({ type: 'font', creatureId: 'sorc', burn: 2 }, [], sorc);
    expect(t.c('sorc').usesSpent?.['font-of-magic']).toBe(0);
    expect(t.c('sorc').slotsUsed[2]).toBe(1);
    replays(t);
  });
});

describe('Metamagic', () => {
  const sorc = player('sorc');
  const FONT = { id: 'font-of-magic', name: 'Font of Magic', summary: 's', automated: true, uses: { max: 6, per: 'long' as const }, source: 'test' };
  const CASTER = {
    ...WIZARD,
    spells: ['srd51:spell:fire-bolt', 'srd51:spell:shocking-grasp', 'srd51:spell:bless', 'srd51:spell:fireball'],
  };
  const knows = (meta: Metamagic[], affinity?: 'fire') => ({
    spellcasting: CASTER,
    sheet: { features: [FONT], traits: { metamagic: meta, ...(affinity ? { affinity } : {}) } },
  });

  it('Quickened: an action spell for the bonus action, 2 points; Empowered rolls the worst die again', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, knows(['quickened', 'empowered', 'twinned']));
    t.monster(mob('goblin', 'g', 40), 5, 1);
    t.start([20, 5]);
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g'], meta: ['quickened', 'twinned'] }, sorc)).toBe('invalid');
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g'], meta: ['heightened'] }, sorc)).toBe('invalid');
    /* d20 15 hits; 2d10 (caster level 5) land 1 and 5: the 1, the worst, is rolled again, 9. */
    const r = t.do({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g'], meta: ['quickened', 'empowered'] }, [15, 1, 5, 9], sorc);
    expect(ev(r, 'spell.cast')).toMatchObject({ cost: 'bonus', meta: ['quickened', 'empowered'], points: 3 });
    expect(t.c('g').hp).toBe(26);
    expect(t.c('sorc').turn).toMatchObject({ bonusUsed: true, actionUsed: false });
    expect(t.c('sorc').usesSpent?.['font-of-magic']).toBe(3);
    replays(t);
  });

  it('Twinned: a one-target spell at two creatures, its level in points (1 for a cantrip)', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, knows(['twinned']));
    t.monster(mob('goblin', 'g', 40), 5, 1);
    t.monster(mob('goblin', 'g2', 40), 5, 3);
    t.start([20, 5, 4]);
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g', 'g2'] }, sorc)).toBe('invalid');
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g'], meta: ['twinned'] }, sorc)).toBe('invalid');
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: 'fireball', point: sq(5, 2), meta: ['twinned'] }, sorc)).toBe('invalid');
    t.do({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g', 'g2'], meta: ['twinned'] }, [15, 5, 5, 15, 6, 6], sorc);
    expect(t.c('g').hp).toBe(30);
    expect(t.c('g2').hp).toBe(28);
    expect(t.c('sorc').usesSpent?.['font-of-magic']).toBe(1);
    replays(t);
  });

  it('Distant: a touch spell reaches 30 ft', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, knows(['distant']));
    t.monster(mob('goblin', 'g', 40), 5, 1);
    t.start([20, 5]);
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: 'shocking-grasp', targets: ['g'] }, sorc)).toBe('out_of_range');
    t.do({ type: 'cast', casterId: 'sorc', spellId: 'shocking-grasp', targets: ['g'], meta: ['distant'] }, [15, 4, 4], sorc);
    expect(t.c('g').hp).toBe(32);
    replays(t);
  });

  it('Extended: twice as long', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, knows(['extended']));
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g', 40), 8, 1);
    t.start([20, 10, 5]);
    t.do({ type: 'cast', casterId: 'sorc', spellId: 'bless', targets: ['ana'], meta: ['extended'] }, [], sorc);
    const fx = t.c('ana').effects[0]!;
    expect(fx.endsAt! - t.w.scene.clock).toBe(120);
    replays(t);
  });

  it('Careful spares an ally in the blast (a sure save, half damage); Heightened puts a foe at disadvantage', () => {
    const t = new Table({ rows: ['#'.repeat(22), ...Array.from({ length: 4 }, () => `#${'.'.repeat(20)}#`), '#'.repeat(22)] });
    t.hero('sorc', 1, 1, knows(['careful', 'heightened']));
    t.hero('ana', 6, 2);
    t.monster(mob('goblin', 'g', 40), 12, 2);
    t.start([20, 10, 5]);
    /* 8d6 of 3s = 24: Ana saves at once and takes 12; the goblin fails. */
    t.do({ type: 'cast', casterId: 'sorc', spellId: 'fireball', point: sq(9, 2), meta: ['careful'] }, [3, 3, 3, 3, 3, 3, 3, 3, 2], sorc);
    expect(t.c('ana').hp).toBe(t.c('ana').maxHp - 12);
    expect(t.c('g').hp).toBe(16);
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], player('ana'));
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Heightened: the goblin rolls two d20s, 18 and 2, and keeps the 2. */
    const h = t.do(
      { type: 'cast', casterId: 'sorc', spellId: 'fireball', slot: 3, point: sq(14, 2), meta: ['heightened'] },
      [1, 1, 1, 1, 1, 1, 1, 1, 18, 2],
      sorc,
    );
    expect(ev(h, 'save.rolled')).toMatchObject({ targetId: 'g', success: false, roll: { mode: 'disadvantage' } });
    expect(t.c('sorc').usesSpent?.['font-of-magic']).toBe(4);
    replays(t);
  });

  it("Elemental Affinity: a point to resist the ancestor's type for an hour, casting a spell of it", () => {
    const t = new Table();
    t.hero('sorc', 1, 1, knows([], 'fire'));
    t.monster(mob('goblin', 'g', 40), 5, 1);
    t.start([20, 5]);
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: 'shocking-grasp', targets: ['g'], ward: true }, sorc)).toBe('invalid');
    t.do({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g'], ward: true }, [2], sorc);
    expect(t.c('sorc').resist).toContain('fire');
    expect(t.c('sorc').usesSpent?.['font-of-magic']).toBe(1);
    replays(t);
  });
});

describe('Channel Weaver', () => {
  const sorc = player('sorc');
  const ana = player('ana');
  const GATHER = 'original:spell:gather-the-weave';
  const DISCHARGE = 'original:spell:weave-discharge';
  const weaver = (o: Partial<NonNullable<CreatureTraits['weaver']>> = {}, features: { id: string; uses?: { max: number; per: 'long' } }[] = []) => ({
    spellcasting: { ...WIZARD, spells: [GATHER, DISCHARGE] },
    sheet: {
      features: features.map((f) => ({ name: f.id, summary: 's', automated: true, source: 'test', ...f })),
      traits: { weaver: { level: 5, static: false, siphon: 0, steady: false, ...o } },
    },
  });
  const endRound = (t: Table, ids: string[], rolls: number[]) => {
    for (const [k, id] of ids.entries()) t.do({ type: 'turn.end', creatureId: id }, k === ids.length - 1 ? rolls : [], id === 'g' ? undefined : player(id));
  };

  it('Gather the Weave gains Charge each turn by its slot, up to the level; Discharge looses it in a cone and ends it', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, weaver({ level: 3 }));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 5]);
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: DISCHARGE, toward: sq(5, 1) }, sorc)).toBe('invalid');
    t.do({ type: 'cast', casterId: 'sorc', spellId: GATHER, slot: 2 }, [], sorc);
    expect(t.c('sorc').concentration?.spellId).toBe(GATHER);
    expect(t.c('sorc').turn.bonusUsed).toBe(true);
    endRound(t, ['sorc', 'g'], [15]);
    expect(t.c('sorc').usesSpent?.['weave-charge']).toBe(2);
    endRound(t, ['sorc', 'g'], [15]);
    expect(t.c('sorc').usesSpent?.['weave-charge']).toBe(3);
    /* d8 2: cold; 3d6 of 3s; the goblin's Dex save, d20 5 + 2, fails: 9 cold, and no reactions. */
    const r = t.do({ type: 'cast', casterId: 'sorc', spellId: DISCHARGE, toward: sq(5, 1) }, [2, 3, 3, 3, 5], sorc);
    expect(ev(r, 'weave.discharged')).toMatchObject({ charge: 3, damageType: 'cold' });
    expect(t.c('g').hp).toBe(31);
    expect(t.c('g').stifled).toBe(true);
    expect(t.c('sorc').concentration).toBeNull();
    expect(t.c('sorc').usesSpent?.['weave-charge']).toBe(0);
    replays(t);
  });

  it('Overflow on a d20 at or under the Charge: Steady Hand keeps the better d6; concentration holds', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, weaver({ steady: true }));
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.start([20, 5]);
    t.do({ type: 'cast', casterId: 'sorc', spellId: GATHER }, [], sorc);
    /* Charge 1, d20 1: overflow, d6s 2 and 5: Shell, 2 temporary hit points. */
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    const r = t.do({ type: 'turn.end', creatureId: 'g' }, [1, 2, 5]);
    expect(ev(r, 'weave.charged')).toMatchObject({ gain: 1, charge: 1, roll: 1 });
    expect(ev(r, 'weave.overflow')).toMatchObject({ charge: 1, rolls: [2, 5], result: 5 });
    expect(t.c('sorc').tempHp).toBe(2);
    expect(t.c('sorc').usesSpent?.['weave-charge']).toBe(0);
    expect(t.c('sorc').concentration?.spellId).toBe(GATHER);
    replays(t);
  });

  it('Broken concentration overflows at once: Static takes the reactions of everyone near, friends too', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, weaver());
    t.hero('ana', 1, 2);
    t.monster(mob('goblin', 'g', 40), 2, 1);
    t.start([20, 10, 5]);
    t.do({ type: 'cast', casterId: 'sorc', spellId: GATHER, slot: 3 }, [], sorc);
    endRound(t, ['sorc', 'ana', 'g'], [15]);
    expect(t.c('sorc').usesSpent?.['weave-charge']).toBe(3);
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    /* The goblin hits for 5; the Con save, d20 2 + 4, fails; the staff overflows, d6 3: Static. */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'sorc', attackId: 'scimitar' }, [15, 3, 2, 3]);
    expect(ev(r, 'weave.overflow')).toMatchObject({ charge: 3, rolls: [3], result: 3 });
    expect(t.c('sorc').concentration).toBeNull();
    expect(t.c('g').stifled).toBe(true);
    expect(t.c('ana').stifled).toBe(true);
    expect(t.c('sorc').stifled).toBeFalsy();
    replays(t);
  });

  it('Static Aura stifles enemies within 30 ft; Siphon makes the Charge a slot, once a long rest', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, weaver({ static: true, siphon: 1 }, [{ id: 'weave-siphon', uses: { max: 1, per: 'long' } }]));
    t.monster(mob('goblin', 'g', 40), 4, 1);
    t.monster(mob('goblin', 'g2', 40), 8, 1);
    t.start([20, 5, 4]);
    expect(t.refuse({ type: 'siphon', creatureId: 'sorc' }, sorc)).toBe('invalid');
    t.do({ type: 'cast', casterId: 'sorc', spellId: GATHER, slot: 2 }, [], sorc);
    expect(t.c('g')).toMatchObject({ stifled: true, frayed: true });
    expect(t.c('g2').stifled).toBeFalsy();
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'g2' }, [15]);
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'g2' }, [15]);
    expect(t.c('sorc').usesSpent?.['weave-charge']).toBe(4);
    const r = t.do({ type: 'siphon', creatureId: 'sorc' }, [], sorc);
    expect(ev(r, 'weave.siphoned')).toMatchObject({ charge: 4, level: 2, cost: 'bonus' });
    expect(t.c('sorc').slotsUsed[2]).toBe(0);
    expect(t.c('sorc').concentration).toBeNull();
    expect(t.w.scene.zones ?? []).toEqual([]);
    expect(t.c('g').stifled).toBeFalsy();
    expect(t.c('sorc').usesSpent?.['weave-siphon']).toBe(1);
    replays(t);
  });
});

describe('Bloodbound', () => {
  const sorc = player('sorc');
  const blood = (o: { hp?: number; ability?: 'int' | 'str'; meta?: Metamagic[] } = {}) => ({
    hp: o.hp ?? 20,
    spellcasting: { ...WIZARD, ability: o.ability ?? 'int' },
    sheet: { traits: { metamagic: o.meta ?? ['quickened', 'empowered'], bloodbound: { rite: 1, iron: true } } },
  });

  it('Blood Price: the sorcery points it lacks, paid in hit points, 3 each, never to 0', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, blood());
    t.monster(mob('goblin', 'g', 40), 5, 1);
    t.start([20, 5]);
    const r = t.do({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g'], meta: ['quickened'] }, [15, 5, 5], sorc);
    expect(ev(r, 'hp.paid')).toMatchObject({ amount: 6, hpBefore: 20, hpAfter: 14 });
    expect(t.c('sorc').hp).toBe(14);
    expect(t.c('g').hp).toBe(30);
    replays(t);

    const low = new Table();
    low.hero('sorc', 1, 1, blood({ hp: 6 }));
    low.monster(mob('goblin', 'g', 40), 5, 1);
    low.start([20, 5]);
    expect(low.refuse({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g'], meta: ['quickened'] }, sorc)).toBe('invalid');
  });

  it('Quickened Pulse below half: the spellcasting modifier on the damage; Iron in the Blood holds concentration', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, blood({ hp: 9, ability: 'str' }));
    t.monster(mob('goblin', 'g', 40), 5, 1);
    t.start([20, 5]);
    /* 2d10 of 5s, +3 (Strength 16 as the casting ability here). */
    t.do({ type: 'cast', casterId: 'sorc', spellId: 'fire-bolt', targets: ['g'] }, [15, 5, 5], sorc);
    expect(t.c('g').hp).toBe(27);
    expect(saveContext(t.c('sorc'), 'con', ['concentration']).mode).toBe('advantage');
    expect(saveContext(t.c('sorc'), 'con', []).mode).toBe('normal');
    replays(t);
  });

  it('Crimson Rite: a spell with no slot, 5 hit points a slot level, once between rests', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, blood());
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 5]);
    const r = t.do({ type: 'cast', casterId: 'sorc', spellId: 'burning-hands', toward: sq(5, 1), slot: 2, rite: true }, [1, 1, 1, 1, 5], sorc);
    expect(ev(r, 'spell.cast')).toMatchObject({ slot: 2, rite: true });
    expect(t.c('sorc').hp).toBe(10);
    expect(t.c('sorc').slotsUsed[2]).toBe(0);
    expect(t.c('g').hp).toBe(36);
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: 'burning-hands', toward: sq(5, 1), rite: true }, sorc)).toBe('invalid');
    replays(t);
  });
});

describe('Mirrorsoul', () => {
  const sorc = player('sorc');
  const REFLECTION = 'original:spell:reflection';
  const mirror = (step = true, shatter = true) => ({
    spellcasting: { ...WIZARD, spells: [...WIZARD.spells, 'srd51:spell:shocking-grasp', REFLECTION] },
    sheet: { traits: { mirrorsoul: { step, shatter } } },
  });
  const glass = (t: Table) => Object.values(t.w.scene.monsters).find((m) => m.summon?.casterId === 'sorc');

  it('Reflection: a token with the AC and 1 HP; spells cast from its space', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, mirror());
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.start([20, 5]);
    t.do({ type: 'cast', casterId: 'sorc', spellId: REFLECTION, point: sq(5, 2) }, [], sorc);
    const r = glass(t)!;
    expect(t.c(r.id)).toMatchObject({ ac: t.c('sorc').ac, hp: 1, maxHp: 1, pos: sq(5, 2) });
    expect(t.c('sorc').turn.bonusUsed).toBe(true);
    /* A touch from 25 ft away: out of reach from where it stands, in reach from the glass. */
    expect(t.refuse({ type: 'cast', casterId: 'sorc', spellId: 'shocking-grasp', targets: ['g'] }, sorc)).toBe('out_of_range');
    const hit = t.do({ type: 'cast', casterId: 'sorc', spellId: 'shocking-grasp', targets: ['g'], glass: true }, [15, 4, 4], sorc);
    expect(ev(hit, 'spell.cast')).toMatchObject({ from: sq(5, 2) });
    expect(t.c('g').hp).toBe(32);
    replays(t);
  });

  it('Glass Step swaps places; Shatterpoint bursts the old reflection as a new one comes', () => {
    const t = new Table();
    t.hero('sorc', 1, 1, mirror());
    t.monster(mob('goblin', 'g', 40), 6, 2);
    t.start([20, 5]);
    t.do({ type: 'cast', casterId: 'sorc', spellId: REFLECTION, point: sq(5, 2) }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'g' });
    const old = glass(t)!.id;
    t.do({ type: 'glass.step', creatureId: 'sorc' }, [], sorc);
    expect(t.c('sorc').pos).toEqual(sq(5, 2));
    expect(t.c(old).pos).toEqual(sq(1, 1));
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Called anew beside the goblin, then once more: the first bursts, 2d6 (3, 4), the goblin's Dex save (d20 2) fails. */
    t.do({ type: 'cast', casterId: 'sorc', spellId: REFLECTION, point: sq(7, 2) }, [], sorc);
    expect(t.c('g').hp).toBe(40);
    t.do({ type: 'turn.end', creatureId: 'sorc' }, [], sorc);
    t.do({ type: 'turn.end', creatureId: 'g' });
    const r = t.do({ type: 'cast', casterId: 'sorc', spellId: REFLECTION, point: sq(3, 1) }, [3, 4, 2], sorc);
    expect(ev(r, 'reflection.shattered')).toMatchObject({ at: sq(7, 2) });
    expect(t.c('g').hp).toBe(33);
    expect(glass(t)!.id).not.toBe(old);
    expect(Object.values(t.w.scene.monsters).filter((m) => m.summon?.casterId === 'sorc')).toHaveLength(1);
    replays(t);
  });
});
