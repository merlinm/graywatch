/*
 * What the talents ruleset adds to an attack that can be known before it is
 * rolled: the bonuses, the dice, and what the target's armour will do.
 * Shared by the server and the client's previews, like attackContext.
 */

import { isAlive, isHostile, withinFt } from '../grid';
import type { Attack, Board, Creature, CreatureEffect } from '../types';
import { clampSteps, pooled, stepDice } from './data';
import { DAZED_TO_HIT, HEXED, LADDER, MOST_WOUNDS, STORM_ARMOUR, TAG_STEPS } from './numbers';
import type { TalentMods, TalentTag, TalentAttack } from './types';
import { TALENT_USES } from './uses';

export const talentFx = (c: Pick<Creature, 'effects'>): (CreatureEffect & { mods: { talent: TalentMods } })[] =>
  c.effects.filter((fx) => fx.mods.talent) as (CreatureEffect & { mods: { talent: TalentMods } })[];
export const hasTalent = (c: Pick<Creature, 'talents'>, id: string) => !!c.talents?.taken.includes(id);
export const underCondition = (c: Pick<Creature, 'effects'>, k: TalentMods['condition']) => talentFx(c).some((fx) => fx.mods.talent.condition === k);
export const statMod = (c: Pick<Creature, 'abilities'>, a: keyof Creature['abilities']) => Math.floor((c.abilities[a] - 10) / 2);
const upright = (o: Creature) => isAlive(o) && !o.death.dead && o.hp > 0 && !o.ethereal;
const friends = (b: Board, x: Creature) => Object.values(b.creatures).filter((o) => o.id !== x.id && o.side === x.side && !isHostile(o, x) && upright(o));

/** What wounds and poison take off a creature's d20 rolls; an ally with Steady Hands near spares it one point of wounds. */
export function hurtRolls(b: Board | null, x: Creature): { wounds: number; poison: number } {
  let wounds = 0;
  let poison = 0;
  for (const fx of talentFx(x)) {
    if (fx.mods.talent.condition === 'wound') wounds += fx.mods.talent.doses ?? 1;
    if (fx.mods.talent.condition === 'poisoned') poison += fx.mods.talent.doses ?? 1;
  }
  wounds = Math.min(MOST_WOUNDS, wounds);
  if (wounds && b && (hasTalent(x, 'mending/steady-hands') || friends(b, x).some((o) => hasTalent(o, 'mending/steady-hands') && withinFt(o, x, 10))))
    wounds -= 1;
  return { wounds, poison: Math.min(5 - wounds, poison) };
}

/** An ally with a polearm or a shield, next to it: what Formation asks for. */
export const inFormation = (b: Board, x: Creature) =>
  friends(b, x).some((o) => (o.talents?.grip === 'shield' || !!o.talents?.wields.includes('polearms')) && withinFt(o, x, 5));

/** Which tag's mark a creature already carries, for Chain Reaction. */
const MARK: Partial<Record<NonNullable<TalentMods['condition']>, TalentTag>> = { burning: 'fire', chilled: 'cold', jolted: 'storm' };

export interface TalentRoll {
  attack: Attack;
  notes: { name: string; value: number }[];
  disadvantage: string[];
}

/** A melee weapon swung with both hands on it. */
export const bothHands = (a: Creature, attack: Attack) => attack.kind === 'melee' && a.talents?.grip === 'both' && !attack.talent?.magic;

export function talentRoll(b: Board, a: Creature, t: Creature, attack: Attack): TalentRoll {
  if (!a.talents && !t.talents && !attack.talent) return { attack, notes: [], disadvantage: [] };
  const how: TalentAttack = attack.talent ?? { tree: null };
  const notes: TalentRoll['notes'] = [];
  const note = (name: string, value: number) => {
    if (value) notes.push({ name, value });
  };
  const spent: [string, string][] = [];
  const onHit: [string, string][] = [];
  const dis: string[] = [];
  const spellish = !!how.magic;
  const mine = talentFx(a);
  const theirs = talentFx(t);

  /* ---- to hit ---- */
  const helped: number[] = [];
  let more = 0;
  const urged: number[] = [];
  let step = how.step ?? 0;
  for (const fx of mine) {
    const m = fx.mods.talent;
    if (m.toHit && (!m.vs || fx.caster.id === t.id)) {
      note(fx.name, m.toHit);
      if (m.once) spent.push([a.id, fx.id]);
    }
    if (m.wasted) {
      note(fx.name, -100);
      spent.push([a.id, fx.id]);
    }
    if (m.more) {
      if (m.more > 0 && m.once) urged.push(m.more);
      else more += m.more;
      if (m.once) onHit.push([a.id, fx.id]);
    }
    if (m.step) step += m.step;
    if (m.spellStep && spellish) step += m.spellStep;
    if (m.short && !withinFt(a, t, 5)) dis.push("can't see that far");
  }
  let dazed = false;
  let less = 0;
  for (const fx of theirs) {
    const m = fx.mods.talent;
    const own = m.others && fx.caster.id === a.id;
    if (m.condition === 'dazed') dazed = true;
    else if (m.hitMe && !own) {
      if (m.hitMe > 0) helped.push(m.hitMe);
      else note(fx.name, m.hitMe);
      if (m.once) spent.push([t.id, fx.id]);
    }
    if (m.hurt && !own) {
      urged.push(m.hurt);
      if (m.once) onHit.push([t.id, fx.id]);
    }
    if (m.blow) {
      step -= bothHands(a, attack) ? m.blow.both : m.blow.steps;
      if (m.once) onHit.push([t.id, fx.id]);
    }
    if (m.less) {
      less = Math.max(less, m.less);
      if (m.once) onHit.push([t.id, fx.id]);
    }
  }
  more += pooled(urged);
  if (dazed) note('Dazed', DAZED_TO_HIT);
  note('Help from allies', pooled(helped));
  if (hasTalent(a, 'swords/answering-steel') && mine.some((fx) => fx.mods.talent.missed && fx.caster.id === t.id)) note('Answering Steel', 2);
  const { wounds, poison } = hurtRolls(b, a);
  note('Wounds', -wounds);
  note('Poison', -poison);
  if (spellish && underCondition(a, 'hexed')) note('Hexed', HEXED);
  /* The Burden penalty lifted for a spell. */
  const ease = spellish ? Math.max(0, ...mine.map((fx) => fx.mods.talent.ease ?? 0)) : 0;
  if (ease) note('Loose Straps', Math.min(ease, a.talents?.penalty ?? 0));

  /* ---- the company the target keeps ---- */
  if (t.talents) {
    const near = friends(b, t);
    if (near.some((o) => talentFx(o).some((fx) => fx.mods.talent.aura && withinFt(o, t, fx.mods.talent.aura.ft)))) note('Close Up', -1);
    if (near.some((o) => o.talents?.grip === 'shield' && hasTalent(o, 'grip/master-stance') && withinFt(o, t, 5))) note('Shared shield', -1);
    if (hasTalent(t, 'polearms/formation') && inFormation(b, t)) note('Formation', -1);
  }

  /* ---- damage ---- */
  if (hasTalent(a, 'polearms/formation') && how.tree === 'polearms' && inFormation(b, a)) more += 1;
  if (attack.kind === 'ranged' && how.tree === 'ranged' && hasTalent(a, 'ranged/lone-target') && !friends(b, t).some((o) => withinFt(o, t, 5)))
    more += Math.max(0, statMod(a, 'wis'));
  const use = how.id ? TALENT_USES[how.id] : undefined;
  if (use && use !== 'passive') {
    if (use.painful && a.hp < a.maxHp / 2) more += Math.max(0, statMod(a, 'con'));
    if (
      use.stepIf &&
      (use.stepIf.when === 'dazed'
        ? dazed
        : use.stepIf.when === 'swung'
          ? mine.some((fx) => fx.mods.talent.swung && fx.caster.id === t.id)
          : friends(b, t).length >= 0 &&
            Object.values(b.creatures).some(
              (o) =>
                o.id !== a.id &&
                upright(o) &&
                !isHostile(o, a) &&
                o.side === a.side &&
                withinFt(o, t, 5) &&
                (o.talents?.grip === 'shield' || !!o.talents?.wields.includes('polearms')),
            ))
    )
      step += use.stepIf.step;
  }
  /* A tag: the talent's own, or one its weapon carries. */
  const lent = mine.find((fx) => fx.mods.talent.tag);
  const tag = how.tag ?? (spellish ? undefined : lent?.mods.talent.tag);
  const level = how.tag ? (how.level ?? 1) : (lent?.mods.talent.level ?? 1);
  const worn = t.talents?.armour ?? null;
  let armourSteps = how.armour && (how.only !== 'medium-heavy' || (worn && worn.weight !== 'light')) ? how.armour : 0;
  if (tag === 'fire') step += !worn || worn.weight === 'light' ? TAG_STEPS.fire[level]! : 1;
  if (tag === 'cold') step += TAG_STEPS.cold[level]!;
  if (tag === 'radiant' && (t.creatureType === 'undead' || t.creatureType === 'fiend')) step += TAG_STEPS.radiant[level]!;
  if (tag === 'storm' && worn?.metal) armourSteps += STORM_ARMOUR;
  if (tag && how.tree === 'elements' && hasTalent(a, 'elements/chain-reaction') && theirs.some((fx) => (MARK[fx.mods.talent.condition!] ?? tag) !== tag))
    more += Math.max(0, statMod(a, 'int'));

  /* ---- the target's armour ---- */
  let air: string | null = null;
  let twice = false;
  let plus = 0;
  for (const fx of theirs) {
    const m = fx.mods.talent;
    armourSteps += m.armour ?? 0;
    if (m.air && !worn) air = m.air;
    if (m.twice) twice = true;
    plus = Math.max(plus, m.plus ?? 0);
  }
  if (worn && hasTalent(t, 'endurance/too-stubborn') && t.hp < t.maxHp / 2) armourSteps += 1;
  armourSteps = clampSteps(armourSteps);
  const base = worn?.dice ?? air;
  const armour = base ? stepDice(base, armourSteps) : armourSteps > 0 ? LADDER[armourSteps - 1]! : null;

  const toHit = notes.reduce((n, x) => n + x.value, 0);
  return {
    notes,
    disadvantage: dis,
    attack: {
      ...attack,
      toHit: attack.toHit + toHit,
      damage: attack.damage.map((d, k) => (k === 0 ? { ...d, dice: stepDice(d.dice, clampSteps(step)), bonus: d.bonus + more } : d)),
      talent: {
        ...how,
        ...(tag ? { tag, level } : {}),
        soak: { ...(armour ? { armour } : {}), ...(twice ? { twice } : {}), ...(plus ? { plus } : {}), ...(less ? { less } : {}) },
        spent,
        onHit,
      },
    },
  };
}

/** A creature's own bonus to saves from talents, wounds and those near it (Presence). A save ignores poison. */
export function talentSaves(
  near: { talents?: Creature['talents']; ft: number }[],
  x: Pick<Creature, 'effects' | 'talents'>,
): { bonus: number; spent: string[] } {
  let bonus = 0;
  let wounds = 0;
  const spent: string[] = [];
  for (const fx of talentFx(x)) {
    const m = fx.mods.talent;
    if (m.saves) {
      bonus += m.saves;
      if (m.once) spent.push(fx.id);
    }
    if (m.condition === 'wound') wounds += m.doses ?? 1;
  }
  wounds = Math.min(MOST_WOUNDS, wounds);
  if (wounds && [{ talents: x.talents, ft: 0 }, ...near].some((o) => o.ft <= 10 && o.talents?.taken.includes('mending/steady-hands'))) wounds -= 1;
  if ([{ talents: x.talents, ft: 0 }, ...near].some((o) => o.ft <= 10 && o.talents?.taken.includes('command/presence'))) bonus += 1;
  return { bonus: bonus - wounds, spent };
}
