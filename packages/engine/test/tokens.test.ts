/* Tokens on the map: placing from a stat block, names numbered, pictures. */

import { describe, expect, it } from 'vitest';
import { boardOf, doorOpen, doorsOf, heightAt, laddersOf, monster, monsterInit, replayScene, type SceneIntent, type SceneLogEvent } from '../src';
import { ev, player, sq, Table } from './helpers';

const { id: _id, ...goblin } = monsterInit(monster('goblin')!, { id: 'x' });

describe('placing tokens', () => {
  it('picks an id when none is given, and numbers a second Goblin', () => {
    const t = new Table();
    t.do({ type: 'token.place', monster: goblin, pos: sq(2, 1) });
    t.do({ type: 'token.place', monster: goblin, pos: sq(3, 1) });
    t.do({ type: 'token.place', monster: { ...goblin, name: 'Goblin archer' }, pos: sq(4, 1) });
    const names = () => t.w.scene.tokenOrder.map((id) => t.w.scene.monsters[id]!.name);
    expect(names()).toEqual(['Goblin', 'Goblin #2', 'Goblin archer']);
    expect(t.w.scene.tokenOrder.every((id) => /^m\d+$/.test(id))).toBe(true);
    /* Numbers go on from the highest ever used: removing #2 does not free it. */
    t.do({ type: 'token.remove', tokenId: t.w.scene.tokenOrder[1]! });
    t.do({ type: 'token.place', monster: goblin, pos: sq(3, 1) });
    expect(names()).toEqual(['Goblin', 'Goblin archer', 'Goblin #3']);
    /* A name that already carries a number is still a Goblin: it gets the next one. */
    t.do({ type: 'token.place', monster: { ...goblin, name: 'Goblin #7' }, pos: sq(5, 1) });
    t.do({ type: 'token.place', monster: goblin, pos: sq(6, 1) });
    expect(names().slice(-2)).toEqual(['Goblin #4', 'Goblin #5']);
    expect(t.refuse({ type: 'token.place', monster: { ...goblin, name: '  ' }, pos: sq(7, 1) })).toBe('invalid');
  });

  it('places hidden, with a picture; pictures change one at a time or for all alike', () => {
    const t = new Table();
    t.do({ type: 'token.place', monster: goblin, pos: sq(2, 1), hidden: true, art: 'c4' });
    t.do({ type: 'token.place', monster: goblin, pos: sq(3, 1) });
    t.do({ type: 'token.place', monster: monsterInit(monster('skeleton')!, { id: 'sk' }), pos: sq(4, 1) });
    const [a, b] = t.w.scene.tokenOrder;
    expect(t.w.scene.tokens[a!]).toMatchObject({ hidden: true, art: 'c4' });
    expect(t.c(a!).art).toBe('c4');
    expect(t.refuse({ type: 'token.place', monster: goblin, pos: sq(5, 1), art: '../etc/passwd' })).toBe('invalid');
    expect(t.refuse({ type: 'token.art', tokenId: b!, art: 'c5' }, player('ana'))).toBe('forbidden');
    t.do({ type: 'token.art', tokenId: b!, art: 'c5' });
    expect([t.c(a!).art, t.c(b!).art]).toEqual(['c4', 'c5']);
    /* All alike: the goblins, not the skeleton. */
    const r = t.do({ type: 'token.art', tokenId: b!, art: 'builtin/goblin.webp', alike: true });
    expect(r.map((x) => x.event.type)).toEqual(['token.set', 'token.set']);
    expect([t.c(a!).art, t.c(b!).art, t.c('sk').art]).toEqual(['builtin/goblin.webp', 'builtin/goblin.webp', null]);
    t.do({ type: 'token.art', tokenId: a!, art: null });
    expect(t.c(a!).art).toBeNull();
    expect(t.refuse({ type: 'token.art', tokenId: a!, art: null })).toBe('invalid');
    const events = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });
});

describe('map picture', () => {
  it('is set and cleared by the GM, and replays', () => {
    const t = new Table();
    expect(t.refuse({ type: 'scene.background', art: 'c3' }, player('ana'))).toBe('forbidden');
    t.do({ type: 'scene.background', art: 'c3' });
    expect(t.w.scene.background).toBe('c3');
    expect(t.refuse({ type: 'scene.background', art: 'c3' })).toBe('invalid');
    expect(t.refuse({ type: 'scene.background', art: 'http://x/y.png' })).toBe('invalid');
    t.do({ type: 'scene.background', art: null });
    expect(t.w.scene.background).toBeNull();
    const events = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });
});

describe('heights', () => {
  it('make a ramp one square wide from high to low a ladder: double cost to climb, and no place to end a turn', () => {
    const t = new Table();
    const ana = player('ana');
    t.hero('ana', 3, 1);
    t.do({ type: 'scene.height', from: sq(5, 0), to: sq(9, 5), level: 'low' });
    t.do({ type: 'scene.height', from: sq(4, 1), to: sq(4, 1), level: 'medium' });
    expect([...laddersOf(t.w.map!, t.w.scene.heights)]).toEqual([1 * 10 + 4]);
    t.start([10]);
    /* 5 ft to the middle of the ladder square, 3 of them on it. */
    expect(ev(t.do({ type: 'move', creatureId: 'ana', path: [{ x: 22, y: 7 }] }, [], ana), 'moved')).toMatchObject({ costFt: 8 });
    expect(() => t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana)).toThrow(/on a ladder/);
    expect(ev(t.do({ type: 'move', creatureId: 'ana', path: [sq(5, 1)] }, [], ana), 'moved')).toMatchObject({ costFt: 7 });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    /* Three squares wide, it is a ramp: ordinary ground. */
    t.do({ type: 'scene.height', from: sq(4, 0), to: sq(4, 3), level: 'medium' });
    expect(laddersOf(t.w.map!, t.w.scene.heights).size).toBe(0);
  });

  it('are painted by the GM on 5 ft squares; a map with none is flat', () => {
    const t = new Table();
    expect(heightAt(t.w.scene, { x: 7, y: 7 })).toBeNull();
    expect(t.refuse({ type: 'scene.flatten' })).toBe('invalid');
    expect(t.refuse({ type: 'scene.height', from: { x: 0, y: 0 }, to: { x: 9, y: 4 }, level: 'high' }, player('u-1'))).toBe('forbidden');
    expect(t.refuse({ type: 'scene.height', from: { x: 0, y: 0 }, to: { x: 9, y: 4 }, level: 'deep' as never })).toBe('invalid');
    /* Corners in either order; each covers the square it falls in. */
    t.do({ type: 'scene.height', from: { x: 9, y: 4 }, to: { x: 0, y: 0 }, level: 'high' });
    t.do({ type: 'scene.height', from: { x: 12, y: 12 }, to: { x: 12, y: 12 }, level: 'low' });
    expect(heightAt(t.w.scene, { x: 2, y: 2 })).toBe('high');
    expect(heightAt(t.w.scene, { x: 7, y: 3 })).toBe('high');
    expect(heightAt(t.w.scene, { x: 12, y: 2 })).toBe('high'); /* unpainted squares are high */
    expect(heightAt(t.w.scene, { x: 10, y: 14 })).toBe('low');
    /* Past the edge counts as the edge square. */
    expect(heightAt(t.w.scene, { x: -3, y: -3 })).toBe('high');
    expect(
      replayScene(
        'sc-1',
        t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent),
      ),
    ).toEqual(t.w.scene);
    t.do({ type: 'scene.flatten' });
    expect(heightAt(t.w.scene, { x: 2, y: 2 })).toBeNull();
  });
});

describe('doors', () => {
  /* A wall between two rooms, a shut door in it at square (3, 1). */
  const rows = ['#######', '#..+..#', '#..#..#', '#######'];
  const key = String(5 * 35 + 15);

  it('finds each door as one piece, named by its first cell', () => {
    const t = new Table({ rows });
    const doors = doorsOf(t.w.map!);
    expect(doors).toHaveLength(1);
    expect(doors[0]).toMatchObject({ key, x: 15, y: 5, w: 5, h: 5 });
    expect(doors[0]!.cells).toHaveLength(25);
  });

  it('are opened and shut by the GM: shut, a wall; not on anyone standing in it', () => {
    const t = new Table({ rows });
    t.do({ type: 'token.place', monster: goblin, pos: sq(1, 1) });
    const g = t.w.scene.tokenOrder[0]!;
    const through = { type: 'move', creatureId: g, path: [sq(5, 1)] } as SceneIntent;
    expect(t.refuse(through)).toBe('blocked');
    expect(t.refuse({ type: 'scene.door', door: key, open: true }, player('ana'))).toBe('forbidden');
    expect(t.refuse({ type: 'scene.door', door: '3', open: true })).toBe('invalid');
    expect(t.refuse({ type: 'scene.door', door: key, open: false })).toBe('invalid');
    const r = t.do({ type: 'scene.door', door: key, open: true });
    expect(r.map((x) => x.event)).toEqual([{ type: 'scene.doorSet', door: key, open: true }]);
    expect(doorOpen(boardOf(t.w).map, doorsOf(t.w.map!)[0]!)).toBe(true);
    t.do({ type: 'move', creatureId: g, path: [sq(3, 1)] });
    expect(t.refuse({ type: 'scene.door', door: key, open: false })).toBe('blocked');
    t.do({ type: 'move', creatureId: g, path: [sq(5, 1)] });
    t.do({ type: 'scene.door', door: key, open: false });
    expect(t.refuse({ type: 'move', creatureId: g, path: [sq(1, 1)] })).toBe('blocked');
    expect(
      replayScene(
        'sc-1',
        t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent),
      ),
    ).toEqual(t.w.scene);
  });
});
