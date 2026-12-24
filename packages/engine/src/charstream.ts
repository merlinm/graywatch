import { talentContent } from './talents/classes';
import { RECOVERY_KEY, recoveryOf } from './talents/combat';
import {
  baseItem,
  checkAbilities,
  cleanMod,
  CUSTOM_ITEM,
  DEFAULT_RULES,
  plainMod,
  withGear,
  deriveSheet,
  emptyBuild,
  freeFeatLevels,
  freeFeatPath,
  levelAt,
  maxClassLevel,
  readyWeapon,
  slotRoom,
  throwOnly,
  rollAbilityScores,
  SRD_CONTENT,
  withClasses,
  type AbilityRoll,
  type ClassDef,
  type CampaignRules,
  type CharacterBuild,
  type CharacterSheet,
  type FeatureData,
  type Wield,
  type Content,
  MAX_CLASSES,
} from './character';
import { deepEqual } from './equal';
import type { Rng } from './rng';
import { abilityMod } from './rules';
import {
  ABILITIES,
  CONDITIONS,
  DAMAGE_TYPES,
  LIVE_EVENT_TYPES,
  REACTION_KINDS,
  RuleError,
  type Condition,
  type DamageRecord,
  type DamageType,
  type ItemMod,
  type LiveEvent,
  type ReactionKind,
  type StandingOrder,
  type Vitals,
} from './types';
import { applyLive, effectMaxHp, freshDeath, freshSlots } from './vitals';

/** One class level taken: which class, and the HP it gave. Multiclassing adds levels of other classes. */
export interface CharacterLevel {
  classId: string;
  hp: number;
  /** 'max' at 1st level; later levels follow the campaign's hpPerLevel setting. */
  hpMethod: 'max' | 'rolled' | 'average' | 'entered';
}

/**
 * A character is its own event stream, owned by a user account. Choices are
 * edited freely as a draft; finalizing freezes the derived sheet into an event.
 * A character is in at most one campaign at a time, and on at most one scene.
 *
 * The character owns its live state: HP, conditions, death saves. Whatever
 * happens to it, in a fight or out of one, is an event on this stream. Scenes
 * never hold a copy; the engine reads the character directly.
 */
export interface CharacterState {
  id: string;
  ownerId: string;
  status: 'new' | 'draft' | 'active' | 'retired';
  build: CharacterBuild;
  rolled: AbilityRoll | null;
  /** Frozen at finalize (and later at level-up). */
  sheet: CharacterSheet | null;
  campaign: { id: string; status: 'pending' | 'approved' } | null;
  levels: CharacterLevel[];
  /** Levels the GM has granted in the current campaign and the player has not yet taken (milestone levelling). */
  levelsGranted: number;
  /** Current vitals plus resources that refresh on rests. Starts at finalize. */
  live: LiveState | null;
  /** The scene the character stands in, if any. */
  sceneId: string | null;
  /** Standing orders that answer reaction prompts without asking; missing = ask. */
  reactionOrders: Partial<Record<ReactionKind, StandingOrder>>;
  /**
   * The character's picture, on its sheet and as its token on every map:
   * `p<n>` (one of the character's own pictures) or `builtin/<file>`.
   * Missing or null: none.
   */
  portrait?: string | null;
  /** The player's own notes, free text, kept with the character. */
  notes?: string;
  version: number;
}

/** A character's live state: vitals, plus what rests give back. */
export type LiveState = Vitals & {
  /** Hit dice left to spend. */
  hitDice: number;
  /** Uses spent of each feature with limited uses (Second Wind, Rage), by feature id; missing = none spent. */
  usesSpent?: Record<string, number>;
  /** Has inspiration, from the GM, to spend for advantage. */
  inspiration?: boolean;
};

/**
 * A resource ticked off or back by hand: a spell slot level ("slot:3"), a
 * feature's uses ("feature:second-wind"), or hit dice ("hit-dice"). `used`
 * is how many are spent afterwards.
 */
export type ResourceKey = `slot:${number}` | `feature:${string}` | 'hit-dice';

export type CharacterIntent =
  | { type: 'character.create'; name: string }
  | { type: 'character.rollAbilities' }
  | { type: 'character.saveDraft'; build: CharacterBuild }
  | { type: 'character.finalize' }
  | { type: 'character.attach'; campaignId: string }
  | { type: 'character.approve' }
  | { type: 'character.detach'; reason?: string }
  /** The campaign's free feat levels, as its rules now read, onto the character: by the GM after a change, or by the owner. */
  | { type: 'character.syncCampaign' }
  | { type: 'character.setReactionOrders'; orders: Partial<Record<ReactionKind, StandingOrder>> }
  /** Take the next level: answers to that level's choices, and how to get its hit points. `classId`: another class to take it in (multiclassing); left out, the first class. */
  | {
      type: 'character.levelUp';
      choices: Record<string, string[]>;
      hp: LevelHp;
      classId?: string;
      /** Trade one pick of an earlier choice that allows it (an uploaded class's growing pick) for another, as this class gains the level. */
      swap?: { choice: string; from: string; to: string };
    }
  /** Change what can change after finalizing: description and what is worn. */
  | {
      type: 'character.edit';
      details?: Partial<CharacterBuild['details']>;
      equipped?: CharacterBuild['equipped'];
      /** The final adjustment to each score (replaces the old one; an empty object clears it). */
      adjust?: CharacterBuild['adjust'];
    }
  /** The talents ruleset: all the talents taken, as they are to be (points may be left over). */
  | { type: 'character.talents'; talents: string[] }
  /** GM: grant the next level (milestone levelling). */
  | { type: 'character.grantLevel' }
  /** Undo the last level taken: its hit points, hit die and choices go with it. */
  | { type: 'character.levelDown' }
  /**
   * Change what is carried after finalizing, by the owner or the GM: add
   * from the content (weapons, armor, gear), remove, or equip (wear armor,
   * carry the shield, have a weapon at hand) and unequip.
   */
  | { type: 'character.inventory'; op: 'add' | 'remove'; item: string; qty?: number }
  /** How many of an item there are now, 0 to 999,999 (0 takes it away): the purse's gold. */
  | { type: 'character.inventory'; op: 'set'; item: string; qty: number }
  | {
      type: 'character.inventory';
      op: 'equip';
      item: string;
      on: boolean;
      /** A weapon's set: a dagger readied to throw. */ as?: 'melee' | 'ranged' | 'thrown';
    }
  /** The sheet derived afresh from the build, as the rules now read: the server sends it when they change. */
  | { type: 'character.refresh' }
  /** Which readied weapons are in the hands: the melee ones, the ranged one, or none (unarmed). */
  | { type: 'character.inventory'; op: 'wield'; hand: Wield }
  /**
   * Make one of a weapon, armor or shield one of a kind (or change one that is): its own name, a bonus to hit and
   * damage or to AC, and brands. One taken from a stack stands alone (`base#n`); one made plain again goes back to it.
   */
  | { type: 'character.inventory'; op: 'adjust'; item: string; mod: ItemMod | null }
  /**
   * A new one-of-a-kind item, straight into the inventory: made from a plain weapon, armor or shield (its
   * numbers, with the adjustment's), or a custom item (`custom`: a name, notes, and no powers).
   */
  | { type: 'character.inventory'; op: 'custom'; item: string; mod: ItemMod }
  /** Whether the Attack action brings the off hand's strike along, with a weapon in each hand. */
  | { type: 'character.inventory'; op: 'dual'; on: boolean }
  /** Choose the spells prepared today (clerics, wizards), after finalizing. */
  | { type: 'character.prepare'; spells: string[] }
  /**
   * A class that knows its spells (bard, ranger, sorcerer, warlock) changes
   * them at any time: `choices` gives the picks of some of its spell choices
   * (a level's spells known, Magical Secrets, a Mystic Arcanum), each in full.
   * The GM keeps to the rules on when, if they wish.
   */
  | { type: 'character.chooseSpells'; choices: Record<string, string[]> }
  /**
   * Picks an ability score improvement or a feat again, at any time: `choices`
   * holds the choice at `path` and the picks under it (`<path>=<option>/...`).
   */
  | { type: 'character.rechoose'; path: string; choices: Record<string, string[]> }
  /** Hit points by hand, for the owner or the campaign's GM: whatever the engine did, they can put it right. */
  /**
   * `parts`, with damage: what it was, by type (a hit may mix them: 8
   * slashing and 4 fire); resistance, immunity and vulnerability apply to
   * each, and `amount` is then ignored. Without them, damage has no type.
   */
  | { type: 'character.hp'; op: HpOp; amount: number; parts?: { type: DamageType; amount: number }[] }
  /** Spell slots, feature uses and hit dice by hand: whatever the engine counted, they can tick them off or back. */
  | { type: 'character.resource'; resource: ResourceKey; used: number }
  /**
   * A short rest gives back short-rest features, and heals by the hit dice spent
   * (each die rolled + Constitution modifier); a long rest gives back hit points,
   * slots, every feature and half the hit dice.
   */
  | {
      type: 'character.rest';
      kind: 'short' | 'long';
      hitDice?: number;
      recover?: number[];
      /** The talents ruleset: Recoveries spent on wounds, one each (hitDice: on hit points). */ wounds?: number;
    }
  /** Inspiration given (by the GM, usually) or spent, by the owner or the GM. */
  | { type: 'character.inspiration'; on: boolean }
  /** A condition taken off by hand, away from the map (or anywhere): the owner or the GM. One an effect imposes goes with the effect. */
  | { type: 'character.condition.remove'; condition: Condition }
  /** An effect on the character ended by hand: the owner or the GM. */
  | { type: 'character.effect.end'; effectId: string }
  /** The player's notes, replaced whole: the owner only. */
  | { type: 'character.notes'; notes: string }
  /** The character's picture (`p<n>` or `builtin/<file>`), or null for none; by the owner or the campaign's GM. */
  | { type: 'character.portrait'; art: string | null }
  /** Fill a character just created from a backup file (see backupOf): its owner only, before anything else happens to it. */
  | { type: 'character.restore'; character: CharacterBackup }
  /**
   * Take a snapshot of one of the owner's own uploaded classes (its id is
   * home:<owner>:<key>) into the character, to build it in or level into it;
   * again later to move up to the class's newer version, the sheet following.
   */
  | { type: 'character.useClass'; classId: string };

/**
 * A character as a backup file holds it: everything but its campaign, its
 * place on a map, and spells others cast on it or it holds on others.
 */
export type CharacterBackup = Pick<CharacterState, 'status' | 'build' | 'rolled' | 'sheet' | 'levels' | 'live' | 'reactionOrders'> & {
  portrait?: string | null;
};

/**
 * damage: temporary hit points first, then hit points, with falling and
 * death saves as in play; heal: up to the maximum; temp: temporary hit points
 * become this; maxBonus: the maximum's bonus becomes this (Aid), current hit
 * points following a rise; set: current hit points become this.
 */
export type HpOp = 'damage' | 'heal' | 'temp' | 'maxBonus' | 'set';
export const HP_OPS: readonly HpOp[] = ['damage', 'heal', 'temp', 'maxBonus', 'set'];

/** A character's hit point maximum now: the sheet's plus any bonus. */
export const liveMaxHp = (s: Pick<CharacterState, 'sheet' | 'live'>): number =>
  (s.sheet?.maxHp ?? 0) + (s.live?.maxHpBonus ?? 0) + effectMaxHp(s.live?.effects);

/** Hit points for a level after 1st: the fixed average, a server roll of the hit die, or a number the player rolled at the table. */
export type LevelHp = 'average' | 'roll' | { entered: number };

export type CharacterEvent =
  | { type: 'character.created'; id: string; ownerId: string; name: string }
  | { type: 'abilities.rolled'; roll: AbilityRoll }
  | { type: 'draft.saved'; build: CharacterBuild; pending: number; errors: number }
  | { type: 'character.finalized'; sheet: CharacterSheet; levels: CharacterLevel[]; live: NonNullable<CharacterState['live']> }
  | { type: 'character.attached'; campaignId: string; status: 'pending' | 'approved'; warnings?: string[] }
  | { type: 'character.levelled'; level: CharacterLevel; choices: Record<string, string[]>; sheet: CharacterSheet; hpGain: number }
  | { type: 'character.edited'; build: CharacterBuild; sheet: CharacterSheet }
  /** The last level is taken back; `level` is the level the character is now. */
  | { type: 'character.levelledDown'; level: number; sheet: CharacterSheet }
  | { type: 'level.granted'; campaignId: string }
  | { type: 'character.approved'; campaignId: string }
  | { type: 'character.detached'; campaignId: string; by: 'owner' | 'gm'; reason: string | null }
  /** Its campaign was deleted: it leaves the campaign, its map, and the spells of that campaign's fights. */
  | { type: 'character.campaignDeleted'; campaignId: string }
  /** The levels at which its campaign gives a free feat (none: no campaign, or none given), and the sheet as it now reads. */
  | { type: 'character.freeFeats'; levels: number[]; sheet: CharacterSheet | null }
  | { type: 'character.placed'; sceneId: string }
  | { type: 'character.left'; sceneId: string }
  | { type: 'reactions.set'; orders: Partial<Record<ReactionKind, StandingOrder>> }
  | { type: 'uses.set'; featureId: string; used: number }
  | { type: 'inspiration.set'; on: boolean }
  | { type: 'hitDice.set'; left: number }
  | { type: 'portrait.set'; art: string | null }
  | { type: 'notes.set'; notes: string }
  | { type: 'character.restored'; character: CharacterBackup }
  /** An uploaded class, as it stands now, kept with the character (in place of an older snapshot of it). */
  | { type: 'class.snapshot'; def: ClassDef }
  /** What the rest gave back, as the values afterwards. */
  | {
      type: 'character.rested';
      kind: 'short' | 'long';
      hp: number;
      hitDice: number;
      slotsUsed: number[];
      usesSpent: Record<string, number>;
      /** Short rest: the hit dice rolled, and the hit points they gave back. */
      spent?: { die: number; rolls: number[]; healed: number };
      /** Short rest: the spell slots a feature won back (Arcane Recovery), by level. */
      recovered?: { featureId: string; name: string; levels: number[] };
    }
  | LiveEvent;

/**
 * The campaign the intent concerns, looked up by the server (never sent by
 * the client): the target of attach, or the current campaign for approve/detach.
 */
export interface CampaignContext {
  id: string;
  rules: CampaignRules;
  /** The actor's role in that campaign, or null if not a member. */
  actorRole: 'gm' | 'player' | null;
}

export interface CharacterDecideContext {
  actor: { userId: string };
  rng: Rng;
  campaign?: CampaignContext;
  content?: Content;
  /**
   * character.useClass: the actor's uploaded class of that id, as it stands
   * now, looked up by the server (never sent by the client); null if the
   * actor has none of that id.
   */
  homeClass?: ClassDef | null;
}

export type CharacterDecideResult =
  { ok: true; events: CharacterEvent[]; state: CharacterState } | { ok: false; error: { code: RuleError['code']; message: string } };

export function emptyCharacter(id: string): CharacterState {
  return {
    id,
    ownerId: '',
    status: 'new',
    build: emptyBuild(),
    rolled: null,
    sheet: null,
    campaign: null,
    levels: [],
    levelsGranted: 0,
    live: null,
    sceneId: null,
    reactionOrders: {},
    version: 0,
  };
}

export function applyCharacter(s: CharacterState, e: CharacterEvent): CharacterState {
  const n = structuredClone(s);
  applyCharacterInPlace(n, e);
  return n;
}

const LIVE = new Set<string>(LIVE_EVENT_TYPES);
const isLive = (e: CharacterEvent): e is LiveEvent => LIVE.has(e.type);

export function applyCharacterInPlace(n: CharacterState, e: CharacterEvent): void {
  if (isLive(e)) {
    if (!n.live) throw new Error(`character ${n.id} has no live state`);
    applyLive(n.live, e);
    n.version += 1;
    return;
  }
  switch (e.type) {
    case 'character.created':
      n.id = e.id;
      n.ownerId = e.ownerId;
      n.status = 'draft';
      n.build = emptyBuild(e.name);
      break;
    case 'abilities.rolled':
      n.rolled = structuredClone(e.roll);
      break;
    case 'draft.saved':
      n.build = keepClasses(e.build, n.build);
      break;
    case 'class.snapshot':
      n.build = { ...n.build, classes: [...(n.build.classes ?? []).filter((c) => c.id !== e.def.id), structuredClone(e.def)] };
      break;
    case 'character.finalized':
      n.status = 'active';
      n.sheet = structuredClone(e.sheet);
      n.levels = structuredClone(e.levels);
      n.live = structuredClone(e.live);
      break;
    case 'character.attached':
      n.campaign = { id: e.campaignId, status: e.status };
      break;
    case 'character.approved':
      if (n.campaign) n.campaign.status = 'approved';
      break;
    case 'character.detached':
      n.campaign = null;
      n.levelsGranted = 0;
      break;
    case 'character.campaignDeleted':
      n.campaign = null;
      n.sceneId = null;
      n.levelsGranted = 0;
      if (n.live) n.live = withoutFightSpells(n.live);
      break;
    case 'character.levelled':
      n.build = { ...n.build, choices: { ...n.build.choices, ...structuredClone(e.choices) } };
      n.levels = [...n.levels, structuredClone(e.level)];
      n.sheet = structuredClone(e.sheet);
      n.levelsGranted = Math.max(0, n.levelsGranted - 1);
      if (n.live) {
        n.live.hp += e.hpGain;
        /* The talents ruleset has Recoveries in their place. */
        if (!e.sheet.talents) n.live.hitDice += 1;
      }
      break;
    case 'character.edited':
      n.build = keepClasses(e.build, n.build);
      n.sheet = structuredClone(e.sheet);
      break;
    case 'character.freeFeats': {
      const { freeFeats: _old, ...rest } = n.build;
      n.build = e.levels.length ? { ...rest, freeFeats: [...e.levels] } : rest;
      if (e.sheet) {
        n.sheet = structuredClone(e.sheet);
        if (n.live) n.live.hp = Math.min(n.live.hp, e.sheet.maxHp + (n.live.maxHpBonus ?? 0) + effectMaxHp(n.live.effects));
      }
      break;
    }
    case 'character.levelledDown': {
      const gone = levelAt(n.levels, e.level + 1).prefix;
      n.build = { ...n.build, choices: Object.fromEntries(Object.entries(n.build.choices).filter(([k]) => !k.startsWith(gone))) };
      n.levels = n.levels.slice(0, e.level);
      n.sheet = structuredClone(e.sheet);
      if (n.live) {
        n.live.hp = Math.min(n.live.hp, e.sheet.maxHp + (n.live.maxHpBonus ?? 0) + effectMaxHp(n.live.effects));
        n.live.hitDice = Math.min(n.live.hitDice, e.level);
      }
      break;
    }
    case 'level.granted':
      n.levelsGranted += 1;
      break;
    case 'character.placed':
      n.sceneId = e.sceneId;
      break;
    case 'character.left':
      n.sceneId = null;
      break;
    case 'reactions.set':
      n.reactionOrders = structuredClone(e.orders);
      break;
    case 'inspiration.set':
      if (n.live) n.live.inspiration = e.on;
      break;
    case 'uses.set':
      if (n.live) n.live.usesSpent = { ...n.live.usesSpent, [e.featureId]: e.used };
      break;
    case 'hitDice.set':
      if (n.live) n.live.hitDice = e.left;
      break;
    case 'portrait.set':
      n.portrait = e.art;
      break;
    case 'notes.set':
      n.notes = e.notes;
      break;
    case 'character.restored': {
      const c = structuredClone(e.character);
      Object.assign(n, {
        status: c.status,
        build: c.build,
        rolled: c.rolled,
        sheet: c.sheet,
        levels: c.levels,
        live: c.live,
        reactionOrders: c.reactionOrders,
      });
      n.portrait = c.portrait ?? null;
      n.campaign = null;
      n.sceneId = null;
      n.levelsGranted = 0;
      break;
    }
    case 'character.rested':
      if (n.live) {
        if (n.live.hp === 0 && e.hp > 0) n.live.death = freshDeath();
        n.live.hp = e.hp;
        n.live.hitDice = e.hitDice;
        n.live.slotsUsed = [...e.slotsUsed];
        n.live.usesSpent = { ...e.usesSpent };
      }
      break;
    default: {
      const never: never = e;
      throw new Error(`unknown character event ${(never as CharacterEvent).type}`);
    }
  }
  n.version += 1;
}

export function replayCharacter(id: string, events: CharacterEvent[]): CharacterState {
  return events.reduce(applyCharacter, emptyCharacter(id));
}

/** Live state without the effects on it, the conditions only they impose, or its concentration. */
function withoutFightSpells<L extends { effects: { conditions: string[] }[]; conditions: string[]; concentration: unknown }>(l: L): L {
  const live = structuredClone(l);
  const fromEffects = new Set(live.effects.flatMap((e) => e.conditions));
  live.conditions = live.conditions.filter((c) => !fromEffects.has(c));
  live.effects = [];
  live.concentration = null;
  return live;
}

const fail = (code: RuleError['code'], msg: string): never => {
  throw new RuleError(code, msg);
};

/**
 * The character for a backup file. Spells from a fight do not travel: the
 * effects on it (and the conditions only they impose) and its concentration
 * are left out, as are its campaign and its place on a map.
 */
export function backupOf(s: CharacterState): CharacterBackup {
  const live = s.live ? withoutFightSpells(s.live) : null;
  return structuredClone({
    status: s.status,
    build: s.build,
    rolled: s.rolled,
    sheet: s.sheet,
    levels: s.levels,
    live,
    reactionOrders: s.reactionOrders,
    portrait: s.portrait ?? null,
  });
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Checks a backup's character is whole enough to play: anything else in it is the owner's to edit. */
/* A build from a draft or edit event, which never carries the uploaded classes: those stay as they were. */
function keepClasses(b: CharacterBuild, was: CharacterBuild): CharacterBuild {
  const { classes: _sent, ...rest } = structuredClone(b);
  return was.classes ? { ...rest, classes: was.classes } : rest;
}

/** Most uploaded classes one character keeps. */
const MAX_CHARACTER_CLASSES = 6;

/* The uploaded classes a backup carries: only the restorer's own (owner only). */
function backupClasses(v: unknown, actor: string): ClassDef[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > MAX_CHARACTER_CLASSES) return fail('invalid', 'the uploaded classes are not readable');
  return (v as unknown[]).map((x) => {
    const d = (isObj(x) ? x : {}) as Record<string, unknown>;
    if (!isObj(x) || typeof d.id !== 'string' || typeof d.name !== 'string' || !Number.isInteger(d.hitDie) || !isObj(d.levels))
      fail('invalid', 'an uploaded class is not readable');
    if (!(d.id as string).startsWith(`home:${actor}:`))
      fail('forbidden', `${String(d.name).slice(0, 80)} was uploaded by another account: only its owner plays it`);
    return d as unknown as ClassDef;
  });
}

function checkBackup(b: unknown, actor: string): CharacterBackup {
  if (!isObj(b)) fail('invalid', 'the backup has no character');
  const x = b as Record<string, unknown>;
  if (x.status !== 'draft' && x.status !== 'active' && x.status !== 'retired') fail('invalid', 'the backup has no character status');
  const build = sanitizeBuild(x.build);
  const classes = backupClasses(isObj(x.build) ? x.build.classes : undefined, actor);
  if (classes) build.classes = classes;
  if (x.rolled !== null && x.rolled !== undefined && !isObj(x.rolled)) fail('invalid', 'the rolled ability scores are not readable');
  if (!Array.isArray(x.levels) || !x.levels.every((l) => isObj(l) && typeof l.classId === 'string' && Number.isInteger(l.hp)))
    fail('invalid', 'the levels are not readable');
  if (x.reactionOrders !== undefined && !isObj(x.reactionOrders)) fail('invalid', 'the reaction orders are not readable');
  const portrait = x.portrait ?? null;
  if (portrait !== null && (typeof portrait !== 'string' || !/^(builtin\/[a-z0-9][\w.-]{0,80}|p[1-9]\d{0,9})$/.test(portrait)))
    fail('invalid', 'a picture is p<number> or builtin/<file>');
  const live = x.live ?? null;
  if (x.status === 'draft') {
    if (x.sheet !== null && x.sheet !== undefined) fail('invalid', 'a draft has no finished sheet');
  } else {
    if (!isObj(x.sheet) || !Number.isInteger(x.sheet.maxHp)) fail('invalid', 'the sheet is not readable');
    if ((x.levels as unknown[]).length === 0) fail('invalid', 'a finished character has levels');
    if (!isObj(live) || !Number.isInteger(live.hp) || !Array.isArray(live.conditions) || !Array.isArray(live.slotsUsed) || !isObj(live.death))
      fail('invalid', 'the hit points and resources are not readable');
  }
  const restored: CharacterBackup = {
    status: x.status as CharacterBackup['status'],
    build,
    rolled: (x.rolled ?? null) as CharacterBackup['rolled'],
    sheet: (x.status === 'draft' ? null : x.sheet) as CharacterBackup['sheet'],
    levels: x.levels as CharacterBackup['levels'],
    live: x.status === 'draft' ? null : { ...(live as NonNullable<CharacterBackup['live']>), effects: [], concentration: null },
    reactionOrders: (x.reactionOrders ?? {}) as CharacterBackup['reactionOrders'],
    portrait: portrait as string | null,
  };
  if (JSON.stringify(restored).length > 1_000_000) fail('invalid', 'the backup is too large');
  return restored;
}

/** The talents ruleset: a list of talents as sent, checked for shape (what they cost and need, deriveSheet checks). */
function cleanTalents(list: unknown): string[] {
  if (!Array.isArray(list) || list.length > 120) fail('invalid', 'talents is a list');
  return (list as unknown[]).map((t) => (typeof t === 'string' && t.length <= 60 ? t : fail('invalid', 'bad talent')));
}

/** Strips a client-sent build down to known fields with sane sizes. */
export function sanitizeBuild(b: unknown): CharacterBuild {
  if (!b || typeof b !== 'object') fail('invalid', 'build must be an object');
  const x = b as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  const id = (v: unknown) => (typeof v === 'string' && v.length <= 80 ? v : null);
  const choices: Record<string, string[]> = {};
  const rawChoices = x.choices && typeof x.choices === 'object' ? (x.choices as Record<string, unknown>) : {};
  const entries = Object.entries(rawChoices);
  if (entries.length > 200) fail('invalid', 'too many choices');
  for (const [k, v] of entries) {
    if (k.length > 200 || !Array.isArray(v) || v.length > 20) fail('invalid', `bad choice "${k.slice(0, 40)}"`);
    choices[k] = (v as unknown[]).map((s) => (typeof s === 'string' && s.length <= 80 ? s : fail('invalid', `bad pick in "${k}"`)));
  }
  let abilities: CharacterBuild['abilities'] = null;
  if (x.abilities && typeof x.abilities === 'object') {
    const a = x.abilities as Record<string, unknown>;
    const method = a.method;
    if (method !== 'standard-array' && method !== 'point-buy' && method !== 'rolled') fail('invalid', 'unknown ability method');
    const base = (a.base ?? {}) as Record<string, unknown>;
    const nums = Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((k) => [k, Number.isInteger(base[k]) ? (base[k] as number) : 0]));
    abilities = { method: method as never, base: nums as never };
  }
  const d = (x.details && typeof x.details === 'object' ? x.details : {}) as Record<string, unknown>;
  const details: CharacterBuild['details'] = { name: str(d.name, 80) ?? '' };
  for (const [k, max] of [
    ['alignment', 40],
    ['appearance', 2000],
    ['backstory', 8000],
    ['backgroundName', 80],
    ['backgroundFeature', 2000],
    ['portraitFx', 40],
  ] as const) {
    const v = str(d[k], max);
    if (v !== undefined) details[k] = v;
  }
  const out: CharacterBuild = {
    race: id(x.race),
    subrace: id(x.subrace),
    classId: id(x.classId),
    background: id(x.background),
    abilities,
    choices,
    details,
  };
  if (x.ruleset === 'talents') {
    out.ruleset = 'talents';
    if (Array.isArray(x.talents)) out.talents = cleanTalents(x.talents);
  }
  if (x.racialBonuses === 'choose' || x.racialBonuses === 'standard' || x.racialBonuses === 'two-one') out.racialBonuses = x.racialBonuses;
  if (x.adjust && typeof x.adjust === 'object') {
    const adj = x.adjust as Record<string, unknown>;
    const kept = ABILITIES.filter((k) => adj[k] !== undefined && adj[k] !== 0).map((k) => {
      const v = adj[k];
      if (!Number.isInteger(v) || Math.abs(v as number) > 10) fail('invalid', 'an adjustment is a whole number from -10 to +10');
      return [k, v as number] as const;
    });
    if (kept.length) out.adjust = Object.fromEntries(kept);
  }
  if (x.equipped && typeof x.equipped === 'object') {
    const e = x.equipped as Record<string, unknown>;
    out.equipped = {};
    if ('armor' in e) out.equipped.armor = e.armor === null ? null : id(e.armor);
    if (typeof e.shield === 'boolean') out.equipped.shield = e.shield;
    if (e.hand === 'melee' || e.hand === 'ranged' || e.hand === 'thrown' || e.hand === 'unarmed') out.equipped.hand = e.hand;
    for (const k of ['thrown', 'worn'] as const)
      if (Array.isArray(e[k])) {
        if ((e[k] as unknown[]).length > 50) fail('invalid', `too many ${k} items`);
        out.equipped[k] = (e[k] as unknown[]).map((v) => id(v) ?? fail('invalid', 'bad item'));
      }
    if (typeof e.dual === 'boolean') out.equipped.dual = e.dual;
    if (Array.isArray(e.weapons)) {
      if (e.weapons.length > 50) fail('invalid', 'too many weapons at hand');
      /* A weapon may stand twice: a pair, one in each hand. */
      out.equipped.weapons = e.weapons.map((v) => id(v) ?? fail('invalid', 'bad weapon'));
    }
  }
  if (Array.isArray(x.inventory)) {
    if (x.inventory.length > 200) fail('invalid', 'too many kinds of item');
    out.inventory = x.inventory.map((v) => {
      const it = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
      const itemId = id(it.id) ?? fail('invalid', 'bad item');
      const qty = Number.isInteger(it.qty) && (it.qty as number) >= 1 && (it.qty as number) <= 9999 ? (it.qty as number) : fail('invalid', 'bad item quantity');
      /* One made one of a kind (`base#n`): one of it, with what makes it so. */
      if (!itemId.includes('#')) return { id: itemId, qty };
      const mod = cleanMod(it.mod);
      if (typeof mod === 'string') fail('invalid', mod);
      return { id: itemId, qty: 1, mod: mod as ItemMod };
    });
  }
  if (Array.isArray(x.prepared)) {
    if (x.prepared.length > 60) fail('invalid', 'too many prepared spells');
    out.prepared = [...new Set(x.prepared.map((v) => id(v) ?? fail('invalid', 'bad prepared spell')))];
  }
  return out;
}

export function decideCharacter(state: CharacterState, intent: CharacterIntent, ctx: CharacterDecideContext): CharacterDecideResult {
  let s = state;
  const events: CharacterEvent[] = [];
  const emit = (e: CharacterEvent) => {
    /* The uploaded classes stay out of draft and edit events: only class.snapshot carries one. */
    if ((e.type === 'draft.saved' || e.type === 'character.edited') && e.build.classes) {
      const { classes: _kept, ...build } = e.build;
      e = { ...e, build };
    }
    events.push(e);
    s = applyCharacter(s, e);
  };
  const owner = () => {
    if (s.status === 'new') fail('wrong_status', 'character does not exist');
    if (s.ownerId !== ctx.actor.userId) fail('forbidden', 'not your character');
  };
  /* Changes by hand to live state: the owner, or the GM of the character's campaign. */
  const hand = () => {
    if (s.status === 'new') fail('wrong_status', 'character does not exist');
    const c = ctx.campaign;
    const gm = !!c && !!s.campaign && c.id === s.campaign.id && c.actorRole === 'gm';
    if (s.ownerId !== ctx.actor.userId && !gm) fail('forbidden', 'only the owner or the GM changes this');
    if (s.status !== 'active' || !s.live) fail('wrong_status', 'finalize the character first');
  };
  const draft = () => {
    if (s.status !== 'draft') fail('wrong_status', 'only a draft can be changed this way');
  };
  /* The campaign's free feat levels onto the character, with the sheet they make. False: it has them already. */
  const freeFeatsTo = (given: readonly number[]): boolean => {
    const levels = freeFeatLevels(given) ?? [];
    if (deepEqual(levels, s.build.freeFeats ?? [])) return false;
    const build = { ...s.build, freeFeats: levels };
    const opts = { rolled: s.rolled, levels: s.levels, ...(ctx.content ? { content: ctx.content } : {}) };
    emit({ type: 'character.freeFeats', levels, sheet: s.status === 'active' ? deriveSheet(build, opts).sheet : null });
    return true;
  };
  try {
    switch (intent?.type) {
      case 'character.create': {
        if (s.status !== 'new') fail('wrong_status', 'character already exists');
        const name = String(intent.name ?? '')
          .trim()
          .slice(0, 80);
        emit({ type: 'character.created', id: s.id, ownerId: ctx.actor.userId, name });
        break;
      }
      case 'character.rollAbilities':
        owner();
        draft();
        if (s.rolled) fail('invalid', 'ability scores were already rolled for this character');
        emit({ type: 'abilities.rolled', roll: rollAbilityScores(ctx.rng) });
        break;
      case 'character.saveDraft': {
        owner();
        draft();
        const build = sanitizeBuild(intent.build);
        if (s.build.classes) build.classes = s.build.classes;
        const r = deriveSheet(build, { rolled: s.rolled, ...(ctx.content ? { content: ctx.content } : {}) });
        emit({ type: 'draft.saved', build, pending: r.pending.length, errors: r.errors.length });
        break;
      }
      case 'character.finalize': {
        owner();
        draft();
        const r = deriveSheet(s.build, { rolled: s.rolled, ...(ctx.content ? { content: ctx.content } : {}) });
        if (!r.complete) {
          const first = r.errors[0]?.message ?? `still to choose: ${r.pending.map((p) => p.label).join(', ')}`;
          fail('invalid', `not ready to finalize: ${first}`);
        }
        emit({
          type: 'character.finalized',
          sheet: r.sheet,
          levels: [{ classId: r.sheet.classId!, hp: r.sheet.maxHp, hpMethod: 'max' }],
          live: {
            hp: r.sheet.maxHp,
            tempHp: 0,
            conditions: [],
            death: freshDeath(),
            slotsUsed: freshSlots(),
            effects: [],
            concentration: null,
            hitDice: r.sheet.talents ? 0 : r.sheet.level,
          },
        });
        break;
      }
      case 'character.attach': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'finalize the character before joining a campaign');
        if (s.campaign) fail('invalid', 'this character is already in a campaign; leave it first');
        const c = ctx.campaign;
        if (!c || c.id !== intent.campaignId) fail('invalid', 'unknown campaign');
        if (!c!.actorRole) fail('forbidden', 'you are not a member of that campaign');
        if (c!.rules.ruleset !== s.build.ruleset)
          fail(
            'invalid',
            `that campaign is played by the ${rulesetName(c!.rules.ruleset)} ruleset, and ${s.sheet!.name} is a ${rulesetName(s.build.ruleset)} character`,
          );
        /* Campaign rules are advisory: what does not fit is noted for the GM, who approves or not. */
        const warnings = campaignProblems(s, c!.rules);
        emit({
          type: 'character.attached',
          campaignId: c!.id,
          status: c!.rules.approvalRequired && c!.actorRole !== 'gm' ? 'pending' : 'approved',
          ...(warnings.length ? { warnings } : {}),
        });
        freeFeatsTo(c!.rules.freeFeats);
        break;
      }
      case 'character.approve': {
        const c = ctx.campaign;
        if (!s.campaign || !c || c.id !== s.campaign.id) fail('invalid', 'character is not in that campaign');
        if (c!.actorRole !== 'gm') fail('forbidden', 'only the GM can approve characters');
        if (s.campaign!.status !== 'pending') fail('invalid', 'character is already approved');
        emit({ type: 'character.approved', campaignId: c!.id });
        break;
      }
      case 'character.detach': {
        if (!s.campaign) fail('invalid', 'character is not in a campaign');
        const isOwner = s.ownerId === ctx.actor.userId;
        const isGm = ctx.campaign?.id === s.campaign!.id && ctx.campaign.actorRole === 'gm';
        if (!isOwner && !isGm) fail('forbidden', 'only the owner or the GM can remove a character');
        if (s.sceneId) fail('invalid', 'the character is on a scene; the GM must remove it first');
        emit({ type: 'character.detached', campaignId: s.campaign!.id, by: isOwner ? 'owner' : 'gm', reason: intent.reason?.slice(0, 500) ?? null });
        freeFeatsTo([]);
        break;
      }
      case 'character.syncCampaign': {
        const c = ctx.campaign;
        if (!s.campaign || !c || c.id !== s.campaign.id) fail('invalid', 'character is not in that campaign');
        if (s.ownerId !== ctx.actor.userId && c!.actorRole !== 'gm') fail('forbidden', 'only the owner or the GM');
        if (!freeFeatsTo(c!.rules.freeFeats)) fail('invalid', 'nothing changes');
        break;
      }
      case 'character.setReactionOrders': {
        owner();
        const orders: Partial<Record<ReactionKind, StandingOrder>> = {};
        const given = intent.orders && typeof intent.orders === 'object' ? intent.orders : fail('invalid', 'orders must be an object');
        for (const [k, v] of Object.entries(given)) {
          if (!REACTION_KINDS.includes(k as ReactionKind)) fail('invalid', `unknown reaction "${k.slice(0, 40)}"`);
          if (v !== 'ask' && v !== 'always' && v !== 'never') fail('invalid', 'a standing order is ask, always or never');
          if (v !== 'ask') orders[k as ReactionKind] = v;
        }
        emit({ type: 'reactions.set', orders });
        break;
      }
      case 'character.levelUp': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'finalize the character first');
        const gw = s.build.ruleset === 'talents';
        const content = gw ? talentContent(ctx.content ?? SRD_CONTENT) : withClasses(ctx.content ?? SRD_CONTENT, s.build.classes);
        if (gw && intent.classId !== undefined && intent.classId !== s.levels[0]?.classId) fail('invalid', 'a Graywatch character keeps its one class');
        const cls = content.classes.find((c) => c.id === (intent.classId ?? s.levels[0]?.classId));
        if (!cls) fail('invalid', 'unknown class');
        const have = new Set(s.levels.map((l) => l.classId));
        if (!have.has(cls!.id) && have.size >= MAX_CLASSES) fail('invalid', `a character has at most ${MAX_CLASSES} classes`);
        const n = s.levels.length + 1;
        const at = levelAt([...s.levels, { classId: cls!.id }], n);
        if (at.classLevel > maxClassLevel(cls!)) fail('invalid', `${cls!.name} level ${at.classLevel} is not available yet`);
        const prefix = at.prefix;
        const given = intent.choices && typeof intent.choices === 'object' ? intent.choices : {};
        /* This level's own choices, and the free feat the campaign gives at it. */
        const free = freeFeatPath(n);
        const choices = sanitizeBuild({
          choices: Object.fromEntries(Object.entries(given).filter(([k]) => k.startsWith(prefix) || k.startsWith(free))),
        }).choices;
        if (intent.swap !== undefined) {
          const w = intent.swap;
          if (!w || typeof w !== 'object' || typeof w.choice !== 'string' || typeof w.from !== 'string' || typeof w.to !== 'string')
            fail('invalid', 'a swap is { choice, from, to }');
          const point = deriveSheet(s.build, { rolled: s.rolled, levels: s.levels, content }).choices.find((c) => c.id === w.choice);
          if (!point || point.swap !== cls!.id) fail('invalid', `that pick is not one ${cls!.name} trades as it gains a level`);
          const picks = s.build.choices[w.choice] ?? [];
          if (!picks.includes(w.from)) fail('invalid', 'that is not one of its picks');
          if (w.to === w.from || picks.includes(w.to)) fail('invalid', 'trade it for something it does not have');
          choices[w.choice] = picks.map((x) => (x === w.from ? w.to : x));
        }
        const die = cls!.hitDie;
        let hp: number;
        let hpMethod: CharacterLevel['hpMethod'];
        if (gw) [hp, hpMethod] = [1, 'average'];
        else if (intent.hp === 'average') [hp, hpMethod] = [Math.floor(die / 2) + 1, 'average'];
        else if (intent.hp === 'roll') [hp, hpMethod] = [ctx.rng.int(die), 'rolled'];
        else if (intent.hp && typeof intent.hp === 'object' && Number.isInteger(intent.hp.entered) && intent.hp.entered >= 1 && intent.hp.entered <= die)
          [hp, hpMethod] = [intent.hp.entered, 'entered'];
        else fail('invalid', `hit points: average, roll, or a number from 1 to ${die}`);
        const build = { ...s.build, choices: { ...s.build.choices, ...choices } };
        const level: CharacterLevel = { classId: cls!.id, hp: hp!, hpMethod: hpMethod! };
        const r = deriveSheet(build, { rolled: s.rolled, levels: [...s.levels, level], content });
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        /* A free feat for an earlier level (the campaign gave it since) is picked on the sheet, and does not hold the level up. */
        const open = r.pending.filter((p) => !p.id.startsWith('free@') || p.id.startsWith(free));
        if (open.length) fail('invalid', `still to choose: ${open.map((p) => p.label).join(', ')}`);
        emit({ type: 'character.levelled', level, choices, sheet: r.sheet, hpGain: r.sheet.maxHp - s.sheet!.maxHp });
        break;
      }
      case 'character.levelDown': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'finalize the character first');
        if (s.levels.length <= 1) fail('invalid', 'already at 1st level');
        const level = s.levels.length - 1;
        const gone = levelAt(s.levels, level + 1).prefix;
        const build = { ...s.build, choices: Object.fromEntries(Object.entries(s.build.choices).filter(([k]) => !k.startsWith(gone))) };
        const r = deriveSheet(build, { rolled: s.rolled, levels: s.levels.slice(0, level), ...(ctx.content ? { content: ctx.content } : {}) });
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        emit({ type: 'character.levelledDown', level, sheet: r.sheet });
        break;
      }
      case 'character.edit': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'a draft is changed by saving it');
        const d = intent.details && typeof intent.details === 'object' ? intent.details : {};
        const merged = sanitizeBuild({
          ...s.build,
          details: { ...s.build.details, ...d },
          equipped: intent.equipped ?? s.build.equipped,
          adjust: intent.adjust ?? s.build.adjust,
        });
        const { adjust: _old, ...rest } = s.build;
        const build: CharacterBuild = {
          ...rest,
          details: merged.details,
          ...(merged.equipped ? { equipped: merged.equipped } : {}),
          ...(merged.adjust ? { adjust: merged.adjust } : {}),
        };
        if (JSON.stringify(build) === JSON.stringify(s.build)) fail('invalid', 'nothing changes');
        if (!build.details.name.trim()) fail('invalid', 'a character needs a name');
        const r = deriveSheet(build, { rolled: s.rolled, levels: s.levels, ...(ctx.content ? { content: ctx.content } : {}) });
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        emit({ type: 'character.edited', build, sheet: r.sheet });
        break;
      }
      case 'character.talents': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'a draft is changed by saving it');
        if (s.build.ruleset !== 'talents') fail('invalid', 'talents are for Graywatch characters');
        if (s.sceneId && s.live!.hp === 0) fail('invalid', `${s.sheet!.name} is down`);
        const talents = cleanTalents(intent.talents);
        if (deepEqual(talents, s.build.talents ?? [])) fail('invalid', 'nothing changes');
        const build = { ...s.build, talents };
        const r = deriveSheet(build, { rolled: s.rolled, levels: s.levels, ...(ctx.content ? { content: ctx.content } : {}) });
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        emit({ type: 'character.edited', build, sheet: r.sheet });
        break;
      }
      case 'character.refresh': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'only a finished character is refreshed');
        const r = deriveSheet(s.build, { rolled: s.rolled, levels: s.levels, content: ctx.content ?? SRD_CONTENT });
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        if (deepEqual(JSON.parse(JSON.stringify(r.sheet)), s.sheet)) fail('invalid', 'the sheet is up to date');
        emit({ type: 'character.edited', build: s.build, sheet: r.sheet });
        break;
      }
      case 'character.inventory': {
        hand();
        if (s.status !== 'active') fail('wrong_status', 'a draft is changed by saving it');
        const content = withClasses(ctx.content ?? SRD_CONTENT, s.build.classes);
        /* Derived afresh: a sheet saved before items said what they were cannot tell weapons at hand. */
        const now = deriveSheet(s.build, { rolled: s.rolled, levels: s.levels, content }).sheet;
        const build = inventoryChange(s.build, now, intent, content);
        const r = deriveSheet(build, { rolled: s.rolled, levels: s.levels, content });
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        emit({ type: 'character.edited', build, sheet: r.sheet });
        break;
      }
      case 'character.prepare': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'a draft is changed by saving it');
        /* Every preparing class's spells together (multiclassing); each class takes those it can, up to its own number. */
        const all = (s.sheet?.castings ?? (s.sheet?.casting ? [s.sheet.casting] : [])).filter((x) => x.prepares !== 'known');
        if (!all.length) fail('invalid', 'this character does not prepare spells');
        const always = new Set(all.flatMap((x) => x.always));
        const prepared = sanitizeBuild({ prepared: Array.isArray(intent.spells) ? intent.spells : [] }).prepared!.filter((id) => !always.has(id));
        const content = withClasses(ctx.content ?? SRD_CONTENT, s.build.classes);
        const bad = prepared.find((id) => !all.some((x) => x.preparable.includes(id)));
        if (bad) {
          const name = content.spells.find((sp) => sp.id === bad)?.name ?? bad;
          fail(
            'invalid',
            all.every((x) => x.prepares === 'spellbook')
              ? `${name} is not in your spellbook, or is too high a level`
              : `${name} is not a spell you can prepare`,
          );
        }
        const most = all.reduce((t, x) => t + x.preparedMax, 0);
        if (prepared.length > most) fail('invalid', `you can prepare ${most} spells`);
        const build: CharacterBuild = { ...s.build, prepared };
        const r = deriveSheet(build, { rolled: s.rolled, levels: s.levels, content });
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        const took = new Set((r.sheet.castings ?? (r.sheet.casting ? [r.sheet.casting] : [])).flatMap((x) => x.prepared));
        const over = prepared.find((id) => !took.has(id));
        if (over) fail('invalid', `no room left to prepare ${content.spells.find((sp) => sp.id === over)?.name ?? over}`);
        emit({ type: 'character.edited', build, sheet: r.sheet });
        break;
      }
      case 'character.chooseSpells': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'a draft is changed by saving it');
        if (!(s.sheet?.castings ?? (s.sheet?.casting ? [s.sheet.casting] : [])).some((x) => x.prepares === 'known'))
          fail('invalid', 'only a class that knows its spells changes them');
        const content = withClasses(ctx.content ?? SRD_CONTENT, s.build.classes);
        const opts = { rolled: s.rolled, levels: s.levels, content };
        const given = intent.choices;
        if (!given || typeof given !== 'object' || Array.isArray(given)) fail('invalid', 'choices maps each spell choice to its picks');
        /* Only the spell choices made so far: a level's spells known, Magical Secrets, a Mystic Arcanum. */
        const spells = new Map(
          deriveSheet(s.build, opts)
            .choices.filter((c) => c.kind === 'spell' && c.picked.length)
            .map((c) => [c.id, c]),
        );
        const choices = { ...s.build.choices };
        for (const [k, v] of Object.entries(given)) {
          const at = spells.get(k);
          if (!at) fail('invalid', `${k.slice(0, 80)} is not a spell choice you made`);
          if (!Array.isArray(v) || v.length > 8 || !v.every((x) => typeof x === 'string' && x.length <= 120)) fail('invalid', 'picks are a short list of ids');
          if (v.length !== at!.count) fail('invalid', `${at!.label}: choose ${at!.count}`);
          choices[k] = [...v];
        }
        if (JSON.stringify(choices) === JSON.stringify(s.build.choices)) fail('invalid', 'nothing changes');
        const build: CharacterBuild = { ...s.build, choices };
        const r = deriveSheet(build, opts);
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        emit({ type: 'character.edited', build, sheet: r.sheet });
        break;
      }
      case 'character.rechoose': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'a draft is changed by saving it');
        const content = withClasses(ctx.content ?? SRD_CONTENT, s.build.classes);
        const opts = { rolled: s.rolled, levels: s.levels, content };
        const path = String(intent.path);
        /* Only a level's improvement or feat: the rest of a character is settled when the level is taken. */
        if (!deriveSheet(s.build, opts).choices.some((c) => c.id === path && c.asi)) fail('invalid', 'that is not an ability score improvement you took');
        const given = intent.choices;
        if (!given || typeof given !== 'object' || Array.isArray(given)) fail('invalid', 'choices maps each path to its picks');
        const under = (k: string) => k === path || k.startsWith(`${path}=`);
        const choices = Object.fromEntries(Object.entries(s.build.choices).filter(([k]) => !under(k)));
        for (const [k, v] of Object.entries(given)) {
          if (!under(k)) fail('invalid', `${k.slice(0, 80)} is not part of that choice`);
          if (!Array.isArray(v) || v.length > 4 || !v.every((x) => typeof x === 'string' && x.length <= 120)) fail('invalid', 'picks are a short list of ids');
          if (v.length) choices[k] = [...v];
        }
        const build: CharacterBuild = { ...s.build, choices };
        if (JSON.stringify(build.choices) === JSON.stringify(s.build.choices)) fail('invalid', 'nothing changes');
        const r = deriveSheet(build, opts);
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        const open = r.pending.find((p) => under(p.id));
        if (open) fail('invalid', `${open.label}: choose ${open.count}`);
        emit({ type: 'character.edited', build, sheet: r.sheet });
        break;
      }
      case 'character.useClass': {
        owner();
        if (s.status !== 'draft' && s.status !== 'active') fail('wrong_status', 'a retired character keeps its classes');
        const id = typeof intent.classId === 'string' ? intent.classId : '';
        if (!id.startsWith(`home:${ctx.actor.userId}:`)) fail('forbidden', 'only a class you uploaded yourself can be used');
        const def = ctx.homeClass;
        if (!def || def.id !== id) fail('invalid', 'you have no uploaded class of that name now');
        const had = s.build.classes?.find((c) => c.id === id);
        if (had && deepEqual(had, def)) fail('invalid', 'the character already has this version of the class');
        if (!had && (s.build.classes?.length ?? 0) >= MAX_CHARACTER_CLASSES)
          fail('invalid', `a character keeps at most ${MAX_CHARACTER_CLASSES} uploaded classes`);
        emit({ type: 'class.snapshot', def: def! });
        /* A finished character in the class: its sheet follows the new version, or the update waits. */
        if (s.status === 'active' && s.levels.some((l) => l.classId === id)) {
          const r = deriveSheet(s.build, { rolled: s.rolled, levels: s.levels, ...(ctx.content ? { content: ctx.content } : {}) });
          if (r.errors.length) fail('invalid', `the new version does not fit this character: ${r.errors[0]!.message}`);
          if (r.pending.length) fail('invalid', `the new version asks for choices this character has not made: ${r.pending.map((p) => p.label).join(', ')}`);
          emit({ type: 'character.edited', build: s.build, sheet: r.sheet });
        }
        break;
      }
      case 'character.restore':
        owner();
        if (s.version !== 1) fail('wrong_status', 'a backup is restored into a character just created for it');
        emit({ type: 'character.restored', character: checkBackup(intent.character, ctx.actor.userId) });
        break;
      case 'character.portrait': {
        if (s.status === 'new') fail('wrong_status', 'character does not exist');
        const c = ctx.campaign;
        const gm = !!c && !!s.campaign && c.id === s.campaign.id && c.actorRole === 'gm';
        if (s.ownerId !== ctx.actor.userId && !gm) fail('forbidden', "only the owner or the GM changes a character's picture");
        const art = intent.art ?? null;
        if (art !== null && (typeof art !== 'string' || !/^(builtin\/[a-z0-9][\w.-]{0,80}|p[1-9]\d{0,9})$/.test(art)))
          fail('invalid', 'a picture is p<number> or builtin/<file>');
        if (art === (s.portrait ?? null)) fail('invalid', art ? 'it already has that picture' : 'it has no picture');
        emit({ type: 'portrait.set', art });
        break;
      }
      case 'character.grantLevel': {
        const c = ctx.campaign;
        if (!s.campaign || !c || c.id !== s.campaign.id) fail('invalid', 'character is not in that campaign');
        if (c!.actorRole !== 'gm') fail('forbidden', 'only the GM grants levels');
        if (s.campaign!.status !== 'approved') fail('invalid', 'approve the character first');
        emit({ type: 'level.granted', campaignId: c!.id });
        break;
      }
      case 'character.inspiration':
        hand();
        if (typeof intent.on !== 'boolean') fail('invalid', 'on is true or false');
        if (!!s.live!.inspiration === intent.on) fail('invalid', intent.on ? 'already inspired' : 'has no inspiration to spend');
        emit({ type: 'inspiration.set', on: intent.on });
        break;
      case 'character.condition.remove': {
        hand();
        const live = s.live!;
        if (!CONDITIONS.includes(intent.condition)) fail('invalid', `no condition ${String(intent.condition)}`);
        if (!live.conditions.includes(intent.condition)) fail('invalid', `not ${intent.condition}`);
        if ((live.effects ?? []).some((fx) => fx.conditions.includes(intent.condition)))
          fail('invalid', `an effect imposes ${intent.condition}: end the effect`);
        if (intent.condition === 'unconscious' && live.hp === 0) fail('invalid', 'at 0 hit points: heal first');
        emit({ type: 'condition.removed', targetId: s.id, condition: intent.condition });
        break;
      }
      case 'character.effect.end': {
        hand();
        const live = s.live!;
        const fx = (live.effects ?? []).find((x) => x.id === intent.effectId);
        if (!fx) fail('invalid', 'no such effect on this character');
        emit({ type: 'effect.lost', targetId: s.id, effectId: fx!.id, reason: 'ended by hand' });
        /* Its conditions go too, unless another effect still imposes them (or the character lies at 0 hit points). */
        const rest = (live.effects ?? []).filter((x) => x.id !== fx!.id);
        for (const k of fx!.conditions)
          if (live.conditions.includes(k) && !rest.some((x) => x.conditions.includes(k)) && !(k === 'unconscious' && live.hp === 0))
            emit({ type: 'condition.removed', targetId: s.id, condition: k });
        break;
      }
      case 'character.notes': {
        if (s.status === 'new') fail('wrong_status', 'character does not exist');
        if (s.ownerId !== ctx.actor.userId) fail('forbidden', 'only the owner writes its notes');
        if (typeof intent.notes !== 'string') fail('invalid', 'notes are text');
        const notes = intent.notes.replace(/\s+$/, '').slice(0, 20000);
        if (notes === (s.notes ?? '')) fail('invalid', 'the notes are unchanged');
        emit({ type: 'notes.set', notes });
        break;
      }
      case 'character.resource':
        hand();
        spend(s, intent.resource, intent.used, emit);
        break;
      case 'character.rest': {
        hand();
        if (intent.kind !== 'short' && intent.kind !== 'long') fail('invalid', 'a rest is short or long');
        if (s.sheet!.talents) restByTalents(s, intent.kind, intent.hitDice ?? 0, intent.wounds ?? 0, emit);
        else rest(s, intent.kind, intent.hitDice ?? 0, ctx.rng, emit, intent.recover);
        break;
      }
      case 'character.hp': {
        hand();
        adjustHp(s, intent.op, intent.amount, emit, intent.parts);
        break;
      }
      default:
        fail('invalid', `unknown intent "${String((intent as { type?: unknown })?.type)}"`);
    }
  } catch (err) {
    if (err instanceof RuleError) return { ok: false, error: { code: err.code, message: err.message } };
    throw err;
  }
  return { ok: true, events, state: s };
}

/** The most of each resource a character has. */
export function resourceMax(s: Pick<CharacterState, 'sheet'>, key: string): number | null {
  const sheet = s.sheet;
  if (!sheet) return null;
  if (key === 'hit-dice') return sheet.talents ? null : sheet.level;
  const slot = /^slot:(\d)$/.exec(key);
  if (slot) {
    const n = sheet.spellcasting?.slots[Number(slot[1])] ?? 0;
    return Number(slot[1]) > 0 && n > 0 ? n : null;
  }
  if (key.startsWith('feature:')) return sheet.features.find((f) => f.id === key.slice(8))?.uses?.max ?? null;
  return null;
}

function spend(s: CharacterState, key: ResourceKey, used: number, emit: (e: CharacterEvent) => void) {
  const max = typeof key === 'string' ? resourceMax(s, key) : null;
  if (max === null) fail('invalid', `${s.sheet!.name} has no "${String(key).slice(0, 60)}" to spend`);
  if (!Number.isInteger(used) || used < 0 || used > max!) fail('invalid', `used is a whole number from 0 to ${max}`);
  const live = s.live!;
  if (key === 'hit-dice') {
    if (max! - used === live.hitDice) fail('invalid', 'nothing changes');
    return emit({ type: 'hitDice.set', left: max! - used });
  }
  if (key.startsWith('slot:')) {
    const level = Number(key.slice(5));
    const slotsUsed = [...(live.slotsUsed ?? freshSlots())];
    if (slotsUsed[level] === used) fail('invalid', 'nothing changes');
    slotsUsed[level] = used;
    return emit({
      type: 'vitals.set',
      targetId: s.id,
      before: { slotsUsed: [...(live.slotsUsed ?? freshSlots())] },
      after: { slotsUsed },
      cause: 'owner',
      reason: `level ${level} slots: ${max! - used} of ${max} left`,
    });
  }
  const featureId = key.slice(8);
  if ((live.usesSpent?.[featureId] ?? 0) === used) fail('invalid', 'nothing changes');
  emit({ type: 'uses.set', featureId, used });
}

/**
 * The feature that wins back spell slots on a short rest (Arcane Recovery),
 * if the character has one with a use left: how many slot levels it gives
 * back, and the highest slot it can.
 */
export function slotRecoveryOf(s: Pick<CharacterState, 'sheet' | 'live'>): { featureId: string; name: string; budget: number; maxLevel: number } | null {
  const sheet = s.sheet;
  if (!sheet) return null;
  for (const f of sheet.features) {
    const r = f.data?.slotRecovery as FeatureData['slotRecovery'];
    if (!r || !f.uses || (s.live?.usesSpent?.[f.id] ?? 0) >= f.uses.max) continue;
    const level = sheet.classes?.find((c) => c.classId === r.classId)?.level ?? (sheet.classId === r.classId ? sheet.level : 0);
    if (level > 0) return { featureId: f.id, name: f.name, budget: Math.ceil(level / 2), maxLevel: r.maxLevel };
  }
  return null;
}

/**
 * A rest by the talents ruleset. Short: talents that come back on one do, and
 * Recoveries may be spent, `heal` of them on hit points (a quarter of the
 * maximum each) and `treat` of them each on a wound. Long: every talent,
 * every Recovery and all hit points; wounds stay until a Recovery treats them.
 */
function restByTalents(s: CharacterState, kind: 'short' | 'long', heal: number, treat: number, emit: (e: CharacterEvent) => void) {
  const live = s.live!;
  const sheet = s.sheet!;
  if (live.death.dead) fail('invalid', `${sheet.name} is dead`);
  if (live.hp === 0 && (kind === 'long' || heal || treat))
    fail('invalid', kind === 'long' ? 'a long rest needs at least 1 hit point' : 'Recoveries need at least 1 hit point');
  const spent = live.usesSpent?.[RECOVERY_KEY] ?? 0;
  const left = sheet.talents!.recoveries - spent;
  const whole = (n: number) => Number.isInteger(n) && n >= 0;
  if (!whole(heal) || !whole(treat) || heal + treat > left) fail('invalid', `${sheet.name} has ${left} Recover${left === 1 ? 'y' : 'ies'} left`);
  const held = live.effects ?? [];
  const wounds = held.filter((fx) => fx.mods.talent?.condition === 'wound');
  if (treat > wounds.length) fail('invalid', `${sheet.name} has ${wounds.length || 'no'} wound${wounds.length === 1 ? '' : 's'}`);
  /* What a talent left on it does not outlast a rest; its wounds do. */
  for (const fx of [...held.filter((x) => x.mods.talent && x.mods.talent.condition !== 'wound' && !x.concentration), ...wounds.slice(0, treat)])
    emit({ type: 'effect.lost', targetId: s.id, effectId: fx.id, reason: fx.mods.talent?.condition === 'wound' ? 'treated with a Recovery' : 'a rest' });
  const usesSpent: Record<string, number> = {};
  if (kind === 'short') {
    for (const f of sheet.features) if (f.uses?.per === 'long' && live.usesSpent?.[f.id]) usesSpent[f.id] = live.usesSpent[f.id]!;
    if (spent + heal + treat) usesSpent[RECOVERY_KEY] = spent + heal + treat;
  }
  const max = liveMaxHp(s);
  const each = recoveryOf({ maxHp: max, talents: sheet.talents, abilities: sheet.abilities });
  emit({ type: 'character.rested', kind, hp: kind === 'long' ? max : Math.min(max, live.hp + heal * each), hitDice: 0, slotsUsed: freshSlots(), usesSpent });
}

function rest(s: CharacterState, kind: 'short' | 'long', dice: number, rng: Rng, emit: (e: CharacterEvent) => void, recover?: number[]) {
  const live = s.live!;
  const sheet = s.sheet!;
  if (live.death.dead) fail('invalid', `${sheet.name} is dead`);
  const usesSpent: Record<string, number> = {};
  for (const f of sheet.features) {
    const spent = live.usesSpent?.[f.id] ?? 0;
    if (!f.uses || !spent) continue;
    if (kind === 'short' && f.uses.per === 'long') usesSpent[f.id] = spent;
    /* Divine Intervention answered: seven days, not a rest, give it back (the GM or the owner, by hand). */
    if (f.data?.divineIntervention && spent > f.uses.max) usesSpent[f.id] = spent;
  }
  /* Spells a feature grants once between long rests (Mystic Arcanum) wait for a long one; those once between short rests come back. */
  const grants = sheet.spellcasting?.grants ?? {};
  if (kind === 'short')
    for (const [k, n] of Object.entries(live.usesSpent ?? {})) if (k.startsWith('grant:') && n && grants[k.slice(6)]?.per !== 'short') usesSpent[k] = n;
  if (kind === 'short') {
    if (!Number.isInteger(dice) || dice < 0 || dice > live.hitDice)
      fail('invalid', `hit dice to spend: a whole number from 0 to ${live.hitDice} (the dice ${sheet.name} has left)`);
    if (dice > 0 && live.hp === 0) fail('invalid', 'spending hit dice needs at least 1 hit point');
    /* Pact Magic slots come back on a short rest; held beside other slots (multiclassing), only as many as the pact gives. */
    const pact = sheet.spellcasting?.pactSlots;
    const slotsUsed = sheet.casting?.pact && !pact ? freshSlots() : [...(live.slotsUsed ?? freshSlots())];
    if (pact) slotsUsed[pact.level] = Math.max(0, (slotsUsed[pact.level] ?? 0) - pact.count);
    /* Arcane Recovery: spent slots of the levels asked, adding up to no more than the feature allows. */
    let recovered: { featureId: string; name: string; levels: number[] } | undefined;
    if (recover !== undefined && recover.length) {
      if (!Array.isArray(recover) || recover.length > 9 || !recover.every((l) => Number.isInteger(l) && l >= 1 && l <= 9))
        fail('invalid', 'slots to win back are a short list of slot levels');
      const r = slotRecoveryOf(s) ?? fail('invalid', `${sheet.name} has nothing that wins back spell slots now`);
      if (recover.some((l) => l > r.maxLevel)) fail('invalid', `${r.name} wins back slots of level ${r.maxLevel} or lower`);
      if (recover.reduce((t, l) => t + l, 0) > r.budget) fail('invalid', `${r.name} wins back slot levels adding up to ${r.budget} at most`);
      for (const l of recover) {
        if (!slotsUsed[l]) fail('invalid', `${sheet.name} has no spent level ${l} slot to win back`);
        slotsUsed[l] = slotsUsed[l]! - 1;
      }
      usesSpent[r.featureId] = (live.usesSpent?.[r.featureId] ?? 0) + 1;
      recovered = { featureId: r.featureId, name: r.name, levels: [...recover].sort((a, b) => b - a) };
    }
    if (!dice) return emit({ type: 'character.rested', kind, hp: live.hp, hitDice: live.hitDice, slotsUsed, usesSpent, ...(recovered ? { recovered } : {}) });
    /* Each die: its roll + the Constitution modifier, never less than 0. */
    const con = abilityMod(sheet.abilities.con);
    /* Mixed hit dice (multiclassing): the largest are taken as spent first. */
    const pool = sheet.hitDice ?? [];
    const dieAt = (k: number) => pool[sheet.level - live.hitDice + k] ?? sheet.hitDie;
    const rolls = Array.from({ length: dice }, (_, k) => rng.int(dieAt(k)));
    const healed = rolls.reduce((t, r) => t + Math.max(0, r + con), 0);
    const hp = Math.min(liveMaxHp(s), live.hp + healed);
    return emit({
      type: 'character.rested',
      kind,
      hp,
      hitDice: live.hitDice - dice,
      slotsUsed,
      usesSpent,
      spent: { die: dieAt(0), rolls, healed: hp - live.hp },
      ...(recovered ? { recovered } : {}),
    });
  }
  if (live.hp === 0) fail('invalid', 'a long rest needs at least 1 hit point');
  /* A long rest gives back hit points, every slot and use, and half the character's hit dice (at least one). */
  const hitDice = Math.min(sheet.level, live.hitDice + Math.max(1, Math.floor(sheet.level / 2)));
  /* Wild Shape lasts no longer than a long rest: the druid wakes in its own shape. */
  if (live.form) emit({ type: 'form.left', targetId: s.id, reason: 'a long rest' });
  emit({ type: 'character.rested', kind, hp: liveMaxHp(s), hitDice, slotsUsed: freshSlots(), usesSpent });
  /* Companions made at a rest come whole again (destroyed ones too). */
  for (const comp of sheet.companions ?? [])
    if (comp.summon.when === 'rest' && live.pets?.[comp.id]) emit({ type: 'pet.set', targetId: s.id, key: comp.id, pet: null, reason: 'a long rest' });
}

/** The build after one change to what is carried. */
function inventoryChange(
  built: CharacterBuild,
  sheet: CharacterSheet,
  i: Extract<CharacterIntent, { type: 'character.inventory' }>,
  content: Content,
): CharacterBuild {
  if (i.op === 'dual') {
    if (typeof i.on !== 'boolean') fail('invalid', 'on is true or false');
    return { ...built, equipped: { ...built.equipped, dual: i.on } };
  }
  if (i.op === 'wield') {
    const w = sheet.wield;
    if (i.hand === 'melee' || i.hand === 'ranged' || i.hand === 'thrown') {
      if (!w?.[i.hand]?.length) fail('invalid', `${sheet.name} has no ${i.hand} weapon readied`);
    } else if (i.hand !== 'unarmed') fail('invalid', 'hand is melee, ranged, thrown or unarmed');
    return { ...built, equipped: { ...built.equipped, hand: i.hand } };
  }
  const itemId = typeof i.item === 'string' ? i.item : '';
  /* A new one of a kind, made from a plain weapon, armor or shield, or a custom item. */
  if (i.op === 'custom') {
    const w = content.weapons.find((x) => x.id === itemId);
    const a = content.armor.find((x) => x.id === itemId);
    if (itemId.includes('#') || (!w && !a && itemId !== CUSTOM_ITEM.id))
      fail('invalid', 'a custom item is made from a weapon, armor, a shield, or nothing (custom)');
    const mod = cleanMod(i.mod, w ? 'weapon' : a ? (a.category === 'shield' ? 'shield' : 'armor') : 'gear');
    if (typeof mod === 'string') fail('invalid', mod);
    if (!w && !a && !(mod as ItemMod).name) fail('invalid', 'a custom item needs a name');
    const inventory: NonNullable<CharacterBuild['inventory']> = (built.inventory ?? sheet.items.map((x) => ({ id: x.id, qty: x.qty }))).map((x) => ({ ...x }));
    if (inventory.length >= 200) fail('invalid', 'too many kinds of item');
    let n = 1;
    while (inventory.some((x) => x.id === `${itemId}#${n}`)) n++;
    inventory.push({ id: `${itemId}#${n}`, qty: 1, ...(plainMod(mod as ItemMod) ? {} : { mod: mod as ItemMod }) });
    /* Plain (a weapon with nothing changed): just one more of it. */
    if (plainMod(mod as ItemMod)) {
      inventory.pop();
      const at = inventory.find((x) => x.id === itemId);
      if (at) at.qty = Math.min(9999, at.qty + 1);
      else inventory.push({ id: itemId, qty: 1 });
    }
    return { ...built, inventory };
  }
  /* A character's own one-of-a-kind items are content too, while it carries them. */
  content = withGear(content, built.inventory);
  const weapon = content.weapons.find((w) => w.id === itemId);
  const armor = content.armor.find((a) => a.id === itemId);
  const name = weapon?.name ?? armor?.name ?? content.items.find((x) => x.id === itemId)?.name;
  /* An item the content no longer has (a magic item a brand now makes) may still be taken away. */
  if (!name && !(i.op === 'remove' && (built.inventory ?? sheet.items).some((x) => x.id === itemId))) fail('invalid', `unknown item "${itemId.slice(0, 80)}"`);
  /* The first change after finalizing makes the starting equipment the inventory. */
  const inventory: NonNullable<CharacterBuild['inventory']> = (built.inventory ?? sheet.items.map((x) => ({ id: x.id, qty: x.qty }))).map((x) => ({ ...x }));
  const equipped = { ...built.equipped };
  const held = sheet.items.find((x) => x.id === itemId);
  /* The melee and ranged sets, and the thrown set, as the sheet has them. */
  const weaponsAtHand = () => equipped.weapons ?? [...(sheet.wield?.melee ?? []), ...(sheet.wield?.ranged ?? [])];
  const thrownAtHand = () => equipped.thrown ?? sheet.wield?.thrown ?? [];
  const wornNow = () => equipped.worn ?? sheet.items.filter((x) => x.slot && x.equipped).map((x) => x.id);
  /* What was at hand or worn as one item is so as another (taken from its stack, or put back on it). */
  const swap = (from: string, to: string) => {
    const re = (ids: string[]) => ids.map((x) => (x === from ? to : x));
    if (equipped.armor === from || (equipped.armor === undefined && held?.kind === 'armor' && held.equipped)) equipped.armor = to;
    if (weaponsAtHand().includes(from)) equipped.weapons = re(weaponsAtHand());
    if (thrownAtHand().includes(from)) equipped.thrown = re(thrownAtHand());
  };
  if ((i.op === 'add' || i.op === 'set') && itemId.includes('#')) fail('invalid', `${name} is one of a kind`);
  switch (i.op) {
    case 'adjust': {
      if (!held) fail('invalid', `${sheet.name} has no ${name}`);
      const custom = baseItem(itemId) === CUSTOM_ITEM.id;
      if (!weapon && !armor && !custom) fail('invalid', 'only weapons, armor, shields and custom items are adjusted');
      const mod = cleanMod(i.mod, weapon ? 'weapon' : armor ? (armor.category === 'shield' ? 'shield' : 'armor') : 'gear');
      if (typeof mod === 'string') fail('invalid', mod);
      /* A custom item keeps its name: made plain, it would be nothing. */
      if (custom && !(mod as ItemMod).name) fail('invalid', 'a custom item needs a name; remove it to be rid of it');
      const at = inventory.find((x) => x.id === itemId)!;
      const base = baseItem(itemId);
      if (itemId.includes('#')) {
        if (!plainMod(mod as ItemMod)) {
          at.mod = mod as ItemMod;
          break;
        }
        /* Plain again: back on its stack. */
        inventory.splice(inventory.indexOf(at), 1);
        const stack = inventory.find((x) => x.id === base);
        if (stack) stack.qty += 1;
        else inventory.push({ id: base, qty: 1 });
        swap(itemId, base);
        break;
      }
      if (plainMod(mod as ItemMod)) break;
      if (inventory.length >= 200) fail('invalid', 'too many kinds of item');
      /* One off the stack, standing alone; the last one off takes its place at hand. */
      let n = 1;
      while (inventory.some((x) => x.id === `${base}#${n}`)) n++;
      const own = `${base}#${n}`;
      inventory.push({ id: own, qty: 1, mod: mod as ItemMod });
      at.qty -= 1;
      if (at.qty === 0) {
        inventory.splice(inventory.indexOf(at), 1);
        swap(itemId, own);
      }
      break;
    }
    case 'add': {
      const qty = i.qty ?? 1;
      if (!Number.isInteger(qty) || qty < 1 || qty > 999) fail('invalid', 'add 1 to 999 at a time');
      const at = inventory.find((x) => x.id === itemId);
      if (at) at.qty = Math.min(9999, at.qty + qty);
      else if (inventory.length >= 200) fail('invalid', 'too many kinds of item');
      else inventory.push({ id: itemId, qty });
      break;
    }
    case 'set': {
      const qty = i.qty;
      if (!Number.isInteger(qty) || qty < 0 || qty > 999_999) fail('invalid', 'set 0 to 999,999');
      /* Counted things only: weapons and armor are added and removed, so what is at hand follows. */
      if (weapon || armor) fail('invalid', `${name} is added or removed, not set`);
      const at = inventory.find((x) => x.id === itemId);
      if (at) at.qty = qty;
      else if (qty === 0) break;
      else if (inventory.length >= 200) fail('invalid', 'too many kinds of item');
      else inventory.push({ id: itemId, qty });
      if (qty === 0) {
        inventory.splice(inventory.indexOf(at!), 1);
        if (wornNow().includes(itemId)) equipped.worn = wornNow().filter((w) => w !== itemId);
      }
      break;
    }
    case 'remove': {
      const at = inventory.find((x) => x.id === itemId);
      if (!at) fail('invalid', `${sheet.name} has no ${name}`);
      const qty = i.qty ?? at!.qty;
      if (!Number.isInteger(qty) || qty < 1 || qty > at!.qty) fail('invalid', `remove 1 to ${at!.qty}`);
      at!.qty -= qty;
      if (at!.qty === 0) {
        inventory.splice(inventory.indexOf(at!), 1);
        /* Gone, so no longer worn or at hand. */
        if (equipped.armor === itemId) equipped.armor = null;
        if (weapon) {
          equipped.weapons = weaponsAtHand().filter((w) => w !== itemId);
          equipped.thrown = thrownAtHand().filter((w) => w !== itemId);
        }
        if (wornNow().includes(itemId)) equipped.worn = wornNow().filter((w) => w !== itemId);
      }
      break;
    }
    case 'equip': {
      if (!held) fail('invalid', `${sheet.name} has no ${name}`);
      if (typeof i.on !== 'boolean') fail('invalid', 'on is true or false');
      /* What is picked up goes in the hands, and puts away whatever it no longer fits beside: a two-handed weapon, the shield too. */
      const inHands = () => weaponsAtHand().flatMap((id) => content.weapons.filter((w) => w.id === id));
      if (weapon) {
        /* Which set: as asked, else a dart's is the thrown one, else its kind's. */
        const as = i.as ?? (throwOnly(weapon) ? 'thrown' : weapon.kind);
        if (as === 'thrown' && !weapon.properties.includes('thrown')) fail('invalid', `${name} is not thrown`);
        if (as !== 'thrown' && (as !== weapon.kind || throwOnly(weapon))) fail('invalid', `${name} is not a ${as} weapon`);
        const thrownSet = () => thrownAtHand().flatMap((id) => content.weapons.filter((w) => w.id === id));
        if (!i.on) {
          /* Put away: out of the set named, or out of every set. */
          if (!i.as || as !== 'thrown')
            equipped.weapons = inHands()
              .filter((w) => w.id !== itemId)
              .map((w) => w.id);
          if (!i.as || as === 'thrown')
            equipped.thrown = thrownSet()
              .filter((w) => w.id !== itemId)
              .map((w) => w.id);
        } else if (as === 'thrown') {
          let set = readyWeapon(thrownSet(), weapon);
          if (set.length === 1 && weapon.properties.includes('light') && (held?.qty ?? 0) >= 2) set = [weapon, weapon];
          equipped.thrown = set.map((w) => w.id);
          equipped.weapons = weaponsAtHand();
          equipped.hand = 'thrown';
        } else {
          /* The set of its kind takes it in, putting away what it no longer fits beside; it is taken in hand. */
          const now = inHands().filter((w) => w.id !== itemId);
          const same = now.filter((w) => w.kind === weapon.kind);
          const other = now.filter((w) => w.kind !== weapon.kind);
          let set = readyWeapon(same, weapon);
          /* Two of a light weapon, and no shield to hold: one in each hand. */
          const shieldCarried = sheet.items.some((x) => x.kind === 'shield' && x.equipped);
          if (set.length === 1 && weapon.properties.includes('light') && (held?.qty ?? 0) >= 2 && !shieldCarried) set = [weapon, weapon];
          equipped.weapons = [...other, ...set].map((w) => w.id);
          equipped.thrown = thrownAtHand();
          equipped.hand = weapon.kind;
        }
      } else if (armor?.category === 'shield') {
        equipped.shield = i.on;
      } else if (armor) {
        if (i.on) equipped.armor = itemId;
        else if (held!.equipped || equipped.armor === itemId) equipped.armor = null;
      } else if (held!.slot) {
        /* Put on: it takes its slot, and the oldest there makes room (rings: two). */
        const slot = held!.slot;
        const rest = wornNow().filter((w) => w !== itemId);
        if (!i.on) equipped.worn = rest;
        else {
          const there = rest.filter((w) => sheet.items.find((x) => x.id === w)?.slot === slot);
          const out = new Set(there.slice(0, Math.max(0, there.length - slotRoom(slot) + 1)));
          equipped.worn = [...rest.filter((w) => !out.has(w)), itemId];
        }
      } else fail('invalid', `${name} is not worn or wielded`);
      break;
    }
    default:
      fail('invalid', 'op is add, remove, set, equip, wield or dual');
  }
  return { ...built, inventory, equipped };
}

/** The events for a change of hit points by hand. */
/** Damage of a type, after the character's own resistance, immunity or vulnerability. */
function handAdjusted(sheet: NonNullable<CharacterState['sheet']>, type: DamageType, raw: number): Pick<DamageRecord, 'applied' | 'modifier'> {
  if (sheet.immune?.includes(type)) return { applied: 0, modifier: 'immune' };
  if (sheet.resist.includes(type)) return { applied: Math.floor(raw / 2), modifier: 'resisted' };
  return { applied: raw, modifier: 'none' };
}

function adjustHp(s: CharacterState, op: HpOp, amount: number, emit: (e: CharacterEvent) => void, typed?: { type: DamageType; amount: number }[]) {
  if (!HP_OPS.includes(op)) fail('invalid', 'op is damage, heal, temp, maxBonus or set');
  const live = s.live!;
  const id = s.id;
  const max = liveMaxHp(s);
  const base = s.sheet!.maxHp;
  const whole = (lo: number, hi: number, what: string) => {
    if (!Number.isInteger(amount) || amount < lo || amount > hi) fail('invalid', `${what} is a whole number from ${lo} to ${hi}`);
  };
  /* Back above 0 hit points: awake again, unless something else holds them asleep. */
  const wake = (hpBefore: number, hpAfter: number) => {
    const asleep = (live.effects ?? []).some((fx) => fx.conditions.includes('unconscious'));
    if (hpBefore === 0 && hpAfter > 0 && live.conditions.includes('unconscious') && !asleep)
      emit({ type: 'condition.removed', targetId: id, condition: 'unconscious' });
  };
  const set = (after: Partial<Vitals>, reason: string) => {
    const before = Object.fromEntries(
      Object.keys(after).map((k) => [k, structuredClone((live as unknown as Record<string, unknown>)[k] ?? 0)]),
    ) as Partial<Vitals>;
    emit({ type: 'vitals.set', targetId: id, before, after, cause: 'owner', reason });
  };

  switch (op) {
    case 'damage': {
      let parts: DamageRecord[] = [];
      if (typed !== undefined) {
        if (!Array.isArray(typed) || !typed.length || typed.length > 6) fail('invalid', 'damage is 1 to 6 parts');
        parts = typed.map((p) => {
          if (!DAMAGE_TYPES.includes(p?.type)) fail('invalid', `no damage type "${String(p?.type).slice(0, 20)}"`);
          if (!Number.isInteger(p.amount) || p.amount < 1 || p.amount > 10000) fail('invalid', 'each part is a whole number from 1 to 10000');
          return { type: p.type, dice: '', rolls: [], bonus: p.amount, raw: p.amount, ...handAdjusted(s.sheet!, p.type, p.amount) };
        });
        amount = parts.reduce((n, p) => n + p.applied, 0);
      } else whole(1, 10000, 'damage');
      if (live.death.dead) fail('invalid', `${s.sheet!.name} is dead`);
      const absorbed = Math.min(live.tempHp, amount);
      const toHp = amount - absorbed;
      const hpBefore = live.hp;
      const hpAfter = Math.max(0, hpBefore - toHp);
      emit({
        type: 'damage.dealt',
        sourceId: null,
        targetId: id,
        crit: false,
        parts,
        total: amount,
        tempHpBefore: live.tempHp,
        tempHpAfter: live.tempHp - absorbed,
        hpBefore,
        hpAfter,
      });
      if (toHp <= 0) return;
      if (hpBefore === 0) {
        /* Damage while dying: a failed death save, or death outright if it is massive. */
        if (toHp >= max) return emit({ type: 'death.outcome', creatureId: id, outcome: 'massive-damage' });
        const failures = Math.min(3, live.death.failures + 1);
        emit({ type: 'death.save', creatureId: id, cause: 'damage', roll: null, successes: live.death.successes, failures });
        if (failures >= 3) emit({ type: 'death.outcome', creatureId: id, outcome: 'dead' });
        return;
      }
      if (hpAfter > 0) return;
      if (toHp - hpBefore >= max) {
        emit({ type: 'creature.downed', creatureId: id, dying: false });
        return emit({ type: 'death.outcome', creatureId: id, outcome: 'massive-damage' });
      }
      emit({ type: 'creature.downed', creatureId: id, dying: true });
      /* Away from a scene there is no fight, so no prone: only unconscious. */
      if (!s.live!.conditions.includes('unconscious')) emit({ type: 'condition.added', targetId: id, condition: 'unconscious', sourceId: null });
      return;
    }
    case 'heal': {
      whole(1, 10000, 'healing');
      if (live.death.dead) fail('invalid', `${s.sheet!.name} is dead`);
      const hpAfter = Math.min(max, live.hp + amount);
      emit({ type: 'hp.healed', targetId: id, amount, hpBefore: live.hp, hpAfter });
      return wake(live.hp, hpAfter);
    }
    case 'temp':
      whole(0, 10000, 'temporary hit points');
      if (amount === live.tempHp) fail('invalid', `temporary hit points are already ${amount}`);
      return set({ tempHp: amount }, amount ? `temporary hit points ${amount}` : 'temporary hit points gone');
    case 'maxBonus': {
      whole(1 - base, 1000, 'the bonus to maximum hit points');
      const old = live.maxHpBonus ?? 0;
      if (amount === old) fail('invalid', `the bonus is already ${amount}`);
      const newMax = base + amount;
      /* A rise lifts current hit points with it (Aid); a fall only caps them. */
      const hp = amount > old ? live.hp + (amount - old) : Math.min(live.hp, newMax);
      const hpBefore = live.hp;
      set(
        hp === live.hp ? { maxHpBonus: amount } : { maxHpBonus: amount, hp },
        `hit point maximum ${newMax}${amount ? ` (${amount > 0 ? '+' : ''}${amount})` : ''}`,
      );
      return wake(hpBefore, hp);
    }
    case 'set': {
      whole(0, max, 'hit points');
      if (amount === live.hp) fail('invalid', `hit points are already ${amount}`);
      const hpBefore = live.hp;
      set({ hp: amount }, `hit points set to ${amount}`);
      return wake(hpBefore, amount);
    }
  }
}

/** A ruleset as people know it. */
export const rulesetName = (r: 'talents' | '5e' | undefined) => (r === 'talents' ? 'Graywatch' : '5e');

/** Checks a finalized character against a campaign's rules. */
export function campaignProblems(s: CharacterState, rules: CampaignRules = DEFAULT_RULES): string[] {
  const out: string[] = [];
  if (!s.sheet) return ['character is not finalized'];
  if (s.sheet.level !== rules.startingLevel) out.push(`campaign starts at level ${rules.startingLevel}`);
  if (s.build.abilities) out.push(...checkAbilities(s.build.abilities, s.rolled, rules).map((p) => p.message));
  const r = deriveSheet(s.build, { rolled: s.rolled, rules, levels: s.levels });
  out.push(...r.errors.map((p) => p.message), ...r.warnings.map((p) => p.message));
  return [...new Set(out)];
}
