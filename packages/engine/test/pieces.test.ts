/* Map pieces that give light or are signs, and the signs and lights of old made into such pieces. */

import { describe, expect, it } from 'vitest';
import { adoptedPieces, LANTERN_ART, lightCell, lightCells, picturePlace, readMapFile, replayScene, SIGN_ART, type SceneLogEvent } from '../src';
import { imagesIn } from '../src/mapfile';
import { PROP_ART } from '../src/types';
import { player, sq, Table } from './helpers';

/* Two rooms, a door between (5 ft squares: 12 by 5, so 60 by 25 ft). */
const ROOMS = ['############', '#....#.....#', '#....+.....#', '#....#.....#', '############'];
const W = 60;
const at = (p: { x: number; y: number }) => p.y * W + p.x;
const ana = player('ana');
const replays = (t: Table) => {
  const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
  expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
};

describe('pieces that give light', () => {
  it('the GM gives a piece a light; anyone lights it or puts it out; a hidden one gives none', () => {
    const t = new Table({ rows: ROOMS });
    t.do({ type: 'scene.light', level: 'dark' });
    const lantern = {
      type: 'image.add',
      art: LANTERN_ART,
      x: 47,
      y: 12,
      w: 2.5,
      h: 2.5,
      name: 'Lantern',
      look: 'token',
      light: { brightFt: 15, dimFt: 15 },
    } as const;
    expect(t.refuse({ ...lantern, light: { brightFt: 0, dimFt: 0 } })).toBe('invalid');
    expect(t.refuse({ ...lantern, light: { brightFt: 15.5, dimFt: 0 } })).toBe('invalid');
    expect(t.refuse({ ...lantern, light: { brightFt: 200, dimFt: 0 } })).toBe('invalid');
    t.do(lantern);
    expect(t.w.scene.images![0]).toEqual({
      id: 'im1',
      art: LANTERN_ART,
      x: 46.25,
      y: 11.25,
      w: 2.5,
      h: 2.5,
      name: 'Lantern',
      look: 'token',
      light: { brightFt: 15, dimFt: 15, lit: true },
    });
    expect(lightCells(t.board)[at({ x: 46, y: 11 })]).toBe(2);
    expect(lightCells(t.board)[at({ x: 46, y: 3 })]).toBe(0);

    /* A player puts it out; twice is refused; the GM alone changes how far it reaches. */
    t.do({ type: 'image.lit', id: 'im1', lit: false }, [], ana);
    expect(lightCells(t.board)[at({ x: 46, y: 11 })]).toBe(0);
    expect(t.refuse({ type: 'image.lit', id: 'im1', lit: false }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'image.set', id: 'im1', light: { brightFt: 5, dimFt: 5 } }, ana)).toBe('forbidden');
    t.do({ type: 'image.set', id: 'im1', light: { brightFt: 5, dimFt: 5 } });
    expect(t.w.scene.images![0]!.light).toEqual({ brightFt: 5, dimFt: 5, lit: false });
    t.do({ type: 'image.lit', id: 'im1', lit: true });

    /* Hidden: it gives no light, and players cannot find it to light it. */
    t.do({ type: 'image.set', id: 'im1', hidden: true });
    expect(lightCells(t.board)[at({ x: 46, y: 11 })]).toBe(0);
    expect(t.refuse({ type: 'image.lit', id: 'im1', lit: false }, ana)).toBe('invalid');
    t.do({ type: 'image.set', id: 'im1', hidden: false, light: null });
    expect(t.w.scene.images![0]!.light).toBeUndefined();
    expect(t.refuse({ type: 'image.lit', id: 'im1', lit: true })).toBe('invalid');
    replays(t);
  });

  it('a light against a wall shines from the nearest open square under it', () => {
    const t = new Table({ rows: ROOMS });
    /* Square (0, 1) is wall: a piece astride it and the room shines from the room. */
    expect(lightCell(t.board.map, { x: 4.5, y: 7.5, w: 5 })).toEqual({ x: 5, y: 7 });
    expect(lightCell(t.board.map, { x: 7.5, y: 7.5, w: 5 })).toEqual({ x: 7, y: 7 });
  });
});

describe('signs', () => {
  it('a sign needs words on it; what it says when clicked is kept within bounds', () => {
    const t = new Table({ rows: ROOMS });
    const sign = {
      type: 'image.add',
      art: SIGN_ART,
      x: 12,
      y: 12,
      w: 5,
      h: 5,
      look: 'token',
      name: 'Keep out',
      sign: { more: '  Beware the dog.  ' },
    } as const;
    expect(t.refuse({ ...sign, name: '' })).toBe('invalid');
    expect(t.refuse({ ...sign, sign: { more: 'x'.repeat(1001) } })).toBe('invalid');
    expect(t.refuse(sign, ana)).toBe('forbidden');
    t.do(sign);
    expect(t.w.scene.images![0]).toMatchObject({ name: 'Keep out', sign: { more: 'Beware the dog.' } });
    expect(t.refuse({ type: 'image.set', id: 'im1', name: '' })).toBe('invalid');
    t.do({ type: 'image.set', id: 'im1', sign: { more: '' } });
    expect(t.w.scene.images![0]!.sign).toEqual({});
    t.do({ type: 'image.set', id: 'im1', sign: null });
    expect(t.w.scene.images![0]!.sign).toBeUndefined();
    replays(t);
  });
});

describe('signs and lights of old', () => {
  it('the GM makes them pieces: words, what is read, hidden and lit kept; labels stay as they are', () => {
    const t = new Table({ rows: ROOMS });
    t.do({ type: 'scene.light', level: 'dark' });
    expect(t.refuse({ type: 'pieces.adopt' })).toBe('invalid');
    t.do({ type: 'label.add', kind: 'label', pos: { x: 10, y: 10 }, text: 'The cellar' });
    t.do({ type: 'label.add', kind: 'sign', pos: { x: 12, y: 7 }, text: 'Mind the step', more: 'It is steep.', hidden: true });
    t.do({ type: 'object.add', kind: 'light', pos: sq(9, 2), name: 'Brazier', brightFt: 15, dimFt: 15 });
    t.do({ type: 'object.add', kind: 'light', pos: sq(2, 2), name: 'Candle', brightFt: 0, dimFt: 5 });
    t.do({ type: 'object.set', id: 'ob2', lit: false }, [], ana);
    t.do({ type: 'image.add', art: 'c7', x: 30, y: 12, w: 5, h: 5 });
    expect(t.refuse({ type: 'pieces.adopt' }, ana)).toBe('forbidden');
    t.do({ type: 'pieces.adopt' });
    expect(t.w.scene.labels!.map((l) => l.text)).toEqual(['The cellar']);
    expect(t.w.scene.objects).toEqual([]);
    expect(t.w.scene.images).toEqual([
      { id: 'im1', art: 'c7', x: 30, y: 12, w: 5, h: 5 },
      {
        id: 'im2',
        art: SIGN_ART,
        x: 12.5,
        y: 7.5,
        w: 5,
        h: 5,
        name: 'Mind the step',
        hidden: true,
        scenery: true,
        look: 'token',
        sign: { more: 'It is steep.' },
      },
      {
        id: 'im3',
        art: LANTERN_ART,
        x: 48.75,
        y: 13.75,
        w: 2.5,
        h: 2.5,
        name: 'Brazier',
        scenery: true,
        look: 'token',
        light: { brightFt: 15, dimFt: 15, lit: true },
      },
      {
        id: 'im4',
        art: LANTERN_ART,
        x: 13.75,
        y: 13.75,
        w: 2.5,
        h: 2.5,
        name: 'Candle',
        scenery: true,
        look: 'token',
        light: { brightFt: 0, dimFt: 5, lit: false },
      },
    ]);
    /* The brazier still lights its spot. */
    expect(lightCells(t.board)[at(sq(9, 2))]).toBe(2);
    expect(t.refuse({ type: 'pieces.adopt' })).toBe('invalid');
    replays(t);
  });

  it('as many as there is room for among the pictures; the rest stay as they were', () => {
    const map = { width: 60, height: 25 };
    expect(adoptedPieces(map, [], [{ pos: { x: 0, y: 0 }, name: 'Lamp', brightFt: 5, dimFt: 5, lit: true }])[0]).toMatchObject({ x: 1.25, y: 1.25 });
    const t = new Table({ rows: ROOMS });
    for (let k = 0; k < 199; k++) t.do({ type: 'image.add', art: 'c7', x: 30, y: 12, w: 1, h: 1 });
    t.do({ type: 'object.add', kind: 'light', pos: sq(9, 2), name: 'Brazier', brightFt: 15, dimFt: 15 });
    t.do({ type: 'object.add', kind: 'light', pos: sq(2, 2), name: 'Candle', brightFt: 0, dimFt: 5 });
    t.do({ type: 'pieces.adopt' });
    expect(t.w.scene.images!.length).toBe(200);
    expect(t.w.scene.objects!.map((o) => o.name)).toEqual(['Candle']);
    expect(t.refuse({ type: 'pieces.adopt' })).toBe('invalid');
  });

  it('a map file carries pieces with their light and sign', () => {
    const file = {
      format: 'graywatch-map',
      version: 2,
      widthFt: 20,
      heightFt: 20,
      terrain: '400.',
      images: [
        { art: LANTERN_ART, x: 3.75, y: 3.75, w: 2.5, h: 2.5, name: 'Lamp', look: 'token', light: { brightFt: 10, dimFt: 10, lit: false } },
        { art: SIGN_ART, x: 12.5, y: 12.5, w: 5, h: 5, name: 'Inn', look: 'token', sign: { more: 'Rooms to let.' } },
        { art: SIGN_ART, x: 12.5, y: 2.5, w: 5, h: 5, look: 'token', sign: {}, light: { brightFt: 0, dimFt: 0 } },
      ],
    };
    const r = readMapFile(file);
    expect(r.steps.filter((s) => s.type === 'image.add')).toEqual([
      { type: 'image.add', art: LANTERN_ART, x: 3.8, y: 3.8, w: 2.5, h: 2.5, name: 'Lamp', look: 'token', light: { brightFt: 10, dimFt: 10, lit: false } },
      { type: 'image.add', art: SIGN_ART, x: 12.5, y: 12.5, w: 5, h: 5, name: 'Inn', look: 'token', sign: { more: 'Rooms to let.' } },
      { type: 'image.add', art: SIGN_ART, x: 12.5, y: 2.5, w: 5, h: 5, look: 'token' },
    ]);
  });
});

describe('pictures turned together', () => {
  it('turns each picture round a point, a token piece staying on the squares and unturned', () => {
    const t = new Table({ rows: ROOMS });
    t.do({ type: 'image.add', art: 'builtin/props/crate.svg', x: 30, y: 10, w: 10, h: 4 });
    t.do({ type: 'image.add', art: 'builtin/props/crate.svg', x: 22.5, y: 12.5, w: 5, h: 5, look: 'token' });
    expect(t.refuse({ type: 'images.turn', ids: ['im1'], cx: 20, cy: 10, deg: 90 }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'images.turn', ids: ['im1', 'im9'], cx: 20, cy: 10, deg: 90 })).toBe('invalid');
    expect(t.refuse({ type: 'images.turn', ids: ['im1'], cx: 20, cy: 10, deg: 360 })).toBe('invalid');
    t.do({ type: 'images.turn', ids: ['im1', 'im2'], cx: 20, cy: 10, deg: 90 });
    /* A quarter turn clockwise: 10 ft east of the point goes 10 ft south of it; the 2.5 ft east and south, 2.5 west and south. */
    expect(t.w.scene.images!.map((m) => [m.x, m.y, m.rot])).toEqual([
      [20, 20, 90],
      [17.5, 12.5, undefined],
    ]);
    t.do({ type: 'images.turn', ids: ['im1'], cx: 20, cy: 20, deg: -90 });
    expect(t.w.scene.images![0]!.rot).toBeUndefined();
    replays(t);
  });
});

describe('clearing the map', () => {
  it('the GM takes every picture away at once, scenery too, and all labels or all signs', () => {
    const t = new Table({ rows: ROOMS });
    t.do({ type: 'image.add', art: 'builtin/props/crate.svg', x: 10, y: 10, w: 4, h: 4 });
    t.do({ type: 'image.add', art: 'builtin/props/well.svg', x: 30, y: 10, w: 10, h: 10, scenery: true });
    t.do({ type: 'label.add', kind: 'label', pos: { x: 2, y: 2 }, text: 'Hall' });
    t.do({ type: 'label.add', kind: 'label', pos: { x: 7, y: 2 }, text: 'Cellar' });
    t.do({ type: 'label.add', kind: 'sign', pos: { x: 3, y: 3 }, text: 'Keep out' });
    expect(t.refuse({ type: 'images.clear' }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'labels.clear', kind: 'label' }, ana)).toBe('forbidden');
    t.do({ type: 'images.clear' });
    expect(t.w.scene.images).toEqual([]);
    expect(t.refuse({ type: 'images.clear' })).toBe('invalid');
    t.do({ type: 'labels.clear', kind: 'label' });
    expect(t.w.scene.labels!.map((l) => l.text)).toEqual(['Keep out']);
    expect(t.refuse({ type: 'labels.clear', kind: 'label' })).toBe('invalid');
    expect(t.refuse({ type: 'labels.clear', kind: 'note' as 'label' })).toBe('invalid');
    t.do({ type: 'labels.clear', kind: 'sign' });
    expect(t.w.scene.labels).toEqual([]);
    replays(t);
  });

  it('a library picture keeps only a valid placing; a token is square in a token size', () => {
    expect(picturePlace({ w: 12.34, h: 4, layer: 'over', scenery: false, look: 'odd', more: 1 })).toEqual({ w: 12.3, h: 4, layer: 'over', scenery: false });
    expect(picturePlace({ w: 0.1, h: 4 })).toEqual({});
    expect(picturePlace({ w: 9, look: 'token' })).toEqual({ look: 'token' });
    expect(picturePlace({ w: 9, h: 3, look: 'token' })).toEqual({ look: 'token', w: 10, h: 10 });
    expect(picturePlace('x')).toEqual({});
    expect(picturePlace({ w: 20, h: 10, tile: 5 })).toEqual({ w: 20, h: 10, tile: 5 });
    expect(picturePlace({ tile: 1.5 })).toEqual({});
    expect(picturePlace({ tile: 11 })).toEqual({});
    expect(picturePlace({ tile: 5, look: 'token' })).toEqual({ look: 'token' });
  });
});

describe('repeating pictures', () => {
  it('floor scenery goes in under the loose floor pictures, over the scenery before it', () => {
    const t = new Table({ rows: ROOMS });
    const add = (name: string, more: object) => t.do({ type: 'image.add', art: 'builtin/props/crate.svg', x: 10, y: 10, w: 5, h: 5, name, ...more } as never);
    add('crate', {});
    add('roof', { scenery: true, layer: 'over' });
    add('flagstone', { scenery: true, tile: 5 });
    add('barrel', {});
    add('ice', { scenery: true, tile: 5 });
    expect(t.w.scene.images!.map((m) => m.name)).toEqual(['flagstone', 'ice', 'crate', 'roof', 'barrel']);
    replays(t);
  });

  it('repeat in whole-foot tiles of 1 to 10 ft, cover all their box, never as a token, and keep it in a map file', () => {
    const t = new Table({ rows: ROOMS });
    const floor = { type: 'image.add', art: 'builtin/props/tile-flagstone.svg', x: 20, y: 10, w: 40, h: 20, scenery: true } as const;
    expect(t.refuse({ ...floor, tile: 0 })).toBe('invalid');
    expect(t.refuse({ ...floor, tile: 11 })).toBe('invalid');
    expect(t.refuse({ ...floor, tile: 2.5 })).toBe('invalid');
    expect(t.refuse({ ...floor, tile: 5, look: 'token' })).toBe('invalid');
    t.do({ ...floor, tile: 5 });
    expect(t.w.scene.images![0]).toEqual({ id: 'im1', art: floor.art, x: 20, y: 10, w: 40, h: 20, scenery: true, tile: 5 });
    t.do({ type: 'image.set', id: 'im1', w: 41, tile: 1 });
    expect(t.w.scene.images![0]!.tile).toBe(1);
    t.do({ type: 'image.set', id: 'im1', look: 'token' });
    expect(t.w.scene.images![0]!.tile).toBeUndefined();
    t.do({ type: 'image.set', id: 'im1', look: 'picture', w: 40, h: 20, tile: 10 });
    t.do({ type: 'image.set', id: 'im1', tile: null });
    expect(t.w.scene.images![0]!.tile).toBeUndefined();
    t.do({ type: 'image.set', id: 'im1', tile: 10 });
    replays(t);
    const read = imagesIn(
      [
        { art: floor.art, x: 20, y: 10, w: 40, h: 20, tile: 10, shape: 'x' },
        { art: floor.art, x: 20, y: 10, w: 40, h: 20, tile: 12 },
      ],
      { width: 60, height: 25 },
      PROP_ART,
    );
    expect(read.map((m) => m.tile)).toEqual([10, undefined]);
  });
});
