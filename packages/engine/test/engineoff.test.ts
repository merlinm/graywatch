/*
 * The rules engine off: the server rolls nothing for anyone and resolves
 * nothing. Moves go anywhere, any time; attacks are dice rolled by hand;
 * a spell spends its slot and is drawn; turns go round as advice.
 */

import { describe, expect, it } from 'vitest';
import { monster, monsterInit, replayScene, type SceneLogEvent, type Spellcasting } from '../src';
import { ev, player, sq, Table, WIZARD } from './helpers';

const ana = player('ana');
const wiz = player('wiz');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const CASTER: Spellcasting = {
  ...WIZARD,
  spells: ['srd51:spell:fireball', 'srd51:spell:bless', 'srd51:spell:moonbeam', 'srd51:spell:call-lightning'],
  slots: [0, 4, 3, 1, 0, 0, 0, 0, 0, 0],
};

function replays(t: Table) {
  const events = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
  expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
}

function fight() {
  const t = new Table();
  t.hero('ana', 1, 1);
  t.hero('wiz', 2, 2, { spellcasting: CASTER });
  t.monster(mob('goblin', 'g', 7), 6, 1);
  t.start([15, 10, 5]);
  t.do({ type: 'scene.engine', on: false });
  return t;
}

describe('the engine off', () => {
  it('only the GM turns it off and on', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    expect(t.refuse({ type: 'scene.engine', on: false }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'scene.engine', on: true })).toBe('invalid');
    t.do({ type: 'scene.engine', on: false });
    expect(t.w.scene.engine).toBe(false);
    t.do({ type: 'scene.engine', on: true });
    expect(t.w.scene.engine).toBe(true);
    replays(t);
  });

  it('moves go any time, any distance, round walls with pathfinding on and through them with it off; a lock still holds players', () => {
    const t = fight();
    /* Ana's turn: the wizard moves out of turn, round the wall, as far as it likes. */
    expect(t.current).toBe('ana');
    expect(t.refuse({ type: 'move', creatureId: 'wiz', path: [sq(4, 4)] }, wiz)).toBe('blocked');
    const round = [sq(5, 2), sq(5, 4), sq(4, 4)];
    const r0 = t.do({ type: 'move', creatureId: 'wiz', path: round }, [], wiz);
    expect(ev(r0, 'moved')).toMatchObject({ costFt: 0, path: round });
    expect(t.c('wiz').pos).toEqual(sq(4, 4));
    /* Pathfinding off (the engine still off): straight there, through the wall. */
    t.do({ type: 'scene.pathfinding', on: false });
    const r = t.do({ type: 'move', creatureId: 'wiz', path: [sq(4, 2)] }, [], wiz);
    expect(t.c('wiz').pos).toEqual(sq(4, 2));
    expect(ev(r, 'moved')).toMatchObject({ costFt: 0 });
    t.do({ type: 'move', creatureId: 'wiz', path: [sq(8, 1)] }, [], wiz);
    /* Players move only their own. */
    expect(t.refuse({ type: 'move', creatureId: 'g', path: [sq(7, 4)] }, wiz)).toBe('forbidden');
    t.do({ type: 'scene.lock', locked: true });
    expect(t.refuse({ type: 'move', creatureId: 'wiz', path: [sq(7, 4)] }, wiz)).toBe('locked');
    t.do({ type: 'move', creatureId: 'g', path: [sq(2, 1)] });
    replays(t);
  });

  it('an attack is dice only: to hit (advantage if asked) and damage (doubled on a critical), at no one', () => {
    const t = fight();
    const sword = t.c('ana').attacks[0]!;
    const hp = t.c('g').hp;
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: sword.id }, ana)).toBe('engine_off');
    const r = t.do({ type: 'attack.roll', creatureId: 'ana', attackId: sword.id, mode: 'advantage' }, [3, 17], ana);
    const hit = ev(r, 'dice.rolled');
    expect(hit.expr).toBe(`2d20kh1+${sword.toHit}`);
    expect(hit.total).toBe(17 + sword.toHit);
    expect(hit.label).toMatch(/to hit \(advantage\)/);
    /* The attack is spent, as advice. A second press is not refused. */
    expect(t.w.scene.combat!.turns['ana']!.actionUsed).toBe(true);
    t.do({ type: 'attack.roll', creatureId: 'ana', attackId: sword.id }, [10], ana);
    const low = ev(t.do({ type: 'attack.roll', creatureId: 'ana', attackId: sword.id, mode: 'double-disadvantage' }, [15, 4, 9], ana), 'dice.rolled');
    expect(low).toMatchObject({ expr: `3d20kl1+${sword.toHit}`, total: 4 + sword.toHit });
    expect(low.label).toMatch(/to hit \(double disadvantage\)/);
    const dice = Number(sword.damage[0]!.dice.match(/^(\d*)d/)![1] || 1);
    const crit = t.do({ type: 'damage.roll', creatureId: 'ana', attackId: sword.id, crit: true }, Array(dice * 2).fill(2), ana);
    expect(ev(crit, 'dice.rolled').label).toMatch(/critical/);
    expect(ev(crit, 'dice.rolled').total).toBe(dice * 4 + sword.damage[0]!.bonus);
    /* Nobody is hurt. */
    expect(t.c('g').hp).toBe(hp);
    expect(t.refuse({ type: 'damage.roll', creatureId: 'ana', attackId: sword.id }, wiz)).toBe('forbidden');
    replays(t);
  });

  it('damage is rolled part by part, a brand on the target taken to hold, a natural-20 one only with a critical', () => {
    const plain = new Table();
    plain.hero('ana', 1, 1);
    const sword = {
      ...plain.c('ana').attacks[0]!,
      damage: [
        { dice: '1d6', bonus: 3, type: 'piercing' as const },
        { dice: '1d4', bonus: 0, type: 'piercing' as const },
      ],
      conditional: [
        { id: 'holy-avenger', name: 'Holy Avenger', dice: '2d10', type: 'radiant' as const, vs: ['fiend', 'undead'] },
        { id: 'vicious', name: 'Vicious', dice: '7', natural20: true },
        { id: 'sneak', name: 'Sneak Attack', dice: '2d6', oncePerTurn: true },
      ],
    };
    const t = new Table();
    t.hero('ana', 1, 1, { attacks: [sword] });
    t.monster(mob('goblin', 'g', 7), 6, 1);
    t.start([15, 5]);
    t.do({ type: 'scene.engine', on: false });
    const rolled = (r: ReturnType<typeof t.do>) => r.map((x) => x.event).flatMap((e) => (e.type === 'dice.rolled' ? [e] : []));
    const r = rolled(t.do({ type: 'damage.roll', creatureId: 'ana', attackId: sword.id }, [4, 2, 5, 6], ana));
    expect(r.map((e) => [e.label, e.total])).toEqual([
      [`${sword.name}: piercing damage`, 7],
      [`${sword.name}: piercing damage`, 2],
      [`${sword.name}: Holy Avenger, radiant damage, only against fiend or undead`, 11],
    ]);
    const crit = rolled(t.do({ type: 'damage.roll', creatureId: 'ana', attackId: sword.id, crit: true }, Array(8).fill(1), ana));
    expect(crit.map((e) => (e.label ?? '').replace(`${sword.name}: `, ''))).toEqual([
      'piercing damage (critical)',
      'piercing damage (critical)',
      'Holy Avenger, radiant damage, only against fiend or undead (critical)',
      'Vicious, piercing damage, on a natural 20 (critical)',
    ]);
    expect(crit.at(-1)!.total).toBe(7);
    replays(t);
  });

  it('Divine Smite readies with the engine off; the melee damage roll spends the slot and rolls its dice, the undead die apart', () => {
    const t = new Table();
    t.hero('ana', 1, 1, {
      sheet: { traits: { divineSmite: true } },
      spellcasting: { ability: 'cha', saveDc: 12, attackBonus: 4, casterLevel: 2, spells: [], slots: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0] },
    });
    t.monster(mob('goblin', 'g', 7), 6, 1);
    t.start([15, 5]);
    t.do({ type: 'scene.engine', on: false });
    t.do({ type: 'smite.ready', creatureId: 'ana', level: 1 }, [], ana);
    const attackId = t.c('ana').attacks.find((a) => a.kind === 'melee')!.id;
    const rolled = (r: ReturnType<typeof t.do>) => r.map((x) => x.event).flatMap((e) => (e.type === 'dice.rolled' ? [e] : []));
    const r = rolled(t.do({ type: 'damage.roll', creatureId: 'ana', attackId }, Array(4).fill(3), ana));
    expect(r.slice(-2).map((e) => [(e.label ?? '').replace(/^[^:]*: /, ''), e.total])).toEqual([
      ['Divine Smite (level 1), radiant damage', 6],
      ['Divine Smite, radiant damage, only against fiend or undead', 3],
    ]);
    expect(t.c('ana').slotsUsed[1]).toBe(1);
    expect(t.c('ana').effects.some((fx) => fx.mods.divineSmite)).toBe(false);
    /* Spent: the next roll is the weapon's alone. */
    expect(rolled(t.do({ type: 'damage.roll', creatureId: 'ana', attackId }, [3], ana)).some((e) => e.label?.includes('Smite'))).toBe(false);
    replays(t);
  });

  it('a spell spends its slot and is drawn, and does nothing more', () => {
    const t = fight();
    const hp = t.c('g').hp;
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'srd51:spell:fireball', slot: 3, point: sq(6, 1) }, [], wiz);
    expect(t.types(r)).toEqual(['spell.cast', 'slot.used']);
    expect(ev(r, 'spell.cast').area).toContain('g');
    expect(t.c('g').hp).toBe(hp);
    expect(t.c('wiz').slotsUsed[3]).toBe(1);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'srd51:spell:fireball', slot: 3, point: sq(6, 1) }, wiz)).toBe('no_slot');
    /* Bless: held by concentration, to see and end by hand; no one is blessed. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'srd51:spell:bless', slot: 1, targets: ['ana', 'wiz'] }, [], wiz);
    expect(t.c('ana').effects).toEqual([]);
    expect(t.c('wiz').concentration).toMatchObject({ spellId: 'srd51:spell:bless', targets: [] });
    t.do({ type: 'effect.end', effectId: t.c('wiz').concentration!.effectId }, [], wiz);
    expect(t.c('wiz').concentration).toBeFalsy();
    replays(t);
  });

  it('a concentration area stays on the map, harmless, until ended; a new concentration spell ends the last', () => {
    const t = fight();
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'srd51:spell:moonbeam', slot: 2, point: sq(6, 1) }, [], wiz);
    const beam = t.w.scene.zones![0]!;
    expect(beam).toMatchObject({ spellId: 'srd51:spell:moonbeam', at: sq(6, 1) });
    expect(t.c('wiz').concentration?.effectId).toBe(beam.id);
    /* The goblin's turn comes and goes in the beam: nothing. */
    const hp = t.c('g').hp;
    for (let k = 0; k < 3; k++) t.do({ type: 'turn.end', creatureId: t.current! });
    expect(t.c('g').hp).toBe(hp);
    /* Moved by hand: it goes, the action is noted, nothing is rolled. */
    t.do({ type: 'zone.act', id: beam.id, point: sq(6, 2) }, [], wiz);
    expect(t.w.scene.zones![0]!.at).toEqual(sq(6, 2));
    expect(t.w.scene.combat!.turns['wiz']!.actionUsed).toBe(true);
    expect(t.c('g').hp).toBe(hp);
    /* Bless takes over: the beam goes. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'srd51:spell:bless', slot: 1, targets: ['ana'] }, [], wiz);
    expect(t.w.scene.zones ?? []).toEqual([]);
    expect(t.c('wiz').concentration?.spellId).toBe('srd51:spell:bless');
    replays(t);
  });

  it("a concentration area's turn-by-turn use is drawn by hand: Call Lightning's bolt falls, harming no one", () => {
    const t = fight();
    t.do({ type: 'turn.end', creatureId: 'ana' });
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'srd51:spell:call-lightning', slot: 3, point: sq(6, 1) }, [], wiz);
    const cloud = t.w.scene.zones![0]!;
    expect(cloud.kind).toBe('storm');
    const hp = t.c('g').hp;
    for (let k = 0; k < 3; k++) t.do({ type: 'turn.end', creatureId: t.current! });
    expect(t.current).toBe('wiz');
    const out = t.do({ type: 'zone.act', id: cloud.id, point: sq(6, 1) }, [], wiz);
    expect(t.types(out)).toEqual(['zone.acted']);
    expect(ev(out, 'zone.acted')).toMatchObject({ id: cloud.id, cost: 'action', point: sq(6, 1) });
    expect(t.c('g').hp).toBe(hp);
    expect(t.w.scene.prompts).toEqual([]);
    expect(t.w.scene.combat!.turns['wiz']!.actionUsed).toBe(true);
    expect(t.refuse({ type: 'zone.act', id: cloud.id, point: sq(6 + 40, 1) }, wiz)).toMatch(/invalid|out_of_range/);
    replays(t);
  });

  it('turns go round with nothing happening on their own: no time, no death saves', () => {
    const t = fight();
    t.do({ type: 'gm.set', targetId: 'ana', set: { hp: 0 } });
    const clock = t.w.scene.clock;
    for (let k = 0; k < 3; k++) {
      const r = t.do({ type: 'turn.end', creatureId: t.current! });
      expect(t.types(r)).toEqual(['turn.started']);
    }
    expect(t.w.scene.combat!.round).toBe(2);
    expect(t.current).toBe('ana');
    expect(t.w.scene.clock).toBe(clock);
    expect(t.refuse({ type: 'time.advance', seconds: 60 })).toBe('engine_off');
    replays(t);
  });

  it('with the engine on, the GM may rule advantage on an attack; a player may not', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.monster(mob('goblin', 'g', 30), 2, 1);
    t.start([15, 5]);
    const sword = t.c('ana').attacks[0]!.id;
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: sword, mode: 'advantage' }, ana)).toBe('forbidden');
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: sword, mode: 'advantage' }, [2, 19, 1]);
    expect(ev(r, 'attack.rolled')).toMatchObject({ roll: { mode: 'advantage', rolls: [2, 19], natural: 19 } });
    expect(ev(r, 'attack.rolled').advantage).toContain('the GM ruled advantage');
    /* Double advantage: three dice, the highest kept. */
    t.do({ type: 'gm.turn', creatureId: 'ana' });
    const r2 = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: sword, mode: 'double-advantage' }, [2, 3, 18, 1]);
    expect(ev(r2, 'attack.rolled')).toMatchObject({ roll: { mode: 'double-advantage', rolls: [2, 3, 18], natural: 18 } });
    expect(ev(r2, 'attack.rolled').advantage).toContain('the GM ruled double advantage');
  });
});
