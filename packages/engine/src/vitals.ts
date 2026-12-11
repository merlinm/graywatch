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

export const VITALS_KEYS = ['hp', 'tempHp', 'conditions', 'death', 'slotsUsed'] as const;

/** No slots spent: one entry per spell level 0-9. */
export const freshSlots = (): number[] => Array(10).fill(0);

export function pickVitals(v: Vitals): Vitals {
  return { hp: v.hp, tempHp: v.tempHp, conditions: [...v.conditions], death: { ...v.death }, slotsUsed: [...(v.slotsUsed ?? freshSlots())] };
}

/**
 * Applies a vitals event to whoever owns the creature: a character's live
 * state or a monster in the scene. Pure bookkeeping: every value is in the event.
 */
export function applyLive(v: Vitals, e: LiveEvent): void {
  switch (e.type) {
    case 'damage.dealt':
      v.tempHp = e.tempHpAfter;
      v.hp = e.hpAfter;
      break;
    case 'hp.healed':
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
      break;
    }
    case 'slot.used': {
      const used = [...(v.slotsUsed ?? freshSlots())];
      used[e.level] = (used[e.level] ?? 0) + 1;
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
