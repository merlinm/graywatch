import { describe, expect, it } from 'vitest';
import { monster, monsterInit, type CharacterEvent, type CreatureTraits, type SceneLogEvent } from '../src';
import { applyCharacter, replayScene } from '../src';
import { ev, player, sq, Table, WIZARD } from './helpers';

/* The paladin's Oath of Thorns (Graywatch's own): Scourged Zeal, Offering of Blood, Bear Their Wounds, Aura of Vigil. */

const pal = player('pal');
const ana = player('ana');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const HALL = [
  '##########################',
  '#........................#',
  '#........................#',
  '#........................#',
  '##########################',
];
const CD = {
  id: 'channel-divinity-paladin',
  name: 'Channel Divinity',
  summary: 'cd',
  automated: true,
  uses: { max: 1, per: 'short' as const },
  source: 'test',
};
const oath = (t: CreatureTraits, more: object = {}) => ({ sheet: { traits: t, features: [CD], ...more } });

function replays(t: Table) {
  for (const id of Object.keys(t.initial)) {
    const evs = t.log.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
    expect(evs.reduce((s, e) => applyCharacter(s, e), t.initial[id]!)).toEqual(t.w.characters[id]);
  }
  const sceneEvents = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
  expect(replayScene(t.w.scene.id, sceneEvents)).toEqual(t.w.scene);
}

describe('the Oath of Thorns', () => {
  it("Scourged Zeal: hurt, the paladin's melee hits deal 1d6 more piercing until the end of its next turn", () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.hero('pal', 2, 1, oath({ scourgedZeal: '1d6' }));
    t.start([20, 1]);
    const zeal = () => t.c('pal').effects.find((fx) => fx.spellId === 'scourged-zeal');
    expect(zeal()).toBeUndefined();
    t.do({ type: 'attack', attackerId: 'g', targetId: 'pal', attackId: t.c('g').attacks[0]!.id }, [18, 5]);
    expect(zeal()).toBeTruthy();
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Longsword 4, zeal 3, +3. */
    const r = t.do({ type: 'attack', attackerId: 'pal', targetId: 'g', attackId: 'longsword' }, [15, 4, 3], pal);
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 10 });
    expect(ev(r, 'damage.dealt').parts).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'piercing', applied: 3 })]));
    t.do({ type: 'turn.end', creatureId: 'pal' }, [], pal);
    expect(zeal()).toBeUndefined();
    replays(t);
  });

  it('Scourged Zeal does not ride a ranged attack', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.hero('pal', 2, 1, oath({ scourgedZeal: '1d6' }));
    t.start([20, 1]);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'pal', attackId: t.c('g').attacks[0]!.id }, [18, 5]);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Shortbow at disadvantage beside the goblin, 4 +1: no zeal die. */
    const r = t.do({ type: 'attack', attackerId: 'pal', targetId: 'g', attackId: 'shortbow' }, [15, 15, 4], pal);
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 5 });
  });

  it('Offering of Blood: the paladin bleeds its level, never below 1, and each ally within 30 ft regains that much', () => {
    const t = new Table({ rows: HALL });
    t.hero('pal', 2, 1, oath({ offering: { amount: 3 } }));
    t.hero('ana', 3, 1, { hp: 10 });
    t.hero('bo', 20, 1, { hp: 10 }); /* 90 ft off */
    t.monster(mob('goblin', 'g', 5), 4, 1);
    t.start([20, 15, 10, 5]);
    const r = t.do({ type: 'offering.give', creatureId: 'pal' }, [], pal);
    expect(ev(r, 'offering.given')).toMatchObject({ creatureId: 'pal', amount: 3, healed: ['ana'] });
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'channel-divinity', used: 1 });
    expect(t.c('pal').hp).toBe(17);
    expect(t.c('ana').hp).toBe(13);
    expect(t.c('bo').hp).toBe(10);
    expect(t.c('g').hp).toBe(5);
    expect(t.c('pal').turn.actionUsed).toBe(true);
    expect(t.refuse({ type: 'offering.give', creatureId: 'pal' }, pal)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'pal' }, [], pal);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'bo' }, [], player('bo'));
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* One use a rest. */
    expect(t.refuse({ type: 'offering.give', creatureId: 'pal' }, pal)).toBe('invalid');
    replays(t);
  });

  it('Offering of Blood leaves the paladin at 1 hit point, and needs one to spare', () => {
    const t = new Table({ rows: HALL });
    t.hero('pal', 2, 1, { hp: 2, ...oath({ offering: { amount: 5 } }) });
    t.hero('ana', 3, 1, { hp: 10 });
    t.start([20, 15]);
    expect(ev(t.do({ type: 'offering.give', creatureId: 'pal' }, [], pal), 'offering.given')).toMatchObject({ amount: 1 });
    expect(t.c('pal').hp).toBe(1);
    expect(t.c('ana').hp).toBe(11);

    const u = new Table({ rows: HALL });
    u.hero('pal', 2, 1, { hp: 1, ...oath({ offering: { amount: 5 } }) });
    u.start([20]);
    expect(u.refuse({ type: 'offering.give', creatureId: 'pal' }, pal)).toBe('invalid');
  });

  it("Bear Their Wounds: the paladin takes an ally's damage in its place, through its own resistance, for its reaction and Channel Divinity", () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.hero('ana', 2, 1);
    t.hero('pal', 5, 1, oath({ bearWounds: true }, { resist: ['slashing'] }));
    t.start([20, 15, 10]);
    const scimitar = t.c('g').attacks[0]!.id;
    /* Scimitar 5 +2 = 7, halved to 3 by the paladin's resistance. */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: scimitar }, [18, 5]);
    expect(ev(r, 'reaction.used')).toMatchObject({ creatureId: 'pal', name: 'Bear Their Wounds', forId: 'ana' });
    expect(ev(r, 'wounds.borne')).toMatchObject({ creatureId: 'pal', forId: 'ana' });
    expect(ev(r, 'uses.spent')).toMatchObject({ targetId: 'pal', featureId: 'channel-divinity', used: 1 });
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'pal', total: 3 });
    expect(t.c('ana').hp).toBe(20);
    expect(t.c('pal').hp).toBe(17);
    expect(t.c('pal').turn.reactionUsed).toBe(true);
    /* Spent: the next blow lands on her. */
    for (const id of ['g', 'ana', 'pal']) t.do({ type: 'turn.end', creatureId: id }, [], id === 'g' ? undefined : player(id));
    const r2 = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: scimitar }, [18, 5]);
    expect(ev(r2, 'wounds.borne')).toBeUndefined();
    expect(t.c('ana').hp).toBe(13);
    replays(t);
  });

  it('Bear Their Wounds stays off when switched off, or when the ally is beyond 30 ft', () => {
    const off = new Table({ rows: HALL });
    off.monster(mob('goblin', 'g', 80), 3, 1);
    off.hero('ana', 2, 1);
    off.hero('pal', 5, 1, { ...oath({ bearWounds: true }), reactionOrders: { 'bear-wounds': 'never' } });
    off.start([20, 15, 10]);
    off.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: off.c('g').attacks[0]!.id }, [18, 5]);
    expect(off.c('ana').hp).toBe(13);

    const far = new Table({ rows: HALL });
    far.monster(mob('goblin', 'g', 80), 3, 1);
    far.hero('ana', 2, 1);
    far.hero('pal', 12, 1, oath({ bearWounds: true }));
    far.start([20, 15, 10]);
    far.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: far.c('g').attacks[0]!.id }, [18, 5]);
    expect(far.c('ana').hp).toBe(13);
    expect(far.c('pal').hp).toBe(20);
  });

  it("Aura of Vigil: a foe starting its turn within 10 ft takes the paladin's Charisma modifier in piercing", () => {
    const t = new Table({ rows: HALL });
    t.hero('pal', 2, 1, oath({ vigil: { amount: 3 } }));
    t.monster(mob('goblin', 'g', 20), 4, 1);
    t.monster(mob('goblin', 'h', 20), 10, 1); /* 40 ft off */
    t.start([20, 15, 10]);
    t.do({ type: 'turn.end', creatureId: 'pal' }, [], pal);
    expect(t.c('g').hp).toBe(17);
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.c('h').hp).toBe(20);
    replays(t);
  });

  it('Aura of Vigil: the dying within 10 ft roll death saves with advantage, and type two dice', () => {
    const rolls = { saves: 'player', attacks: 'engine', initiative: 'engine', checks: 'manual', spellDamage: 'engine' } as const;
    const t = new Table({ rows: HALL, settings: { reactionTimeoutSec: 30, players: { [ana.userId]: rolls } } });
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.hero('ana', 2, 1, { hp: 5 });
    t.hero('pal', 2, 2, oath({ vigil: { amount: 3 } }));
    t.start([20, 15, 10]);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: t.c('g').attacks[0]!.id }, [18, 6]);
    t.now = 1000;
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.w.scene.deathSave).toMatchObject({ creatureId: 'ana' });
    expect(t.refuse({ type: 'death.roll', creatureId: 'ana', natural: [14] }, ana)).toBe('invalid');
    const r = t.do({ type: 'death.roll', creatureId: 'ana', natural: [3, 14] }, [], ana);
    expect(ev(r, 'death.save')).toMatchObject({ roll: { mode: 'advantage', natural: 14 }, successes: 1 });
    replays(t);
  });
});

describe('the Oath of the Radiant Star', () => {
  it('Illuminated Bulwark: a conscious paladin is neither pushed nor knocked prone', () => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: { ...WIZARD, spells: [...WIZARD.spells, 'srd51:spell:thunderwave'] } }, { side: 'foe' });
    t.hero('pal', 2, 1, oath({ illuminatedBulwark: true }));
    t.monster(mob('wolf', 'w'), 1, 2); /* beside the paladin, out of the cube */
    t.start([20, 15, 10]);
    /* 2d8 = 2; the paladin fails its Con save (5 + 2 vs 13) and stays put. */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'thunderwave', toward: sq(8, 1) }, [1, 1, 5], player('wiz'));
    expect(ev(r, 'pushed')).toBeUndefined();
    expect(t.c('pal').pos).toEqual(sq(2, 1));
    expect(t.c('pal').hp).toBe(18);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], player('wiz'));
    t.do({ type: 'turn.end', creatureId: 'pal' }, [], pal);
    /* The wolf's bite hits (Pack Tactics: two d20s) and the Str save fails, but nothing knocks the paladin down. */
    const bite = t.do({ type: 'attack', attackerId: 'w', targetId: 'pal', attackId: 'bite' }, [18, 18, 2, 2, 1]);
    expect(ev(bite, 'condition.added')).toBeUndefined();
    expect(t.c('pal').conditions).toEqual([]);
  });

  it('Nova: foes within 10 ft save; a failure takes 2d8 + the paladin level radiant and is blinded, a success half', () => {
    const t = new Table({ rows: HALL });
    t.hero('pal', 2, 1, oath({ nova: { bonus: 3 } }));
    t.hero('ana', 1, 1);
    t.monster(mob('goblin', 'g1', 40), 3, 1);
    t.monster(mob('goblin', 'g2', 40), 4, 1);
    t.monster(mob('goblin', 'g3', 40), 6, 1); /* 20 ft off */
    t.start([20, 15, 10, 5, 1]);
    /* 2d8 = 8, +3; DC 10 (8 + 2 + Cha 0): g1 rolls 5 and fails, g2 rolls 19 and saves. */
    const r = t.do({ type: 'nova', creatureId: 'pal' }, [4, 4, 5, 19], pal);
    expect(ev(r, 'nova.burst')).toMatchObject({ creatureId: 'pal', foes: ['g1', 'g2'] });
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'channel-divinity', used: 1, reason: 'Nova' });
    expect([t.c('g1').hp, t.c('g2').hp, t.c('g3').hp, t.c('ana').hp]).toEqual([29, 35, 40, 20]);
    expect(t.c('g1').conditions).toContain('blinded');
    expect(t.c('g2').conditions).not.toContain('blinded');
    expect(t.c('pal').turn.actionUsed).toBe(true);
    for (const id of ['pal', 'ana', 'g1', 'g2', 'g3']) t.do({ type: 'turn.end', creatureId: id }, [], id === 'pal' || id === 'ana' ? player(id) : undefined);
    expect(t.refuse({ type: 'nova', creatureId: 'pal' }, pal)).toBe('invalid');
    replays(t);
  });

  it("Guiding Star: the paladin's reaction turns an ally's near miss into a hit, 1d8 radiant more", () => {
    const t = new Table({ rows: HALL });
    t.hero('ana', 2, 1);
    t.hero('pal', 4, 1, oath({ guidingStar: { bonus: 3, dice: '1d8' } }));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 15, 10]);
    /* 8 + 5 = 13 against AC 15: 2 short, within the +3. Longsword 4 + 3, the star's 5. */
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [8, 4, 5], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'hit', total: 16, guided: { creatureId: 'pal', bonus: 3 } });
    expect(ev(r, 'reaction.used')).toMatchObject({ creatureId: 'pal', name: 'Guiding Star', forId: 'ana' });
    expect(ev(r, 'uses.spent')).toMatchObject({ targetId: 'pal', featureId: 'channel-divinity', used: 1 });
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 12 });
    expect(t.c('pal').turn.reactionUsed).toBe(true);
    replays(t);
  });

  it('Guiding Star lets a miss stand that its bonus cannot reach, and stays off when switched off', () => {
    const t = new Table({ rows: HALL });
    t.hero('ana', 2, 1);
    t.hero('pal', 4, 1, oath({ guidingStar: { bonus: 3, dice: '1d8' } }));
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 15, 10]);
    /* 5 + 5 = 10: 5 short. */
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [5], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'miss' });
    expect(ev(r, 'reaction.used')).toBeUndefined();

    const off = new Table({ rows: HALL });
    off.hero('ana', 2, 1);
    off.hero('pal', 4, 1, { ...oath({ guidingStar: { bonus: 3, dice: '1d8' } }), reactionOrders: { 'guiding-star': 'never' } });
    off.monster(mob('goblin', 'g', 40), 3, 1);
    off.start([20, 15, 10]);
    expect(ev(off.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [8], ana), 'attack.rolled')).toMatchObject({
      outcome: 'miss',
    });
  });

  it('Aura of Gravity: a foe starting its turn within 10 ft moves at half speed that turn', () => {
    const t = new Table({ rows: HALL });
    t.hero('pal', 2, 1, oath({ gravity: { rangeFt: 10 } }));
    t.monster(mob('goblin', 'g', 20), 4, 1);
    t.monster(mob('goblin', 'h', 20), 10, 1); /* 40 ft off */
    t.start([20, 15, 10]);
    const pulled = (id: string) => t.c(id).effects.some((fx) => fx.spellId === 'aura-of-gravity' && fx.mods.speedTimes === 0.5);
    t.do({ type: 'turn.end', creatureId: 'pal' }, [], pal);
    expect(pulled('g')).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(pulled('g')).toBe(false);
    expect(pulled('h')).toBe(false);
    replays(t);
  });
});
