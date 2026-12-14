/* Three levels of ground: middle by default, high and low around it, ledges between, ramps and ladders across; and what height does to attacks. */

import { describe, expect, it } from 'vitest';
import { attackContext, heightAt, laddersOf, monster, monsterInit, standing } from '../src';
import { ev, player, sq, Table, WIZARD } from './helpers';

const OPEN = Array.from({ length: 6 }, () => '.'.repeat(10));
const goblin = (id: string) => monsterInit(monster('goblin')!, { id });
/* The corners of squares x0..x1 by y0..y1, for scene.height. */
const box = (x0: number, y0: number, x1: number, y1: number) => ({ from: { x: x0 * 5, y: y0 * 5 }, to: { x: x1 * 5 + 4, y: y1 * 5 + 4 } });

/* Columns 0–1 high, 2–4 middle (unpainted), 5–9 low; a ladder at (4,4) from middle down to low, and one at (2,0) from middle up to high. */
function terraced() {
  const t = new Table({ rows: OPEN });
  t.do({ type: 'scene.height', ...box(0, 0, 1, 5), level: 'high' });
  t.do({ type: 'scene.height', ...box(5, 0, 9, 5), level: 'low' });
  t.do({ type: 'scene.height', ...box(4, 4, 4, 4), level: 'ramp' });
  t.do({ type: 'scene.height', ...box(2, 0, 2, 0), level: 'ramp' });
  return t;
}

describe('levels', () => {
  it('are middle unless painted, with high and low on one map, a ledge between any two, and ramps joining what they touch', () => {
    const t = terraced();
    expect(heightAt(t.w.scene, sq(3, 2))).toBe('middle');
    expect(heightAt(t.w.scene, sq(0, 2))).toBe('high');
    expect(heightAt(t.w.scene, sq(7, 2))).toBe('low');
    expect(standing(t.board, sq(0, 2))).toEqual({ rank: 2, ramp: false });
    /* A ladder counts as the lower level it joins. */
    expect(standing(t.board, sq(4, 4))).toEqual({ rank: 0, ramp: true });
    expect(standing(t.board, sq(2, 0))).toEqual({ rank: 1, ramp: true });
    expect(laddersOf(t.w.map!, t.w.scene.heights).size).toBe(50);
    t.hero('bo', 1, 3);
    t.hero('cy', 3, 4);
    const bo = player('bo');
    const cy = player('cy');
    expect(t.refuse({ type: 'move', creatureId: 'bo', path: [sq(2, 3)] }, bo)).toBe('blocked');
    expect(t.refuse({ type: 'move', creatureId: 'cy', path: [sq(5, 3)] }, cy)).toBe('blocked');
    /* By the ladder: middle onto it, then down to the low ground. */
    t.do({ type: 'move', creatureId: 'cy', path: [sq(4, 4), sq(5, 4)] }, [], cy);
    expect(heightAt(t.w.scene, t.c('cy').pos)).toBe('low');
  });

  it('give ranged weapon attacks +2 a level from above, nothing from below, and keep melee to one level unless from a ramp', () => {
    const t = terraced();
    t.hero('ana', 4, 1);
    t.monster(goblin('g'), 5, 1);
    t.hero('bo', 1, 3);
    t.monster(goblin('h'), 7, 3);
    t.hero('cy', 4, 4);
    t.monster(goblin('k'), 5, 4);
    const bow = (a: string, b: string) => attackContext(t.board, a, b, 'shortbow');
    const plain = t.c('bo').attacks.find((x) => x.id === 'shortbow')!.toHit;
    expect(bow('ana', 'g')).toMatchObject({ highGround: 2 });
    expect(bow('ana', 'g').attack.toHit).toBe(plain + 2);
    expect(bow('bo', 'h')).toMatchObject({ highGround: 4 });
    expect(bow('bo', 'ana')).toMatchObject({ highGround: 2 });
    /* Shooting up: no bonus, no penalty. From the ladder, it counts as low. */
    expect(bow('h', 'bo')).toMatchObject({ highGround: 0 });
    expect(bow('cy', 'k')).toMatchObject({ highGround: 0 });
    /* Melee: not across the ledge, but from the ladder, yes. */
    expect(() => attackContext(t.board, 'ana', 'g', 'longsword')).toThrow(/another level/);
    expect(() => attackContext(t.board, 'g', 'ana', 'scimitar')).toThrow(/another level/);
    expect(attackContext(t.board, 'cy', 'k', 'longsword').highGround).toBe(0);
    expect(attackContext(t.board, 'k', 'cy', 'scimitar').highGround).toBe(0);
  });

  it('show the bonus on the roll, and let nobody take an opportunity attack across a ledge', () => {
    const t = new Table({ rows: OPEN });
    t.do({ type: 'scene.height', ...box(5, 0, 9, 5), level: 'low' });
    t.hero('ana', 4, 1);
    t.monster(goblin('g'), 5, 1);
    t.start([15, 1]);
    const ana = player('ana');
    const e = ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortbow' }, [12, 12, 3]), 'attack.rolled');
    expect(e).toMatchObject({ highGround: 2 });
    const r = t.do({ type: 'move', creatureId: 'ana', path: [sq(2, 1)] }, [], ana);
    expect(t.types(r)).not.toContain('reaction.pending');
  });
});

describe('Spider Climb', () => {
  it('lets the creature it holds go over ledges as if the ground were flat; others still need the ladder', () => {
    const t = terraced();
    t.hero('wiz', 1, 2, { spellcasting: { ...WIZARD, spells: ['srd51:spell:spider-climb'] } });
    t.hero('bo', 1, 3);
    t.hero('cy', 3, 5);
    const bo = player('bo');
    const cy = player('cy');
    expect(t.refuse({ type: 'move', creatureId: 'bo', path: [sq(2, 3)] }, bo)).toBe('blocked');
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'spider-climb', targets: ['bo'] }, [], player('wiz'));
    expect(t.c('bo').climbing).toBe(true);
    /* High ground down to the middle, then on down to the low ground: no ladder, no extra cost. */
    const r = t.do({ type: 'move', creatureId: 'bo', path: [sq(2, 3), sq(5, 3)] }, [], bo);
    expect(ev(r, 'moved')).toMatchObject({ costFt: 20 });
    expect(heightAt(t.w.scene, t.c('bo').pos)).toBe('low');
    expect(t.refuse({ type: 'move', creatureId: 'cy', path: [sq(6, 5)] }, cy)).toBe('blocked');
  });
});
