/* Weapon effects: special uses a weapon class gives (Overdraw, for bows), once per character between short rests. */

import { describe, expect, it } from 'vitest';
import { decideCharacter, monster, monsterInit, scriptedRng, weapon, weaponAttack, weaponEffectsOf, type Attack } from '../src';
import { ev, player, Table } from './helpers';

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
    expect(weaponEffectsOf('srd51:weapon:longsword')).toEqual([]);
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
