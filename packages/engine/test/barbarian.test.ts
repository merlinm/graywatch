import { describe, expect, it } from 'vitest';
import { monster, monsterInit, type CharacterEvent, type CreatureTraits, type SceneLogEvent } from '../src';
import { applyCharacter, replayScene } from '../src';
import { ev, GM, player, sq, Table, WIZARD } from './helpers';

/* The barbarian's own (SRD): Rage, Reckless Attack, Relentless Rage, Feral Instinct, and the Berserker's Frenzy, Mindless Rage, Intimidating Presence. */

const bar = player('bar');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const HALL = [
  '##########################',
  '#........................#',
  '#........................#',
  '#........................#',
  '##########################',
];
const RAGE: CreatureTraits = { rage: { damage: 2, uses: 2, heavy: false } };
const barbarian = (t: CreatureTraits = {}, more: object = {}) => ({ sheet: { traits: { ...RAGE, ...t } }, ...more });

function replays(t: Table) {
  for (const id of Object.keys(t.initial)) {
    const evs = t.log.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
    expect(evs.reduce((s, e) => applyCharacter(s, e), t.initial[id]!)).toEqual(t.w.characters[id]);
  }
  const sceneEvents = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
  expect(replayScene(t.w.scene.id, sceneEvents)).toEqual(t.w.scene);
}

/** Ends turns until it is `id`'s turn again. */
function roundTo(t: Table, id: string) {
  do t.do({ type: 'turn.end', creatureId: t.current! }, [], t.current === id ? player(id) : GM);
  while (t.current !== id);
}

describe('Rage', () => {
  it('a bonus action: more Strength melee damage, resistance, and it dies down after a turn with no fury', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian());
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.c('bar')).toMatchObject({ raging: 2 });
    expect(t.c('bar').resist).toEqual(expect.arrayContaining(['bludgeoning', 'piercing', 'slashing']));
    expect(t.c('bar').turn).toMatchObject({ bonusUsed: true, actionUsed: false });
    expect(t.c('bar').usesSpent?.rage).toBe(1);
    expect(t.refuse({ type: 'rage', creatureId: 'bar' }, bar)).toBe('invalid');
    /* Longsword 4 + 3, the rage 2. */
    const r = t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, [15, 4], bar);
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 9 });
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    /* Scimitar 5 + 2 slashing, halved. */
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'bar', attackId: t.c('g').attacks[0]!.id }, [18, 5]);
    expect(ev(hit, 'damage.dealt')).toMatchObject({ targetId: 'bar', total: 3 });
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Hurt since its last turn: the rage holds through a turn without an attack. */
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').raging).toBe(2);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Now nothing: it dies down. */
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').raging).toBeUndefined();
    expect(t.c('bar').resist).not.toContain('slashing');
    replays(t);
  });

  it('not in heavy armor, never twice the uses, and no spells while raging', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ rage: { damage: 2, uses: 1, heavy: false } }, { spellcasting: WIZARD }));
    t.hero('hv', 2, 2, barbarian({ rage: { damage: 2, uses: 2, heavy: true } }));
    expect(t.refuse({ type: 'rage', creatureId: 'hv' }, player('hv'))).toBe('invalid');
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.refuse({ type: 'cast', casterId: 'bar', spellId: 'srd51:spell:fire-bolt', targets: ['hv'] }, bar)).toBe('invalid');
    t.do({ type: 'rage.end', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').raging).toBeUndefined();
    expect(t.refuse({ type: 'rage', creatureId: 'bar' }, bar)).toBe('invalid');
  });

  it('Relentless Rage: dropped to 0 while raging, a Con save (DC 10, then 15) to stand at 1; a failure ends the rage', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ relentless: true }, { hp: 5 }));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([1, 20]);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    /* 7 slashing, halved to 3: still standing at 2. */
    t.do({ type: 'attack', attackerId: 'g', targetId: 'bar', attackId: t.c('g').attacks[0]!.id }, [18, 5]);
    expect(t.c('bar').hp).toBe(2);
    /* 6 + 2, halved to 4: 0, then a Con save of 9 + 2 against DC 10. */
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, [2], bar);
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'bar', attackId: t.c('g').attacks[0]!.id }, [18, 6, 9]);
    expect(t.c('bar').hp).toBe(1);
    expect(t.c('bar').conditions).not.toContain('unconscious');
    expect(t.c('bar').raging).toBe(2);
    /* Again: DC 15 now, and 9 + 2 fails. (It fell prone at 0, and gets up.) */
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'stand', creatureId: 'bar' }, [], bar);
    t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, [2], bar);
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'bar', attackId: t.c('g').attacks[0]!.id }, [18, 6, 9]);
    expect(t.c('bar').hp).toBe(0);
    expect(t.c('bar').raging).toBeUndefined();
    replays(t);
  });

  it('Feral Instinct: surprised, it rages at once and plays its turn', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ feralInstinct: true }));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1], ['bar']);
    expect(t.current).toBe('bar');
    expect(t.c('bar')).toMatchObject({ raging: 2 });
    expect(t.c('bar').turn.bonusUsed).toBe(true);
    t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, [15, 4], bar);
    replays(t);
  });
});

describe('Reckless Attack', () => {
  it('before the first attack: advantage on its own Strength melee attacks, and against it until its next turn', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ reckless: true }));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'reckless', creatureId: 'bar' }, [], bar);
    const r = t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, [2, 15, 4], bar);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'hit' });
    expect(ev(r, 'attack.rolled').advantage).toContain('reckless attack');
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').reckless).toBeUndefined();
    const back = t.do({ type: 'attack', attackerId: 'g', targetId: 'bar', attackId: t.c('g').attacks[0]!.id }, [2, 18, 5]);
    expect(ev(back, 'attack.rolled').advantage).toContain('target attacking recklessly');
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.c('bar').exposed).toBeUndefined();
    t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, [15, 4], bar);
    expect(t.refuse({ type: 'reckless', creatureId: 'bar' }, bar)).toBe('invalid');
    replays(t);
  });
});

describe('the Berserker', () => {
  it('Frenzy: a melee attack as a bonus action while the frenzied rage lasts, and its toll after', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ frenzy: true }));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'rage', creatureId: 'bar', frenzy: true }, [], bar);
    expect(t.refuse({ type: 'frenzy.strike', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, bar)).toBe('no_action');
    roundTo(t, 'bar');
    t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, [15, 4], bar);
    const r = t.do({ type: 'frenzy.strike', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, [15, 4], bar);
    expect(ev(r, 'attack.rolled')).toMatchObject({ bonus: true, outcome: 'hit' });
    expect(t.c('bar').turn.bonusUsed).toBe(true);
    roundTo(t, 'bar');
    t.do({ type: 'rage.end', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').effects.find((fx) => fx.spellId === 'frenzy-toll')?.mods).toEqual({ checkDisadvantage: true });
    replays(t);
  });

  it('Mindless Rage holds fear off while it rages; Intimidating Presence frightens on a failed Wisdom save', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ mindlessRage: true, intimidating: { dc: 12 } }, { conditions: ['frightened'] }));
    t.monster(mob('goblin', 'g', 80), 5, 1);
    t.start([20, 1]);
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').conditions).not.toContain('frightened');
    /* The goblin's Wisdom save: 5 - 1. */
    t.do({ type: 'intimidate', creatureId: 'bar', targetId: 'g' }, [5], bar);
    expect(t.c('g').conditions).toContain('frightened');
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    expect(t.c('g').conditions).toContain('frightened');
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.c('g').conditions).not.toContain('frightened');
    t.do({ type: 'rage.end', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').conditions).toContain('frightened');
    replays(t);
  });
});

describe('the Path of the Stormborn', () => {
  it('Living Conductor: raging, it resists lightning and thunder, and a melee hit on it shocks the attacker for its rage bonus', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ livingConductor: true }));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    expect(t.c('bar').resist).not.toContain('lightning');
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').resist).toEqual(expect.arrayContaining(['lightning', 'thunder']));
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'bar', attackId: t.c('g').attacks[0]!.id }, [18, 5]);
    expect(t.c('g').hp).toBe(78);
    replays(t);
  });

  it('Arc Strike: once a turn, a melee hit leaps on to the nearest other foe within 10 ft of the target', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ arcStrike: { dice: '1d6' } }));
    t.monster(mob('goblin', 'g1', 80), 3, 1);
    t.monster(mob('goblin', 'g2', 80), 5, 1);
    t.monster(mob('goblin', 'g3', 80), 4, 1);
    t.start([20, 3, 2, 1]);
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    /* Longsword 4 + 3 + rage 2 on g1; the arc 5 on g3, the nearer. */
    const r = t.do({ type: 'attack', attackerId: 'bar', targetId: 'g1', attackId: 'longsword' }, [15, 4, 5], bar);
    expect(ev(r, 'arc.leapt')).toMatchObject({ fromId: 'g1', toId: 'g3' });
    expect(t.c('g1').hp).toBe(71);
    expect(t.c('g3').hp).toBe(75);
    expect(t.c('g2').hp).toBe(80);
    expect(t.c('bar').turn.usedOnce).toContain('arc-strike');
    replays(t);
  });

  it('Ride the Lightning: raging, a bonus-action flash of 15 ft; foes beside the landing save or take 1d6 lightning', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ rideLightning: { uses: 3, dc: 12 } }));
    t.monster(mob('goblin', 'g', 80), 6, 1);
    t.start([20, 1]);
    expect(t.refuse({ type: 'storm.ride', creatureId: 'bar', point: sq(5, 1) }, bar)).toBe('invalid');
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.refuse({ type: 'storm.ride', creatureId: 'bar', point: sq(5, 1) }, bar)).toBe('no_action');
    roundTo(t, 'bar');
    expect(t.refuse({ type: 'storm.ride', creatureId: 'bar', point: sq(9, 1) }, bar)).toBe('out_of_range');
    /* The d6 4; the goblin's save 5 + 2 against DC 12. */
    t.do({ type: 'storm.ride', creatureId: 'bar', point: sq(5, 1) }, [4, 5], bar);
    expect(t.c('bar').pos).toEqual(sq(5, 1));
    expect(t.c('g').hp).toBe(76);
    expect(t.c('bar').usesSpent?.['ride-the-lightning']).toBe(1);
    expect(t.c('bar').turn.bonusUsed).toBe(true);
    replays(t);
  });

  it('Eye of the Storm: raging, once a turn and free, a bolt on a creature within 30 ft', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ eyeOfStorm: { dc: 12 } }));
    t.monster(mob('goblin', 'g', 80), 8, 1);
    t.monster(mob('goblin', 'far', 80), 20, 1);
    t.start([20, 2, 1]);
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.refuse({ type: 'storm.bolt', creatureId: 'bar', targetId: 'far' }, bar)).toBe('out_of_range');
    /* 2d8 of 3 and 4; the goblin's save 5 + 2 fails. */
    t.do({ type: 'storm.bolt', creatureId: 'bar', targetId: 'g' }, [3, 4, 5], bar);
    expect(t.c('g').hp).toBe(73);
    expect(t.refuse({ type: 'storm.bolt', creatureId: 'bar', targetId: 'g' }, bar)).toBe('invalid');
    expect(t.c('bar').turn).toMatchObject({ actionUsed: false });
    replays(t);
  });
});

describe('the Path of the Siegebreaker', () => {
  const GREATAXE = {
    id: 'greataxe',
    name: 'Greataxe',
    kind: 'melee' as const,
    toHit: 5,
    heavy: true,
    damage: [{ dice: '1d12', bonus: 3, type: 'slashing' as const }],
  };

  it('Battering Ram: raging, once a turn, a heavy weapon hit drives the target back; stopped by a wall, it is hurt and falls', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 22, 1, barbarian({ batteringRam: { dc: 13 } }, { attacks: [GREATAXE] }));
    t.monster(mob('goblin', 'g', 80), 23, 1);
    t.start([20, 1]);
    /* Not raging: the hit does no more than hit. */
    t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'greataxe' }, [15, 6], bar);
    expect(t.c('g').pos).toEqual(sq(23, 1));
    roundTo(t, 'bar');
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    /* 6 + 3 + rage 2; the goblin's save 5 - 1 fails DC 13; one square to the wall, then 1d6 of 3 and prone. */
    const r = t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'greataxe' }, [15, 6, 5, 3], bar);
    expect(ev(r, 'ram.struck')).toMatchObject({ targetId: 'g' });
    expect(ev(r, 'pushed')).toMatchObject({ creatureId: 'g', stoppedBy: 'wall' });
    expect(t.c('g').pos.x).toBeGreaterThan(sq(23, 1).x);
    expect(t.c('g').hp).toBe(80 - 9 - 11 - 3);
    expect(t.c('g').conditions).toContain('prone');
    expect(t.c('bar').turn.usedOnce).toContain('battering-ram');
    replays(t);
  });

  it('Battering Ram: driven into another creature, both are hurt and fall; switched off, it does nothing', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ batteringRam: { dc: 13 } }, { attacks: [GREATAXE] }));
    t.monster(mob('goblin', 'g1', 80), 3, 1);
    t.monster(mob('goblin', 'g2', 80), 5, 1);
    t.start([20, 2, 1]);
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    const r = t.do({ type: 'attack', attackerId: 'bar', targetId: 'g1', attackId: 'greataxe' }, [15, 6, 5, 3, 2], bar);
    expect(ev(r, 'pushed')).toMatchObject({ creatureId: 'g1', stoppedBy: t.c('g2').name });
    expect(t.c('g1').pos.x).toBeGreaterThan(sq(3, 1).x);
    expect(t.c('g1').hp).toBe(80 - 11 - 3);
    expect(t.c('g2').hp).toBe(78);
    expect(t.c('g1').conditions).toContain('prone');
    expect(t.c('g2').conditions).toContain('prone');
    replays(t);

    const off = new Table({ rows: HALL });
    off.hero('bar', 2, 1, barbarian({ batteringRam: { dc: 13 } }, { attacks: [GREATAXE], reactionOrders: { 'battering-ram': 'never' } }));
    off.monster(mob('goblin', 'g', 80), 3, 1);
    off.start([20, 1]);
    off.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    const quiet = off.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'greataxe' }, [15, 6], bar);
    expect(ev(quiet, 'ram.struck')).toBeUndefined();
    expect(off.c('g').pos).toEqual(sq(3, 1));
  });

  it('Hold the Breach: raging, it is not shoved, and enemies within 10 ft move at half speed', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ holdBreach: true, batteringRam: { dc: 13 } }, { attacks: [GREATAXE] }));
    t.hero('ally', 3, 1, barbarian({ batteringRam: { dc: 30 } }, { attacks: [GREATAXE] }));
    t.monster(mob('goblin', 'g', 80), 4, 2);
    t.monster(mob('goblin', 'far', 80), 12, 2);
    t.start([20, 19, 2, 1]);
    expect(t.c('g').speedFt).toBe(30);
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.c('g').speedFt).toBe(15);
    expect(t.c('far').speedFt).toBe(30);
    expect(t.c('ally').speedFt).toBe(30);
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    /* A raging ram (DC 30) finds the barbarian braced: the save fails, and it does not budge or fall. */
    const ally = player('ally');
    t.do({ type: 'rage', creatureId: 'ally' }, [], ally);
    const r = t.do({ type: 'attack', attackerId: 'ally', targetId: 'bar', attackId: 'greataxe' }, [15, 6, 1, 1], ally);
    expect(ev(r, 'ram.struck')).toMatchObject({ targetId: 'bar' });
    expect(ev(r, 'pushed')).toBeUndefined();
    expect(t.c('bar').pos).toEqual(sq(2, 1));
    expect(t.c('bar').conditions).not.toContain('prone');
    replays(t);
  });

  it('Earthshaker: raging, an action; everyone within 10 ft saves against 2d8 thunder and prone, and the ground breaks until its next turn', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 5, 2, barbarian({ earthshaker: { uses: 1, dc: 13 } }));
    t.monster(mob('goblin', 'g1', 80), 6, 2);
    t.monster(mob('goblin', 'g2', 80), 7, 2);
    t.monster(mob('goblin', 'far', 80), 12, 2);
    t.start([20, 3, 2, 1]);
    expect(t.refuse({ type: 'earth.shake', creatureId: 'bar' }, bar)).toBe('invalid');
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    /* 2d8 of 3 and 4; g1 saves 5 - 1 (fails), g2 20 (succeeds, half). */
    const r = t.do({ type: 'earth.shake', creatureId: 'bar' }, [3, 4, 5, 20], bar);
    expect(ev(r, 'earth.shaken')).toBeDefined();
    expect(t.c('g1').hp).toBe(73);
    expect(t.c('g1').conditions).toContain('prone');
    expect(t.c('g2').hp).toBe(77);
    expect(t.c('g2').conditions).not.toContain('prone');
    expect(t.c('far').hp).toBe(80);
    expect(t.c('bar').usesSpent?.['earthshaker']).toBe(1);
    expect(t.c('bar').turn.actionUsed).toBe(true);
    expect(t.w.scene.zones?.some((z) => z.spellId === 'earthshaker')).toBe(true);
    roundTo(t, 'bar');
    expect(t.w.scene.zones?.some((z) => z.spellId === 'earthshaker')).toBe(false);
    expect(t.refuse({ type: 'earth.shake', creatureId: 'bar' }, bar)).toBe('invalid');
    replays(t);
  });
});

describe('the Path of the Sunforged', () => {
  it('Noon Heat: raging, it resists fire and shines, and an enemy starting its turn beside it burns for its rage bonus', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ noonHeat: true }));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.monster(mob('goblin', 'far', 80), 8, 1);
    t.start([20, 2, 1]);
    expect(t.c('bar').light).toBeNull();
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').resist).toContain('fire');
    expect(t.c('bar').light).toBe('torch');
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    expect(t.c('g').hp).toBe(78);
    t.do({ type: 'turn.end', creatureId: 'g' }, [], GM);
    expect(t.c('far').hp).toBe(80);
    replays(t);
  });

  it('Sunstrike: once a turn, raging, a melee hit sets the target glowing; the next attack on it has advantage and uses it up', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ sunstrike: true }));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    const r = t.do({ type: 'attack', attackerId: 'bar', targetId: 'g', attackId: 'longsword' }, [15, 4], bar);
    expect(ev(r, 'sun.struck')).toMatchObject({ targetId: 'g' });
    expect(t.c('g')).toMatchObject({ glowing: true, guided: true });
    expect(t.c('bar').turn.usedOnce).toContain('sunstrike');
    t.do({ type: 'turn.end', creatureId: 'bar' }, [], bar);
    t.do({ type: 'turn.end', creatureId: 'g' }, [], GM);
    /* The glow lasts until the barbarian's turn starts again. */
    expect(t.c('g').glowing).toBe(false);
    replays(t);
  });

  it('Dawnbreak: starting a rage, it and its allies within 10 ft gain temporary hit points equal to its level', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ dawnbreak: { amount: 6 } }));
    t.hero('near', 3, 2, {});
    t.hero('away', 12, 2, {});
    t.monster(mob('goblin', 'g', 80), 4, 1);
    t.start([20, 3, 2, 1]);
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.c('bar').tempHp).toBe(6);
    expect(t.c('near').tempHp).toBe(6);
    expect(t.c('away').tempHp).toBe(0);
    expect(t.c('g').tempHp).toBe(0);
    replays(t);
  });

  it('Solar Flare: raging, a bonus action once a rage; enemies within 15 ft save or take 2d8 radiant and go blind', () => {
    const t = new Table({ rows: HALL });
    t.hero('bar', 2, 1, barbarian({ solarFlare: { dc: 13 } }));
    t.monster(mob('goblin', 'g1', 80), 3, 1);
    t.monster(mob('goblin', 'g2', 80), 4, 2);
    t.monster(mob('goblin', 'far', 80), 12, 1);
    t.start([20, 3, 2, 1]);
    expect(t.refuse({ type: 'sun.flare', creatureId: 'bar' }, bar)).toBe('invalid');
    t.do({ type: 'rage', creatureId: 'bar' }, [], bar);
    expect(t.refuse({ type: 'sun.flare', creatureId: 'bar' }, bar)).toBe('no_action');
    roundTo(t, 'bar');
    /* 2d8 of 3 and 5; g1 saves 4 (fails), g2 18 (half). */
    t.do({ type: 'sun.flare', creatureId: 'bar' }, [3, 5, 4, 18], bar);
    expect(t.c('g1').hp).toBe(72);
    expect(t.c('g1').conditions).toContain('blinded');
    expect(t.c('g2').hp).toBe(76);
    expect(t.c('g2').conditions).not.toContain('blinded');
    expect(t.c('far').hp).toBe(80);
    expect(t.c('bar').turn.bonusUsed).toBe(true);
    roundTo(t, 'bar');
    expect(t.c('g1').conditions).not.toContain('blinded');
    expect(t.refuse({ type: 'sun.flare', creatureId: 'bar' }, bar)).toBe('invalid');
    replays(t);
  });
});
