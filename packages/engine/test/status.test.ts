/* The status list every view reads: conditions, effects and concentration, told for people. */

import { describe, expect, it } from 'vitest';
import { statusOf, timeLeft, type CreatureEffect } from '../src';

const fx = (over: Partial<CreatureEffect>): CreatureEffect => ({
  id: 's1/1',
  spellId: 'srd51:spell:bless',
  name: 'Bless',
  caster: { id: '7', sceneId: null },
  concentration: true,
  conditions: [],
  mods: {},
  repeatSave: null,
  endsOnDamage: false,
  endsAt: 60,
  tickOn: '7',
  ...over,
});

describe('statusOf', () => {
  it('tells a blessing, a hold and a plain condition, with time left', () => {
    const list = statusOf(
      {
        conditions: ['paralyzed', 'prone'],
        effects: [
          fx({ mods: { attackDice: '1d4', saveDice: '1d4' } }),
          fx({ id: 's1/2', name: 'Hold Person', conditions: ['paralyzed'], repeatSave: { ability: 'wis', dc: 13 }, endsAt: 600 }),
        ],
        concentration: null,
      },
      18,
      true,
    );
    expect(list.map((e) => [e.label, e.icon, e.bad, e.left])).toEqual([
      ['Bless', 'boon', false, '7 rounds'],
      ['Hold Person', 'paralyzed', true, '97 rounds'],
      ['Prone', 'prone', true, null],
    ]);
    expect(list[0]!.detail).toMatch(/\+1d4 to attacks and saves/);
    expect(list[1]!.detail).toMatch(/Paralyzed; a WIS save \(DC 13\)/);
  });

  it('puts concentration first, with whom it holds and the effect to end', () => {
    const [c] = statusOf(
      { conditions: [], effects: [], concentration: { effectId: 's1/3', spellId: 'x', name: 'Bane', targets: [{ id: 'g1', sceneId: 's1' }], endsAt: null } },
      0,
    );
    expect(c).toMatchObject({ kind: 'concentration', icon: 'concentration', label: 'Concentrating on Bane', effectId: 's1/3', left: null });
  });

  it('marks haste and its lethargy, and counts minutes outside combat', () => {
    const [h, l] = statusOf(
      {
        conditions: [],
        effects: [fx({ name: 'Haste', mods: { hasted: true, acBonus: 2 } }), fx({ id: 's1/9', name: 'Lethargic', mods: { lethargic: true }, untilTurnEnd: 3 })],
        concentration: null,
      },
      0,
    );
    expect([h!.icon, h!.bad, h!.left]).toEqual(['haste', false, '1 min']);
    expect([l!.icon, l!.bad, l!.left]).toEqual(['lethargic', true, 'until the end of its next turn']);
    expect(timeLeft(7200, 0, false)).toBe('2 h');
  });
});
