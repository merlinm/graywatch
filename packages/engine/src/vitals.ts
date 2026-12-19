import type { DeathState, LiveEvent, TurnBudget, Vitals } from './types';

export const freshTurn = (): TurnBudget => ({
  actionUsed: false,
  bonusUsed: false,
  reactionUsed: false,
  movementUsedFt: 0,
  attacksMade: 0,
  dashed: false,
  disengaged: false,
  dodging: false,
});

export const freshDeath = (): DeathState => ({ successes: 0, failures: 0, stable: false, dead: false });

/** What effects add to the hit point maximum (Aid): the largest, as they do not add up. */
export const effectMaxHp = (effects: readonly { mods: { maxHp?: number } }[] | undefined): number =>
  Math.max(0, ...(effects ?? []).map((fx) => fx.mods.maxHp ?? 0));

export const VITALS_KEYS = ['hp', 'tempHp', 'conditions', 'death', 'slotsUsed', 'effects', 'concentration', 'maxHpBonus'] as const;

/** No slots spent: one entry per spell level 0-9. */
export const freshSlots = (): number[] => Array(10).fill(0);

export function pickVitals(v: Vitals): Vitals {
  return {
    hp: v.hp,
    tempHp: v.tempHp,
    conditions: [...v.conditions],
    death: { ...v.death },
    slotsUsed: [...(v.slotsUsed ?? freshSlots())],
    effects: structuredClone(v.effects ?? []),
    concentration: structuredClone(v.concentration ?? null),
    maxHpBonus: v.maxHpBonus ?? 0,
    usesSpent: { ...(v.usesSpent ?? {}) },
    form: structuredClone(v.form ?? null),
  };
}

/**
 * Applies a vitals event to whoever owns the creature: a character's live
 * state or a monster in the scene. Pure bookkeeping: every value is in the event.
 */
export function applyLive(v: Vitals, e: LiveEvent): void {
  switch (e.type) {
    case 'damage.dealt':
      v.tempHp = e.tempHpAfter;
      if (e.form && v.form) v.form.hp = e.hpAfter;
      else v.hp = e.hpAfter;
      break;
    case 'tempHp.gained':
      v.tempHp = e.after;
      break;
    case 'hp.paid':
      if (e.form && v.form) v.form.hp = e.hpAfter;
      else v.hp = e.hpAfter;
      break;
    case 'hp.healed':
      if (e.form && v.form) {
        v.form.hp = e.hpAfter;
        break;
      }
      v.hp = e.hpAfter;
      if (e.hpBefore === 0 && e.hpAfter > 0) v.death = freshDeath();
      break;
    case 'condition.added':
      if (!v.conditions.includes(e.condition)) v.conditions = [...v.conditions, e.condition];
      break;
    case 'condition.removed':
      v.conditions = v.conditions.filter((k) => k !== e.condition);
      break;
    case 'creature.downed':
      if (e.dying) v.death = freshDeath();
      break;
    case 'death.save':
      v.death.successes = e.successes;
      v.death.failures = e.failures;
      v.death.stable = false;
      break;
    case 'death.outcome':
      if (e.outcome === 'stable') v.death.stable = true;
      else v.death.dead = true;
      break;
    case 'vitals.set': {
      const wasDown = v.hp === 0;
      const after = structuredClone(e.after);
      if (after.hp !== undefined) v.hp = after.hp;
      if (after.tempHp !== undefined) v.tempHp = after.tempHp;
      if (after.conditions !== undefined) v.conditions = after.conditions;
      if (after.death !== undefined) v.death = after.death;
      else if (wasDown && v.hp > 0) v.death = freshDeath();
      if (after.slotsUsed !== undefined) v.slotsUsed = after.slotsUsed;
      if (after.effects !== undefined) v.effects = after.effects;
      if (after.concentration !== undefined) v.concentration = after.concentration;
      if (after.maxHpBonus !== undefined) v.maxHpBonus = after.maxHpBonus;
      if (after.usesSpent !== undefined) v.usesSpent = after.usesSpent;
      if (after.form !== undefined) v.form = after.form;
      break;
    }
    case 'effect.gained':
      v.effects = [...(v.effects ?? []).filter((x) => x.id !== e.effect.id), structuredClone(e.effect)];
      break;
    case 'uses.spent':
      v.usesSpent = { ...(v.usesSpent ?? {}), [e.featureId]: e.used };
      break;
    case 'pet.set': {
      const pets = { ...(v.pets ?? {}) };
      if (e.pet) pets[e.key] = structuredClone(e.pet);
      else delete pets[e.key];
      v.pets = pets;
      break;
    }
    case 'form.taken':
      v.form = structuredClone(e.form);
      break;
    case 'form.left':
      v.form = null;
      break;
    case 'effect.lost':
      v.effects = (v.effects ?? []).filter((x) => x.id !== e.effectId);
      break;
    case 'concentration.started':
      v.concentration = structuredClone(e.concentration);
      break;
    case 'concentration.changed':
      if (v.concentration) v.concentration.targets = structuredClone(e.targets);
      break;
    case 'concentration.ended':
      v.concentration = null;
      break;
    case 'slot.used': {
      const used = [...(v.slotsUsed ?? freshSlots())];
      used[e.level] = (used[e.level] ?? 0) + (e.n ?? 1);
      v.slotsUsed = used;
      break;
    }
    default: {
      const never: never = e;
      throw new Error(`unknown vitals event ${(never as LiveEvent).type}`);
    }
  }
}

export function liveTarget(e: LiveEvent): string {
  return 'targetId' in e ? e.targetId : e.creatureId;
}
