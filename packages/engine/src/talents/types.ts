/*
 * Types of the talents ruleset (shown to people as "Graywatch"; the name
 * `graywatch` already marks our original content, most of it for 5e).
 * Design: docs/graywatch-ruleset.md.
 */

import type { Ability } from '../types';

/** The rules a campaign, a character and a scene are played by. Missing anywhere: 5e. */
export type Ruleset = '5e' | 'talents';
export const RULESETS: readonly Ruleset[] = ['5e', 'talents'];

export type TreeId =
  | 'swords'
  | 'polearms'
  | 'heavy'
  | 'ranged'
  | 'grip'
  | 'armour'
  | 'endurance'
  | 'motion'
  | 'shadow'
  | 'command'
  | 'artifice'
  | 'mending'
  | 'warding'
  | 'elements'
  | 'veiling'
  | 'calling';

export type TalentKind = 'at-will' | 'free' | 'activated' | 'long' | 'passive';

export interface TalentTree {
  id: TreeId;
  name: string;
  /** What it is about, in a line, and the stats it uses. */
  about: string;
  stats: string;
  group: 'weapons' | 'arms' | 'magic';
  branches: { name: string; about: string }[];
}

export interface Talent {
  /** `<tree>/<name>`. */
  id: string;
  tree: TreeId;
  tier: number;
  /** Which of the tree's three branches (tiers 2 to 4); null: one of the shared pair of tier 1 or 5. */
  branch: number | null;
  name: string;
  kind: TalentKind;
  /** Free talents: what they are traded for. */
  price?: string;
  stat?: Ability;
  text: string;
  /** With this many talents of another tree, what is added. */
  link?: { tree: TreeId; ranks: number; text: string };
}

export type ArmourWeight = 'light' | 'medium' | 'heavy';
/** What the hands hold: which of Grip's branches works. */
export type Grip = 'shield' | 'both' | 'two' | 'empty' | 'none';

/** What the ruleset adds to a character's sheet, and so to its creature on the map. */
export interface TalentStats {
  /** Talents taken, in the order taken. */
  taken: string[];
  points: { all: number; spent: number };
  focuses: TreeId[];
  /** Highest tier taken in each tree; trees with none are left out. */
  mastery: Partial<Record<TreeId, number>>;
  /** Talents taken in each tree. */
  ranks: Partial<Record<TreeId, number>>;
  /** The armour's Burden, and what is left of it after Strength and training. */
  burden: number;
  penalty: number;
  /** Feet of speed the penalty costs. */
  slowFt: number;
  armour: { name: string; dice: string; weight: ArmourWeight; metal: boolean; noisy?: boolean } | null;
  grip: Grip;
  /** The weapon trees of what is in the hands. */
  wields: TreeId[];
  stealth: number;
  perception: number;
  recoveries: number;
}

/** What an attack carries of the ruleset: the tree it is rolled with, and what a talent does to it. */
export interface TalentAttack {
  tree: TreeId | null;
  /** The weapon's own dice, before its tree's tiers. */
  own?: string;
  /** The talent it is made with; missing: a plain attack. */
  id?: string;
  /** Its link is met. */
  linked?: boolean;
  /** Steps on the dice ladder, for its damage and for the target's armour. */
  step?: number;
  armour?: number;
  /** The armour steps count only against these. */
  only?: 'medium-heavy';
  tag?: TalentTag;
  level?: number;
  half?: boolean;
  /** Rolled as a spell. */
  magic?: boolean;
  /** Worked out for this target (context.ts): what its armour rolls, and what else comes off. */
  soak?: { armour?: string; twice?: boolean; plus?: number; less?: number };
  /** Effects used up by the roll, and by a hit: whose, and which. */
  spent?: [string, string][];
  onHit?: [string, string][];
}

export type TalentTag = 'fire' | 'cold' | 'storm' | 'radiant' | 'venom' | 'shadow';
export type TalentCondition = 'burning' | 'bleeding' | 'chilled' | 'poisoned' | 'hexed' | 'exposed' | 'jolted' | 'taunted' | 'dazed' | 'wound';

/** What a talent's lasting effect does (EffectMods.talent). */
export interface TalentMods {
  condition?: TalentCondition;
  /** In a line, for the badge. */
  note?: string;
  bad?: boolean;
  /** To the holder's attack rolls; `vs`: only against the one it comes from. */
  toHit?: number;
  vs?: boolean;
  /** To attack rolls against the holder; `others`: not those of the one it comes from. */
  hitMe?: number;
  others?: boolean;
  /** To the holder's saves. */
  saves?: number;
  /** Hits on the holder do this much less. */
  less?: number;
  /** The next hits on the holder: their damage down this many steps, or `both` if swung with both hands. */
  blow?: { steps: number; both: number };
  /** The holder's armour, in steps; rolled twice; more added to the roll; armour it has without wearing any. */
  armour?: number;
  twice?: boolean;
  plus?: number;
  air?: string;
  /** The holder's own damage: steps, and more or less of it. */
  step?: number;
  more?: number;
  /** Damage dealt to the holder: more of it. */
  hurt?: number;
  /** Its spells do more, in steps. */
  spellStep?: number;
  /** A tag its weapon carries. */
  tag?: TalentTag;
  level?: number;
  /** To the rolls of its spells (Hexed: -2). */
  spell?: number;
  /** Spent by the first roll or hit it counts for. */
  once?: boolean;
  doses?: number;
  /** Where the holder may not go, seen from whom it comes from: next to it, closer to it, closer to any foe, away from it. */
  leash?: 'apart' | 'closer' | 'anyone' | 'stay';
  /** It cannot drop below 1 hit point. */
  floor?: boolean;
  /** Its next attack misses. */
  wasted?: boolean;
  /** Attackers save against this difficulty, or strike a decoy. */
  decoy?: number;
  /** Foes who start their turn next to it save against this, or are Chilled; and take these dice. */
  eye?: number;
  eyeDice?: string;
  /** It missed the one this comes from. */
  missed?: boolean;
  /** And it swung with both hands. */
  swung?: boolean;
  /** Feet its melee reach is longer. */
  reach?: number;
  /** Foes in its reach are at half speed. */
  hedge?: boolean;
  /** Its shield is no use. */
  unshielded?: boolean;
  /** Its armour does not slow it. */
  nimble?: boolean;
  /** Its spells are cast as if its Burden penalty were this much lower. */
  ease?: number;
  /** Those near it on its side are harder to hit. */
  aura?: { ft: number; hitMe: number };
  /** Foes an ally hits save, or are pushed 5 ft. */
  edge?: boolean;
  /** Can't see past 5 ft. */
  short?: boolean;
  /** The save that ends it, for talents that try it again. */
  retry?: { ability: Ability; dc: number };
}
