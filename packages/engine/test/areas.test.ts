import { describe, expect, it } from 'vitest';
import {
  areaEffect,
  areaMask,
  AREA_PRESETS,
  findPath,
  groundCells,
  hazardOn,
  imagesIn,
  inArea,
  masked,
  monster,
  monsterInit,
  placedImages,
  presetEffect,
  SCENE_ART,
  type AreaEffect,
  type SceneIntent,
  type SpellZone,
  type Spellcasting,
} from '../src';
import { ev, GM, player, sq, Table, WIZARD } from './helpers';

const wiz = player('wiz');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const HALL = ['######################', '#....................#', '#....................#', '#....................#', '######################'];

/** A tile over the squares x0 to x1 (whole squares), rows 1 to 3 of the hall. */
const lay = (art: string, x0: number, x1: number, more: Partial<SceneIntent & { type: 'image.add' }> = {}): SceneIntent => ({
  type: 'image.add',
  art: `builtin/props/${art}.svg`,
  x: ((x0 + x1 + 1) * 5) / 2,
  y: 12.5,
  w: (x1 - x0 + 1) * 5,
  h: 15,
  tile: 5,
  scenery: true,
  effect: presetEffect(`builtin/props/${art}.svg`),
  ...more,
});

describe('ground that does something', () => {
  it('every preset reads back as it is', () => {
    for (const e of Object.values(AREA_PRESETS)) expect(areaEffect(structuredClone(e))).toEqual(e);
  });

  it('refuses effects that do nothing or cannot be read, and drops them from a picture that does not repeat', () => {
    expect(areaEffect({ name: 'x' })).toBeNull();
    expect(areaEffect({ name: 'x', costFt: 9 })).toBeNull();
    expect(areaEffect({ name: 'x', damage: [{ dice: '999d10', type: 'fire' }] })).toBeNull();
    expect(areaEffect({ name: 'x', damage: [{ dice: 'fire', type: 'fire' }] })).toBeNull();
    expect(areaEffect({ name: 'x', condition: 'restrained', lasts: 'save' })).toBeNull();
    const t = new Table({ rows: HALL });
    expect(t.refuse(lay('tile-mud', 5, 6, { effect: { name: 'x' } }))).toBe('invalid');
    t.do(lay('tile-mud', 5, 6));
    t.do({ type: 'image.set', id: 'im1', tile: null });
    expect(t.w.scene.images![0]!.effect).toBeUndefined();
  });

  it('slows, the dearest counting; hidden ground costs nothing', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g'), 1, 1);
    t.do(lay('tile-mud', 3, 4));
    expect(findPath(t.board, 'g', sq(6, 1))?.costFt).toBe(35);
    t.do(lay('tile-water-deep', 3, 4));
    expect(findPath(t.board, 'g', sq(6, 1))?.costFt).toBe(45);
    t.do({ type: 'image.set', id: 'im2', hidden: true });
    expect(findPath(t.board, 'g', sq(6, 1))?.costFt).toBe(35);
  });

  it('ice: one sheet with ice painted or laid beside it, a save every 5 ft', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g'), 1, 1);
    t.start([5]);
    t.do(lay('tile-ice', 2, 2));
    t.do(lay('tile-ice', 3, 3));
    /* 10 ft over the two together: two saves, the second failing (d20 7 + 2). */
    const walk = t.do({ type: 'move', creatureId: 'g', path: [sq(4, 1)] }, [10, 7]);
    expect(t.types(walk).filter((x) => x === 'save.rolled')).toHaveLength(2);
    expect(t.c('g').conditions).toContain('prone');
  });

  it('fire hurts on coming in and on starting a turn there, once a turn, from nobody', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 30), 1, 1);
    t.monster(mob('goblin', 'h', 30), 1, 3);
    t.start([15, 5]);
    t.do(lay('tile-fire', 3, 4));
    t.do(lay('tile-fire', 5, 6));
    /* Through both patches (the same fire) and out again: once. */
    const walk = t.do({ type: 'move', creatureId: 'g', path: [sq(3, 1)] }, [4]);
    expect(ev(walk, 'damage.dealt')).toMatchObject({ sourceId: null, targetId: 'g' });
    expect(t.c('g').hp).toBe(26);
    expect(ev(t.do({ type: 'move', creatureId: 'g', path: [sq(5, 1)] }), 'damage.dealt')).toBeUndefined();
    t.do({ type: 'turn.end', creatureId: 'g' });
    const next = t.do({ type: 'turn.end', creatureId: 'h' }, [6]);
    expect(ev(next, 'damage.dealt')).toMatchObject({ targetId: 'g' });
    expect(t.c('g').hp).toBe(20);
  });

  it('works outside a fight, and does nothing with the rules engine off', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 30), 1, 1);
    t.do(lay('tile-lava', 3, 4));
    t.do({ type: 'move', creatureId: 'g', path: [sq(3, 1)] }, [1, 1, 1, 1, 1, 1]);
    expect(t.c('g').hp).toBe(24);
    const off = new Table({ rows: HALL });
    off.monster(mob('goblin', 'g', 30), 1, 1);
    off.do(lay('tile-lava', 3, 4));
    off.do({ type: 'scene.engine', on: false });
    off.do({ type: 'move', creatureId: 'g', path: [sq(3, 1)] });
    expect(off.c('g').hp).toBe(30);
  });

  it('brambles cut for every 5 ft', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 30), 1, 1);
    t.do(lay('tile-brambles', 2, 3));
    t.do({ type: 'move', creatureId: 'g', path: [sq(5, 1)] }, [2, 3]);
    expect(t.c('g').hp).toBe(25);
  });

  it('webs hold until a save at the end of a turn, or until they are gone', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 30), 1, 1);
    t.start([5]);
    t.do(lay('tile-webs', 3, 5));
    t.do({ type: 'move', creatureId: 'g', path: [sq(3, 1)] }, [2]);
    expect(t.c('g').conditions).toContain('restrained');
    /* The turn ends (held, so at a disadvantage: 3 fails); its next starts, still held, with no new save. */
    t.do({ type: 'turn.end', creatureId: 'g' }, [3, 15]);
    expect(t.c('g').conditions).toContain('restrained');
    t.do({ type: 'image.remove', id: 'im1' });
    expect(t.c('g').conditions).not.toContain('restrained');
    expect(t.c('g').effects).toEqual([]);
  });

  it('gas poisons until the next turn, and spares those it cannot', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 30), 1, 1);
    t.monster(mob('skeleton', 's', 30), 1, 2);
    t.start([15, 5]);
    t.do(lay('tile-poison-gas', 3, 5));
    t.do({ type: 'move', creatureId: 'g', path: [sq(3, 1)] }, [2]);
    expect(t.c('g').conditions).toContain('poisoned');
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(ev(t.do({ type: 'move', creatureId: 's', path: [sq(3, 2)] }), 'save.rolled')).toBeUndefined();
    /* Its turn comes round: free of it, then a new save, which it makes. */
    t.do({ type: 'turn.end', creatureId: 's' }, [18]);
    expect(t.c('g').conditions).not.toContain('poisoned');
  });
});

describe('the shapes of ground', () => {
  const t = new Table({ rows: HALL });
  const map = t.board.map;
  it('round, a cone that opens the way it is turned, and turned boxes', () => {
    const at = { x: 50.5, y: 12.5, w: 10, h: 10 };
    expect(inArea(map, at, { x: 46, y: 8 })).toBe(true);
    expect(inArea(map, { ...at, area: 'circle' }, { x: 46, y: 8 })).toBe(false);
    expect(inArea(map, { ...at, area: 'circle' }, { x: 45, y: 12 })).toBe(true);
    /* Up: its point at the bottom. Turned a quarter: its point to the left. */
    expect(inArea(map, { ...at, area: 'cone' }, { x: 46, y: 8 })).toBe(true);
    expect(inArea(map, { ...at, area: 'cone' }, { x: 46, y: 16 })).toBe(false);
    expect(inArea(map, { ...at, area: 'cone', rot: 90 }, { x: 54, y: 16 })).toBe(true);
    expect(inArea(map, { ...at, area: 'cone', rot: 90 }, { x: 46, y: 16 })).toBe(false);
    expect(inArea(map, { ...at, w: 2, h: 20, rot: 90 }, { x: 59, y: 12 })).toBe(true);
    expect(inArea(map, { ...at, w: 2, h: 20, rot: 90 }, { x: 50, y: 16 })).toBe(false);
  });

  it('one that stops at walls covers just the ground a spell of that size would', () => {
    const w = new Table({
      rows: ['######################', '#....................#', '######################', '#....................#', '######################'],
    }).board.map;
    const cells = groundCells(w, sq(8, 1), 20);
    const mask = areaMask(w, { x: sq(8, 1).x + 0.5, y: sq(8, 1).y + 0.5, w: 40, h: 40, area: 'circle', spreads: true });
    for (let y = 0; y < w.height; y++) for (let x = 0; x < w.width; x++) expect(masked(mask, { x, y })).toBe(cells.has(y * w.width + x));
  });
});

describe('ground a spell lays', () => {
  const CASTER: Spellcasting = {
    ...WIZARD,
    spells: ['plant-growth', 'spike-growth', 'sleet-storm'].map((x) => `srd51:spell:${x}`),
    slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0],
  };
  const cast = (spellId: string) => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.do({ type: 'cast', casterId: 'wiz', spellId, point: sq(10, 2) }, [], wiz);
    return t;
  };
  const drop = (t: Table) => t.do({ type: 'effect.end', effectId: t.c('wiz').concentration!.effectId }, [], wiz);

  it('kept, it stays when the spell ends, as ground of its own', () => {
    const t = cast('spike-growth');
    expect(t.refuse({ type: 'image.keep', id: 'im1', keep: true }, wiz)).toBe('forbidden');
    t.do({ type: 'image.keep', id: 'im1', keep: true });
    expect(t.w.scene.images![0]!.source).toMatchObject({ casterId: 'wiz', kept: true });
    drop(t);
    expect(t.w.scene.images).toHaveLength(1);
    expect(t.w.scene.images![0]!.source).toBeUndefined();
    expect(t.w.scene.images![0]!.effect).toMatchObject({ thorns: [{ dice: '2d4', type: 'piercing' }] });
    expect(t.refuse({ type: 'image.keep', id: 'im1', keep: true })).toBe('invalid');
  });

  it('kept and then let go again, it ends with the spell', () => {
    const t = cast('spike-growth');
    t.do({ type: 'image.keep', id: 'im1', keep: true });
    t.do({ type: 'image.keep', id: 'im1', keep: false });
    drop(t);
    expect(t.w.scene.images).toEqual([]);
  });

  it('taking it away ends the spell, kept or not', () => {
    for (const keep of [false, true]) {
      const t = cast('sleet-storm');
      if (keep) t.do({ type: 'image.keep', id: 'im1', keep });
      t.do({ type: 'image.remove', id: 'im1' });
      expect(t.w.scene.images).toEqual([]);
      expect(t.c('wiz').concentration).toBeFalsy();
    }
  });

  it('moved, what it does moves with it, and the spell goes on', () => {
    const t = cast('sleet-storm');
    t.do({ type: 'image.set', id: 'im1', w: 10, h: 10 });
    expect(inArea(t.board.map, t.w.scene.images![0]!, sq(5, 2))).toBe(false);
    t.do({ type: 'images.shift', ids: ['im1'], dx: -25, dy: 0 });
    expect(inArea(t.board.map, t.w.scene.images![0]!, sq(5, 2))).toBe(true);
    expect(t.c('wiz').concentration?.name).toBe('Sleet Storm');
  });

  it('Plant Growth, which nothing ends, is kept at once', () => {
    const t = cast('plant-growth');
    expect(placedImages(t.w.scene)).toEqual([]);
    t.do({ type: 'image.keep', id: 'im1', keep: true });
    expect(t.w.scene.images![0]!.source).toBeUndefined();
    expect(placedImages(t.w.scene)).toHaveLength(1);
  });

  it('a map keeps the ground the GM laid, whole, and never the ground a spell will take with it', () => {
    const t = cast('spike-growth');
    t.do(lay('tile-ice', 2, 3, { area: 'cone', spreads: true, ragged: true }));
    const file = placedImages(t.w.scene);
    expect(file).toHaveLength(1);
    expect(imagesIn(file, t.board.map, SCENE_ART)).toEqual(file);
    expect(imagesIn([{ ...file[0], effect: { name: 'x', costFt: 50 }, source: { spellId: 'x' } }], t.board.map, SCENE_ART)[0]).not.toHaveProperty('effect');
  });

  it('ground laid as a zone before this still slows, cuts and ends with its spell', () => {
    const t = cast('spike-growth');
    const effectId = t.c('wiz').concentration!.effectId;
    const effect = t.w.scene.images![0]!.effect as AreaEffect;
    const zone: SpellZone = {
      id: effectId,
      spellId: 'srd51:spell:spike-growth',
      name: 'Spike Growth',
      casterId: 'wiz',
      kind: 'growth',
      at: sq(10, 2),
      radiusFt: 20,
      reachFt: 0,
      save: { ability: 'dex', dc: 13 },
      damage: effect.thorns!.map((d) => ({ ...d, bonus: 0 })),
      half: false,
      enemiesOnly: false,
      slows: false,
      struck: {},
      costFt: 1,
      everyFt: 5,
    };
    t.w = { ...t.w, scene: { ...t.w.scene, images: [], zones: [zone] } };
    t.monster(mob('goblin', 'g', 30), 10, 2);
    expect(findPath(t.board, 'g', sq(12, 2))?.costFt).toBe(20);
    t.do({ type: 'move', creatureId: 'g', path: [sq(12, 2)] }, [1, 1, 1, 1], GM);
    expect(t.c('g').hp).toBe(26);
    drop(t);
    expect(t.w.scene.zones).toEqual([]);
  });

  it('warns where a path first comes onto harmful ground, not where it starts on fire already or only slows', () => {
    const t = new Table({ rows: HALL });
    t.do(lay('tile-mud', 2, 4));
    t.do(lay('tile-fire', 8, 10));
    const { map, areas } = t.board;
    const from = sq(1, 2);
    const hit = hazardOn(map, areas!, from, [sq(14, 2)]);
    expect(hit).toMatchObject({ name: 'Fire' });
    expect(hit!.at.x).toBe(40);
    expect(hazardOn(map, areas!, from, [sq(5, 2)])).toBeNull();
    expect(hazardOn(map, areas!, sq(9, 2), [sq(14, 2)])).toBeNull();
  });
});
