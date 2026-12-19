import { describe, expect, it } from 'vitest';
import { monster, monsterInit } from '../src';
import { ev, player, Table, WIZARD } from './helpers';

/* The druid's own (SRD): Wild Shape. */

const dr = player('dr');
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
