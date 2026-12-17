/* The table's dice roller, checks, secret GM rolls and chat. */

import { describe, expect, it } from 'vitest';
import { monster, monsterInit, replayScene, type SceneLogEvent } from '../src';
import { ev, GM, player, Table } from './helpers';

const ana = player('ana');

describe('dice roller and chat', () => {
  it('rolls free dice for anyone, recorded with every die', () => {
    const t = new Table();
    const e = ev(t.do({ type: 'roll', dice: '2d6+3', label: 'fun' }, [4, 2], ana), 'dice.rolled');
    expect(e).toMatchObject({ by: 'u-ana', expr: '2d6+3', total: 9, label: 'fun', secret: false, creatureId: null });
    expect(t.refuse({ type: 'roll', dice: '2d6 + banana' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'roll' }, ana)).toBe('invalid');
  });

  it("works out checks from the creature's sheet, with advantage", () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    const save = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'save', key: 'con' } }, [11], ana), 'dice.rolled');
    expect(save).toMatchObject({ expr: '1d20+4', total: 15, label: 'CON save', creatureId: 'ana' });
    const adv = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'ability', key: 'str' }, mode: 'advantage' }, [3, 17], ana), 'dice.rolled');
    expect(adv).toMatchObject({ expr: '2d20kh1+3', total: 20, label: 'STR check' });
    /* Double advantage or disadvantage: three dice, the highest or the lowest. */
    const adv2 = ev(
      t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'ability', key: 'str' }, mode: 'double-advantage' }, [3, 17, 9], ana),
      'dice.rolled',
    );
    expect(adv2).toMatchObject({ expr: '3d20kh1+3', total: 20 });
    const dis2 = ev(
      t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'ability', key: 'str' }, mode: 'double-disadvantage' }, [13, 17, 9], ana),
      'dice.rolled',
    );
    expect(dis2).toMatchObject({ expr: '3d20kl1+3', total: 12 });
    expect(t.refuse({ type: 'roll', check: { creatureId: 'ana', kind: 'ability', key: 'str' }, mode: 'triple' as never }, ana)).toBe('invalid');
    const skill = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'skill', key: 'stealth' } }, [10], ana), 'dice.rolled');
    expect(skill).toMatchObject({ expr: '1d20+1', label: 'Stealth check' });
    /* Only the creature's controller (or the GM) rolls for it. */
    expect(t.refuse({ type: 'roll', check: { creatureId: 'ana', kind: 'save', key: 'con' } }, player('bob'))).toBe('forbidden');
    expect(t.refuse({ type: 'roll', check: { creatureId: 'ana', kind: 'save', key: 'luck' } }, ana)).toBe('invalid');
  });

  it('rolls a tool check with the ability asked: proficiency, doubled by expertise, only with tools one knows', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    const sheet = t.w.characters.ana!.sheet!;
    Object.assign(sheet, { tools: ['dice-set', 'thieves-tools'], toolExpertise: ['thieves-tools'] });
    const wis = sheet.mods.wis;
    const dice = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'tool', key: 'dice-set/wis' } }, [10], ana), 'dice.rolled');
    expect(dice).toMatchObject({ total: 10 + wis + sheet.profBonus, label: 'Dice set (WIS)' });
    const locks = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'tool', key: 'thieves-tools/dex' } }, [10], ana), 'dice.rolled');
    expect(locks.total).toBe(10 + sheet.mods.dex + 2 * sheet.profBonus);
    const lute = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'tool', key: 'lute/cha' } }, [10], ana), 'dice.rolled');
    expect(lute.total).toBe(10 + sheet.mods.cha);
    expect(t.refuse({ type: 'roll', check: { creatureId: 'ana', kind: 'tool', key: 'banjo/cha' } }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'roll', check: { creatureId: 'ana', kind: 'tool', key: 'lute' } }, ana)).toBe('invalid');
  });

  it('keeps GM rolls secret until revealed', () => {
    const t = new Table();
    t.monster(monsterInit(monster('goblin')!, { id: 'g1' }), 5, 1);
    expect(t.refuse({ type: 'roll', dice: '1d20', secret: true }, ana)).toBe('forbidden');
    const e = ev(t.do({ type: 'roll', check: { creatureId: 'g1', kind: 'skill', key: 'stealth' }, secret: true }, [12]), 'dice.rolled');
    expect(e.secret).toBe(true);
    expect(e.expr).toBe('1d20+2');
    expect(t.w.scene.secretRolls!.map((r) => r.rollId)).toEqual([e.rollId]);
    expect(t.refuse({ type: 'roll.reveal', rollId: e.rollId }, ana)).toBe('forbidden');
    const shown = ev(t.do({ type: 'roll.reveal', rollId: e.rollId }), 'roll.revealed');
    expect(shown.roll).toMatchObject({ rollId: e.rollId, total: 14, secret: false });
    expect(t.w.scene.secretRolls).toEqual([]);
    expect(t.refuse({ type: 'roll.reveal', rollId: e.rollId })).toBe('invalid');
  });

  it("shares a spell's description to the log, for a creature one controls", () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    expect(ev(t.do({ type: 'spell.share', creatureId: 'ana', spellId: 'thunderwave' }, [], ana), 'spell.shared')).toEqual({
      type: 'spell.shared',
      by: 'u-ana',
      creatureId: 'ana',
      spellId: 'srd51:spell:thunderwave',
    });
    expect(t.refuse({ type: 'spell.share', creatureId: 'ana', spellId: 'banana' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'spell.share', creatureId: 'ana', spellId: 'thunderwave' }, player('bob'))).toBe('forbidden');
    /* From the spell library: no creature, just whoever posts it. */
    expect(ev(t.do({ type: 'spell.share', spellId: 'fireball' }, [], player('bob')), 'spell.shared')).toMatchObject({ by: 'u-bob', creatureId: null });
  });

  it("shares a character's feature to the log, in the words of its sheet", () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    const f = { id: 'second-wind', name: 'Second Wind', summary: 'A bonus action: regain some hit points.', automated: true, source: 'fighter' };
    t.w.characters.ana!.sheet!.features = [f];
    expect(ev(t.do({ type: 'feature.share', creatureId: 'ana', featureId: f.id }, [], ana), 'feature.shared')).toEqual({
      type: 'feature.shared',
      by: 'u-ana',
      creatureId: 'ana',
      featureId: f.id,
      name: f.name,
      summary: f.summary,
    });
    expect(t.refuse({ type: 'feature.share', creatureId: 'ana', featureId: 'banana' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'feature.share', creatureId: 'ana', featureId: f.id }, player('bob'))).toBe('forbidden');
  });

  it("shares a character's attack to the log: to hit, damage, reach or range", () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    const a = t.w.characters.ana!.sheet!.attacks[0]!;
    const e = ev(t.do({ type: 'attack.share', creatureId: 'ana', attackId: a.id }, [], ana), 'feature.shared');
    expect(e).toMatchObject({ type: 'feature.shared', creatureId: 'ana', featureId: `attack:${a.id}`, name: a.name });
    expect(e.summary).toMatch(/^[+-]\d+ to hit · \d+d\d+.* · (reach|range) /);
    expect(t.refuse({ type: 'attack.share', creatureId: 'ana', attackId: 'banana' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'attack.share', creatureId: 'ana', attackId: a.id }, player('bob'))).toBe('forbidden');
  });

  it('chats, and replays', () => {
    const t = new Table();
    expect(ev(t.do({ type: 'chat', text: '  hello there ' }, [], ana), 'chat.said')).toEqual({ type: 'chat.said', by: 'u-ana', text: 'hello there' });
    expect(t.refuse({ type: 'chat', text: '   ' }, ana)).toBe('invalid');
    t.do({ type: 'roll', dice: 'd20', secret: true }, [5], GM);
    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });

  it("logs the GM's lore reveals; players cannot", () => {
    const t = new Table();
    expect(ev(t.do({ type: 'lore.share', loreId: '3', title: ' The Tithe Notice ' }, [], GM), 'lore.shared')).toEqual({
      type: 'lore.shared',
      loreId: '3',
      title: 'The Tithe Notice',
    });
    expect(t.refuse({ type: 'lore.share', loreId: '3', title: 'x' }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'lore.share', loreId: 'x', title: 'x' }, GM)).toBe('invalid');
  });
});

describe('shapes on the map', () => {
  it('anyone draws; whoever drew it or the GM takes it away; it replays', () => {
    const t = new Table();
    const bob = player('bob');
    const a = ev(t.do({ type: 'shape.add', kind: 'rect', x: 10, y: 5, w: 15, h: 20, color: '#d64545' }, [], ana), 'shape.added');
    expect(a.shape).toEqual({ id: 'sh1', kind: 'rect', x: 10, y: 5, w: 15, h: 20, color: '#d64545', by: 'u-ana' });
    const b = ev(t.do({ type: 'shape.add', kind: 'circle', x: 0, y: 0, w: 20, h: 20, color: '#3a6fc4' }, [], bob), 'shape.added');
    expect(b.shape.id).toBe('sh2');
    expect(t.refuse({ type: 'shape.add', kind: 'circle', x: 0, y: 0, w: 20, h: 10, color: '#3a6fc4' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'shape.add', kind: 'rect', x: 0, y: 0, w: 5, h: 5, color: 'hotpink' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'shape.add', kind: 'rect', x: 9999, y: 0, w: 5, h: 5, color: '#d64545' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'shape.add', kind: 'rect', x: 0, y: 0, w: 0, h: 5, color: '#d64545' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'shape.remove', id: 'sh2' }, ana)).toBe('forbidden');
    /* Moving: the same people; on a 1 ft (or finer) footing; not off the map, not to where it is. */
    expect(t.refuse({ type: 'shape.move', id: 'sh2', x: 3, y: 3 }, ana)).toBe('forbidden');
    t.do({ type: 'shape.move', id: 'sh2', x: 2.5, y: 7.5 }, [], GM);
    expect(t.w.scene.shapes!.find((s) => s.id === 'sh2')).toMatchObject({ x: 2.5, y: 7.5, w: 20 });
    expect(t.refuse({ type: 'shape.move', id: 'sh1', x: 10, y: 5 }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'shape.move', id: 'sh1', x: 9999, y: 5 }, ana)).toBe('invalid');
    t.do({ type: 'shape.move', id: 'sh1', x: 11, y: 6 }, [], ana);
    t.do({ type: 'shape.remove', id: 'sh1' }, [], ana);
    t.do({ type: 'shape.remove', id: 'sh2' }, [], GM);
    expect(t.w.scene.shapes).toEqual([]);
    expect(t.refuse({ type: 'shape.remove', id: 'sh2' }, GM)).toBe('invalid');
    /* Numbers are never reused, even after a removal. */
    expect(ev(t.do({ type: 'shape.add', kind: 'rect', x: 1, y: 1, w: 5, h: 5, color: '#222222' }, [], ana), 'shape.added').shape.id).toBe('sh3');
    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });
});
