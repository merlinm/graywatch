/* A monster's side, set by the GM: enemy (foe), neutral or friendly (party). */

import { describe, expect, it } from 'vitest';
import { monster, monsterInit, partyEyes } from '../src';
import { player, sq, Table } from './helpers';

const ana = player('ana');
const goblin = (id: string) => monsterInit(monster('goblin')!, { id });

function beside(side: 'foe' | 'neutral' | 'party') {
  const t = new Table();
  t.hero('ana', 2, 1);
  t.monster(goblin('g'), 3, 1, { side });
  t.start([15, 10]);
  return t;
}

describe('sides', () => {
  it('leaving an enemy provokes; leaving a neutral or a friend does not', () => {
    expect(beside('foe').types(beside('foe').do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana))).toContain('reaction.pending');
    for (const side of ['neutral', 'party'] as const) {
      const t = beside(side);
      expect(t.types(t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana))).toEqual(['moved']);
    }
  });

  it('the GM changes a side at any time', () => {
    const t = beside('foe');
    t.do({ type: 'gm.set', targetId: 'g', set: { side: 'neutral' } });
    expect(t.c('g').side).toBe('neutral');
    expect(t.types(t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana))).toEqual(['moved']);
  });

  it('a friendly creature the GM runs does not see for the party; one a player runs does', () => {
    const t = beside('party');
    expect(partyEyes(t.board).map((c) => c.id)).toEqual(['ana']);
    t.do({ type: 'gm.set', targetId: 'g', set: { controller: 'ana' } });
    expect(
      partyEyes(t.board)
        .map((c) => c.id)
        .sort(),
    ).toEqual(['ana', 'g']);
  });
});
