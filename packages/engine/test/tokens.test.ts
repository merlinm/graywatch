/* Tokens on the map: placing from a stat block, names numbered, pictures. */

import { describe, expect, it } from 'vitest';
import {
  boardOf,
  checkPath,
  findPath,
  doorOpen,
  doorsOf,
  heightAt,
  laddersOf,
  upgradeHeights,
  monster,
  monsterInit,
  replayScene,
  type SceneIntent,
  type SceneLogEvent,
} from '../src';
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

/* The corners of squares x0..x1 by y0..y1, for scene.height; and their cells on a 50 ft wide map. */
const box = (x0: number, y0: number, x1: number, y1: number) => ({ from: { x: x0 * 5, y: y0 * 5 }, to: { x: x1 * 5 + 4, y: y1 * 5 + 4 } });
const cellsOf = (x0: number, y0: number, x1: number, y1: number) => {
  const out: number[] = [];
  for (let y = y0 * 5; y < (y1 + 1) * 5; y++) for (let x = x0 * 5; x < (x1 + 1) * 5; x++) out.push(y * 50 + x);
  return out;
};

describe('heights', () => {
  it('make a ramp no more than 5 ft from top to bottom a ladder: 10 ft extra to get onto it, and a fine place to end a turn', () => {
    const t = new Table();
    const ana = player('ana');
    t.hero('ana', 3, 1);
    t.do({ type: 'scene.height', ...box(5, 0, 9, 5), level: 'low' });
    t.do({ type: 'scene.height', ...box(4, 1, 4, 1), level: 'ramp' });
    expect([...laddersOf(t.w.map!, t.w.scene.heights)].sort((a, b) => a - b)).toEqual(cellsOf(4, 1, 4, 1));
    t.start([10]);
    /* 5 ft onto the middle of the ladder square, plus 10 for getting onto it. */
    expect(ev(t.do({ type: 'move', creatureId: 'ana', path: [{ x: 22, y: 7 }] }, [], ana), 'moved')).toMatchObject({ costFt: 15 });
    /* On it, the creature is at either height: it may stay there. */
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'ana' });
    /* Getting off costs nothing extra. */
    expect(ev(t.do({ type: 'move', creatureId: 'ana', path: [sq(5, 1)] }, [], ana), 'moved')).toMatchObject({ costFt: 5 });
    /* Back on, from below: 10 ft again. */
    expect(ev(t.do({ type: 'move', creatureId: 'ana', path: [{ x: 22, y: 7 }] }, [], ana), 'moved')).toMatchObject({ costFt: 15 });
    /* However wide, it stays a ladder; 10 ft from top to bottom, it is a ramp: ordinary ground. */
    t.do({ type: 'scene.height', ...box(4, 1, 4, 3), level: 'ramp' });
    expect(laddersOf(t.w.map!, t.w.scene.heights).size).toBe(75);
    t.do({ type: 'scene.height', ...box(3, 1, 3, 3), level: 'ramp' });
    expect(laddersOf(t.w.map!, t.w.scene.heights).size).toBe(0);
  });

  it('are painted by the GM foot by foot; a map with none is flat', () => {
    const t = new Table();
    expect(heightAt(t.w.scene, { x: 7, y: 7 })).toBeNull();
    expect(t.refuse({ type: 'scene.flatten' })).toBe('invalid');
    expect(t.refuse({ type: 'scene.height', from: { x: 0, y: 0 }, to: { x: 9, y: 4 }, level: 'middle' }, player('u-1'))).toBe('forbidden');
    expect(t.refuse({ type: 'scene.height', from: { x: 0, y: 0 }, to: { x: 9, y: 4 }, level: 'deep' as never })).toBe('invalid');
    /* Corners in either order, both inside; one foot at a time if need be. */
    t.do({ type: 'scene.height', from: { x: 9, y: 4 }, to: { x: 0, y: 0 }, level: 'middle' });
    t.do({ type: 'scene.height', from: { x: 12, y: 12 }, to: { x: 14, y: 13 }, level: 'low' });
    t.do({ type: 'scene.height', from: { x: 13, y: 13 }, to: { x: 13, y: 13 }, level: 'ramp' });
    expect(heightAt(t.w.scene, { x: 2, y: 2 })).toBe('middle');
    expect(heightAt(t.w.scene, { x: 12, y: 2 })).toBe('middle'); /* unpainted ground is middle */
    expect(heightAt(t.w.scene, { x: 12, y: 12 })).toBe('low');
    expect(heightAt(t.w.scene, { x: 14.9, y: 12.5 })).toBe('low');
    expect(heightAt(t.w.scene, { x: 15, y: 12 })).toBe('middle');
    expect(heightAt(t.w.scene, { x: 11, y: 12 })).toBe('middle');
    expect(heightAt(t.w.scene, { x: 13, y: 13 })).toBe('ramp');
    expect(heightAt(t.w.scene, { x: 13, y: 14 })).toBe('middle');
    /* Past the edge counts as the edge square. */
    expect(heightAt(t.w.scene, { x: -3, y: -3 })).toBe('middle');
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

describe('ledges', () => {
  it('are crossed only by a ramp: a move straight from high to low, or back, is blocked; paths go round by the ramp', () => {
    const t = new Table();
    const ana = player('ana');
    t.hero('ana', 4, 4);
    /* Low ground east of x 25; a ramp 10 ft wide joins it at the top, squares (4, 1) and (4, 2). */
    t.do({ type: 'scene.height', ...box(5, 0, 9, 5), level: 'low' });
    t.do({ type: 'scene.height', ...box(4, 1, 4, 2), level: 'ramp' });
    t.start([10]);
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(5, 4)] }, ana)).toBe('blocked');
    const b = boardOf(t.w);
    expect(() => checkPath(b, b.creatures.ana!, [sq(5, 4)])).toThrow(/ledge/);
    /* Round the wall and over the ramp: well past the 5 ft straight step. */
    const route = findPath(b, 'ana', sq(5, 4))!;
    expect(route).not.toBeNull();
    expect(route.costFt).toBeGreaterThan(20);
    expect(checkPath(b, b.creatures.ana!, route.path).costFt).toBe(route.costFt);
    /* Off the ramp, either way, is ordinary ground. */
    const onRamp = { ...b.creatures.ana!, pos: sq(4, 1) };
    expect(checkPath(b, onRamp, [sq(5, 1)]).costFt).toBe(5);
    expect(checkPath(b, onRamp, [sq(3, 1)]).costFt).toBe(5);
  });
});

describe('ramps', () => {
  it('are entered and left only at their ends, along the way up; ladders from any side', () => {
    const t = new Table();
    t.hero('ana', 7, 2);
    /* Low ground in the south-east; a ramp 10 ft wide and 7 ft long climbing north from it; a ladder square beside. */
    t.do({ type: 'scene.height', ...box(5, 3, 8, 4), level: 'low' });
    t.do({ type: 'scene.height', from: { x: 25, y: 8 }, to: { x: 34, y: 14 }, level: 'ramp' });
    t.do({ type: 'scene.height', ...box(8, 2, 8, 2), level: 'ramp' });
    const b = boardOf(t.w);
    const at = (x: number, y: number) => ({ ...b.creatures.ana!, pos: sq(x, y) });
    /* Onto the ramp from its side: blocked, from either side. */
    expect(() => checkPath(b, at(7, 2), [sq(6, 2)])).toThrow(/ramp/);
    expect(() => checkPath(b, at(4, 2), [sq(5, 2)])).toThrow(/ramp/);
    /* At its ends: from high ground at the top, and off to low ground at the foot. */
    expect(checkPath(b, at(5, 1), [sq(5, 2), sq(5, 3)]).costFt).toBe(10);
    expect(checkPath(b, at(6, 4), [sq(6, 2), sq(6, 1)]).costFt).toBe(15);
    /* Slanting in across the side is still the side; slanting in at the top end is the end. */
    expect(() => checkPath(b, { ...b.creatures.ana!, pos: { x: 23, y: 11 } }, [{ x: 24, y: 10 }])).toThrow(/ramp/);
    expect(checkPath(b, { ...b.creatures.ana!, pos: { x: 26, y: 8 } }, [{ x: 27, y: 10 }]).costFt).toBe(3);
    /* The whole base keeps to the ramp: not its centre on the outer column with the rest over the side. */
    expect(() => checkPath(b, { ...b.creatures.ana!, pos: { x: 26, y: 8 } }, [{ x: 25, y: 12 }])).toThrow(/across a ledge or a ramp's side/);
    expect(checkPath(b, { ...b.creatures.ana!, pos: { x: 26, y: 8 } }, [{ x: 26, y: 16 }]).costFt).toBe(8);
    /* Nor over a drop: on high ground a base may lie 1 ft past the ledge, no more. */
    expect(checkPath(b, { ...b.creatures.ana!, pos: { x: 37, y: 12 } }, [{ x: 37, y: 13 }]).costFt).toBe(1);
    expect(() => checkPath(b, { ...b.creatures.ana!, pos: { x: 37, y: 12 } }, [{ x: 37, y: 14 }])).toThrow(/ledge/);
    /* The ladder has no sides: on from the west, off to the south. */
    expect(checkPath(b, at(7, 2), [sq(8, 2), sq(8, 3)]).costFt).toBe(20);
    /* Paths keep to the ends. */
    const route = findPath(b, 'ana', sq(5, 2))!;
    expect(route.path.every((p) => !(p.y >= 10 && p.y < 15 && p.x === 29))).toBe(true);
    expect(route.costFt).toBeGreaterThan(10);
  });
});

describe('heights from before 1 ft', () => {
  it('replays 5 ft square events and spreads a 5 ft square snapshot to feet', () => {
    const map = { width: 12, height: 7 };
    /* 3 by 2 squares: the last column and row are part squares. */
    expect(upgradeHeights(map, '012' + '210')).toBe('000001111122'.repeat(5) + '222221111100'.repeat(2));
    expect(upgradeHeights(map, '2'.repeat(84))).toBe('2'.repeat(84));
    expect(upgradeHeights(map, null)).toBeNull();
    const old = { type: 'scene.heightPainted', x: 1, y: 0, w: 1, h: 1, level: 'low' } as SceneLogEvent;
    const t = new Table();
    const s = replayScene(t.w.scene.id, [...t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent), old]);
    expect(heightAt(s, { x: 5, y: 0 })).toBe('low');
    expect(heightAt(s, { x: 9, y: 4 })).toBe('low');
    expect(heightAt(s, { x: 10, y: 4 })).toBe('middle');
    expect(heightAt(s, { x: 4, y: 0 })).toBe('middle');
  });

  it('a ladder is a ramp at most 5 ft from top to bottom, however wide', () => {
    const t = new Table();
    t.do({ type: 'scene.height', ...box(5, 0, 9, 5), level: 'low' });
    /* 3 ft from high (west) to low (east), 6 ft across: a ladder. */
    t.do({ type: 'scene.height', from: { x: 22, y: 5 }, to: { x: 24, y: 10 }, level: 'ramp' });
    expect(laddersOf(t.w.map!, t.w.scene.heights).size).toBe(18);
    /* 6 ft from top to bottom: a ramp. */
    t.do({ type: 'scene.height', from: { x: 19, y: 5 }, to: { x: 24, y: 10 }, level: 'ramp' });
    expect(laddersOf(t.w.map!, t.w.scene.heights).size).toBe(0);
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

describe('pathfinding off', () => {
  it('the GM turns it off and on; players cannot', () => {
    const t = new Table();
    t.hero('ana', 2, 4);
    expect(t.refuse({ type: 'scene.pathfinding', on: false }, player('ana'))).toBe('forbidden');
    expect(t.refuse({ type: 'scene.pathfinding', on: true })).toBe('invalid');
    t.do({ type: 'scene.pathfinding', on: false });
    expect(t.w.scene.pathfinding).toBe(false);
    const events = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });

  it('every token goes straight where it is put, through walls and creatures; placing is anywhere on the map', () => {
    const t = new Table();
    t.hero('ana', 2, 4);
    t.do({ type: 'scene.pathfinding', on: false });
    /* Straight through the wall in row 3, by the player herself. */
    t.do({ type: 'move', creatureId: 'ana', path: [sq(6, 3), sq(5, 2)] }, [], player('ana'));
    expect(t.c('ana').pos).toEqual(sq(5, 2));
    expect(t.log.map((r) => r.event).find((e) => e.type === 'moved')).toMatchObject({ path: [sq(5, 2)], costFt: 19 });
    /* Placed in the wall, and on top of her. */
    t.monster({ ...goblin, id: 'g' }, 3, 3);
    t.monster({ ...goblin, id: 'h' }, 5, 2);
    expect(t.refuse({ type: 'token.place', monster: { ...goblin, id: 'k' }, pos: { x: 500, y: 2 } })).toBe('blocked');
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [{ x: -1, y: 2 }] }, player('ana'))).toBe('blocked');
  });

  it('in combat a move costs the straight-line distance and provokes nothing', () => {
    const t = new Table();
    t.hero('ana', 2, 4);
    t.monster({ ...goblin, id: 'g' }, 3, 4);
    t.do({ type: 'scene.pathfinding', on: false });
    t.start([15, 10]);
    t.do({ type: 'move', creatureId: 'ana', path: [sq(2, 1)] }, [], player('ana'));
    expect(t.w.scene.pending ?? null).toBeNull();
    expect(t.w.scene.combat!.turns.ana!.movementUsedFt).toBe(15);
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(6, 1)] }, player('ana'))).toBe('not_enough_movement');
  });

  it('back on, a token left in a wall walks out, freely until it first reaches open ground', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.do({ type: 'scene.pathfinding', on: false });
    t.monster({ ...goblin, id: 'g' }, 3, 3);
    t.do({ type: 'scene.pathfinding', on: true });
    const out = findPath(t.board, 'g', sq(3, 4))!;
    expect(out).not.toBeNull();
    t.do({ type: 'move', creatureId: 'g', path: out.path });
    expect(t.c('g').pos).toEqual(sq(3, 4));
    /* Once out, the walls hold again. */
    expect(t.refuse({ type: 'move', creatureId: 'g', path: [sq(3, 2)] })).toBe('blocked');
  });
});
