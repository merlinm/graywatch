import { describe, expect, it } from 'vitest';
import { attackContext, decide, monster, monsterCombatant, replay, scriptedRng, type Attack, type GameEvent } from '../src';
import { GM, pc, player, Table } from './helpers';

const goblin = (id: string, x: number, y: number, hp?: number) =>
  monsterCombatant(monster('goblin')!, { id, pos: { x, y }, ...(hp ? { hp } : {}) });
const ev = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.find((e) => e.type === type) as Extract<GameEvent, { type: T }>;

/** ana (party) at 2,1 next to goblin g at 3,1; ana goes first. */
function duel(g = goblin('g', 3, 1)) {
  const t = new Table();
  t.add(pc('ana', 2, 1), g);
  t.start([15, 10]);
  return t;
}

describe('encounter flow', () => {
  it('orders initiative and enforces turns and control', () => {
    const t = duel();
    expect(t.s.order).toEqual(['ana', 'g']);
    expect(t.current).toBe('ana');
    expect(t.c('ana').initiative).toBe(16);
    expect(t.refuse({ type: 'move', combatantId: 'g', path: [{ x: 4, y: 1 }] })).toBe('not_your_turn');
    expect(t.refuse({ type: 'turn.end', combatantId: 'ana' }, player('bo'))).toBe('forbidden');
    expect(t.refuse({ type: 'combatant.remove', combatantId: 'g' }, player('ana'))).toBe('forbidden');
  });

  it('kills a monster and skips it in the turn order', () => {
    const t = duel();
    const events = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [12, 6], player('ana'));
    expect(t.types(events)).toEqual(['attack.rolled', 'damage.dealt', 'combatant.downed', 'death.outcome']);
    expect(ev(events, 'attack.rolled')).toMatchObject({ total: 17, targetAc: 15, outcome: 'hit' });
    expect(ev(events, 'damage.dealt')).toMatchObject({ total: 9, hpBefore: 7, hpAfter: 0 });
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, player('ana'))).toBe('no_attacks_left');
    const next = t.do({ type: 'turn.end', combatantId: 'ana' }, [], player('ana'));
    expect(next).toEqual([{ type: 'turn.started', combatantId: 'ana', round: 2, turnIndex: 0 }]);
  });

  it('adds a combatant mid-fight without changing whose turn it is', () => {
    const t = duel();
    t.do({ type: 'turn.end', combatantId: 'ana' });
    expect(t.current).toBe('g');
    t.do({ type: 'combatant.add', combatant: goblin('g2', 6, 1) }, [19, 500]);
    expect(t.s.order).toEqual(['g2', 'ana', 'g']);
    expect(t.current).toBe('g');
  });

  it('removing the current combatant starts the next turn', () => {
    const t = duel();
    const events = t.do({ type: 'combatant.remove', combatantId: 'ana' });
    expect(t.types(events)).toEqual(['combatant.removed', 'turn.started']);
    expect(t.current).toBe('g');
  });
});

describe('attacks', () => {
  it('natural 1 misses and natural 20 doubles damage dice', () => {
    const t = duel(goblin('g', 3, 1, 30));
    expect(ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [1]), 'attack.rolled').outcome).toBe('miss');
    t.do({ type: 'turn.end', combatantId: 'ana' });
    t.do({ type: 'turn.end', combatantId: 'g' });
    const crit = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [20, 3, 4]);
    expect(ev(crit, 'damage.dealt')).toMatchObject({ crit: true, total: 10, hpAfter: 20 });
  });

  it('gives advantage against a prone target within 5 ft', () => {
    const t = duel(goblin('g', 3, 1, 30));
    t.do({ type: 'gm.override', combatantId: 'g', set: { conditions: ['prone'] } });
    const e = ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [3, 18, 2]), 'attack.rolled');
    expect(e.roll).toEqual({ mode: 'advantage', rolls: [3, 18], natural: 18 });
    expect(e.advantage).toEqual(['target prone, within 5 ft']);
  });

  it('gives disadvantage to ranged attacks with a hostile adjacent', () => {
    const t = duel();
    const ctx = attackContext(t.s, 'ana', 'g', 'shortbow');
    expect(ctx.mode).toBe('disadvantage');
    expect(ctx.disadvantage).toContain('hostile creature within 5 ft');
    expect(ctx.hitChance).toBeCloseTo(0.45 ** 2);
    const e = ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortbow' }, [18, 4]), 'attack.rolled');
    expect(e).toMatchObject({ outcome: 'miss', total: 7 });
  });

  it('checks reach and range', () => {
    const t = new Table();
    t.add(pc('ana', 1, 1), goblin('g', 5, 1));
    t.start([15, 10]);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' })).toBe('out_of_reach');
    expect(attackContext(t.s, 'ana', 'g', 'shortbow').mode).toBe('normal');
  });

  it('applies vulnerability and immunity per damage type', () => {
    const mace: Attack = {
      id: 'venom-mace',
      name: 'Venom mace',
      kind: 'melee',
      toHit: 5,
      damage: [
        { dice: '1d6', bonus: 3, type: 'bludgeoning' },
        { dice: '1d4', bonus: 0, type: 'poison' },
      ],
    };
    const t = new Table();
    t.add(pc('ana', 2, 1, { attacks: [mace] }), monsterCombatant(monster('skeleton')!, { id: 'sk', pos: { x: 3, y: 1 } }));
    t.start([15, 10]);
    const d = ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'sk', attackId: 'venom-mace' }, [15, 4, 3]), 'damage.dealt');
    expect(d.parts.map((p) => [p.raw, p.applied, p.modifier])).toEqual([
      [7, 14, 'vulnerable'],
      [3, 0, 'immune'],
    ]);
    expect(d.hpAfter).toBe(0);
  });

  it('runs on-hit saving throws (wolf knocks prone)', () => {
    const t = new Table();
    t.add(pc('ana', 2, 1), monsterCombatant(monster('wolf')!, { id: 'w', pos: { x: 3, y: 1 } }));
    t.start([2, 18]);
    const events = t.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 2, 2, 3]);
    expect(t.types(events)).toEqual(['attack.rolled', 'damage.dealt', 'save.rolled', 'condition.added']);
    expect(ev(events, 'save.rolled')).toMatchObject({ ability: 'str', dc: 11, bonus: 5, total: 8, success: false });
    expect(t.c('ana').conditions).toEqual(['prone']);
    expect(t.c('ana').hp).toBe(14);
  });

  it('skips riders the target is immune to', () => {
    const t = new Table();
    t.add(pc('ana', 2, 1, { conditionImmune: ['prone'] }), monsterCombatant(monster('wolf')!, { id: 'w', pos: { x: 3, y: 1 } }));
    t.start([2, 18]);
    const events = t.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 2, 2]);
    expect(t.types(events)).toEqual(['attack.rolled', 'damage.dealt']);
  });
});

describe('movement and actions', () => {
  it('spends movement, dashes, and blocks overspending', () => {
    const t = new Table();
    t.add(pc('ana', 1, 1), goblin('g', 8, 4));
    t.start([15, 10]);
    const east = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ x: from + i + 1, y: 1 }));
    t.do({ type: 'move', combatantId: 'ana', path: east(1, 6) });
    expect(t.c('ana').pos).toEqual({ x: 7, y: 1 });
    expect(t.refuse({ type: 'move', combatantId: 'ana', path: [{ x: 8, y: 1 }] })).toBe('not_enough_movement');
    t.do({ type: 'action', combatantId: 'ana', action: 'dash' });
    t.do({ type: 'move', combatantId: 'ana', path: [{ x: 8, y: 1 }] });
    expect(t.c('ana').turn.movementUsedFt).toBe(35);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortbow' })).toBe('no_action');
  });

  it('records opportunity attacks provoked, unless disengaged', () => {
    const t = duel();
    const moved = ev(t.do({ type: 'move', combatantId: 'ana', path: [{ x: 1, y: 1 }] }), 'moved');
    expect(moved.provokedBy).toEqual(['g']);
    t.do({ type: 'turn.end', combatantId: 'ana' });
    t.do({ type: 'turn.end', combatantId: 'g' });
    t.do({ type: 'move', combatantId: 'ana', path: [{ x: 2, y: 1 }] });
    t.do({ type: 'action', combatantId: 'ana', action: 'disengage' });
    expect(ev(t.do({ type: 'move', combatantId: 'ana', path: [{ x: 1, y: 1 }] }), 'moved').provokedBy).toEqual([]);
  });

  it('standing up costs half speed', () => {
    const t = new Table();
    t.add(pc('ana', 1, 1, { conditions: ['prone'] }));
    t.start([10]);
    expect(t.refuse({ type: 'move', combatantId: 'ana', path: [{ x: 2, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 }, { x: 5, y: 1 }] })).toBe('not_enough_movement');
    t.do({ type: 'stand', combatantId: 'ana' });
    t.do({ type: 'move', combatantId: 'ana', path: [{ x: 2, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 }] });
    expect(t.refuse({ type: 'move', combatantId: 'ana', path: [{ x: 5, y: 1 }] })).toBe('not_enough_movement');
  });
});

describe('dropping to 0 hit points', () => {
  /** Goblin g at 3,1 acts first against ana (5 hp) at 2,1. */
  function ambush(over = {}) {
    const t = new Table();
    t.add(pc('ana', 2, 1, { hp: 5, ...over }), goblin('g', 3, 1));
    t.start([5, 15]);
    return t;
  }

  it('falls unconscious, rolls death saves, and dies', () => {
    const t = ambush();
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    expect(t.types(hit)).toEqual(['attack.rolled', 'damage.dealt', 'combatant.downed', 'condition.added', 'condition.added']);
    expect(t.c('ana').conditions).toEqual(['unconscious', 'prone']);

    const save = t.do({ type: 'turn.end', combatantId: 'g' }, [12]);
    expect(ev(save, 'death.save')).toMatchObject({ cause: 'roll', successes: 1, failures: 0 });
    t.do({ type: 'turn.end', combatantId: 'ana' }, [], player('ana'));

    // Unconscious and adjacent: advantage, and any hit is a critical hit (two failures).
    const crit = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [4, 14, 1, 1]);
    expect(ev(crit, 'attack.rolled').outcome).toBe('crit');
    expect(ev(crit, 'death.save')).toMatchObject({ cause: 'damage', failures: 2 });

    const last = t.do({ type: 'turn.end', combatantId: 'g' }, [9]);
    expect(t.types(last)).toEqual(['turn.started', 'death.save', 'death.outcome']);
    expect(t.c('ana').death.dead).toBe(true);
  });

  it('a natural 20 death save brings them back with 1 hp', () => {
    const t = ambush();
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    const back = t.do({ type: 'turn.end', combatantId: 'g' }, [20]);
    expect(t.types(back)).toEqual(['turn.started', 'death.save', 'hp.healed', 'condition.removed']);
    expect(t.c('ana')).toMatchObject({ hp: 1, conditions: ['prone'] });
  });

  it('three successes make them stable', () => {
    const t = ambush();
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    for (const r of [10, 15]) {
      t.do({ type: 'turn.end', combatantId: 'g' }, [r]);
      t.do({ type: 'turn.end', combatantId: 'ana' });
    }
    const last = t.do({ type: 'turn.end', combatantId: 'g' }, [11]);
    expect(ev(last, 'death.outcome').outcome).toBe('stable');
    t.do({ type: 'turn.end', combatantId: 'ana' });
    expect(t.types(t.do({ type: 'turn.end', combatantId: 'g' }))).toEqual(['turn.started']);
  });

  it('massive damage kills outright', () => {
    const t = ambush({ hp: 1, maxHp: 6 });
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    expect(ev(hit, 'death.outcome').outcome).toBe('massive-damage');
  });

  it('healing wakes them up', () => {
    const t = ambush();
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    t.do({ type: 'heal', targetId: 'ana', amount: 7 });
    expect(t.c('ana')).toMatchObject({ hp: 7, conditions: ['prone'], death: { successes: 0, failures: 0 } });
  });
});

describe('GM override', () => {
  it('records before and after, and only the GM may use it', () => {
    const t = duel();
    const e = t.do({ type: 'gm.override', combatantId: 'g', set: { hp: 3, pos: { x: 5, y: 4 } }, reason: 'ruling' });
    expect(e[0]).toEqual({
      type: 'gm.override',
      combatantId: 'g',
      before: { hp: 7, pos: { x: 3, y: 1 } },
      after: { hp: 3, pos: { x: 5, y: 4 } },
      reason: 'ruling',
    });
    expect(t.refuse({ type: 'gm.override', combatantId: 'g', set: { hp: 1 } }, player('ana'))).toBe('forbidden');
    expect(t.refuse({ type: 'gm.override', combatantId: 'g', set: { initiative: 3 } as never })).toBe('invalid');
  });
});

describe('event sourcing', () => {
  it('replaying the event log rebuilds exactly the same state', () => {
    const t = new Table();
    t.add(pc('ana', 2, 1, { hp: 5 }), goblin('g', 3, 1), monsterCombatant(monster('wolf')!, { id: 'w', pos: { x: 6, y: 4 } }));
    t.start([5, 15, 12]);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    t.do({ type: 'turn.end', combatantId: 'g' });
    t.do({ type: 'move', combatantId: 'w', path: [{ x: 5, y: 3 }, { x: 4, y: 2 }] });
    t.do({ type: 'turn.end', combatantId: 'w' }, [14]);
    t.do({ type: 'heal', targetId: 'ana', amount: 4 }, [], GM);
    t.do({ type: 'gm.override', combatantId: 'w', set: { hp: 5 } });
    expect(t.s.version).toBe(t.log.length);
    expect(replay(t.s.id, t.log)).toEqual(t.s);
  });
});

describe('determinism', () => {
  it('does not depend on the key order of stored state (JSONB reorders keys)', () => {
    const t = new Table();
    t.add(pc('ana', 2, 1), goblin('g', 3, 1));
    const reordered = { ...t.s, combatants: Object.fromEntries(Object.entries(t.s.combatants).reverse()) };
    t.start([15, 10]);
    const other = decide(reordered, { type: 'encounter.start' }, { actor: GM, rng: scriptedRng([15, 1000, 10, 999]) });
    expect(other.ok && other.state.order).toEqual(t.s.order);
  });
});
