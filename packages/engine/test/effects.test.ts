/* Effects and conditions by hand: the GM puts them on at any time, and the GM or a creature's player takes them off. */

import { describe, expect, it } from 'vitest';
import { monster, monsterInit, statusOf } from '../src';
import { ev, GM, player, Table } from './helpers';

const ana = player('ana');
const bob = player('bob');
const goblin = (id: string) => monsterInit(monster('goblin')!, { id });

describe('effects by hand', () => {
  it('the GM puts a plain condition on, and its player takes it off', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    expect(t.refuse({ type: 'effect.add', creatureId: 'ana', conditions: ['blinded'] }, ana)).toBe('forbidden');
    const r = t.do({ type: 'effect.add', creatureId: 'ana', conditions: ['blinded'] });
    expect(t.types(r)).toEqual(['condition.added']);
    expect(t.c('ana').conditions).toEqual(['blinded']);
    expect(t.refuse({ type: 'condition.remove', creatureId: 'ana', condition: 'blinded' }, bob)).toBe('forbidden');
    t.do({ type: 'condition.remove', creatureId: 'ana', condition: 'blinded' }, [], ana);
    expect(t.c('ana').conditions).toEqual([]);
    expect(t.refuse({ type: 'condition.remove', creatureId: 'ana', condition: 'blinded' }, ana)).toBe('invalid');
  });

  it('works in combat, out of turn', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.monster(goblin('g'), 3, 1);
    t.start([15, 1]);
    t.do({ type: 'effect.add', creatureId: 'g', conditions: ['restrained'] });
    expect(t.c('g').conditions).toEqual(['restrained']);
    t.do({ type: 'condition.remove', creatureId: 'g', condition: 'restrained' }, [], GM);
    expect(t.c('g').conditions).toEqual([]);
  });

  it('a named effect, timed, with a note: shown as the GM said, runs out, and its holder can end it', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    const r = t.do({
      type: 'effect.add',
      creatureId: 'ana',
      name: 'Tangled in nets',
      conditions: ['restrained'],
      seconds: 60,
      note: 'A DC 10 Strength check frees her.',
    });
    const fx = ev(r, 'effect.gained').effect;
    expect(fx).toMatchObject({
      name: 'Tangled in nets',
      conditions: ['restrained'],
      spellId: 'gm',
      gm: { note: 'A DC 10 Strength check frees her.', bad: true },
    });
    expect(t.c('ana').conditions).toEqual(['restrained']);
    const [s] = statusOf(t.c('ana'), t.w.scene.clock);
    expect(s).toMatchObject({ label: 'Tangled in nets', bad: true, source: null, left: '1 min' });
    expect(s!.detail).toBe('Restrained. A DC 10 Strength check frees her.');
    /* The condition goes with the effect, not on its own. */
    expect(t.refuse({ type: 'condition.remove', creatureId: 'ana', condition: 'restrained' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'effect.end', effectId: fx.id, targetId: 'ana' }, bob)).toBe('forbidden');
    t.do({ type: 'effect.end', effectId: fx.id, targetId: 'ana' }, [], ana);
    expect(t.c('ana').effects).toEqual([]);
    expect(t.c('ana').conditions).toEqual([]);

    t.do({ type: 'effect.add', creatureId: 'ana', name: 'Blessed by the shrine', conditions: [], seconds: 60, bad: false });
    expect(statusOf(t.c('ana'), t.w.scene.clock)[0]).toMatchObject({ label: 'Blessed by the shrine', bad: false, icon: 'boon' });
    t.do({ type: 'time.advance', seconds: 60 });
    expect(t.c('ana').effects).toEqual([]);
  });

  it('refuses nonsense', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    expect(t.refuse({ type: 'effect.add', creatureId: 'ana', conditions: [] })).toBe('invalid');
    expect(t.refuse({ type: 'effect.add', creatureId: 'ana', conditions: ['sleepy' as never] })).toBe('invalid');
    expect(t.refuse({ type: 'effect.add', creatureId: 'ana', name: 'x', conditions: [], seconds: 0 })).toBe('invalid');
    t.do({ type: 'effect.add', creatureId: 'ana', conditions: ['blinded'] });
    expect(t.refuse({ type: 'effect.add', creatureId: 'ana', conditions: ['blinded'] })).toBe('invalid');
  });

  it('prone is for combat only: given only in a fight, got up from by standing, gone when the fight ends', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.monster(goblin('g'), 3, 1);
    expect(t.refuse({ type: 'effect.add', creatureId: 'ana', conditions: ['prone'] })).toBe('invalid');
    expect(t.refuse({ type: 'effect.add', creatureId: 'ana', name: 'Tripped', conditions: ['prone', 'restrained'] })).toBe('invalid');
    expect(t.refuse({ type: 'stand', creatureId: 'ana' }, ana)).toBe('invalid');
    t.start([15, 1]);
    t.do({ type: 'effect.add', creatureId: 'ana', conditions: ['prone'] });
    t.do({ type: 'effect.add', creatureId: 'g', conditions: ['prone'] });
    /* In the fight a player gets up by standing (half her speed); the GM may still lift it. */
    expect(t.refuse({ type: 'condition.remove', creatureId: 'ana', condition: 'prone' }, ana)).toBe('forbidden');
    t.do({ type: 'stand', creatureId: 'ana' }, [], ana);
    expect(t.c('ana').conditions).toEqual([]);
    t.do({ type: 'effect.add', creatureId: 'ana', conditions: ['prone'] });
    expect(t.c('g').conditions).toEqual(['prone']);
    t.do({ type: 'combat.end' });
    expect(t.c('ana').conditions).toEqual([]);
    expect(t.c('g').conditions).toEqual([]);
  });
});
