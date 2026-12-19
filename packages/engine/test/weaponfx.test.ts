/* Weapon effects: special uses a weapon class gives (Overdraw, for bows), once per character between short rests. */

import { describe, expect, it } from 'vitest';
import { attackNotes, decideCharacter, monster, monsterInit, scriptedRng, weapon, weaponAttack, weaponEffectsOf, type Attack } from '../src';
import { ev, player, sq, Table } from './helpers';

const ana = player('ana');
const ABIL = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
/** A bow in hand as a character's sheet has it: Dex 12 (+1), proficiency +2, and the weapon it is made with. */
const bow = (id: string, o: { proficient?: boolean; source?: string } = {}): Attack => ({
  ...weaponAttack(weapon(id)!, { abilities: ABIL, profBonus: 2, proficient: o.proficient ?? true }),
  source: o.source ?? `srd51:weapon:${id}`,
});
const sword = (): Attack => ({ ...weaponAttack(weapon('longsword')!, { abilities: ABIL, profBonus: 2, proficient: true }), source: 'srd51:weapon:longsword' });

function range(attacks: Attack[], settings?: ConstructorParameters<typeof Table>[0]) {
  const t = new Table(settings);
  t.hero('ana', 2, 1, { attacks, sheet: { attacksPerAction: 2 } });
  t.monster(monsterInit(monster('goblin')!, { id: 'g', hp: 80 }), 5, 1);
  t.start([15, 10]);
  return t;
}
const overdraw = (attackId: string) => ({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId, effect: 'overdraw' }) as const;

describe('Overdraw', () => {
  it('is every bow and crossbow, one of a kind ones too', () => {
    for (const id of ['shortbow', 'longbow', 'hand-crossbow', 'light-crossbow', 'heavy-crossbow'])
      expect(weaponEffectsOf(`srd51:weapon:${id}`).map((e) => e.id)).toEqual(['overdraw']);
    expect(weaponEffectsOf('srd51:weapon:longbow#2').map((e) => e.id)).toEqual(['overdraw']);
    expect(weaponEffectsOf('srd51:weapon:longsword').map((e) => e.id)).toEqual(['measured-strike']);
    expect(weaponEffectsOf(undefined)).toEqual([]);
  });

  it('is one attack of the Attack action at -3, +8 with a longbow; Extra Attack still follows; once a rest', () => {
    const t = range([bow('longbow')]);
    /* +3 - 3 = 15 against AC 15: a hit. 1d8 4, +1 Dex, +8 overdrawn. */
    const r = t.do(overdraw('longbow'), [15, 4], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'hit' });
    expect(t.c('g').hp).toBe(67);
    expect(t.c('ana').usesSpent?.['wfx:overdraw']).toBe(1);
    expect(t.c('ana').turn.attacksMade).toBe(1);
    /* Spent: refused, and nothing changes. */
    expect(t.refuse(overdraw('longbow'), ana)).toBe('invalid');
    /* The second attack of the action, as usual. */
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longbow' }, [15, 4], ana);
    expect(t.c('g').hp).toBe(62);
    expect(t.c('ana').turn.attacksMade).toBe(2);
  });

  it('adds by the weapon: +3 a hand crossbow, +12 a heavy one (a one of a kind too); not doubled on a critical hit', () => {
    const hand = range([bow('hand-crossbow')]);
    hand.do(overdraw('hand-crossbow'), [15, 2], ana);
    /* 1d6 2, +1, +3. */
    expect(hand.c('g').hp).toBe(74);
    const heavy = range([bow('heavy-crossbow', { source: 'srd51:weapon:heavy-crossbow#1' })]);
    /* A natural 20: 1d10 twice (3 and 5), +1, +12 once. */
    heavy.do(overdraw('heavy-crossbow'), [20, 3, 5], ana);
    expect(heavy.c('g').hp).toBe(80 - 21);
  });

  it('needs a weapon that has it, and proficiency with it; a refusal spends nothing', () => {
    const t = range([sword(), bow('shortbow', { proficient: false })]);
    expect(t.refuse(overdraw('longsword'), ana)).toBe('invalid');
    expect(t.refuse(overdraw('shortbow'), ana)).toBe('invalid');
    expect(t.refuse({ ...overdraw('shortbow'), effect: 'nonsense' }, ana)).toBe('invalid');
    expect(t.c('ana').usesSpent?.['wfx:overdraw']).toBeUndefined();
  });

  it('called off before the roll, it gives its use back', () => {
    const rolls = { saves: 'player', attacks: 'player', initiative: 'engine', checks: 'engine', spellDamage: 'engine' } as const;
    const t = range([bow('longbow')], { settings: { reactionTimeoutSec: 30, players: { [ana.userId]: rolls } } });
    t.do(overdraw('longbow'), [], ana);
    expect(t.w.scene.attackWait).toMatchObject({ name: 'Longbow: Overdraw', stage: 'hit' });
    expect(t.c('ana').usesSpent?.['wfx:overdraw']).toBe(1);
    t.do({ type: 'attack.cancel' }, [], ana);
    expect(t.c('ana').usesSpent?.['wfx:overdraw']).toBe(0);
    t.do(overdraw('longbow'), [], ana);
    t.do({ type: 'attack.hit' }, [15], ana);
    expect(t.c('ana').usesSpent?.['wfx:overdraw']).toBe(1);
  });

  it('comes back on a short rest', () => {
    const t = range([bow('longbow')]);
    t.do(overdraw('longbow'), [2], ana);
    const s = t.w.characters.ana!;
    expect(s.live!.usesSpent?.['wfx:overdraw']).toBe(1);
    const r = decideCharacter(s, { type: 'character.rest', kind: 'short', hitDice: 0 }, { actor: { userId: ana.userId }, rng: scriptedRng([]) });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.state.live!.usesSpent?.['wfx:overdraw']).toBeUndefined();
  });
});

describe('Parry', () => {
  const rapier = (o: { proficient?: boolean } = {}): Attack => ({
    ...weaponAttack(weapon('rapier')!, { abilities: ABIL, profBonus: 2, proficient: o.proficient ?? true }),
    source: 'srd51:weapon:rapier',
  });
  const parry = { type: 'weapon.effect', creatureId: 'ana', attackId: 'rapier', effect: 'parry' } as const;

  it('a bonus action: +2 AC until the start of its next turn, once a rest; the action is still there', () => {
    const t = range([rapier()]);
    const ac = t.c('ana').ac;
    const r = t.do(parry, [], ana);
    expect(ev(r, 'weapon.effected')).toMatchObject({ effect: 'parry' });
    expect(t.c('ana').ac).toBe(ac + 2);
    expect(t.c('ana').turn.bonusUsed).toBe(true);
    expect(t.c('ana').turn.actionUsed).toBe(false);
    expect(t.c('ana').usesSpent?.['wfx:parry']).toBe(1);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    expect(t.c('ana').ac).toBe(ac + 2);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Its next turn: the AC is back, and the use is still spent. */
    expect(t.c('ana').ac).toBe(ac);
    expect(t.refuse(parry, ana)).toBe('invalid');
  });

  it('needs a rapier, proficiency and the bonus action; is not an attack; a refusal spends nothing', () => {
    expect(range([rapier({ proficient: false })]).refuse(parry, ana)).toBe('invalid');
    const t = range([rapier(), sword()]);
    expect(t.refuse({ ...parry, attackId: 'longsword' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'rapier', effect: 'parry' }, ana)).toBe('invalid');
    expect(t.refuse({ ...parry, attackId: 'longsword', effect: 'overdraw' }, ana)).toBe('invalid');
    expect(t.c('ana').usesSpent?.['wfx:parry'] ?? 0).toBe(0);
    expect(t.c('ana').turn.bonusUsed).toBe(false);
  });
});

describe('weapon effects on a hit', () => {
  /** A weapon in hand as a character's sheet has it: Str 16 (+3), proficiency +2. */
  const arm = (id: string): Attack => ({
    ...weaponAttack(weapon(id)!, { abilities: ABIL, profBonus: 2, proficient: true }),
    source: `srd51:weapon:${id}`,
  });
  function melee(id: string, o: { conditions?: ('poisoned' | 'prone')[]; foe?: string } = {}) {
    const t = new Table();
    t.hero('ana', 2, 1, { attacks: [arm(id)], sheet: { attacksPerAction: 2 }, ...(o.conditions ? { conditions: o.conditions } : {}) });
    t.monster(monsterInit(monster(o.foe ?? 'goblin')!, { id: 'g', hp: 80 }), 3, 1);
    t.start([15, 10]);
    return t;
  }
  const use = (attackId: string, effect: string) => ({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId, effect }) as const;

  it('Overdraw: a sling adds as a hand crossbow, +3', () => {
    expect(weaponEffectsOf('srd51:weapon:sling').map((e) => e.id)).toEqual(['overdraw']);
    const t = range([bow('sling')]);
    t.do(overdraw('sling'), [15, 2], ana);
    /* 1d4 2, +1 Dex, +3. */
    expect(t.c('g').hp).toBe(74);
  });

  it('Measured Strike: +2 to hit, and nothing gives it disadvantage', () => {
    const t = melee('longsword', { conditions: ['poisoned'] });
    const r = t.do(use('longsword', 'measured-strike'), [8, 4], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ toHit: 7, outcome: 'hit', roll: { mode: 'normal' } });
    expect(t.c('g').hp).toBe(73);
  });

  it('Pierce Armor: +2 to hit and 1d6 more; Thump: 1d4 more', () => {
    const pick = melee('war-pick');
    pick.do(use('war-pick', 'pierce-armor'), [8, 4, 2], ana);
    expect(pick.c('g').hp).toBe(80 - 9);
    const club = melee('club');
    club.do(use('club', 'thump'), [15, 2, 3], ana);
    expect(club.c('g').hp).toBe(80 - 8);
  });

  it('Crushing Blow: 1d8 more and a push of 10 ft', () => {
    const t = melee('maul');
    const was = t.c('g').pos;
    const r = t.do(use('maul', 'crushing-blow'), [15, 3, 3, 4], ana);
    expect(t.c('g').hp).toBe(80 - 13);
    expect(ev(r, 'pushed')).toMatchObject({ creatureId: 'g', ft: 10 });
    expect(t.c('g').pos).not.toEqual(was);
  });

  it('Sweep: a Strength save against 8 + proficiency + Strength, or prone', () => {
    const t = melee('glaive');
    const r = t.do(use('glaive', 'sweep'), [15, 5, 5], ana);
    expect(ev(r, 'save.rolled')).toMatchObject({ dc: 13 });
    expect(t.c('g').conditions).toContain('prone');
  });

  it('Trip: a humanoid hit falls prone, no save; a beast does not', () => {
    const t = melee('whip');
    t.do(use('whip', 'trip'), [15, 2], ana);
    expect(t.c('g').conditions).toContain('prone');
    const w = melee('whip', { foe: 'wolf' });
    w.do(use('whip', 'trip'), [19, 2], ana);
    expect(w.c('g').conditions).not.toContain('prone');
  });

  it('Twist the Blade: 1d6 more, and 1d4 more at the start of its next turn', () => {
    const t = melee('dagger');
    t.do(use('dagger', 'twist-the-blade'), [15, 2, 3], ana);
    expect(t.c('g').hp).toBe(80 - 8);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [2], ana);
    expect(t.c('g').hp).toBe(80 - 10);
    expect(t.c('g').effects.some((f) => f.mods.bleed)).toBe(false);
  });

  it("Rattle: the target's next attack roll has disadvantage, then it is spent", () => {
    const t = melee('mace');
    t.do(use('mace', 'rattle'), [15, 2], ana);
    expect(t.c('g').effects.some((f) => f.mods.rattled)).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 3]);
    expect(ev(r, 'attack.rolled')).toMatchObject({ roll: { mode: 'disadvantage' } });
    expect(t.c('g').effects.some((f) => f.mods.rattled)).toBe(false);
  });

  it('Defensive Stance: a bonus action with a quarterstaff, +2 AC', () => {
    const t = melee('quarterstaff');
    const ac = t.c('ana').ac;
    t.do({ type: 'weapon.effect', creatureId: 'ana', attackId: 'quarterstaff', effect: 'defensive-stance' }, [], ana);
    expect(t.c('ana').ac).toBe(ac + 2);
  });
});

describe('bonus-action weapon effects that move or throw', () => {
  const arm = (id: string): Attack => ({
    ...weaponAttack(weapon(id)!, { abilities: ABIL, profBonus: 2, proficient: true }),
    source: `srd51:weapon:${id}`,
  });
  function table(id: string, foeX: number) {
    /* A long hall: room to stand out of a throw's range. */
    const t = new Table({ rows: ['#'.repeat(20), `#${'.'.repeat(18)}#`, `#${'.'.repeat(18)}#`, '#'.repeat(20)] });
    t.hero('ana', 2, 1, { attacks: [arm(id)], sheet: { attacksPerAction: 1 } });
    t.monster(monsterInit(monster('goblin')!, { id: 'g', hp: 80 }), foeX, 1);
    t.start([15, 10]);
    return t;
  }

  it('Flourish: the next 10 ft provoke nothing, and the next attack roll has +2', () => {
    const t = table('shortsword', 3);
    t.do({ type: 'weapon.effect', creatureId: 'ana', attackId: 'shortsword', effect: 'flourish' }, [], ana);
    expect(t.c('ana').turn.bonusUsed).toBe(true);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortsword' }, [8, 3], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ toHit: 7, outcome: 'hit' });
    /* Spent: the Attack action's next roll would not have it. */
    expect(t.c('ana').turn.poised).toBeUndefined();
    const m = t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1), sq(1, 2)] }, [], ana);
    expect(t.types(m)).not.toContain('reaction.pending');
    expect(t.c('ana').pos).toEqual(sq(1, 2));
    /* Without it, the same move draws the goblin's opportunity attack. */
    const plain = table('shortsword', 3);
    expect(plain.types(plain.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1), sq(1, 2)] }, [], ana))).toContain('reaction.pending');
  });

  it('Quick Throw: a bonus action, the weapon thrown without the ability modifier on its damage', () => {
    const t = table('dagger', 5);
    const r = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'dagger', effect: 'quick-throw' }, [15, 3], ana);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'hit', bonus: true });
    /* 1d4 3, no Strength. */
    expect(t.c('g').hp).toBe(77);
    expect(t.c('ana').turn).toMatchObject({ bonusUsed: true, attacksMade: 0, actionUsed: false });
    expect(t.c('ana').usesSpent?.['wfx:quick-throw']).toBe(1);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'dagger', effect: 'quick-throw' }, ana)).toBe('no_action');
  });

  it('Quick Throw is made at a target, not on its own; out of range it spends nothing', () => {
    const t = table('handaxe', 17);
    expect(t.refuse({ type: 'weapon.effect', creatureId: 'ana', attackId: 'handaxe', effect: 'quick-throw' }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'handaxe', effect: 'quick-throw' }, ana)).not.toBe('invalid');
    expect(t.c('ana').usesSpent?.['wfx:quick-throw'] ?? 0).toBe(0);
    expect(t.c('ana').turn.bonusUsed).toBe(false);
  });
});

describe('Cleave and Brace', () => {
  const arm = (id: string): Attack => ({
    ...weaponAttack(weapon(id)!, { abilities: ABIL, profBonus: 2, proficient: true }),
    source: `srd51:weapon:${id}`,
  });
  function table(id: string, foes: [string, number, number][], settings?: ConstructorParameters<typeof Table>[0]) {
    const t = new Table(settings);
    t.hero('ana', 2, 1, { attacks: [arm(id)], sheet: { attacksPerAction: 2 } });
    for (const [fid, x, y] of foes) t.monster(monsterInit(monster('goblin')!, { id: fid, hp: 80 }), x, y);
    t.start([15, ...foes.map(() => 10)]);
    return t;
  }
  const cleave = (alsoId?: string) =>
    ({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'greatsword', effect: 'cleave', ...(alsoId ? { alsoId } : {}) }) as const;

  it('Cleave: one attack of the action, two creatures side by side, each its own roll, the dice alone', () => {
    const t = table('greatsword', [
      ['g', 3, 1],
      ['g2', 3, 2],
    ]);
    const r = t.do(cleave('g2'), [15, 3, 4, 15, 2, 2], ana);
    expect(t.types(r).filter((x) => x === 'attack.rolled').length).toBe(2);
    /* 2d6 (3, 4) and 2d6 (2, 2), no Strength. */
    expect(t.c('g').hp).toBe(73);
    expect(t.c('g2').hp).toBe(76);
    expect(t.c('ana').turn.attacksMade).toBe(1);
    expect(t.c('ana').usesSpent?.['wfx:cleave']).toBe(1);
  });

  it('Cleave needs a second creature next to the first; a refusal spends nothing', () => {
    const t = table('greatsword', [
      ['g', 3, 1],
      ['g2', 6, 1],
    ]);
    expect(t.refuse(cleave(), ana)).toBe('invalid');
    expect(t.refuse(cleave('g2'), ana)).toBe('invalid');
    expect(t.c('ana').usesSpent?.['wfx:cleave'] ?? 0).toBe(0);
  });

  it("Cleave with the player's own rolls: the second strike waits for the first to settle; calling off the first gives the use back", () => {
    const rolls = { saves: 'player', attacks: 'player', initiative: 'engine', checks: 'engine', spellDamage: 'engine' } as const;
    const settings = { settings: { reactionTimeoutSec: 30, players: { [ana.userId]: rolls } } };
    const t = table(
      'greatsword',
      [
        ['g', 3, 1],
        ['g2', 3, 2],
      ],
      settings,
    );
    t.do(cleave('g2'), [], ana);
    expect(t.w.scene.attackWait).toMatchObject({ targetId: 'g', stage: 'hit', next: { targetId: 'g2' } });
    t.do({ type: 'attack.cancel' }, [], ana);
    expect(t.w.scene.attackWait).toBeFalsy();
    expect(t.c('ana').usesSpent?.['wfx:cleave']).toBe(0);
    t.do(cleave('g2'), [], ana);
    /* The first misses: on to the second. */
    t.do({ type: 'attack.hit' }, [2], ana);
    expect(t.w.scene.attackWait).toMatchObject({ targetId: 'g2', stage: 'hit', how: 'cleave' });
    t.do({ type: 'attack.hit' }, [15], ana);
    t.do({ type: 'attack.damage' }, [3, 3], ana);
    expect(t.c('g2').hp).toBe(74);
    expect(t.w.scene.attackWait).toBeFalsy();
    expect(t.c('ana').turn.attacksMade).toBe(1);
  });

  it('Brace: a foe moving into reach takes the weapon damage, once; it lasts until the next turn starts', () => {
    const t = table('spear', [
      ['g', 5, 1],
      ['g2', 6, 2],
    ]);
    t.do({ type: 'weapon.effect', creatureId: 'ana', attackId: 'spear', effect: 'brace' }, [], ana);
    expect(t.c('ana').turn).toMatchObject({ bonusUsed: true, bracing: 'spear' });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    /* 1d6 4 + 3. */
    const r = t.do({ type: 'move', creatureId: 'g', path: [sq(4, 1), sq(3, 1)] }, [4]);
    expect(ev(r, 'brace.struck')).toMatchObject({ creatureId: 'ana', targetId: 'g' });
    expect(t.c('g').hp).toBe(73);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Another foe is struck too. */
    t.do({ type: 'move', creatureId: 'g2', path: [sq(5, 2), sq(4, 2), sq(3, 2)] }, [2]);
    expect(t.c('g2').hp).toBe(75);
    t.do({ type: 'turn.end', creatureId: 'g2' });
    expect(t.c('ana').turn.bracing).toBeUndefined();
  });
});

describe('attack notes (the book beside an attack)', () => {
  it('tells brands and weapon effects, not plain bonuses', () => {
    const club = weaponAttack(weapon('club')!, { abilities: ABIL, profBonus: 2, proficient: true });
    expect(attackNotes({ ...club, source: 'srd51:weapon:club' }).map((n) => n.name)).toEqual(['Thump']);
    const sword = {
      ...weaponAttack(weapon('shortsword')!, { abilities: ABIL, profBonus: 2, proficient: true }),
      source: 'srd51:weapon:shortsword#1',
    };
    const items = [{ id: 'srd51:weapon:shortsword#1', mod: { hit: 3, dmg: 3, brands: [{ id: 'holy-avenger' as const }] } }];
    const notes = attackNotes(sword, items);
    expect(notes.map((n) => n.name)).toEqual(['Holy Avenger', 'Flourish']);
    expect(notes[0]!.text).toMatch(/^\+2d10 radiant against fiends and undead/);
    /* A +3 alone is in its numbers: only the club's own effect is told; an attack with no weapon, nothing. */
    const plus3 = [{ id: 'srd51:weapon:club#1', mod: { hit: 3, dmg: 3 } }];
    expect(attackNotes({ ...club, source: 'srd51:weapon:club#1' }, plus3).map((n) => n.name)).toEqual(['Thump']);
    expect(attackNotes(club)).toEqual([]);
  });
});
