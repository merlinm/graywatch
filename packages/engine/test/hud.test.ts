/* The GM HUD's sweeping hands: many creatures' hit points at once, monsters scaled a step, a timer. */

import { describe, expect, it } from 'vitest';
import { logLine, monster, monsterInit, paced, scaleMonster } from '../src';
import { ev, player, sq, Table } from './helpers';

const goblin = (id: string) => monsterInit(monster('goblin')!, { id });
const ana = player('ana');

function room() {
  const t = new Table();
  t.hero('ana', 1, 1);
  t.hero('bo', 1, 3);
  t.monster(goblin('g1'), 5, 1);
  t.monster(goblin('g2'), 5, 3);
  return t;
}

describe('gm.mass', () => {
  it('is the GM alone', () => {
    const t = room();
    expect(t.refuse({ type: 'gm.mass', op: 'heal', creatureIds: ['g1'], amount: 8 }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'gm.mass', op: 'heal', creatureIds: [], amount: 8 })).toBe('invalid');
    expect(t.refuse({ type: 'gm.mass', op: 'heal', creatureIds: ['g1'], amount: 0 })).toBe('invalid');
    expect(t.refuse({ type: 'gm.mass', op: 'heal', creatureIds: ['nobody'], amount: 8 })).toBe('unknown_creature');
  });

  it('heals up to the maximum and deals damage that drops them', () => {
    const t = room();
    const max = t.c('g1').maxHp;
    t.do({ type: 'gm.set', targetId: 'g1', set: { hp: 1 } });
    const r = t.do({ type: 'gm.mass', op: 'heal', creatureIds: ['g1', 'g2'], amount: 8, label: 'every enemy' });
    expect(ev(r, 'gm.massed')).toMatchObject({ op: 'heal', amount: 8, label: 'every enemy' });
    expect(t.c('g1').hp).toBe(Math.min(max, 9));
    expect(t.c('g2').hp).toBe(max);
    t.do({ type: 'gm.mass', op: 'damage', creatureIds: ['g1', 'g2'], amount: 8 });
    expect(t.c('g2').hp).toBe(Math.max(0, max - 8));
    t.do({ type: 'gm.mass', op: 'damage', creatureIds: ['g1', 'g2'], amount: 50 });
    expect(t.c('g1').hp).toBe(0);
    expect(t.c('g1').death.dead).toBe(true);
    /* The dead are left alone. */
    t.do({ type: 'gm.mass', op: 'heal', creatureIds: ['g1'], amount: 8 });
    expect(t.c('g1').hp).toBe(0);
  });

  it('sets characters to 1 hit point, and downs them dying', () => {
    const t = room();
    t.do({ type: 'gm.mass', op: 'one', creatureIds: ['ana', 'bo'] });
    expect(t.c('ana').hp).toBe(1);
    expect(t.c('bo').hp).toBe(1);
    t.do({ type: 'gm.mass', op: 'down', creatureIds: ['ana', 'bo'] });
    expect(t.c('ana').hp).toBe(0);
    expect(t.c('ana').conditions).toContain('unconscious');
    expect(t.c('ana').death.dead).toBe(false);
    /* From 0, set to 1 wakes them. */
    t.do({ type: 'gm.mass', op: 'one', creatureIds: ['ana'] });
    expect(t.c('ana').hp).toBe(1);
    expect(t.c('ana').conditions).not.toContain('unconscious');
  });

  it('raises a dead character at 1 hit point', () => {
    const t = room();
    t.do({ type: 'gm.mass', op: 'damage', creatureIds: ['ana'], amount: 500 });
    expect(t.c('ana').death.dead).toBe(true);
    t.do({ type: 'gm.mass', op: 'one', creatureIds: ['ana'] });
    expect(t.c('ana').hp).toBe(1);
    expect(t.c('ana').death.dead).toBe(false);
    expect(t.c('ana').conditions).not.toContain('unconscious');
  });
});

describe('gm.scale', () => {
  it('moves AC, attacks, DCs and hit points a step, and back again exactly', () => {
    const t = room();
    const before = t.c('g1');
    const r = t.do({ type: 'gm.scale', creatureIds: ['g1'], step: 1 });
    expect(ev(r, 'monster.scaled').steps).toBe(1);
    const up = t.c('g1');
    expect(up.ac).toBe(before.ac + 1);
    expect(up.maxHp).toBe(Math.round(before.maxHp * 1.25));
    expect(up.attacks[0]!.toHit).toBe(before.attacks[0]!.toHit + 1);
    expect(up.attacks[0]!.damage[0]!.bonus).toBe(before.attacks[0]!.damage[0]!.bonus + 2);
    t.do({ type: 'gm.scale', creatureIds: ['g1'], step: -1 });
    const back = t.c('g1');
    expect(back.ac).toBe(before.ac);
    expect(back.maxHp).toBe(before.maxHp);
    expect(back.hp).toBe(before.hp);
    expect(back.attacks).toEqual(before.attacks);
    expect(t.w.scene.monsters.g1!.scaled).toBeUndefined();
  });

  it('keeps a wounded monster wounded in proportion', () => {
    const t = room();
    const max = t.c('g2').maxHp;
    t.do({ type: 'gm.set', targetId: 'g2', set: { hp: Math.ceil(max / 2) } });
    t.do({ type: 'gm.scale', creatureIds: ['g2'], step: -1 });
    expect(t.c('g2').hp).toBeGreaterThanOrEqual(1);
    expect(t.c('g2').hp).toBeLessThanOrEqual(t.c('g2').maxHp);
  });

  it('refuses characters, players, and more than four steps', () => {
    const t = room();
    expect(t.refuse({ type: 'gm.scale', creatureIds: ['ana'], step: 1 })).toBe('invalid');
    expect(t.refuse({ type: 'gm.scale', creatureIds: ['g1'], step: 1 }, ana)).toBe('forbidden');
    for (let k = 0; k < 4; k++) t.do({ type: 'gm.scale', creatureIds: ['g1'], step: 1 });
    expect(t.refuse({ type: 'gm.scale', creatureIds: ['g1'], step: 1 })).toBe('invalid');
  });

  it('scales save DCs and spellcasting', () => {
    const s = scaleMonster(
      {
        ac: 12,
        maxHp: 20,
        attacks: [
          {
            id: 'a',
            name: 'Bite',
            kind: 'melee',
            toHit: 4,
            damage: [{ dice: '1d6', bonus: 2, type: 'piercing' }],
            onHit: { save: { ability: 'con', dc: 11 } },
          },
        ],
        spellcasting: { ability: 'int', saveDc: 13, attackBonus: 5, casterLevel: 3, spells: [], slots: [] },
      },
      -2,
    );
    expect(s.attacks[0]!.onHit!.save.dc).toBe(9);
    expect(s.spellcasting).toMatchObject({ saveDc: 11, attackBonus: 3 });
    expect(s.maxHp).toBe(13);
  });
});

describe('timer', () => {
  it('is set and cleared by the GM', () => {
    const t = room();
    expect(t.refuse({ type: 'timer.set', name: 'Ritual', seconds: 60, shown: true }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'timer.set', name: ' ', seconds: 60, shown: true })).toBe('invalid');
    t.do({ type: 'timer.set', name: 'Ritual', seconds: 60, shown: true }, [], undefined, { now: 1000 });
    expect(t.w.scene.timer).toEqual({ name: 'Ritual', startedAt: 1000, endsAt: 61000, shown: true });
    t.do({ type: 'timer.clear' });
    expect(t.w.scene.timer).toBeNull();
    expect(t.refuse({ type: 'timer.clear' })).toBe('invalid');
  });
});

describe('screen effects', () => {
  it('shakes and flashes at the GM word, changing nothing', () => {
    const t = room();
    expect(t.refuse({ type: 'screen.fx', kind: 'shake' }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'screen.fx', kind: 'boom' } as never)).toBe('invalid');
    const before = structuredClone(t.w.scene);
    t.do({ type: 'screen.fx', kind: 'shake' });
    t.do({ type: 'screen.fx', kind: 'flash' });
    t.do({ type: 'screen.fx', kind: 'fall' });
    t.do({ type: 'screen.fx', kind: 'return' });
    expect(t.refuse({ type: 'screen.fx', kind: 'fall' }, ana)).toBe('forbidden');
    expect(t.w.scene.dark).toBeUndefined();
    expect({ ...t.w.scene, version: before.version }).toEqual(before);
  });

  it('makes it dark and windy: the light dim at most, and as it was after', () => {
    const t = room();
    expect(t.refuse({ type: 'screen.gloom', on: true }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'screen.gloom', on: false })).toBe('invalid');
    t.do({ type: 'screen.gloom', on: true });
    expect(t.w.scene.gloom).toEqual({ was: 'bright' });
    expect(t.w.scene.light).toBe('dim');
    expect(t.refuse({ type: 'screen.gloom', on: true })).toBe('invalid');
    expect(t.refuse({ type: 'scene.light', level: 'bright' })).toBe('invalid');
    t.do({ type: 'screen.gloom', on: false });
    expect(t.w.scene.gloom).toBeUndefined();
    expect(t.w.scene.light).toBe('bright');
  });

  it('leaves dim or dark as it is, and a darkness the GM chose meanwhile', () => {
    const t = room();
    t.do({ type: 'scene.light', level: 'dark' });
    t.do({ type: 'screen.gloom', on: true });
    expect(t.w.scene.light).toBe('dark');
    t.do({ type: 'screen.gloom', on: false });
    expect(t.w.scene.light).toBe('dark');
    t.do({ type: 'scene.light', level: 'bright' });
    t.do({ type: 'screen.gloom', on: true });
    t.do({ type: 'scene.light', level: 'dark' });
    t.do({ type: 'screen.gloom', on: false });
    expect(t.w.scene.light).toBe('dark');
  });

  it('darkens the screen until the GM lifts it', () => {
    const t = room();
    expect(t.refuse({ type: 'screen.dark', on: true }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'screen.dark', on: false })).toBe('invalid');
    t.do({ type: 'screen.dark', on: true });
    expect(t.w.scene.dark).toBe(true);
    expect(t.refuse({ type: 'screen.dark', on: true })).toBe('invalid');
    t.do({ type: 'screen.dark', on: false });
    expect(t.w.scene.dark).toBeUndefined();
  });
});

describe('the speed effect', () => {
  it("is the GM's, in 1-2-5 steps, and back to normal leaves no trace", () => {
    const t = room();
    expect(t.refuse({ type: 'scene.pace', pct: 50 }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'scene.pace', pct: 30 })).toBe('invalid');
    expect(t.refuse({ type: 'scene.pace', pct: 100 })).toBe('invalid');
    const r = t.do({ type: 'scene.pace', pct: 20 });
    expect(t.w.scene.pace).toBe(20);
    const paced20 = r.find((x) => x.event.type === 'scene.paced')!.event;
    expect(logLine({ type: paced20.type, payload: paced20 } as never, { name: () => '', who: () => '', exactHp: () => true })).toBe('GM: all speeds at 20%');
    t.do({ type: 'scene.pace', pct: 100 });
    expect(t.w.scene.pace).toBeUndefined();
  });

  it('scales every speed, never below a foot, and a change mid-turn keeps what was spent', () => {
    expect([paced(30, 1), paced(30, 10), paced(30, 1000), paced(0, 1000), paced(25, 50)]).toEqual([1, 3, 300, 0, 12]);
    const t = new Table();
    t.hero('ana', 1, 1);
    t.monster(goblin('g'), 8, 4);
    t.start([15, 10]);
    t.do({ type: 'scene.pace', pct: 50 });
    t.do({ type: 'move', creatureId: 'ana', path: [sq(2, 1), sq(3, 1), sq(4, 1)] });
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(5, 1)] })).toBe('not_enough_movement');
    t.do({ type: 'scene.pace', pct: 200 });
    t.do({ type: 'move', creatureId: 'ana', path: [5, 6, 7, 8].map((x) => sq(x, 1)) });
    t.do({ type: 'move', creatureId: 'ana', path: [7, 6, 5, 4, 3].map((x) => sq(x, 1)) });
    expect(t.c('ana').turn.movementUsedFt).toBe(60);
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(2, 1)] })).toBe('not_enough_movement');
  });
});
