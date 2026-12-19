import { describe, expect, it } from 'vitest';
import { monster, monsterInit, type CharacterEvent, type CreatureTraits, type SceneLogEvent } from '../src';
import { applyCharacter, replayScene } from '../src';
import { ev, GM, player, sq, Table } from './helpers';

/* The fighter's own subclasses: the Executioner, the Defender, the Sigil Knight and the Fletchwarden. */

const ftr = player('ftr');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const HALL = [
  '##########################',
  '#........................#',
  '#........................#',
  '#........................#',
  '##########################',
];
const fighter = (t: CreatureTraits = {}, sheet: object = {}) => ({ sheet: { traits: t, ...sheet } });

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

const EXEC = (x: Partial<NonNullable<CreatureTraits['executioner']>> = {}): CreatureTraits => ({
  executioner: { tallyMax: 2, heavyHand: 2, cleave: false, finishing: false, reap: null, ...x },
});
const tally = (t: Table, id: string) => t.c(id).effects.find((fx) => fx.mods.tally)?.mods.tally ?? 0;

describe('The Executioner', () => {
  it('Grim Tally marks each melee hit and adds 1d4 a mark already there; Heavy Hand adds the proficiency bonus once a turn', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 1, fighter(EXEC()));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    /* Longsword 4 + 3, Heavy Hand 2; no marks yet. */
    const first = t.do({ type: 'attack', attackerId: 'ftr', targetId: 'g', attackId: 'longsword' }, [15, 4], ftr);
    expect(ev(first, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 9 });
    expect(tally(t, 'g')).toBe(1);
    roundTo(t, 'ftr');
    /* One mark: 1d4 (3) more. */
    const second = t.do({ type: 'attack', attackerId: 'ftr', targetId: 'g', attackId: 'longsword' }, [15, 4, 3], ftr);
    expect(ev(second, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 12 });
    expect(tally(t, 'g')).toBe(2);
    roundTo(t, 'ftr');
    /* Two marks, the limit at proficiency 2: 2d4 (1, 1). */
    const third = t.do({ type: 'attack', attackerId: 'ftr', targetId: 'g', attackId: 'longsword' }, [15, 4, 1, 1], ftr);
    expect(ev(third, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 11 });
    expect(tally(t, 'g')).toBe(3);
    roundTo(t, 'ftr');
    /* Three marks, still 2d4 at most. */
    const fourth = t.do({ type: 'attack', attackerId: 'ftr', targetId: 'g', attackId: 'longsword' }, [15, 4, 1, 1], ftr);
    expect(ev(fourth, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 11 });
    /* The marks go with the fight. */
    t.do({ type: 'combat.end' });
    expect(tally(t, 'g')).toBe(0);
    replays(t);
  });

  it('Cleave: a kill strikes the nearest other foe in reach for free, with Momentum; once a turn', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 1, fighter(EXEC({ cleave: true })));
    t.monster(mob('goblin', 'g1', 5), 3, 1);
    t.monster(mob('goblin', 'g2', 80), 2, 2);
    t.monster(mob('goblin', 'g3', 80), 8, 1);
    t.start([20, 1, 1, 1]);
    const r = t.do({ type: 'attack', attackerId: 'ftr', targetId: 'g1', attackId: 'longsword' }, [15, 4, 15, 4], ftr);
    expect(t.c('g1').hp).toBe(0);
    expect(ev(r, 'cleave.struck')).toMatchObject({ creatureId: 'ftr', fromId: 'g1', targetId: 'g2' });
    expect(ev(r, 'momentum.gained')).toMatchObject({ creatureId: 'ftr', ft: 10 });
    /* The free strike: the weapon again, Heavy Hand already spent. */
    const hits = r.map((e) => e.event).filter((e) => e.type === 'damage.dealt');
    expect(hits.map((e) => (e as { targetId: string }).targetId)).toEqual(['g1', 'g2']);
    expect(hits[1]).toMatchObject({ total: 7 });
    expect(t.c('ftr').turn).toMatchObject({ attacksMade: 1, disengaged: true, movementUsedFt: -10 });
    expect(tally(t, 'g2')).toBe(1);
    replays(t);
  });

  it('Cleave on a crit passes no marks; a kill passes the slain foe’s marks on', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 1, fighter(EXEC({ cleave: true }), { attacksPerAction: 2 }));
    t.monster(mob('goblin', 'g1', 80), 3, 1);
    t.monster(mob('goblin', 'g2', 80), 2, 2);
    t.start([20, 1, 1]);
    /* A plain hit marks g1. */
    t.do({ type: 'attack', attackerId: 'ftr', targetId: 'g1', attackId: 'longsword' }, [15, 4], ftr);
    expect(tally(t, 'g1')).toBe(1);
    /* A crit (two d8s and two d4s for the mark): Cleave on to g2. */
    const crit = t.do({ type: 'attack', attackerId: 'ftr', targetId: 'g1', attackId: 'longsword' }, [20, 4, 4, 1, 1, 15, 4], ftr);
    expect(ev(crit, 'cleave.struck')).toMatchObject({ fromId: 'g1', targetId: 'g2' });
    expect(tally(t, 'g1')).toBe(2);
    expect(tally(t, 'g2')).toBe(1);
    expect(crit.some((e) => e.event.type === 'momentum.gained')).toBe(false);
    replays(t);
  });

  it('Finishing Blow: a foe below half its hit points takes one more weapon die and is critted on 19', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 1, fighter(EXEC({ finishing: true })));
    t.monster({ ...mob('goblin', 'g', 80), hp: 39 }, 3, 1);
    t.start([20, 1]);
    /* 19: a crit, 2d8 (4, 4) + 3, Heavy Hand 2, Finishing Blow's d8 doubled (2, 2). */
    const r = t.do({ type: 'attack', attackerId: 'ftr', targetId: 'g', attackId: 'longsword' }, [19, 4, 4, 2, 2], ftr);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'crit', extras: ['heavy-hand', 'finishing-blow'] });
    expect(ev(r, 'damage.dealt')).toMatchObject({ total: 17 });
  });

  it('Reap: a hit that leaves a foe at 20 or less drops it on a failed Con save; three marks and no save', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 1, fighter(EXEC({ reap: { dc: 13, hp: 20 } })));
    t.monster(mob('goblin', 'g', 29), 3, 1);
    t.monster({ ...mob('goblin', 'h', 80), hp: 47 }, 2, 2);
    t.start([20, 1, 1]);
    /* 9 damage leaves 20: the save fails (2). */
    const r = t.do({ type: 'attack', attackerId: 'ftr', targetId: 'g', attackId: 'longsword' }, [15, 4, 2], ftr);
    expect(ev(r, 'reap.struck')).toMatchObject({ targetId: 'g', sure: false });
    expect(t.c('g').hp).toBe(0);
    /* Once a turn. */
    roundTo(t, 'ftr');
    t.do({ type: 'attack', attackerId: 'ftr', targetId: 'h', attackId: 'longsword' }, [15, 4], ftr);
    roundTo(t, 'ftr');
    t.do({ type: 'attack', attackerId: 'ftr', targetId: 'h', attackId: 'longsword' }, [15, 4, 1], ftr);
    roundTo(t, 'ftr');
    /* h has 47 - 9 - 10 = 28 and two marks: the hit leaves 17, and the third mark makes it sure. */
    const sure = t.do({ type: 'attack', attackerId: 'ftr', targetId: 'h', attackId: 'longsword' }, [15, 4, 1, 1], ftr);
    expect(ev(sure, 'reap.struck')).toMatchObject({ targetId: 'h', sure: true });
    expect(sure.some((e) => e.event.type === 'save.rolled')).toBe(false);
    expect(t.c('h').hp).toBe(0);
    replays(t);
  });
});

const DEF = (x: Partial<NonNullable<CreatureTraits['defender']>> = {}): CreatureTraits => ({
  defender: { bash: { dc: 13 }, immovable: true, sharedWounds: true, lastStand: 1, ...x },
});

describe('The Defender', () => {
  it('Shieldwall: +2 AC for it and allies beside it; Anchor: enemies beside it move at half speed', () => {
    const t = new Table({ rows: HALL });
    t.hero('d', 2, 1, fighter(DEF()));
    t.hero('a', 3, 1);
    t.hero('far', 9, 1);
    t.monster(mob('goblin', 'g', 80), 2, 2);
    t.monster(mob('goblin', 'g2', 80), 12, 2);
    expect([t.c('d').ac, t.c('a').ac, t.c('far').ac]).toEqual([18, 18, 16]);
    expect([t.c('g').speedFt, t.c('g2').speedFt]).toEqual([15, 30]);
  });

  it('Shield Bash: a bonus action; a failed Strength save drives the foe 10 ft back and knocks it prone', () => {
    const t = new Table({ rows: HALL });
    t.hero('d', 2, 1, fighter(DEF()));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    const was = t.c('g').pos.x;
    const r = t.do({ type: 'shield.bash', creatureId: 'd', targetId: 'g' }, [2], player('d'));
    expect(ev(r, 'bash.struck')).toMatchObject({ creatureId: 'd', targetId: 'g' });
    expect(t.c('g').pos.x).toBe(was + 10);
    expect(t.c('g').conditions).toContain('prone');
    expect(t.c('d').turn.bonusUsed).toBe(true);
    expect(t.refuse({ type: 'shield.bash', creatureId: 'd', targetId: 'g' }, player('d'))).toBe('no_action');
    replays(t);
  });

  it('Shared Wounds: half an ally’s damage comes to the Defender within 10 ft', () => {
    const t = new Table({ rows: HALL });
    t.hero('d', 2, 1, fighter(DEF()));
    t.hero('a', 4, 1);
    t.monster(mob('goblin', 'g', 80), 5, 1);
    t.start([1, 1, 20]);
    /* Scimitar 5 + 2 = 7: 4 to the ally, 3 to the Defender. */
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'a', attackId: t.c('g').attacks[0]!.id }, [18, 5]);
    expect(ev(r, 'wounds.shared')).toMatchObject({ creatureId: 'd', forId: 'a', amount: 3 });
    expect([t.c('a').hp, t.c('d').hp]).toEqual([16, 17]);
    replays(t);
  });

  it('Last Stand: once a long rest a drop to 0 stops at 1, and foes within 30 ft can attack no one else', () => {
    const t = new Table({ rows: HALL });
    t.hero('d', 2, 1, fighter(DEF({ sharedWounds: false }), { maxHp: 20 }), {});
    t.w.characters.d!.live!.hp = 3;
    t.initial.d!.live!.hp = 3;
    t.hero('a', 4, 1);
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([1, 1, 20]);
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'd', attackId: t.c('g').attacks[0]!.id }, [18, 5]);
    expect(ev(r, 'stand.taken')).toMatchObject({ creatureId: 'd' });
    expect(t.c('d').hp).toBe(1);
    expect(t.c('d').usesSpent?.['last-stand']).toBe(1);
    expect(t.refuse({ type: 'attack', attackerId: 'g', targetId: 'a', attackId: t.c('g').attacks[0]!.id })).toBe('invalid');
    /* It lasts until the end of the Defender's next turn. */
    roundTo(t, 'd');
    expect(t.c('d').lastStand).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'd' }, [], player('d'));
    expect(t.c('d').lastStand).toBeUndefined();
    replays(t);
  });
});

const SIGIL = (x: Partial<NonNullable<CreatureTraits['sigilKnight']>> = {}): CreatureTraits => ({ sigilKnight: { dc: 13, burstFt: 5, slots: 1, ...x } });
const lit = (t: Table, id: string) => t.c(id).sigils ?? [];

describe('The Sigil Knight', () => {
  it('Ember: a bonus action to kindle; 1d4 fire on weapon hits and on melee attackers; going dark it bursts', () => {
    const t = new Table({ rows: HALL });
    t.hero('sk', 2, 1, fighter(SIGIL()));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    const sk = player('sk');
    t.do({ type: 'sigil.kindle', creatureId: 'sk', sigil: 'ember' }, [], sk);
    expect(lit(t, 'sk')).toEqual(['ember']);
    expect(t.c('sk').turn.bonusUsed).toBe(true);
    /* Longsword 4 + 3 and the sigil's 1d4 (2) fire. */
    const hit = t.do({ type: 'attack', attackerId: 'sk', targetId: 'g', attackId: 'longsword' }, [15, 4, 2], sk);
    expect(ev(hit, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 9 });
    t.do({ type: 'turn.end', creatureId: 'sk' }, [], sk);
    /* The goblin's hit is singed back: 1d4 (3). */
    const back = t.do({ type: 'attack', attackerId: 'g', targetId: 'sk', attackId: t.c('g').attacks[0]!.id }, [18, 5, 3]);
    expect(back.map((e) => e.event).filter((e) => e.type === 'damage.dealt')).toMatchObject([{ targetId: 'sk' }, { targetId: 'g', total: 3 }]);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Storm takes its place: Ember bursts, 2d6 (3, 3) fire on a failed save (2); Storm quickens. */
    const swap = t.do({ type: 'sigil.kindle', creatureId: 'sk', sigil: 'storm' }, [3, 3, 2], sk);
    expect(ev(swap, 'sigil.released')).toMatchObject({ sigil: 'ember', radiusFt: 5 });
    expect(swap.map((e) => e.event).filter((e) => e.type === 'damage.dealt')).toMatchObject([{ targetId: 'g', total: 6 }]);
    expect(lit(t, 'sk')).toEqual(['storm']);
    expect(t.c('sk').speedFt).toBe(40);
    expect(t.refuse({ type: 'sigil.kindle', creatureId: 'sk', sigil: 'quake' }, sk)).toBe('no_action');
    replays(t);
  });

  it('Rime slows the creature hit and the ground round the knight; Storm takes its reactions', () => {
    const t = new Table({ rows: HALL });
    t.hero('sk', 2, 1, fighter(SIGIL({ slots: 2 })));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    const sk = player('sk');
    t.do({ type: 'sigil.kindle', creatureId: 'sk', sigil: 'rime' }, [], sk);
    /* Beside a Rime knight: half speed. */
    expect(t.c('g').speedFt).toBe(15);
    t.do({ type: 'attack', attackerId: 'sk', targetId: 'g', attackId: 'longsword' }, [15, 4, 2], sk);
    /* 30 less 10, halved. */
    expect(t.c('g').speedFt).toBe(10);
    roundTo(t, 'sk');
    t.do({ type: 'sigil.kindle', creatureId: 'sk', sigil: 'storm' }, [], sk);
    expect(lit(t, 'sk')).toEqual(['rime', 'storm']);
    /* Two sigils: 1d4 cold (1) and 1d4 lightning (1). */
    const hit = t.do({ type: 'attack', attackerId: 'sk', targetId: 'g', attackId: 'longsword' }, [15, 4, 1, 1], sk);
    expect(ev(hit, 'damage.dealt')).toMatchObject({ total: 9 });
    expect(t.c('g').stifled).toBe(true);
    replays(t);
  });

  it('Quake: +1 AC, a 5-ft shove on a hit, and the knight cannot be shoved', () => {
    const t = new Table({ rows: HALL });
    t.hero('sk', 2, 1, fighter(SIGIL()));
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    const sk = player('sk');
    t.do({ type: 'sigil.kindle', creatureId: 'sk', sigil: 'quake' }, [], sk);
    expect(t.c('sk').ac).toBe(17);
    const was = t.c('g').pos.x;
    t.do({ type: 'attack', attackerId: 'sk', targetId: 'g', attackId: 'longsword' }, [15, 4, 2], sk);
    expect(t.c('g').pos.x).toBe(was + 5);
    replays(t);
  });
});

const FW = (x: Partial<NonNullable<CreatureTraits['fletchwarden']>> = {}): CreatureTraits => ({
  fletchwarden: { uses: 4, dc: 13, nockAndLoose: false, waymarks: false, storm: false, fated: false, ...x },
});
const nock = (t: Table, shot: 'ricochet' | 'skewer' | 'stake' | 'flare', fated?: boolean) =>
  t.do({ type: 'shaft.nock', creatureId: 'ftr', shot, ...(fated ? { fated } : {}) }, [], ftr);
const shoot = (t: Table, targetId: string, rolls: number[]) => t.do({ type: 'attack', attackerId: 'ftr', targetId, attackId: 'shortbow' }, rolls, ftr);
/** Ends turns until it is `id`'s turn (the fighter's as its player, the rest as the GM). */
function turnOf(t: Table, id: string) {
  while (t.current !== id) t.do({ type: 'turn.end', creatureId: t.current! }, [], t.current === 'ftr' ? ftr : GM);
}

describe('The Fletchwarden', () => {
  it('Ricochet: a marked shaft deals +1d8 and bounces, hit or miss, to the nearest other foe within 20 ft; once a turn', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 2, fighter(FW()));
    t.monster(mob('goblin', 'g1', 80), 10, 2);
    t.monster(mob('goblin', 'g2', 80), 13, 2);
    t.monster(mob('goblin', 'g3', 80), 20, 2);
    t.start([20, 1, 1, 1]);
    nock(t, 'ricochet');
    expect(t.c('ftr').usesSpent?.['marked-shafts']).toBe(1);
    /* Shortbow 4 + 1, the shaft's d8 5; then the bounce: 3 + 1. */
    const r = shoot(t, 'g1', [15, 4, 5, 15, 3]);
    expect(t.c('g1').hp).toBe(70);
    expect(t.c('g2').hp).toBe(76);
    expect(t.c('g3').hp).toBe(80);
    expect(r.map((e) => e.event).filter((e) => e.type === 'attack.rolled')).toMatchObject([
      { targetId: 'g1', shots: ['ricochet'] },
      { targetId: 'g2', ricochet: true },
    ]);
    expect(t.c('ftr').turn).toMatchObject({ attacksMade: 1 });
    expect(t.c('ftr').turn.nocked).toBeUndefined();
    expect(t.refuse({ type: 'shaft.nock', creatureId: 'ftr', shot: 'flare' }, ftr)).toBe('invalid');
    roundTo(t, 'ftr');
    /* A miss bounces too. */
    nock(t, 'ricochet');
    shoot(t, 'g1', [2, 15, 3]);
    expect(t.c('g1').hp).toBe(70);
    expect(t.c('g2').hp).toBe(72);
    replays(t);
  });

  it('Skewer: the one roll against every creature along a 60-ft line; Stake pins on a hit and plants on a miss', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 2, fighter(FW()));
    t.monster(mob('goblin', 'g1', 80), 6, 2);
    t.monster(mob('goblin', 'g2', 80), 9, 2);
    t.monster(mob('goblin', 'g3', 80), 9, 1);
    t.start([20, 1, 1, 1]);
    nock(t, 'skewer');
    const r = shoot(t, 'g1', [12, 4, 5, 3]);
    expect(t.c('g1').hp).toBe(70);
    expect(t.c('g2').hp).toBe(76);
    expect(t.c('g3').hp).toBe(80);
    expect(r.map((e) => e.event).filter((e) => e.type === 'attack.rolled')[1]).toMatchObject({ targetId: 'g2', skewer: true, roll: { natural: 12 } });
    roundTo(t, 'ftr');
    nock(t, 'stake');
    shoot(t, 'g1', [15, 4, 5]);
    expect(t.c('g1')).toMatchObject({ pinned: 13, speedFt: 0 });
    turnOf(t, 'g1');
    expect(t.refuse({ type: 'move', creatureId: 'g1', path: [sq(6, 1)] })).toBe('cannot_move');
    /* Goblin Strength 8: 5 - 1 falls short of 13. */
    expect(ev(t.do({ type: 'pin.pull', creatureId: 'g1' }, [5]), 'pin.pulled')).toMatchObject({ total: 4, dc: 13, success: false });
    expect(t.c('g1').turn.actionUsed).toBe(true);
    turnOf(t, 'ftr');
    nock(t, 'stake');
    shoot(t, 'g2', [2]);
    expect(t.w.scene.zones?.find((z) => z.shaft?.kind === 'waymark')).toMatchObject({
      name: 'Staked ground',
      costFt: 1,
      at: sq(9, 2),
      endsAt: t.w.scene.clock + 60,
    });
    turnOf(t, 'g1');
    t.do({ type: 'pin.pull', creatureId: 'g1' }, [18]);
    expect(t.c('g1').pinned).toBeUndefined();
    expect(t.c('g1').speedFt).toBe(30);
    replays(t);
  });

  it('Flare: radiant d8, foes within 10 ft of the arrow save or are blinded, and its light shows them', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 2, fighter(FW()));
    t.monster(mob('goblin', 'g1', 80), 10, 2);
    t.monster(mob('goblin', 'g2', 80), 11, 3);
    t.monster(mob('goblin', 'g3', 80), 16, 2);
    t.start([20, 1, 1, 1]);
    nock(t, 'flare');
    const r = shoot(t, 'g1', [15, 4, 5, 5, 18]);
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'g1', total: 10 });
    expect(t.c('g1').conditions).toContain('blinded');
    expect(t.c('g2').conditions).not.toContain('blinded');
    expect(t.c('g3').conditions).not.toContain('blinded');
    expect(t.c('g2').glowing).toBe(true);
    expect(t.c('g3').glowing).toBe(false);
    replays(t);
  });

  it('Nock and Loose: a bonus-action bow shot after the Attack action, without the ability modifier', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 2, fighter(FW({ nockAndLoose: true })));
    t.monster(mob('goblin', 'g', 80), 10, 2);
    t.start([20, 1]);
    const loose = { type: 'attack', attackerId: 'ftr', targetId: 'g', attackId: 'shortbow', nock: true } as const;
    expect(t.refuse(loose, ftr)).toBe('invalid');
    shoot(t, 'g', [15, 4]);
    const r = t.do(loose, [15, 4], ftr);
    expect(ev(r, 'damage.dealt')).toMatchObject({ total: 4 });
    expect(t.c('ftr').turn).toMatchObject({ attacksMade: 1, bonusUsed: true });
    expect(t.refuse(loose, ftr)).toBe('no_action');
    replays(t);
  });

  it('Waymarks: two linked as a tripwire trip a foe that crosses; a tether holds a staked foe; two uses back on initiative', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 2, fighter(FW({ uses: 2, waymarks: true })));
    t.monster(mob('goblin', 'g1', 80), 8, 1);
    t.monster(mob('goblin', 'g2', 80), 8, 3);
    t.monster(mob('goblin', 'g3', 80), 12, 2);
    t.start([20, 1, 1, 1]);
    nock(t, 'stake');
    shoot(t, 'g1', [15, 4, 5]);
    expect(t.w.scene.zones?.find((z) => z.shaft?.kind === 'waymark')).toMatchObject({ name: 'Waymark', at: sq(8, 1), shaft: { pinnedId: 'g1' } });
    roundTo(t, 'ftr');
    nock(t, 'ricochet');
    shoot(t, 'g2', [2, 2]);
    expect(t.w.scene.zones?.filter((z) => z.shaft?.kind === 'waymark')).toHaveLength(2);
    expect(t.refuse({ type: 'shaft.nock', creatureId: 'ftr', shot: 'stake' }, ftr)).toBe('invalid');
    t.do({ type: 'waymark.link', creatureId: 'ftr', from: sq(8, 1), to: sq(8, 3), as: 'tripwire' }, [], ftr);
    expect(t.c('ftr').turn.bonusUsed).toBe(true);
    /* A foe crossing it: 2d6 piercing (3 + 4), and a Dex save (5) or prone. */
    turnOf(t, 'g3');
    const r = t.do({ type: 'move', creatureId: 'g3', path: [sq(11, 2), sq(10, 2), sq(9, 2), sq(8, 2), sq(7, 2)] }, [3, 4, 5]);
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'g3', total: 7 });
    expect(t.c('g3').conditions).toContain('prone');
    /* The tether: from the stake that pins g1 to the other waymark, 15 ft. */
    turnOf(t, 'ftr');
    t.do({ type: 'waymark.link', creatureId: 'ftr', from: sq(8, 1), to: sq(8, 3), as: 'tether' }, [], ftr);
    turnOf(t, 'g1');
    t.do({ type: 'pin.pull', creatureId: 'g1' }, [18]);
    expect(t.refuse({ type: 'move', creatureId: 'g1', path: [sq(7, 1), sq(6, 1), sq(5, 1)] })).toBe('cannot_move');
    t.do({ type: 'move', creatureId: 'g1', path: [sq(7, 1), sq(6, 1)] });
    /* Out of shafts, the next fight brings two back. */
    expect(t.c('ftr').usesSpent?.['marked-shafts']).toBe(2);
    t.do({ type: 'combat.end' });
    t.start([20, 1, 1, 1]);
    expect(t.c('ftr').usesSpent?.['marked-shafts']).toBe(0);
    replays(t);
  });

  it('Storm of Shafts: the action, one roll against every foe within 30 ft of the target', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 2, fighter(FW({ storm: true })));
    t.monster(mob('goblin', 'g1', 80), 10, 2);
    t.monster(mob('goblin', 'g2', 80), 12, 1);
    t.monster(mob('goblin', 'g3', 80), 13, 3);
    t.monster(mob('goblin', 'g4', 80), 20, 2);
    t.start([20, 1, 1, 1, 1]);
    nock(t, 'flare');
    const r = t.do({ type: 'shaft.storm', creatureId: 'ftr', targetId: 'g1' }, [14, 4, 3, 2], ftr);
    expect(ev(r, 'volley.loosed')).toMatchObject({ targetIds: ['g1', 'g2', 'g3'] });
    expect([t.c('g1').hp, t.c('g2').hp, t.c('g3').hp, t.c('g4').hp]).toEqual([75, 76, 77, 80]);
    expect(
      r
        .map((e) => e.event)
        .filter((e) => e.type === 'attack.rolled')
        .every((e) => 'volley' in e && e.volley && !('shots' in e)),
    ).toBe(true);
    expect(t.c('ftr').turn.actionUsed).toBe(true);
    expect(t.refuse({ type: 'shaft.storm', creatureId: 'ftr', targetId: 'g1' }, ftr)).toBe('no_action');
    replays(t);
  });

  it('The Fated Shaft: a sure critical hit with two marked shots, once a short rest, spending no marked shafts', () => {
    const t = new Table({ rows: HALL });
    t.hero('ftr', 2, 2, fighter(FW({ fated: true })));
    t.monster(mob('goblin', 'g1', 80), 10, 2);
    t.start([20, 1]);
    nock(t, 'stake', true);
    nock(t, 'flare');
    expect(t.c('ftr').turn.nocked).toEqual({ shots: ['stake', 'flare'], fated: true });
    expect(t.c('ftr').usesSpent).toMatchObject({ 'fated-shaft': 1 });
    expect(t.c('ftr').usesSpent?.['marked-shafts']).toBeUndefined();
    /* A natural 2 still strikes, as a critical hit: 2d6 + 1, and each shot's d8 doubled. */
    const r = shoot(t, 'g1', [2, 1, 1, 1, 1, 1, 1, 20]);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'crit', fated: true });
    expect(ev(r, 'damage.dealt')).toMatchObject({ total: 7 });
    expect(t.c('g1').pinned).toBe(13);
    expect(t.c('g1').conditions).not.toContain('blinded');
    roundTo(t, 'ftr');
    expect(t.refuse({ type: 'shaft.nock', creatureId: 'ftr', fated: true }, ftr)).toBe('invalid');
    replays(t);
  });
});
