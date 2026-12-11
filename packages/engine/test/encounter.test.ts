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
