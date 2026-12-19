import { describe, expect, it } from 'vitest';
import { boardOf, checkPath, monster, monsterInit } from '../src';
import { ev, player, sq, Table, WIZARD } from './helpers';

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
