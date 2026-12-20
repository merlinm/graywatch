import { describe, expect, it } from 'vitest';
import { boardOf, checkPath, monster, monsterInit } from '../src';
import { ev, GM, player, sq, Table, WIZARD } from './helpers';

/* The ranger's own (SRD): Land's Stride, Primeval Awareness. */

const ra = player('ra');

describe('Primeval Awareness', () => {
  it('the action and a slot: the kinds sensed on the map, not where or how many', () => {
    const t = new Table();
    t.hero('ra', 1, 1, { sheet: { traits: { primevalAwareness: true } }, spellcasting: { ...WIZARD, slots: [0, 2, 1, 0, 0, 0, 0, 0, 0, 0] } });
    t.monster(monsterInit(monster('zombie')!, { id: 'z' }), 8, 1, { hidden: true });
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 8, 3);
    t.start([20, 1, 1]);
    const r = t.do({ type: 'primeval.awareness', creatureId: 'ra' }, [], ra);
    /* The lowest slot left; the hidden zombie counts, the goblin is no kind it senses. */
    expect(ev(r, 'awareness.sensed')).toMatchObject({ level: 1, types: ['undead'], cost: 'action' });
    expect(t.c('ra').slotsUsed[1]).toBe(1);
    expect(t.c('ra').turn.actionUsed).toBe(true);
    expect(t.refuse({ type: 'primeval.awareness', creatureId: 'ra' }, ra)).toBe('no_action');
    t.do({ type: 'combat.end' });
    expect(t.refuse({ type: 'primeval.awareness', creatureId: 'ra', level: 3 }, ra)).toBe('no_slot');
    expect(ev(t.do({ type: 'primeval.awareness', creatureId: 'ra', level: 2 }, [], ra), 'awareness.sensed')).toMatchObject({ level: 2, cost: 'none' });
  });
});

describe("Land's Stride", () => {
  it("the map's own rough ground and shallow water cost no extra; ice still does", () => {
    const rows = ['#########', '#.,,~~=.#', '#.,,~~=.#', '#########'];
    const t = new Table({ rows });
    t.hero('ra', 1, 1, { sheet: { traits: { landsStride: true } } });
    t.hero('ana', 1, 2);
    const b = boardOf(t.w);
    /* The same walk: the ranger saves the 20 ft the four rough squares add, and pays for the ice like anyone. */
    const ranger = checkPath(b, b.creatures['ra']!, [sq(6, 1)]).costFt;
    const other = checkPath(b, b.creatures['ana']!, [sq(6, 2)]).costFt;
    expect(other - ranger).toBe(20);
    expect(ranger).toBeGreaterThan(25);
  });
});

/* The Hunter's choices (SRD), Wyrmstalker and Fogwalker. */

const HALL = [
  '######################',
  '#....................#',
  '#....................#',
  '#....................#',
  '#....................#',
  '######################',
];
const HUNT = { dc: 13 };
const gob = (id: string, hp = 40) => monsterInit(monster('goblin')!, { id, hp });
const bear = (id: string) => monsterInit(monster('brown-bear')!, { id });
function ranger(t: Table, x: number, y: number, hunt: object, o: { attacks?: object[] } = {}) {
  t.hero('ra', x, y, { sheet: { traits: { hunt: { ...HUNT, ...hunt } } }, ...(o.attacks ? { attacks: o.attacks as never } : {}) });
}
/** Ends turns until it is `id`'s turn. */
function roundTo(t: Table, id: string) {
  do t.do({ type: 'turn.end', creatureId: t.current! }, [], t.current === 'ra' ? ra : GM);
  while (t.current !== id);
}

describe('Hunter', () => {
  it('Horde Breaker: once a turn, after a weapon attack, one more at a second creature within 5 ft of the first', () => {
    const t = new Table({ rows: HALL });
    ranger(t, 1, 1, { hordeBreaker: true });
    t.monster(gob('g'), 2, 1);
    t.monster(gob('g2'), 2, 2);
    t.monster(gob('far'), 9, 3);
    t.start([20, 1, 1, 1]);
    const sword = t.c('ra').attacks[0]!.id;
    expect(t.refuse({ type: 'horde.break', creatureId: 'ra', targetId: 'g2', attackId: sword }, ra)).toBe('invalid');
    t.do({ type: 'attack', attackerId: 'ra', targetId: 'g', attackId: sword }, [15, 4], ra);
    expect(t.refuse({ type: 'horde.break', creatureId: 'ra', targetId: 'g', attackId: sword }, ra)).toBe('invalid');
    expect(t.refuse({ type: 'horde.break', creatureId: 'ra', targetId: 'far', attackId: sword }, ra)).toBe('out_of_range');
    t.do({ type: 'horde.break', creatureId: 'ra', targetId: 'g2', attackId: sword }, [15, 4], ra);
    expect(t.c('g2').hp).toBe(33);
    expect(t.c('ra').turn.attacksMade).toBe(1);
    expect(t.c('ra').turn.usedOnce).toContain('horde');
    expect(t.refuse({ type: 'horde.break', creatureId: 'ra', targetId: 'g2', attackId: sword }, ra)).toBe('invalid');
  });

  it("Giant Killer: on a Large creature's turn, once it has attacked the Hunter from within 5 ft, the reaction strikes back", () => {
    const t = new Table({ rows: HALL });
    ranger(t, 1, 2, { giantKiller: true });
    t.monster(bear('b'), 3, 2);
    t.monster(gob('g'), 1, 4);
    t.start([1, 20, 1]);
    expect(t.current).toBe('b');
    expect(t.refuse({ type: 'giant.kill', creatureId: 'ra', targetId: 'b' }, ra)).toBe('invalid');
    /* The bite misses (5 + 6 against AC 16). */
    t.do({ type: 'attack', attackerId: 'b', targetId: 'ra', attackId: t.c('b').attacks[0]!.id }, [5]);
    const r = t.do({ type: 'giant.kill', creatureId: 'ra', targetId: 'b' }, [15, 4], ra);
    expect(ev(r, 'reaction.used')).toMatchObject({ creatureId: 'ra', name: 'Giant Killer' });
    expect(t.c('b').hp).toBe(27);
    expect(t.refuse({ type: 'giant.kill', creatureId: 'ra', targetId: 'b' }, ra)).toBe('no_action');
  });

  it('Multiattack Defense: once a creature hits the Hunter, its other attacks that turn face +4 AC', () => {
    const t = new Table({ rows: HALL });
    ranger(t, 1, 2, { multiDefense: true });
    t.monster(bear('b'), 3, 2);
    t.start([1, 20]);
    /* Bite: 12 + 6 = 18 hits AC 16; the claws' 12 + 6 = 18 then misses AC 20. */
    const bite = t.do({ type: 'attack', attackerId: 'b', targetId: 'ra', attackId: t.c('b').attacks[0]!.id }, [12, 4]);
    expect(ev(bite, 'defense.braced')).toMatchObject({ creatureId: 'b', targetId: 'ra' });
    const claws = t.do({ type: 'attack', attackerId: 'b', targetId: 'ra', attackId: t.c('b').attacks[1]!.id }, [12]);
    expect(ev(claws, 'attack.rolled')).toMatchObject({ targetAc: 20, outcome: 'miss' });
  });

  it('Volley: an action, a ranged attack at each creature within 10 ft of the one picked; Whirlwind Attack: a melee attack at each in reach', () => {
    const t = new Table({ rows: HALL });
    ranger(t, 1, 1, { volley: true, whirlwind: true });
    t.monster(gob('g'), 9, 1);
    t.monster(gob('g2'), 10, 2);
    t.monster(gob('g3'), 11, 1);
    t.monster(gob('far'), 18, 1);
    t.start([20, 1, 1, 1, 1]);
    const r = t.do({ type: 'hunt.volley', creatureId: 'ra', targetId: 'g' }, [2, 2, 2], ra);
    expect(r.flatMap((e) => (e.event.type === 'attack.rolled' ? [e.event.targetId] : []))).toEqual(['g', 'g2', 'g3']);
    expect(t.c('ra').turn.actionUsed).toBe(true);
    expect(t.refuse({ type: 'hunt.volley', creatureId: 'ra', targetId: 'g' }, ra)).toBe('no_action');
    const w = new Table({ rows: HALL });
    ranger(w, 2, 2, { whirlwind: true });
    w.monster(gob('g'), 1, 2);
    w.monster(gob('g2'), 3, 2);
    w.start([20, 1, 1]);
    const ww = w.do({ type: 'whirlwind', creatureId: 'ra', attackId: w.c('ra').attacks[0]!.id }, [2, 2], ra);
    expect(ww.filter((e) => e.event.type === 'attack.rolled')).toHaveLength(2);
    expect(w.c('ra').turn.actionUsed).toBe(true);
  });
});

describe('Wyrmstalker', () => {
  it('Scale-Splitter: once a turn, a weapon hit deals 1d6 more and the next attack roll on the creature has advantage', () => {
    const t = new Table({ rows: HALL });
    t.hero('ra', 1, 1, { sheet: { traits: { hunt: { ...HUNT, scaleSplitter: true } } } });
    const sword = t.c('ra').attacks[0]!;
    t.w.characters['ra']!.sheet!.attacks[0] = {
      ...sword,
      conditional: [{ id: 'scale-splitter', name: 'Scale-Splitter', dice: '1d6', type: 'piercing', oncePerTurn: true }],
    } as never;
    t.monster(gob('g'), 2, 1);
    t.start([20, 1]);
    t.do({ type: 'attack', attackerId: 'ra', targetId: 'g', attackId: sword.id }, [15, 4, 3], ra);
    expect(t.c('g').hp).toBe(30);
    expect(t.c('g').effects.find((fx) => fx.spellId === 'scale-splitter')?.mods.guided).toBe(true);
  });

  it('Bring It Down: readied, the next weapon hit deals 2d8 more; a Strength save or prone with speed 0; once a short rest', () => {
    const t = new Table({ rows: HALL });
    ranger(t, 1, 1, { bringDown: true });
    t.monster(gob('g'), 2, 1);
    t.start([20, 1]);
    t.do({ type: 'bring.ready', creatureId: 'ra', on: true }, [], ra);
    /* 1d8 4 + 3, then 2d8 5 + 5: 17; the save fails on a 2. */
    t.do({ type: 'attack', attackerId: 'ra', targetId: 'g', attackId: t.c('ra').attacks[0]!.id }, [15, 4, 5, 5, 2], ra);
    expect(t.c('g').hp).toBe(23);
    expect(t.c('g').conditions).toContain('prone');
    expect(t.c('g').effects.some((fx) => fx.spellId === 'bring-it-down' && fx.mods.speedTimes === 0)).toBe(true);
    expect(t.c('ra').usesSpent?.['bring-it-down']).toBe(1);
    expect(t.c('ra').effects.some((fx) => fx.mods.bringDown)).toBe(false);
    expect(t.refuse({ type: 'bring.ready', creatureId: 'ra', on: true }, ra)).toBe('invalid');
  });
});

describe('Fogwalker', () => {
  it('Mistwalk: a bonus action and a use, 30 ft through the mist; the next weapon attack has advantage and 1d6 more; Ghost Shot frightens', () => {
    const t = new Table({ rows: HALL });
    ranger(t, 1, 1, { mistwalk: 2, ghostShot: true });
    t.monster(gob('g'), 8, 1);
    t.start([20, 1]);
    expect(t.refuse({ type: 'mistwalk', creatureId: 'ra', point: sq(9, 1) }, ra)).toBe('out_of_range');
    t.do({ type: 'mistwalk', creatureId: 'ra', point: sq(7, 1) }, [], ra);
    expect(t.w.scene.tokens['ra']!.pos).toEqual(sq(7, 1));
    expect(t.c('ra').usesSpent?.['mistwalk']).toBe(1);
    expect(t.c('ra').turn.bonusUsed).toBe(true);
    /* Advantage: 3 and 15; 1d8 4 + 3 and the mist's 1d6 2: 9. Ghost Shot: the Wisdom save fails on a 2. */
    const r = t.do({ type: 'attack', attackerId: 'ra', targetId: 'g', attackId: t.c('ra').attacks[0]!.id }, [3, 15, 4, 2, 2], ra);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'hit' });
    expect(t.c('g').hp).toBe(31);
    expect(ev(r, 'ghost.shot')).toMatchObject({ creatureId: 'ra', targetId: 'g' });
    expect(t.c('g').conditions).toContain('frightened');
    expect(t.c('ra').effects.some((fx) => fx.mods.mistwalk)).toBe(false);
  });
});
