import type { D20Roll } from './dice';

export const ENGINE_VERSION = '0.1.0';

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export type DamageType =
  | 'acid' | 'bludgeoning' | 'cold' | 'fire' | 'force' | 'lightning' | 'necrotic'
  | 'piercing' | 'poison' | 'psychic' | 'radiant' | 'slashing' | 'thunder';

export type Condition =
  | 'blinded' | 'charmed' | 'deafened' | 'frightened' | 'grappled' | 'incapacitated'
  | 'invisible' | 'paralyzed' | 'petrified' | 'poisoned' | 'prone' | 'restrained'
  | 'stunned' | 'unconscious';

/** Conditions that include "incapacitated": no actions or reactions. */
export const INCAPACITATING: readonly Condition[] = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

export interface Cell {
  x: number;
  y: number;
}

/**
 * Simplified grid map. `terrain` holds one character per cell, row-major
 * (index = y * width + x). See TERRAIN in grid.ts for the codes.
 */
export interface GridMap {
  width: number;
  height: number;
  terrain: string;
  /** '5e': every square costs 5 ft. 'alternating': the optional 5/10/5 diagonal rule. */
  diagonal: '5e' | 'alternating';
}

export interface DamagePart {
  dice: string;
  bonus: number;
  type: DamageType;
}

export interface SaveRider {
  save: { ability: Ability; dc: number };
  condition: Condition;
}

export interface Attack {
  id: string;
  name: string;
  kind: 'melee' | 'ranged';
  toHit: number;
  /** Melee reach in feet (default 5). */
  reachFt?: number;
  /** Ranged: [normal, long] in feet. */
  rangeFt?: [number, number];
  damage: DamagePart[];
  onHit?: SaveRider;
}

export type Side = 'party' | 'foe' | 'neutral';

export interface TurnBudget {
  actionUsed: boolean;
  bonusUsed: boolean;
  reactionUsed: boolean;
  movementUsedFt: number;
  attacksMade: number;
  dashed: boolean;
  disengaged: boolean;
  dodging: boolean;
}

export interface DeathState {
  successes: number;
  failures: number;
  stable: boolean;
  dead: boolean;
}

export interface Combatant {
  id: string;
  name: string;
  kind: 'character' | 'monster';
  /** Content id (e.g. srd51:monster:goblin) or character id this was built from. */
  sourceRef: string | null;
  side: Side;
  /** User who controls this combatant; null means GM-controlled. */
  controller: string | null;
  pos: Cell;
  /** Footprint in squares per side: 1 = Medium/Small, 2 = Large, 3 = Huge, 4 = Gargantuan. */
  size: number;
  ac: number;
  hp: number;
  maxHp: number;
  tempHp: number;
  speedFt: number;
  abilities: Record<Ability, number>;
  profBonus: number;
  saveProfs: Ability[];
  initiativeBonus: number;
  initiative: number | null;
  /** Attacks per Attack action (Extra Attack, simple Multiattack). */
  attacksPerAction: number;
  attacks: Attack[];
  resist: DamageType[];
  immune: DamageType[];
  vulnerable: DamageType[];
  conditionImmune: Condition[];
  conditions: Condition[];
  hidden: boolean;
  turn: TurnBudget;
  death: DeathState;
}

export type EncounterStatus = 'new' | 'setup' | 'active' | 'ended';

export interface EncounterState {
  id: string;
  name: string;
  status: EncounterStatus;
  round: number;
  /** Index into `order` of the combatant whose turn it is. */
  turnIndex: number;
  order: string[];
  combatants: Record<string, Combatant>;
  map: GridMap;
  /** Number of events applied; equals the last event seq in the store. */
  version: number;
}

/* ------------------------------------------------------------------ */
/* Intents: what a client asks for. The engine decides what happens.  */
/* ------------------------------------------------------------------ */

export type CombatantInit = Omit<Combatant, 'turn' | 'death' | 'initiative' | 'tempHp' | 'conditions' | 'hidden'> &
  Partial<Pick<Combatant, 'tempHp' | 'conditions' | 'hidden'>>;

export type OverrideFields = Partial<
  Pick<Combatant, 'name' | 'hp' | 'maxHp' | 'tempHp' | 'ac' | 'pos' | 'conditions' | 'speedFt' | 'hidden' | 'controller' | 'side'>
>;

export type Intent =
  | { type: 'encounter.create'; name: string; map: GridMap }
  | { type: 'combatant.add'; combatant: CombatantInit }
  | { type: 'combatant.remove'; combatantId: string }
  | { type: 'encounter.start' }
  | { type: 'encounter.end' }
  | { type: 'move'; combatantId: string; path: Cell[] }
  | { type: 'stand'; combatantId: string }
  | { type: 'action'; combatantId: string; action: 'dash' | 'dodge' | 'disengage' }
  | { type: 'attack'; attackerId: string; targetId: string; attackId: string }
  | { type: 'turn.end'; combatantId: string }
  | { type: 'heal'; targetId: string; amount: number }
  | { type: 'gm.override'; combatantId: string; set: OverrideFields; reason?: string };

export type IntentType = Intent['type'];

/* ------------------------------------------------------------------ */
/* Events: facts. Every random result and derived value is recorded   */
/* so applying events never consults rules or randomness.             */
/* ------------------------------------------------------------------ */

export interface DamageRecord {
  type: DamageType;
  dice: string;
  rolls: number[];
  bonus: number;
  /** Before resistance etc. */
  raw: number;
  applied: number;
  modifier: 'none' | 'resisted' | 'immune' | 'vulnerable';
}

export type GameEvent =
  | { type: 'encounter.created'; id: string; name: string; map: GridMap }
  | { type: 'combatant.added'; combatant: Combatant; order: string[]; turnIndex: number }
  | { type: 'combatant.removed'; combatantId: string; order: string[]; turnIndex: number }
  | {
      type: 'initiative.rolled';
      rolls: { combatantId: string; roll: D20Roll; bonus: number; total: number; tiebreak: number }[];
      order: string[];
    }
  | { type: 'encounter.started' }
  | { type: 'encounter.ended' }
  | { type: 'turn.started'; combatantId: string; round: number; turnIndex: number }
  | { type: 'moved'; combatantId: string; from: Cell; path: Cell[]; costFt: number; provokedBy: string[] }
  | { type: 'stood'; combatantId: string; costFt: number }
  | { type: 'action.taken'; combatantId: string; action: 'dash' | 'dodge' | 'disengage' }
  | {
      type: 'attack.rolled';
      attackerId: string;
      targetId: string;
      attackId: string;
      roll: D20Roll;
      toHit: number;
      total: number;
      targetAc: number;
      outcome: 'hit' | 'crit' | 'miss';
      advantage: string[];
      disadvantage: string[];
    }
  | {
      type: 'damage.dealt';
      sourceId: string | null;
      targetId: string;
      crit: boolean;
      parts: DamageRecord[];
      total: number;
      tempHpBefore: number;
      tempHpAfter: number;
      hpBefore: number;
      hpAfter: number;
    }
  | {
      type: 'save.rolled';
      targetId: string;
      ability: Ability;
      dc: number;
      roll: D20Roll | null;
      bonus: number;
      total: number;
      success: boolean;
      autoFail: boolean;
    }
  | { type: 'condition.added'; targetId: string; condition: Condition; sourceId: string | null }
  | { type: 'condition.removed'; targetId: string; condition: Condition }
  | { type: 'combatant.downed'; combatantId: string; dying: boolean }
  | {
      type: 'death.save';
      combatantId: string;
      cause: 'roll' | 'damage';
      roll: D20Roll | null;
      successes: number;
      failures: number;
    }
  | { type: 'death.outcome'; combatantId: string; outcome: 'stable' | 'dead' | 'massive-damage' }
  | { type: 'hp.healed'; targetId: string; amount: number; hpBefore: number; hpAfter: number }
  | { type: 'gm.override'; combatantId: string; before: OverrideFields; after: OverrideFields; reason: string | null };

export type EventType = GameEvent['type'];

export interface Actor {
  userId: string;
  role: 'gm' | 'player';
}

export type RuleErrorCode =
  | 'forbidden'
  | 'invalid'
  | 'wrong_status'
  | 'not_your_turn'
  | 'unknown_combatant'
  | 'unknown_attack'
  | 'no_action'
  | 'no_attacks_left'
  | 'incapacitated'
  | 'target_dead'
  | 'out_of_reach'
  | 'out_of_range'
  | 'blocked'
  | 'occupied'
  | 'not_enough_movement'
  | 'cannot_move';

export class RuleError extends Error {
  constructor(public code: RuleErrorCode, message: string) {
    super(message);
  }
}
