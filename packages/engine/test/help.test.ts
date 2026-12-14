/* The Help action: advantage on an ally's next attack against an enemy beside the helper, or on an ally's next check. */

import { describe, expect, it } from 'vitest';
import { attackContext, monster, monsterInit, statusOf } from '../src';
import { ev, player, Table } from './helpers';

const ana = player('ana');
const bo = player('bo');
const goblin = (id: string) => monsterInit(monster('goblin')!, { id });

/* Ana and Bo beside the goblin (or Bo behind Ana, out of its reach); Ana goes first, then Bo, then the goblin. */
function fight(boBehind = false) {
  const t = new Table();
  t.hero('ana', 2, 1);
  t.hero('bo', boBehind ? 1 : 2, boBehind ? 1 : 2);
  t.monster(goblin('g'), 3, 1);
  t.start([20, 15, 5]);
  return t;
}

describe('help', () => {
  it("helping an attack: the next ally's attack on that enemy has advantage, and uses it up", () => {
    const t = fight();
    expect(t.current).toBe('ana');
    const r = t.do({ type: 'help', creatureId: 'ana', targetId: 'g' }, [], ana);
    expect(ev(r, 'help.given')).toMatchObject({ help: { helperId: 'ana', kind: 'attack', targetId: 'g' }, action: true });
    expect(t.c('ana').turn.actionUsed).toBe(true);
    expect(statusOf(t.c('g'), 0, true)[0]).toMatchObject({ label: 'Helped against', bad: true, source: { id: 'ana' } });
    /* Not for the helper itself. */
    expect(attackContext(t.board, 'ana', 'g', 'longsword').advantage).not.toContain('helped by ana');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    const ctx = attackContext(t.board, 'bo', 'g', 'longsword');
    expect(ctx.mode).toBe('advantage');
    expect(ctx.advantage.some((s) => s.startsWith('helped by'))).toBe(true);
    const hit = t.do({ type: 'attack', attackerId: 'bo', targetId: 'g', attackId: 'longsword' }, [3, 4], bo);
    expect(t.types(hit)).toContain('help.ended');
    expect(t.w.scene.helps).toEqual([]);
  });

  it("lapses as the helper's next turn starts", () => {
    const t = fight();
    t.do({ type: 'help', creatureId: 'ana', targetId: 'g' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'bo' }, [], bo);
    const r = t.do({ type: 'turn.end', creatureId: 'g' });
    expect(ev(r, 'help.ended')).toMatchObject({ reason: 'lapsed' });
    expect(t.w.scene.helps).toEqual([]);
  });

  it('refuses what the rules do not allow', () => {
    const t = fight(true);
    expect(t.refuse({ type: 'help', creatureId: 'ana', targetId: 'ana' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'help', creatureId: 'bo', targetId: 'g' }, bo)).toBe('not_your_turn');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    /* Bo is not within 5 ft of the goblin. */
    expect(t.refuse({ type: 'help', creatureId: 'bo', targetId: 'g' }, bo)).toBe('out_of_reach');
    t.do({ type: 'help', creatureId: 'bo', targetId: 'ana' }, [], bo);
    expect(t.refuse({ type: 'help', creatureId: 'bo', targetId: 'ana' }, bo)).toBe('no_action');
  });

  it('helping a check, out of combat: free, and the next ability check uses it (a save does not)', () => {
    const t = new Table();
    t.hero('ana', 2, 1);
    t.hero('bo', 1, 1);
    expect(t.refuse({ type: 'help', creatureId: 'ana', targetId: 'bo' }, bo)).toBe('forbidden');
    t.do({ type: 'help', creatureId: 'ana', targetId: 'bo' }, [], ana);
    expect(t.c('bo').helps).toMatchObject([{ kind: 'check', helperId: 'ana' }]);
    t.do({ type: 'roll', check: { creatureId: 'bo', kind: 'save', key: 'dex' } }, [10], bo);
    expect(t.c('bo').helps).toHaveLength(1);
    const r = t.do({ type: 'roll', check: { creatureId: 'bo', kind: 'skill', key: 'athletics' }, mode: 'advantage' }, [10, 12], bo);
    expect(ev(r, 'help.ended')).toMatchObject({ reason: 'used' });
    expect(t.c('bo').helps).toBeUndefined();
  });

  it('a new help replaces the last; undoing an attack gives the help back', () => {
    const t = new Table();
    t.hero('ana', 2, 1);
    t.hero('bo', 1, 1);
    t.do({ type: 'help', creatureId: 'ana', targetId: 'bo' }, [], ana);
    const r = t.do({ type: 'help', creatureId: 'ana', targetId: 'bo' }, [], ana);
    expect(ev(r, 'help.ended')).toMatchObject({ reason: 'replaced' });
    expect(t.w.scene.helps).toHaveLength(1);

    const f = fight();
    f.do({ type: 'help', creatureId: 'ana', targetId: 'g' }, [], ana);
    f.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    f.do({ type: 'attack', attackerId: 'bo', targetId: 'g', attackId: 'longsword' }, [3, 4], bo);
    expect(f.w.scene.helps).toEqual([]);
    f.do({ type: 'action.undo' });
    expect(f.w.scene.helps).toHaveLength(1);
  });
});
