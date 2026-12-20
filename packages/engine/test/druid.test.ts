import { describe, expect, it } from 'vitest';
import { monster, monsterInit } from '../src';
import { ev, GM, player, sq, Table, WIZARD } from './helpers';

/* The druid's own (SRD): Wild Shape. */

const dr = player('dr');

/** Ends turns until it is `id`'s turn again. */
function roundTo(t: Table, id: string) {
  do t.do({ type: 'turn.end', creatureId: t.current! }, [], t.current === 'dr' ? dr : GM);
  while (t.current !== id);
}
const WOLF = 'srd51:monster:wolf';
const LOW = { maxCr: 0.25, fly: false, swim: false, hours: 1, uses: 2 };

function druid(t: Table, o: { hp?: number; ws?: typeof LOW } = {}) {
  t.hero('dr', 1, 1, { hp: o.hp ?? 20, sheet: { traits: { wildShape: o.ws ?? LOW } }, spellcasting: WIZARD });
}

describe('Wild Shape', () => {
  it("an action and a use: the beast's body, numbers and picture; back again as a bonus action", () => {
    const t = new Table();
    druid(t);
    t.start([20]);
    const r = t.do({ type: 'wild.shape', creatureId: 'dr', monsterId: WOLF }, [], dr);
    expect(ev(r, 'shape.changed')).toMatchObject({ into: 'Wolf', cost: 'action' });
    const w = t.c('dr');
    expect(w.form).toMatchObject({ monsterId: WOLF, hp: 11, maxHp: 11 });
    expect(w).toMatchObject({ hp: 11, maxHp: 11, ac: 13, speedFt: 40, creatureType: 'beast', art: 'builtin/wolf.svg' });
    expect(w.abilities).toMatchObject({ str: 12, dex: 15, con: 12 });
    expect(w.attacks.map((a) => a.id)).toEqual(['bite']);
    expect(w.usesSpent?.['wild-shape']).toBe(1);
    expect(w.turn.actionUsed).toBe(true);
    /* No spells in a wolf's shape. */
    expect(t.refuse({ type: 'cast', casterId: 'dr', spellId: 'srd51:spell:magic-missile', targets: [] }, dr)).toBe('invalid');
    const back = t.do({ type: 'wild.shape', creatureId: 'dr', monsterId: null }, [], dr);
    expect(ev(back, 'shape.changed')).toMatchObject({ into: null, cost: 'bonus' });
    expect(t.c('dr')).toMatchObject({ hp: 20, form: null });
    expect(t.c('dr').turn.bonusUsed).toBe(true);
  });

  it('only beasts the level allows, and only as many times as it has uses', () => {
    const t = new Table();
    druid(t, { ws: { ...LOW, uses: 1 } });
    /* A brown bear is challenge 1; a hawk flies; a goblin is no beast. */
    for (const id of ['srd51:monster:brown-bear', 'srd51:monster:hawk', 'srd51:monster:goblin'])
      expect(t.refuse({ type: 'wild.shape', creatureId: 'dr', monsterId: id }, dr)).toBe('invalid');
    t.do({ type: 'wild.shape', creatureId: 'dr', monsterId: WOLF }, [], dr);
    expect(t.refuse({ type: 'wild.shape', creatureId: 'dr', monsterId: WOLF }, dr)).toBe('invalid');
    t.do({ type: 'wild.shape', creatureId: 'dr', monsterId: null }, [], dr);
    expect(t.refuse({ type: 'wild.shape', creatureId: 'dr', monsterId: WOLF }, dr)).toBe('invalid');
  });

  it('the beast takes the damage; past its last hit point the rest falls on the druid', () => {
    const t = new Table();
    druid(t);
    t.monster(monsterInit(monster('orc')!, { id: 'o' }), 2, 1);
    t.do({ type: 'wild.shape', creatureId: 'dr', monsterId: WOLF }, [], dr);
    t.start([20, 1]);
    t.do({ type: 'turn.end', creatureId: 'dr' }, [], dr);
    /* The orc's greataxe: 1d12 + 3, here 15 against the wolf's 11. */
    const r = t.do({ type: 'attack', attackerId: 'o', targetId: 'dr', attackId: t.c('o').attacks[0]!.id }, [19, 12]);
    expect(ev(r, 'shape.changed')).toMatchObject({ into: null, reason: 'the wolf dropped to 0 HP' });
    expect(t.c('dr')).toMatchObject({ form: null, hp: 16 });
  });

  it('healing in the shape heals the beast; and the hours run out', () => {
    const t = new Table();
    druid(t, { hp: 15 });
    t.do({ type: 'wild.shape', creatureId: 'dr', monsterId: WOLF }, [], dr);
    t.do({ type: 'gm.set', targetId: 'dr', set: { hp: 4 } });
    expect(t.c('dr')).toMatchObject({ hp: 4, form: { hp: 4 } });
    t.do({ type: 'gm.mass', op: 'heal', creatureIds: ['dr'], amount: 3 });
    expect(t.c('dr').hp).toBe(7);
    t.do({ type: 'time.advance', seconds: 3600 });
    expect(t.c('dr')).toMatchObject({ form: null, hp: 15 });
  });
});

/* The druid circles: Ash, Stone, Wild Heart, Hive. */

const CIRCLE = { dc: 13, hit: 5, wis: 3, level: 6 };
const HALL = ['######################', '#....................#', '#....................#', '#....................#', '######################'];
const gob = (id: string, hp = 40) => monsterInit(monster('goblin')!, { id, hp });
function circleDruid(t: Table, x: number, y: number, circle: object, o: { hp?: number; maxHp?: number } = {}) {
  t.hero('dr', x, y, { hp: o.hp ?? 20, maxHp: o.maxHp ?? 20, sheet: { traits: { wildShape: LOW, circle: { ...CIRCLE, ...circle } } }, spellcasting: WIZARD });
}

describe('Circle of Ash', () => {
  it('Green After Fire: once a turn, fire dealt mends the most hurt of its side within 30 ft', () => {
    const t = new Table({ rows: HALL });
    circleDruid(t, 1, 1, { green: true });
    t.hero('a', 2, 1, { hp: 5 });
    t.hero('b', 3, 1, { hp: 15 });
    t.monster(gob('g'), 6, 1);
    t.start([20, 1, 1, 1]);
    /* Fire Bolt: 18 hits, 2d10 = 10 fire; the most hurt (a) regains 3. */
    const r = t.do({ type: 'cast', casterId: 'dr', spellId: 'fire-bolt', targets: ['g'] }, [18, 5, 5], dr);
    expect(ev(r, 'green.grown')).toMatchObject({ creatureId: 'dr', targetId: 'a' });
    expect(t.c('a').hp).toBe(8);
    expect(t.c('dr').turn.usedOnce).toContain('green');
  });

  it('Phoenix Seed: a drop to 0 rises with half its hit points, once a long rest, and burns enemies within 10 ft', () => {
    const t = new Table({ rows: HALL });
    circleDruid(t, 2, 1, { phoenix: true }, { hp: 3, maxHp: 20 });
    t.initial.dr!.live!.hp = 3;
    t.monster(gob('g', 80), 3, 1);
    t.start([1, 20]);
    /* The goblin hits for 7; the druid rises with 10, and the burst (2d8 = 9) burns the goblin. */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'dr', attackId: t.c('g').attacks[0]!.id }, [18, 5, 4, 5]);
    expect(ev(r, 'phoenix.rose')).toMatchObject({ creatureId: 'dr' });
    expect(t.c('dr').hp).toBe(10);
    expect(t.c('dr').usesSpent?.['phoenix-seed']).toBe(1);
    expect(t.c('g').hp).toBe(71);
  });
});

describe('Circle of Stone', () => {
  it('Stonefall: a Wild Shape use; enemies within 10 ft save or take 2d8 and fall prone, half on a success', () => {
    const t = new Table({ rows: HALL });
    circleDruid(t, 1, 1, { stonefall: true });
    t.monster(gob('g'), 2, 1);
    t.monster(gob('g2'), 3, 2);
    t.monster(gob('far'), 9, 1);
    t.start([20, 1, 1, 1]);
    /* 2d8 = 8; g fails (2), g2 succeeds (19). */
    t.do({ type: 'stonefall', creatureId: 'dr' }, [4, 4, 2, 19], dr);
    expect(t.c('g').hp).toBe(32);
    expect(t.c('g').conditions).toContain('prone');
    expect(t.c('g2').hp).toBe(36);
    expect(t.c('g2').conditions).not.toContain('prone');
    expect(t.c('far').hp).toBe(40);
    expect(t.c('dr').usesSpent?.['wild-shape']).toBe(1);
    expect(t.c('dr').turn.actionUsed).toBe(true);
  });

  it('Unmoved: not pushed, and resists the push of a storm surge', () => {
    const t = new Table({ rows: HALL });
    t.hero('cl', 3, 1, { sheet: { traits: { tide: { dc: 13, surge: true } } } as never });
    circleDruid(t, 4, 1, { unmoved: true });
    t.do({ type: 'storm.surge', creatureId: 'cl' }, [3, 3, 3, 2], player('cl'));
    expect(t.c('dr').pos).toEqual(sq(4, 1));
  });
});

describe('Circle of the Wild Heart', () => {
  it('Aspect of the Wild: a bonus action and a use; talons to strike with, a hide, or legs; one at a time until Twin Aspects', () => {
    const t = new Table({ rows: HALL });
    circleDruid(t, 1, 1, { aspects: 1 });
    t.monster(gob('g'), 2, 1);
    t.start([20, 1]);
    const ac = t.c('dr').ac;
    expect(t.refuse({ type: 'aspect', creatureId: 'dr', aspects: ['talons', 'hide'] }, dr)).toBe('invalid');
    t.do({ type: 'aspect', creatureId: 'dr', aspects: ['talons'] }, [], dr);
    const talons = t.c('dr').attacks.find((a) => a.id === 'talons')!;
    expect(talons).toMatchObject({ toHit: 5, damage: [{ dice: '1d8', bonus: 3, type: 'slashing' }] });
    expect(t.c('dr').turn.bonusUsed).toBe(true);
    expect(t.c('dr').usesSpent?.['wild-shape']).toBe(1);
    const hit = t.do({ type: 'attack', attackerId: 'dr', targetId: 'g', attackId: 'talons' }, [15, 6], dr);
    expect(ev(hit, 'damage.dealt')).toMatchObject({ total: 9 });

    const two = new Table({ rows: HALL });
    two.hero('dr', 1, 1, { sheet: { traits: { wildShape: LOW, circle: { ...CIRCLE, aspects: 2 } } }, spellcasting: WIZARD });
    const before = { ac: two.c('dr').ac, speed: two.c('dr').speedFt };
    two.do({ type: 'aspect', creatureId: 'dr', aspects: ['hide', 'legs'] }, [], dr);
    expect(two.c('dr').ac).toBe(before.ac + 2);
    expect(two.c('dr').speedFt).toBe(before.speed + 15);
    expect(ac).toBeGreaterThan(0);
  });

  it('Primal Roar: taking an aspect, enemies within 15 ft save or are frightened', () => {
    const t = new Table({ rows: HALL });
    circleDruid(t, 1, 1, { aspects: 2, roar: true });
    t.monster(gob('g'), 3, 1);
    t.monster(gob('far'), 9, 1);
    t.start([20, 1, 1]);
    t.do({ type: 'aspect', creatureId: 'dr', aspects: ['hide'] }, [2], dr);
    expect(t.c('g').conditions).toContain('frightened');
    expect(t.c('far').conditions).not.toContain('frightened');
  });
});

describe('Circle of the Hive', () => {
  const swarms = (t: Table) => Object.values(t.w.scene.monsters).filter((m) => m.swarm);

  it('Call the Swarm: a bonus action and a use; the swarm shares spaces, stings as a bonus action, and feeds friends with Royal Jelly', () => {
    const t = new Table({ rows: HALL });
    circleDruid(t, 1, 1, { swarms: 1, jelly: true });
    t.hero('a', 1, 3, { hp: 5 });
    t.monster(gob('g'), 6, 1);
    t.start([20, 1, 1]);
    expect(t.refuse({ type: 'swarm.call', creatureId: 'dr', points: [sq(9, 1)] }, dr)).toBe('out_of_range');
    t.do({ type: 'swarm.call', creatureId: 'dr', points: [sq(5, 1)] }, [], dr);
    const s = swarms(t)[0]!;
    expect(s).toMatchObject({ hp: 30, maxHp: 30, ac: 12, swarm: true });
    expect(t.c('dr').usesSpent?.['wild-shape']).toBe(1);
    expect(t.c('dr').turn.bonusUsed).toBe(true);
    roundTo(t, 'dr');
    /* Onto the goblin's own square, and a sting: 15 + 5 hits, 1d8 4 + 3. */
    const sting = t.do({ type: 'summon.act', summonId: s.id, point: sq(6, 1), targetId: 'g' }, [15, 4], dr);
    expect(ev(sting, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 7 });
    expect(t.w.scene.tokens[s.id]!.pos).toEqual(sq(6, 1));
    expect(t.c('dr').turn.bonusUsed).toBe(true);
    expect(t.refuse({ type: 'summon.act', summonId: s.id, targetId: 'g' }, dr)).toBe('invalid');
    roundTo(t, 'dr');
    /* Royal Jelly: sent to a friend, it feeds: 1d8 5 + 3. */
    t.do({ type: 'summon.act', summonId: s.id, point: sq(2, 3), targetId: 'a' }, [5], dr);
    expect(t.c('a').hp).toBe(13);
  });

  it('The Hive Answers: two swarms, one bonus action commands both, each once', () => {
    const t = new Table({ rows: HALL });
    circleDruid(t, 1, 1, { swarms: 2, level: 10 });
    t.monster(gob('g'), 6, 1);
    t.start([20, 1]);
    expect(t.refuse({ type: 'swarm.call', creatureId: 'dr', points: [sq(5, 1)] }, dr)).toBe('invalid');
    t.do({ type: 'swarm.call', creatureId: 'dr', points: [sq(5, 1), sq(5, 2)] }, [], dr);
    const [s1, s2] = swarms(t);
    expect(s1!.attacks[0]!.damage[0]).toMatchObject({ dice: '2d8' });
    roundTo(t, 'dr');
    t.do({ type: 'summon.act', summonId: s1!.id, targetId: 'g' }, [15, 4, 4], dr);
    const second = t.do({ type: 'summon.act', summonId: s2!.id, targetId: 'g' }, [15, 4, 4], dr);
    expect(ev(second, 'summon.acted')).toMatchObject({ cost: 'none' });
    expect(t.refuse({ type: 'summon.act', summonId: s1!.id, targetId: 'g' }, dr)).toBe('invalid');
    /* Without Royal Jelly, a swarm stings only enemies. */
    expect(t.refuse({ type: 'summon.act', summonId: s2!.id, targetId: 'dr' }, dr)).toBe('invalid');
  });
});
