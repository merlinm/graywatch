/* The fog of war: what party tokens reveal, the GM's pause and reset, and sight in the dark. */

import { describe, expect, it } from 'vitest';
import { doorsOf, monster, monsterInit, replayScene, viewshed, withDoors, type SceneLogEvent } from '../src';
import { player, sq, Table } from './helpers';

/* Two rooms, a door between (5 ft squares: 12 by 5, so 60 by 25 ft). */
const ROOMS = ['############', '#....#.....#', '#....+.....#', '#....#.....#', '############'];
const W = 60;
const at = (p: { x: number; y: number }) => p.y * W + p.x;
const ana = player('ana');

describe('sight', () => {
  it('walls and shut doors stop it; an open door lets it through', () => {
    const t = new Table({ rows: ROOMS });
    const seen = new Uint8Array(W * 25);
    viewshed(t.w.map!, sq(2, 2), Infinity, seen);
    expect(seen[at(sq(1, 1))]).toBe(1);
    expect(seen[at({ x: 25, y: 12 })]).toBe(1); /* the door's own face */
    expect(seen[at(sq(8, 2))]).toBe(0);
    const door = doorsOf(t.w.map!)[0]!;
    const open = new Uint8Array(W * 25);
    viewshed(withDoors(t.w.map!, { [door.key]: true }), sq(2, 2), Infinity, open);
    expect(open[at(sq(8, 2))]).toBe(1);
    /* A limit: nothing past it. */
    const near = new Uint8Array(W * 25);
    viewshed(t.w.map!, sq(2, 2), 6, near);
    expect(near[at({ x: 12, y: 12 })]).toBe(1);
    expect(near[at(sq(1, 1))]).toBe(0);
  });
});

describe('the fog of war', () => {
  it('reveals what the party sees; the GM pauses, resumes and resets it; it replays', () => {
    const t = new Table({ rows: ROOMS });
    t.hero('ana', 2, 2);
    const revealed = () => t.w.scene.fog?.revealed ?? '';
    const isRevealed = (p: { x: number; y: number }) => revealed()[at(p)] === '1';
    expect(t.refuse({ type: 'fog.set', on: true }, ana)).toBe('forbidden');
    t.do({ type: 'fog.set', on: true });
    expect(isRevealed(sq(1, 1))).toBe(true);
    expect(isRevealed(sq(8, 2))).toBe(false);
    /* Monsters never clear the fog. */
    t.monster(monsterInit(monster('goblin')!, { id: 'g1' }), 8, 2);
    expect(isRevealed(sq(8, 2))).toBe(false);

    /* Paused: opening the door shows nothing new. Resumed: what the party sees now. */
    t.do({ type: 'fog.pause', paused: true });
    const door = doorsOf(t.w.map!)[0]!;
    t.do({ type: 'scene.door', door: door.key, open: true });
    expect(isRevealed(sq(8, 2))).toBe(false);
    t.do({ type: 'fog.pause', paused: false });
    expect(isRevealed(sq(8, 2))).toBe(true);

    /* Reset while paused covers everything; turning the fog off and on keeps what was revealed. */
    t.do({ type: 'fog.pause', paused: true });
    t.do({ type: 'fog.reset' });
    expect(t.w.scene.fog?.revealed).toBeNull();
    t.do({ type: 'fog.pause', paused: false });
    const before = revealed();
    t.do({ type: 'fog.set', on: false });
    t.do({ type: 'fog.set', on: true });
    expect(revealed()).toBe(before);

    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });

  it('in the dark, only darkvision sees: along the way as the party walks', () => {
    const t = new Table({ rows: ROOMS });
    t.hero('ana', 1, 2);
    t.w.characters.ana!.sheet!.darkvisionFt = 5;
    const door = doorsOf(t.w.map!)[0]!;
    t.do({ type: 'scene.door', door: door.key, open: true });
    t.do({ type: 'scene.light', level: 'dark' });
    expect(t.refuse({ type: 'scene.light', level: 'murky' as never })).toBe('invalid');
    t.do({ type: 'fog.set', on: true });
    const isRevealed = (p: { x: number; y: number }) => t.w.scene.fog?.revealed?.[at(p)] === '1';
    expect(isRevealed(sq(1, 2))).toBe(true);
    expect(isRevealed(sq(4, 2))).toBe(false);
    t.do({ type: 'move', creatureId: 'ana', path: [sq(9, 2)] }, [], ana);
    /* Passed by on the way, and where it stopped; not the far corner. */
    expect(isRevealed(sq(4, 2))).toBe(true);
    expect(isRevealed(sq(9, 2))).toBe(true);
    expect(isRevealed(sq(10, 3))).toBe(false);
  });
});
