/* Encounters: rosters the GM prepares on a scene, one fought at a time. */

import { describe, expect, it } from 'vitest';
import { monster, monsterInit, replayScene, type SceneLogEvent } from '../src';
import { ev, player, Table } from './helpers';

const goblin = (id: string) => monsterInit(monster('goblin')!, { id });
const ana = player('ana');

/* Ana and Bo; goblins g1, g2 by the door, g3 and g4 in the next room. */
function room() {
  const t = new Table();
  t.hero('ana', 1, 1);
  t.hero('bo', 1, 3);
  t.monster(goblin('g1'), 5, 1);
  t.monster(goblin('g2'), 5, 3);
  t.monster(goblin('g3'), 8, 1);
  t.monster(goblin('g4'), 8, 3);
  return t;
}

const roster = (t: Table, id: string) => t.w.scene.encounters!.find((e) => e.id === id)!;

describe('encounters', () => {
  it('are prepared by the GM, with every character by default', () => {
    const t = room();
    expect(t.refuse({ type: 'encounter.create', name: 'Door' }, ana)).toBe('forbidden');
    const r = t.do({ type: 'encounter.create', name: 'Door', monsters: ['g1', 'g2'] });
    expect(ev(r, 'encounter.created').encounter).toEqual({ id: 'e1', name: 'Door', monsters: [], allCharacters: true, characters: [] });
    expect(roster(t, 'e1')).toMatchObject({ monsters: ['g1', 'g2'], allCharacters: true });
    t.do({ type: 'encounter.create' });
    expect(roster(t, 'e2').name).toBe('Encounter 2');
    expect(t.refuse({ type: 'encounter.create', monsters: ['ana'] })).toBe('invalid');
  });

  it('hold a monster in at most one encounter: adding it elsewhere moves it', () => {
    const t = room();
    t.do({ type: 'encounter.create', name: 'Door', monsters: ['g1', 'g2'] });
    t.do({ type: 'encounter.create', name: 'Back room', monsters: ['g3'] });
    t.do({ type: 'encounter.add', encounterId: 'e2', creatureId: 'g2' });
    expect(roster(t, 'e1').monsters).toEqual(['g1']);
    expect(roster(t, 'e2').monsters).toEqual(['g3', 'g2']);
    expect(t.refuse({ type: 'encounter.add', encounterId: 'e2', creatureId: 'g2' })).toBe('invalid');
    t.do({ type: 'encounter.remove', encounterId: 'e2', creatureId: 'g3' });
    expect(roster(t, 'e2').monsters).toEqual(['g2']);
    expect(t.refuse({ type: 'encounter.remove', encounterId: 'e2', creatureId: 'g3' })).toBe('invalid');
  });

  it('starting one rolls initiative for its roster only', () => {
    const t = room();
    t.do({ type: 'encounter.create', name: 'Door', monsters: ['g1', 'g2'] });
    t.do({ type: 'encounter.remove', encounterId: 'e1', creatureId: 'bo' });
    expect(roster(t, 'e1')).toMatchObject({ allCharacters: true, characters: ['bo'] });
    /* Placement order: ana, g1, g2. */
    const r = t.do({ type: 'combat.start', encounterId: 'e1' }, [15, 1, 10, 2, 5, 3]);
    expect(ev(r, 'combat.started')).toMatchObject({ order: ['ana', 'g1', 'g2'], encounterId: 'e1' });
    expect(t.c('bo').inCombat).toBe(false);
    expect(t.c('g3').inCombat).toBe(false);
    expect(t.refuse({ type: 'encounter.delete', encounterId: 'e1' })).toBe('wrong_mode');
  });

  it('only the characters taken in, when the GM picks them by hand', () => {
    const t = room();
    t.do({ type: 'encounter.create', monsters: ['g1'] });
    t.do({ type: 'encounter.characters', encounterId: 'e1', all: false });
    t.do({ type: 'encounter.add', encounterId: 'e1', creatureId: 'bo' });
    t.do({ type: 'combat.start', encounterId: 'e1' }, [15, 1, 10, 2]);
    expect(t.w.scene.combat!.order).toEqual(['bo', 'g1']);
  });

  it('changing the roster of the fight brings creatures in and takes them out', () => {
    const t = room();
    t.do({ type: 'encounter.create', name: 'Door', monsters: ['g1'] });
    t.do({ type: 'encounter.create', name: 'Back room', monsters: ['g3'] });
    t.do({ type: 'combat.start', encounterId: 'e1' }, [15, 1, 12, 2, 5, 3]);
    expect(t.w.scene.combat!.order).toEqual(['ana', 'bo', 'g1']);
    /* g3 runs over from the back room: it leaves that roster and rolls in. */
    const r = t.do({ type: 'encounter.add', encounterId: 'e1', creatureId: 'g3' }, [20, 4]);
    expect(t.types(r)).toEqual(['encounter.updated', 'encounter.updated', 'combat.joined']);
    expect(roster(t, 'e2').monsters).toEqual([]);
    expect(t.w.scene.combat!.order).toEqual(['g3', 'ana', 'bo', 'g1']);
    expect(t.current).toBe('ana');
    /* Taking out the creature whose turn it is starts the next turn. */
    const out = t.do({ type: 'combat.leave', creatureId: 'ana' });
    expect(t.types(out)).toEqual(['encounter.updated', 'combat.left', 'turn.started']);
    expect(roster(t, 'e1').characters).toEqual(['ana']);
    expect(t.current).toBe('bo');
    expect(t.c('ana').inCombat).toBe(false);
    /* combat.join puts her back on the roster too. */
    t.do({ type: 'combat.join', creatureId: 'ana' }, [2, 5]);
    expect(roster(t, 'e1').characters).toEqual([]);
    expect(t.w.scene.combat!.order).toEqual(['g3', 'bo', 'g1', 'ana']);
    expect(t.current).toBe('bo');
    /* A monster placed mid-fight joins the fight and its roster. */
    t.monster(goblin('g5'), 6, 2, {}, [1, 6]);
    expect(roster(t, 'e1').monsters).toEqual(['g1', 'g3', 'g5']);
  });

  it('taking out the last in the round rolls on to the next round; the last one left cannot go', () => {
    const t = room();
    t.do({ type: 'encounter.create', monsters: ['g1'] });
    t.do({ type: 'encounter.characters', encounterId: 'e1', all: false });
    t.do({ type: 'encounter.add', encounterId: 'e1', creatureId: 'ana' });
    t.do({ type: 'combat.start', encounterId: 'e1' }, [15, 1, 10, 2]);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    expect(t.current).toBe('g1');
    const r = t.do({ type: 'encounter.remove', encounterId: 'e1', creatureId: 'g1' });
    expect(t.types(r)).toEqual(['encounter.updated', 'combat.left', 'time.advanced', 'turn.started']);
    expect(t.w.scene.combat).toMatchObject({ round: 2, order: ['ana'], turnIndex: 0 });
    expect(t.refuse({ type: 'combat.leave', creatureId: 'ana' })).toBe('invalid');
  });

  it('drops a removed token from every roster, and replays', () => {
    const t = room();
    t.do({ type: 'encounter.create', monsters: ['g1', 'g2'] });
    t.do({ type: 'encounter.remove', encounterId: 'e1', creatureId: 'bo' });
    t.do({ type: 'token.remove', tokenId: 'g1' });
    t.do({ type: 'token.remove', tokenId: 'bo' });
    expect(roster(t, 'e1')).toMatchObject({ monsters: ['g2'], characters: [] });
    t.do({ type: 'encounter.rename', encounterId: 'e1', name: ' Ambush ' });
    t.do({ type: 'encounter.create' });
    t.do({ type: 'encounter.delete', encounterId: 'e1' });
    t.do({ type: 'encounter.create' });
    expect(t.w.scene.encounters!.map((e) => e.id)).toEqual(['e2', 'e3']);
    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });
});

describe('finishing an encounter', () => {
  it('marks it finished, refuses a start or a finish mid-fight, and reopens', () => {
    const t = room();
    t.do({ type: 'encounter.create', monsters: ['g1'] });
    t.do({ type: 'combat.start', encounterId: 'e1' }, [15, 1, 10, 2, 5, 3]);
    expect(t.refuse({ type: 'encounter.finish', encounterId: 'e1', finished: true })).toBe('wrong_mode');
    t.do({ type: 'combat.end' });
    t.do({ type: 'encounter.finish', encounterId: 'e1', finished: true });
    expect(roster(t, 'e1')).toMatchObject({ finished: true });
    expect(t.refuse({ type: 'combat.start', encounterId: 'e1' })).toBe('wrong_mode');
    t.do({ type: 'encounter.finish', encounterId: 'e1', finished: false });
    expect(roster(t, 'e1')).not.toHaveProperty('finished');
    t.do({ type: 'combat.start', encounterId: 'e1' }, [15, 1, 10, 2, 5, 3]);
    expect(t.refuse({ type: 'encounter.finish', encounterId: 'e1', finished: 'yes' as unknown as boolean })).toBe('invalid');
    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });
});

describe('initiative order', () => {
  it('the GM moves a creature in the order; whose turn it is stays put, and later arrivals keep the arrangement', () => {
    const t = room();
    t.do({ type: 'encounter.create', monsters: ['g1', 'g2'] });
    /* Placement order: ana, bo, g1, g2. */
    t.do({ type: 'combat.start', encounterId: 'e1' }, [15, 1, 12, 2, 10, 3, 5, 4]);
    expect(t.w.scene.combat!.order).toEqual(['ana', 'bo', 'g1', 'g2']);
    expect(t.refuse({ type: 'combat.reorder', creatureId: 'g2', index: 0 }, ana)).toBe('forbidden');
    const r = t.do({ type: 'combat.reorder', creatureId: 'g2', index: 0 });
    expect(ev(r, 'combat.reordered')).toEqual({ type: 'combat.reordered', creatureId: 'g2', order: ['g2', 'ana', 'bo', 'g1'], turnIndex: 1 });
    expect(t.current).toBe('ana');
    expect(t.refuse({ type: 'combat.reorder', creatureId: 'g2', index: 0 })).toBe('invalid');
    expect(t.refuse({ type: 'combat.reorder', creatureId: 'g2', index: 4 })).toBe('invalid');
    /* A newcomer slots in before the first lower one, and nobody else moves: 13 goes ahead of g2's 7. */
    t.do({ type: 'combat.join', creatureId: 'g3' }, [3, 9]);
    expect(t.w.scene.combat!.order).toEqual(['g2', 'ana', 'bo', 'g1', 'g3']);
    t.do({ type: 'combat.join', creatureId: 'g4' }, [11, 9]);
    expect(t.w.scene.combat!.order).toEqual(['g4', 'g2', 'ana', 'bo', 'g1', 'g3']);
    /* A new initiative moves just that creature, after any it ties with. */
    t.do({ type: 'gm.set', targetId: 'g3', set: { initiative: 14 } });
    expect(t.w.scene.combat!.order).toEqual(['g3', 'g4', 'g2', 'ana', 'bo', 'g1']);
    expect(t.current).toBe('ana');
    const events = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });

  it('the GM edits a monster in or out of combat: name, AC, hit points, speed', () => {
    const t = room();
    t.do({ type: 'gm.set', targetId: 'g1', set: { name: 'Goblin boss', ac: 17, maxHp: 21, hp: 18, speedFt: 40 } });
    expect(t.c('g1')).toMatchObject({ name: 'Goblin boss', ac: 17, maxHp: 21, hp: 18, speedFt: 40 });
    expect(t.refuse({ type: 'gm.set', targetId: 'ana', set: { ac: 30 } })).toBe('invalid');
    expect(t.refuse({ type: 'gm.set', targetId: 'g1', set: { hp: 30 } })).toBe('invalid');
  });

  it('the GM puts a token anywhere on the map, outside the rules, but not past its edge', () => {
    const t = room();
    const { width, height } = t.w.map!;
    t.do({ type: 'gm.set', targetId: 'g1', set: { pos: { x: width - 1, y: height - 1 } } });
    expect(t.c('g1').pos).toEqual({ x: width - 1, y: height - 1 });
    expect(t.refuse({ type: 'gm.set', targetId: 'g1', set: { pos: { x: width, y: 0 } } })).toBe('invalid');
    expect(t.refuse({ type: 'gm.set', targetId: 'g1', set: { pos: { x: 0, y: height } } })).toBe('invalid');
  });
});
