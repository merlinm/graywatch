import { describe, expect, it } from 'vitest';
import {
  boardOf,
  checkPath,
  monster,
  withinFt,
  monsterInit,
  weapon,
  weaponAttack,
  type Attack,
  type CharacterEvent,
  type MonkTraits,
  type SceneLogEvent,
} from '../src';
import { applyCharacter, replayScene } from '../src';
import { CLERIC, ev, GM, player, sq, Table } from './helpers';

/* The monk's own (SRD): Martial Arts, Flurry of Blows, Patient Defense, Step of the Wind, Stunning Strike, Deflect Missiles, Stillness of Mind, Unarmored Movement; and the house rules for Slow Fall and Ki-Empowered Strikes. */

const mo = player('mo');
const CLERIC_SANCTUARY = { ...CLERIC, spells: [...CLERIC.spells, 'srd51:spell:sanctuary'] };
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const abilities = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
const UNARMED: Attack = {
  id: 'unarmed',
  name: 'Unarmed strike',
  kind: 'melee',
  ability: 'str',
  toHit: 5,
  reachFt: 5,
  damage: [{ dice: '1d4', bonus: 3, type: 'bludgeoning' }],
  monk: true,
};
const SWORD = { ...weaponAttack(weapon('shortsword')!, { abilities, profBonus: 2, proficient: true }), monk: true };
const KI = (max: number) => ({ id: 'ki', name: 'Ki', summary: 'ki', automated: false, uses: { max, per: 'short' as const }, source: 'test' });
const ALL: MonkTraits = {
  level: 5,
  dc: 13,
  martialArts: true,
  ki: true,
  deflect: { amount: 6 },
  stun: true,
  slowFall: true,
  stillness: true,
  empowered: true,
};
const monk = (t: Partial<MonkTraits> = {}, ki = 3, more: object = {}) => ({
  attacks: [SWORD, UNARMED],
  sheet: { traits: { monk: { ...ALL, ...t } }, features: [KI(ki)] },
  ...more,
});

function replays(t: Table) {
  for (const id of Object.keys(t.initial)) {
    const evs = t.log.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
    expect(evs.reduce((s, e) => applyCharacter(s, e), t.initial[id]!)).toEqual(t.w.characters[id]);
  }
  const sceneEvents = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
  expect(replayScene(t.w.scene.id, sceneEvents)).toEqual(t.w.scene);
}

describe('Martial Arts and Flurry of Blows', () => {
  it('after the Attack action, an unarmed strike as the bonus action', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk());
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 1]);
    expect(t.refuse({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', martial: true }, mo)).toBe('invalid');
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'shortsword' }, [1], mo);
    const r = t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', martial: true }, [15, 2], mo);
    expect(ev(r, 'attack.rolled')).toMatchObject({ attackId: 'unarmed', bonus: true, outcome: 'hit' });
    expect(ev(r, 'damage.dealt').total).toBe(5);
    expect(t.c('mo').turn).toMatchObject({ bonusUsed: true, attacksMade: 1 });
    expect(t.refuse({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', martial: true }, mo)).toBe('no_action');
    replays(t);
  });

  it('not in armor: no Martial Arts strike', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk({ martialArts: false }));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'shortsword' }, [1], mo);
    expect(t.refuse({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', martial: true }, mo)).toBe('invalid');
  });

  it('Flurry of Blows: 1 ki and the bonus action for two unarmed strikes', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk());
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 1]);
    expect(t.refuse({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true }, mo)).toBe('invalid');
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'shortsword' }, [1], mo);
    const one = t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true }, [15, 1], mo);
    expect(ev(one, 'uses.spent')).toMatchObject({ featureId: 'ki', used: 1, reason: 'Flurry of Blows' });
    expect(ev(one, 'attack.rolled')).toMatchObject({ flurry: true });
    expect(t.c('mo').turn).toMatchObject({ bonusUsed: true, flurry: 1 });
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true }, [1], mo);
    expect(t.c('mo').turn.flurry).toBe(0);
    expect(t.c('mo').usesSpent?.ki).toBe(1);
    expect(t.refuse({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true }, mo)).toBe('no_action');
    replays(t);
  });

  it('Flurry of Blows needs ki', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk({}, 0));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'shortsword' }, [1], mo);
    expect(t.refuse({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true }, mo)).toBe('no_ki');
  });

  it('Ki-Empowered Strikes: an unarmed strike is not resisted', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk());
    t.monster({ ...mob('goblin', 'g', 40), resist: ['bludgeoning'] } as ReturnType<typeof mob>, 3, 1);
    t.start([20, 1]);
    const r = t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed' }, [15, 3], mo);
    expect(ev(r, 'damage.dealt').total).toBe(6);
  });
});

describe('Patient Defense and Step of the Wind', () => {
  it('1 ki: Dodge, or Dash or Disengage, as the bonus action', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk());
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.start([20, 1]);
    const r = t.do({ type: 'action', creatureId: 'mo', action: 'dodge', bonus: true, ki: true }, [], mo);
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'ki', reason: 'Patient Defense' });
    expect(t.c('mo').turn).toMatchObject({ dodging: true, bonusUsed: true, actionUsed: false });
    expect(t.refuse({ type: 'action', creatureId: 'mo', action: 'dash', bonus: true, ki: true }, mo)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'action', creatureId: 'mo', action: 'dash', bonus: true, ki: true }, [], mo);
    expect(t.c('mo').turn).toMatchObject({ bonusDashed: true, bonusUsed: true });
    expect(t.c('mo').usesSpent?.ki).toBe(2);
    replays(t);
  });

  it('no ki techniques, no ki: refused', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk({}, 0));
    t.hero('ana', 2, 3);
    t.start([20, 10]);
    expect(t.refuse({ type: 'action', creatureId: 'mo', action: 'dodge', bonus: true, ki: true }, mo)).toBe('no_ki');
  });
});

describe('Stunning Strike', () => {
  it('readied, a miss spends nothing; a hit spends 1 ki, and a failed Con save stuns until the end of the monk’s next turn', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk({}, 3, { attacks: [SWORD, UNARMED] }));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'stun.ready', creatureId: 'mo', on: true }, [], mo);
    expect(t.refuse({ type: 'stun.ready', creatureId: 'mo', on: true }, mo)).toBe('invalid');
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'shortsword' }, [1], mo);
    expect(t.c('mo').usesSpent?.ki ?? 0).toBe(0);
    expect(t.c('mo').effects.some((fx) => fx.mods.stunningStrike)).toBe(true);
    /* Martial Arts: the hit spends the ki; the goblin's Con save (1) fails against DC 13. */
    const r = t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', martial: true }, [15, 1, 1], mo);
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'ki', reason: 'Stunning Strike' });
    expect(t.c('mo').effects.some((fx) => fx.mods.stunningStrike)).toBe(false);
    expect(t.c('g').conditions).toContain('stunned');
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    expect(t.c('g').conditions).toContain('stunned');
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.c('g').conditions).toContain('stunned');
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    expect(t.c('g').conditions).not.toContain('stunned');
    replays(t);
  });

  it('a save made: the ki is spent all the same; stood down, nothing', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk());
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'stun.ready', creatureId: 'mo', on: true }, [], mo);
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'shortsword' }, [15, 1, 20], mo);
    expect(t.c('mo').usesSpent?.ki).toBe(1);
    expect(t.c('g').conditions).not.toContain('stunned');
    t.do({ type: 'stun.ready', creatureId: 'mo', on: true }, [], mo);
    t.do({ type: 'stun.ready', creatureId: 'mo', on: false }, [], mo);
    expect(t.c('mo').effects.some((fx) => fx.mods.stunningStrike)).toBe(false);
  });
});

describe('Deflect Missiles', () => {
  it('its reaction takes 1d10 + Dex + level off a ranged hit; caught whole, 1 ki throws it back', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk());
    t.monster(mob('goblin', 'g', 40), 5, 1);
    t.start([1, 20]);
    /* 1d6 (1) + 2 = 3; deflected by 1 + 6: caught, and thrown back (d20 15, 1d4 2 + 1). */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'mo', attackId: 'shortbow' }, [18, 1, 1, 15, 2]);
    expect(ev(r, 'missile.deflected')).toMatchObject({ creatureId: 'mo', amount: 3, caught: true });
    expect(t.c('mo').hp).toBe(20);
    expect(t.c('mo').usesSpent?.ki).toBe(1);
    const back = r.filter((e) => e.event.type === 'attack.rolled').map((e) => e.event as { attackerId: string; attackId: string; reaction: boolean });
    expect(back[1]).toMatchObject({ attackerId: 'mo', attackId: 'deflected', reaction: true });
    expect(t.c('g').hp).toBe(37);
    expect(t.c('mo').turn.reactionUsed).toBe(true);
    replays(t);
  });

  it('a big hit is cut, not caught; switched off, nothing', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk({ deflect: { amount: 0 } }));
    t.hero('off', 2, 3, monk({}, 3, { reactionOrders: { 'deflect-missiles': 'never' } }));
    t.monster(mob('goblin', 'g', 40), 5, 1);
    t.monster(mob('goblin', 'm', 40), 5, 3);
    t.start([1, 1, 20, 20]);
    /* 6 + 2 = 8, less 1d10 (3): 5. */
    t.do({ type: 'attack', attackerId: 'g', targetId: 'mo', attackId: 'shortbow' }, [18, 6, 3]);
    expect(t.c('mo').hp).toBe(15);
    expect(t.c('mo').usesSpent?.ki ?? 0).toBe(0);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'attack', attackerId: 'm', targetId: 'off', attackId: 'shortbow' }, [18, 1]);
    expect(t.c('off').hp).toBe(17);
  });
});

describe('Slow Fall, Stillness of Mind, Unarmored Movement', () => {
  it('Slow Fall: a knockdown spends its reaction instead', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk());
    t.monster(mob('wolf', 'w', 40), 3, 1);
    t.start([1, 20]);
    /* Bite 2d4 (1, 1) + 2; Str save 1 fails. */
    const r = t.do({ type: 'attack', attackerId: 'w', targetId: 'mo', attackId: 'bite' }, [18, 1, 1, 1]);
    expect(ev(r, 'fall.slowed')).toMatchObject({ creatureId: 'mo' });
    expect(t.c('mo').conditions).not.toContain('prone');
    expect(t.c('mo').turn.reactionUsed).toBe(true);
    replays(t);
  });

  it('Stillness of Mind: the action ends frightened', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk());
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.do({ type: 'effect.add', creatureId: 'mo', conditions: ['frightened'] }, [], GM);
    t.start([20, 1]);
    expect(t.c('mo').conditions).toContain('frightened');
    const r = t.do({ type: 'stillness', creatureId: 'mo' }, [], mo);
    expect(ev(r, 'mind.stilled')).toMatchObject({ ended: ['frightened'], action: true });
    expect(t.c('mo').conditions).not.toContain('frightened');
    expect(t.c('mo').turn.actionUsed).toBe(true);
    expect(t.refuse({ type: 'stillness', creatureId: 'mo' }, mo)).toBe('no_action');
    replays(t);
  });

  it('at 9th level, unarmored: up walls and ledges, and over water without slowing', () => {
    const rows = ['#######', '#.~~~.#', '#.~~~.#', '#######'];
    const t = new Table({ rows });
    t.hero('mo', 1, 1, monk({ wallRun: true }));
    t.hero('ana', 1, 2, monk());
    const b = boardOf(t.w);
    expect(b.creatures['mo']!.climbing).toBe(true);
    expect(checkPath(b, b.creatures['mo']!, [sq(5, 1)]).costFt).toBe(20);
    expect(checkPath(b, b.creatures['ana']!, [sq(5, 2)]).costFt).toBe(35);
  });
});

describe('Way of the Open Hand', () => {
  const open = (t: Partial<MonkTraits> = {}) => monk({ openHand: true, wholeness: { amount: 15 }, ...t });

  it('Open Hand Technique: a flurry hit topples (Dex save) or pushes 15 ft (Str save); the pick holds for the next strike', () => {
    const t = new Table();
    t.hero('mo', 2, 1, open());
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'shortsword' }, [1], mo);
    /* Hit for 1 + 3; Dex save 1 fails: prone. */
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true }, [15, 1, 1], mo);
    expect(t.c('g').conditions).toContain('prone');
    /* Push (with advantage on the prone goblin): Str save 1 fails, 15 ft straight back. */
    const r = t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true, technique: 'push' }, [15, 15, 1, 1], mo);
    expect(ev(r, 'technique.set')).toMatchObject({ technique: 'push' });
    expect(t.c('g').pos).toEqual(sq(6, 1));
    replays(t);
  });

  it('Stifle: no reactions until the end of the monk’s next turn; not without the subclass', () => {
    const t = new Table();
    t.hero('mo', 2, 1, open());
    t.hero('plain', 3, 2, monk());
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 10, 1]);
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'shortsword' }, [1], mo);
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true, technique: 'stifle' }, [15, 1], mo);
    expect(t.c('g').stifled).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    expect(t.c('g').stifled).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'plain' }, [], player('plain'));
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    expect(t.c('g').stifled).toBeFalsy();
    t.do({ type: 'attack', attackerId: 'plain', targetId: 'g', attackId: 'shortsword' }, [1], player('plain'));
    expect(t.refuse({ type: 'attack', attackerId: 'plain', targetId: 'g', attackId: 'unarmed', flurry: true, technique: 'stifle' }, player('plain'))).toBe(
      'invalid',
    );
  });

  it('Wholeness of Body: the action, three times the monk level, once a long rest', () => {
    const t = new Table();
    t.hero('mo', 2, 1, { ...open(), hp: 2 });
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.start([20, 1]);
    const r = t.do({ type: 'wholeness', creatureId: 'mo' }, [], mo);
    expect(ev(r, 'body.mended')).toMatchObject({ amount: 15, action: true });
    expect(t.c('mo').turn.actionUsed).toBe(true);
    expect(t.c('mo').usesSpent?.['wholeness-of-body']).toBe(1);
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.refuse({ type: 'wholeness', creatureId: 'mo' }, mo)).toBe('invalid');
    replays(t);
  });
});

describe('Sanctuary and Tranquility', () => {
  it('a foe makes a Wisdom save to attack the warded; a failure spends nothing but bars that target this turn', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk({ tranquility: true }));
    t.hero('ana', 2, 3);
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([1, 1, 20]);
    /* Goblin Wis -1: 5 fails DC 13. */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'mo', attackId: 'scimitar' }, [5]);
    expect(ev(r, 'sanctuary.balked')).toMatchObject({ creatureId: 'g', targetId: 'mo' });
    expect(t.c('g').turn).toMatchObject({ actionUsed: false, attacksMade: 0 });
    expect(t.refuse({ type: 'attack', attackerId: 'g', targetId: 'mo', attackId: 'scimitar' })).toBe('invalid');
    /* Someone else, no save. */
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'shortbow' }, [1, 1]);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* A new turn: a save of 20 gets through. */
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], player('ana'));
    t.do({ type: 'attack', attackerId: 'g', targetId: 'mo', attackId: 'scimitar' }, [20, 1]);
    replays(t);
  });

  it('Tranquility breaks when the monk attacks a foe; the spell wards with the caster’s DC', () => {
    const t = new Table();
    t.hero('mo', 2, 1, monk({ tranquility: true }));
    t.hero('cl', 2, 3, { spellcasting: CLERIC_SANCTUARY });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 10, 1]);
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'shortsword' }, [1], mo);
    expect(t.c('mo').usesSpent?.tranquility).toBe(1);
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    t.do({ type: 'cast', casterId: 'cl', spellId: 'srd51:spell:sanctuary', targets: ['mo'] }, [], player('cl'));
    expect(t.c('mo').effects.find((fx) => fx.mods.sanctuary)?.mods.sanctuary).toBe(13);
    t.do({ type: 'turn.end', creatureId: 'cl' }, [], player('cl'));
    /* Goblin Wis save 2 fails. */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'mo', attackId: 'scimitar' }, [2]);
    expect(ev(r, 'sanctuary.balked')).toBeTruthy();
    replays(t);
  });
});

describe('The Iron Bell', () => {
  const bell = (more: object = {}, ki = 3) => {
    const m = monk({}, ki);
    return {
      ...m,
      sheet: { ...m.sheet, traits: { ...m.sheet.traits, ironBell: { resonance: true, bronze: { amount: 2 }, greatBell: { uses: 1 } } } },
      ...more,
    };
  };
  const rings = (t: Table, id: string) => t.c(id).effects.find((fx) => fx.mods.rings)?.mods.rings ?? 0;

  it('Resonance: each unarmed hit adds a ring, up to 3; Toll spends 1 ki for 1d8 thunder a ring, then a Con save or deafened and stifled', () => {
    const t = new Table();
    t.hero('mo', 2, 1, bell());
    t.monster(mob('goblin', 'g', 60), 3, 1);
    t.start([20, 1]);
    expect(t.refuse({ type: 'bell.toll', creatureId: 'mo' }, mo)).toBe('invalid');
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed' }, [15, 2], mo);
    expect(rings(t, 'g')).toBe(1);
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true }, [15, 2], mo);
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed', flurry: true }, [15, 2], mo);
    expect(rings(t, 'g')).toBe(3);
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Still ringing on the monk's next turn; a fourth hit keeps it at 3. */
    t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed' }, [15, 2], mo);
    expect(rings(t, 'g')).toBe(3);
    const hp = t.c('g').hp;
    /* 3d8 thunder (1 + 2 + 3), then the Con save: 1 fails. */
    const r = t.do({ type: 'bell.toll', creatureId: 'mo' }, [1, 2, 3, 1], mo);
    expect(ev(r, 'bell.tolled')).toMatchObject({ targets: [{ id: 'g', rings: 3 }] });
    expect(t.c('g').hp).toBe(hp - 6);
    expect(rings(t, 'g')).toBe(0);
    expect(t.c('g').conditions).toContain('deafened');
    expect(t.c('g').stifled).toBe(true);
    expect(t.c('mo').usesSpent?.ki).toBe(2);
    /* Once a turn. */
    expect(t.refuse({ type: 'bell.toll', creatureId: 'mo' }, mo)).toBe('invalid');
    replays(t);
  });

  it('Bronze Body: a melee hit costs the reaction and 1 ki, takes 1d10 + Wis off, and rings it back as thunder', () => {
    const t = new Table();
    t.hero('mo', 2, 1, bell());
    t.monster(mob('goblin', 'g', 30), 3, 1);
    t.start([1, 20]);
    const hp = t.c('mo').hp;
    /* Scimitar 1d6 + 2 = 8; Bronze Body 3 + 2 = 5 off: 3 taken, 5 thunder back. */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'mo', attackId: 'scimitar' }, [19, 6, 3]);
    expect(ev(r, 'bronze.rang')).toMatchObject({ creatureId: 'mo', attackerId: 'g', amount: 5 });
    expect(t.c('mo').hp).toBe(hp - 3);
    expect(t.c('g').hp).toBe(25);
    expect(t.c('mo').turn.reactionUsed).toBe(true);
    expect(t.c('mo').usesSpent?.ki).toBe(1);
    replays(t);
  });

  it('Great Bell: the action and 3 ki, once a short rest: foes within 20 ft take 4d8 thunder, Con half; failing, driven 10 ft and prone', () => {
    const t = new Table();
    t.hero('mo', 5, 1, bell());
    t.monster(mob('goblin', 'a', 40), 6, 1);
    t.monster(mob('goblin', 'b', 40), 5, 3);
    t.monster(mob('goblin', 'far', 40), 1, 4);
    t.start([20, 1, 1, 1]);
    const r = t.do({ type: 'bell.great', creatureId: 'mo' }, [2, 2, 2, 2, 1, 20], mo);
    expect(ev(r, 'bell.pealed')).toMatchObject({ targets: ['a', 'b'], action: true });
    expect(t.c('a').hp).toBe(32);
    expect(t.c('a').conditions).toContain('prone');
    expect(t.c('a').pos).toEqual(sq(8, 1));
    expect(t.c('b').hp).toBe(36);
    expect(t.c('b').conditions).not.toContain('prone');
    expect(t.c('far').hp).toBe(40);
    expect(t.c('mo').usesSpent).toMatchObject({ ki: 3, 'great-bell': 1 });
    expect(t.c('mo').turn.actionUsed).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    for (const id of ['a', 'b', 'far']) t.do({ type: 'turn.end', creatureId: id });
    expect(t.refuse({ type: 'bell.great', creatureId: 'mo' }, mo)).toBe('invalid');
    replays(t);
  });
});

describe('The Lantern Moth', () => {
  const moth = (ki = 3) => {
    const m = monk({}, ki);
    return { ...m, sheet: { ...m.sheet, traits: { ...m.sheet.traits, lanternMoth: { lantern: true, moth: true, flare: { uses: 1 } } } } };
  };

  it('Inner Lantern: a bonus action opens it (light, and the lure); Moth to the Flame darts at a foe that hits another and strikes', () => {
    const t = new Table();
    t.hero('mo', 1, 1, moth());
    t.hero('al', 5, 1);
    t.monster(mob('goblin', 'g', 30), 4, 1);
    t.start([20, 10, 1]);
    const r = t.do({ type: 'lantern', creatureId: 'mo', open: true }, [], mo);
    expect(ev(r, 'lantern.set')).toMatchObject({ open: true, bonus: true });
    expect(t.c('mo').lanternLit).toBe(true);
    expect(t.c('mo').light).toBe('inner-lantern');
    expect(t.c('mo').turn.bonusUsed).toBe(true);
    expect(t.refuse({ type: 'lantern', creatureId: 'mo', open: true }, mo)).toBe('invalid');
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    t.do({ type: 'turn.end', creatureId: 'al' }, [], player('al'));
    /* The goblin, 15 ft from the monk, attacks the ally: lured (two dice, the lower); it hits for 3; the monk darts 10 ft and strikes for 5. */
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'al', attackId: 'scimitar' }, [19, 18, 1, 15, 2]);
    const rolls = hit.filter((e) => e.event.type === 'attack.rolled').map((e) => e.event as { attackerId: string; disadvantage: string[]; reaction: boolean });
    expect(rolls[0]).toMatchObject({ attackerId: 'g' });
    expect(rolls[0]!.disadvantage.join()).toMatch(/lantern/);
    expect(ev(hit, 'moth.darted')).toMatchObject({ creatureId: 'mo', targetId: 'g', forId: 'al' });
    expect(rolls[1]).toMatchObject({ attackerId: 'mo', reaction: true });
    expect(t.c('mo').pos).not.toEqual(sq(1, 1));
    expect(withinFt(t.c('mo'), t.c('g'), 5)).toBe(true);
    expect(t.c('g').hp).toBe(25);
    expect(t.c('mo').turn.reactionUsed).toBe(true);
    expect(t.c('mo').usesSpent?.ki).toBe(1);
    replays(t);
  });

  it('Flare: the action and 3 ki; a failed Wisdom save pulls 15 ft, blinds until the end of the monk’s next turn, and draws for a minute', () => {
    const t = new Table();
    t.hero('mo', 1, 1, moth());
    t.monster(mob('goblin', 'a', 40), 5, 1);
    t.monster(mob('goblin', 'b', 40), 1, 4);
    t.start([20, 1, 1]);
    const r = t.do({ type: 'lantern.flare', creatureId: 'mo' }, [1, 20], mo);
    expect(ev(r, 'lantern.flared')).toMatchObject({ targets: ['a', 'b'], action: true });
    expect(t.c('a').pos).toEqual(sq(2, 1));
    expect(t.c('a').conditions).toContain('blinded');
    expect(t.c('a').drawnTo).toBe('mo');
    expect(t.c('b').drawnTo).toBeUndefined();
    expect(t.c('b').pos).toEqual(sq(1, 4));
    expect(t.c('mo').usesSpent).toMatchObject({ ki: 3, flare: 1 });
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    /* Its own turn ends: the Wisdom save again (20) shakes the draw; the blindness lasts to the end of the monk's next turn. */
    t.do({ type: 'turn.end', creatureId: 'a' }, [20]);
    expect(t.c('a').drawnTo).toBeUndefined();
    expect(t.c('a').conditions).toContain('blinded');
    t.do({ type: 'turn.end', creatureId: 'b' });
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    expect(t.c('a').conditions).not.toContain('blinded');
    t.do({ type: 'turn.end', creatureId: 'a' });
    t.do({ type: 'turn.end', creatureId: 'b' });
    expect(t.refuse({ type: 'lantern.flare', creatureId: 'mo' }, mo)).toBe('invalid');
    replays(t);
  });
});

describe('The Serpent', () => {
  const serpent = (reachFt = 5, ki = 4) => {
    const m = monk({}, ki);
    return {
      ...m,
      attacks: [SWORD, { ...UNARMED, reachFt }],
      sheet: { ...m.sheet, traits: { ...m.sheet.traits, serpent: { venom: true, fangs: { uses: 1 } } } },
    };
  };

  it('Venom Fang: readied, the next unarmed hit spends 1 ki for 2d6 poison and a Constitution save against being poisoned; once a turn', () => {
    const t = new Table();
    t.hero('mo', 1, 1, serpent());
    t.monster(mob('goblin', 'g', 40), 2, 1);
    t.start([20, 1]);
    t.do({ type: 'venom.ready', creatureId: 'mo', on: true }, [], mo);
    expect(t.c('mo').effects.some((fx) => fx.mods.venomReady)).toBe(true);
    /* Hit (15), 1d4 = 2 (+3), 2d6 poison = 3 + 4; the goblin's save is a 5: poisoned. */
    const r = t.do({ type: 'attack', attackerId: 'mo', targetId: 'g', attackId: 'unarmed' }, [15, 2, 3, 4, 5], mo);
    expect(ev(r, 'venom.bit')).toMatchObject({ creatureId: 'mo', targetId: 'g', free: false });
    expect(t.c('g').hp).toBe(28);
    expect(t.c('g').conditions).toContain('poisoned');
    expect(t.c('mo').usesSpent?.ki).toBe(1);
    expect(t.c('mo').effects.some((fx) => fx.mods.venomReady)).toBe(false);
    expect(t.c('mo').turn.venomed).toBe(true);
    /* Readied again, it waits for the next turn: once a turn. */
    t.do({ type: 'venom.ready', creatureId: 'mo', on: true }, [], mo);
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    expect(t.c('g').conditions).toContain('poisoned');
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    expect(t.c('g').conditions).not.toContain('poisoned');
    replays(t);
  });

  it('Thousand Fangs: the action and 3 ki, an unarmed strike at every foe in reach, each hit venomed for no ki; once a short rest', () => {
    const t = new Table();
    t.hero('mo', 1, 1, serpent(10));
    t.monster(mob('goblin', 'a', 40), 2, 1);
    t.monster(mob('goblin', 'b', 40), 1, 3);
    t.monster(mob('goblin', 'c', 40), 5, 3);
    t.start([20, 1, 1, 1]);
    const r = t.do({ type: 'fangs', creatureId: 'mo' }, [15, 2, 3, 4, 5, 15, 2, 3, 4, 20], mo);
    expect(ev(r, 'fangs.struck')).toMatchObject({ targets: ['a', 'b'], action: true });
    expect(r.filter((e) => e.event.type === 'venom.bit').map((e) => (e.event as { free: boolean }).free)).toEqual([true, true]);
    expect(t.c('a').hp).toBe(28);
    expect(t.c('b').hp).toBe(28);
    expect(t.c('c').hp).toBe(40);
    expect(t.c('a').conditions).toContain('poisoned');
    expect(t.c('b').conditions).not.toContain('poisoned');
    expect(t.c('mo').usesSpent).toMatchObject({ ki: 3, 'thousand-fangs': 1 });
    expect(t.c('mo').turn.actionUsed).toBe(true);
    expect(t.c('mo').turn.venomed).toBeFalsy();
    t.do({ type: 'turn.end', creatureId: 'mo' }, [], mo);
    for (const id of ['a', 'b', 'c']) t.do({ type: 'turn.end', creatureId: id });
    expect(t.refuse({ type: 'fangs', creatureId: 'mo' }, mo)).toBe('invalid');
    replays(t);
  });
});
