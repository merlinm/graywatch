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
    const skill = ev(t.do({ type: 'roll', check: { creatureId: 'ana', kind: 'skill', key: 'stealth' } }, [10], ana), 'dice.rolled');
    expect(skill).toMatchObject({ expr: '1d20+1', label: 'Stealth check' });
    /* Only the creature's controller (or the GM) rolls for it. */
    expect(t.refuse({ type: 'roll', check: { creatureId: 'ana', kind: 'save', key: 'con' } }, player('bob'))).toBe('forbidden');
    expect(t.refuse({ type: 'roll', check: { creatureId: 'ana', kind: 'save', key: 'luck' } }, ana)).toBe('invalid');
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
  });

  it('chats, and replays', () => {
    const t = new Table();
    expect(ev(t.do({ type: 'chat', text: '  hello there ' }, [], ana), 'chat.said')).toEqual({ type: 'chat.said', by: 'u-ana', text: 'hello there' });
    expect(t.refuse({ type: 'chat', text: '   ' }, ana)).toBe('invalid');
    t.do({ type: 'roll', dice: 'd20', secret: true }, [5], GM);
    const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });
});
