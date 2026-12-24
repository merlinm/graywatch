import armorJson from './content/srd51/armor.json';
import backgroundsJson from './content/srd51/backgrounds.json';
import classLevelsJson from './content/srd51/class-levels.json';
import classesJson from './content/srd51/classes.json';
import featsJson from './content/srd51/feats.json';
import originalFeatsJson from './content/original/feats.json';
import originalBackgroundsJson from './content/original/backgrounds.json';
import itemsJson from './content/srd51/items.json';
import magicItemsJson from './content/srd51/magic-items.json';
import originalItemsJson from './content/original/items.json';
import introsJson from './content/original/intros.json';
import originalSubracesJson from './content/original/subraces.json';
import originalRacesJson from './content/original/races.json';
import originalSubclassesJson from './content/original/subclasses.json';
import { fromSource } from './sources';
import { deriveTalentSheet } from './talents/sheet';
import type { TalentStats } from './talents/types';
import listsJson from './content/srd51/lists.json';
import racesJson from './content/srd51/races.json';
import { WEAPONS, weaponAttack, weaponEffectsOf, type WeaponDef } from './content';
import { keptRolls, rollDice } from './dice';
import type { Rng } from './rng';
import { abilityMod, proficiencyBonus } from './rules';
import { SPELL_LIST, type SpellEntry } from './spells';
import { SIZE_FT } from './grid';
import {
  ABILITIES,
  type Ability,
  type Attack,
  type Condition,
  type Brand,
  ARMOR_BRANDS,
  BRAND_DICE,
  type ConditionalDamage,
  CREATURE_TYPES,
  DAMAGE_TYPES,
  ELEMENTS,
  type CreatureStats,
  type ItemMod,
  SHIELD_BRANDS,
  WEAPON_BRANDS,
  type CreatureTraits,
  type KengoTraits,
  type WizardSchool,
  type DamageType,
  type SaveThreat,
  type Spellcasting,
  type SpellGrant,
  DEFAULT_CAMPAIGN_ROLLS,
  type CampaignRolls,
  METAMAGIC,
  type Metamagic,
} from './types';

/* ================================================================== */
/* Content shapes. Everything a character gets is a Grant; everything */
/* a player decides is a Choice. Options can carry nested choices.    */
/* ================================================================== */

export interface FeatureGrant {
  id: string;
  name: string;
  summary: string;
  /** false: shown on the sheet, not yet enforced by the engine. */
  automated: boolean;
  /**
   * Uses between rests. The sheet works out the number: `max`, plus the
   * modifier of `plusMod` (Bardic Inspiration: Charisma, at least 1 in all),
   * plus `perLevel` for each class level (Lay on Hands: 1).
   */
  uses?: {
    max: number;
    per: 'short' | 'long';
    plusMod?: Ability;
    perLevel?: number;
    /** Plus the proficiency bonus, times this. */ pb?: number;
    /** Never fewer (default 1). */ atLeast?: number;
  };
  /** With GM (an uploaded class's): what using it costs and spends; the GM rules on what it does. */
  gm?: GmFeature;
  /** A pool other features spend (an uploaded class's resource): counted on the sheet, used through them. */
  resource?: boolean;
  /**
   * What an automated feature does to the sheet, beyond the ones it knows
   * by id. Generic keys (FeatureData) let new content automate without code.
   */
  data?: FeatureData;
}

/** A With GM feature: using it spends this, and the log says so for the GM to rule on. */
export interface GmFeature {
  /** What it takes in combat (none: free). */
  cost?: 'action' | 'bonus' | 'reaction' | 'none';
  /** The feature (or resource) whose uses it spends. */
  spends?: string;
  /** How many of them (default 1). */
  amount?: number;
  /** Dice it rolls when used, and what each result means: the line rolled goes in the log. */
  roll?: { dice: string; table: { from: number; to: number; text: string }[] };
}

/**
 * Generic feature effects the sheet applies. A later feature with the same
 * id replaces an earlier one, so a feature that grows is restated with
 * bigger numbers at the level it grows.
 */
/** A ranger archetype's feature (FeatureData.hunt): the Hunter's choices, Wyrmstalker's and Fogwalker's. */
export type HuntFeature =
  | 'giant-killer'
  | 'horde-breaker'
  | 'escape-horde'
  | 'multiattack-defense'
  | 'volley'
  | 'whirlwind'
  | 'scale-splitter'
  | 'bring-down'
  | 'mistwalk'
  | 'grey-stride'
  | 'ghost-shot';

/* House rule: what a race's darkvision becomes. */
export const DARK_EYES: FeatureGrant = {
  id: 'dark-eyes',
  name: 'Dark-Adapted Eyes',
  summary: 'House rule: no darkvision. Eyes made for the deep places are hard to dazzle or put out: advantage on saving throws against being blinded.',
  automated: true,
  data: { saveAdvantage: { vs: 'blinded' } },
};

const HUNT_KEY = {
  'giant-killer': 'giantKiller',
  'horde-breaker': 'hordeBreaker',
  'escape-horde': 'escapeHorde',
  'multiattack-defense': 'multiDefense',
  volley: 'volley',
  whirlwind: 'whirlwind',
  'scale-splitter': 'scaleSplitter',
  'bring-down': 'bringDown',
  'ghost-shot': 'ghostShot',
} as const;

export interface FeatureData {
  [key: string]: unknown;
  /** Armor class without armor: base + these abilities' modifiers (the best such formula counts). `noShield`: not with a shield either. */
  acFormula?: { base: number; add: Ability[]; noShield?: boolean };
  /** Added to armor class: always, only in armor, or only without it. */
  /** `monk-weapon`: no armor, no shield, and a monk weapon at hand (Kengo Guard). */
  acBonus?: { value: number; when?: 'armored' | 'unarmored' | 'monk-weapon' };
  /** Riders on attacks (weapon attacks and the unarmed strike), each feature its own. */
  weapon?: WeaponRider;
  /** Added to initiative: a number, or an ability's modifier (at least 0). */
  initiative?: number | Ability;
  /* What it does in play, on the map (CreatureTraits). */
  /** Advantage on saves: of these abilities (all when missing), against what (anything when missing). */
  saveAdvantage?: { abilities?: Ability[]; vs?: SaveThreat; unlessBlinded?: boolean };
  /** Advantage on ability checks (skills and tools too) made with these abilities. */
  checkAdvantage?: Ability[];
  /**
   * Spent spell slots won back at the end of a short rest (Arcane Recovery,
   * Natural Recovery): their levels adding up to half the class's level
   * (rounded up), none above `maxLevel`; once per the feature's uses.
   */
  slotRecovery?: { classId: string; maxLevel: number };
  /**
   * Divine Intervention: its d100 succeeds at or under the class's level.
   * Answered, its use stays spent through long rests (seven days: the GM
   * or the owner gives it back by hand).
   */
  divineIntervention?: { classId: string };
  /** Wild Shape: the highest challenge of beast it may become ("1/4"), and whether one with a flying or swimming speed. */
  wildShape?: { maxCr: string; fly: boolean; swim: boolean };
  lucky?: boolean;
  evasion?: boolean;
  initiativeAdvantage?: boolean;
  /** Healing spells of 1st level or higher add this plus the spell's level. */
  healBonus?: number;
  /**
   * An uploaded class's healing bonus: healing spells of 1st level or higher
   * heal this much more (plus the spell's level with `plusSpellLevel`), only
   * the listed spells or school's when given.
   */
  heal?: { amount: AmountSpec; plusSpellLevel?: boolean; spells?: string[]; school?: string };
  potentCantrip?: boolean;
  /** An ability's modifier on the damage of matching spells. `types: 'ancestor'`: a draconic sorcerer's ancestor's type. */
  spellDamage?: { school?: string; types?: DamageType[] | 'ancestor'; spells?: string[]; add?: Ability; dice?: string; eachHit?: boolean };
  /** Temporary hit points on dropping a hostile creature: this ability's modifier plus the character's level (at least 1). */
  tempHpOnKill?: Ability;
  noMagicSleep?: boolean;
  /** An original arcane school's feature (CreatureTraits.wizard): which one. */
  school?: Exclude<keyof WizardSchool, 'int' | 'dc'>;
  /** CreatureTraits.timeless, bonusDash and timeFlux. */
  timeless?: boolean;
  bonusDash?: boolean;
  timeFlux?: { dc: number; rangeFt: number };
  /** Song of the Dryad (CreatureTraits.dryadSong): how many dryads come, and whether each brings a dire wolf; later levels add to it. */
  dryadSong?: { count?: number; wolves?: boolean };
  /** A natural weapon the body gives (claws, a bite, antlers): one more attack, always proficient. `finesse`: Strength or Dexterity, the better. */
  natural?: {
    id: string;
    name: string;
    dice: string;
    type: DamageType;
    finesse?: boolean;
    /** Attacks with this ability (an uploaded class's): in place of Strength, or the better of Strength and Dexterity. */
    ability?: Ability;
    /** A ranged one: its range in feet (long range four times it). */
    rangeFt?: number;
    /** A rider of its own, on this attack only. */
    rider?: WeaponRider;
    /** Made as a bonus action, not with the Attack action. */
    bonus?: boolean;
  };
  /** Advantage on attacks against a creature one of its allies stands within 5 ft of (CreatureTraits.packTactics). */
  packTactics?: boolean;
  /** CreatureTraits.shadowMerge (One with Shadows). */
  shadowMerge?: boolean;
  /** CreatureTraits.ownLuck: the die (its uses are the feature's). */
  ownLuck?: { die: string };
  /** CreatureTraits.repel and spellRange (Repelling Blast, Eldritch Spear). */
  repel?: { spells: string[]; ft: number };
  spellRange?: { spells: string[]; ft: number };
  /** A spell it lets the character cast (Spellcasting.grants): with no slot (`free`), at a level; once per long rest (`per`); only on itself. */
  castSpell?: { spell: string; free?: boolean; per?: 'long' | 'short'; level?: number; self?: boolean };
  /** Oath of Thorns: CreatureTraits.scourgedZeal (the dice), offering, bearWounds and vigil. */
  scourgedZeal?: string;
  offering?: boolean;
  bearWounds?: boolean;
  vigil?: boolean;
  /** Oath of the Radiant Star: CreatureTraits.illuminatedBulwark, nova, guidingStar and gravity. */
  illuminatedBulwark?: boolean;
  nova?: boolean;
  guidingStar?: boolean;
  gravity?: boolean;
  /** Shackled Knight: CreatureTraits.bindingChain, forswornStrength and shackles. */
  bindingChain?: boolean;
  forswornStrength?: boolean;
  shackles?: boolean;
  /** Stormborn: CreatureTraits.livingConductor, arcStrike (the dice), rideLightning and eyeOfStorm. */
  livingConductor?: boolean;
  arcStrike?: string;
  rideLightning?: boolean;
  eyeOfStorm?: boolean;
  /** Siegebreaker: CreatureTraits.batteringRam, holdBreach and earthshaker. */
  batteringRam?: boolean;
  holdBreach?: boolean;
  earthshaker?: boolean;
  /** Tide Domain: CreatureTraits.tide (Riptide, Storm Surge). */
  tide?: 'riptide' | 'surge';
  /** Hearth Domain: CreatureTraits.hearth (Hearth's Welcome, Hearthfire, Banked Coals). */
  hearth?: 'welcome' | 'fire' | 'guard';
  /** Crossroads Domain: CreatureTraits.crossroads (Wrong Turn, Crossing). */
  crossroads?: 'turn' | 'crossing';
  /** Druid circles: CreatureTraits.circle (Ash, Stone, Wild Heart, Hive). */
  circle?: 'green' | 'phoenix' | 'stonefall' | 'unmoved' | 'aspect' | 'twin' | 'roar' | 'swarm' | 'jelly' | 'hive';
  /** Ranger archetypes: CreatureTraits.hunt (the Hunter's choices, Wyrmstalker, Fogwalker). */
  hunt?: HuntFeature;
  /** Executioner: CreatureTraits.executioner (Grim Tally with Heavy Hand, Cleave, Finishing Blow, Reap). */
  grimTally?: boolean;
  cleave?: boolean;
  finishingBlow?: boolean;
  reap?: boolean;
  /** Defender: CreatureTraits.defender (Shieldwall with Anchor, Shield Bash, Immovable, Shared Wounds, Last Stand). */
  shieldwall?: boolean;
  shieldBash?: boolean;
  immovable?: boolean;
  sharedWounds?: boolean;
  lastStand?: boolean;
  /** Sigil Knight: CreatureTraits.sigilKnight (the sigils; a wider burst; two lit at once). */
  sigils?: boolean;
  sigilBurstFt?: number;
  sigilSlots?: number;
  /** Fletchwarden: CreatureTraits.fletchwarden (marked shafts, Nock and Loose, waymarks, Storm of Shafts, the Fated Shaft). */
  markedShafts?: boolean;
  nockAndLoose?: boolean;
  waymarks?: boolean;
  stormOfShafts?: boolean;
  fatedShaft?: boolean;
  /** Way of the Iron Bell: CreatureTraits.ironBell (Resonance and Toll, Bronze Body, Great Bell). */
  resonance?: boolean;
  bronzeBody?: boolean;
  greatBell?: boolean;
  /** Way of the Lantern Moth: CreatureTraits.lanternMoth (Inner Lantern, Moth to the Flame, Flare). */
  lantern?: boolean;
  mothFlame?: boolean;
  flare?: boolean;
  /** Way of the Serpent: CreatureTraits.serpent (Venom Fang, Thousand Fangs). */
  venomFang?: boolean;
  thousandFangs?: boolean;
  /** Sunforged: CreatureTraits.noonHeat, sunstrike, dawnbreak and solarFlare. */
  noonHeat?: boolean;
  sunstrike?: boolean;
  dawnbreak?: boolean;
  solarFlare?: boolean;
  /** Paladin auras (CreatureTraits.auras). */
  auraProtection?: boolean;
  auraCourage?: boolean;
  auraDevotion?: boolean;
  /** Borrowed Moment: an Action Surge whose debt halves its speed until the end of its next turn (CreatureTraits.actionSurge). */
  borrowedMoment?: boolean;
  /** CreatureTraits.rewind (its uses are the feature's). */
  rewind?: boolean;
  /** CreatureTraits.pierceResist and thrallDrain (Withering Root). */
  pierceResist?: DamageType[];
  thrallDrain?: boolean;
  /** CreatureTraits.fireHunger, at the Charisma modifier (Hoard's Hunger). */
  fireHunger?: boolean;
  /** CreatureTraits.retaliate: the type, at this ability's modifier (Scales of the Wyrm). */
  retaliate?: { type: DamageType; ability: Ability };
  /** Pact of the Chain (CreatureTraits.pactChain). */
  pactChain?: boolean;
  /** More weapons (by id) that count as monk weapons for this character (Kengo Weapons). */
  monkWeapons?: string[];
  /** An action played like a spell that the feature gives (a dragonborn's breath: an id in MONSTER_ACTIONS), by Constitution. */
  action?: string;
  /** Kengo Disciple's techniques (CreatureTraits.kengo); features at later levels add to them. */
  kengo?: KengoTraits;
  immune?: DamageType[];
  conditionImmune?: Condition[];
  /** A creature or construct the feature brings (an uploaded class's): its stats as amounts, worked out on the sheet. */
  companion?: CompanionDef;
}

/** A companion's attack, as an uploaded class writes it: numbers as amounts of the owner's. */
export interface CompanionAttackDef {
  id: string;
  name: string;
  kind: 'melee' | 'ranged';
  reachFt?: number;
  rangeFt?: number;
  /** `spell`: the owner's spell attack; or an amount. */
  toHit: 'spell' | AmountSpec;
  dice: string;
  plus?: AmountSpec;
  type: DamageType;
  /** A save in place of an attack roll (an area): played With GM for now, from its words. */
  save?: { ability: Ability; dc: 'spell' | number; half?: boolean; area?: { shape: string; ft: number } };
}

/** How a companion comes, goes and acts (docs/homebrew-format.md, Companions). */
export interface CompanionDef {
  id: string;
  name: string;
  text: string;
  size: 'tiny' | 'small' | 'medium' | 'large' | 'huge';
  creatureType: string;
  ac: AmountSpec;
  hp: AmountSpec;
  speedFt: number;
  flyFt?: number;
  swimFt?: number;
  abilities: Record<Ability, number>;
  saves: Ability[];
  skills: string[];
  resist: DamageType[];
  immune: DamageType[];
  conditionImmune: Condition[];
  darkvisionFt?: number;
  attacks: CompanionAttackDef[];
  /** own-turn: its own initiative and turn; owner-turn: no place in the turn order, it acts in its owner's turn. */
  turn: 'own-turn' | 'owner-turn';
  /** owner-turn: what its attack costs its owner. */
  actCost: 'action' | 'bonus' | 'none';
  /** How it comes: at the end of a long rest, or by using the feature (with its cost and what it spends). */
  summon: { when: 'rest' | 'use'; cost: 'action' | 'bonus' | 'none'; spends?: string; amount?: number };
  /** How long it stays, in seconds; null: until destroyed. */
  lasts: number | null;
  limit: number;
  /** Bringing it back once destroyed: its cost, and what it spends (`spell-slot`: any spell slot). */
  rebuild?: { cost: 'action' | 'bonus' | 'none'; spends: string };
  /** A choice made each time it comes, each with its own attacks. */
  modes?: { id: string; name: string; text: string; attacks: CompanionAttackDef[] }[];
}

/** A companion as the sheet works it out at the owner's level: ready to stand on a map. */
export interface SheetCompanion {
  id: string;
  /** The feature that brings it. */
  featureId: string;
  name: string;
  text: string;
  stats: CreatureStats;
  skills: Record<string, number>;
  /** Attacks the engine does not play (saves, areas): for the GM, in words. */
  gmAttacks: string[];
  modes?: { id: string; name: string; text: string; attacks: Attack[]; gmAttacks: string[] }[];
  turn: CompanionDef['turn'];
  actCost: CompanionDef['actCost'];
  summon: CompanionDef['summon'];
  lasts: number | null;
  limit: number;
  rebuild?: CompanionDef['rebuild'];
}

/**
 * A number that grows with the character (an uploaded class's "amount"): the
 * parts added up, at the class level of the feature that has it.
 */
export interface AmountSpec {
  base?: number;
  /** Class level to number: the highest level reached counts. */
  byLevel?: Record<string, number>;
  mod?: Ability;
  /** The proficiency bonus, times this. */
  pb?: number;
  /** This many per class level (character level with `characterLevel`). */
  perLevel?: number;
  characterLevel?: boolean;
  atLeast?: number;
}

/** An amount's value for a character: its abilities' modifiers, its level in the class, its level in all, its proficiency bonus. */
export function resolveAmount(a: AmountSpec, at: { mods: Record<Ability, number>; classLevel: number; level: number; prof: number }): number {
  let table = 0;
  for (const [k, n] of Object.entries(a.byLevel ?? {})) if (Number(k) <= at.classLevel) table = n;
  const n = (a.base ?? 0) + table + (a.mod ? at.mods[a.mod] : 0) + (a.pb ?? 0) * at.prof + (a.perLevel ?? 0) * (a.characterLevel ? at.level : at.classLevel);
  return Math.max(a.atLeast ?? 0, n);
}

export interface WeaponRider {
  /** Only melee, or only ranged, attacks. */
  kind?: 'melee' | 'ranged';
  /** Only weapons with one of these properties ('finesse', 'heavy', 'thrown', …), 'unarmed' for the unarmed strike, or 'simple'/'martial'. */
  needs?: string[];
  /** Not with weapons that have one of these properties ('two-handed'). */
  not?: string[];
  toHit?: number;
  /** Added to the damage: a number, or an ability's modifier (at least 0). */
  damage?: number | Ability;
  /**
   * Extra damage dice: of their own type, or the weapon's. With `oncePerTurn`
   * or `when` they count only sometimes (Sneak Attack, Colossus Slayer).
   */
  extra?: { dice: string; type?: DamageType; oncePerTurn?: boolean; when?: ConditionalDamage['when'] };
  /** More weapon damage dice on a critical hit. */
  critDice?: number;
  /** Damage dice this low are rolled again once (Great Weapon Fighting: 2). */
  reroll?: number;
  /** Lowest natural d20 that crits. */
  critOn?: number;
  /** Extra melee reach, in feet. */
  reachFt?: number;
  /** Attack and damage with this ability's modifier in place of the weapon's (an uploaded class's); only when it is higher, with `ifHigher`. */
  ability?: Ability;
  ifHigher?: boolean;
}
export interface ItemGrant {
  id: string;
  qty?: number;
}
export interface Grants {
  abilityBonus?: Partial<Record<Ability, number>>;
  skills?: string[];
  languages?: string[];
  tools?: string[];
  weaponProf?: string[];
  armorProf?: string[];
  saveProfs?: Ability[];
  resist?: DamageType[];
  darkvisionFt?: number;
  hpPerLevel?: number;
  items?: ItemGrant[];
  features?: FeatureGrant[];
  /** Spells always prepared, not counted against the number prepared (a cleric's domain spells). */
  spells?: string[];
  /** Spells added to the class's list for this character to learn (a warlock patron's expanded spells). */
  spellList?: string[];
  /** Cantrips simply known (a lineage's), beside any chosen. */
  cantrips?: string[];
  /** The ability racial cantrips are cast with, for a character with no class casting (default Intelligence). */
  castingAbility?: Ability;
  /** Expertise in these skills or tools (an uploaded class's, given outright). */
  expertise?: string[];
}
/**
 * asi: an ability score improvement or a feat (the engine lays out the options, feats from Content.feats).
 * spell: a spell for a wizard's spellbook.
 */
export type ChoiceKind = 'skill' | 'language' | 'tool' | 'tool-or-language' | 'ability' | 'option' | 'weapon' | 'cantrip' | 'spell' | 'expertise' | 'asi';
export interface OptionDef {
  id: string;
  label: string;
  /** Where it comes from, when not the SRD ('original'): a subclass Graywatch made. */
  source?: string;
  /** A line about it, shown beside the choice. */
  summary?: string;
  grants?: Grants;
  choices?: ChoiceDef[];
  /** Minimum ability scores to take it (a feat's prerequisite), checked against the finished scores. */
  requires?: Partial<Record<Ability, number>>;
  /** Offered only from this level in the choice's class (`ChoiceDef.classId`). */
  minLevel?: number;
}
export interface ChoiceDef {
  id: string;
  label: string;
  kind: ChoiceKind;
  count: number;
  /**
   * Explicit ids, or a token: any | list:<name> | weapons:<simple|simple-melee|martial|martial-melee> |
   * spells:<class or any>:<min>-<max> | proficient (skills) | proficient+thieves-tools
   */
  from?: string[] | string;
  options?: OptionDef[];
  allowDuplicates?: boolean;
  /** For ability choices: what each pick adds (default 1). */
  amount?: number;
  /** This choice picks the subclass: later levels' bySubclass grants follow it. */
  subclass?: boolean;
  /** Spells chosen here stay known above the character's slots (a warlock's Mystic Arcanum). */
  beyondSlots?: boolean; /** An ability score improvement or a feat (set by the engine when it lays the choice out). */
  asi?: boolean;
  /** The class whose level its options' `minLevel` counts. */
  classId?: string;
  /** One pick may be traded for another each time that class gains a level (an uploaded class's growing pick). */
  swap?: boolean;
}
export interface RaceDef {
  id: string;
  name: string;
  /** Where it comes from, when not the SRD ('original'): a race Graywatch made. */
  source?: string;
  size: 'small' | 'medium';
  speedFt: number;
  grants: Grants;
  choices: ChoiceDef[];
  subraces: SubraceDef[];
  /** No subrace is needed: the race's own lineages are optional (Graywatch's, for races the SRD gives none). */
  subraceOptional?: boolean;
}
export interface SubraceDef {
  id: string;
  name: string;
  /** Where it comes from, when not the SRD ('original'), and a line about it. */
  source?: string;
  summary?: string;
  grants: Grants;
  choices?: ChoiceDef[];
  /** Traits of the race it takes the place of: features, resistances and choices, by id. */
  replaces?: { features?: string[]; resist?: DamageType[]; choices?: string[] };
}
export interface ClassDef {
  id: string;
  name: string;
  hitDie: number;
  saveProfs: Ability[];
  armorProf: string[];
  weaponProf: string[];
  tools: string[];
  spellcasting?: ClassCasting;
  /** A class that does not cast, whose subclasses may: the casting each brings, by subclass id. */
  subclassCasting?: Record<string, ClassCasting>;
  /** Taking this class as a second (or later) class: the scores it needs, and the few proficiencies it brings in place of its full set. */
  multiclass?: ClassMulticlass;
  levels: Record<string, ClassLevelDef>;
}

/** What multiclassing into a class asks and gives (SRD 5.1, Multiclassing). */
export interface ClassMulticlass {
  /** Each of these at least; with `requiresAny`, one of them (a fighter: Strength or Dexterity 13). */
  requires: Partial<Record<Ability, number>>;
  requiresAny?: boolean;
  grants: Grants;
  /** Picks it brings (a skill from the class's list, an instrument). */
  choices?: ChoiceDef[];
}

/** How a class casts spells. */
export interface ClassCasting {
  ability: Ability;
  /** The class spell list it draws on ("cleric", "wizard"). */
  list: string;
  /** Spell slots by class level (index 0 = 1st level), one number per spell level from 1st. A class with none at 1st level is a half caster when multiclassing. */
  slots: number[][];
  /**
   * Prepares each day from the whole class list (cleric, druid, paladin) or
   * from the spells in a spellbook (wizard); or knows a set of spells, chosen
   * as it levels, and casts any of them (bard, ranger, sorcerer, warlock).
   */
  prepares: 'list' | 'spellbook' | 'known';
  /** Prepares ability modifier + half its level, not its whole level (paladin). */
  halfLevel?: boolean;
  /** Pact Magic: every slot is the same level and comes back on a short rest (warlock). */
  pact?: boolean;
  /** With halfLevel: half its level rounded up, not down (an uploaded class's half-up casting). */
  roundUp?: boolean;
  /** Spells on its list beside the named list's (an uploaded class with a list of its own: `list` is then its own id). */
  spells?: string[];
  /** How its levels count toward a multiclassed character's slots; missing: full when it has slots at 1st level, else half. */
  multiclassAs?: 'full' | 'half' | 'half-up' | 'third' | 'none';
}
export interface ClassLevelDef {
  grants: Grants;
  choices: ChoiceDef[];
  /** What the level adds for each subclass, by the subclass option's id. */
  bySubclass?: Record<string, { grants?: Grants; choices?: ChoiceDef[] }>;
}
export interface FeatDef {
  id: string;
  name: string;
  /** What it does, in a line; where it comes from, when not the SRD ('original'). */
  summary?: string;
  source?: string;
  requires?: Partial<Record<Ability, number>>;
  grants: Grants;
  /** Picks the feat asks for (which ability it raises). */
  choices?: ChoiceDef[];
}
export interface BackgroundDef {
  id: string;
  name: string;
  source: string;
  /** Who such a character was, in a line. */
  summary?: string;
  grants: Grants;
  choices: ChoiceDef[];
}
export interface ArmorDef {
  id: string;
  name: string;
  category: 'light' | 'medium' | 'heavy' | 'shield';
  base: number;
  dexMax: number | null;
  strength: number;
  stealthDisadvantage: boolean;
  /** Where it comes from: see SOURCES. */
  source?: string;
  /** One made one of a kind (a character's own, `base#n`): its bonus to AC is in its base. */
  mod?: ItemMod;
}
interface Named {
  id: string;
  name: string;
}
/** Gear, packs and the like: anything carried that is not a weapon or armor. */
export interface ItemDef extends Named {
  /** Where it comes from: see SOURCES. */
  source?: string;
  category?: string;
  /** As the SRD prices it: "5 sp", "1,000 gp". */
  cost?: string;
  weightLb?: number;
  /** A pack: what is in it. */
  contents?: string[];
  /** A magic item. Shown on the sheet; its effects are played with the GM. */
  magic?: MagicInfo;
  /** Where it is worn, for a wondrous item or ring: two rings, one of each other. */
  slot?: WornSlot;
  /** One made one of a kind (a character's own custom item, `custom#n`): its name and notes. */
  mod?: ItemMod;
}
export type WornSlot = 'head' | 'neck' | 'shoulders' | 'hands' | 'waist' | 'feet' | 'ring';
/** How many of a slot can be worn at once. */
export const slotRoom = (slot: WornSlot) => (slot === 'ring' ? 2 : 1);
export interface MagicInfo {
  /** "wondrous item", "potion", "weapon (any sword)", ... */
  type: string;
  rarity: (typeof RARITIES)[number];
  /** true, or who may attune: "by a wizard". */
  attunement?: true | string;
  /** One line in Graywatch's own words. */
  summary: string;
}

export const RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary'] as const;

/* ================================================================== */
/* Items made one of a kind: a bonus, brands, a name of their own.     */
/* ================================================================== */

/** The plain item a one-of-a-kind item (`base#n`) was made from. */
export const baseItem = (id: string) => id.split('#')[0]!;

/** Whether an adjustment changes nothing: the item is plain again. */
export const plainMod = (m: ItemMod | null | undefined) => !m || (!m.name && !m.notes && !m.hit && !m.dmg && !m.ac && !m.brands?.length);

/**
 * A custom item: a thing of the table's own making, with no powers of its
 * own; each one carried (`custom#n`) has its name and notes. Not in the
 * content's lists: it is only ever made one of a kind.
 */
export const CUSTOM_ITEM: ItemDef = { id: 'custom', name: 'Custom item', category: 'custom' };

const signed = (n: number) => (n < 0 ? `${n}` : `+${n}`);

/** The words for a brand, as the sheet shows it. */
export function brandWords(b: Brand): string {
  switch (b.id) {
    case 'bane':
      return `Bane: +${b.dice} ${b.type} against ${b.types.join(', ')}`;
    case 'elemental':
      return `${b.element[0]!.toUpperCase()}${b.element.slice(1)}: +${b.dice} ${b.element}`;
    case 'holy-avenger':
      return 'Holy Avenger: +2d10 radiant against fiends and undead; drawn, its bearer and allies near have advantage on saves against magic';
    case 'vicious':
      return 'Vicious: 7 more damage on a natural 20';
    case 'life-stealing':
      return 'Life-stealing: on a natural 20, 3d6 more necrotic (not on constructs or undead) and as many temporary hit points';
    case 'wounding':
      return 'Wounding: once a turn a hit leaves a wound, 1d4 necrotic for each at the start of the target’s turns until a DC 15 Constitution save';
    case 'swift':
      return 'Swift: an attack with it as a bonus action';
    case 'defending':
      return 'Defending: once a turn, move some of its bonus to your AC until your next turn';
    case 'adamantine':
      return 'Adamantine: a critical hit on you is a normal hit';
    case 'mithral':
      return 'Mithral: no Strength needed, no disadvantage on stealth';
    case 'resistance':
      return `Resistance: ${b.type} damage halved`;
    case 'arrow-catching':
      return 'Arrow-catching: +2 AC against ranged attacks';
  }
}

/**
 * What an attack's weapon does beyond its numbers, each told by name: its
 * brands and its weapon effects. Bonuses to hit and damage are not told: they
 * are in its numbers. Empty: nothing to read up on (a bite, a plain weapon).
 */
export function attackNotes(a: Attack, items?: readonly { id: string; mod?: ItemMod }[]): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  const item = a.source ? items?.find((x) => x.id === a.source) : undefined;
  for (const b of item?.mod?.brands ?? []) {
    const words = brandWords(b);
    const at = words.indexOf(': ');
    out.push(at < 0 ? { name: words, text: '' } : { name: words.slice(0, at), text: `${words.charAt(at + 2).toUpperCase()}${words.slice(at + 3)}.` });
  }
  /* Each says what it costs and that it comes back on a short rest. */
  if (!a.talent) for (const fx of weaponEffectsOf(a.source)) out.push({ name: fx.name, text: fx.summary });
  return out;
}

/** What an item is, for its brands: a weapon, body armor, or a shield. */
export type GearKind = 'weapon' | 'armor' | 'shield';
/** What an adjustment is checked as: gear (a custom item) takes a name and notes only. */
export type ModKind = GearKind | 'gear';

/** The brands each kind of item may carry. */
export const BRANDS_FOR: Record<GearKind, readonly Brand['id'][]> = { weapon: WEAPON_BRANDS, armor: ARMOR_BRANDS, shield: SHIELD_BRANDS };

/**
 * An adjustment checked and tidied (for a weapon, armor, a shield or gear; any, unsaid): a bonus of -5 to +5,
 * at most four brands, a name of up to 60 letters, notes of up to 500; or what is wrong with it.
 */
export function cleanMod(v: unknown, kind?: ModKind): ItemMod | string {
  if (v === null || v === undefined) return {};
  if (typeof v !== 'object' || Array.isArray(v)) return 'an adjustment is an object';
  const x = v as Record<string, unknown>;
  const out: ItemMod = {};
  if (x.name !== undefined && x.name !== null && x.name !== '') {
    if (typeof x.name !== 'string' || x.name.trim().length > 60) return 'a name is up to 60 letters';
    if (x.name.trim()) out.name = x.name.trim();
  }
  if (x.notes !== undefined && x.notes !== null && x.notes !== '') {
    if (typeof x.notes !== 'string' || x.notes.trim().length > 500) return 'notes are up to 500 letters';
    if (x.notes.trim()) out.notes = x.notes.trim();
  }
  if (kind === 'gear') {
    if (x.hit || x.dmg || x.ac) return 'a custom item has no bonuses';
    if (Array.isArray(x.brands) && x.brands.length) return 'a custom item has no brands';
    return out;
  }
  const bonus = (k: 'hit' | 'dmg' | 'ac') => {
    const n = x[k];
    if (n === undefined || n === null || n === 0) return null;
    if (!Number.isInteger(n) || (n as number) < -5 || (n as number) > 5) return `${k} is a whole number from -5 to +5`;
    out[k] = n as number;
    return null;
  };
  for (const k of kind === 'weapon' ? (['hit', 'dmg'] as const) : kind ? (['ac'] as const) : (['hit', 'dmg', 'ac'] as const)) {
    const bad = bonus(k);
    if (bad) return bad;
  }
  if (kind === 'weapon' && x.ac) return 'a weapon has no AC bonus';
  if (kind && kind !== 'weapon' && (x.hit || x.dmg)) return 'armor has no bonus to hit or damage';
  if (x.brands !== undefined && x.brands !== null) {
    if (!Array.isArray(x.brands) || x.brands.length > 4) return 'at most four brands';
    const brands: Brand[] = [];
    const dice = (d: unknown) => (BRAND_DICE as readonly unknown[]).includes(d);
    for (const b of x.brands as Record<string, unknown>[]) {
      const id = b?.id as Brand['id'];
      const all = [...WEAPON_BRANDS, ...ARMOR_BRANDS, ...SHIELD_BRANDS] as readonly unknown[];
      if (!all.includes(id)) return `a brand is one of ${all.join(', ')}`;
      if (kind && !BRANDS_FOR[kind].includes(id)) return `${id} is not a brand for ${kind === 'armor' ? 'armor' : `a ${kind}`}`;
      if (id !== 'bane' && brands.some((y) => y.id === id)) return `one ${id} brand is enough`;
      if (id === 'bane') {
        const types = Array.isArray(b.types) ? [...new Set(b.types)] : [];
        if (!types.length || types.length > 4 || !types.every((t) => (CREATURE_TYPES as readonly unknown[]).includes(t)))
          return 'a bane names one to four kinds of creature';
        if (!dice(b.dice)) return `a bane's dice are ${BRAND_DICE.join(', ')}`;
        if (!(DAMAGE_TYPES as readonly unknown[]).includes(b.type)) return `a bane's damage is one of ${DAMAGE_TYPES.join(', ')}`;
        brands.push({ id, types: types as string[], dice: b.dice as (typeof BRAND_DICE)[number], type: b.type as DamageType });
      } else if (id === 'elemental') {
        if (!(ELEMENTS as readonly unknown[]).includes(b.element)) return `an element is one of ${ELEMENTS.join(', ')}`;
        if (!dice(b.dice)) return `an element's dice are ${BRAND_DICE.join(', ')}`;
        brands.push({ id, element: b.element as (typeof ELEMENTS)[number], dice: b.dice as (typeof BRAND_DICE)[number] });
      } else if (id === 'resistance') {
        if (!(DAMAGE_TYPES as readonly unknown[]).includes(b.type)) return `a resistance is to one of ${DAMAGE_TYPES.join(', ')}`;
        brands.push({ id, type: b.type as DamageType });
      } else brands.push({ id } as Brand);
    }
    if (brands.length) out.brands = brands;
  }
  return out;
}

/** An item's name with its bonus: its own name, else the plain item's with the bonus after it ("Longsword +1"). */
export function moddedName(plain: string, m: ItemMod): string {
  if (m.name) return m.name;
  const hit = m.hit ?? 0;
  const dmg = m.dmg ?? 0;
  const bonus = m.ac ? ` ${signed(m.ac)}` : hit === dmg ? (hit ? ` ${signed(hit)}` : '') : ` (${signed(hit)} to hit, ${signed(dmg)} damage)`;
  const brand = m.brands?.some((b) => b.id === 'holy-avenger') ? ' (Holy Avenger)' : '';
  return `${plain}${bonus}${brand}`;
}

/** The content with a character's one-of-a-kind weapons, armor and custom items in it, each made from its plain item. */
export function withGear(content: Content, inventory: { id: string; mod?: ItemMod }[] | undefined): Content {
  const own = (inventory ?? []).filter((x) => x.id.includes('#') && x.mod);
  if (!own.length) return content;
  const weapons = [...content.weapons];
  const armor = [...content.armor];
  const items = [...content.items];
  for (const x of own) {
    const base = baseItem(x.id);
    const w = content.weapons.find((y) => y.id === base);
    const a = content.armor.find((y) => y.id === base);
    if (w) weapons.push({ ...w, id: x.id, name: moddedName(w.name, x.mod!), mod: x.mod });
    else if (a) {
      /* Mithral: no Strength needed, no disadvantage on stealth. */
      const mithral = x.mod!.brands?.some((b) => b.id === 'mithral');
      armor.push({
        ...a,
        id: x.id,
        name: moddedName(a.name, x.mod!),
        base: a.base + (x.mod!.ac ?? 0),
        mod: x.mod,
        ...(mithral ? { strength: 0, stealthDisadvantage: false } : {}),
      });
    } else if (base === CUSTOM_ITEM.id) items.push({ ...CUSTOM_ITEM, id: x.id, name: x.mod!.name ?? CUSTOM_ITEM.name, mod: x.mod });
  }
  return { ...content, weapons, armor, items };
}

/** An item's rarity for sorting and filtering: 'none' for anything not magic. */
export const itemRarity = (def: { magic?: MagicInfo }): MagicInfo['rarity'] | 'none' => def.magic?.rarity ?? 'none';

export interface Content {
  races: RaceDef[];
  classes: ClassDef[];
  backgrounds: BackgroundDef[];
  armor: ArmorDef[];
  weapons: readonly WeaponDef[];
  items: ItemDef[];
  skills: (Named & { ability: Ability })[];
  languages: (Named & { exotic: boolean })[];
  tools: (Named & { group: string })[];
  lists: Record<string, Named[]>;
  feats: FeatDef[];
  spells: readonly SpellEntry[];
}

/**
 * Graywatch's own subclasses for the SRD classes (content/original), by
 * class id: each with what it gives at each class level. The level that
 * picks the subclass takes it as one more option; later levels add it to
 * bySubclass.
 */
export interface OriginalSubclass {
  id: string;
  label: string;
  summary: string;
  levels: Record<string, { grants?: Grants; choices?: ChoiceDef[] }>;
}

export function withSubclasses(c: ClassDef, extra: readonly OriginalSubclass[], source: string): ClassDef {
  if (!extra.length) return c;
  const levels = structuredClone(c.levels);
  const at = Object.keys(levels).find((n) => levels[n]!.choices.some((ch) => ch.subclass));
  if (!at) throw new Error(`${c.id} has no subclass choice`);
  const pick = levels[at]!.choices.find((ch) => ch.subclass)!;
  for (const sc of extra) {
    if (pick.options!.some((o) => o.id === sc.id)) throw new Error(`${c.id}: subclass id ${sc.id} is taken`);
    const first = sc.levels[at] ?? {};
    pick.options!.push({
      id: sc.id,
      label: sc.label,
      source,
      summary: sc.summary,
      grants: first.grants ?? {},
      ...(first.choices ? { choices: first.choices } : {}),
    });
    for (const [n, l] of Object.entries(sc.levels)) {
      if (Number(n) < Number(at)) throw new Error(`${c.id}/${sc.id}: level ${n} is before the subclass is chosen`);
      if (n === at) continue;
      const lv = (levels[n] ??= { grants: {}, choices: [] });
      lv.bySubclass = { ...lv.bySubclass, [sc.id]: l };
    }
  }
  return { ...c, levels };
}

const ORIGINAL_SUBCLASSES = originalSubclassesJson as unknown as Record<string, OriginalSubclass[]>;

/**
 * Graywatch's own subraces join a race's. A race the SRD gives none (the
 * tiefling) takes them as optional lineages: the race as written stays a choice.
 */
export function withSubraces(r: RaceDef, extra: readonly SubraceDef[], source: string): RaceDef {
  if (!extra.length) return r;
  for (const x of extra) if (r.subraces.some((s) => s.id === x.id)) throw new Error(`${r.id}: subrace id ${x.id} is taken`);
  return {
    ...r,
    subraces: [...r.subraces, ...extra.map((x) => ({ ...x, source }))],
    ...(r.subraces.length ? {} : { subraceOptional: true }),
  };
}
const ORIGINAL_SUBRACES = originalSubracesJson as Record<string, SubraceDef[]>;

/** What a class is about, for a player choosing one: Graywatch's own words. */
export interface RaceIntro {
  tagline: string;
  intro: string;
  /** The beast-folk side with one; the SRD races have none. */
  faction?: FactionId;
  /** Why a race sides as it does, when that is not the whole story. */
  factionNote?: string;
}

export interface ClassIntro {
  tagline: string;
  primary: Ability[];
  intro: string;
}
const INTROS = introsJson as {
  classes: Record<string, ClassIntro>;
  subclasses: Record<string, string>;
  races: Record<string, RaceIntro>;
  subraces: Record<string, string>;
  factions: Record<FactionId, Faction>;
};
export const classIntro = (classId: string): ClassIntro | undefined => INTROS.classes[classId];
export const raceIntro = (raceId: string): RaceIntro | undefined => INTROS.races[raceId];

/** The two sides the beast-folk take: the Hearth (good) and the Fang (evil). */
export type FactionId = 'hearth' | 'fang';
export interface Faction {
  name: string;
  tagline: string;
  intro: string;
}
export const FACTIONS = INTROS.factions;

/** The SRD's subclasses get a one-line summary too, so every option in the picker has one. */
function withSummaries(c: ClassDef): ClassDef {
  for (const l of Object.values(c.levels)) for (const ch of l.choices) if (ch.subclass) for (const o of ch.options ?? []) o.summary ??= INTROS.subclasses[o.id];
  return c;
}

export const SRD_CONTENT: Content = {
  /* The SRD's subraces get a one-line summary; then Graywatch's own join them. */
  races: [
    ...(racesJson as RaceDef[]).map((r) =>
      withSubraces(
        { ...r, subraces: r.subraces.map((x) => ({ ...x, summary: x.summary ?? INTROS.subraces[x.id] })) },
        ORIGINAL_SUBRACES[r.id] ?? [],
        'original',
      ),
    ),
    /* Graywatch's own races: the beast-folk. */
    ...(originalRacesJson as RaceDef[]).map((r) => ({ ...r, source: 'original', subraces: r.subraces.map((x) => ({ ...x, source: 'original' })) })),
  ],
  /* Levels after 1st are kept in their own file and merged in; then Graywatch's own subclasses. */
  classes: (classesJson as ClassDef[]).map((c) =>
    withSubclasses(
      withSummaries(structuredClone({ ...c, levels: { ...c.levels, ...((classLevelsJson as Record<string, ClassDef['levels']>)[c.id] ?? {}) } })),
      ORIGINAL_SUBCLASSES[c.id] ?? [],
      'original',
    ),
  ),
  /* The SRD's Acolyte and the custom background, then Graywatch's own. */
  backgrounds: [...(backgroundsJson as BackgroundDef[]), ...(originalBackgroundsJson as BackgroundDef[])],
  armor: fromSource('srd51', armorJson as ArmorDef[]),
  weapons: WEAPONS,
  /* Each source's items, magic items listed after the gear. */
  items: [
    ...fromSource('srd51', itemsJson as ItemDef[]),
    ...fromSource('srd51', magicItemsJson as ItemDef[]),
    ...fromSource('original', originalItemsJson as ItemDef[]),
  ],
  skills: listsJson.skills as Content['skills'],
  languages: listsJson.languages,
  tools: listsJson.tools,
  lists: { wizardCantrips: listsJson.wizardCantrips },
  /* The SRD's one feat, then Graywatch's own. */
  feats: [...(featsJson as FeatDef[]), ...(originalFeatsJson as FeatDef[]).map((f) => ({ ...f, source: 'original' }))],
  spells: SPELL_LIST,
};

/* ================================================================== */
/* Build: only the player's answers. The sheet is always derived.     */
/* ================================================================== */

export type AbilityMethod = 'standard-array' | 'point-buy' | 'rolled';

export interface CharacterBuild {
  race: string | null;
  subrace: string | null;
  classId: string | null;
  background: string | null;
  abilities: { method: AbilityMethod; base: Record<Ability, number> } | null;
  /**
   * Racial ability bonuses: 'choose' puts the race's +2 and +1s on any
   * abilities, each on a different one (a house rule, not the SRD's);
   * 'standard' (or missing, as in builds made before it) uses the race's own.
   * A race with a bonus on every ability (the human) has nothing to move,
   * so 'choose' leaves it alone; 'two-one' trades it for +2 on one ability
   * and +1 on another (any other race: as 'choose').
   */
  racialBonuses?: 'standard' | 'choose' | 'two-one';
  /** Answers keyed by choice path, e.g. "class/skills" or "class/equip-2=weapon-shield/weapon". */
  choices: Record<string, string[]>;
  /**
   * The character levels at which its campaign gives a free feat, picked at
   * "free@<level>/feat". Set by the campaign, not the player; the picks stay
   * in `choices` when the character leaves, for when it comes back.
   */
  freeFeats?: number[];
  /**
   * Added last to each score, past the cap of 20 if need be: what play does to
   * a character that no rule here knows (a belt of giant strength, a curse, a wish). -10 to +10.
   */
  adjust?: Partial<Record<Ability, number>>;
  /**
   * Optional: which body armor to wear, whether to carry the shield, and which
   * weapons are readied (a melee set and a ranged weapon), and which of them
   * is in the hands (only those give attacks). Defaults: the best armor the
   * character is proficient with, the shield, the best weapon of each kind,
   * melee in the hands.
   */
  equipped?: {
    armor?: string | null;
    shield?: boolean;
    weapons?: string[];
    /** The thrown set: weapons readied for throwing (a dagger may stand here and in the melee set). */
    thrown?: string[];
    /** Wondrous items and rings put on, each in its slot. */
    worn?: string[];
    hand?: Wield;
    /** Off: the Attack action leaves the off hand's strike to be chosen. */ dual?: boolean;
  };
  /**
   * What is carried, once changed after finalizing (character.inventory);
   * until then the starting equipment the choices grant.
   */
  inventory?: { id: string; qty: number; mod?: ItemMod }[];
  details: {
    name: string;
    alignment?: string;
    appearance?: string;
    backstory?: string;
    /** Custom background: the player's name and feature text for it. */
    backgroundName?: string;
    backgroundFeature?: string;
    /** The effect around the portrait (a fire, an icy shimmer), by its id in the client's list; missing: none. */
    portraitFx?: string;
  };
  /** Spells prepared today (clerics, wizards; every preparing class's together); changed after finalizing with character.prepare. */
  prepared?: string[];
  /** The rules it is made by, chosen first and never changed; missing: 5e. */
  ruleset?: 'talents';
  /** The talents ruleset: the talents taken, in order. */
  talents?: string[];
  /**
   * Classes the owner uploaded that this character uses (or may level into),
   * as they stood when chosen: the character keeps its own snapshot, and the
   * owner opts in to a newer version (character.useClass). Never sent with a
   * draft save; only character.useClass changes it.
   */
  classes?: ClassDef[];
}

/** Content with these uploaded classes beside the built-in ones (a character's own snapshot of them). */
export function withClasses(content: Content, defs: readonly ClassDef[] | undefined): Content {
  if (!defs?.length) return content;
  return { ...content, classes: [...content.classes.filter((c) => !defs.some((d) => d.id === c.id)), ...defs] };
}

/** A class whose chosen subclass casts spells takes that casting as its own. */
function withSubclassCasting(content: Content, build: CharacterBuild): Content {
  if (!content.classes.some((c) => c.subclassCasting && !c.spellcasting)) return content;
  return {
    ...content,
    classes: content.classes.map((c) => {
      if (!c.subclassCasting || c.spellcasting) return c;
      const at = Object.entries(c.levels).find(([, l]) => l.choices?.some((ch) => ch.subclass));
      if (!at) return c;
      const ch = at[1].choices!.find((x) => x.subclass)!;
      const pick = build.choices[classLevelPrefix(c.id, Number(at[0]), c.id === build.classId) + ch.id]?.[0];
      const cc = pick ? c.subclassCasting[pick] : undefined;
      return cc ? { ...c, spellcasting: cc } : c;
    }),
  };
}

export const emptyBuild = (name = ''): CharacterBuild => ({
  race: null,
  subrace: null,
  classId: null,
  background: null,
  abilities: null,
  racialBonuses: 'choose',
  choices: {},
  details: { name },
});

/** Six sets of 4d6, lowest die dropped. Rolled once by the server and recorded in an event. */
export interface AbilityRoll {
  sets: { rolls: number[]; total: number }[];
}

export function rollAbilityScores(rng: Rng): AbilityRoll {
  return {
    sets: Array.from({ length: 6 }, () => {
      const r = rollDice('4d6kh3', rng);
      const t = r.terms[0] as { rolls: number[] };
      return { rolls: t.rolls, total: keptRolls(r).reduce((a, b) => a + b, 0) };
    }),
  };
}

export interface CampaignRules {
  /** The rules it is played by, chosen as it is made; missing: 5e. Only characters of the same ruleset join. */
  ruleset?: 'talents';
  abilityMethods: AbilityMethod[];
  startingLevel: number;
  approvalRequired: boolean;
  /** Content sources allowed, e.g. ['srd-5.1', 'graywatch']. */
  allowedSources: string[];
  allowCustomBackground: boolean;
  /** Milestone only for now: the GM grants levels. An XP variant may come later. */
  levelling: 'milestone';
  /** HP gained per level after 1st: rolled once by the server, the fixed average, or entered by the player. */
  hpPerLevel: 'rolled' | 'average' | 'entered';
  multiclassing: boolean;
  /** What players see of monster HP: 'descriptive' ("bloodied") or 'exact'. */
  monsterHp: 'descriptive' | 'exact';
  /** Reaction and save prompt timeout in seconds; null waits for an answer. */
  reactionTimeoutSec: number | null;
  /** Who rolls each kind of roll for players' characters: the server, the player, or as each player chooses. */
  rolls: CampaignRolls;
  /** Whether players may type in their own dice where they roll. */
  manualRolls: boolean;
  /** Character levels (1-20) at which each character in the campaign picks a feat for free, besides what its classes give. */
  freeFeats: number[];
}

export const DEFAULT_RULES: CampaignRules = {
  abilityMethods: ['standard-array', 'point-buy', 'rolled'],
  startingLevel: 1,
  approvalRequired: true,
  allowedSources: ['srd-5.1', 'graywatch'],
  allowCustomBackground: true,
  levelling: 'milestone',
  hpPerLevel: 'average',
  multiclassing: true,
  monsterHp: 'descriptive',
  reactionTimeoutSec: 60,
  rolls: DEFAULT_CAMPAIGN_ROLLS,
  manualRolls: true,
  freeFeats: [],
};

/** Free feat levels as given: whole numbers 1-20, each once, in order; null if not a list of them. */
export function freeFeatLevels(x: unknown): number[] | null {
  if (!Array.isArray(x) || x.length > 20 || !x.every((n) => Number.isInteger(n) && n >= 1 && n <= 20)) return null;
  return [...new Set(x as number[])].sort((a, b) => a - b);
}

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
export const POINT_BUY_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUY_BUDGET = 27;

/* ================================================================== */
/* Sheet                                                              */
/* ================================================================== */

export interface PendingChoice {
  id: string;
  label: string;
  kind: ChoiceKind | 'race' | 'subrace' | 'class' | 'background' | 'abilities' | 'name';
  count: number;
  /** `note`: a line about the option (a subclass's summary); `source`: where it comes from, when not the SRD. */
  options: { id: string; label: string; note?: string; source?: string; feature?: string }[];
  picked: string[];
  /** This choice picks the subclass. */
  subclass?: boolean;
  /** An ability score improvement or a feat: changeable from the sheet at any time. */
  asi?: boolean;
  /** One pick may be traded on levelling up in this class. */
  swap?: string;
}
/** A choice point with what it allows: for an editor to show and change. */
export interface ChoicePoint extends PendingChoice {
  allowDuplicates: boolean;
  /** Ability choices: what each pick adds. */
  amount: number;
}
export interface Problem {
  path: string;
  message: string;
  /** The picked option the problem is about, when it is one (a language you already have). */
  option?: string;
}

export interface SheetFeature extends FeatureGrant {
  source: string;
}

export interface AbilityParts {
  base: number;
  race: number;
  levels: number;
  adjust: number;
}
/** What is in the hands: the readied melee weapons, the readied ranged one, or none. */
export type Wield = 'melee' | 'ranged' | 'thrown' | 'unarmed';
/** A thrown weapon set apart from the ranged ones: one that is only thrown (a dart). */
export const throwOnly = (w: WeaponDef) => w.kind === 'ranged' && w.properties.includes('thrown');

/** What is wrong with armor being worn: no proficiency with it, or less Strength than it asks (`need`). */
export interface ArmorAlert {
  item: string;
  name: string;
  kind: 'proficiency' | 'strength';
  need?: number;
}

export interface CharacterSheet {
  name: string;
  level: number;
  race: string | null;
  subrace: string | null;
  classId: string | null;
  /** The subclass picked (Champion, Path of the Berserker); missing on sheets frozen before subclasses were tracked. */
  subclass?: string | null;
  /** Every class with its levels, in the order first taken; the first is `classId`. Missing on older sheets: one class at `level`. */
  classes?: SheetClass[];
  /** A multiclass character's hit dice, one per level, largest first (single-class sheets: `level` of `hitDie`). */
  hitDice?: number[];
  background: string | null;
  backgroundName: string | null;
  size: 'small' | 'medium';
  speedFt: number;
  darkvisionFt: number;
  abilities: Record<Ability, number>;
  /** Where each score comes from: base, race, levels and feats (after the cap of 20), and the adjustment. Missing on older sheets. */
  abilityParts?: Record<Ability, AbilityParts>;
  mods: Record<Ability, number>;
  profBonus: number;
  saveProfs: Ability[];
  saves: Record<Ability, number>;
  skills: Record<string, { ability: Ability; proficient: boolean; expertise: boolean; bonus: number }>;
  passivePerception: number;
  initiative: number;
  hitDie: number;
  maxHp: number;
  /** Attacks per Attack action (Extra Attack makes it 2). Missing on sheets frozen before it existed: read as 1. */
  attacksPerAction?: number;
  ac: { value: number; breakdown: string };
  armorWorn: string | null;
  shield: boolean;
  /** Armor or a shield worn against the rules: without proficiency, or without the Strength for it. Allowed, and said loudly. */
  armorAlerts?: ArmorAlert[];
  languages: string[];
  tools: string[];
  toolExpertise: string[];
  armorProf: string[];
  weaponProf: string[];
  resist: DamageType[];
  /** Damage and conditions its features make it immune to (Purity of Body). */
  immune?: DamageType[];
  conditionImmune?: Condition[];
  /** What its features do in play, on the map. */
  traits?: CreatureTraits;
  cantrips: string[];
  /** What the character can cast; null for none: the class's spells, and racial cantrips (high elf). */
  spellcasting: Spellcasting | null;
  /** A spellcasting class: what it prepares from and how many. Missing for other classes and older sheets. With two or more, the first. */
  casting?: SheetCasting | null;
  /** Every casting class's, when there are two or more (multiclassing). */
  castings?: SheetCasting[];
  attacks: (Attack & { source: string })[];
  /** The readied weapons and which are in the hands: the toggle between melee, ranged and unarmed. */
  wield?: {
    hand: Wield;
    melee: string[];
    ranged: string[];
    thrown: string[];
    /** A shield carried but set aside: the hands are full. */ shieldIdle?: boolean;
    /** A weapon in each hand: whether the Attack action brings the off hand's strike along. */ dual?: boolean;
  };
  features: SheetFeature[];
  items: SheetItem[];
  /** Creatures its features bring (an uploaded class's companions), worked out at its level. */
  companions?: SheetCompanion[];
  /** The talents ruleset: what it adds. Missing: a 5e character. */
  talents?: TalentStats;
}

export interface SheetClass {
  classId: string;
  level: number;
  /** The subclass's name, once picked. */
  subclass: string | null;
}

export interface SheetItem {
  id: string;
  name: string;
  qty: number;
  kind: 'weapon' | 'armor' | 'shield' | 'gear';
  /** Worn armor, a carried shield, a weapon at hand, a wondrous item or ring put on. */
  equipped: boolean;
  /** Where a wondrous item or ring is worn. */
  slot?: WornSlot;
  /** One made one of a kind: the plain item it was made from, and what makes it so. */
  base?: string;
  mod?: ItemMod;
}

export interface SheetCasting {
  /** The class it belongs to; missing on older sheets (the character's one class). */
  classId?: string;
  list: string;
  ability: Ability;
  prepares: 'list' | 'spellbook' | 'known';
  /** Slots come back on a short rest (Pact Magic). */
  pact?: boolean;
  /** The highest spell level the character has slots for. */
  maxSpellLevel: number;
  /** How many spells can be prepared: ability modifier + level, at least 1. For a class that knows its spells, how many it knows. */
  preparedMax: number;
  /** Prepared spells; for a class that knows its spells, every one it knows. */
  prepared: string[];
  /** Always prepared, not counted (domain spells). */
  always: string[];
  /** A wizard's spellbook, or the spells a class that knows its spells has learned. */
  spellbook: string[];
  /** What can be prepared now (nothing, for a class that knows its spells). */
  preparable: string[];
}

/** Class levels taken, in order; the first is the class chosen in the build. hp: what the level's hit die gave (unused for 1st level, which takes the maximum). */
export interface LevelTaken {
  classId: string;
  hp: number;
}

/** The highest level of a class that the content describes. */
export function maxClassLevel(cls: ClassDef): number {
  let n = 1;
  while (cls.levels[String(n + 1)]) n += 1;
  return n;
}

/** One level of a class or subclass, for a reader: what it brings. */
export interface ProgressionRow {
  level: number;
  /** `automated`: the engine plays it on the map; otherwise it is settled With GM. */
  features: { name: string; summary: string; automated: boolean }[];
  /** Choices made at this level ("Fighting style", "Ability score improvement"). */
  choices: string[];
  /** Spells it makes always ready, by id. */
  spells: string[];
  /** The class's highest spell slot level here (0: none yet). */
  slotLevel: number;
  /** This level picks the subclass. */
  subclass?: string;
}

/*
 * The choices worth a line in a level table: a style, a path, an improvement,
 * expertise, an arcanum. Starting gear, skills and the spells every caster
 * picks as it grows would only crowd it.
 */
const milestone = (c: ChoiceDef) =>
  !c.subclass && ((c.kind === 'option' && !/^equip-\d/.test(c.id)) || c.kind === 'asi' || c.kind === 'expertise' || !!c.beyondSlots);

/**
 * A class's levels as a table, or with `subclassId` the subclass's own: the
 * features each level adds (one that is restated as it grows appears again).
 */
export function progression(cls: ClassDef, subclassId?: string): ProgressionRow[] {
  const rows: ProgressionRow[] = [];
  const max = maxClassLevel(cls);
  for (let n = 1; n <= max; n += 1) {
    const l = cls.levels[String(n)]!;
    const pick = l.choices.find((ch) => ch.subclass);
    let g: Grants | undefined;
    let ch: ChoiceDef[] = [];
    if (subclassId === undefined) {
      g = l.grants;
      ch = l.choices;
    } else if (pick) {
      const o = pick.options?.find((x) => x.id === subclassId);
      g = o?.grants;
      ch = o?.choices ?? [];
    } else {
      g = l.bySubclass?.[subclassId]?.grants;
      ch = l.bySubclass?.[subclassId]?.choices ?? [];
    }
    const slots = cls.spellcasting?.slots[n - 1] ?? [];
    rows.push({
      level: n,
      features: (g?.features ?? []).map((f) => ({ name: f.name, summary: f.summary, automated: f.automated })),
      choices: ch.filter(milestone).map((c) => c.label),
      spells: [...(g?.spells ?? []), ...(g?.spellList ?? [])],
      slotLevel: slots.reduce((m, k, i) => (k > 0 ? i + 1 : m), 0),
      ...(pick && subclassId === undefined ? { subclass: pick.label } : {}),
    });
  }
  return subclassId === undefined ? rows : rows.filter((r) => r.features.length || r.choices.length || r.spells.length);
}

/** Where the feat a campaign gives at a character level is picked. */
export const freeFeatPath = (level: number) => `free@${level}/feat`;

/** Choices made for a class level after 1st are keyed "class@<level>/<choice>". */
export const levelChoicePrefix = (level: number) => (level === 1 ? 'class/' : `class@${level}/`);

/** The choices of one class level: the first class's as levelChoicePrefix; a class taken later "<class>@<its level>/" ("wizard@2/"). */
export const classLevelPrefix = (classId: string, classLevel: number, first: boolean) =>
  first ? levelChoicePrefix(classLevel) : `${classId.slice(classId.lastIndexOf(':') + 1)}@${classLevel}/`;

/** The class level the n-th character level (from 1) is, and the prefix of its choices. */
export function levelAt(levels: readonly { classId: string }[], n: number): { classId: string; classLevel: number; prefix: string } {
  const classId = levels[n - 1]!.classId;
  const classLevel = levels.slice(0, n).filter((l) => l.classId === classId).length;
  return { classId, classLevel, prefix: classLevelPrefix(classId, classLevel, classId === levels[0]!.classId) };
}

/** The most classes a character may have (multiclassing): a house limit, not the SRD's. */
export const MAX_CLASSES = 4;

/** Does a character meet a class's multiclassing scores? The unmet ones, in words, if not. */
export function multiclassShortfall(cls: ClassDef, abilities: Record<Ability, number>): string | null {
  const req = Object.entries(cls.multiclass?.requires ?? {}) as [Ability, number][];
  const short = req.filter(([a, n]) => abilities[a] < n);
  if (!short.length || (cls.multiclass?.requiresAny && short.length < req.length)) return null;
  const words = req.map(([a, n]) => `${ABILITY_NAMES[a]} ${n}`).join(cls.multiclass?.requiresAny ? ' or ' : ' and ');
  return `${cls.name} needs ${words} to multiclass (you have ${short.map(([a]) => `${ABILITY_NAMES[a]} ${abilities[a]}`).join(', ')})`;
}

export interface DeriveOptions {
  content?: Content;
  /** Levels taken (from the character's stream); none means a 1st-level draft. */
  levels?: LevelTaken[];
  rolled?: AbilityRoll | null;
  rules?: CampaignRules;
}

export interface DeriveResult {
  sheet: CharacterSheet;
  /** Not wrong, but outside the rules (multiclassing without the scores for it): the GM decides. */
  warnings: Problem[];
  /** Every choice the build offers, made or not, in order (race, class levels, background). */
  choices: ChoicePoint[];
  pending: PendingChoice[];
  errors: Problem[];
  /** True when nothing is pending and there are no errors: ready to finalize. */
  complete: boolean;
}

/** "race", "subrace/language", "class level 3"... as a player would say it. */
function sourceWords(source: string): string {
  const other = /^([a-z][\w-]*)@(\d+)\//.exec(source);
  const what = source.startsWith('class@')
    ? `class level ${source.slice(6).split('/')[0]}`
    : other && other[1] !== 'class'
      ? `${other[1]} level ${other[2]}`
      : source.split(/[/=]/)[0]!;
  return source.includes('/') ? `another ${what} choice` : `your ${what}`;
}

const ABILITY_NAMES: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

/** Pure: build (+ recorded rolls) → sheet, what's still to choose, and what's wrong. */
export function deriveSheet(build: CharacterBuild, opts: DeriveOptions = {}): DeriveResult {
  if (build.ruleset === 'talents') return deriveTalentSheet(build, opts, deriveSheet);
  const content = withGear(withSubclassCasting(withClasses(opts.content ?? SRD_CONTENT, build.classes), build), build.inventory);
  const rules = opts.rules ?? DEFAULT_RULES;
  const pending: PendingChoice[] = [];
  const choices: ChoicePoint[] = [];
  const errors: Problem[] = [];
  const label = labeller(content);

  const acc = {
    bonus: {} as Partial<Record<Ability, number>>,
    /* The part of `bonus` that comes from race or subrace; the rest is levels and feats. */
    raceBonus: {} as Partial<Record<Ability, number>>,
    skills: new Map<string, string[]>(),
    languages: new Map<string, string[]>(),
    tools: new Map<string, string[]>(),
    weaponProf: new Set<string>(),
    armorProf: new Set<string>(),
    saves: new Set<Ability>(),
    resist: new Set<DamageType>(),
    darkvision: 0,
    hpPerLevel: 0,
    items: [] as ItemGrant[],
    features: [] as SheetFeature[],
    cantrips: [] as string[],
    castingAbility: 'int' as Ability,
    spellbook: [] as string[],
    beyondSlots: [] as string[],
    spellList: [] as string[],
    always: [] as string[],
    expertise: [] as string[],
  };
  const deferred: { def: ChoiceDef; path: string }[] = [];
  /* Options taken that need minimum scores (feats), checked once the scores are known. */
  const requirements: { path: string; label: string; requires: Partial<Record<Ability, number>> }[] = [];

  const cls = content.classes.find((c) => c.id === build.classId);
  const level = Math.max(1, opts.levels?.length ?? 1);
  /* The class of each character level, in the order taken: the first class, then any taken later (multiclassing). */
  const taken = Array.from({ length: level }, (_, i) => opts.levels?.[i]?.classId ?? cls?.id ?? '');
  /* How many levels of each class the character has in all. */
  const finalLevels = new Map<string, number>();
  for (const id of taken) finalLevels.set(id, (finalLevels.get(id) ?? 0) + 1);
  /* The highest spell level a class's own table reaches at a class level. */
  const slotTop = (c: ClassDef | undefined, k: number) =>
    (c?.spellcasting?.slots[Math.min(k, c.spellcasting.slots.length) - 1] ?? []).reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
  /*
   * The class whose level is being worked through, for its spell list and
   * table (none for race and background). Each spell, cantrip and feature
   * picked is noted against it: its spellcasting ability, its class level.
   */
  let cur: ClassDef | undefined;
  const spellClass = new Map<string, string>();
  const featureClass = new Map<string, string>();
  /* A class that knows its spells can learn up to the level its slots reach now, whenever it changes one. */
  const maxSlotLevelOf = (c: ClassDef | undefined) => slotTop(c, finalLevels.get(c?.id ?? '') ?? 0);
  const addBonus = (a: Ability, n: number, source: string) => {
    acc.bonus[a] = (acc.bonus[a] ?? 0) + n;
    if (/^(race|subrace)\b/.test(source)) acc.raceBonus[a] = (acc.raceBonus[a] ?? 0) + n;
  };
  const note = (map: Map<string, string[]>, id: string, source: string) => map.set(id, [...(map.get(id) ?? []), source]);
  const grant = (g: Grants | undefined, source: string) => {
    if (!g) return;
    for (const [k, v] of Object.entries(g.abilityBonus ?? {})) addBonus(k as Ability, v ?? 0, source);
    for (const s of g.skills ?? []) note(acc.skills, s, source);
    for (const s of g.languages ?? []) note(acc.languages, s, source);
    for (const s of g.tools ?? []) note(acc.tools, s, source);
    for (const s of g.weaponProf ?? []) acc.weaponProf.add(s);
    for (const s of g.armorProf ?? []) acc.armorProf.add(s);
    for (const s of g.saveProfs ?? []) acc.saves.add(s);
    for (const s of g.resist ?? []) acc.resist.add(s);
    acc.darkvision = Math.max(acc.darkvision, g.darkvisionFt ?? 0);
    acc.hpPerLevel += g.hpPerLevel ?? 0;
    acc.items.push(...(g.items ?? []));
    for (const id of g.spells ?? []) if (!acc.always.includes(id)) acc.always.push(id);
    for (const id of g.spellList ?? []) if (!acc.spellList.includes(id)) acc.spellList.push(id);
    for (const id of g.cantrips ?? []) if (!acc.cantrips.includes(id)) acc.cantrips.push(id);
    if (cur) for (const id of [...(g.spells ?? []), ...(g.spellList ?? []), ...(g.cantrips ?? [])]) if (!spellClass.has(id)) spellClass.set(id, cur.id);
    if (cur) for (const f of g.features ?? []) featureClass.set(f.id, cur.id);
    if (g.castingAbility) acc.castingAbility = g.castingAbility;
    for (const id of g.expertise ?? []) if (!acc.expertise.includes(id)) acc.expertise.push(id);
    /* A later level's feature replaces an earlier one with the same id (Rage 3/day, Sneak Attack 2d6). */
    for (const f of g.features ?? []) acc.features = [...acc.features.filter((x) => x.id !== f.id), { ...f, source }];
  };

  /* A class's level now: options from a later level are not offered yet. */
  const levelIn = (classId: string) => (opts.levels?.length ? opts.levels.filter((l) => l.classId === classId).length : classId === build.classId ? 1 : 0);
  const optionsFor = (def: ChoiceDef): { id: string; label: string }[] => {
    if (def.kind === 'option')
      return (def.options ?? [])
        .filter((o) => !o.minLevel || !def.classId || o.minLevel <= levelIn(def.classId))
        .map((o) => ({
          id: o.id,
          label: o.label,
          /* With no summary of its own, an option that grants one feature (a pact boon, an invocation) reads as that feature. */
          ...(o.summary ? { note: o.summary } : o.grants?.features?.length === 1 ? { note: o.grants.features[0]!.summary } : {}),
          /* The one feature it grants: an option already had through another pick (an invocation) is not taken twice. */
          ...(o.grants?.features?.length === 1 ? { feature: o.grants.features[0]!.id } : {}),
          ...(o.source ? { source: o.source } : {}),
        }));
    const from = def.from ?? 'any';
    let ids: string[];
    if (Array.isArray(from)) ids = from;
    else if (from === 'any')
      ids =
        def.kind === 'skill'
          ? content.skills.map((s) => s.id)
          : def.kind === 'language'
            ? content.languages.map((s) => s.id)
            : def.kind === 'tool'
              ? content.tools.map((s) => s.id)
              : def.kind === 'tool-or-language'
                ? [...content.tools, ...content.languages].map((s) => s.id)
                : def.kind === 'ability'
                  ? [...ABILITIES]
                  : [];
    else if (from.startsWith('list:')) ids = (content.lists[from.slice(5)] ?? []).map((x) => x.id);
    else if (from.startsWith('weapons:')) {
      const [category, kind] = from.slice(8).split('-') as [string, string | undefined];
      ids = content.weapons.filter((w) => w.category === category && (!kind || w.kind === kind)).map((w) => w.id);
    } else if (from.startsWith('spells:')) {
      const [, list, range] = from.split(':');
      const [lo, top] = (range ?? '0-9').split('-').map(Number) as [number, number];
      const hi = def.kind === 'spell' && cur?.spellcasting?.prepares === 'known' && !def.beyondSlots ? Math.max(top, maxSlotLevelOf(cur)) : top;
      /* A class's own list, plus what its features add to it (a warlock patron's expanded spells). */
      const onList = (sp: SpellEntry) =>
        list === 'any' ||
        sp.classes.includes(list!) ||
        !!content.classes.find((c) => c.spellcasting?.list === list)?.spellcasting?.spells?.includes(sp.id) ||
        (list === cur?.spellcasting?.list && acc.spellList.includes(sp.id) && spellClass.get(sp.id) === cur!.id);
      ids = content.spells.filter((sp) => onList(sp) && sp.level >= lo && sp.level <= hi).map((sp) => sp.id);
    } else if (from === 'proficient') ids = [...acc.skills.keys()];
    else if (from === 'proficient+thieves-tools') ids = [...acc.skills.keys(), ...(acc.tools.has('thieves-tools') ? ['thieves-tools'] : [])];
    else ids = [];
    return ids.map((id) => ({ id, label: label(id) }));
  };

  const choose = (def: ChoiceDef, path: string) => {
    if (def.kind === 'expertise') {
      deferred.push({ def, path });
      return;
    }
    if (def.kind === 'asi') {
      resolveChoice(asiChoice(def, path), path);
      return;
    }
    resolveChoice(def, path);
  };

  /*
   * An ability score improvement or a feat. Picks made before feats existed
   * were the two abilities themselves: those still read as the improvement.
   */
  const asiChoice = (def: ChoiceDef, path: string): ChoiceDef => {
    const scores: ChoiceDef = {
      id: 'scores',
      label: 'Ability score improvement (+2 to one, or +1 to two)',
      kind: 'ability',
      count: 2,
      allowDuplicates: true,
      from: [...ABILITIES],
    };
    const picked = build.choices[path] ?? [];
    if (picked.length && picked.every((p) => (ABILITIES as readonly string[]).includes(p))) return { ...scores, id: def.id, asi: true };
    return {
      id: def.id,
      label: def.label || 'Ability score improvement or a feat',
      asi: true,
      kind: 'option',
      count: 1,
      options: [{ id: 'abilities', label: 'Ability score improvement: +2 to one score, or +1 to two', choices: [scores] }, ...featOptions()],
    };
  };

  /* A feat the campaign gives at a character level: any feat, and no ability score improvement in its place. */
  const freeFeat = (n: number): ChoiceDef => ({ id: 'feat', label: `Free feat (level ${n})`, asi: true, kind: 'option', count: 1, options: featOptions() });

  const featOptions = (): OptionDef[] =>
    content.feats.map((f) => {
      const req = Object.entries(f.requires ?? {}).map(([a, n]) => `${ABILITY_NAMES[a as Ability]} ${n}`);
      return {
        id: f.id,
        label: `Feat: ${f.name}${req.length ? ` (needs ${req.join(', ')})` : ''}`,
        requires: f.requires,
        ...(f.summary || f.grants.features?.[0] ? { summary: f.summary ?? f.grants.features![0]!.summary } : {}),
        ...(f.source ? { source: f.source } : {}),
        ...(f.choices ? { choices: f.choices } : {}),
        grants: { ...f.grants, features: (f.grants.features ?? []).map((x) => ({ ...x, data: { ...x.data, feat: true } })) },
      };
    });

  const resolveChoice = (def: ChoiceDef, path: string) => {
    const options = optionsFor(def);
    const picked = build.choices[path] ?? [];
    choices.push({
      id: path,
      label: def.label,
      ...(def.subclass ? { subclass: true } : {}),
      ...(def.asi ? { asi: true } : {}),
      ...(def.swap && def.classId ? { swap: def.classId } : {}),
      kind: def.kind,
      count: def.count,
      options,
      picked,
      allowDuplicates: !!def.allowDuplicates,
      amount: def.amount ?? 1,
    });
    if (picked.length < def.count) {
      pending.push({ id: path, label: def.label, ...(def.asi ? { asi: true } : {}), kind: def.kind, count: def.count, options, picked });
    }
    if (picked.length > def.count) errors.push({ path, message: `${def.label}: choose ${def.count}, not ${picked.length}` });
    if (!def.allowDuplicates && new Set(picked).size !== picked.length) errors.push({ path, message: `${def.label}: the same option is chosen twice` });
    const allowed = new Set(options.map((o) => o.id));
    for (const id of picked.slice(0, def.count)) {
      if (!allowed.has(id)) {
        errors.push({ path, message: `${def.label}: "${label(id)}" is not an option` });
        continue;
      }
      switch (def.kind) {
        case 'skill':
          note(acc.skills, id, path);
          break;
        case 'language':
          note(acc.languages, id, path);
          break;
        case 'tool':
          note(acc.tools, id, path);
          break;
        case 'tool-or-language':
          if (content.tools.some((t) => t.id === id)) note(acc.tools, id, path);
          else note(acc.languages, id, path);
          break;
        case 'ability':
          addBonus(id as Ability, def.amount ?? 1, path);
          break;
        case 'weapon':
          acc.items.push({ id });
          break;
        case 'cantrip':
          if (acc.cantrips.includes(id)) errors.push({ path, option: id, message: `you already know ${label(id)}: pick another cantrip` });
          acc.cantrips.push(id);
          if (cur && !spellClass.has(id)) spellClass.set(id, cur.id);
          break;
        case 'spell':
          if (acc.spellbook.includes(id) || acc.beyondSlots.includes(id))
            errors.push({
              path,
              option: id,
              message:
                cur?.spellcasting?.prepares === 'spellbook'
                  ? `${label(id)} is already in your spellbook: pick another spell`
                  : `you already know ${label(id)}: pick another spell`,
            });
          (def.beyondSlots ? acc.beyondSlots : acc.spellbook).push(id);
          if (cur && !spellClass.has(id)) spellClass.set(id, cur.id);
          break;
        case 'expertise':
          acc.expertise.push(id);
          break;
        case 'option': {
          const opt = def.options!.find((o) => o.id === id)!;
          if (opt.requires) requirements.push({ path, label: opt.label.replace(/ \(needs.*\)$/, ''), requires: opt.requires });
          /* The same invocation (or other feature) picked again at a later level gives nothing new. */
          const one = opt.grants?.features?.length === 1 ? opt.grants.features[0]!.id : null;
          if (one && acc.features.some((f) => f.id === one))
            errors.push({ path, option: id, message: `you already have ${opt.label.replace(/ \(.*\)$/, '')}: pick another` });
          grant(opt.grants, `${path}=${id}`);
          for (const child of opt.choices ?? []) choose(child, `${path}=${id}/${child.id}`);
          break;
        }
      }
    }
  };

  const top = (kind: PendingChoice['kind'], text: string, list: Named[]) =>
    pending.push({ id: kind, label: text, kind, count: 1, options: list.map((x) => ({ id: x.id, label: x.name })), picked: [] });

  /* Race and subrace */
  const race = content.races.find((r) => r.id === build.race);
  if (!build.race) top('race', 'Race', content.races);
  else if (!race) errors.push({ path: 'race', message: `unknown race "${build.race}"` });
  let subraceName: string | null = null;
  if (race) {
    const sub = race.subraces.find((s) => s.id === build.subrace);
    /*
     * Chosen racial bonuses: the race's and subrace's +2 and +1s (fixed or
     * chosen, as the half-elf's) become choices over all six abilities, each
     * on a different one. A human's +1 to everything leaves nothing to choose.
     */
    const bonusesOf = (g: Grants | undefined, cs: readonly ChoiceDef[] | undefined): number[] => [
      ...(Object.values(g?.abilityBonus ?? {}) as number[]),
      ...(cs ?? []).filter((c) => c.kind === 'ability').flatMap((c) => Array<number>(c.count).fill(c.amount ?? 1)),
    ];
    /*
     * Before a lineage is picked, its bonuses count too when every lineage
     * gives the same ones (a +1 each), so they can be placed straight away
     * and do not vanish meanwhile.
     */
    const lineageBonuses = (): number[] => {
      if (sub) return bonusesOf(sub.grants, sub.choices);
      if (race.subraceOptional || !race.subraces.length) return [];
      const each = race.subraces.map((x) =>
        bonusesOf(x.grants, x.choices)
          .sort((a, b) => a - b)
          .join(','),
      );
      return each.every((e) => e === each[0]) ? bonusesOf(race.subraces[0]!.grants, race.subraces[0]!.choices) : [];
    };
    const amounts = [...bonusesOf(race.grants, race.choices), ...lineageBonuses()];
    const everyOne = amounts.length >= ABILITIES.length;
    const flexible = build.racialBonuses === 'two-one' || (build.racialBonuses === 'choose' && !everyOne);
    /* What is put where the player likes: the race's own bonuses, or +2 and +1 in place of a bonus on every ability. */
    const flexAmounts = everyOne ? [2, 1] : amounts;
    const noBonus = (g: Grants): Grants => (flexible ? { ...g, abilityBonus: {} } : g);
    const keep = (c: ChoiceDef) => !flexible || c.kind !== 'ability';
    /*
     * House rule: no darkvision from race or lineage. Where one would give it, the eyes it came with are hard to
     * blind instead: advantage on saves against being blinded (once, however many grants spoke of darkvision).
     */
    let darkEyes = false;
    const darkless = (g: Grants): Grants => {
      if (!g.darkvisionFt) return g;
      const first = !darkEyes;
      darkEyes = true;
      return { ...g, darkvisionFt: 0, features: [...(g.features ?? []), ...(first ? [DARK_EYES] : [])] };
    };
    /* A lineage may take the place of some of the race's own traits. */
    const gone = sub?.replaces ?? {};
    const raceGrants: Grants = {
      ...race.grants,
      features: race.grants.features?.filter((f) => !gone.features?.includes(f.id)),
      resist: race.grants.resist?.filter((r) => !gone.resist?.includes(r)),
    };
    grant(noBonus(darkless(raceGrants)), 'race');
    for (const c of race.choices.filter(keep).filter((c) => !gone.choices?.includes(c.id))) choose(c, `race/${c.id}`);
    if (race.subraces.length) {
      if (!build.subrace) {
        if (!race.subraceOptional) top('subrace', `${race.name} subrace`, race.subraces);
      } else if (!sub) errors.push({ path: 'subrace', message: `"${build.subrace}" is not a ${race.name} subrace` });
      if (sub) {
        subraceName = sub.name;
        grant(noBonus(darkless(sub.grants)), 'subrace');
        for (const c of (sub.choices ?? []).filter(keep)) choose(c, `subrace/${c.id}`);
      }
    }
    if (flexible && flexAmounts.length) {
      const picked: string[] = [];
      for (const amount of [...new Set(flexAmounts)].sort((a, b) => b - a)) {
        const count = flexAmounts.filter((x) => x === amount).length;
        const path = `race/bonus-${amount}`;
        const text = count === 1 ? `+${amount} to one ability` : `+${amount} to ${count} abilities`;
        choose({ id: `bonus-${amount}`, label: text, kind: 'ability', count, from: [...ABILITIES], amount }, path);
        picked.push(...(build.choices[path] ?? []));
      }
      if (new Set(picked).size !== picked.length) errors.push({ path: 'race/bonus', message: 'each racial bonus goes on a different ability' });
    }
  }

  /*
   * Class: 1st level, then each level taken since, in order. A level of
   * another class (multiclassing) starts that class at its own 1st level:
   * its features, with only the few proficiencies multiclassing gives in
   * place of the class's full set, and no starting equipment.
   */
  let subclassName: string | null = null;
  const classLevels = new Map<string, number>();
  const freeAt = new Set(build.freeFeats ?? []);
  const subclassOf = new Map<string, { id: string; name: string }>();
  /* Where the picks of each source go ("class level 3" → "class@3/"), for the swaps of duplicate proficiencies. */
  const sourcePrefix = new Map<string, string>([['class', 'class/']]);
  if (!build.classId) top('class', 'Class', content.classes);
  else if (!cls) errors.push({ path: 'class', message: `unknown class "${build.classId}"` });
  if (cls) {
    grant({ saveProfs: cls.saveProfs, armorProf: cls.armorProf, weaponProf: cls.weaponProf, tools: cls.tools }, 'class');
    for (let n = 1; n <= level; n++) {
      const c = content.classes.find((x) => x.id === taken[n - 1]);
      if (!c) {
        errors.push({ path: 'class', message: `unknown class "${taken[n - 1]}"` });
        break;
      }
      const k = (classLevels.get(c.id) ?? 0) + 1;
      const l = c.levels[String(k)];
      if (!l) {
        errors.push({ path: 'class', message: `${c.name} level ${k} is not available yet` });
        break;
      }
      classLevels.set(c.id, k);
      cur = c;
      const first = c.id === cls.id;
      const prefix = classLevelPrefix(c.id, k, first);
      const source = first ? (k === 1 ? 'class' : `class level ${k}`) : `${c.name} level ${k}`;
      sourcePrefix.set(source, prefix);
      const sub = subclassOf.get(c.id);
      const extra = sub ? l.bySubclass?.[sub.id] : undefined;
      /* A new class: its multiclassing proficiencies, not its starting skills, tools and gear. */
      const joining = !first && k === 1;
      if (joining) grant(c.multiclass?.grants, source);
      grant(l.grants, source);
      grant(extra?.grants, source);
      const own = joining ? l.choices.filter((ch) => !/^(skills|instruments|tool|weapon|equip-\d+)$/.test(ch.id)) : l.choices;
      if (joining) for (const ch of c.multiclass?.choices ?? []) choose(ch, `${prefix}${ch.id}`);
      for (const ch of own) {
        choose(ch, `${prefix}${ch.id}`);
        if (ch.subclass) {
          const id = build.choices[`${prefix}${ch.id}`]?.[0] ?? null;
          const opt = ch.options?.find((o) => o.id === id);
          if (opt) {
            subclassOf.set(c.id, { id: opt.id, name: opt.label });
            if (first) subclassName = opt.label;
          }
        }
      }
      for (const ch of extra?.choices ?? []) choose(ch, `${prefix}${sub!.id}-${ch.id}`);
      if (freeAt.has(n)) choose(freeFeat(n), freeFeatPath(n));
    }
    cur = undefined;
  }

  /* Background */
  const bg = content.backgrounds.find((b) => b.id === build.background);
  if (!build.background) top('background', 'Background', content.backgrounds);
  else if (!bg) errors.push({ path: 'background', message: `unknown background "${build.background}"` });
  if (bg) {
    if (!rules.allowedSources.includes(bg.source)) errors.push({ path: 'background', message: `${bg.name} is not allowed in this campaign` });
    if (bg.id === 'graywatch:background:custom') {
      if (!rules.allowCustomBackground) errors.push({ path: 'background', message: 'custom backgrounds are not allowed in this campaign' });
      if (!build.details.backgroundName?.trim()) errors.push({ path: 'details.backgroundName', message: 'give your custom background a name' });
    }
    grant(bg.grants, 'background');
    for (const c of bg.choices) choose(c, `background/${c.id}`);
  }

  for (const d of deferred) resolveChoice(d.def, d.path);

  /*
   * The same proficiency granted outright twice (a druid's herbalism kit and a
   * hedge healer's): the later grant becomes a pick of any other of that kind.
   * The pick sits with the later grant, so changing it clears the pick.
   */
  for (const [kind, map] of [
    ['skill', acc.skills],
    ['language', acc.languages],
    ['tool', acc.tools],
  ] as const)
    for (const [id, sources] of [...map]) {
      if (sources.length < 2 || sources.some((x) => x.includes('/'))) continue;
      map.set(id, sources.slice(0, 1));
      const later = sources[sources.length - 1]!;
      const prefix = sourcePrefix.get(later) ?? (['race', 'subrace', 'background'].includes(later) ? `${later}/` : 'swap/');
      const others = sources.slice(0, -1).map(sourceWords);
      resolveChoice(
        {
          id: `same-${kind}`,
          label: `A ${kind} in place of ${label(id)} (you have it already from ${others.join(' and ')})`,
          kind,
          count: sources.length - 1,
          from: 'any',
        },
        `${prefix}same-${kind}-${id}`,
      );
    }

  /* Duplicate proficiencies from two sources: the player should pick something else. */
  for (const [kind, map] of [
    ['skill', acc.skills],
    ['language', acc.languages],
    ['tool', acc.tools],
  ] as const)
    for (const [id, sources] of map)
      if (sources.length > 1) {
        /* Point at a choice (that is what can change), and say where the other one comes from in words. */
        const path = [...sources].reverse().find((x) => x.includes('/')) ?? sources[sources.length - 1]!;
        const others = sources.filter((x) => x !== path).map(sourceWords);
        errors.push({ path, option: id, message: `you already have ${label(id)} from ${others.join(' and ')}: pick a different ${kind}` });
      }

  /* Ability scores */
  const base = build.abilities?.base;
  if (!build.abilities) pending.push({ id: 'abilities', label: 'Ability scores', kind: 'abilities', count: 6, options: [], picked: [] });
  else errors.push(...checkAbilities(build.abilities, opts.rolled ?? null, rules));
  const abilities = {} as Record<Ability, number>;
  /*
   * Base, race, then levels and feats, which stop at 20; then the
   * adjustment, for what play does to a score (a magic belt, a curse), which may pass 20.
   */
  const abilityParts = {} as Record<Ability, AbilityParts>;
  for (const a of ABILITIES) {
    const b = base?.[a] ?? 10;
    const race = acc.raceBonus[a] ?? 0;
    const capped = Math.min(20, b + (acc.bonus[a] ?? 0));
    const adjust = build.adjust?.[a] ?? 0;
    if (!Number.isInteger(adjust) || Math.abs(adjust) > 10)
      errors.push({ path: 'adjust', message: `${ABILITY_NAMES[a]}: an adjustment is a whole number from -10 to +10` });
    abilities[a] = Math.max(1, Math.min(30, capped + adjust));
    abilityParts[a] = { base: b, race, levels: capped - b - race, adjust };
  }
  const mods = {} as Record<Ability, number>;
  for (const a of ABILITIES) mods[a] = abilityMod(abilities[a]);
  for (const r of requirements)
    for (const [a, min] of Object.entries(r.requires) as [Ability, number][])
      if (abilities[a] < min) errors.push({ path: r.path, message: `${r.label} needs ${ABILITY_NAMES[a]} ${min} (you have ${abilities[a]})` });

  if (!build.details.name?.trim()) pending.push({ id: 'name', label: 'Name', kind: 'name', count: 1, options: [], picked: [] });

  /* Derived numbers */
  const prof = proficiencyBonus(level);
  const saves = {} as Record<Ability, number>;
  for (const a of ABILITIES) saves[a] = mods[a] + (acc.saves.has(a) ? prof : 0);
  /*
   * Half the proficiency bonus on ability checks that don't already add it: Jack of All Trades (every ability, rounded down);
   * Remarkable Athlete (Strength, Dexterity and Constitution, rounded up). The best that applies.
   */
  const halfProfFor = (a: Ability) =>
    acc.features.reduce((best, f) => {
      const h = f.data?.halfProficiency as boolean | { abilities?: Ability[]; roundUp?: boolean } | undefined;
      if (!h) return best;
      if (typeof h === 'object' && h.abilities && !h.abilities.includes(a)) return best;
      return Math.max(best, typeof h === 'object' && h.roundUp ? Math.ceil(prof / 2) : Math.floor(prof / 2));
    }, 0);
  const skills: CharacterSheet['skills'] = {};
  for (const s of content.skills) {
    const proficient = acc.skills.has(s.id);
    const expertise = proficient && acc.expertise.includes(s.id);
    skills[s.id] = {
      ability: s.ability,
      proficient,
      expertise,
      bonus: mods[s.ability] + (proficient ? prof : halfProfFor(s.ability)) + (expertise ? prof : 0),
    };
  }
  const hitDie = cls?.hitDie ?? 8;
  const laterHp = (opts.levels ?? []).slice(1).reduce((t, l) => t + l.hp, 0);
  const maxHp = Math.max(level, hitDie + laterHp + (mods.con + acc.hpPerLevel) * level);

  /* Inventory */
  const itemName = (id: string) =>
    content.weapons.find((w) => w.id === id)?.name ?? content.armor.find((a) => a.id === id)?.name ?? content.items.find((i) => i.id === id)?.name ?? id;
  const inv = new Map<string, number>();
  for (const it of build.inventory ?? acc.items) inv.set(it.id, (inv.get(it.id) ?? 0) + (it.qty ?? 1));

  /* Monk weapons: shortswords, simple melee weapons that are neither two-handed nor heavy, and any a feature adds. */
  const extraMonk = new Set(acc.features.flatMap((f) => f.data?.monkWeapons ?? []));
  const monkWeapon = (w: WeaponDef) =>
    w.id === 'srd51:weapon:shortsword' ||
    extraMonk.has(w.id) ||
    (w.category === 'simple' && w.kind === 'melee' && !w.properties.includes('two-handed') && !w.properties.includes('heavy'));

  /* Armor class */
  const has = (fid: string) => acc.features.some((f) => f.id === fid);
  const attacksPerAction = Math.max(1, ...acc.features.map((f) => (typeof f.data?.attacksPerAction === 'number' ? f.data.attacksPerAction : 1)));
  const proficientArmor = (a: ArmorDef) => acc.armorProf.has(a.category);
  const ownedArmor = content.armor.filter((a) => inv.has(a.id) && a.category !== 'shield');
  const armorAc = (a: ArmorDef) => a.base + (a.dexMax === null ? mods.dex : Math.min(mods.dex, a.dexMax));
  let worn: ArmorDef | null = null;
  if (build.equipped?.armor !== undefined) {
    worn = build.equipped.armor ? (ownedArmor.find((a) => a.id === build.equipped!.armor) ?? null) : null;
    if (build.equipped.armor && !worn) errors.push({ path: 'equipped.armor', message: `you don't own ${itemName(build.equipped.armor)}` });
  } else {
    worn = ownedArmor.filter(proficientArmor).sort((a, b) => armorAc(b) - armorAc(a))[0] ?? null;
  }
  /* The shield: the best one carried (one made better than plain first). */
  const shieldDef =
    content.armor.filter((a) => a.category === 'shield' && inv.has(a.id)).sort((a, b) => b.base - a.base)[0] ??
    content.armor.find((a) => a.category === 'shield');
  /* Without proficiency, a shield is carried only when put on by hand (and said loudly); otherwise left aside. */
  const shieldProf = acc.armorProf.has('shield');
  const shieldCarried = !!shieldDef && inv.has(shieldDef.id) && build.equipped?.shield !== false && (shieldProf || build.equipped?.shield === true);
  /*
   * Readied weapons: a melee set and a ranged set, each one weapon or two
   * light ones (one in each hand). With none chosen, the best of each kind
   * carried (one-handed, where a shield is carried). Which set is in the
   * hands now is the wield: melee, ranged or unarmed (always possible); its
   * weapons alone give attacks.
   */
  const carried = [...inv.keys()].flatMap((id) => content.weapons.filter((w) => w.id === id));
  const readyMelee: WeaponDef[] = [];
  const readyRanged: WeaponDef[] = [];
  const readyThrown: WeaponDef[] = [];
  /* Average damage of a die like 1d12: what makes one weapon the better pick. */
  const avg = (w: WeaponDef) => {
    const [n, d] = w.damage.split('d').map(Number);
    return d ? (n! * (d + 1)) / 2 : n!;
  };
  const best = (ws: WeaponDef[]) =>
    [...ws].sort(
      (a, b) => (shieldCarried ? Number(a.properties.includes('two-handed')) - Number(b.properties.includes('two-handed')) : 0) || avg(b) - avg(a),
    )[0];
  /* Into a set where it fits, a pair only where two are carried. */
  const ready = (set: WeaponDef[], id: string) => {
    const w = carried.find((x) => x.id === id);
    if (w && set.filter((x) => x.id === id).length < (inv.get(id) ?? 0) && fitsHands(set, w)) set.push(w);
  };
  if (build.equipped?.weapons) {
    /* A dart (thrown, never swung) readied before the thrown set was its own goes there. */
    for (const id of build.equipped.weapons) {
      const w = carried.find((x) => x.id === id);
      if (w)
        ready(
          build.equipped.thrown
            ? w.kind === 'ranged'
              ? throwOnly(w)
                ? []
                : readyRanged
              : readyMelee
            : throwOnly(w)
              ? readyThrown
              : w.kind === 'ranged'
                ? readyRanged
                : readyMelee,
          id,
        );
    }
  } else {
    const melee = best(carried.filter((w) => w.kind === 'melee'));
    if (melee) readyMelee.push(melee);
    const ranged = best(carried.filter((w) => w.kind === 'ranged' && !throwOnly(w)));
    if (ranged) readyRanged.push(ranged);
  }
  if (build.equipped?.thrown) {
    for (const id of build.equipped.thrown) if (carried.find((x) => x.id === id)?.properties.includes('thrown')) ready(readyThrown, id);
  } else if (!readyThrown.length) {
    /*
     * None chosen: with no weapons chosen either, the best throwing weapon
     * carried, one not in the melee hand first; with weapons chosen before
     * the thrown set was its own, the readied melee one that can be thrown.
     */
    const throwing = carried.filter((w) => w.properties.includes('thrown'));
    const u = build.equipped?.weapons
      ? readyMelee.find((w) => w.properties.includes('thrown'))
      : (best(throwing.filter((w) => !readyMelee.some((x) => x.id === w.id))) ?? best(throwing));
    if (u) readyThrown.push(u);
  }
  const want = build.equipped?.hand;
  const hand: Wield =
    want === 'unarmed' || (want === 'ranged' && readyRanged.length) || (want === 'melee' && readyMelee.length) || (want === 'thrown' && readyThrown.length)
      ? want
      : readyMelee.length
        ? 'melee'
        : readyRanged.length
          ? 'ranged'
          : readyThrown.length
            ? 'thrown'
            : 'unarmed';
  const readied: WeaponDef[] = hand === 'melee' ? readyMelee : hand === 'ranged' ? readyRanged : hand === 'thrown' ? readyThrown : [];
  const weaponReadied = (id: string) => [...readyMelee, ...readyRanged, ...readyThrown].some((w) => w.id === id);
  /* The shield needs a free hand: two weapons, or a two-handed one of any kind, set it aside. */
  const handsFull = readied.length > 1 || readied.some((w) => w.properties.includes('two-handed'));
  const shield = shieldCarried && !handsFull;
  let acValue: number;
  const parts: string[] = [];
  if (worn) {
    acValue = armorAc(worn);
    parts.push(`${worn.name} ${worn.base}` + (worn.dexMax === 0 ? '' : ` + Dex ${Math.min(mods.dex, worn.dexMax ?? 99)}`));
  } else if (has('unarmored-defense-barbarian')) {
    acValue = 10 + mods.dex + mods.con;
    parts.push(`10 + Dex ${mods.dex} + Con ${mods.con} (Unarmored Defense)`);
  } else if (has('unarmored-defense-monk') && !shield) {
    acValue = 10 + mods.dex + mods.wis;
    parts.push(`10 + Dex ${mods.dex} + Wis ${mods.wis} (Unarmored Defense)`);
  } else if (has('draconic-resilience')) {
    acValue = 13 + mods.dex;
    parts.push(`13 + Dex ${mods.dex} (Draconic Resilience)`);
  } else {
    acValue = 10 + mods.dex;
    parts.push(`10 + Dex ${mods.dex}`);
  }
  /* Unarmored formulas from features' data: the best one counts, if it beats the rest. */
  if (!worn)
    for (const f of acc.features) {
      const fm = f.data?.acFormula;
      if (!fm || (fm.noShield && shield)) continue;
      const v = fm.base + fm.add.reduce((t, a) => t + mods[a], 0);
      if (v > acValue) {
        acValue = v;
        parts.length = 0;
        parts.push(`${fm.base}${fm.add.map((a) => ` + ${ABILITY_NAMES[a].slice(0, 3)} ${mods[a]}`).join('')} (${f.name})`);
      }
    }
  if (shield) {
    acValue += shieldDef!.base;
    parts.push(`${shieldDef!.mod ? shieldDef!.name.toLowerCase() : 'shield'} ${shieldDef!.base}`);
  }
  if (worn && has('style-defense')) {
    acValue += 1;
    parts.push('Defense 1');
  }
  for (const f of acc.features) {
    const b = f.data?.acBonus;
    if (!b || (b.when === 'armored' && !worn) || (b.when === 'unarmored' && worn)) continue;
    if (b.when === 'monk-weapon' && (worn || shield || !readied.some(monkWeapon))) continue;
    acValue += b.value;
    parts.push(`${f.name} ${b.value}`);
  }

  /* Armor worn against the rules is allowed; the sheet says so, and the player plays its rules. */
  const armorAlerts: ArmorAlert[] = [];
  if (worn && !proficientArmor(worn)) armorAlerts.push({ item: worn.id, name: worn.name, kind: 'proficiency' });
  if (shield && !shieldProf) armorAlerts.push({ item: shieldDef!.id, name: shieldDef!.name, kind: 'proficiency' });
  if (worn && worn.strength > abilities.str && !has('dwarf-speed')) armorAlerts.push({ item: worn.id, name: worn.name, kind: 'strength', need: worn.strength });
  /* Speed: heavy armor without the Strength for it costs 10 ft, except for dwarves. */
  let speedFt = race?.speedFt ?? 30;
  if (worn && worn.strength > abilities.str && !has('dwarf-speed')) speedFt -= 10;
  /* Speed from features: Fast Movement (not in heavy armor), Unarmored Movement (no armor, no shield). */
  for (const f of acc.features) {
    const bonus = f.data?.speedBonus;
    if (typeof bonus !== 'number') continue;
    const when = f.data?.speedWhen;
    if (when === 'unarmored' ? !worn && !shield : when === 'not-heavy' ? worn?.category !== 'heavy' : true) speedFt += bonus;
  }

  /* Attacks. Martial Arts: Dexterity if better, and its die if bigger, for unarmed strikes and monk weapons. */
  const martialDie = acc.features.find((f) => f.id === 'martial-arts')?.data?.die as string | undefined;
  const dieSize = (d: string) => Number(d.split('d')[1] ?? 1);
  const weaponProficient = (w: WeaponDef) => acc.weaponProf.has(w.category) || acc.weaponProf.has(w.id);
  const attacks: CharacterSheet['attacks'] = [];
  for (const w of new Set(readied)) {
    const who = { abilities, profBonus: prof, proficient: weaponProficient(w) };
    /* Martial Arts on a monk weapon: Dexterity in place of Strength if better, and its die if bigger. */
    const martial = (a: Attack): Attack => {
      if (!martialDie || !monkWeapon(w)) return a;
      /* Only a weapon swung with Strength: finesse and ranged weapons already use the better of the two, or Dexterity. */
      const lift = a.ability !== 'str' || w.properties.includes('finesse') ? 0 : Math.max(0, mods.dex - mods.str);
      return {
        ...a,
        ...(lift ? { ability: 'dex' as const } : {}),
        toHit: a.toHit + lift,
        damage: a.damage.map((d, i) => (i === 0 ? { ...d, bonus: d.bonus + lift, dice: dieSize(martialDie) > dieSize(d.dice) ? martialDie : d.dice } : d)),
      };
    };
    /* Its marks: a monk weapon (Whirlwind, Kengo Guard), a heavy one (Battering Ram). */
    const monk = { ...(monkWeapon(w) ? { monk: true } : {}), ...(w.properties.includes('heavy') ? { heavy: true } : {}) };
    /* Thrown: the weapon flies, at its range; a melee weapon thrown keeps its own ability (Strength, or the better with finesse). */
    if (hand === 'thrown') {
      const t: Attack =
        w.kind === 'melee'
          ? { ...weaponAttack(w, who), id: `${w.id.split(':').pop()}-thrown`, name: `${w.name} (thrown)`, kind: 'ranged', rangeFt: w.rangeFt }
          : weaponAttack(w, who);
      delete t.reachFt;
      if (w.kind === 'ranged' && has('style-archery')) t.toHit += 2;
      attacks.push({ ...t, ...monk, source: w.id });
      continue;
    }
    const main = martial(weaponAttack(w, who));
    if (main.kind === 'ranged' && has('style-archery')) main.toHit += 2;
    if (main.kind === 'melee' && has('style-dueling') && !w.properties.includes('two-handed'))
      main.damage = main.damage.map((d) => ({ ...d, bonus: d.bonus + 2 }));
    /*
     * Versatile: the grip follows the off hand. Free (no shield, no second weapon), it is held in both hands, the bigger die,
     * and that is its only attack (a hand comes off it for free, so one hand gains nothing; Dueling's +2 is let go, as rare).
     */
    if (w.versatile && !shieldCarried && readied.length === 1) {
      const two = martial(weaponAttack(w, who, { twoHanded: true }));
      attacks.push({ ...two, ...monk, id: `${two.id}-2h`, name: `${w.name} (two-handed)`, source: w.id });
    } else attacks.push({ ...main, ...monk, source: w.id });
  }
  /*
   * A weapon made one of a kind: its bonus to hit and damage, and its brands, on every attack made with it (swung,
   * thrown, two-handed). Bane and Holy Avenger only against their kinds of creature; Elemental on every hit.
   */
  for (const a of attacks) {
    const m = content.weapons.find((x) => x.id === a.source)?.mod;
    if (!m) continue;
    a.toHit += m.hit ?? 0;
    if (m.dmg) a.damage = a.damage.map((d, i) => (i === 0 ? { ...d, bonus: d.bonus + m.dmg! } : d));
    for (const [n, b] of (m.brands ?? []).entries()) {
      if (b.id === 'elemental') a.damage = [...a.damage, { dice: b.dice, bonus: 0, type: b.element }];
      const extra: ConditionalDamage | null =
        b.id === 'bane'
          ? { id: `bane-${n}`, name: 'Bane', dice: b.dice, type: b.type, vs: b.types }
          : b.id === 'holy-avenger'
            ? { id: 'holy-avenger', name: 'Holy Avenger', dice: '2d10', type: 'radiant', vs: ['fiend', 'undead'] }
            : b.id === 'vicious'
              ? { id: 'vicious', name: 'Vicious', dice: '7', natural20: true }
              : b.id === 'life-stealing'
                ? { id: 'life-stealing', name: 'Life-stealing', dice: '3d6', type: 'necrotic', natural20: true, lifeSteal: true, not: ['construct', 'undead'] }
                : b.id === 'wounding'
                  ? { id: 'wounding', name: 'Wounding', dice: '0', oncePerTurn: true, wound: true }
                  : null;
      if (extra) a.conditional = [...(a.conditional ?? []), extra];
    }
  }
  /* Swift: the weapon's attack again, as a bonus action (not thrown, nor two-handed: its plain swing or shot). */
  for (const a of [...attacks]) {
    const m = content.weapons.find((x) => x.id === a.source)?.mod;
    if (m?.brands?.some((b) => b.id === 'swift') && !a.id.endsWith('-thrown') && !a.id.endsWith('-2h') && !attacks.some((x) => x.id === `${a.id}-swift`))
      attacks.push({ ...a, id: `${a.id}-swift`, name: `${a.name} (Swift)`, bonusAction: true });
  }
  /* House rule: unarmed only when wielded so, save for a monk's Martial Arts, whose strikes go with a monk weapon. */
  if (hand === 'unarmed' || martialDie)
    attacks.push({
      id: 'unarmed',
      name: 'Unarmed strike',
      kind: 'melee',
      ability: martialDie && mods.dex > mods.str ? 'dex' : 'str',
      toHit: (martialDie ? Math.max(mods.str, mods.dex) : mods.str) + prof,
      reachFt: 5,
      damage: [{ dice: martialDie ?? '1', bonus: martialDie ? Math.max(mods.str, mods.dex) : mods.str, type: 'bludgeoning' }],
      monk: true,
      source: 'basic',
    });

  /* Natural weapons (claws, bites, antlers): count as unarmed strikes for riders. */
  /* Riders on an attack they fit, from features' data. */
  const modOrNumber = (v: number | Ability | undefined) => (typeof v === 'number' ? v : v ? Math.max(0, mods[v]) : 0);
  type SheetAttack = CharacterSheet['attacks'][number];
  const naturalRiders: [WeaponRider, SheetAttack, { id: string; name: string }][] = [];
  for (const f of acc.features) {
    const n = f.data?.natural;
    if (!n) continue;
    const ability: Ability = n.ability ?? (n.finesse && mods.dex > mods.str ? 'dex' : 'str');
    const mod = mods[ability];
    const a: SheetAttack = {
      id: n.id,
      name: n.name,
      kind: n.rangeFt ? 'ranged' : 'melee',
      ability,
      toHit: mod + prof,
      ...(n.rangeFt ? { rangeFt: [n.rangeFt, n.rangeFt * 4] as [number, number] } : { reachFt: 5 }),
      damage: [{ dice: n.dice, bonus: mod, type: n.type }],
      ...(n.bonus ? { bonusAction: true } : {}),
      source: 'natural',
    };
    attacks.push(a);
    if (n.rider) naturalRiders.push([n.rider, a, f]);
  }

  const ride = (r: WeaponRider, a: SheetAttack, f: { id: string; name: string }) => {
    /* Another ability: its modifier in place of the one the attack was made with (only if higher, with ifHigher). */
    if (r.ability && r.ability !== a.ability) {
      const was = mods[a.ability ?? (a.kind === 'ranged' ? 'dex' : 'str')];
      const delta = mods[r.ability] - was;
      if (!r.ifHigher || delta > 0) {
        a.ability = r.ability;
        a.toHit += delta;
        a.damage = a.damage.map((d, i) => (i === 0 ? { ...d, bonus: d.bonus + delta } : d));
      }
    }
    a.toHit += r.toHit ?? 0;
    const add = modOrNumber(r.damage);
    if (add) a.damage = a.damage.map((d, i) => (i === 0 ? { ...d, bonus: d.bonus + add } : d));
    if (r.extra && (r.extra.oncePerTurn || r.extra.when))
      a.conditional = [
        ...(a.conditional ?? []),
        {
          id: f.id,
          name: f.name,
          dice: r.extra.dice,
          ...(r.extra.type ? { type: r.extra.type } : {}),
          ...(r.extra.oncePerTurn ? { oncePerTurn: true } : {}),
          ...(r.extra.when ? { when: r.extra.when } : {}),
        },
      ];
    else if (r.extra) a.damage = [...a.damage, { dice: r.extra.dice, bonus: 0, type: r.extra.type ?? a.damage[0]?.type ?? 'bludgeoning' }];
    if (r.critDice) a.critExtraDice = (a.critExtraDice ?? 0) + r.critDice;
    if (r.reroll) a.rerollBelow = Math.max(a.rerollBelow ?? 0, r.reroll);
    /* Each feature that widens the critical range takes its own amount off: they stack (19 and 19 make 18). */
    if (r.critOn) a.critOn = (a.critOn ?? 20) - (20 - r.critOn);
    if (r.reachFt && a.kind === 'melee') a.reachFt = (a.reachFt ?? 5) + r.reachFt;
  };
  /* A natural weapon's own rider first: another ability goes before the riders every attack shares. */
  for (const [r, a, f] of naturalRiders) ride(r, a, f);
  for (const f of acc.features) {
    const r = f.data?.weapon;
    if (!r) continue;
    for (const a of attacks) {
      const w = content.weapons.find((x) => x.id === a.source);
      /* 'two-handed-grip': a two-handed weapon, or a versatile one held in both hands. */
      const props =
        a.source === 'basic' || a.source === 'natural'
          ? ['unarmed']
          : w
            ? [...w.properties, w.category, ...(w.properties.includes('two-handed') || a.id.endsWith('-2h') ? ['two-handed-grip'] : [])]
            : [];
      if (!w && a.source !== 'basic' && a.source !== 'natural') continue;
      if (r.kind && a.kind !== r.kind) continue;
      if (r.needs && !r.needs.some((p) => props.includes(p))) continue;
      if (r.not && r.not.some((p) => props.includes(p))) continue;
      ride(r, a, f);
    }
  }

  /*
   * Ambidextrous (a feat): the Two-Weapon Fighting style; with the style
   * already had, +1 to hit and damage with each weapon while one is held in
   * each hand.
   */
  const twoWeaponStyle = has('style-two-weapon') || has('ambidextrous');
  if (has('ambidextrous') && has('style-two-weapon') && readied.length === 2)
    for (const a of attacks)
      if (readied.some((w) => w.id === a.source) && !a.id.endsWith('-thrown') && !a.id.endsWith('-2h'))
        ride({ toHit: 1, damage: 1 }, a, { id: 'ambidextrous', name: 'Ambidextrous' });

  /* Crossbow Mechanic (a feat): every crossbow may hold two bolts (Attack.doubleLoad). */
  if (has('crossbow-mechanic'))
    for (const a of attacks)
      if (/crossbow/.test(a.source) && content.weapons.some((w) => w.id === a.source && w.properties.includes('loading'))) a.doubleLoad = true;

  /* A feature that grows with its class counts that class's levels, not the character's (Dark One's Blessing, Lay on Hands). */
  const levelFor = (featureId: string) => classLevels.get(featureClass.get(featureId) ?? '') ?? level;

  /* What features do in play: the map applies these (CreatureTraits). */
  const traits: CreatureTraits = {};
  /* A Defending weapon in hand: how much of its bonus may go to AC, and the attacks that give it up. */
  for (const w of readied) {
    if (!w.mod?.brands?.some((b) => b.id === 'defending') || traits.defending) continue;
    const ids = attacks.filter((a) => a.source === w.id).map((a) => a.id);
    const bonus = Math.max(0, w.mod.hit ?? 0);
    if (bonus && ids.length) traits.defending = { bonus, attackIds: ids };
  }
  /* Armor's brands while worn, a shield's while in use. */
  if (worn?.mod?.brands?.some((b) => b.id === 'adamantine')) traits.adamantine = true;
  for (const b of worn?.mod?.brands ?? []) if (b.id === 'resistance') acc.resist.add(b.type);
  if (shield && shieldDef?.mod?.brands?.some((b) => b.id === 'arrow-catching')) traits.arrowCatching = true;
  /* The adjusted gear in use, told as standing effects on the map: its bonus and its brands. */
  const inUse: { def: { name: string; mod?: ItemMod }; kind: 'weapon' | 'armor' | 'shield' }[] = [
    ...(worn ? [{ def: worn, kind: 'armor' as const }] : []),
    ...(shield && shieldDef ? [{ def: shieldDef, kind: 'shield' as const }] : []),
    ...readied.map((w) => ({ def: w, kind: 'weapon' as const })),
  ];
  for (const { def, kind } of inUse) {
    const m = def.mod;
    if (plainMod(m)) continue;
    const parts = [
      ...(m!.ac ? [`${signed(m!.ac)} AC`] : []),
      ...(m!.hit || m!.dmg ? [`${signed(m!.hit ?? 0)} to hit, ${signed(m!.dmg ?? 0)} damage`] : []),
      ...(m!.brands ?? []).map(brandWords),
    ];
    if (parts.length) (traits.gear ??= []).push({ name: def.name, kind, detail: parts.join('; ') });
  }
  /* A Holy Avenger drawn: its aura, 30 ft for a paladin of 17th level, else 10. */
  if (readied.some((w) => w.mod?.brands?.some((b) => b.id === 'holy-avenger')))
    traits.holyAura = { rangeFt: (classLevels.get('srd51:class:paladin') ?? 0) >= 17 ? 30 : 10 };
  /* A light weapon in each hand: the second one's attack, for the off hand's bonus-action strike. */
  if (readied.length === 2) {
    const off = readied[1]!;
    const offAttack = attacks.find((a) => a.source === off.id && !a.id.endsWith('-thrown') && !a.id.endsWith('-2h'));
    if (offAttack) traits.offHand = { attackId: offAttack.id, ...(twoWeaponStyle ? { fullDamage: true } : {}) };
  }
  const ancestor = acc.features.find((f) => typeof f.data?.damageType === 'string')?.data?.damageType as DamageType | undefined;
  /* A monk's base techniques: most of them need it unarmored and without a shield. */
  if (has('martial-arts') || has('ki')) {
    const unarmored = !worn && !shieldCarried;
    const lv = levelFor(has('ki') ? 'ki' : 'martial-arts');
    traits.monk = {
      level: lv,
      dc: 8 + prof + mods.wis,
      ...(has('martial-arts') && unarmored ? { martialArts: true } : {}),
      ...(has('ki') ? { ki: true } : {}),
      ...(has('deflect-missiles') ? { deflect: { amount: mods.dex + lv } } : {}),
      ...(has('stunning-strike') ? { stun: true } : {}),
      ...(has('slow-fall') ? { slowFall: true } : {}),
      ...(has('stillness-of-mind') ? { stillness: true } : {}),
      ...(has('ki-empowered-strikes') ? { empowered: true } : {}),
      ...(has('unarmored-movement-2') && unarmored ? { wallRun: true } : {}),
      ...(has('open-hand-technique') ? { openHand: true } : {}),
      ...(has('wholeness-of-body') ? { wholeness: { amount: 3 * lv } } : {}),
      ...(has('tranquility') ? { tranquility: true } : {}),
    };
  }
  for (const f of acc.features) {
    /* Cunning Action (house rule): Dash and Disengage cost nothing; Hide is the Stealth switch. */
    if (f.id === 'cunning-action') traits.cunning = true;
    if (f.id === 'uncanny-dodge') traits.uncannyDodge = true;
    if (f.id === 'fast-hands') traits.fastHands = true;
    if (f.id === 'guarded-stance') traits.guardedStance = true;
    if (f.id === 'vials-and-tinctures')
      traits.nightshade = {
        ...traits.nightshade,
        doses: prof,
        dc: 8 + prof + mods.dex,
        level: levelFor(f.id),
        ...(traits.nightshade?.lethal ? { lethal: true } : {}),
      };
    if (f.id === 'lethal-dose') traits.nightshade = { doses: prof, dc: 8 + prof + mods.dex, level: levelFor(f.id), ...traits.nightshade, lethal: true };
    if (f.id === 'vanishing-trick') traits.vanishing = true;
    if (f.id === 'bardic-inspiration') {
      const lv = levelFor('bardic-inspiration');
      traits.inspiration = { die: lv >= 15 ? 'd12' : lv >= 10 ? 'd10' : lv >= 5 ? 'd8' : 'd6' };
    }
    if (f.id === 'cutting-words') traits.cuttingWords = true;
    if (f.id === 'dances') traits.dances = { armored: !!worn && (worn.category === 'medium' || worn.category === 'heavy') };
    if (f.id === 'verses') traits.verses = acc.features.some((x) => x.id === 'encore') ? { radiusFt: 60, max: 2 } : { radiusFt: 30, max: 1 };
    if (f.id === 'masks') traits.masks = acc.features.some((x) => x.id === 'masterful-masks') ? { dcBonus: 2, rally: 3 } : { dcBonus: 0, rally: 1 };
    if (f.id === 'action-surge') traits.actionSurge = { featureId: f.id, name: f.name, uses: f.uses?.max ?? 1 };
    if (f.data?.borrowedMoment) traits.actionSurge = { featureId: f.id, name: f.name, uses: f.uses?.max ?? 1, debt: true };
    if (f.data?.rewind) traits.rewind = { featureId: f.id, name: f.name, uses: f.uses?.max ?? 1 };
    if (f.data?.pierceResist) traits.pierceResist = [...new Set([...(traits.pierceResist ?? []), ...f.data.pierceResist])];
    if (f.data?.thrallDrain) traits.thrallDrain = true;
    if (f.data?.scourgedZeal) traits.scourgedZeal = f.data.scourgedZeal;
    if (f.data?.offering) traits.offering = { amount: levelFor(f.id) };
    if (f.data?.bearWounds) traits.bearWounds = true;
    if (f.data?.vigil) traits.vigil = { amount: Math.max(1, mods.cha) };
    if (f.data?.illuminatedBulwark) traits.illuminatedBulwark = true;
    if (f.data?.nova) traits.nova = { bonus: levelFor(f.id) };
    if (f.data?.guidingStar) traits.guidingStar = { bonus: Math.max(1, mods.cha) + prof, dice: '1d8' };
    if (f.data?.gravity) traits.gravity = { rangeFt: levelFor(f.id) >= 18 ? 30 : 10 };
    if (f.data?.bindingChain) traits.bindingChain = true;
    if (f.data?.forswornStrength) traits.forswornStrength = { tempHp: levelFor(f.id) };
    if (f.data?.shackles) traits.shackles = { rangeFt: levelFor(f.id) >= 18 ? 30 : 10 };
    /* The barbarian's own: Rage and what rides on it. */
    if (f.id === 'rage') {
      const lv = levelFor(f.id);
      traits.rage = { damage: lv >= 16 ? 4 : lv >= 9 ? 3 : 2, uses: f.uses?.max ?? 2, heavy: worn?.category === 'heavy' };
    }
    if (f.id === 'reckless-attack') traits.reckless = true;
    if (f.id === 'relentless-rage') traits.relentless = true;
    if (f.id === 'feral-instinct') traits.feralInstinct = true;
    if (f.id === 'frenzy') traits.frenzy = true;
    if (f.id === 'mindless-rage') traits.mindlessRage = true;
    if (f.id === 'intimidating-presence') traits.intimidating = { dc: 8 + prof + mods.cha };
    if (f.data?.livingConductor) traits.livingConductor = true;
    if (f.data?.arcStrike) traits.arcStrike = { dice: f.data.arcStrike };
    if (f.data?.rideLightning) traits.rideLightning = { uses: f.uses?.max ?? 3, dc: 8 + prof + mods.con };
    if (f.data?.eyeOfStorm) traits.eyeOfStorm = { dc: 8 + prof + mods.con };
    if (f.data?.batteringRam) traits.batteringRam = { dc: 8 + prof + mods.str };
    if (f.data?.holdBreach) traits.holdBreach = true;
    if (f.data?.tide) {
      const tide = (traits.tide ??= { dc: 8 + prof + mods.wis });
      if (f.data.tide === 'riptide') tide.riptide = levelFor(f.id) >= 8 ? '3d8' : '2d8';
      if (f.data.tide === 'surge') tide.surge = true;
    }
    if (f.data?.hearth) {
      const hearth = (traits.hearth ??= { dc: 8 + prof + mods.wis });
      if (f.data.hearth === 'welcome') hearth.welcome = Math.max(1, mods.wis);
      if (f.data.hearth === 'fire') hearth.fire = levelFor(f.id) >= 8 ? '3d10' : '2d10';
      if (f.data.hearth === 'guard') hearth.guard = true;
    }
    if (f.data?.crossroads) {
      const way = (traits.crossroads ??= { dc: 8 + prof + mods.wis });
      if (f.data.crossroads === 'turn') way.turn = levelFor(f.id) >= 8 ? '3d8' : '2d8';
      if (f.data.crossroads === 'crossing') way.crossing = true;
    }
    if (f.data?.circle) {
      const ci = (traits.circle ??= { dc: 8 + prof + mods.wis, hit: prof + mods.wis, wis: mods.wis, level: levelFor(f.id) });
      const k = f.data.circle;
      if (k === 'green' || k === 'phoenix' || k === 'stonefall' || k === 'unmoved' || k === 'roar' || k === 'jelly') ci[k] = true;
      if (k === 'aspect') ci.aspects = Math.max(ci.aspects ?? 0, 1);
      if (k === 'twin') ci.aspects = 2;
      if (k === 'swarm') ci.swarms = Math.max(ci.swarms ?? 0, 1);
      if (k === 'hive') ci.swarms = 2;
    }
    if (f.data?.hunt) {
      const h = (traits.hunt ??= { dc: 8 + prof + mods.wis });
      const k = f.data.hunt;
      if (k === 'mistwalk') h.mistwalk = prof;
      else if (k === 'grey-stride') traits.bonusDisengage = true;
      else h[HUNT_KEY[k]] = true;
    }
    if (f.data?.earthshaker) traits.earthshaker = { uses: Math.max(1, mods.con), dc: 8 + prof + mods.str };
    if (f.data?.grimTally || f.data?.cleave || f.data?.finishingBlow || f.data?.reap) {
      const x = (traits.executioner ??= { tallyMax: prof, heavyHand: prof, cleave: false, finishing: false, reap: null });
      if (f.data.cleave) x.cleave = true;
      if (f.data.finishingBlow) x.finishing = true;
      if (f.data.reap) x.reap = { dc: 8 + prof + mods.str, hp: 20 };
    }
    if (f.data?.shieldwall || f.data?.shieldBash || f.data?.immovable || f.data?.sharedWounds || f.data?.lastStand) {
      const x = (traits.defender ??= { bash: null, immovable: false, sharedWounds: false, lastStand: 0 });
      if (f.data.shieldBash) x.bash = { dc: 8 + prof + mods.str };
      if (f.data.immovable) x.immovable = true;
      if (f.data.sharedWounds) x.sharedWounds = true;
      if (f.data.lastStand) x.lastStand = f.uses?.max ?? 1;
    }
    if (f.data?.sigils || f.data?.sigilBurstFt || f.data?.sigilSlots) {
      const x = (traits.sigilKnight ??= { dc: 8 + prof + Math.max(mods.str, mods.dex), burstFt: 5, slots: 1 });
      if (f.data.sigilBurstFt) x.burstFt = Math.max(x.burstFt, f.data.sigilBurstFt);
      if (f.data.sigilSlots) x.slots = Math.max(x.slots, f.data.sigilSlots);
    }
    if (f.data?.markedShafts || f.data?.nockAndLoose || f.data?.waymarks || f.data?.stormOfShafts || f.data?.fatedShaft) {
      const x = (traits.fletchwarden ??= { uses: 0, dc: 8 + prof + mods.dex, nockAndLoose: false, waymarks: false, storm: false, fated: false });
      if (f.data.markedShafts) x.uses = (f.uses?.max ?? 0) + (f.uses?.pb ?? 2) * prof;
      if (f.data.nockAndLoose) x.nockAndLoose = true;
      if (f.data.waymarks) x.waymarks = true;
      if (f.data.stormOfShafts) x.storm = true;
      if (f.data.fatedShaft) x.fated = true;
    }
    if (f.data?.noonHeat) traits.noonHeat = true;
    if (f.data?.sunstrike) traits.sunstrike = true;
    if (f.data?.dawnbreak) traits.dawnbreak = { amount: levelFor(f.id) };
    if (f.data?.solarFlare) traits.solarFlare = { dc: 8 + prof + mods.con };
    if (f.data?.resonance) traits.ironBell = { ...traits.ironBell, resonance: true };
    if (f.data?.bronzeBody) traits.ironBell = { ...traits.ironBell, bronze: { amount: Math.max(0, mods.wis) } };
    if (f.data?.greatBell) traits.ironBell = { ...traits.ironBell, greatBell: { uses: f.uses?.max ?? 1 } };
    if (f.data?.lantern) traits.lanternMoth = { ...traits.lanternMoth, lantern: true };
    if (f.data?.mothFlame) traits.lanternMoth = { ...traits.lanternMoth, moth: true };
    if (f.data?.flare) traits.lanternMoth = { ...traits.lanternMoth, flare: { uses: f.uses?.max ?? 1 } };
    if (f.data?.venomFang) traits.serpent = { ...traits.serpent, venom: true };
    if (f.data?.thousandFangs) traits.serpent = { ...traits.serpent, fangs: { uses: f.uses?.max ?? 1 } };
    /* The paladin's own: Divine Smite, Lay on Hands, Divine Sense, the auras, Devotion's Channel Divinity. */
    if (f.id === 'divine-smite') traits.divineSmite = true;
    /* The rogue's own: Reliable Talent. */
    if (f.id === 'reliable-talent') traits.reliableTalent = true;
    if (f.data?.divineIntervention) traits.divineIntervention = true;
    if (f.id === 'lands-stride') traits.landsStride = true;
    if (f.id === 'primeval-awareness') traits.primevalAwareness = true;
    if (f.id === 'hide-in-plain-sight') traits.camouflage = true;
    if (f.id === 'sculpt-spells') traits.sculptSpells = true;
    /* An original arcane school's features: each a flag; the Intelligence modifier and the save DC they go by. */
    if (f.data?.school) {
      const w = (traits.wizard ??= { int: Math.max(1, mods.int), dc: 8 + prof + mods.int });
      w[f.data.school] = true;
    }
    /* Wild Shape: the beasts allowed grow with the druid's level; it lasts half that level in hours. */
    const ws = f.data?.wildShape as FeatureData['wildShape'];
    if (ws) {
      const [n = '0', d = '1'] = ws.maxCr.split('/');
      traits.wildShape = {
        maxCr: Number(n) / Number(d),
        fly: ws.fly,
        swim: ws.swim,
        hours: Math.max(1, Math.floor(levelFor(f.id) / 2)),
        uses: f.uses?.max ?? 2,
      };
    }
    if (f.id === 'lay-on-hands') traits.layOnHands = { uses: levelFor(f.id), heal: Math.max(1, level + mods.wis + mods.cha) };
    if (f.id === 'divine-sense') traits.divineSense = { uses: Math.max(1, 1 + mods.cha) };
    if (f.id === 'aura-of-protection' || f.id === 'aura-of-courage' || f.id === 'aura-of-devotion') {
      const a = (traits.auras ??= { rangeFt: levelFor(f.id) >= 18 ? 30 : 10 });
      if (f.id === 'aura-of-protection') a.protection = Math.max(1, mods.cha);
      if (f.id === 'aura-of-courage') a.courage = true;
      if (f.id === 'aura-of-devotion') a.devotion = true;
    }
    if (f.id === 'preserve-life') traits.preserveLife = { pool: 5 * levelFor(f.id) };
    if (f.id === 'blessed-healer') traits.blessedHealer = true;
    if (f.id === 'sacred-weapon') traits.sacredWeapon = { bonus: Math.max(1, mods.cha) };
    if (f.id === 'turn-the-unholy') traits.turning = { name: 'Turn the Unholy', types: ['fiend', 'undead'], destroyCr: null };
    if (f.id === 'channel-divinity' && !traits.turning) {
      /* Destroy Undead: 1/2 at 5th cleric level, then 1, 2, 3, 4 at 8th, 11th, 14th and 17th. */
      const lv = levelFor(f.id);
      const destroyCr = !acc.features.some((x) => x.id === 'destroy-undead') ? null : lv >= 17 ? 4 : lv >= 14 ? 3 : lv >= 11 ? 2 : lv >= 8 ? 1 : 0.5;
      traits.turning = { name: 'Turn Undead', types: ['undead'], destroyCr };
    }
    if (f.data?.fireHunger) traits.fireHunger = { amount: Math.max(1, mods.cha), source: f.name };
    if (f.data?.retaliate) traits.retaliate = { type: f.data.retaliate.type, amount: Math.max(1, mods[f.data.retaliate.ability]), source: f.name };
    if (f.id === 'second-wind') traits.secondWind = { uses: f.uses?.max ?? 1, level: levelFor(f.id) };
    if (f.id === 'indomitable') traits.indomitable = { featureId: f.id, name: f.name, uses: f.uses?.max ?? 1 };
    if (f.id === 'chaos-channeler') traits.chaosChanneler = true;
    if (f.id.startsWith('metamagic-') && METAMAGIC.includes(f.id.slice(10) as Metamagic)) (traits.metamagic ??= []).push(f.id.slice(10) as Metamagic);
    if (f.id === 'elemental-affinity' && ancestor) traits.affinity = ancestor;
    if (f.id === 'blood-price')
      traits.bloodbound = {
        rite: acc.features.find((x) => x.id === 'crimson-rite')?.uses?.max ?? 0,
        iron: acc.features.some((x) => x.id === 'iron-in-the-blood'),
      };
    if (f.id === 'reflection')
      traits.mirrorsoul = { step: acc.features.some((x) => x.id === 'glass-step'), shatter: acc.features.some((x) => x.id === 'shatterpoint') };
    if (f.id === 'weave-staff')
      traits.weaver = {
        level: levelFor(f.id),
        static: acc.features.some((x) => x.id === 'weave-static'),
        siphon: acc.features.find((x) => x.id === 'weave-siphon')?.uses?.max ?? 0,
        steady: acc.features.some((x) => x.id === 'steady-hand'),
      };
    /* Protection wants a shield on the arm (not set aside); the others an open hand or none. */
    if (f.id === 'style-protection' && shield) traits.guard = { name: f.name, near: 'target' };
    if (f.id === 'guardians-instinct') traits.guard = { name: f.name, near: 'target' };
    const d = f.data;
    if (!d) continue;
    if (d.saveAdvantage) (traits.saveAdvantage ??= []).push({ ...d.saveAdvantage, source: f.name });
    if (d.checkAdvantage?.length) (traits.checkAdvantage ??= []).push({ abilities: [...d.checkAdvantage], source: f.name });
    if (d.lucky) traits.lucky = true;
    if (d.evasion) traits.evasion = true;
    if (d.initiativeAdvantage) traits.initiativeAdvantage = true;
    if (d.potentCantrip) traits.potentCantrip = true;
    if (d.noMagicSleep) traits.noMagicSleep = true;
    if (d.packTactics) traits.packTactics = true;
    if (d.pactChain) traits.pactChain = true;
    if (d.shadowMerge) traits.shadowMerge = true;
    if (d.ownLuck) traits.ownLuck = { featureId: f.id, name: f.name, die: d.ownLuck.die, uses: f.uses?.max ?? 1 };
    if (d.repel) traits.repel = { spells: [...d.repel.spells], ft: Math.max(traits.repel?.ft ?? 0, d.repel.ft) };
    if (d.spellRange) traits.spellRange = { spells: [...d.spellRange.spells], ft: Math.max(traits.spellRange?.ft ?? 0, d.spellRange.ft) };
    if (d.timeless) traits.timeless = true;
    if (d.bonusDash) traits.bonusDash = true;
    if (d.timeFlux) traits.timeFlux = { ...d.timeFlux };
    if (d.dryadSong) {
      const was = traits.dryadSong;
      traits.dryadSong = {
        count: Math.max(was?.count ?? 1, d.dryadSong.count ?? 1),
        wolves: !!was?.wolves || !!d.dryadSong.wolves,
        uses: f.uses?.max ?? was?.uses ?? 1,
      };
    }
    if (d.kengo) traits.kengo = { ...traits.kengo, ...structuredClone(d.kengo) };
    if (typeof d.healBonus === 'number') traits.healBonus = Math.max(traits.healBonus ?? 0, d.healBonus);
    if (d.heal) {
      const { amount, ...rest } = d.heal;
      (traits.healBonuses ??= []).push({ ...rest, bonus: resolveAmount(amount, { mods, classLevel: levelFor(f.id), level, prof }), source: f.name });
    }
    if (d.tempHpOnKill) {
      traits.tempHpOnKill = Math.max(1, mods[d.tempHpOnKill] + levelFor(f.id));
      traits.tempHpOnKillSource = f.name;
    }
    if (d.spellDamage) {
      const { add, types, ...rest } = d.spellDamage;
      const t = types === 'ancestor' ? (ancestor ? [ancestor] : null) : types;
      if (t !== null) (traits.spellDamage ??= []).push({ ...rest, ...(t ? { types: t } : {}), bonus: add ? Math.max(0, mods[add]) : 0, source: f.name });
    }
  }
  const immune = [...new Set(acc.features.flatMap((f) => f.data?.immune ?? []))].sort();
  const conditionImmune = [...new Set(acc.features.flatMap((f) => f.data?.conditionImmune ?? []))].sort();

  /*
   * Spellcasting: a class's slots, cantrips, always-prepared and prepared
   * spells; otherwise only racial cantrips (a high elf's, by Intelligence).
   * Prepared spells that are no longer allowed, or too many, are dropped.
   */
  const castings: SheetCasting[] = [];
  let spellcasting: Spellcasting | null = null;
  const casters = [...classLevels]
    .map(([id, k]) => ({ c: content.classes.find((x) => x.id === id)!, k }))
    .filter((x) => x.c.spellcasting && slotTop(x.c, x.k) > 0);
  const rowOf = (c: ClassDef, k: number) => c.spellcasting!.slots[Math.min(k, c.spellcasting!.slots.length) - 1] ?? [];
  /*
   * Slots: one class casts from its own table. Two or more (Pact Magic
   * apart) pool their levels: full casters' whole, half casters' halved
   * (rounded down), read off a full caster's table. Pact slots are added
   * at their own level; a short rest gives back only those.
   */
  const slotted = casters.filter((x) => !x.c.spellcasting!.pact);
  const fullTable = content.classes.find((c) => c.spellcasting && !c.spellcasting.pact && rowOf(c, 1).some((n) => n > 0));
  let row: number[] = [];
  if (slotted.length === 1) row = [...rowOf(slotted[0]!.c, slotted[0]!.k)];
  else if (slotted.length > 1 && fullTable) {
    const weight = (c: ClassDef, k: number) => {
      const as = c.spellcasting!.multiclassAs ?? (rowOf(c, 1).some((n) => n > 0) ? 'full' : 'half');
      return as === 'full' ? k : as === 'half' ? Math.floor(k / 2) : as === 'half-up' ? Math.ceil(k / 2) : as === 'third' ? Math.floor(k / 3) : 0;
    };
    const pooled = slotted.reduce((t, x) => t + weight(x.c, x.k), 0);
    row = [...rowOf(fullTable, pooled)];
  }
  let pactSlots: { level: number; count: number } | undefined;
  for (const x of casters.filter((y) => y.c.spellcasting!.pact)) {
    const pr = rowOf(x.c, x.k);
    pr.forEach((n, i) => (row[i] = (row[i] ?? 0) + n));
    const at = pr.findIndex((n) => n > 0);
    if (at >= 0) pactSlots = { level: at + 1, count: pr[at]! };
  }
  /* Each casting class prepares or knows its own spells, up to the spell level its own table reaches. A spell two classes could prepare goes to the first with room. */
  const preparedTaken = new Set<string>();
  for (const { c, k } of casters) {
    const cc = c.spellcasting!;
    const maxSpellLevel = slotTop(c, k);
    const mine = (id: string) => (spellClass.get(id) ?? cls?.id) === c.id;
    const upTo = (ids: string[]) => ids.filter((id) => (content.spells.find((sp) => sp.id === id)?.level ?? 99) <= maxSpellLevel);
    const always = upTo(acc.always.filter(mine));
    const known = cc.prepares === 'known';
    const preparable =
      cc.prepares === 'spellbook'
        ? upTo(acc.spellbook.filter(mine))
        : known
          ? []
          : content.spells
              .filter((sp) => (sp.classes.includes(cc.list) || !!cc.spells?.includes(sp.id)) && sp.level >= 1 && sp.level <= maxSpellLevel)
              .map((sp) => sp.id);
    const learned = known ? [...upTo(acc.spellbook.filter(mine)).filter((id) => !always.includes(id)), ...acc.beyondSlots.filter(mine)] : [];
    const preparedMax = known ? learned.length : Math.max(1, mods[cc.ability] + (cc.halfLevel ? (cc.roundUp ? Math.ceil(k / 2) : Math.floor(k / 2)) : k));
    const prepared = known
      ? learned
      : [...new Set(build.prepared ?? [])].filter((id) => preparable.includes(id) && !always.includes(id) && !preparedTaken.has(id)).slice(0, preparedMax);
    for (const id of prepared) {
      preparedTaken.add(id);
      if (!spellClass.has(id)) spellClass.set(id, c.id);
    }
    castings.push({
      ...(casters.length > 1 ? { classId: c.id } : {}),
      list: cc.list,
      ability: cc.ability,
      prepares: cc.prepares,
      ...(cc.pact ? { pact: true } : {}),
      maxSpellLevel,
      preparedMax,
      prepared,
      always,
      spellbook: acc.spellbook.filter(mine),
      preparable,
    });
  }
  const casting = castings[0] ?? null;
  /* Racial cantrips (a high elf's) by their own ability; a class's spells by its. */
  const abilityOf = (id: string): Ability =>
    content.classes.find((c) => c.id === spellClass.get(id))?.spellcasting?.ability ??
    (acc.cantrips.includes(id) ? acc.castingAbility : (casting?.ability ?? acc.castingAbility));
  const castWith = (a: Ability) => ({ ability: a, saveDc: 8 + prof + mods[a], attackBonus: prof + mods[a] });
  if (casting || acc.cantrips.length) {
    const main = casting?.ability ?? acc.castingAbility;
    const spells = [...new Set([...acc.cantrips, ...castings.flatMap((x) => [...x.always, ...x.prepared])])];
    const bySpell: NonNullable<Spellcasting['bySpell']> = {};
    for (const id of spells) {
      const a = abilityOf(id);
      if (a !== main) bySpell[id] = castWith(a);
    }
    /* Spells features grant (invocations), and Mystic Arcanum's: cast their own way, beside the slots. */
    const grants: Record<string, SpellGrant> = {};
    for (const f of acc.features) {
      const g = f.data?.castSpell;
      if (!g || !content.spells.some((sp) => sp.id === g.spell)) continue;
      grants[g.spell] = {
        source: f.name,
        free: !!g.free,
        per: g.per ?? null,
        ...(g.level ? { level: g.level } : {}),
        ...(g.self ? { self: true } : {}),
        ...(spells.includes(g.spell) ? { known: true } : {}),
      };
    }
    for (const id of acc.beyondSlots) grants[id] = { source: 'Mystic Arcanum', free: true, per: 'long' };
    for (const id of Object.keys(grants)) if (!spells.includes(id)) spells.push(id);
    spellcasting = {
      ...castWith(main),
      casterLevel: level,
      spells,
      ...(Object.keys(grants).length ? { grants } : {}),
      slots: [0, ...row, ...Array(Math.max(0, 9 - row.length)).fill(0)],
      ...(Object.keys(bySpell).length ? { bySpell } : {}),
      ...(pactSlots && slotted.length ? { pactSlots } : {}),
      ...classOfSpells(spells, spellClass, cls?.spellcasting ? cls.id : null),
    };
  }

  /* Companions an uploaded class's features bring, at the level of the class that brings each. */
  const companions: SheetCompanion[] = [];
  for (const f of acc.features) {
    const cd = f.data?.companion;
    if (!cd) continue;
    const at = { mods, classLevel: levelFor(f.id), level, prof };
    const cls = content.classes.find((c) => c.id === featureClass.get(f.id));
    const spellAttack = prof + mods[cls?.spellcasting?.ability ?? casting?.ability ?? 'int'];
    const spellDc = 8 + spellAttack;
    const attacksOf = (list: CompanionAttackDef[]) => {
      const out: Attack[] = [];
      const gm: string[] = [];
      for (const a of list) {
        const plus = a.plus ? resolveAmount(a.plus, at) : 0;
        if (a.save) {
          const dc = a.save.dc === 'spell' ? spellDc : a.save.dc;
          const area = a.save.area ? `, ${a.save.area.ft}-ft ${a.save.area.shape}` : '';
          gm.push(
            `${a.name}: ${a.save.ability.toUpperCase()} save DC ${dc}${area}, ${a.dice}${plus ? `+${plus}` : ''} ${a.type}${a.save.half ? ', half on a save' : ''}`,
          );
          continue;
        }
        out.push({
          id: a.id,
          name: a.name,
          kind: a.kind,
          toHit: a.toHit === 'spell' ? spellAttack : resolveAmount(a.toHit, at),
          ...(a.kind === 'melee' ? { reachFt: a.reachFt ?? 5 } : { rangeFt: [a.rangeFt ?? 30, (a.rangeFt ?? 30) * 4] as [number, number] }),
          damage: [{ dice: a.dice, bonus: plus, type: a.type }],
        });
      }
      return { attacks: out, gmAttacks: gm };
    };
    const own = attacksOf(cd.attacks);
    const stats: CreatureStats = {
      name: cd.name,
      creatureType: cd.creatureType,
      sizeFt: SIZE_FT[cd.size],
      ac: resolveAmount(cd.ac, at),
      maxHp: Math.max(1, resolveAmount(cd.hp, at)),
      speedFt: cd.speedFt,
      abilities: { ...cd.abilities },
      profBonus: prof,
      saveProfs: [...cd.saves],
      initiativeBonus: abilityMod(cd.abilities.dex),
      attacksPerAction: 1,
      attacks: own.attacks,
      resist: [...cd.resist],
      immune: [...cd.immune],
      vulnerable: [],
      conditionImmune: [...cd.conditionImmune],
      spellcasting: null,
      ...(cd.darkvisionFt ? { darkvisionFt: cd.darkvisionFt } : {}),
    };
    const skillIds = new Map(content.skills.map((x) => [x.id, x.ability]));
    companions.push({
      id: cd.id,
      featureId: f.id,
      name: cd.name,
      text: cd.text,
      stats,
      skills: Object.fromEntries(cd.skills.filter((k) => skillIds.has(k)).map((k) => [k, abilityMod(cd.abilities[skillIds.get(k)!]) + prof])),
      gmAttacks: own.gmAttacks,
      ...(cd.modes ? { modes: cd.modes.map((m) => ({ id: m.id, name: m.name, text: m.text, ...attacksOf(m.attacks) })) } : {}),
      turn: cd.turn,
      actCost: cd.actCost,
      summon: { ...cd.summon },
      lasts: cd.lasts,
      limit: cd.limit,
      ...(cd.rebuild ? { rebuild: { ...cd.rebuild } } : {}),
    });
  }

  /* Outside the rules, for the GM to judge: multiclassing where the campaign has it off, or without the scores for it. */
  const warnings: Problem[] = [];
  if (classLevels.size > 1) {
    if (!rules.multiclassing) warnings.push({ path: 'class', message: 'this campaign does not allow multiclassing' });
    for (const id of classLevels.keys()) {
      const c = content.classes.find((x) => x.id === id);
      const short = c && multiclassShortfall(c, abilities);
      if (short) warnings.push({ path: 'class', message: short });
    }
  }

  /* Wondrous items and rings put on: carried, with a slot, as many as the slot holds (the latest kept). */
  const wornGear = new Set<string>();
  {
    const room = new Map<WornSlot, number>();
    for (const id of [...(build.equipped?.worn ?? [])].reverse()) {
      const slot = content.items.find((x) => x.id === id)?.slot;
      if (!slot || !inv.has(id) || wornGear.has(id) || (room.get(slot) ?? 0) >= slotRoom(slot)) continue;
      room.set(slot, (room.get(slot) ?? 0) + 1);
      wornGear.add(id);
    }
  }
  const items: SheetItem[] = [...inv].map(([id, qty]) => {
    const armor = content.armor.find((x) => x.id === id);
    const kind: SheetItem['kind'] = content.weapons.some((x) => x.id === id) ? 'weapon' : armor ? (armor.category === 'shield' ? 'shield' : 'armor') : 'gear';
    const slot = kind === 'gear' ? content.items.find((x) => x.id === id)?.slot : undefined;
    const equipped =
      kind === 'weapon' ? weaponReadied(id) : kind === 'shield' ? shieldCarried && id === shieldDef?.id : kind === 'armor' ? worn?.id === id : wornGear.has(id);
    const mod = (content.weapons.find((x) => x.id === id) ?? armor ?? content.items.find((x) => x.id === id))?.mod;
    return { id, name: itemName(id), qty, kind, equipped, ...(slot ? { slot } : {}), ...(mod ? { base: baseItem(id), mod } : {}) };
  });

  const sheet: CharacterSheet = {
    wield: {
      hand,
      melee: readyMelee.map((w) => w.id),
      ranged: readyRanged.map((w) => w.id),
      thrown: readyThrown.map((w) => w.id),
      ...(shieldCarried && !shield ? { shieldIdle: true } : {}),
      ...(readied.length === 2 ? { dual: build.equipped?.dual !== false } : {}),
    },
    name: build.details.name?.trim() ?? '',
    level,
    race: race?.id ?? null,
    subrace: subraceName,
    classId: cls?.id ?? null,
    subclass: subclassName,
    ...(classLevels.size > 1
      ? {
          classes: [...classLevels].map(([classId, k]) => ({ classId, level: k, subclass: subclassOf.get(classId)?.name ?? null })),
          hitDice: taken.map((id) => content.classes.find((c) => c.id === id)?.hitDie ?? 8).sort((a, b) => b - a),
        }
      : {}),
    background: bg?.id ?? null,
    backgroundName: bg?.id === 'graywatch:background:custom' ? build.details.backgroundName?.trim() || null : (bg?.name ?? null),
    size: race?.size ?? 'medium',
    speedFt,
    darkvisionFt: acc.darkvision,
    abilities,
    abilityParts,
    mods,
    profBonus: prof,
    saveProfs: ABILITIES.filter((a) => acc.saves.has(a)),
    saves,
    skills,
    /* Unblinking (a Diviner): 5 more. */
    passivePerception: 10 + (skills.perception?.bonus ?? mods.wis) + (acc.features.some((f) => f.data?.school === 'unblinking') ? 5 : 0),
    initiative: mods.dex + halfProfFor('dex') + acc.features.reduce((t, f) => t + modOrNumber(f.data?.initiative), 0),
    hitDie,
    maxHp,
    attacksPerAction,
    ac: { value: acValue, breakdown: parts.join(' + ') },
    armorWorn: worn?.id ?? null,
    shield,
    ...(armorAlerts.length ? { armorAlerts } : {}),
    languages: [...acc.languages.keys()].sort(),
    tools: [...acc.tools.keys()].sort(),
    toolExpertise: acc.expertise.filter((e) => acc.tools.has(e)),
    armorProf: [...acc.armorProf].sort(),
    weaponProf: [...acc.weaponProf].sort(),
    resist: [...acc.resist].sort(),
    ...(immune.length ? { immune } : {}),
    ...(conditionImmune.length ? { conditionImmune } : {}),
    ...(Object.keys(traits).length ? { traits } : {}),
    cantrips: acc.cantrips,
    spellcasting,
    casting,
    ...(castings.length > 1 ? { castings } : {}),
    attacks,
    ...(companions.length ? { companions } : {}),
    features: acc.features.map((f) =>
      f.uses && (f.uses.plusMod || f.uses.perLevel || f.uses.pb || f.uses.atLeast !== undefined)
        ? {
            ...f,
            uses: {
              max: Math.max(
                f.uses.atLeast ?? 1,
                f.uses.max + (f.uses.plusMod ? mods[f.uses.plusMod] : 0) + (f.uses.perLevel ?? 0) * levelFor(f.id) + (f.uses.pb ?? 0) * prof,
              ),
              per: f.uses.per,
            },
          }
        : f,
    ),
    items,
  };
  return { sheet, choices, pending, errors, warnings, complete: pending.length === 0 && errors.length === 0 };
}

export function checkAbilities(a: NonNullable<CharacterBuild['abilities']>, rolled: AbilityRoll | null, rules: CampaignRules): Problem[] {
  const out: Problem[] = [];
  const vals = ABILITIES.map((k) => a.base?.[k]);
  if (vals.some((v) => !Number.isInteger(v))) return [{ path: 'abilities', message: 'every ability needs a whole-number score' }];
  const sorted = (xs: number[]) => [...xs].sort((x, y) => y - x).join(',');
  if (!rules.abilityMethods.includes(a.method)) out.push({ path: 'abilities', message: `${a.method} is not allowed in this campaign` });
  if (a.method === 'standard-array' && sorted(vals as number[]) !== sorted(STANDARD_ARRAY))
    out.push({ path: 'abilities', message: 'standard array scores must be 15, 14, 13, 12, 10 and 8, once each' });
  if (a.method === 'point-buy') {
    const bad = ABILITIES.filter((k) => POINT_BUY_COST[a.base[k]] === undefined);
    if (bad.length) out.push({ path: 'abilities', message: `point-buy scores must be 8 to 15 (${bad.map((k) => ABILITY_NAMES[k]).join(', ')})` });
    else {
      const spent = ABILITIES.reduce((n, k) => n + POINT_BUY_COST[a.base[k]]!, 0);
      if (spent > POINT_BUY_BUDGET) out.push({ path: 'abilities', message: `point buy spends ${spent} of ${POINT_BUY_BUDGET} points` });
    }
  }
  if (a.method === 'rolled') {
    if (!rolled) out.push({ path: 'abilities', message: 'roll your ability scores first' });
    else if (sorted(vals as number[]) !== sorted(rolled.sets.map((s) => s.total)))
      out.push({ path: 'abilities', message: 'assign each rolled score exactly once' });
  }
  return out;
}

function labeller(content: Content) {
  const names = new Map<string, string>();
  for (const list of [
    content.skills,
    content.languages,
    content.tools,
    content.weapons,
    content.armor,
    content.items,
    content.spells,
    ...Object.values(content.lists),
  ])
    for (const x of list) names.set(x.id, x.name);
  for (const a of ABILITIES) names.set(a, ABILITY_NAMES[a]);
  return (id: string) => names.get(id) ?? id;
}

/**
 * Whether a weapon joins a readied set: one weapon, or two light ones of the
 * same kind (one in each hand); a two-handed weapon is alone.
 */
export function fitsHands(held: readonly WeaponDef[], w: WeaponDef): boolean {
  if (held.length === 0) return true;
  if (held.length > 1 || w.properties.includes('two-handed')) return false;
  const light = (x: WeaponDef) => x.properties.includes('light');
  return light(held[0]!) && light(w) && held[0]!.kind === w.kind;
}

/**
 * A readied set once one more weapon joins it: it joins where it fits, else
 * it takes the place of the ones it does not fit beside (a second light
 * weapon displaces the older of two).
 */
export function readyWeapon(held: readonly WeaponDef[], w: WeaponDef): WeaponDef[] {
  const rest = held.filter((x) => x.id !== w.id);
  if (fitsHands(rest, w)) return [...rest, w];
  const last = rest.at(-1);
  if (last && fitsHands([last], w)) return [last, w];
  return [w];
}

/** The class each spell is cast as (a casting class's, else the main class's when it casts; a racial cantrip on a fighter has none), by its short name. */
function classOfSpells(spells: string[], spellClass: Map<string, string>, main: string | null): { classOf?: Record<string, string> } {
  const out: Record<string, string> = {};
  for (const id of spells) {
    const k = spellClass.get(id) ?? main;
    if (k) out[id] = k.replace(/^.*:/, '');
  }
  return Object.keys(out).length ? { classOf: out } : {};
}
