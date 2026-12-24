/*
 * The numbers of the talents ruleset, all in one place: prices, dice, armour
 * and hit points are expected to change as it is tested.
 */

import type { ArmourWeight, TreeId } from './types';

export const MAX_LEVEL = 12;
export const POINTS_PER_LEVEL = 3;
/** By tier, from 1. */
export const PRICE_IN_FOCUS = [1, 2, 4, 5, 5];
export const PRICE_OUTSIDE = [3, 5, 6, 7, 7];

/** How far up the ladder a weapon's or a spell's die goes by the highest tier taken in its tree. */
export const TIER_STEPS = [0, 1, 2, 3, 4, 6];

/** Damage and armour share one ladder. */
export const LADDER = ['1', '1d4', '1d6', '1d8', '2d4', '1d10', '1d12', '2d6', '2d8', '4d4', '2d10', '2d12', '4d6', '3d10'];
/** Talents and tags together move a roll no further than this. */
export const MOST_STEPS = 4;

export const BASE_AC = 10;
export const SAVE_BASE = 8;
/** Each point of Burden penalty: 1 off AC, spells and stealth; this many cost 5 ft of speed. */
export const PENALTY_PER_5FT = 3;

export const HP_PER_CON = 3;
export const HP_PER_LEVEL = 1;
/** Hit points a race starts with. */
export const RACE_HP: Record<string, number> = {
  'srd51:race:dwarf': 28,
  'srd51:race:elf': 22,
  'srd51:race:halfling': 18,
  'srd51:race:human': 24,
  'srd51:race:dragonborn': 28,
  'srd51:race:gnome': 18,
  'srd51:race:half-elf': 24,
  'srd51:race:half-orc': 30,
  'srd51:race:tiefling': 22,
  'original:race:reynar': 22,
  'original:race:brackan': 28,
  'original:race:felari': 22,
  'original:race:lupren': 28,
  'original:race:pardin': 24,
  'original:race:whisken': 18,
  'original:race:cervan': 30,
  'original:race:bramblin': 18,
};
export const DEFAULT_RACE_HP = 24;

export const RECOVERIES = 2;
/** A Recovery gives back this part of the hit point maximum. */
export const RECOVERY_PART = 4;
export const MOST_WOUNDS = 3;
export const WOUND_SAVE_BASE = 10;
export const MOST_DOSES = 5;

/**
 * Armour pays for a bigger die with Burden. Of two with the same die, the one
 * with no noise costs 1 more Burden, and so does the one with no metal, so no
 * piece is simply worse than another. Heavy armour always stops more than
 * medium. Noisy armour hides with disadvantage.
 */
export const ARMOUR: Record<string, { dice: string; burden: number; weight: ArmourWeight; metal: boolean; noisy: boolean }> = {
  leather: { dice: '1d4', burden: 1, weight: 'light', metal: false, noisy: false },
  padded: { dice: '1d6', burden: 3, weight: 'light', metal: false, noisy: true },
  'studded-leather': { dice: '1d6', burden: 4, weight: 'light', metal: false, noisy: false },
  'scale-mail': { dice: '1d6', burden: 2, weight: 'medium', metal: true, noisy: true },
  'chain-shirt': { dice: '1d6', burden: 3, weight: 'medium', metal: true, noisy: false },
  'half-plate': { dice: '1d8', burden: 4, weight: 'medium', metal: true, noisy: true },
  breastplate: { dice: '1d8', burden: 5, weight: 'medium', metal: true, noisy: false },
  hide: { dice: '1d8', burden: 6, weight: 'medium', metal: false, noisy: false },
  'ring-mail': { dice: '2d4', burden: 5, weight: 'heavy', metal: true, noisy: true },
  'chain-mail': { dice: '1d10', burden: 7, weight: 'heavy', metal: true, noisy: true },
  splint: { dice: '1d12', burden: 9, weight: 'heavy', metal: true, noisy: true },
  plate: { dice: '2d6', burden: 11, weight: 'heavy', metal: true, noisy: true },
};
export const SHIELD = { ac: 2, burden: 1 };
/** What the Armour tree's passives take off Burden. */
export const TRAINING: Record<string, number> = { 'armour/broken-in': 2, 'armour/second-skin': 4 };

/** The tree each weapon is used with. */
export const WEAPON_TREE: Record<string, TreeId> = {
  longsword: 'swords',
  greatsword: 'heavy',
  rapier: 'swords',
  scimitar: 'swords',
  shortsword: 'swords',
  dagger: 'swords',
  sickle: 'swords',
  glaive: 'polearms',
  halberd: 'polearms',
  pike: 'polearms',
  spear: 'polearms',
  trident: 'polearms',
  quarterstaff: 'polearms',
  javelin: 'polearms',
  whip: 'polearms',
  battleaxe: 'heavy',
  greataxe: 'heavy',
  maul: 'heavy',
  warhammer: 'heavy',
  'war-pick': 'heavy',
  flail: 'heavy',
  morningstar: 'heavy',
  mace: 'heavy',
  club: 'heavy',
  greatclub: 'heavy',
  handaxe: 'heavy',
  'light-hammer': 'heavy',
  longbow: 'ranged',
  shortbow: 'ranged',
  'light-crossbow': 'ranged',
  'heavy-crossbow': 'ranged',
  'hand-crossbow': 'ranged',
  sling: 'ranged',
  dart: 'ranged',
};

/** How far a spell of a magic tree reaches, unless its talent says otherwise. */
export const SPELL_RANGE_FT = 60;
/** How far a helper (a spirit, a turret) is sent. */
export const HELPER_RANGE_FT = 30;

export const TAG_STEPS = { fire: [1, 2, 3, 4], cold: [0, 1, 1, 2], radiant: [0, 2, 3, 4] };
export const STORM_ARMOUR = -2;
export const DAZED_TO_HIT = 2;
export const HEXED = -2;
export const TAUNTED = -2;
export const CHILLED_FT = -5;
