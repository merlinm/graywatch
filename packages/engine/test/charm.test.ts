/* A charmed creature cannot attack its charmer, aim a harmful spell at it, or take an opportunity attack against it. */

import { describe, expect, it } from 'vitest';
import { charmedBy, monster, monsterInit } from '../src';
import { ev, player, sq, Table } from './helpers';

const ana = player('ana');

function duel(second = false) {
  const t = new Table();
  t.hero('ana', 2, 1);
  t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 3, 1);
  if (second) t.monster(monsterInit(monster('goblin')!, { id: 'h' }), 2, 2);
  t.start(second ? [15, 10, 9] : [15, 10]);
  return t;
}

describe('charmed', () => {
  it('the GM names the charmer; the charmed cannot attack it, but can attack others', () => {
    const t = duel(true);
    expect(t.refuse({ type: 'effect.add', creatureId: 'ana', conditions: ['charmed'], by: 'ana' })).toBe('invalid');
    expect(t.refuse({ type: 'effect.add', creatureId: 'ana', conditions: ['charmed'], by: 'nobody' })).toBe('unknown_creature');
    const r = t.do({ type: 'effect.add', creatureId: 'ana', conditions: ['charmed'], by: 'g' });
    expect(ev(r, 'effect.gained').effect.gm).toMatchObject({ by: { id: 'g' } });
    expect(charmedBy(t.c('ana'))).toEqual(['g']);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, ana)).toBe('charmed');
    expect(t.types(t.do({ type: 'attack', attackerId: 'ana', targetId: 'h', attackId: 'longsword' }, [2], ana))).toContain('attack.rolled');
  });

  it('a charm with no charmer named stops no attack', () => {
    const t = duel();
    t.do({ type: 'effect.add', creatureId: 'ana', conditions: ['charmed'] });
    expect(t.c('ana').conditions).toEqual(['charmed']);
    expect(charmedBy(t.c('ana'))).toEqual([]);
    expect(t.types(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [2], ana))).toContain('attack.rolled');
  });

  it('no opportunity attack against the charmer', () => {
    const t = duel();
    t.do({ type: 'effect.add', creatureId: 'g', conditions: ['charmed'], by: 'ana' });
    expect(t.types(t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana))).toEqual(['moved']);
  });
});
