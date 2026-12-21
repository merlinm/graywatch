/* The fog of war: what party tokens reveal, the GM's pause and reset, and sight in the dark. */

import { describe, expect, it } from 'vitest';
import {
  applyFogPatch,
  applyFogRuns,
  doorsOf,
  fogAt,
  fogBits,
  fogLayout,
  fogPatchBlocks,
  lightCells,
  partySight,
  monster,
  monsterInit,
  replayScene,
  viewshed,
  withDoors,
  type SceneLogEvent,
} from '../src';
import { player, sq, Table } from './helpers';

/* Two rooms, a door between (5 ft squares: 12 by 5, so 60 by 25 ft). */
const ROOMS = ['############', '#....#.....#', '#....+.....#', '#....#.....#', '############'];
const W = 60;
const at = (p: { x: number; y: number }) => p.y * W + p.x;
const ana = player('ana');
/* Is the cell revealed on the table's fog? */
const revealedAt = (t: Table, p: { x: number; y: number }) => fogAt(fogBits(t.w.scene.fog?.revealed, t.w.map!), fogLayout(t.w.map!), p.x, p.y);

describe('fog from the start', () => {
  it('a scene made with fog is black until the party first sees it', () => {
    const t = new Table({ rows: ROOMS, fog: true });
    expect(t.w.scene.fog).toEqual({ on: true, paused: false, revealed: null });
    expect(new Table({ rows: ROOMS }).w.scene.fog ?? null).toBeNull();
  });
});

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

describe('whose eyes', () => {
  it('a player sees now through their own tokens; the party through all of them', () => {
    const t = new Table({ rows: ROOMS });
    t.hero('ana', 2, 2);
    t.hero('cy', 8, 2);
    const ana_ = t.board.creatures.ana!.controller;
    expect(ana_).not.toBe(t.board.creatures.cy!.controller);
    const all = partySight(t.board, 'bright');
    const hers = partySight(t.board, 'bright', [], undefined, (c) => c.controller === ana_);
    expect([all[at(sq(1, 1))], all[at(sq(9, 2))]]).toEqual([1, 1]);
    expect([hers[at(sq(1, 1))], hers[at(sq(9, 2))]]).toEqual([1, 0]);
  });
});

describe('how far one sees', () => {
  /* One long hall, 16 by 5 squares (80 by 25 ft). */
  const HALL = ['################', '#..............#', '#..............#', '#..............#', '################'];
  const cell = (p: { x: number; y: number }) => p.y * 80 + p.x;
  it('in dim light, 60 ft (darkvision farther, where longer); in bright light, all in sight', () => {
    const t = new Table({ rows: HALL });
    t.hero('ana', 1, 2);
    const near = { x: 67, y: 12 }; /* 60 ft off */
    const far = { x: 72, y: 12 }; /* 65 ft off */
    const dim = partySight(t.board, 'dim');
    expect([dim[cell(near)], dim[cell(far)]]).toEqual([1, 0]);
    expect(partySight(t.board, 'bright')[cell(far)]).toBe(1);
    t.w.characters.ana!.sheet!.darkvisionFt = 120;
    expect(partySight(t.board, 'dim')[cell(far)]).toBe(1);
  });
});

describe('the fog of war', () => {
  it('reveals what the party sees; the GM pauses, resumes and resets it; it replays', () => {
    const t = new Table({ rows: ROOMS });
    t.hero('ana', 2, 2);
    const revealed = () => t.w.scene.fog?.revealed ?? '';
    const isRevealed = (p: { x: number; y: number }) => revealedAt(t, p);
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

  it('in the dark, darkvision sees to its range: along the way as the party walks', () => {
    const t = new Table({ rows: ROOMS });
    t.hero('ana', 1, 2);
    t.w.characters.ana!.sheet!.darkvisionFt = 30;
    const door = doorsOf(t.w.map!)[0]!;
    t.do({ type: 'scene.door', door: door.key, open: true });
    t.do({ type: 'scene.light', level: 'dark' });
    expect(t.refuse({ type: 'scene.light', level: 'murky' as never })).toBe('invalid');
    t.do({ type: 'fog.set', on: true });
    const isRevealed = (p: { x: number; y: number }) => revealedAt(t, p);
    expect(isRevealed(sq(1, 2))).toBe(true);
    expect(isRevealed(sq(4, 2))).toBe(true);
    expect(isRevealed(sq(8, 2))).toBe(false);
    t.do({ type: 'move', creatureId: 'ana', path: [sq(9, 2)] }, [], ana);
    /* Where it stopped, and the far room around it. */
    expect(isRevealed(sq(8, 2))).toBe(true);
    expect(isRevealed(sq(10, 3))).toBe(true);
  });

  it('in the dark, carried lights show what they shine on, walls stop them, and a far light shows its own patch', () => {
    const t = new Table({ rows: ROOMS });
    t.hero('ana', 1, 2);
    t.do({ type: 'scene.light', level: 'dark' });
    t.do({ type: 'fog.set', on: true });
    const isRevealed = (p: { x: number; y: number }) => revealedAt(t, p);
    /* No darkvision and no light: nothing but where she stands. */
    expect(isRevealed(sq(1, 2))).toBe(true);
    expect(isRevealed(sq(2, 2))).toBe(false);

    /* Only her player (or the GM) lights her torch. */
    expect(t.refuse({ type: 'token.light', tokenId: 'ana', light: 'torch' }, player('bob'))).toBe('forbidden');
    t.do({ type: 'token.light', tokenId: 'ana', light: 'torch' }, [], ana);
    expect(t.refuse({ type: 'token.light', tokenId: 'ana', light: 'torch' }, ana)).toBe('invalid');
    expect(isRevealed(sq(4, 2))).toBe(true);
    /* Bright out to 20 ft, dim to 40; the shut door stops it. */
    const lit = lightCells(t.board);
    expect(lit[at({ x: 7 + 15, y: 12 })]).toBe(2);
    expect(lit[at({ x: 7, y: 12 + 8 })]).toBe(2);
    expect(lit[at(sq(8, 2))]).toBe(0);
    expect(isRevealed(sq(8, 2))).toBe(false);

    /* A goblin's lantern in the far room: through the open door, its patch shows from afar. */
    t.monster(monsterInit(monster('goblin')!, { id: 'g1' }), 10, 2);
    t.do({ type: 'token.light', tokenId: 'g1', light: 'lantern' });
    const door = doorsOf(t.w.map!)[0]!;
    t.do({ type: 'scene.door', door: door.key, open: true });
    expect(isRevealed({ x: 50, y: 12 })).toBe(true);
    /* Put out: nothing new, what was seen stays remembered. */
    t.do({ type: 'token.light', tokenId: 'ana', light: null }, [], ana);
    expect(isRevealed(sq(4, 2))).toBe(true);

    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });

  it('placed lights: the GM places, moves and removes them; anyone lights or douses them', () => {
    const t = new Table({ rows: ROOMS });
    t.hero('ana', 1, 2);
    t.do({ type: 'scene.light', level: 'dark' });
    const door = doorsOf(t.w.map!)[0]!;
    t.do({ type: 'scene.door', door: door.key, open: true });
    t.do({ type: 'fog.set', on: true });
    const isRevealed = (p: { x: number; y: number }) => revealedAt(t, p);
    const brazier = { type: 'object.add', kind: 'light', pos: sq(9, 2), name: 'Brazier', brightFt: 15, dimFt: 15 } as const;
    expect(t.refuse(brazier, ana)).toBe('forbidden');
    expect(t.refuse({ ...brazier, pos: { x: 999, y: 0 } })).toBe('invalid');
    expect(t.refuse({ ...brazier, brightFt: 0, dimFt: 0 })).toBe('invalid');
    t.do(brazier);
    const id = t.w.scene.objects![0]!.id;
    expect(id).toBe('ob1');
    /* Its patch shows from across the room, through the open door. */
    expect(isRevealed(sq(9, 2))).toBe(true);
    expect(lightCells(t.board)[at(sq(9, 2))]).toBe(2);

    /* A player douses it; the GM moves it; dousing twice is refused. */
    t.do({ type: 'object.set', id, lit: false }, [], ana);
    expect(lightCells(t.board)[at(sq(9, 2))]).toBe(0);
    expect(t.refuse({ type: 'object.set', id, lit: false }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'object.set', id, pos: sq(8, 1) }, ana)).toBe('forbidden');
    t.do({ type: 'object.set', id, pos: sq(8, 1), lit: true });
    expect(t.w.scene.objects![0]!).toMatchObject({ pos: sq(8, 1), lit: true });
    expect(t.refuse({ type: 'object.remove', id }, ana)).toBe('forbidden');
    t.do({ type: 'object.remove', id });
    expect(t.w.scene.objects).toEqual([]);
    t.do(brazier);
    expect(t.w.scene.objects![0]!.id).toBe('ob2');

    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });

  it('labels and signs: the GM puts them up, changes, moves, hides and removes them; their words are checked', () => {
    const t = new Table({ rows: ROOMS });
    const sign = { type: 'label.add', kind: 'sign', pos: sq(2, 2), text: '  Keep   out ', more: 'By order of the warden.' } as const;
    expect(t.refuse(sign, ana)).toBe('forbidden');
    expect(t.refuse({ ...sign, text: '   ' })).toBe('invalid');
    expect(t.refuse({ ...sign, text: 'x'.repeat(61) })).toBe('invalid');
    expect(t.refuse({ ...sign, pos: { x: 999, y: 0 } })).toBe('invalid');
    t.do(sign);
    t.do({ type: 'label.add', kind: 'label', pos: sq(8, 2), text: 'The Vault', size: 'l', hidden: true });
    expect(t.w.scene.labels).toEqual([
      { id: 'lb1', kind: 'sign', pos: sq(2, 2), text: 'Keep out', more: 'By order of the warden.' },
      { id: 'lb2', kind: 'label', pos: sq(8, 2), text: 'The Vault', size: 'l', hidden: true },
    ]);
    expect(t.refuse({ type: 'label.set', id: 'lb1', hidden: true }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'label.set', id: 'lb1', text: 'Keep out' })).toBe('invalid');
    expect(t.refuse({ type: 'label.set', id: 'lb9', hidden: true })).toBe('invalid');
    /* An empty `more` takes it away; medium is the size left unsaid. */
    t.do({ type: 'label.set', id: 'lb1', more: '', pos: sq(3, 3) });
    t.do({ type: 'label.set', id: 'lb2', size: 'm', hidden: false });
    expect(t.w.scene.labels).toEqual([
      { id: 'lb1', kind: 'sign', pos: sq(3, 3), text: 'Keep out' },
      { id: 'lb2', kind: 'label', pos: sq(8, 2), text: 'The Vault' },
    ]);
    expect(t.refuse({ type: 'label.remove', id: 'lb1' }, ana)).toBe('forbidden');
    t.do({ type: 'label.remove', id: 'lb1' });
    t.do(sign);
    expect(t.w.scene.labels!.map((l) => l.id)).toEqual(['lb2', 'lb3']);

    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });

  it('pictures: the GM places, moves, sizes, turns, layers, orders, hides and removes them', () => {
    const t = new Table({ rows: ROOMS });
    const rug = { type: 'image.add', art: 'c7', x: 12.34, y: 8, w: 10, h: 5, rot: -90, name: '  Red   rug ' } as const;
    expect(t.refuse(rug, ana)).toBe('forbidden');
    expect(t.refuse({ ...rug, art: 'builtin/x.webp' })).toBe('invalid');
    expect(t.refuse({ ...rug, art: 'builtin/props/../x.svg' })).toBe('invalid');
    expect(t.refuse({ ...rug, art: 'builtin/props/crate.png' })).toBe('invalid');
    expect(t.refuse({ ...rug, w: 0.2 })).toBe('invalid');
    expect(t.refuse({ ...rug, h: 9999 })).toBe('invalid');
    expect(t.refuse({ ...rug, layer: 'sky' as 'over' })).toBe('invalid');
    t.do(rug);
    t.do({ type: 'image.add', art: 'c8', x: 999, y: -5, w: 20, h: 20, layer: 'over', hidden: true });
    t.do({ type: 'image.add', art: 'c9', x: 5, y: 5, w: 5, h: 5, rot: 360 });
    t.do({ type: 'image.add', art: 'builtin/props/crate.svg', x: 5, y: 5, w: 5, h: 5 });
    t.do({ type: 'image.remove', id: 'im4' });
    expect(t.w.scene.images).toEqual([
      { id: 'im1', art: 'c7', x: 12.3, y: 8, w: 10, h: 5, rot: 270, name: 'Red rug' },
      { id: 'im2', art: 'c8', x: t.w.map!.width, y: 0, w: 20, h: 20, layer: 'over', hidden: true },
      { id: 'im3', art: 'c9', x: 5, y: 5, w: 5, h: 5 },
    ]);
    expect(t.refuse({ type: 'image.set', id: 'im1', x: 1 }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'image.set', id: 'im1', x: 12.3 })).toBe('invalid');
    expect(t.refuse({ type: 'image.set', id: 'im9', x: 1 })).toBe('invalid');
    /* im3 is already the last floor picture drawn: to the front changes nothing. */
    expect(t.refuse({ type: 'image.set', id: 'im3', to: 'front' })).toBe('invalid');
    t.do({ type: 'image.set', id: 'im1', x: 20, y: 10.05, w: 7.5, rot: 0, name: '', to: 'front' });
    t.do({ type: 'image.set', id: 'im2', layer: 'floor', hidden: false, to: 'back' });
    expect(t.w.scene.images).toEqual([
      { id: 'im2', art: 'c8', x: t.w.map!.width, y: 0, w: 20, h: 20 },
      { id: 'im3', art: 'c9', x: 5, y: 5, w: 5, h: 5 },
      { id: 'im1', art: 'c7', x: 20, y: 10.1, w: 7.5, h: 5 },
    ]);
    expect(t.refuse({ type: 'image.remove', id: 'im1' }, ana)).toBe('forbidden');
    t.do({ type: 'image.remove', id: 'im3' });
    t.do(rug);
    expect(t.w.scene.images!.map((m) => m.id)).toEqual(['im2', 'im1', 'im5']);
    /* Scenery or loose; several moved at once, kept on the map. */
    expect(t.refuse({ type: 'image.set', id: 'im1', scenery: 'yes' as unknown as boolean })).toBe('invalid');
    t.do({ type: 'image.set', id: 'im2', scenery: true });
    expect(t.w.scene.images![0]!.scenery).toBe(true);
    expect(t.refuse({ type: 'images.shift', ids: ['im1'], dx: 1, dy: 0 }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'images.shift', ids: ['im1', 'im1'], dx: 1, dy: 0 })).toBe('invalid');
    expect(t.refuse({ type: 'images.shift', ids: ['im1', 'im9'], dx: 1, dy: 0 })).toBe('invalid');
    expect(t.refuse({ type: 'images.shift', ids: [], dx: 1, dy: 0 })).toBe('invalid');
    t.do({ type: 'images.shift', ids: ['im1', 'im2'], dx: 5, dy: -2 });
    expect(t.w.scene.images!.map((m) => [m.id, m.x, m.y])).toEqual([
      ['im2', t.w.map!.width, 0],
      ['im1', 25, 8.1],
      ['im5', 12.3, 8],
    ]);
    t.do({ type: 'image.set', id: 'im2', scenery: false });
    expect(t.w.scene.images![0]!.scenery).toBeUndefined();
    /* A token look: square in its sizes, on the squares like a creature, never turned, on the floor. */
    expect(t.refuse({ type: 'image.set', id: 'im1', look: 'disc' as 'token' })).toBe('invalid');
    t.do({ type: 'image.add', art: 'builtin/props/crate.svg', x: 11, y: 8.6, w: 7, h: 3, rot: 45, layer: 'over', look: 'token' });
    expect(t.w.scene.images!.at(-1)).toEqual({ id: 'im6', art: 'builtin/props/crate.svg', x: 12.5, y: 7.5, w: 5, h: 5, look: 'token' });
    t.do({ type: 'image.set', id: 'im6', w: 10 });
    expect(t.w.scene.images!.at(-1)).toMatchObject({ x: 15, y: 10, w: 10, h: 10 });
    t.do({ type: 'image.set', id: 'im6', w: 99, h: 99 });
    expect(t.w.scene.images!.at(-1)).toMatchObject({ w: 30, h: 30 });
    t.do({ type: 'image.set', id: 'im6', w: 5, rot: 90 });
    t.do({ type: 'images.shift', ids: ['im6'], dx: 6, dy: 1 });
    expect(t.w.scene.images!.at(-1)).toEqual({ id: 'im6', art: 'builtin/props/crate.svg', x: 22.5, y: 17.5, w: 5, h: 5, look: 'token' });
    /* A quarter-square piece: in the middle of a quarter. */
    t.do({ type: 'image.set', id: 'im6', w: 2 });
    expect(t.w.scene.images!.at(-1)).toMatchObject({ x: 23.75, y: 18.75, w: 2.5, h: 2.5 });
    t.do({ type: 'images.shift', ids: ['im6'], dx: 2.5, dy: 0 });
    expect(t.w.scene.images!.at(-1)).toMatchObject({ x: 26.25, y: 18.75 });
    t.do({ type: 'image.set', id: 'im6', w: 5 });
    t.do({ type: 'image.set', id: 'im6', look: 'picture', rot: 90 });
    expect(t.w.scene.images!.at(-1)).toEqual({ id: 'im6', art: 'builtin/props/crate.svg', x: 27.5, y: 17.5, w: 5, h: 5, rot: 90 });

    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });
});

describe('the fog in blocks', () => {
  /* A hall 120 ft long (three blocks across), two rooms deep. */
  const HALL = ['########################', '#......................#', '#......................#', '########################'];
  it('a reveal sends only the blocks that gained a cell, each whole; applying one twice changes nothing; a reset counts', () => {
    const t = new Table({ rows: HALL, fog: true });
    t.hero('ana', 1, 1);
    const L = fogLayout(t.w.map!);
    expect(L.blocks).toBe(3);
    const reveals = () => t.log.filter((r) => r.event.type === 'fog.revealed').map((r) => r.event as { z: string });
    /* The hall is open: all three blocks at once. */
    expect(fogPatchBlocks(reveals()[0]!.z).map((b) => b.block)).toEqual([0, 1, 2]);
    const before = t.w.scene.fog!.revealed;
    expect(applyFogPatch(before, t.w.map!, reveals()[0]!.z)).toBe(before);
    /* Walking on reveals nothing new: no event. */
    const n = reveals().length;
    t.do({ type: 'move', creatureId: 'ana', path: [sq(3, 1)] }, [], ana);
    expect(reveals().length).toBe(n);
    /* A reset (the party at once sees again what it sees from where it stands) counts. */
    t.do({ type: 'fog.reset' });
    expect(t.w.scene.fog?.epoch).toBe(1);
  });

  it('older scenes and events (a character per cell, runs of cells) still read', () => {
    const t = new Table({ rows: HALL });
    const L = fogLayout(t.w.map!);
    const cells = '0'.repeat(L.w * L.h).split('');
    cells[5 * L.w + 7] = '1';
    cells[10 * L.w + 100] = '1';
    const bits = fogBits(cells.join(''), t.w.map!);
    expect([fogAt(bits, L, 7, 5), fogAt(bits, L, 100, 10), fogAt(bits, L, 8, 5)]).toEqual([true, true, false]);
    const ran = fogBits(applyFogRuns(null, t.w.map!, [5 * L.w + 7, 3]), t.w.map!);
    expect([fogAt(ran, L, 7, 5), fogAt(ran, L, 9, 5), fogAt(ran, L, 10, 5)]).toEqual([true, true, false]);
  });
});
