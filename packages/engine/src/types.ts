import type { D20Roll } from './dice';

export const ENGINE_VERSION = '0.3.0';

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

export const CONDITIONS: readonly Condition[] = [
  'blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'invisible',
  'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious',
];

export interface Cell {
  x: number;
  y: number;
}

/**
 * Grid map: one terrain code per 1 ft cell, row-major (index = y * width + x).
 * See TERRAIN in grid.ts for the codes. Maps are immutable versions: editing
 * a map in the library makes a new version, so a scene's map never changes.
 */
export interface GridMap {
  id: string;
  /** Feet. */
  width: number;
  height: number;
  terrain: string;
}

/** What a scene records about its map; the terrain itself is loaded by id. */
export interface MapRef {
  id: string;
  width: number;
  height: number;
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

/* ------------------------------------------------------------------ */
/* Creatures. A creature's body is its stats plus its vitals. Monsters */
/* belong to the scene they were placed in; a character's body comes   */
/* from the character itself (sheet + live vitals) and is never copied. */
/* ------------------------------------------------------------------ */

export interface CreatureStats {
  name: string;
  /** Base diameter in feet: 5 Small/Medium, 10 Large, 15 Huge, 20 Gargantuan (SIZE_FT). */
  sizeFt: number;
  ac: number;
  maxHp: number;
  speedFt: number;
  abilities: Record<Ability, number>;
  profBonus: number;
  saveProfs: Ability[];
  initiativeBonus: number;
  /** Attacks per Attack action (Extra Attack, simple Multiattack). */
  attacksPerAction: number;
  attacks: Attack[];
  resist: DamageType[];
  immune: DamageType[];
  vulnerable: DamageType[];
  conditionImmune: Condition[];
}

/** What changes as a creature is hurt, healed and afflicted. */
export interface Vitals {
  hp: number;
  tempHp: number;
  conditions: Condition[];
  death: DeathState;
}

/** A monster or NPC. Owned by the scene; no life outside it. */
export interface Monster extends CreatureStats, Vitals {
  id: string;
  /** Content id it was built from, e.g. srd51:monster:goblin. */
  sourceRef: string | null;
  /** User who controls it; null means the GM. */
  controller: string | null;
}

export type MonsterInit = CreatureStats & {
  id: string;
  sourceRef: string | null;
  controller?: string | null;
  hp?: number;
  tempHp?: number;
  conditions?: Condition[];
};

/** Where something stands on the scene's map: the centre of its base, in whole feet. The id is the creature's id. */
export interface Token {
  id: string;
  kind: 'character' | 'monster';
  pos: Cell;
  side: Side;
  hidden: boolean;
}

/* ------------------------------------------------------------------ */
/* The scene: a map and everything on it. Combat is a mode of the      */
/* scene, not a container: starting it rolls initiative and switches   */
/* on strict turn order; ending it switches that off again.            */
/* ------------------------------------------------------------------ */

export interface CombatState {
  round: number;
  /** Index into `order` of the creature whose turn it is. */
  turnIndex: number;
  order: string[];
  initiative: Record<string, number>;
  turns: Record<string, TurnBudget>;
  /** Surprised creatures lose their first turn and cannot react until it has passed. */
  surprised: string[];
}

export type ReactionKind = 'opportunity-attack';
export const REACTION_KINDS: readonly ReactionKind[] = ['opportunity-attack'];
export type StandingOrder = 'ask' | 'always' | 'never';

export interface ReactionAnswer {
  take: boolean;
  attackId: string | null;
  by: 'controller' | 'gm' | 'order' | 'timeout';
}

/**
 * A reaction window. The triggering action stops where the trigger happens
 * (a provoking move halts in the square the mover is leaving) and waits for
 * every reactor to answer: in person, by standing order, or by timeout.
 */
export interface PendingReaction {
  id: string;
  kind: ReactionKind;
  moverId: string;
  /** The rest of the interrupted move, continued once the reactions resolve. */
  remaining: Cell[];
  reactors: string[];
  /** Everyone already asked during this move; they are not asked again for it. */
  asked: string[];
  answers: Record<string, ReactionAnswer>;
  /** Epoch ms after which anyone may close the window (unanswered = declined); null = no timeout. */
  deadline: number | null;
}

/** The parts of a scene an undo puts back. A null token or monster means "did not exist". */
export interface ScenePatch {
  tokens: Record<string, Token | null>;
  monsters: Record<string, Monster | null>;
  tokenOrder?: string[];
  combat?: CombatState | null;
  pending?: PendingReaction | null;
}

export interface UndoEntry {
  label: string;
  restore: ScenePatch;
  /** Character vitals before the action, written back to each character on undo. */
  characters: Record<string, Vitals>;
}

export interface SceneSettings {
  /** Seconds a reaction prompt waits before it may be closed as declined; null = wait for an answer. */
  reactionTimeoutSec: number | null;
  /** Standing order for monster reactions; 'ask' prompts the GM. */
  monsterReactions: StandingOrder;
}

export interface SceneState {
  id: string;
  campaignId: string | null;
  name: string;
  status: 'new' | 'open';
  map: MapRef;
  /** Locked: only the GM moves tokens outside combat. */
  locked: boolean;
  mode: 'free' | 'combat';
  tokens: Record<string, Token>;
  /** Token ids in the order they were placed (deterministic iteration; JSONB reorders object keys). */
  tokenOrder: string[];
  monsters: Record<string, Monster>;
  combat: CombatState | null;
  pending: PendingReaction | null;
  /** Actions that can be undone, newest last. Cleared when a turn starts and when combat starts or ends. */
  undo: UndoEntry[];
  settings: SceneSettings;
  /** Number of events applied; equals the last event seq in the store. */
  version: number;
}

/**
 * What the rules see: a token joined with its monster or character, plus its
 * turn state if it is in combat. Built on demand, never stored.
 */
export interface Creature extends CreatureStats, Vitals {
  id: string;
  kind: 'character' | 'monster';
  side: Side;
  controller: string | null;
  pos: Cell;
  hidden: boolean;
  inCombat: boolean;
  initiative: number | null;
  surprised: boolean;
  turn: TurnBudget;
}

/** A map and the creatures on it: everything grid and rules functions need. */
export interface Board {
  map: GridMap;
  creatures: Record<string, Creature>;
}

/* ------------------------------------------------------------------ */
/* Intents: what a client asks for. The engine decides what happens.  */
/* ------------------------------------------------------------------ */

/** Everything the GM can set directly. Each group is written to the stream that owns it. */
export interface GmSetFields {
  // vitals: the character's stream for a character, the scene for a monster
  hp?: number;
  tempHp?: number;
  conditions?: Condition[];
  // token
  pos?: Cell;
  hidden?: boolean;
  side?: Side;
  // monster stats (a character's come from its sheet)
  name?: string;
  ac?: number;
  maxHp?: number;
  speedFt?: number;
  // combat
  initiative?: number;
  movementUsedFt?: number;
  actionUsed?: boolean;
  bonusUsed?: boolean;
  reactionUsed?: boolean;
}

export type SceneIntent =
  | { type: 'scene.create'; name: string; mapId: string }
  | { type: 'scene.lock'; locked: boolean }
  | { type: 'token.place'; pos: Cell; monster?: MonsterInit; characterId?: string; side?: Side; hidden?: boolean; joinCombat?: boolean }
  | { type: 'token.remove'; tokenId: string }
  | { type: 'combat.start'; participants?: string[]; surprised?: string[] }
  | { type: 'combat.join'; creatureId: string }
  | { type: 'combat.end' }
  | { type: 'move'; creatureId: string; path: Cell[] }
  | { type: 'stand'; creatureId: string }
  | { type: 'action'; creatureId: string; action: 'dash' | 'dodge' | 'disengage' }
  | { type: 'attack'; attackerId: string; targetId: string; attackId: string }
  | { type: 'reaction.respond'; reactionId: string; creatureId: string; take: boolean; attackId?: string }
  | { type: 'reaction.expire'; reactionId: string }
  | { type: 'turn.end'; creatureId: string }
  | { type: 'heal'; targetId: string; amount: number }
  | { type: 'gm.set'; targetId: string; set: GmSetFields; reason?: string }
  | { type: 'gm.turn'; creatureId: string }
  | { type: 'action.undo' };

export type SceneIntentType = SceneIntent['type'];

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

/**
 * Events that change a creature's vitals. They are written to the stream
 * that owns the creature: the character's own stream for a character, the
 * scene's stream for a monster.
 */
export type LiveEvent =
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
  | { type: 'hp.healed'; targetId: string; amount: number; hpBefore: number; hpAfter: number }
  | { type: 'condition.added'; targetId: string; condition: Condition; sourceId: string | null }
  | { type: 'condition.removed'; targetId: string; condition: Condition }
  | { type: 'creature.downed'; creatureId: string; dying: boolean }
  | {
      type: 'death.save';
      creatureId: string;
      cause: 'roll' | 'damage';
      roll: D20Roll | null;
      successes: number;
      failures: number;
    }
  | { type: 'death.outcome'; creatureId: string; outcome: 'stable' | 'dead' | 'massive-damage' }
  | { type: 'vitals.set'; targetId: string; before: Partial<Vitals>; after: Partial<Vitals>; cause: 'gm' | 'undo'; reason: string | null };

export const LIVE_EVENT_TYPES: readonly LiveEvent['type'][] = [
  'damage.dealt', 'hp.healed', 'condition.added', 'condition.removed', 'creature.downed', 'death.save', 'death.outcome', 'vitals.set',
];

export interface InitiativeRoll {
  creatureId: string;
  roll: D20Roll;
  bonus: number;
  total: number;
  tiebreak: number;
}

export type TokenFields = Partial<Pick<Token, 'pos' | 'hidden' | 'side'>>;
export type MonsterFields = Partial<Pick<Monster, 'name' | 'ac' | 'maxHp' | 'speedFt'>>;
export interface CombatFields {
  initiative?: number;
  turn?: Partial<Pick<TurnBudget, 'movementUsedFt' | 'actionUsed' | 'bonusUsed' | 'reactionUsed'>>;
}

export type SceneEvent =
  | { type: 'scene.created'; id: string; campaignId: string | null; name: string; map: MapRef; settings: SceneSettings }
  | { type: 'scene.locked'; locked: boolean }
  | { type: 'token.placed'; token: Token; monster: Monster | null }
  | { type: 'token.removed'; tokenId: string; combat: { order: string[]; turnIndex: number } | null }
  | { type: 'combat.started'; rolls: InitiativeRoll[]; order: string[]; surprised: string[] }
  | ({ type: 'combat.joined'; order: string[]; turnIndex: number } & InitiativeRoll)
  | { type: 'combat.ended' }
  | { type: 'turn.started'; creatureId: string; round: number; turnIndex: number }
  | { type: 'surprise.ended'; creatureId: string }
  | { type: 'moved'; creatureId: string; from: Cell; path: Cell[]; costFt: number }
  | { type: 'move.stopped'; creatureId: string; reason: string }
  | { type: 'stood'; creatureId: string; costFt: number }
  | { type: 'action.taken'; creatureId: string; action: 'dash' | 'dodge' | 'disengage' }
  | {
      type: 'attack.rolled';
      attackerId: string;
      targetId: string;
      attackId: string;
      /** true: made as a reaction (opportunity attack), using the reaction instead of the action. */
      reaction: boolean;
      roll: D20Roll;
      toHit: number;
      total: number;
      targetAc: number;
      outcome: 'hit' | 'crit' | 'miss';
      advantage: string[];
      disadvantage: string[];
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
  | { type: 'reaction.pending'; reaction: PendingReaction }
  | { type: 'reaction.answered'; reactionId: string; creatureId: string; answer: ReactionAnswer }
  | { type: 'reaction.resolved'; reactionId: string }
  | { type: 'token.set'; targetId: string; before: TokenFields; after: TokenFields; reason: string | null }
  | { type: 'monster.set'; targetId: string; before: MonsterFields; after: MonsterFields; reason: string | null }
  | { type: 'combat.set'; targetId: string; before: CombatFields; after: CombatFields; order: string[]; turnIndex: number; reason: string | null }
  | { type: 'action.checkpoint'; entry: UndoEntry }
  | { type: 'action.undone'; label: string; restore: ScenePatch };

/** Everything that can appear in a scene's stream: scene events, plus vitals events for its monsters. */
export type SceneLogEvent = SceneEvent | LiveEvent;

export interface Actor {
  userId: string;
  role: 'gm' | 'player';
}

export type RuleErrorCode =
  | 'forbidden'
  | 'invalid'
  | 'wrong_status'
  | 'not_your_turn'
  | 'wrong_mode'
  | 'locked'
  | 'reaction_pending'
  | 'unknown_creature'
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
