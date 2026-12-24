import type { D20Roll, RollMode, RolledTerm } from './dice';
import type { TalentAttack, TalentMods, TalentStats } from './talents/types';
import type { Outcome } from './talents/uses';

export const ENGINE_VERSION = '0.4.0';

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export type DamageType =
  'acid' | 'bludgeoning' | 'cold' | 'fire' | 'force' | 'lightning' | 'necrotic' | 'piercing' | 'poison' | 'psychic' | 'radiant' | 'slashing' | 'thunder';

/** Every damage type, in a stable order. */
export const DAMAGE_TYPES: readonly DamageType[] = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
];

export type Condition =
  | 'blinded'
  | 'charmed'
  | 'deafened'
  | 'frightened'
  | 'grappled'
  | 'incapacitated'
  | 'invisible'
  | 'paralyzed'
  | 'petrified'
  | 'poisoned'
  | 'prone'
  | 'restrained'
  | 'stunned'
  | 'unconscious';

/** Conditions that include "incapacitated": no actions or reactions. */
export const INCAPACITATING: readonly Condition[] = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

export const CONDITIONS: readonly Condition[] = [
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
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
  /** Where it comes from, to name it where a player rolls it (the weapon, Sneak Attack, Hunter's Mark, …). */
  from?: string;
}

/**
 * What a hit also does, on a failed save: a condition (a wolf's bite knocks
 * prone), and/or more damage, halved on a success when `half` (a spider's
 * venom). Each part is its own save.
 */
export interface SaveRider {
  save: { ability: Ability; dc: number };
  condition?: Condition;
  damage?: DamagePart[];
  half?: boolean;
}

export interface Attack {
  id: string;
  name: string;
  kind: 'melee' | 'ranged';
  /** The ability it is made with; when missing, melee counts as Strength and ranged as Dexterity. */
  ability?: Ability;
  toHit: number;
  /** Melee reach in feet (default 5). */
  reachFt?: number;
  /** Made as a bonus action, not as part of the Attack action (a brackan's bite). */
  bonusAction?: boolean;
  /** Ranged: [normal, long] in feet. */
  rangeFt?: [number, number];
  damage: DamagePart[];
  onHit?: SaveRider;
  /** Lowest natural d20 that is a critical hit (default 20). */
  critOn?: number;
  /** A weapon its wielder is not proficient with: no proficiency bonus to hit. */
  notProficient?: boolean;
  /** Made with a monk weapon or an unarmed strike (Kengo Disciple's Whirlwind). */
  monk?: boolean;
  /** Made with a heavy weapon (Battering Ram). */
  heavy?: boolean;
  /** Extra weapon damage dice on a critical hit (Savage Attacks, Brutal Critical). */
  critExtraDice?: number;
  /** Damage dice of this many or less are rolled again, once (Great Weapon Fighting: 2). */
  rerollBelow?: number;
  /** Empowered Spell: this many of the damage dice, the worst, rolled again once. */
  empower?: number;
  /** Extra damage on a hit only sometimes: once a turn, with advantage or an ally at hand, or on a wounded foe. */
  conditional?: ConditionalDamage[];
  /**
   * Crossbow Mechanic (a feat): the crossbow holds two bolts at the start of
   * each fight. Fired so, -2 to hit, and its damage dice once more on a hit;
   * then one bolt at a time until an action is spent reloading.
   */
  doubleLoad?: boolean;
  /** A character's: the weapon it is made with (its id; a one of a kind is `base#n`). */
  source?: string;
  /** Made as a weapon effect (WeaponEffectDef): its id, so a cancelled attack gives the use back. */
  weaponFx?: string;
  /** Nothing gives it disadvantage (a weapon effect's Measured Strike). */
  steady?: boolean;
  /** The talents ruleset: the tree it is rolled with, and what a talent does to it. */
  talent?: TalentAttack;
}

/** What earned a hit its advantage-or-ally damage (Sneak Attack): stealth, advantage, or `allyId` beside the target. */
export type EarnedBy = { by: 'stealth' | 'advantage' } | { by: 'ally'; allyId: string };

/** Extra damage an attack deals only when its condition holds (Sneak Attack, Colossus Slayer, Divine Strike). */
export interface ConditionalDamage {
  /** The feature it comes from: once a turn means once a turn for each such feature. */
  id: string;
  name: string;
  dice: string;
  /** Missing: the attack's own damage type. */
  type?: DamageType;
  oncePerTurn?: boolean;
  /** advantage-or-ally: the attack has advantage, or another foe of the target stands within 5 ft of it (and no disadvantage); wounded: the target is below its hit point maximum; bloodied: below half of it. */
  when?: 'advantage-or-ally' | 'wounded' | 'bloodied';
  /** Only against creatures of these types (a weapon's Bane brand). */
  vs?: string[];
  /** Never against creatures of these types (Life-stealing: not constructs or undead). */
  not?: string[];
  /** Only on a natural 20 (Vicious, Life-stealing). */
  natural20?: boolean;
  /** The attacker gains temporary hit points as much as this part dealt (Life-stealing). */
  lifeSteal?: boolean;
  /** No damage of its own: it leaves a wound that bleeds at the start of the target's turns (Wounding). */
  wound?: boolean;
}

/** The kinds of creature (a creature's type is its first word). */
export const CREATURE_TYPES = [
  'aberration',
  'beast',
  'celestial',
  'construct',
  'dragon',
  'elemental',
  'fey',
  'fiend',
  'giant',
  'humanoid',
  'monstrosity',
  'ooze',
  'plant',
  'undead',
] as const;

/** The elements an Elemental brand may carry. */
export const ELEMENTS = ['fire', 'cold', 'lightning', 'acid', 'thunder'] as const;
/** The dice a brand may add. */
export const BRAND_DICE = ['1d4', '1d6', '1d8', '1d10', '2d6', '2d8', '2d10', '3d6'] as const;

/**
 * What an item carries beyond its bonus. Weapons: Bane (more damage against some kinds of creature), Elemental (more
 * damage of an element on every hit), Holy Avenger (2d10 radiant against fiends and undead, and while drawn an aura
 * of advantage on saves against magic), Vicious (7 more on a natural 20), Life-stealing (3d6 necrotic on a natural 20,
 * and as many temporary hit points), Wounding (once a turn a wound that bleeds 1d4 necrotic at the start of each of
 * the target's turns, until a DC 15 Constitution save), Swift (an attack with it as a bonus action), Defending (its
 * bonus moved to AC, a turn at a time). Armor: Adamantine (critical hits on the wearer are normal hits), Mithral (no
 * Strength needed, no stealth disadvantage), Resistance (to one damage type). Shields: Arrow-catching (+2 AC against
 * ranged attacks).
 */
export type Brand =
  | { id: 'bane'; types: string[]; dice: (typeof BRAND_DICE)[number]; type: DamageType }
  | { id: 'elemental'; element: (typeof ELEMENTS)[number]; dice: (typeof BRAND_DICE)[number] }
  | { id: 'holy-avenger' }
  | { id: 'vicious' }
  | { id: 'life-stealing' }
  | { id: 'wounding' }
  | { id: 'swift' }
  | { id: 'defending' }
  | { id: 'adamantine' }
  | { id: 'mithral' }
  | { id: 'resistance'; type: DamageType }
  | { id: 'arrow-catching' };

/** Which brands go on what. */
export const WEAPON_BRANDS = ['bane', 'elemental', 'holy-avenger', 'vicious', 'life-stealing', 'wounding', 'swift', 'defending'] as const;
export const ARMOR_BRANDS = ['adamantine', 'mithral', 'resistance'] as const;
export const SHIELD_BRANDS = ['arrow-catching'] as const;

/** An item made one of a kind: its own name, a bonus to hit and damage (weapons) or to AC (armor, shields), and brands (weapons). */
export interface ItemMod {
  name?: string;
  /** What the table notes about it, in its own words: up to 500 letters. */
  notes?: string;
  hit?: number;
  dmg?: number;
  ac?: number;
  brands?: Brand[];
}

/**
 * What a character's features do in play beyond its numbers, applied on the
 * map. Every key is optional; monsters have none.
 */
export interface CreatureTraits {
  /** Advantage on saves: of these abilities (all when missing), against what (anything when missing). */
  saveAdvantage?: { abilities?: Ability[]; vs?: SaveThreat; unlessBlinded?: boolean; source: string }[];
  /** Advantage on ability checks (skills and tools too) made with these abilities. */
  checkAdvantage?: { abilities: Ability[]; source: string }[];
  /** Reliable Talent: on a check with a skill it is proficient in, a kept d20 of 9 or lower counts as 10. */
  reliableTalent?: boolean;
  /** Primeval Awareness: a slot spent to sense aberrations, celestials, dragons, elementals, fey, fiends and undead nearby. */
  primevalAwareness?: boolean;
  /** Land's Stride: the map's own difficult ground (not ice, not spell-grown) costs no extra movement. */
  landsStride?: boolean;
  /**
   * Wild Shape: the beasts it may become (challenge `maxCr` or lower; with a
   * flying or swimming speed only if `fly` or `swim`), for `hours`, `uses`
   * times between rests.
   */
  wildShape?: { maxCr: number; fly: boolean; swim: boolean; hours: number; uses: number };
  /** In the shape of a beast that flies (Wild Shape): over ledges and heights as a climber goes. */
  beastFlier?: boolean;
  /** Divine Intervention (used through feature.use): shown with the creature's other special acts. */
  divineIntervention?: boolean;
  /** Roll a natural 1 on an attack roll or saving throw again, and use the new roll (Lucky). */
  lucky?: boolean;
  /** Dexterity saves against damage that halves: none on a success, half on a failure. */
  evasion?: boolean;
  /** Advantage on initiative (Feral Instinct). */
  initiativeAdvantage?: boolean;
  /** Healing from its spells of 1st level or higher adds this plus the spell's level (Disciple of Life). */
  healBonus?: number;
  /** Healing from its spells of 1st level or higher adds these (an uploaded class's): plus the spell's level with `plusSpellLevel`; only these spells or this school's when given. */
  healBonuses?: { bonus: number; plusSpellLevel?: boolean; spells?: string[]; school?: string; source: string }[];
  /** Its cantrips' damage still halves on a successful save (Potent Cantrip). */
  potentCantrip?: boolean;
  /** Sculpt Spells: its evocation spells spare 1 + the spell's level of its allies caught in them (they succeed and take nothing). */
  sculptSpells?: boolean;
  /** An original arcane school's features (a wizard): see WizardSchool. */
  wizard?: WizardSchool;
  /** The Metamagic options it knows (a sorcerer); paid from its sorcery points. */
  metamagic?: Metamagic[];
  /** Elemental Affinity: the damage type it may spend a sorcery point to resist, casting a spell of it. */
  affinity?: DamageType;
  /** An ability modifier added to the damage of matching spells: once a cast, or to each hit (Agonizing Blast). */
  spellDamage?: { school?: string; types?: DamageType[]; spells?: string[]; bonus: number; dice?: string; eachHit?: boolean; source: string }[];
  /** Temporary hit points when it drops a hostile creature to 0 (Dark One's Blessing). */
  tempHpOnKill?: number;
  /** Scourged Zeal: having taken damage since its last turn began, its melee weapon hits deal this much more piercing. */
  scourgedZeal?: string;
  /** Offering of Blood: as an action and a Channel Divinity use, it takes `amount` (its paladin level) and its allies within 30 ft regain it. */
  offering?: { amount: number };
  /** Bear Their Wounds: its reaction and a Channel Divinity use take an ally's damage within 30 ft. */
  bearWounds?: boolean;
  /** Aura of Vigil: foes starting their turn within 10 ft take `amount` piercing; it and its allies there have advantage on death saves. */
  vigil?: { amount: number };
  /** Illuminated Bulwark: while conscious, it can't be pushed or knocked prone against its will. */
  illuminatedBulwark?: boolean;
  /** Nova: as an action and a Channel Divinity use, foes within 10 ft make a Con save: 2d8 + `bonus` (its paladin level) radiant and blinded, half and not blinded on a success. */
  nova?: { bonus: number };
  /** Guiding Star: its reaction and a Channel Divinity use add `bonus` to an ally's missed attack within 30 ft when that makes it hit; the hit deals `dice` more radiant. */
  guidingStar?: { bonus: number; dice: string };
  /** Aura of Gravity: a foe starting its turn within `rangeFt` has its speed halved for that turn. */
  gravity?: { rangeFt: number };
  /** Binding Chain: as a bonus action and a Channel Divinity use, one creature within 30 ft makes a Str save or is dragged 15 ft closer and restrained. */
  bindingChain?: boolean;
  /** Forsworn Strength: as an action and a Channel Divinity use, 1d8 more necrotic on weapon hits for a minute and `tempHp` (its paladin level). */
  forswornStrength?: { tempHp: number };
  /** Aura of Shackles: foes within `rangeFt` can't regain hit points; it and its allies there resist necrotic. */
  shackles?: { rangeFt: number };
  /** Rage: a bonus action, `uses` a long rest (Vitals.usesSpent.rage); `damage` more on Strength melee weapon hits. `heavy`: it wears heavy armor, and can't rage. */
  rage?: { damage: number; uses: number; heavy: boolean };
  /** Reckless Attack: on its first attack of a turn it may strike with advantage, and be struck with advantage until its next turn. */
  reckless?: boolean;
  /** Relentless Rage: raging, dropping to 0 hit points asks a Con save (DC 10, 5 more each time until a rest) to stay at 1. */
  relentless?: boolean;
  /** Feral Instinct: surprised, it still acts on its first turn by raging at once. */
  feralInstinct?: boolean;
  /** Frenzy (Berserker): a rage may be frenzied, a melee weapon attack as a bonus action each turn, and a toll when it ends. */
  frenzy?: boolean;
  /** Mindless Rage (Berserker): raging, it can't be charmed or frightened, and such conditions on it wait out the rage. */
  mindlessRage?: boolean;
  /** Living Conductor (Stormborn): raging, it resists lightning and thunder, and melee hits on it from within 5 ft cost the attacker its rage bonus in lightning. */
  livingConductor?: boolean;
  /** Arc Strike (Stormborn): once a turn, raging, a melee weapon hit leaps `dice` lightning to the nearest other foe within 10 ft of the target. */
  arcStrike?: { dice: string };
  /** Ride the Lightning (Stormborn): raging, a bonus action flash of 15 ft, `uses` a long rest; foes beside the landing make a Dex save against `dc`. */
  rideLightning?: { uses: number; dc: number };
  /** Eye of the Storm (Stormborn): raging, once on each of its turns, a bolt on a creature within 30 ft, a Dex save against `dc`. */
  eyeOfStorm?: { dc: number };
  /** Battering Ram (Siegebreaker): once a turn, raging, a heavy melee weapon hit on a creature no bigger than Large: a Strength save against `dc` or driven 10 ft away. */
  batteringRam?: { dc: number };
  /** Hold the Breach (Siegebreaker): raging, it can't be moved or knocked prone against its will, and enemies within 10 ft of it move at half speed. */
  holdBreach?: boolean;
  /** Earthshaker (Siegebreaker): raging, an action, `uses` a long rest; a Strength save against `dc` for every other creature within 10 ft. */
  earthshaker?: { uses: number; dc: number };
  /** Tide Domain: Riptide (Channel Divinity, its cold dice) and Storm Surge, at the cleric's spell DC. */
  tide?: { dc: number; riptide?: string; surge?: boolean };
  /** Hearth Domain: Hearth's Welcome (temporary hit points with spell healing), Hearthfire (Channel Divinity, its fire dice), Banked Coals (the 10-ft aura). */
  hearth?: { dc: number; welcome?: number; fire?: string; guard?: boolean };
  /** Crossroads Domain: Wrong Turn (Channel Divinity, its psychic dice) and Crossing, at the cleric's spell DC. */
  crossroads?: { dc: number; turn?: string; crossing?: boolean };
  /**
   * Druid circles, at the druid's spell DC (`dc`), spell attack bonus (`hit`), Wisdom modifier and druid level. Ash: Green After Fire,
   * Phoenix Seed. Stone: Stonefall, Unmoved. Wild Heart: Aspect of the Wild (`aspects` held at once), Primal Roar. Hive: Call the Swarm
   * (`swarms` called), Royal Jelly.
   */
  circle?: {
    dc: number;
    hit: number;
    wis: number;
    level: number;
    green?: boolean;
    phoenix?: boolean;
    stonefall?: boolean;
    unmoved?: boolean;
    aspects?: number;
    roar?: boolean;
    swarms?: number;
    jelly?: boolean;
  };
  /**
   * Ranger archetypes, at the ranger's spell DC. Hunter: Giant Killer, Horde Breaker, Escape the Horde, Multiattack Defense, Volley,
   * Whirlwind Attack. Wyrmstalker: Scale-Splitter, Bring It Down. Fogwalker: Mistwalk (its uses), Ghost Shot.
   */
  hunt?: {
    dc: number;
    giantKiller?: boolean;
    hordeBreaker?: boolean;
    escapeHorde?: boolean;
    multiDefense?: boolean;
    volley?: boolean;
    whirlwind?: boolean;
    scaleSplitter?: boolean;
    bringDown?: boolean;
    mistwalk?: number;
    ghostShot?: boolean;
  };
  /** Noon Heat (Sunforged): raging, it resists fire, sheds light like a torch, and enemies starting their turn within 5 ft take its rage bonus in fire. */
  noonHeat?: boolean;
  /** Sunstrike (Sunforged): once a turn, raging, a melee weapon hit sets the target glowing (no hiding unseen, the next attack on it with advantage). */
  sunstrike?: boolean;
  /** Dawnbreak (Sunforged): starting a rage, it and its allies within 10 ft gain `amount` temporary hit points. */
  dawnbreak?: { amount: number };
  /** Solar Flare (Sunforged): once a rage, a bonus action; enemies within 15 ft make a Con save against `dc` (2d8 radiant and blinded, or half). */
  solarFlare?: { dc: number };
  /**
   * The Executioner (fighter). Grim Tally: its melee weapon hits mark the
   * target, and each mark already there adds 1d4, up to `tallyMax`. Heavy
   * Hand: once a turn, `heavyHand` more on a melee weapon hit. Cleave (7th):
   * once a turn, a crit or a kill earns a free melee attack on another foe in
   * reach, and the slain foe's marks pass to it; each kill gives 10 ft more
   * movement and no opportunity attacks for the rest of the turn. Finishing
   * Blow and Reap (10th): against a foe below half its hit points one more
   * weapon die and a crit on 1 less; once a turn, a hit that leaves a foe at
   * `reap.hp` or less drops it on a failed Con save against `reap.dc` (no
   * save with 3 marks or more).
   */
  executioner?: { tallyMax: number; heavyHand: number; cleave: boolean; finishing: boolean; reap: { dc: number; hp: number } | null };
  /**
   * The Defender (fighter). Shieldwall and Anchor: it and its side within 5 ft
   * have +2 AC, and the other side within 5 ft moves at half speed. Shield
   * Bash (7th): a bonus action, a foe within 5 ft makes a Str save against
   * `bash.dc` or is driven 10 ft back and knocked prone. Immovable (7th):
   * nothing pushes it or knocks it prone. Shared Wounds (10th): half the damage
   * an ally within 10 ft takes from another creature comes to it instead. Last
   * Stand (10th): `lastStand` times a long rest, a drop to 0 stops at 1, and
   * until its next turn ends foes within 30 ft can attack no one else.
   */
  defender?: { bash: { dc: number } | null; immovable: boolean; sharedWounds: boolean; lastStand: number };
  /**
   * The Sigil Knight (fighter): a bonus action kindles one of four sigils
   * (`slots` at once; the oldest goes dark when another is kindled past
   * them). A lit sigil adds 1d4 of its element to weapon hits, with its own
   * light effect, and a passive of its own. A sigil going dark bursts within
   * `burstFt`: foes make a Dex save against `dc`, 2d6 of its element, half on
   * a success.
   */
  sigilKnight?: { dc: number; burstFt: number; slots: number };
  /**
   * The Fletchwarden (fighter): `uses` marked shafts a short rest, one a
   * turn, each nocked before a bow shot (a crossbow too): +1d8 and its
   * shot's effect, against `dc` where it calls for a save. `nockAndLoose`:
   * a bonus-action bow shot after the Attack action, without the ability
   * modifier on its damage. `waymarks`: marked arrows stay on the map a
   * minute, linked as tripwires and tethers, and two uses come back on
   * initiative when none are left. `storm`: Storm of Shafts; `fated`: the
   * Fated Shaft, once a short rest.
   */
  fletchwarden?: { uses: number; dc: number; nockAndLoose: boolean; waymarks: boolean; storm: boolean; fated: boolean };
  /** Intimidating Presence (Berserker): an action, a Wisdom save against `dc` or frightened until the end of its next turn. */
  intimidating?: { dc: number };
  /** Divine Smite: it can ready a slot for its next melee weapon hit. */
  divineSmite?: boolean;
  /**
   * Lay on Hands (house rule): `uses` touches a long rest (Vitals.usesSpent['lay-on-hands']),
   * each healing up to `heal` (character level + the Wisdom and Charisma modifiers) or curing a poison.
   */
  layOnHands?: { uses: number; heal: number };
  /** Preserve Life (Life Domain): Channel Divinity, `pool` hit points shared among creatures within 30 ft, none above half its maximum. */
  preserveLife?: { pool: number };
  /** Blessed Healer (Life Domain): its healing spell of 1st level or higher on another heals it 2 + the spell's level. */
  blessedHealer?: boolean;
  /** Divine Sense: `uses` a long rest (Vitals.usesSpent['divine-sense']). */
  divineSense?: { uses: number };
  /** A paladin's auras, while it is conscious, over friendly creatures within `rangeFt`: Protection (its Charisma modifier on saves), Courage, Devotion. */
  auras?: { rangeFt: number; protection?: number; courage?: boolean; devotion?: boolean };
  /** A Holy Avenger drawn: the bearer and its side within `rangeFt` have advantage on saves against magic. */
  holyAura?: { rangeFt: number };
  /** A Defending weapon in hand: once a turn, up to `bonus` of its bonus moved to AC until the next turn (`defend.shift`); these attacks lose it. */
  defending?: { bonus: number; attackIds: string[] };
  /** Adamantine armor: a critical hit on it is a normal hit. */
  adamantine?: boolean;
  /** An Arrow-catching shield carried: +2 AC against ranged attacks. */
  arrowCatching?: boolean;
  /** Its adjusted gear in use (armor worn, a shield carried, weapons in hand): each one's name and what the engine plays from it. */
  gear?: { name: string; kind: 'weapon' | 'armor' | 'shield'; detail: string }[];
  /** Sacred Weapon: a Channel Divinity use for `bonus` on weapon attack rolls for a minute. */
  sacredWeapon?: { bonus: number };
  /** Turn Undead or Turn the Unholy: a Channel Divinity use; creatures of `types` within 30 ft save or are turned (destroyed at or under `destroyCr`). */
  turning?: { name: string; types: string[]; destroyCr: number | null };
  /** The feature that gives tempHpOnKill, for the log. */
  tempHpOnKillSource?: string;
  /** Rewind: damage that would drop it to 0 HP is undone, `uses` times between long rests (Vitals.usesSpent[featureId]). */
  rewind?: { featureId: string; name: string; uses: number };
  /** Its damage of these types ignores resistance (Withering Root). */
  pierceResist?: DamageType[];
  /** Its companion's hits heal it for half the damage they deal (Withering Root). */
  thrallDrain?: boolean;
  /** Dealing fire damage lifts its temporary hit points to this (Hoard's Hunger). */
  fireHunger?: { amount: number; source: string };
  /** A creature within 5 ft that hits it with a melee attack takes this much damage (Scales of the Wyrm). */
  retaliate?: { type: DamageType; amount: number; source: string };
  /** Magic can't put it to sleep (Fey Ancestry). */
  noMagicSleep?: boolean;
  /** Advantage on attacks against a creature an ally of its stands within 5 ft of (a wolf's Pack Tactics). */
  packTactics?: boolean;
  /** Kengo Disciple: ki for one more attack at a new target; giving up movement to steady ranged shots; a whirling attack on every foe in reach. */
  kengo?: KengoTraits;
  /** A monk's ki techniques (MonkTraits). */
  monk?: MonkTraits;
  /**
   * Way of the Iron Bell: unarmed hits leave foes ringing (EffectMods.rings, up
   * to 3) and Toll (1 ki, once a turn) bursts them; Bronze Body, a reaction and
   * 1 ki against a melee hit for 1d10 + `amount`, sent back as thunder; Great
   * Bell, the action and 3 ki, `uses` a short rest. The DC is the monk's ki DC.
   */
  ironBell?: { resonance?: boolean; bronze?: { amount: number }; greatBell?: { uses: number } };
  /** Way of the Lantern Moth: the Inner Lantern (open or shut, the lure), Moth to the Flame (a reaction), Flare (uses a short rest). */
  lanternMoth?: { lantern?: boolean; moth?: boolean; flare?: { uses: number } };
  /** Way of the Serpent: Venom Fang (readied, 1 ki on an unarmed hit, once a turn) and Thousand Fangs (the action and 3 ki, `uses` a short rest). */
  serpent?: { venom?: boolean; fangs?: { uses: number } };
  /** Untouched by time's hand (Fate Domain): Slow and other slowing effects do not take hold on it. */
  timeless?: boolean;
  /** Can Dash as a bonus action. */
  bonusDash?: boolean;
  /** Action Surge: one more action on its turn, `uses` times a rest (the feature's own uses), once a turn. */
  /** Action Surge (or a patron's Borrowed Moment, with `debt`: its speed halves until the end of its next turn): the action back, `uses` times between rests (Vitals.usesSpent[featureId]). */
  actionSurge?: { featureId: string; name: string; uses: number; debt?: boolean };
  /** Second Wind: a bonus action (any time out of a fight) to regain 1d10 + `level` HP, `uses` times a rest (the feature's own uses). */
  secondWind?: { uses: number; level: number };
  /** Disengage as a bonus action too. */
  bonusDisengage?: boolean;
  /** Cunning Action (house rule): Dash and Disengage cost nothing, once a turn each; Hide is the Stealth switch. */
  cunning?: boolean;
  /** Uncanny Dodge: its reaction halves the damage of an attacker's hit (automatic, unless switched off). */
  uncannyDodge?: boolean;
  /** Fast Hands (Thief, house rule): a second bonus action each turn, once its first is spent. */
  fastHands?: boolean;
  /** Guarded Stance (Sellsword): a bonus action for +2 AC until the start of its next turn, with a melee weapon in hand. */
  guardedStance?: boolean;
  /** Nightshade: its doses (proficiency bonus, a short rest), the save DC of its poisons, its rogue level (Steelblood), Lethal Dose (Dreamless, once a long rest). */
  nightshade?: { doses: number; dc: number; level: number; lethal?: boolean };
  /** Glimmerhand's Vanishing Trick: a bonus action once a short rest, invisible and in stealth until the end of its next turn. */
  vanishing?: boolean;
  /** Bardic Inspiration: the die it gives (d6, d8 at bard level 5, d10 at 10, d12 at 15); its uses are `Creature.inspirationMax`. */
  inspiration?: { die: string };
  /**
   * Cutting Words: its reaction takes an inspiration die off a hostile
   * creature's attack roll within 60 ft, spending a use (automatic, unless
   * switched off): only when the die could turn a hit into a miss.
   */
  cuttingWords?: boolean;
  /**
   * The Masks (College of Masks): an action and a Bardic Inspiration use put
   * on a mask, a 30-ft aura (concentration, a minute). `dcBonus`: added to the
   * Devil's and Jester's save DC; `rally`: the Myrmidon's damage bonus.
   */
  masks?: { dcBonus: number; rally: number };
  /**
   * Verses (College of Song): a bonus action and a Bardic Inspiration use sing
   * a verse for 3 rounds, no concentration, shared by the bard's side within
   * `radiusFt`; `max` at once (Encore: 2, and 60 ft).
   */
  verses?: { radiusFt: number; max: number };
  /**
   * Dances (College of Dance): a bonus action and a Bardic Inspiration use
   * each; `armored`: it wears medium or heavy armor, and cannot dance.
   */
  dances?: { armored: boolean };
  /**
   * Channel Weaver (a sorcerer): its staff stores Charge while it holds Gather
   * the Weave, up to `level` (its sorcerer level). `static`: while it holds
   * it, enemies within 30 ft cannot take reactions and have disadvantage on
   * concentration saves. `siphon`: uses of Siphon between long rests.
   * `steady`: Overflow rolls 2d6 and keeps the higher.
   */
  weaver?: { level: number; static: boolean; siphon: number; steady: boolean };
  /**
   * Bloodbound (a sorcerer): sorcery points it lacks are paid in hit points,
   * 3 each; below half its hit points its spells hit harder (its spellcasting
   * modifier on one damage roll). `rite`: Crimson Rite uses between short
   * rests (a spell with no slot, 5 hit points a slot level). `iron`: below
   * half, advantage on concentration saves.
   */
  bloodbound?: { rite: number; iron: boolean };
  /**
   * Mirrorsoul (a sorcerer): its reflection, a token it calls up, is where its
   * spells may be cast from. `step`: Glass Step, a bonus action to swap places
   * with it. `shatter`: it bursts as it goes (Shatterpoint).
   */
  mirrorsoul?: { step: boolean; shatter: boolean };
  /**
   * Chaos Channeler (a feat): its spell attacks are critical hits on 2 less
   * than they would be; a natural 1 on one hurts it, 1d4 force damage for
   * each level of the spell (a cantrip as 1st).
   */
  chaosChanneler?: boolean;
  /**
   * Its reaction puts an attack on the ally it has picked (guard.set) at
   * disadvantage: Protection and Guardian's Instinct when the ally is within
   * 5 ft of it ('target'), Hold the Line when the attacker is ('attacker').
   */
  guard?: { name: string; near: 'target' | 'attacker' };
  /**
   * A light weapon in each hand: after attacking with the Attack action, one
   * attack with the other hand's weapon (`attackId`) as a bonus action, its
   * damage without a positive ability modifier unless `fullDamage` (the
   * Two-Weapon Fighting style).
   */
  offHand?: { attackId: string; fullDamage?: boolean };
  /** Channel Divinity: Time Flux. As an action, enemies within `rangeFt` make a Wisdom save (DC `dc`) or are slowed for a round; allies are hasted for a round. */
  timeFlux?: { dc: number; rangeFt: number };
  /** Song of the Dryad: `count` dryads (each with a dire wolf, `wolves`) as a bonus action, `uses` times between short rests. */
  dryadSong?: { count: number; wolves: boolean; uses: number };
  /** One with Shadows: as an action in dim light or darkness, invisible until it moves, attacks or casts. */
  shadowMerge?: boolean;
  /** Hide in Plain Sight (ranger): a minute's camouflage, out of a fight; +10 to Stealth checks until it moves. */
  camouflage?: boolean;
  /** Dark One's Own Luck: a die it adds to a save it failed and could turn round, `uses` times between rests (Vitals.usesSpent[featureId]). */
  ownLuck?: { featureId: string; name: string; die: string; uses: number };
  /** Indomitable: a failed save rolled again (the new roll stands), `uses` times a long rest (Vitals.usesSpent[featureId]); its switch is reactionOrders['indomitable']. */
  indomitable?: { featureId: string; name: string; uses: number };
  /** Repelling Blast: each hit of these spells pushes a Large or smaller creature this far away. */
  repel?: { spells: string[]; ft: number };
  /** Eldritch Spear: these spells reach this far. */
  spellRange?: { spells: string[]; ft: number };
  /** Pact of the Chain: its familiar may take the forms of the chain, and strike with its reaction when its master gives up an attack. */
  pactChain?: boolean;
}

/** A monk's base techniques; ki is Creature.kiMax, spent as Vitals.usesSpent.ki. */
export interface MonkTraits {
  /** Monk level. */
  level: number;
  /** Save DC for its ki: 8 + proficiency + Wisdom. */
  dc: number;
  /** Martial Arts: unarmored and without a shield, an unarmed strike as a bonus action after the Attack action. */
  martialArts?: boolean;
  /** Flurry of Blows, Patient Defense and Step of the Wind (1 ki each). */
  ki?: boolean;
  /** Deflect Missiles: its reaction cuts a ranged weapon hit's damage by 1d10 + `amount`; to 0, and 1 ki throws it back. */
  deflect?: { amount: number };
  /** Stunning Strike: readied, its next melee hit spends 1 ki; Con save or stunned. */
  stun?: boolean;
  /** Slow Fall (house rule): its reaction keeps it on its feet when it would be knocked prone. */
  slowFall?: boolean;
  /** Stillness of Mind: an action ends charmed or frightened on itself. */
  stillness?: boolean;
  /** Ki-Empowered Strikes (house rule): its unarmed strikes ignore resistance to bludgeoning. */
  empowered?: boolean;
  /** Unarmored Movement at 9th level: unarmored, on its own turn it runs up walls and over water. */
  wallRun?: boolean;
  /** Open Hand Technique: each Flurry of Blows hit topples, pushes or stifles (TurnBudget.technique). */
  openHand?: boolean;
  /** Wholeness of Body: an action, once a long rest, for `amount` hit points (three times its monk level). */
  wholeness?: { amount: number };
  /** Tranquility: warded as by Sanctuary (its ki DC) until it attacks or casts at a foe; back after a long rest (usesSpent.tranquility). */
  tranquility?: boolean;
}
/** Open Hand Technique: a Flurry of Blows hit knocks prone (Dex save), shoves 15 ft (Str save), or takes away reactions. */
export type Technique = 'topple' | 'push' | 'stifle';
export const TECHNIQUES: readonly Technique[] = ['topple', 'push', 'stifle'];
export interface KengoTraits {
  /** Once a turn, its attacks spent, 1 ki buys one more attack against a creature it has not attacked this turn. */
  followThrough?: boolean;
  /** Before moving, it may give up its movement: its ranged weapon attacks gain this much to hit and damage until the turn ends. */
  bracingShot?: { toHit: number; damage: number };
  /** For its action and 1 ki: two attacks with a melee monk weapon against every enemy within reach. */
  whirlwind?: boolean;
}
/** What a save is against, for advantages that only count against some things. */
/** What a save is against, for features that give advantage on some ('concentration': keeping a spell up after damage). */
/** `careful`: Careful Spell, the save is made at once; `heightened`: Heightened Spell, it is made with disadvantage. */
export type SaveThreat = 'magic' | 'poison' | 'charmed' | 'frightened' | 'blinded' | 'concentration' | 'careful' | 'heightened' | 'foreseen';

/** A wizard's school acts: Flicker, Read the Foe, Alchemic Shift, Unravel, Doorstep, Compelled Step, Puppet's String, Decoy, Bone Servant. */
export type SchoolAct = 'flicker' | 'read' | 'shift' | 'unravel' | 'doorstep' | 'compel' | 'puppet' | 'decoy' | 'bone';
/** Alchemic Shift's forms: swimming and climbing, eyes for the dark, or quicker legs. */
export type ShiftForm = 'swim' | 'sight' | 'speed';
export const SHIFT_FORMS: readonly ShiftForm[] = ['swim', 'sight', 'speed'];

/**
 * An original arcane school's features, as a wizard has them (each feature
 * once a rest is kept under its own id in usesSpent). `int`: its
 * Intelligence modifier (at least 1); `dc`: its spell save DC.
 */
export interface WizardSchool {
  int: number;
  dc: number;
  /** Glass. Refraction: a radiant spell attack's hit splits a beam onto another foe within 10 ft of the target. Dazzling Shell: unarmored, a creature that hits it in melee has disadvantage on its next attack. */
  refraction?: boolean;
  dazzle?: boolean;
  /** Abjuration. Warding Glyph: its abjuration spells of 1st level or higher leave a 10-ft glyph (+2 AC and saves for its side) until its next turn. Null Field: its side within 10 ft takes `int` less from each foe's damaging spell. Unravel: an action, once a long rest. */
  glyph?: boolean;
  nullField?: boolean;
  unravel?: boolean;
  /** Conjuration. Doorstep: a 10-ft teleport after casting a conjuration spell of 1st level or higher. Volatile Summons: what its spells call up hits for `int` more and bursts at 0 hit points. */
  doorstep?: boolean;
  volatile?: boolean;
  /** Divination. Read the Foe: a bonus action, once a short rest. Unblinking: never surprised (+5 passive Perception on the sheet). Seen It Before: one that hits it is read until the end of its next turn. */
  read?: boolean;
  unblinking?: boolean;
  seen?: boolean;
  /** Enchantment. Compelled Step: a creature failing a save against its enchantment spell may be walked 10 ft. Puppet's String: a bonus action, once a long rest. */
  compel?: boolean;
  puppet?: boolean;
  /** Illusion. Flicker: a bonus action, once a short rest. Decoy: a bonus action, once a short rest. */
  flicker?: boolean;
  decoy?: boolean;
  /** Necromancy. Withering: its necrotic spells halve the healing of those they hurt until its next turn. Bone Servant: a bonus action, once a long rest. */
  wither?: boolean;
  bone?: boolean;
  /** Transmutation. Alchemic Shift: a bonus action, once a short rest. Hardened Skin: +1 AC until its next turn after a transmutation spell of 1st level or higher. Swift Change: once a long rest, a slotless transmutation spell of 1st to 3rd level. */
  shift?: boolean;
  hardened?: boolean;
  swift?: boolean;
}

export type Side = 'party' | 'foe' | 'neutral';

/** A Sigil Knight's sigils, and the element each carries. */
export type Sigil = 'ember' | 'rime' | 'storm' | 'quake';
export const SIGILS: readonly Sigil[] = ['ember', 'rime', 'storm', 'quake'];
export const SIGIL_ELEMENT: Record<Sigil, DamageType> = { ember: 'fire', rime: 'cold', storm: 'lightning', quake: 'thunder' };
export const SIGIL_NAME: Record<Sigil, string> = { ember: 'Ember', rime: 'Rime', storm: 'Storm', quake: 'Quake' };
export const ASPECT_NAMES: Record<Aspect, string> = { talons: "Hawk's Talons", hide: "Bear's Hide", legs: "Hare's Legs" };

/** A Fletchwarden's marked shots. */
export type Shot = 'ricochet' | 'skewer' | 'stake' | 'flare';
export const SHOTS: readonly Shot[] = ['ricochet', 'skewer', 'stake', 'flare'];
export const SHOT_NAME: Record<Shot, string> = { ricochet: 'Ricochet', skewer: 'Skewer', stake: 'Stake', flare: 'Flare' };

export interface TurnBudget {
  actionUsed: boolean;
  bonusUsed: boolean;
  reactionUsed: boolean;
  movementUsedFt: number;
  attacksMade: number;
  dashed: boolean;
  disengaged: boolean;
  dodging: boolean;
  /** Once-a-turn features used this turn (Sneak Attack), by id. */
  usedOnce?: string[];
  /** Who it has attacked this turn (Follow-Through needs someone new). */
  targets?: string[];
  /** Follow-Through used this turn. */
  followThrough?: boolean;
  /** Gave up its movement for a steady aim (Bracing Shot). */
  braced?: boolean;
  /** Haste's extra action is spent; `hasteDashed`: it was spent on a Dash. */
  hasteUsed?: boolean;
  hasteDashed?: boolean;
  /** It took a Dash as a bonus action (CreatureTraits.bonusDash). */
  bonusDashed?: boolean;
  /** It surged this turn (Action Surge): its action came back, once. */
  surged?: boolean;
  /** Fast Hands: its bonus action came back this turn, once. */
  fastHanded?: boolean;
  /**
   * Ballet of the Warrior: its moves provoke nothing this turn, and it strikes
   * each enemy it comes within reach of, once (`danced`: those struck).
   */
  ballet?: boolean;
  danced?: string[];
  /** Tarantella: the enemies whose space it has tumbled through this turn (each saves once). */
  tumbled?: string[];
  /** A Fletchwarden's marked shaft on the string, for its next bow shot; `fated`: the Fated Shaft (two shots, a sure critical hit). */
  nocked?: { shots: Shot[]; fated?: boolean };
  /** Flurry of Blows: its unarmed strikes still to make (the bonus action and the ki are spent). */
  flurry?: number;
  /** Open Hand Technique: what its flurry's hits do (topple when not said). */
  technique?: Technique;
  /** Sanctuary: the warded creatures it failed to bring itself to target this turn. */
  balked?: string[];
  /** Toll used this turn (Iron Bell). */
  tolled?: boolean;
  /** Venom Fang spent this turn (Serpent). */
  venomed?: boolean;
  /** Flourish: its moves provoke nothing until its movement used this turn reaches this many feet. */
  slipFt?: number;
  /** Flourish: added to its next attack roll this turn. */
  poised?: number;
  /** Brace: the attack whose weapon is set against a charge, until its next turn starts; `braceHit`: the foes it has struck so. */
  bracing?: string;
  braceHit?: string[];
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

/**
 * What a creature can cast. Monsters get it from their stat block, characters
 * from their sheet. Slots are the maximum per level (index = spell level,
 * index 0 unused); the slots spent are live state (Vitals.slotsUsed).
 */
export interface Spellcasting {
  ability: Ability;
  saveDc: number;
  attackBonus: number;
  /** Character level, or a monster's spellcaster level: scales cantrips. */
  casterLevel: number;
  /** Spells cast with another ability than `ability` (a second class's, a racial cantrip's): their own DC and attack bonus. */
  bySpell?: Record<string, { ability: Ability; saveDc: number; attackBonus: number }>;
  /** Pact Magic slots held among `slots` beside a multiclass character's other slots: a short rest gives back only these. */
  pactSlots?: { level: number; count: number };
  /** Spell ids it can cast (known or prepared). */
  spells: string[];
  /** The class each of a character's spells is cast as ("cleric", "warlock"): it picks the sigil shown as it goes off. */
  classOf?: Record<string, string>;
  slots: number[];
  /** Spells a feature lets it cast its own way (an invocation, Mystic Arcanum), by spell id. */
  grants?: Record<string, SpellGrant>;
  /** Ritual Casting: ritual spells it may cast as rituals, with no slot, out of a fight (a wizard's from its spellbook, prepared or not). */
  rituals?: string[];
}

/**
 * A spell a feature grants. `free`: cast with no slot, at `level` (the
 * spell's own when missing); else with a slot as usual. `per`: once
 * between long (or short) rests (Vitals.usesSpent[`grant:<spell id>`]);
 * null: at will. `self`: only on the caster. `known`: the caster knows it besides,
 * so a slot cast of it is not limited.
 */
export interface SpellGrant {
  source: string;
  free: boolean;
  per: 'long' | 'short' | null;
  level?: number;
  self?: boolean;
  known?: boolean;
}

export interface CreatureStats {
  name: string;
  /** Creature type (humanoid, undead, …): some spells care. */
  creatureType: string;
  /** Base diameter in feet: 5 Small/Medium, 10 Large, 15 Huge, 20 Gargantuan (SIZE_FT). */
  sizeFt: number;
  ac: number;
  /** A character wearing body armor, or carrying a shield (Mage Armor cares). Unknown for monsters. */
  armored?: boolean;
  shielded?: boolean;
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
  spellcasting: Spellcasting | null;
  /** What its features do in play (characters only). */
  traits?: CreatureTraits;
  /** How far it sees in the dark; missing: no darkvision. */
  darkvisionFt?: number;
  /** Ki points it has at most (a monk); spent ones are in Vitals.usesSpent.ki. */
  kiMax?: number;
  /** Channel Divinity uses it has between rests (a cleric or paladin); spent ones are in Vitals.usesSpent['channel-divinity']. */
  divinityMax?: number;
  /** Bardic Inspiration uses it has between rests (a bard); spent ones are in Vitals.usesSpent['bardic-inspiration']. Other bard features draw on them too. */
  inspirationMax?: number;
  /** Sorcery points it has at most (a sorcerer); spent ones are in Vitals.usesSpent['font-of-magic']. */
  sorceryMax?: number;
  /**
   * Ethereal (a summoned dryad): no one can target it or harm it, it moves
   * straight through walls and creatures with no pathfinding and provokes
   * nothing, and others pass through it.
   */
  ethereal?: boolean;
  /** A swarm (Circle of the Hive): it shares spaces, others pass through it, and its enemies find its ground hard going. */
  swarm?: boolean;
  /** It sings a dryad's songs, as its action (`dryad.sing`). */
  singer?: boolean;
  /** Built by the talents ruleset: what that adds. */
  talents?: TalentStats;
}

/** A dryad's songs (Song of the Dryad). */
export type Song = 'wolf' | 'eagle' | 'spring';
export const SONGS: readonly Song[] = ['wolf', 'eagle', 'spring'];

/** What changes as a creature is hurt, healed, afflicted and spends its resources. */
export interface Vitals {
  hp: number;
  tempHp: number;
  conditions: Condition[];
  death: DeathState;
  /** Spell slots spent, by level (index = spell level). Restored by rests. */
  slotsUsed: number[];
  /** Lasting effects on this creature (Bless, Hold Person, Sleep). They go where the creature goes. */
  effects: CreatureEffect[];
  /** The spell this creature is concentrating on, and whom it holds. */
  concentration: Concentration | null;
  /** Added to the hit point maximum (Aid), or taken from it; 0 or missing when nothing changes it. */
  maxHpBonus?: number;
  /** A character's limited-use features spent (ki), by feature id. */
  usesSpent?: Record<string, number>;
  /** A character's familiar and companions, by key ('familiar', or the companion's id), on the map or off it. */
  pets?: Record<string, PetRecord>;
  /** Wild Shape: the beast a druid has become, with the beast's own hit points. Missing or null: its own shape. */
  form?: BeastForm | null;
}

/**
 * The beast a druid has become (Wild Shape). Its body is the beast's (Strength,
 * Dexterity, Constitution, AC, speed, size, attacks, hit points); its mind and
 * its features stay its own. Damage that takes the beast's hit points below 0
 * carries over to the druid's own.
 */
export interface BeastForm {
  /** The beast's monster content id. */
  monsterId: string;
  name: string;
  hp: number;
  maxHp: number;
  /** Game clock second at which it changes back; null: when it chooses. */
  endsAt: number | null;
}

/**
 * Who someone is, from anywhere: characters by id; monsters by id within the
 * scene they belong to (monster ids are only unique per scene).
 */
export interface CreatureRef {
  id: string;
  /** Set for monsters: the scene they belong to. null for characters. */
  sceneId: string | null;
}

/**
 * A lasting effect, held by the creature it affects, on that creature's own
 * state. A spell on three creatures is three of these with the same id.
 * Conditions it imposes are in the creature's conditions while it holds it.
 */
export interface CreatureEffect {
  /** Unique across scenes: `<sceneId>/<n>`. */
  id: string;
  spellId: string;
  name: string;
  caster: CreatureRef;
  /** Ends when the caster loses concentration. */
  concentration: boolean;
  conditions: Condition[];
  /** What it does to the holder's numbers and choices. */
  mods: EffectMods;
  /** An effect the holder gains as this one ends, however it ends (Haste: a turn of lethargy). */
  aftermath?: { name: string; mods: EffectMods } | null;
  /** In combat: runs out as the holder ends a turn that started after this mark (see turnMark): "until after its next turn". */
  untilTurnEnd?: number | null;
  /** With `untilTurnEnd`: whose turn ending takes it away, if not the holder's ("until the end of the monk's next turn"). */
  untilTurnEndOf?: string;
  /** The holder repeats the save at the end of each of its turns; a success frees it. */
  repeatSave: { ability: Ability; dc: number } | null;
  /** Taking damage frees the holder (Sleep). */
  endsOnDamage: boolean;
  /** Game clock second at which it runs out; null = until ended. */
  endsAt: number | null;
  /** In combat it runs out as this creature's turn starts (the caster's: "until the start of your next turn"). */
  tickOn: string | null;
  /** In combat: runs out as `tickOn`'s next turn starts, whatever the clock (a reaction cast before that turn came round). */
  nextTurn?: boolean;
  /**
   * Put on by the GM (`effect.add`), not cast: its caster is the holder, and it says what it does in `note`.
   * `by`: the creature it comes from, if the GM named one (a charmed creature cannot attack its charmer).
   */
  gm?: { note: string; bad: boolean; by?: CreatureRef };
}

/** Armour's part in a hit (the talents ruleset): its dice as they fell, what else came off, and what was stopped in all. */
export interface ArmourRoll {
  dice?: string;
  rolls: number[];
  plus?: number;
  /** Taken off besides (Parry, a share of the blow). */
  less?: number;
  /** The attack dealt half. */
  half?: boolean;
  stopped: number;
}

/** What lasting effects do to a creature, beyond conditions. */
/** Aspect of the Wild: the part of a beast a Wild Heart druid takes on. */
export type Aspect = 'talons' | 'hide' | 'legs';

export interface EffectMods {
  /** The talents ruleset: what a talent's effect does. */
  talent?: TalentMods;
  /** Hawk's Talons (Aspect of the Wild): a talon attack, at the druid's spell attack bonus, 1d8 + its Wisdom modifier slashing. */
  talons?: { toHit: number; bonus: number };
  /** The song a dryad is singing (Song of the Dryad): it works on friends within 30 ft of it. */
  song?: Song;
  /** Dice added to the holder's attack rolls and saves (Bless: 1d4; Bane: -1d4). */
  attackDice?: string;
  saveDice?: string;
  /**
   * A bard's inspiration die (Bardic Inspiration): spent on the holder's first
   * missed attack roll or failed save that the die could still turn round.
   */
  inspired?: string;
  /** Waltz of the Mirror: attacks against the holder have disadvantage, and its reaction answers a melee miss with a riposte. */
  waltz?: boolean;
  /** Tarantella: it moves through enemies' spaces (and more speed, in speedBonus). */
  tumbling?: boolean;
  /** Pas de Deux: this die is added to its next attack roll, and to the damage if it hits; then it is gone. */
  partnered?: string;
  /** Unarmored AC base: AC is at least this + Dex modifier (+ shield), unless the holder wears armor (Mage Armor: 13). */
  acBase?: number;
  /** Added to AC (Haste: 2). */
  acBonus?: number;
  /** Speed multiplied by this (Haste: 2). */
  speedTimes?: number;
  /** Advantage on saves of these abilities (Haste: Dex). */
  saveAdvantage?: Ability[];
  /** Advantage on ability checks with these abilities (Rage: Strength). */
  checkAdvantage?: Ability[];
  /** Disadvantage on ability checks (a frenzy's toll). */
  checkDisadvantage?: boolean;
  /** Raging: this much more damage on its Strength melee weapon hits; no spells, no concentration. `frenzied`: Frenzy's bonus attack. */
  rage?: number;
  frenzied?: boolean;
  /** Reckless Attack: advantage on its Strength melee attacks (this turn); `exposed`: attacks against it have advantage (until its next turn). */
  reckless?: boolean;
  exposed?: boolean;
  /** Outlined in light: attacks against it have advantage, and being unseen does not help it (Faerie Fire). */
  outlined?: boolean;
  /**
   * Marked (Hunter's Mark): the caster's weapon hits on the holder deal these
   * dice more, of the weapon's own damage type. When the holder drops, the
   * caster may move the mark (`mark.move`).
   */
  mark?: string;
  /** Eldritch Curse: the holder's spells deal this much more force damage to each creature they damage (each hit, each save). */
  curse?: number;
  /**
   * Raises the hit point maximum, and current hit points as it takes hold
   * (Aid). Two such effects do not add up: the larger counts.
   */
  maxHp?: number;
  /**
   * Its next weapon hit deals these dice more, radiant, and brands the
   * creature hit (Branding Smite): the effect then moves onto that creature.
   */
  smite?: string;
  /** Sheds light: being invisible does not hide it (branded by Branding Smite). */
  glowing?: boolean;
  /** A Sigil Knight's lit sigil. */
  sigil?: Sigil;
  /** Last Stand: a Defender holding the line, which foes within 30 ft must attack. */
  lastStand?: boolean;
  /** Grim Tally: an Executioner's marks on the holder (the caster's), each adding 1d4 to its melee weapon hits here. */
  tally?: number;
  /** Staked (a Fletchwarden's Stake): speed 0 until it pulls free, an action and a Strength check against this DC. */
  pinned?: number;
  /** Dice of a drawing touch its holder may repeat as an action (Vampiric Touch: `spell.repeat`). */
  touch?: string;
  /**
   * Heroism: cannot be frightened, and at the start of each of its turns its
   * temporary hit points rise to this (the caster's spellcasting modifier).
   * They go when the effect does.
   */
  heroism?: number;
  /**
   * Enlarge/Reduce. Enlarged: twice the size, advantage on Strength checks
   * and saves, weapon hits 1d4 more. Reduced: half the size (Medium and
   * smaller stay in a 5 ft square), disadvantage on Strength checks and
   * saves, weapon hits 1d4 less (at least 1).
   */
  resize?: 'enlarge' | 'reduce';
  /** The token of a weapon or servant this effect keeps on the map (Spiritual Weapon); it goes when the effect ends. */
  summon?: string;
  /** The next attack roll against it has advantage, and uses this up (Guiding Bolt). */
  guided?: boolean;
  /** Its own next attack roll has advantage, and uses this up (Shimmery Barbs). */
  edge?: boolean;
  /** The next attack roll against it has disadvantage, and uses this up (Shimmery Barbs). */
  ward?: boolean;
  /** Climbs as it walks (Spider Climb): ledges, ramps' sides and heights do not stop or slow its moves, and ladders cost nothing more. */
  climbing?: boolean;
  /** Slowed (Slow): -2 to its attack rolls and Dexterity saves, and it cannot take reactions. AC comes by acBonus. */
  slowed?: boolean;
  /** Cannot take reactions (a Channel Weaver's Discharge, its staff's Static). */
  stifled?: boolean;
  /** Gather the Weave: the slot level it was cast with, the Charge its staff gains each turn. */
  weave?: number;
  /** Its Strength weapon attacks deal half damage (Ray of Enfeeblement). */
  weakened?: boolean;
  /** One more action each turn: Dash, Disengage, or a single weapon attack (Haste). */
  hasted?: boolean;
  /** Cannot move or take actions (Haste wearing off). */
  lethargic?: boolean;
  /** Feet added to its walking speed (Longstrider: 10). */
  speedBonus?: number;
  /** Its AC is never below this, whatever it wears (Barkskin: 16). */
  acMin?: number;
  /** Sees in the dark this far (the Darkvision spell: 60). */
  darkvisionFt?: number;
  /** Damage types it takes half of (Stoneskin: bludgeoning, piercing, slashing). */
  resist?: DamageType[];
  /** The effect ends once its holder attacks or casts a spell (Invisibility). */
  untilActs?: boolean;
  /** The effect ends once its holder moves (One with Shadows). */
  untilMoves?: boolean;
  /** More on its Stealth checks (Hide in Plain Sight: 10). */
  stealthBonus?: number;
  /** Blurred (Blur): attacks against it have disadvantage. */
  blurred?: boolean;
  /** Dazzled (Dazzling Shell): disadvantage on its next attack roll, which uses this up. */
  dazzled?: boolean;
  /** Read (Read the Foe): disadvantage on attacks against this diviner and creatures within 5 ft of it. Seen (Seen It Before): against this diviner, who saves against it with advantage. */
  readBy?: string;
  seenBy?: string;
  /** Withered (Withering): healing gives it half as much. */
  withered?: boolean;
  /** Doorstep: a 10-ft teleport it may still take, this turn. */
  doorstep?: boolean;
  /** Compelled Step: it may walk this creature (it failed a save against its enchantment) up to 10 ft, this turn. */
  compel?: string;
  /** Alchemic Shift: shallow water costs it nothing more (the climb comes by `climbing`). */
  swimming?: boolean;
  /** Illusory duplicates left (Mirror Image): an attack against it may go to one of them instead. */
  images?: number;
  /** Its weapon hits deal these dice more, of this type (Divine Favor: 1d4 radiant). */
  hitDice?: { dice: string; type: DamageType; melee?: boolean };
  /** Added to its weapon attack and damage rolls (Magic Weapon: +1, more from higher slots). */
  weaponBonus?: number;
  /** Sacred Weapon: added to its weapon attack rolls only. */
  weaponToHit?: number;
  /** Defending: this much of the weapon's bonus moved to AC (acBonus has it); its attacks lose it. */
  defending?: number;
  /** Wounding: this many wounds, bleeding 1d4 necrotic each at the start of the holder's turns until a DC 15 Constitution save. */
  wounds?: number;
  /** Divine Smite, readied: the slot level the next melee weapon hit spends. */
  divineSmite?: number;
  /** Stunning Strike, readied: the next melee weapon hit spends 1 ki and the target saves (Con) or is stunned. */
  stunningStrike?: boolean;
  /** Stealth on (house rule): the next attack roll has advantage and earns what stealth earns (Sneak Attack), then it is spent. */
  stealth?: boolean;
  /** Engine off: the attack roll was made from stealth; its damage roll adds what stealth earns (Sneak Attack). */
  stealthStruck?: boolean;
  /** A Nightshade's coating on its weapons, spent by the next weapon hit. */
  coating?: Coating;
  /** Bring It Down (Wyrmstalker): readied for the next weapon hit, which spends the use. */
  bringDown?: boolean;
  /** Mistwalk (Fogwalker): the next weapon attack this turn has advantage and deals 1d6 more. */
  mistwalk?: boolean;
  /** Venom Fang, readied: the next unarmed hit (once a turn) spends 1 ki for 2d6 poison and a Con save against being poisoned. */
  venomReady?: boolean;
  /** Resonance: how many rings an Iron Bell monk (the caster) has left on it, 1 to 3. */
  rings?: number;
  /** Inner Lantern (Lantern Moth): open, shedding light; foes in its bright light are lured to its holder. */
  lantern?: boolean;
  /** Flare (Lantern Moth): drawn to this creature, it has disadvantage on attacks against anyone else. */
  drawnTo?: string;
  /** Sanctuary: a foe must make a Wisdom save against this DC to target the holder with an attack or a spell; ends when the holder attacks or casts at a foe. */
  sanctuary?: number;
  /** Flies at this speed (Fly: 60): it may move this far, and heights and ledges do not stop it. */
  flyFt?: number;
  /** The first time it would drop to 0 hit points it drops to 1 instead, and the effect ends (Death Ward). */
  deathWard?: boolean;
  /** A creature within 5 ft that hits it with a melee attack takes this damage (Fire Shield). */
  retaliate?: { dice: string; type: DamageType };
  /** Rattled (a weapon effect): its next attack roll has disadvantage, and uses this up. */
  rattled?: boolean;
  /** A wound that bleeds these dice, of this type, at the start of the holder's next turn, then closes (Twist the Blade). */
  bleed?: { dice: string; type: DamageType };
}

export interface Concentration {
  effectId: string;
  spellId: string;
  name: string;
  /** Who holds the effect now. */
  targets: CreatureRef[];
  endsAt: number | null;
}

/** A monster or NPC. Owned by the scene; no life outside it. */
export interface Monster extends CreatureStats, Vitals {
  id: string;
  /** Content id it was built from, e.g. srd51:monster:goblin. */
  sourceRef: string | null;
  /** User who controls it; null means the GM. */
  controller: string | null;
  /** Called up by a spell (Spiritual Weapon): it acts on its caster's turn and goes when the spell ends. */
  summon?: SummonLink;
  /** Made tougher or weaker by the GM (gm.scale): steps from how it was made, and its numbers then. */
  scaled?: { steps: number; base: ScaleBase };
  /** Called up by a feature (Song of the Dryad): it has its own turn, and goes when its caster's effect `effectId` ends. */
  bond?: Bond;
}

/** What ties a spell's summoned weapon to its caster. */
export interface SummonLink {
  casterId: string;
  /** The caster's effect that keeps it here. */
  effectId: string;
  /** How far it moves each time it is used. */
  moveFt: number;
  /** A companion acting in its owner's turn: what having it act costs the owner (a weapon: the bonus action). */
  cost?: 'action' | 'bonus' | 'none';
  /** A companion's key in its owner's `pets`: its hit points are kept there, and it makes its own saves. */
  pet?: string;
}

/** What ties a creature with a turn of its own to whoever called it (a dryad, a familiar, a companion). */
export interface Bond {
  casterId: string;
  /** The caster's effect that keeps it here. */
  effectId: string;
  /** Its key in the caster's `pets` (a familiar, a companion): its hit points are kept there as it comes and goes. */
  pet?: string;
  /** A familiar: it cannot attack, but with Pact of the Chain its master may give up an attack for it to strike with its reaction. */
  familiar?: boolean;
}

/**
 * A creature that comes and goes with a character (its familiar, an uploaded
 * class's companion), kept with the character while it is off the map.
 * `gone`: destroyed, to be brought back (a companion's rebuild).
 */
export interface PetRecord {
  name: string;
  hp: number;
  /** A familiar's form (monster content id), or a companion's mode. */
  form?: string;
  gone?: boolean;
}

export type MonsterInit = CreatureStats & {
  /** Left out, the engine picks one. */
  id?: string;
  sourceRef: string | null;
  controller?: string | null;
  hp?: number;
  tempHp?: number;
  conditions?: Condition[];
  slotsUsed?: number[];
  effects?: CreatureEffect[];
  concentration?: Concentration | null;
};

/** Where something stands on the scene's map: the centre of its base, in whole feet. The id is the creature's id. */
export interface Token {
  id: string;
  kind: 'character' | 'monster';
  pos: Cell;
  side: Side;
  hidden: boolean;
  /**
   * The token's picture: `builtin/<file>` (art shipped with Graywatch) or
   * `c<n>` (an image belonging to the scene's campaign). None: a plain disc.
   */
  art?: string | null;
  /** A light it carries (LIGHTS); none: no light. */
  light?: LightKind | null;
}

/* ------------------------------------------------------------------ */
/* The scene: a map and everything on it. Combat is a mode of the      */
/* scene, not a container: starting it rolls initiative and switches   */
/* on strict turn order; ending it switches that off again.            */
/* ------------------------------------------------------------------ */

/**
 * An encounter the GM prepares on a scene: which monsters fight, and which
 * characters. Several can be prepared, one runs at a time (as `combat`). A
 * monster is in at most one encounter. Characters default to all of them:
 * with `allCharacters`, `characters` lists the ones left out; without it,
 * the ones taken in.
 */
export interface Encounter {
  id: string;
  name: string;
  monsters: string[];
  allCharacters: boolean;
  characters: string[];
  /** Set by the GM once it is over: the encounter panel then opens on the next one. */
  finished?: boolean;
}

export interface CombatState {
  /** The encounter being fought; null for combat started without one. */
  encounterId?: string | null;
  round: number;
  /** Index into `order` of the creature whose turn it is. */
  turnIndex: number;
  order: string[];
  initiative: Record<string, number>;
  turns: Record<string, TurnBudget>;
  /** Surprised creatures lose their first turn and cannot react until it has passed. */
  surprised: string[];
  /** Raging creatures that have attacked a foe or been hurt since their last turn ended: a rage without fury dies at the end of its turn. */
  fury?: string[];
  /** By creature: the crossbows that fired their two bolts this fight ("<attack id>", "<attack id>:off" for the off hand's), until reloaded. */
  singleLoaded?: Record<string, string[]>;
  /** By guard (CreatureTraits.guard): the ally it has picked to guard. Missing: no one. */
  guarding?: Record<string, string>;
}

/**
 * A saving throw waiting for a player to roll it (campaign setting
 * `saveRolls`). What happens next is spelled out in `then`, with any damage
 * already rolled, so answering it needs nothing but the d20.
 */
export interface SavePrompt {
  id: string;
  creatureId: string;
  ability: Ability;
  dc: number;
  /** What the save is for, for people: "Fireball", "concentration on Bless". */
  label: string;
  sourceId: string | null;
  then: SaveOutcome;
  /** Epoch ms after which anyone may close it; the server then rolls. null = wait. */
  deadline: number | null;
}

/** A fight about to start, waiting for players' initiative rolls. */
/** What a hit carries into its damage: the attack as made, the extra damage it earned, and whether it was critical. */
export interface HitCarry {
  attackerId: string;
  targetId: string;
  attack: Attack;
  /** Conditional damage the hit earned (Sneak Attack), by id. */
  extras: string[];
  crit: boolean;
  spellId?: string;
  /** Pas de Deux: added to the first damage part. */
  bonusDamage?: number;
  /** Guiding Star: more dice on the hit (a marked shaft's d8s too). */
  extraDice?: { dice: string; type: DamageType }[];
  /** A Fletchwarden's marked shaft: its shots, the d20 that fell, and where it struck. */
  shaft?: { shots: Shot[]; natural: number; impact: Cell };
  /** Open Hand Technique, on a Flurry of Blows hit. */
  technique?: Technique;
  /** Venom Fang on an unarmed hit: readied, for 1 ki (`ki`), or free with Thousand Fangs (`free`). */
  venom?: 'ki' | 'free';
  /** The roll to hit had advantage (Ghost Shot). */
  advantaged?: boolean;
  /** Made from stealth (a Nightshade's coating: the save is made with disadvantage). */
  fromStealth?: boolean;
}

/** A Nightshade's substances: coatings for the blade, draughts to drink. */
export type Coating = 'oil' | 'blackroot' | 'dreamless';
export type Substance = Coating | 'quickwater' | 'steelblood';
export const SUBSTANCES: readonly Substance[] = ['oil', 'blackroot', 'dreamless', 'quickwater', 'steelblood'];
export const SUBSTANCE_NAMES: Record<Substance, string> = {
  oil: 'Nightshade Oil',
  blackroot: 'Blackroot Paste',
  dreamless: 'Dreamless',
  quickwater: 'Quickwater',
  steelblood: 'Steelblood',
};

/**
 * A weapon attack whose player rolls their own dice: first the d20s to hit
 * (`mode` says how many), then, on a hit, the damage, part by part (`parts`:
 * the dice to roll, already doubled on a critical hit).
 */
export interface AttackWait {
  attackerId: string;
  targetId: string;
  /** The attack's id, or the off hand's (its damage without the ability bonus). */
  attack: string | Attack;
  name: string;
  how: 'hasted' | 'offHand' | 'bonus' | 'nock' | 'flurry' | 'cleave' | null;
  /** Cleave: the second strike, made once this one settles. */
  next?: { targetId: string; attack: Attack };
  /** The GM's ruling on advantage. */
  ruled: RollMode | null;
  mode: RollMode;
  stage: 'hit' | 'damage';
  deadline: number | null;
  carry?: HitCarry;
  parts?: { dice: string; count: number; type: DamageType; bonus: number; from?: string }[];
}

/**
 * A damaging spell whose caster's player rolls their own: the damage is rolled
 * (or typed in) before anything of the cast happens, then the cast goes ahead
 * with those dice, saves and all. `parts`: the dice to roll, in order; a part
 * per target where each takes its own roll (Magic Missile's darts).
 */
export interface CastWait {
  casterId: string;
  intent: Extract<SceneIntent, { type: 'cast' }>;
  name: string;
  deadline: number | null;
  parts: { dice: string; count: number; type: DamageType; bonus: number; targetId?: string; from?: string }[];
}

export interface InitiativeWait {
  /** Everyone in the fight, in the order their dice were handed out. */
  participants: string[];
  surprised: string[];
  encounterId: string | null;
  /** The rolls in so far (the server's at once; players' as they come). */
  rolls: InitiativeRoll[];
  /** The creatures still to roll, by their players. */
  waiting: string[];
  /** Epoch ms after which anyone may have the server roll the rest. null = wait. */
  deadline: number | null;
}

export type SaveOutcome =
  /** A spell's save: damage (pre-rolled; halved on a success if `half`) and/or an effect taken on a failure. */
  | {
      op: 'spell';
      damage: RolledDamage[];
      half: boolean;
      effect: CreatureEffect | null;
      /** Shoved `ft` away from `from`; with `pull`, dragged toward it instead. */
      push?: { from: Cell; ft: number; pull?: boolean };
      /** Knocked prone on a failure (Earthshaker). */
      prone?: boolean;
      /** More effects taken on a failure, each with its own span (Flare: blinded briefly, drawn for a minute). */
      also?: CreatureEffect[];
      /** Metamagic on this creature's save: Careful (it succeeds), Heightened (disadvantage). */
      careful?: boolean;
      heightened?: boolean;
      /** From no spell (a lava field): what resists magic does not help. */
      mundane?: boolean;
      /** Sculpt Spells (evocation): it succeeds, and takes nothing where it would take half. */
      sculpted?: boolean;
      /** A spell's save (not a feature's): its school, for what a wizard's school does with it (Null Field, Withering, Compelled Step). */
      school?: string;
    }
  /** Keep concentrating, or lose the effect. */
  | { op: 'concentration'; effectId: string }
  /** End-of-turn save to shake off an effect. */
  | { op: 'repeat'; effectId: string }
  /** An attack's on-hit rider (a wolf's bite knocking prone). */
  | { op: 'condition'; condition: Condition }
  /** A talent's save: what a failure brings (or, of poison and its like, what a success sheds). */
  | { op: 'talent'; talentId: string; fail?: Outcome; shed?: string; wound?: true }
  /** Reeling in a foul cloud (Stinking Cloud): a failure spends the creature's action this turn. */
  | { op: 'reel' }
  /** Turned (Turn Undead): the effect on a failure, or destroyed outright. */
  | { op: 'turn'; effect: CreatureEffect; destroy: boolean }
  /** Relentless Rage: a success stands it back up at 1 hit point; a failure ends its rage. */
  | { op: 'relentless'; effectId: string }
  /** Battering Ram: a failure drives it `ft` away from `from`; stopped short by a wall or a creature, it (and that creature) takes `dice` bludgeoning and falls prone. */
  | { op: 'ram'; from: Cell; ft: number; dice: string }
  /** Reap: a failure takes it to 0 hit points, as `type` damage. */
  | { op: 'reap'; type: DamageType };

/** Damage dice already rolled, before the target's resistances. */
export interface RolledDamage {
  type: DamageType;
  dice: string;
  rolls: number[];
  bonus: number;
  raw: number;
}

/** Extra dice an effect adds to a roll (Bless). */
export interface BonusDie {
  effectId: string;
  dice: string;
  rolls: number[];
  total: number;
}

/**
 * Reactions a character sets standing orders for. 'opportunity-attack': ask,
 * always or never. 'auto', the master switch, and each automatic reaction:
 * 'never' turns it off (missing: on). The master off leaves the others' own
 * settings as they are, and skips them all.
 */
export type ReactionKind =
  | 'opportunity-attack'
  | 'auto'
  | 'uncanny-dodge'
  | 'guard'
  | 'cutting-words'
  | 'riposte'
  | 'bear-wounds'
  | 'guiding-star'
  | 'battering-ram'
  | 'indomitable'
  | 'deflect-missiles'
  | 'slow-fall'
  | 'bronze-body'
  | 'moth-flame';
export const REACTION_KINDS: readonly ReactionKind[] = [
  'opportunity-attack',
  'auto',
  'uncanny-dodge',
  'guard',
  'cutting-words',
  'riposte',
  'bear-wounds',
  'guiding-star',
  'battering-ram',
  'indomitable',
  'deflect-missiles',
  'slow-fall',
  'bronze-body',
  'moth-flame',
];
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
  prompts?: SavePrompt[];
  helps?: Help[];
}

export interface UndoEntry {
  label: string;
  restore: ScenePatch;
  /** Character vitals before the action, written back to each character on undo. */
  characters: Record<string, Vitals>;
}

/** A roll from the dice roller or a check, as recorded. */
export interface DiceRoll {
  rollId: string;
  /** The user who rolled. */
  by: string;
  creatureId: string | null;
  label: string | null;
  expr: string;
  terms: RolledTerm[];
  total: number;
  secret: boolean;
  /** The player's own dice, typed in. */
  entered?: boolean;
}

export interface SceneSettings {
  /** Seconds a reaction prompt waits before it may be closed as declined; null = wait for an answer. */
  reactionTimeoutSec: number | null;
  /** Standing order for monster reactions; 'ask' prompts the GM. */
  monsterReactions: StandingOrder;
  /**
   * Who rolls player characters' saving throws, as scenes made before the
   * roll settings kept it: 'auto' the server at once, 'player' the player
   * presses roll, 'entered' the player types the d20. `rolls` takes over
   * once set; see rollBy.
   */
  saveRolls?: 'auto' | 'player' | 'entered';
  /** The campaign's say on who rolls each kind of roll (missing: as saveRolls says, else player's choice). */
  rolls?: CampaignRolls;
  /** Of old, the campaign's switch for typed dice: no longer read (a prompted player may always enter theirs, unless the GM's manualOff). */
  manualRolls?: boolean;
  /** Each player's own choice (by account id), where the campaign leaves it to them. */
  players?: Record<string, RollPrefs>;
  /**
   * The GM's switches for this scene, over every kind: players' rolls off
   * (the server rolls everything) or manual dice off (a Roll button
   * instead). They take a choice away; they never make one.
   */
  playerRollsOff?: boolean;
  manualOff?: boolean;
  /**
   * Each player's own choice in play, over all their rolls (never per kind):
   * the server, the Roll button or typed dice for every roll, as far as the
   * campaign and the GM allow; missing, as their account says, kind by kind.
   */
  rollAs?: Record<string, RollBy>;
  /** A cap scenes kept for a few hours before rollAs (it only lowered): no longer read. */
  rollIn?: Record<string, RollBy>;
  /** A switch scenes kept for a while before rollIn: on, typed dice; off, the Roll button. */
  manualIn?: Record<string, boolean>;
}

/**
 * The kinds of roll a player may make themselves: saving throws, attack and
 * damage rolls, initiative, ability checks with death saves, and the damage
 * of spells that call for a save.
 */
export type RollKind = 'saves' | 'attacks' | 'initiative' | 'checks' | 'spellDamage';
export const ROLL_KINDS: RollKind[] = ['saves', 'attacks', 'initiative', 'checks', 'spellDamage'];
/** Who rolls: the server at once, the player pressing Roll (the server rolls then), or the player's own dice typed in. */
export type RollBy = 'engine' | 'player' | 'manual';
/** The campaign's say: the server always, the player always (pressing Roll), or as each player chooses. */
export type CampaignRoll = 'engine' | 'player' | 'choice';
export type RollPrefs = Record<RollKind, RollBy>;
export type CampaignRolls = Record<RollKind, CampaignRoll>;
export const DEFAULT_ROLL_PREFS: RollPrefs = { saves: 'player', attacks: 'engine', initiative: 'engine', checks: 'engine', spellDamage: 'engine' };
export const DEFAULT_CAMPAIGN_ROLLS: CampaignRolls = { saves: 'choice', attacks: 'choice', initiative: 'choice', checks: 'choice', spellDamage: 'choice' };

/** A roll prefs object as sent: every kind present and valid, or null. */
export function rollPrefsOf(v: unknown): RollPrefs | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const out = {} as RollPrefs;
  for (const k of ROLL_KINDS) {
    const x = o[k] ?? DEFAULT_ROLL_PREFS[k];
    if (x !== 'engine' && x !== 'player' && x !== 'manual') return null;
    out[k] = x;
  }
  return out;
}

/** A campaign's roll rules as sent: every kind present and valid, or null. */
export function campaignRollsOf(v: unknown): CampaignRolls | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const out = {} as CampaignRolls;
  for (const k of ROLL_KINDS) {
    const x = o[k] ?? DEFAULT_CAMPAIGN_ROLLS[k];
    if (x !== 'engine' && x !== 'player' && x !== 'choice') return null;
    out[k] = x;
  }
  return out;
}

/** The campaign's say on one kind, from a scene's settings (older scenes kept only saveRolls). */
export function campaignRoll(settings: SceneSettings, kind: RollKind): CampaignRoll {
  const r = settings.rolls?.[kind];
  if (r) return r;
  if (kind === 'saves' && settings.saveRolls === 'auto') return 'engine';
  return 'choice';
}

/**
 * Who rolls a kind of roll for a creature run by this account: the campaign
 * decides, or leaves it to the player. Creatures the GM runs (no
 * controller) always roll on the server. 'player': the player presses Roll,
 * or gives their own dice where the campaign and the GM allow it (old
 * choices of 'manual' read so); never 'manual'.
 */
export function rollBy(settings: SceneSettings, controller: string | null, kind: RollKind, engineOff = false): RollBy {
  if (controller === null) return 'engine';
  const say = campaignRoll(settings, kind);
  if (say === 'engine') return 'engine';
  /* A scene from before the roll settings, set to typed dice: the player types them unless they chose otherwise. */
  const legacy = kind === 'saves' && settings.saveRolls === 'entered' && !settings.rolls ? 'manual' : undefined;
  const mine = settings.players?.[controller]?.[kind] ?? legacy ?? DEFAULT_ROLL_PREFS[kind];
  /* Where the campaign has players roll, a player who leaves it to the server presses Roll all the same. */
  let by: RollBy = say === 'player' && mine === 'engine' ? 'player' : mine;
  if (settings.playerRollsOff) return 'engine';
  /* The player's own choice in play, over every kind (where the campaign has them roll, the server is no choice: the Roll button). */
  const picked = settings.rollAs?.[controller];
  /* Manual dice the GM or the campaign has since taken away: back to the account's choices. */
  const as = picked === 'manual' && !manualAllowed(settings) ? undefined : picked;
  /* With the rules engine off the server rolls nothing for a player: Engine stands as Prompt until it is back on. */
  if (as) by = as === 'engine' && (say === 'player' || engineOff) ? 'player' : as;
  else {
    const sw = settings.manualIn?.[controller];
    if (sw === true && by === 'player') by = 'manual';
    if (sw === false && by === 'manual') by = 'player';
  }
  /* Typed dice are no way of their own any more: a player who rolls presses Roll, or gives their dice where allowed. */
  return by === 'manual' ? 'player' : by;
}

/** What a player may pick in play, and why not where they may not: the GM's switches, or the campaign's say. */
export function rollChoices(settings: SceneSettings, engineOff = false): Record<RollBy, string | null> {
  const any = (say: CampaignRoll) => ROLL_KINDS.some((k) => campaignRoll(settings, k) === say);
  const off = settings.playerRollsOff ? 'The GM has the server rolling everything for now' : null;
  return {
    engine: engineOff ? 'The rules engine is off: Prompt until it is back on' : any('choice') ? null : 'The campaign has you roll these yourself',
    player: off,
    manual: off ?? (settings.manualOff ? 'The GM has entered dice off for now' : null),
  };
}

/**
 * Whether a player may give their own dice for a roll of theirs (they may always press Roll instead): one they roll,
 * not the server, where the GM has not switched entered dice off, with the rules engine on.
 */
export function ownDice(settings: SceneSettings, controller: string | null, kind: RollKind, engineOff = false): boolean {
  return !engineOff && manualAllowed(settings) && rollBy(settings, controller, kind) === 'player';
}

/** Whether typed dice may be used in the scene: the campaign allows them and the GM has not switched them off. */
export function manualAllowed(settings: SceneSettings): boolean {
  return !settings.manualOff && !settings.playerRollsOff;
}

/** Whether any player rolls anything themselves here (the GM's dice switches have something to switch). */
export function playersRoll(settings: SceneSettings): boolean {
  return ROLL_KINDS.some((k) => campaignRoll(settings, k) !== 'engine');
}

/** Ground height. Lower ground is drawn smaller, as seen from above. */
/** Ground: three levels (middle by default) and ramps between them. */
export type Height = 'low' | 'middle' | 'high' | 'ramp';
/** The names scenes used before there were three levels: their high is today's middle, their medium a ramp. */
export type LegacyHeight = 'low' | 'medium' | 'high';

/** A map's light: bright (day), dim (dusk, moonlight) or dark (a dungeon, a moonless night). */
/** Lights a creature can carry: candle, torch, hooded lantern, the Light cantrip. */
export type LightKind = 'candle' | 'torch' | 'lantern' | 'light-spell' | 'inner-lantern';
/** Each light's reach: bright out to `brightFt`, then dim for `dimFt` more. */
export const LIGHTS: Record<LightKind, { name: string; brightFt: number; dimFt: number }> = {
  candle: { name: 'Candle', brightFt: 5, dimFt: 5 },
  torch: { name: 'Torch', brightFt: 20, dimFt: 20 },
  lantern: { name: 'Lantern', brightFt: 30, dimFt: 30 },
  'light-spell': { name: 'Light (cantrip)', brightFt: 20, dimFt: 20 },
  /* A Lantern Moth's own, open (not carried: it comes and goes with the lantern). */
  'inner-lantern': { name: 'Inner Lantern', brightFt: 15, dimFt: 15 },
};
export type LightLevel = 'bright' | 'dim' | 'dark';

/**
 * The fog of war on a map: while on, players see only what the party has
 * revealed. Party tokens reveal what they see as they move, unless the GM
 * has paused it. revealed: the revealed cells as bits in 40 ft blocks,
 * base64 (see fog.ts; older scenes: one character per 1 ft cell, '1'
 * revealed); null: nothing yet.
 */
export interface FogState {
  on: boolean;
  paused: boolean;
  revealed: string | null;
  /** Counts the GM's resets: what was revealed before one is gone (a browser holding older blocks starts again). */
  epoch?: number;
}

/**
 * Something placed on the map that is part of the scene, not a creature: so
 * far, a light (a brazier, a torch in a sconce). The GM places, moves and
 * removes them; anyone may light or douse a light.
 */
export interface MapLight {
  id: string;
  kind: 'light';
  pos: Cell;
  name: string;
  /** Bright light out to this, dim for `dimFt` beyond. */
  brightFt: number;
  dimFt: number;
  lit: boolean;
}
export type MapObject = MapLight;

/**
 * Words on the map: a label (a place's name, in large lettering) or a sign (a
 * marker with a short line; `more` is read when it is clicked). They belong
 * to the map: a map file and a library map carry them, and a scene opened on
 * the map starts with them. Players see a label once the party has explored
 * its spot and a sign while one of them can see it; never a hidden one.
 */
export interface MapLabel {
  id: string;
  kind: 'label' | 'sign';
  pos: Cell;
  text: string;
  more?: string;
  /** A label's lettering. Missing: medium. */
  size?: LabelSize;
  /** The GM's note: players never see it. */
  hidden?: boolean;
}
export type LabelSize = 's' | 'm' | 'l';
/** At most this many labels and signs on one map; their words' longest. */
export const LABEL_LIMITS = { count: 300, text: 60, more: 1000 } as const;

/**
 * A picture placed on the map (a rug, a table, a cart, a roof): the GM
 * moves, sizes and turns it freely. `art` is one of the campaign's pictures
 * (c<n>). A floor picture lies under the creatures; an overhead one (a roof,
 * a canopy) over them. Like labels they belong to the map, fog of war
 * covers them, and players never see a hidden one.
 */
export interface MapImage {
  id: string;
  art: string;
  /** Its middle, in feet from the map's top left corner (to a tenth). */
  x: number;
  y: number;
  /** Its size in feet (to a tenth), before it is turned. */
  w: number;
  h: number;
  /** Turned clockwise, in degrees: 0 up to 360 (to a tenth). Missing: 0. */
  rot?: number;
  /** Missing: floor. */
  layer?: ImageLayer;
  /** A name for the GM's list. */
  name?: string;
  /** Players never see it. */
  hidden?: boolean;
  /**
   * Scenery (a tree, a wall, a roof): the GM handles it only while arranging
   * the map. Missing: loose (a crate, a cart), which the GM can drag, and
   * gather with tokens, at any time.
   */
  scenery?: boolean;
  /**
   * How it is drawn. 'token': a round piece like a creature's token (a crate,
   * a statue), its name under it, square (`w` = `h`, 5 to 30 ft in 5-ft
   * steps), standing on the squares like a creature, never turned, on the
   * floor. Missing: a picture, drawn as it is.
   */
  look?: ImageLook;
  /**
   * It gives light (a lantern, a brazier), from the square under its middle
   * (the nearest open one in it, against a wall). Anyone can light it or put
   * it out. A hidden one gives none.
   */
  light?: PieceLight;
  /**
   * A sign: its name is the line on it, and `more` what it says when
   * clicked. Players see it while one of them can see it.
   */
  sign?: PieceSign;
  /**
   * Where its art is drawn, for a piece carried about: cells of the picture
   * (with what they wall in), as carry.ts keeps them. Missing: all its box.
   */
  shape?: string;
  /**
   * It repeats: its art is laid in tiles this many feet a side (a whole
   * number, TILE_FT), lined up with the map's top left corner, to fill its
   * box; never stretched. It covers all its box. Missing: drawn once.
   */
  tile?: number;
  /**
   * A repeating picture's own shape within its box: round (it fills the box,
   * so an oval in an oblong one), or a cone opening from the middle of its
   * lower side to all its upper one. Missing: all the box.
   */
  area?: AreaShape;
  /** A repeating picture that stops at walls and closed doors: only the ground it can reach from its middle (a cone, from its point). */
  spreads?: boolean;
  /** A repeating picture drawn with an uneven edge. */
  ragged?: boolean;
  /** What a repeating picture does to creatures on it, by the rules engine. Missing: nothing, it is only a picture. */
  effect?: AreaEffect;
  /** The spell that laid it: it goes when that spell ends, unless kept. Only the engine sets it; missing: the GM laid it, or it was kept. */
  source?: AreaSource;
}
export type AreaShape = 'circle' | 'cone';
/** Dice rolled afresh each time an area hurts. */
export interface AreaDamage {
  dice: string;
  type: DamageType;
  bonus?: number;
}
/**
 * What a patch of ground does to a creature whose centre is on it. Two of
 * one name count as one, the worse of them; different ones all apply, but
 * for the movement, where the dearest counts, and slipping, which is one
 * thing however much ice there is.
 */
export interface AreaEffect {
  /** What it is, for the log and for what counts as the same. */
  name: string;
  /** What each foot of movement on it costs on top of the foot itself (1: difficult terrain), 1 to 3. */
  costFt?: number;
  /** Slippery: a Dexterity save against this for every 5 ft moved on it, or fall prone. */
  slipDc?: number;
  /** Damage with no save for every 5 ft moved on it. */
  thorns?: AreaDamage[];
  /** Damage on coming onto it or starting a turn on it, at most once a turn. */
  damage?: AreaDamage[];
  /** The save against `damage`, `condition` and `reel`; `half`: half damage on a success, else none. Missing: no save. */
  save?: { ability: Ability; dc: number; half?: boolean };
  /** Suffered with the damage, or on a failed save: until its next turn, or (`lasts` 'save') until it saves at the end of a turn, gets off it, or a minute passes. */
  condition?: Condition;
  lasts?: 'save';
  /** A foul cloud (Stinking Cloud): starting a turn wholly inside, a failed save loses the creature its action. */
  reel?: boolean;
  /** It is water: slows no one that swims or runs on it. */
  water?: boolean;
}
export interface AreaSource {
  spellId: string;
  name: string;
  /** The caster's token on this scene. */
  casterId: string;
  /** The concentration that holds it; missing for a spell that needs none, whose ground stays until it is taken away. */
  effectId?: string;
  /** The slot it was cast with, for what keeps spells out (SpellZone.globe). */
  slot: number;
  /** The GM keeps it: once the spell ends it stays, as ground of its own. */
  kept?: boolean;
}
export interface PieceLight {
  /** Bright light out to this, dim for `dimFt` beyond: whole feet, 0 to 120 each. */
  brightFt: number;
  dimFt: number;
  lit: boolean;
}
export interface PieceSign {
  more?: string;
}
export type ImageLayer = 'floor' | 'over';
export type ImageLook = 'picture' | 'token';
/** At most this many pictures on one map; the smallest and largest side in feet; a name's longest. */
export const IMAGE_LIMITS = { count: 200, minFt: 0.5, maxFt: 400, name: 60 } as const;
/** One of the pictures that come with Graywatch (public/art/props), placed on any map as it is. */
export const PROP_ART = /^builtin\/props\/[a-z0-9][a-z0-9-]{0,60}\.svg$/;
/** What a picture in a library is filed under. */
export const PICTURE_CATEGORIES = ['ground', 'furniture', 'containers', 'nature', 'structures', 'vehicles', 'dungeon', 'effects', 'other'] as const;
/** A repeating picture's tiles: whole feet a side, from `min` to `max`. */
export const TILE_FT = { min: 1, max: 10 } as const;
export type PictureCategory = (typeof PICTURE_CATEGORIES)[number];
/** At most this many objects on one map. */
export const MAX_OBJECTS = 500;
/** Lights the GM can place, by what they are. */
export const PLACED_LIGHTS: { name: string; brightFt: number; dimFt: number }[] = [
  { name: 'Candle', brightFt: 5, dimFt: 5 },
  { name: 'Torch', brightFt: 20, dimFt: 20 },
  { name: 'Lantern', brightFt: 30, dimFt: 30 },
  { name: 'Brazier', brightFt: 15, dimFt: 15 },
  { name: 'Campfire', brightFt: 20, dimFt: 20 },
  { name: 'Glowing crystal', brightFt: 0, dimFt: 15 },
  { name: 'Light (cantrip)', brightFt: 20, dimFt: 20 },
];

/** The colours a shape on the map may take. */
export const SHAPE_COLORS = ['#d64545', '#e0a030', '#3f8f4f', '#3a6fc4', '#8a55c0', '#222222', '#f2efe6'] as const;
/** At most this many shapes on one map. */
export const MAX_SHAPES = 300;

/**
 * A shape drawn on the map: for the eye only, it changes no rule. In feet
 * from the map's top left corner; a circle fills its box (w = h).
 */
export interface MapShape {
  id: string;
  kind: 'rect' | 'circle';
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  /** Who drew it (a user id): they and the GM may take it away. */
  by: string;
}

/**
 * The Help action, waiting to be used. `attack`: the next attack roll against
 * `targetId` (an enemy within 5 ft of the helper) by a creature on the
 * helper's side, other than the helper, has advantage. `check`: the next
 * ability check of `targetId` (an ally) has advantage. Either lapses as the
 * helper's next turn starts; an attack help also as the fight ends.
 */
export interface Help {
  id: string;
  helperId: string;
  kind: 'attack' | 'check';
  targetId: string;
}

/** What the GM's mass change does (gm.mass). */
export type MassOp = 'heal' | 'damage' | 'one' | 'down';

/** A monster's numbers as it was made, before the GM scaled it (gm.scale). */
export interface ScaleBase {
  ac: number;
  maxHp: number;
  attacks: Attack[];
  spellcasting: Spellcasting | null;
}

/** A named countdown on the map. */
/**
 * A passing screen effect: an earthquake's shake, a flash that blinds and fades; the world
 * falling away (everyone's view drawn back from the map, fast and then slowing, until it is a
 * speck) and its return.
 */
export type ScreenFx = 'shake' | 'flash' | 'fall' | 'return';
export const SCREEN_FX: readonly ScreenFx[] = ['shake', 'flash', 'fall', 'return'];

export interface SceneTimer {
  name: string;
  /** When it was set and when it runs out, in epoch ms. */
  startedAt: number;
  endsAt: number;
  /** The players see it too; otherwise the GM alone. */
  shown: boolean;
}

export interface SceneState {
  id: string;
  campaignId: string | null;
  /** The rules it is played by, as its campaign's; missing: 5e. */
  ruleset?: 'talents';
  name: string;
  status: 'new' | 'open';
  map: MapRef;
  /** Locked: only the GM moves tokens, in combat or out of it. */
  locked: boolean;
  /**
   * Pathfinding off (false): every token, players' included, goes straight
   * where it is put, through walls, ledges and creatures, and may be placed
   * anywhere on the map; in combat a move still costs the straight-line
   * distance and provokes nothing. Missing or true: walls, heights and
   * creatures are respected. A token left where it can't stand when
   * pathfinding comes back on may walk out: its way is free until it first
   * reaches open ground.
   */
  pathfinding?: boolean;
  /**
   * The rules engine. Missing or true: the server plays the rules. False:
   * it rolls nothing for anyone and resolves nothing. Tokens move anywhere,
   * any time, any distance (players' too, unless movement is locked); turns,
   * initiative and the action pips are kept as advice; attacks are dice
   * the player rolls by button, to hit and for damage; a spell spends its
   * slot and is drawn, and does nothing more; the clock stands still, no
   * effect runs out or acts on its own, and concentration is not kept.
   * Statuses come and go by the GM's hand.
   */
  engine?: boolean;
  /**
   * The picture under the map, stretched over its whole extent: `c<n>` (a campaign picture), `m<account>.<map>` (the
   * picture of the library map the scene was opened on, shared with every scene on it) or `builtin/<file>`. None: terrain only.
   */
  background?: string | null;
  /**
   * Ground height by 1 ft cell, row-major like the terrain (see heightAt);
   * scenes from before kept it by 5 ft square (see upgradeHeights): '0' low, '1' ramp, '2' middle, '3' high (before
   * there were three levels, '2' was called high and '1' medium). Missing or null: the map is
   * flat and has no heights; squares the GM has not painted are middle.
   * Lower ground draws tokens smaller (as seen from above). A ramp joins
   * the levels at its ends: ordinary movement, except a ladder (see
   * laddersOf), which costs double and is no place to end a turn.
   */
  heights?: string | null;
  /**
   * Doors the GM has opened or shut, by door (see doorsOf): true open,
   * false shut. A door not listed stays as the map draws it.
   */
  doors?: Record<string, boolean>;
  /** The map's light. Missing: bright. */
  light?: LightLevel;
  /** The fog of war. Missing: off, nothing revealed. */
  fog?: FogState;
  /** Shapes drawn on the map, oldest (lowest) first. Missing: none. */
  shapes?: MapShape[];
  /** The last shape number handed out (ids are sh1, sh2, …). */
  shapeSeq?: number;
  /** Objects placed on the map (lights). */
  objects?: MapObject[];
  /** The last object number handed out (ids are ob1, ob2, …). */
  objectSeq?: number;
  /** Labels and signs on the map. Missing: none. */
  labels?: MapLabel[];
  /** The last label number handed out (ids are lb1, lb2, …). */
  labelSeq?: number;
  /** Pictures placed on the map, drawn in this order (the last on top). Missing: none. */
  images?: MapImage[];
  /** The last picture number handed out (ids are im1, im2, …). */
  imageSeq?: number;
  /** What ground (AreaEffect.name) has struck each creature, with the turn mark it happened on: once a turn each. Missing: none. */
  areaStruck?: Record<string, Record<string, number>>;
  /** The GM's countdown on the map. Missing or null: none. */
  timer?: SceneTimer | null;
  /** The GM has darkened the screen: everyone at the table sees black until the GM lifts it or moves the players. Missing: not dark. */
  dark?: boolean;
  /**
   * Dark and windy (a GM effect): the players' screens dim and dead leaves blow
   * across; the light is dim at most while it lasts. was: the light before it
   * began, which comes back when it ends, if it was bright. Missing: calm.
   */
  gloom?: { was: LightLevel };
  /** The GM's walking speed: walks out of combat play this many hundredths as fast (PACE_STEPS); drawing only. Missing: 100, as ever. */
  pace?: number;
  /** Lingering spell areas held by concentration (Moonbeam, Spirit Guardians, Call Lightning). Missing: none. */
  zones?: SpellZone[];
  mode: 'free' | 'combat';
  tokens: Record<string, Token>;
  /** Token ids in the order they were placed (deterministic iteration; JSONB reorders object keys). */
  tokenOrder: string[];
  monsters: Record<string, Monster>;
  combat: CombatState | null;
  /** Prepared encounters, in the order made. Missing on scenes saved before encounters existed. */
  encounters?: Encounter[];
  /** The highest number given to each monster name ("Goblin #3" counts 3 for Goblin), so numbers are never reused. */
  nameCounts?: Record<string, number>;
  /** The last encounter number handed out (ids are e1, e2, …). */
  encounterSeq?: number;
  pending: PendingReaction | null;
  /** Help given and not yet used (the Help action). Missing: none. */
  helps?: Help[];
  /**
   * The game clock, in seconds. Copied from the campaign when the scene
   * opens; moves 6 s per combat round and when the GM lets time pass.
   */
  clock: number;
  /** Saving throws waiting for players to roll. Turn actions wait for them. */
  prompts: SavePrompt[];
  /**
   * A fight waiting for players to roll initiative: it starts once the
   * last of them has (or the GM rolls the rest). Nobody acts meanwhile.
   */
  initiative?: InitiativeWait | null;
  /** A damaging spell waiting for its caster's damage roll. */
  castWait?: CastWait | null;
  /** A weapon attack waiting for its player's dice. */
  attackWait?: AttackWait | null;
  /** A dying character's death save, waiting for its player to roll it. */
  deathSave?: { creatureId: string; deadline: number | null } | null;
  /** The GM's secret rolls not yet revealed, newest last (at most 20). */
  secretRolls?: DiceRoll[];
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
  art: string | null;
  /** The light it carries, if any. */
  light: LightKind | null;
  inCombat: boolean;
  /** Called up by a spell: never makes saves (it always succeeds) or reactions, and acts only through its caster. */
  summon?: SummonLink;
  /** Called up by a feature, with a turn of its own (Song of the Dryad, a familiar). */
  bond?: Bond;
  initiative: number | null;
  surprised: boolean;
  turn: TurnBudget;
  /** The effect this creature is concentrating on, if any. */
  concentratingOn: string | null;
  /** Help aimed at this creature (the Help action): on an enemy, the next attack on it by the helper's side; on an ally, its next check. */
  helps?: Help[];
  /** Dice that effects add to its attack rolls and saves, with the effect giving each. */
  attackDice: { effectId: string; dice: string }[];
  saveDice: { effectId: string; dice: string }[];
  /** From effects (EffectMods): outlined, glowing, slowed, weakened, hasted, lethargic. */
  outlined: boolean;
  glowing: boolean;
  slowed: boolean;
  /** Cannot take reactions (EffectMods.stifled, or an enemy Channel Weaver's static aura). */
  stifled?: boolean;
  /** Disadvantage on concentration saves (an enemy Channel Weaver's static aura). */
  frayed?: boolean;
  climbing: boolean;
  guided: boolean;
  resize: 'enlarge' | 'reduce' | null;
  weakened: boolean;
  hasted: boolean;
  lethargic: boolean;
  /** Blur: attacks against it have disadvantage. */
  blurred?: boolean;
  /** Alchemic Shift (a Transmuter): shallow water costs it nothing more. */
  swimming?: boolean;
  /** Dazzling Shell: disadvantage on its next attack roll. */
  dazzled?: boolean;
  /** The diviners reading it (Read the Foe) and those that have seen it before (Seen It Before). */
  readBy?: string[];
  seenBy?: string[];
  /** Shimmery Barbs: advantage on its next attack roll. */
  edge?: boolean;
  /** Shimmery Barbs: disadvantage on the next attack roll against it. */
  warded?: boolean;
  /** Rattled (a weapon effect): disadvantage on its next attack roll. */
  rattled?: boolean;
  /** A Sigil Knight's lit sigils, oldest first. */
  sigils?: Sigil[];
  /** Last Stand: a Defender holding the line; foes within 30 ft can attack no one else. */
  lastStand?: boolean;
  /** Staked: its speed is 0 until it pulls free (`pin.pull`), a Strength check against this DC. */
  pinned?: number;
  /** Magic Weapon: added to its weapon attack and damage rolls. */
  weaponBonus?: number;
  /** Mask of the Myrmidon: standing in a friendly bard's mask, added to the damage of its attack hits. */
  rallied?: number;
  /** Sacred Weapon: added to its weapon attack rolls. */
  weaponToHit?: number;
  /** Defending: taken off the attacks of its Defending weapon (traits.defending) this turn. */
  defending?: number;
  /** Raging (EffectMods.rage): more damage on Strength melee weapon hits. */
  raging?: number;
  frenzied?: boolean;
  /** Reckless Attack (EffectMods.reckless and exposed). */
  reckless?: boolean;
  exposed?: boolean;
  /** Aura of Protection: a friendly paladin's Charisma modifier, added to its saving throws. */
  auraSave?: number;
  /** Waltz of the Mirror is on it (EffectMods.waltz). */
  waltzing?: boolean;
  /** Its Inner Lantern is open (EffectMods.lantern): it sheds the lantern's light, and lures the foes in its bright light. */
  lanternLit?: boolean;
  /** The ally it has picked to guard (CombatState.guarding); `near`: close enough to step in. */
  guarding?: { id: string; name: string; near: boolean };
  /** Those guarding it, each by its feature. */
  guardedBy?: { id: string; name: string; near: boolean }[];
  /** Drawn by a Flare (EffectMods.drawnTo): disadvantage on attacks against anyone but that creature. */
  drawnTo?: string;
  /** Tarantella is on it: it moves through enemies' spaces. */
  tumbling?: boolean;
  /** The verses it stands in (College of Song): Valor's thunder on weapon hits; Swiftness and Resolve are already in its speed and save advantages. */
  verses?: Verse[];
  /** Fire Shield: the element its flames burn attackers with (warm: fire; chill: cold). */
  fireShield?: DamageType;
}

/** A map and the creatures on it: everything grid and rules functions need. */
export interface Board {
  map: GridMap;
  creatures: Record<string, Creature>;
  /** The scene's heights (SceneState.heights): ladders cost extra movement. Missing or null: flat. */
  heights?: string | null;
  /** Objects on the map (placed lights). */
  objects?: MapObject[];
  /** Lingering spell areas. */
  zones?: SpellZone[];
  /** Pictures that do something to creatures on them (MapImage.effect). */
  areas?: MapImage[];
}

/**
 * A spell's lingering area on a scene, held by its caster's concentration
 * (its id is the concentration's effect id). It hurts creatures that enter
 * it or start their turn in it (Moonbeam, Spirit Guardians), or lets the
 * caster call down a strike as an action (Call Lightning).
 */
export interface SpellZone {
  id: string;
  spellId: string;
  name: string;
  /** The caster's token on this scene. */
  casterId: string;
  /**
   * 'beam': a column of light the caster can move; 'aura': around the caster,
   * moving with it; 'storm': a cloud that strikes where the caster calls;
   * 'growth': ground overgrown where it was cast (Plant Growth, Spike
   * Growth), slow to cross and perhaps thorny. A growth that needs no
   * concentration stays until the GM clears it. 'cloud': a foul cloud where
   * it was cast (Stinking Cloud): every creature that starts its turn in it,
   * the caster too, saves or loses its action; those immune to poison are not troubled.
   * 'orb': a burning ball (Flaming Sphere): every creature that ends its turn
   * within its radius saves; the caster rolls it along as a bonus action, and
   * it stops against the first creature it rams, which saves too.
   */
  kind: 'beam' | 'aura' | 'storm' | 'growth' | 'cloud' | 'orb';
  /** The centre (feet); an aura's follows its caster, so this is null. */
  at: Cell | null;
  /** The area that hurts (beam, aura), or each strike's (storm). */
  radiusFt: number;
  /** Beam: how far the caster's action moves it. Storm: how far from the centre a strike may land. */
  reachFt: number;
  save: { ability: Ability; dc: number };
  /** Rolled afresh each time it strikes; at the slot it was cast with. */
  damage: { dice: string; bonus: number; type: DamageType }[];
  half: boolean;
  /** Only creatures hostile to the caster are hurt (Spirit Guardians); and their speed is halved inside. */
  enemiesOnly: boolean;
  slows: boolean;
  /** A Channel Weaver's static aura: enemies inside cannot take reactions and have disadvantage on concentration saves. It hurts nobody. */
  stifles?: boolean;
  /**
   * A globe (Globe of Invulnerability): no harm of its own; a spell of this
   * level or lower cast from outside it cannot touch a creature inside, and an
   * area from outside (a beam, another's aura) stops at its edge.
   */
  globe?: number;
  /** A Warding Glyph (an Abjurer's): its side standing in it have this much more AC and on saves. It hurts nobody. */
  glyph?: number;
  /** The slot it was cast with (zones from before this was kept have none, and no globe stops them). */
  slot?: number;
  /** Who it has struck, with the turn mark it happened on: once a turn each. */
  struck: Record<string, number>;
  /** Growth: what each foot of movement inside costs on top of the foot itself (1: difficult terrain; 3: Plant Growth's 4 ft per foot). */
  costFt?: number;
  /** Growth: `damage` is dealt, with no save, for every this many feet a creature moves inside (Spike Growth: 5). */
  everyFt?: number;
  /** Growth that is ice (Sleet Storm): a save (`save`) for every this many feet a creature moves inside, or it falls prone. */
  slipFt?: number;
  /**
   * A bard's mask (an aura): 'devil' and 'jester' put foes that fail the save
   * under `fails` until their next turn; 'myrmidon' blesses the bard's side
   * inside it (1d4 on attack rolls and saves) and adds `rally` to their hits.
   */
  mask?: Mask;
  fails?: Condition[];
  rally?: number;
  /**
   * A bard's verse (an aura, no concentration): its side inside shares it.
   * It runs out at `endsAt` as the bard's turn starts; `tempHp`: Resolve's
   * temporary hit points at the start of each turn.
   */
  verse?: Verse;
  /**
   * A Fletchwarden's arrows on the map (growth, so ground the zone passes
   * over): 'waymark', an arrow left a minute where a marked shot fell
   * (`pinnedId`: the creature its Stake pinned); 'flare', its light, in which
   * no one is hidden; 'tripwire', from `at` to `to`, which trips foes that
   * cross it; 'tether', which holds `creatureId` within `radiusFt` of `at`.
   */
  shaft?: { kind: 'waymark' | 'flare' | 'tripwire' | 'tether'; to?: Cell; pinnedId?: string; creatureId?: string };
  endsAt?: number;
  tempHp?: number;
}

/** What a Channel Weaver's overflowing staff does, by the d6 (1 the worst). */
export const OVERFLOW_NAMES = ['Backlash', 'Scatter', 'Static', 'Glimmer', 'Shell', 'Wellspring'];

/** A sorcerer's Metamagic, picked as the spell is cast (Subtle has nothing to change in Graywatch yet). */
export type Metamagic = 'careful' | 'distant' | 'empowered' | 'extended' | 'heightened' | 'quickened' | 'subtle' | 'twinned';
export const METAMAGIC: readonly Metamagic[] = ['careful', 'distant', 'empowered', 'extended', 'heightened', 'quickened', 'subtle', 'twinned'];
export const METAMAGIC_NAMES: Record<Metamagic, string> = {
  careful: 'Careful Spell',
  distant: 'Distant Spell',
  empowered: 'Empowered Spell',
  extended: 'Extended Spell',
  heightened: 'Heightened Spell',
  quickened: 'Quickened Spell',
  subtle: 'Subtle Spell',
  twinned: 'Twinned Spell',
};

export type Dance = 'ballet' | 'waltz' | 'tarantella' | 'pas-de-deux';
export const DANCES: readonly Dance[] = ['ballet', 'waltz', 'tarantella', 'pas-de-deux'];

export type Verse = 'valor' | 'swiftness' | 'resolve';
export const VERSES: readonly Verse[] = ['valor', 'swiftness', 'resolve'];

export type Mask = 'devil' | 'jester' | 'myrmidon';
export const MASKS: readonly Mask[] = ['devil', 'jester', 'myrmidon'];

/* ------------------------------------------------------------------ */
/* Intents: what a client asks for. The engine decides what happens.  */
/* ------------------------------------------------------------------ */

/** Everything the GM can set directly. Each group is written to the stream that owns it. */
export interface GmSetFields {
  /* vitals: the character's stream for a character, the scene for a monster */
  hp?: number;
  tempHp?: number;
  conditions?: Condition[];
  slotsUsed?: number[];
  /* token */
  pos?: Cell;
  hidden?: boolean;
  side?: Side;
  /* monster stats (a character's come from its sheet) */
  name?: string;
  /** The player (user id) who runs it, a summons or a hireling; null: the GM. */
  controller?: string | null;
  ac?: number;
  maxHp?: number;
  speedFt?: number;
  /* combat */
  initiative?: number;
  movementUsedFt?: number;
  actionUsed?: boolean;
  bonusUsed?: boolean;
  reactionUsed?: boolean;
}

export type SceneIntent =
  | { type: 'scene.create'; name: string; mapId: string; /** Start with fog of war: by default as the server says (on). */ fog?: boolean }
  /**
   * Lock or unlock movement. Locking, `stops`: where the players' tokens still
   * walking on the GM's screen have got to; they stop there at once (the move
   * was taken whole, only the walk was still being drawn).
   */
  | { type: 'scene.lock'; locked: boolean; stops?: { creatureId: string; pos: Cell }[] }
  /** The talents ruleset: a talent used, on these targets, with this attack (the one in hand when left out). */
  | { type: 'talent.use'; creatureId: string; talentId: string; targetIds?: string[]; attackId?: string }
  | { type: 'scene.pathfinding'; on: boolean }
  /** The campaign's roll rules (GM only), as the campaign now has them. */
  | { type: 'scene.rolls'; rolls: CampaignRolls; manual: boolean }
  /** A player's own roll choices, for the creatures they run (players only). */
  | { type: 'rolls.mine'; rolls: RollPrefs }
  /** The GM's switches for this scene: players' rolls off, manual dice off (each takes a choice away). */
  | { type: 'scene.rollsOff'; player: boolean; manual: boolean }
  /** A player's choice in this scene, for every roll left to them: the server, the Roll button, typed dice; or back to their account's (null). */
  /** The player's own choice in play, over all their rolls; null: as their account says. */
  | { type: 'rolls.as'; by: RollBy | null }
  /**
   * The rules engine on or off (GM only; on by default). Off, the server
   * rolls nothing for anyone: see SceneState.engine.
   */
  | { type: 'scene.engine'; on: boolean }
  | { type: 'scene.background'; art: string | null }
  /** Paints the 5 ft squares from one corner to the other (in feet, either order) at one height. */
  | { type: 'scene.height'; from: Cell; to: Cell; level: Height }
  /** Takes every height away: the map is flat again. */
  | { type: 'scene.flatten' }
  /** Opens or shuts a door (its key from doorsOf). */
  | { type: 'scene.door'; door: string; open: boolean }
  /** Draws a shape on the map (anyone at the table). */
  | { type: 'shape.add'; kind: 'rect' | 'circle'; x: number; y: number; w: number; h: number; color: string }
  /** Takes a shape away (whoever drew it, or the GM). */
  | { type: 'shape.remove'; id: string }
  /** Moves a shape: its new top left corner, in feet (whoever drew it, or the GM). */
  | { type: 'shape.move'; id: string; x: number; y: number }
  /** Places a light on the map (GM). */
  | { type: 'object.add'; kind: 'light'; pos: Cell; name: string; brightFt: number; dimFt: number }
  /** Takes an object off the map (GM). */
  | { type: 'object.remove'; id: string }
  /** Puts a label or a sign on the map (GM). */
  | { type: 'label.add'; kind: MapLabel['kind']; pos: Cell; text: string; more?: string; size?: LabelSize; hidden?: boolean }
  /** Changes a label or sign: where it stands, its words, size, or whether players may see it (GM). An empty `more` takes it away. */
  | { type: 'label.set'; id: string; pos?: Cell; text?: string; more?: string; size?: LabelSize; hidden?: boolean }
  /** Takes a label or sign off the map (GM). */
  | { type: 'label.remove'; id: string }
  /** Takes all the map's labels, or all its signs, away at once (GM). */
  | { type: 'labels.clear'; kind: 'label' | 'sign' }
  /** Places a picture on the map (GM). */
  | {
      type: 'image.add';
      art: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rot?: number;
      layer?: ImageLayer;
      name?: string;
      hidden?: boolean;
      scenery?: boolean;
      look?: ImageLook;
      light?: { brightFt: number; dimFt: number; lit?: boolean } | null;
      sign?: PieceSign | null;
      /** Its shape (MapImage.shape); null: all its box. */
      shape?: string | null;
      /** It repeats in tiles this many feet a side (MapImage.tile). */
      tile?: number | null;
      /** A repeating one's shape, edge, whether walls stop it, and what it does (MapImage). */
      area?: AreaShape | null;
      spreads?: boolean;
      ragged?: boolean;
      effect?: AreaEffect | null;
    }
  /** Moves, sizes, turns, renames, hides or shows a picture, or brings it to the front or sends it to the back of its layer (GM). */
  | {
      type: 'image.set';
      id: string;
      x?: number;
      y?: number;
      w?: number;
      h?: number;
      rot?: number;
      layer?: ImageLayer;
      name?: string;
      hidden?: boolean;
      scenery?: boolean;
      look?: ImageLook;
      /** Null: it gives no more light, or is no longer a sign. */
      light?: { brightFt: number; dimFt: number; lit?: boolean } | null;
      sign?: PieceSign | null;
      /** Its shape (MapImage.shape); null: all its box. */
      shape?: string | null;
      /** It repeats in tiles this many feet a side (MapImage.tile); null: drawn once. */
      tile?: number | null;
      /** A repeating one's shape (null: all its box), edge, whether walls stop it, and what it does (null: nothing). */
      area?: AreaShape | null;
      spreads?: boolean;
      ragged?: boolean;
      effect?: AreaEffect | null;
      to?: 'front' | 'back';
    }
  /** Moves several pictures by the same feet at once, such as with a group of tokens (GM). */
  | { type: 'images.shift'; ids: string[]; dx: number; dy: number }
  /** Turns several pictures together about a point (feet), by degrees clockwise: each centre goes round it, and each picture turns with it (GM). */
  | { type: 'images.turn'; ids: string[]; cx: number; cy: number; deg: number }
  /** Whether ground a spell laid stays when the spell ends (GM); ground of a spell nothing ends becomes its own at once. */
  | { type: 'image.keep'; id: string; keep: boolean }
  /** Takes a picture off the map (GM); ground a spell laid ends that spell. */
  | { type: 'image.remove'; id: string }
  /** Takes every picture off the map at once, scenery too (GM). */
  | { type: 'images.clear' }
  /** Lights a piece that gives light, or puts it out (anyone). */
  | { type: 'image.lit'; id: string; lit: boolean }
  /** Turns the map's signs and placed lights of old into pieces that carry them, as many as there is room for (GM). */
  | { type: 'pieces.adopt' }
  /** The caster's action on its zone: move the beam to `point` (Moonbeam), or call a strike there (Call Lightning). */
  | { type: 'zone.act'; id: string; point: Cell }
  /** Spiritual Weapon: as its caster's bonus action, move the weapon (optional) and strike a creature next to it (optional). */
  | { type: 'summon.act'; summonId: string; point?: Cell; targetId?: string; attackId?: string }
  /** A familiar or companion comes to `point`: called back from its pocket of elsewhere, or (a companion) made anew. `mode`: a companion's form. */
  | { type: 'pet.call'; creatureId: string; key: string; point: Cell; mode?: string }
  /** A familiar or companion is sent away; it keeps its hit points till called back. */
  | { type: 'pet.dismiss'; creatureId: string; key: string }
  /** Pact of the Chain: one attack of the Attack action given up for the familiar to strike with its reaction. */
  | { type: 'familiar.strike'; creatureId: string; targetId: string; attackId?: string }
  /** The GM clears a spell's area from the map (an overgrowth that needs no concentration). */
  | { type: 'zone.clear'; id: string }
  /** The caster moves its mark (Hunter's Mark) off a creature that has dropped to 0 HP, or gone, onto another: a bonus action in combat. */
  | { type: 'mark.move'; casterId: string; targetId: string }
  | { type: 'inspire'; casterId: string; targetId: string }
  /** Font of Magic: sorcery points made into a spell slot of level `make` (1-5), or a slot of level `burn` made into points. */
  | { type: 'font'; creatureId: string; make?: number; burn?: number }
  /** Glass Step (Mirrorsoul): a bonus action, the sorcerer and its reflection swap places. */
  | { type: 'glass.step'; creatureId: string }
  /** Siphon (Channel Weaver): a bonus action, the staff's Charge becomes a spell slot and Gather the Weave ends. */
  | { type: 'siphon'; creatureId: string }
  | { type: 'mask.don'; creatureId: string; mask: Mask }
  /** One with Shadows: invisible, in dim light or darkness, until it moves, attacks or casts. */
  | { type: 'shadows.merge'; creatureId: string }
  /** Hide in Plain Sight: a minute spent camouflaged, out of a fight; +10 to Stealth checks until it moves (again to stand it down). */
  | { type: 'camouflage'; creatureId: string }
  /**
   * An original arcane school's own act (a wizard): `targetId` for Read the
   * Foe, Unravel, Compelled Step, Puppet's String (with `victimId`, whom the
   * puppet strikes) and Bone Servant; `point` for Doorstep, Compelled Step
   * and Decoy; `form` for Alchemic Shift; `effectId` for which spell Unravel ends.
   */
  | {
      type: 'school';
      creatureId: string;
      act: SchoolAct;
      targetId?: string;
      victimId?: string;
      point?: Cell;
      form?: ShiftForm;
      effectId?: string;
    }
  | { type: 'offering.give'; creatureId: string }
  | { type: 'nova'; creatureId: string }
  | { type: 'chain.bind'; creatureId: string; targetId: string }
  | { type: 'rage'; creatureId: string; frenzy?: boolean }
  | { type: 'rage.end'; creatureId: string }
  | { type: 'reckless'; creatureId: string }
  | { type: 'frenzy.strike'; attackerId: string; targetId: string; attackId: string }
  | { type: 'intimidate'; creatureId: string; targetId: string }
  | { type: 'storm.ride'; creatureId: string; point: Cell }
  | { type: 'storm.bolt'; creatureId: string; targetId: string }
  | { type: 'earth.shake'; creatureId: string }
  /** Riptide (Tide Domain): Channel Divinity, the creatures picked within 30 ft; `pull` toward the cleric, else away. */
  | { type: 'riptide'; creatureId: string; targetIds: string[]; pull?: boolean }
  /** Storm Surge (Tide Domain): every creature within 10 ft, once a short rest. */
  | { type: 'storm.surge'; creatureId: string }
  | { type: 'hearthfire'; creatureId: string }
  | { type: 'wrong.turn'; creatureId: string }
  /** Crossing (Crossroads Domain): swap places with the willing creature `targetId`. */
  | { type: 'crossing'; creatureId: string; targetId: string }
  /** Stonefall (Circle of Stone): a Wild Shape use, the ground heaves around the druid. */
  | { type: 'stonefall'; creatureId: string }
  /** Aspect of the Wild (Circle of the Wild Heart): a Wild Shape use, the aspects taken (as many as the druid holds at once). */
  | { type: 'aspect'; creatureId: string; aspects: Aspect[] }
  /** Ranger archetypes: Giant Killer (a reaction, on the big creature's turn), Horde Breaker, Volley, Bring It Down readied, Mistwalk. */
  | { type: 'giant.kill'; creatureId: string; targetId: string; attackId?: string }
  | { type: 'horde.break'; creatureId: string; targetId: string; attackId: string }
  | { type: 'hunt.volley'; creatureId: string; targetId: string; attackId?: string }
  | { type: 'bring.ready'; creatureId: string; on: boolean }
  /** Stealth (house rule): on, the next thing conditioned on stealth takes it as so, and spends it; the table agrees when it may be on. */
  | { type: 'stealth.set'; creatureId: string; on: boolean }
  /** Protection, Guardian's Instinct: the ally it guards from now on (null: no one). Free, at any moment of a fight; the reaction goes when it steps in. */
  | { type: 'guard.set'; creatureId: string; allyId: string | null }
  | { type: 'mistwalk'; creatureId: string; point: Cell }
  /** Guarded Stance (Sellsword): a bonus action, +2 AC until the start of its next turn. */
  | { type: 'guard.stance'; creatureId: string }
  /** Nightshade: a bonus action and a dose (Dreamless: its long-rest use): a coating on its weapons, or a draught drunk. */
  | { type: 'substance.use'; creatureId: string; substance: Substance }
  /** Vanishing Trick (Glimmerhand): a bonus action, once a short rest. */
  | { type: 'vanish'; creatureId: string }
  /** Call the Swarm (Circle of the Hive): a Wild Shape use, a swarm at each point. */
  | { type: 'swarm.call'; creatureId: string; points: Cell[] }
  | { type: 'shield.bash'; creatureId: string; targetId: string }
  | { type: 'sigil.kindle'; creatureId: string; sigil: Sigil }
  | { type: 'sun.flare'; creatureId: string }
  | { type: 'forsworn.strength'; creatureId: string }
  /** Divine Smite: ready a slot of `level` for the next melee weapon hit, or stand it down (null). Free. */
  | { type: 'smite.ready'; creatureId: string; level: number | null }
  /** Stunning Strike: readied (`on`) for the next melee hit, or stood down. */
  | { type: 'stun.ready'; creatureId: string; on: boolean }
  /** Stillness of Mind: the action ends charmed and frightened on itself. */
  | { type: 'stillness'; creatureId: string }
  /** Wholeness of Body: the action, once a long rest. */
  | { type: 'wholeness'; creatureId: string }
  /** Toll (Iron Bell): 1 ki, once a turn, bursts its rings on every ringing foe within 30 ft. */
  | { type: 'bell.toll'; creatureId: string }
  /** Great Bell: the action and 3 ki, a 20-ft peal on its foes. */
  | { type: 'bell.great'; creatureId: string }
  /** Venom Fang (Serpent): readied for the next unarmed hit, or stood down. */
  | { type: 'venom.ready'; creatureId: string; on: boolean }
  /** Thousand Fangs (Serpent): the action and 3 ki, an unarmed strike at every foe in reach. */
  | { type: 'fangs'; creatureId: string }
  /** Inner Lantern: open it or shutter it (a bonus action in a fight). */
  | { type: 'lantern'; creatureId: string; open: boolean }
  /** Flare (Lantern Moth): the action and 3 ki, a short rest's uses. */
  | { type: 'lantern.flare'; creatureId: string }
  /** Lay on Hands: heal what `targetId` is missing from the pool, or spend 5 to cure its poison (`cure`). */
  | { type: 'lay.hands'; creatureId: string; targetId: string; cure?: boolean }
  | { type: 'divine.sense'; creatureId: string }
  | { type: 'sacred.weapon'; creatureId: string }
  /** A Defending weapon: this much of its bonus moved to AC until the start of the creature's next turn (free, once a turn). */
  | { type: 'defend.shift'; creatureId: string; amount: number }
  /** A bonus-action weapon effect (Parry), made with this attack's weapon. */
  | { type: 'weapon.effect'; creatureId: string; attackId: string; effect: string }
  /** Preserve Life: Channel Divinity, its pool shared among the wounded within 30 ft (`targetIds`: only these). */
  | { type: 'preserve.life'; creatureId: string; targetIds?: string[] }
  /** Turn Undead / Turn the Unholy (CreatureTraits.turning). */
  | { type: 'turn.unholy'; creatureId: string }
  | { type: 'verse.sing'; creatureId: string; verse: Verse }
  /** `targetId`: the ally Pas de Deux swaps places with. */
  | { type: 'dance'; creatureId: string; dance: Dance; targetId?: string }
  /** The spell the caster concentrates on, made again at a creature (Vampiric Touch's touch). */
  | { type: 'spell.repeat'; casterId: string; targetId: string }
  /** Moves an object (GM), or lights or douses a light (anyone). */
  | { type: 'object.set'; id: string; pos?: Cell; lit?: boolean }
  /** The GM: fog of war on or off (what was revealed is kept either way). */
  | { type: 'fog.set'; on: boolean }
  /** The GM: party moves stop revealing (paused) or start again, revealing what the party sees from where it stands. */
  | { type: 'fog.pause'; paused: boolean }
  /** The GM: cover the whole map again. */
  | { type: 'fog.reset' }
  /** The GM: the map's light. */
  | { type: 'scene.light'; level: LightLevel }
  | { type: 'token.place'; pos: Cell; monster?: MonsterInit; characterId?: string; side?: Side; hidden?: boolean; joinCombat?: boolean; art?: string | null }
  | { type: 'token.art'; tokenId: string; art: string | null; alike?: boolean }
  | { type: 'token.light'; tokenId: string; light: LightKind | null }
  | { type: 'token.remove'; tokenId: string }
  | { type: 'combat.start'; encounterId?: string; participants?: string[]; surprised?: string[] }
  /** A player rolls their creature's initiative as a fight starts; `natural` with typed dice (two with advantage). */
  | { type: 'initiative.roll'; creatureId: string; natural?: number[] }
  /** The server rolls the initiative still waiting (the GM at any time; anyone once it times out). */
  | { type: 'initiative.expire' }
  /** The dying character's death save: `natural` is the player's own d20, typed in. */
  | { type: 'death.roll'; creatureId: string; natural?: number[] }
  /** Rolls a death save still waiting: the GM at any time, anyone once it has timed out. */
  | { type: 'death.expire' }
  /** The waiting attack's d20s to hit: `natural` are the player's own, typed in. */
  | { type: 'attack.hit'; natural?: number[] }
  /** The waiting attack's damage: `dice` are the player's own, part by part. */
  /** Each part's dice as they fell, or the part's total. */
  | { type: 'attack.damage'; dice?: (number[] | number)[] }
  /** Takes back a waiting attack before its d20 is rolled. */
  | { type: 'attack.cancel' }
  /** Rolls what is left of a waiting attack: the GM at any time, anyone once it has timed out. */
  | { type: 'attack.expire' }
  /** The waiting spell's damage: `dice` are the player's own, part by part. The cast then goes ahead. */
  | { type: 'cast.roll'; dice?: (number[] | number)[] }
  /** Takes back a spell waiting for its damage roll: nothing was spent. */
  | { type: 'cast.cancel' }
  /** Has the server roll a waiting spell's damage and cast it: the GM at any time, anyone once it has timed out. */
  | { type: 'cast.expire' }
  | { type: 'combat.join'; creatureId: string }
  | { type: 'combat.leave'; creatureId: string }
  | { type: 'combat.reorder'; creatureId: string; index: number }
  | { type: 'encounter.create'; name?: string; monsters?: string[] }
  | { type: 'encounter.rename'; encounterId: string; name: string }
  | { type: 'encounter.delete'; encounterId: string }
  | { type: 'encounter.add'; encounterId: string; creatureId: string }
  | { type: 'encounter.remove'; encounterId: string; creatureId: string }
  | { type: 'encounter.characters'; encounterId: string; all: boolean }
  | { type: 'encounter.finish'; encounterId: string; finished: boolean }
  | { type: 'combat.end' }
  /** `instant` (GM): the table sees the token put there, not walk. */
  | { type: 'move'; creatureId: string; path: Cell[]; instant?: boolean }
  /**
   * A group moved together, outside combat (each as by `move`, in order):
   * one that cannot is left where it is; refused only if none can.
   */
  /**
   * A group moved together, as one: each creature walks its path (or, with
   * `place`, the GM sets it down at the path's end), as best it can; and the
   * group's pictures, if any, shift or turn with it (GM).
   */
  | {
      type: 'moves';
      moves: { creatureId: string; path: Cell[] }[];
      place?: boolean;
      /** As in `move`: put there (GM), not walked. */
      instant?: boolean;
      /** The pictures go along: shifted, or turned round (cx, cy) and then (dx, dy) shifted. */
      images?: { ids: string[]; dx: number; dy: number } | { ids: string[]; cx: number; cy: number; deg: number; dx?: number; dy?: number };
    }
  /**
   * A loose piece carried along a way, what stands on it with it (GM, outside
   * combat): `path` is where its middle goes, in whole feet from where it is,
   * waypoint by waypoint; it turns to face each run (checkCarry).
   */
  | { type: 'piece.carry'; id: string; path: { x: number; y: number }[] }
  /** Pieces' shapes, worked out from their art by the GM's client (GM). */
  | { type: 'pieces.shape'; shapes: Record<string, string> }
  | { type: 'stand'; creatureId: string }
  /** `bonus`: as a bonus action (a Dash, for a creature with CreatureTraits.bonusDash); for one with Cunning Action, a free Dash or Disengage. */
  /** `ki`: with `bonus`, for 1 ki (a monk's Patient Defense, Dodge; Step of the Wind, Dash or Disengage). */
  | { type: 'action'; creatureId: string; action: 'dash' | 'dodge' | 'disengage' | 'reload'; bonus?: boolean; ki?: boolean }
  /** The Help action: an enemy within 5 ft (help the next attack on it) or an ally (help its next check). */
  | { type: 'help'; creatureId: string; targetId: string }
  /** `followThrough`: one more attack, for 1 ki, once the attacks are spent (Kengo Disciple). */
  /** `mode`: the GM's ruling on advantage, over what the rules work out (GM only). */
  | {
      type: 'attack';
      attackerId: string;
      targetId: string;
      attackId: string;
      followThrough?: boolean;
      mode?: RollMode;
      /** The off hand's bonus-action attack (CreatureTraits.offHand). */ offHand?: boolean;
      /** Nock and Loose: a bonus-action bow shot after the Attack action (CreatureTraits.fletchwarden). */ nock?: boolean;
      /** Martial Arts: an unarmed strike as a bonus action after the Attack action (MonkTraits.martialArts). */ martial?: boolean;
      /** Flurry of Blows: the first spends 1 ki and the bonus action for two unarmed strikes after the Attack action. */ flurry?: boolean;
      /** Open Hand Technique for this flurry strike and those after it. */ technique?: Technique;
      /** A weapon effect made with this attack (WeaponEffectDef id): one attack of the Attack action, its use spent. */ effect?: string;
      /** Cleave: the second creature, next to the first. */
      alsoId?: string;
    }
  /**
   * A Fletchwarden nocks a marked shaft for its next bow shot this turn (once a
   * turn; nocked again, it changes the shot). `fated`: the Fated Shaft, which
   * takes up to two shots (nock each).
   */
  | { type: 'shaft.nock'; creatureId: string; shot?: Shot; fated?: boolean }
  /** Storm of Shafts: the action, one attack roll against every foe within 30 ft of the target (or those in `targetIds`). */
  | { type: 'shaft.storm'; creatureId: string; targetId: string; attackId?: string; targetIds?: string[] }
  /** Waymarks: a bonus action links the waymarks nearest two points (within 30 ft of each other) as a tripwire or a tether. */
  | { type: 'waymark.link'; creatureId: string; from: Cell; to: Cell; as: 'tripwire' | 'tether' }
  /** A staked creature pulls free: its action and a Strength check. */
  | { type: 'pin.pull'; creatureId: string }
  /** Dice only, at no one (with the engine off): an attack's d20 to hit, or its damage (doubled dice when `crit`). */
  | { type: 'attack.roll'; creatureId: string; attackId: string; mode?: RollMode }
  | {
      type: 'damage.roll';
      creatureId: string;
      attackId: string;
      crit?: boolean;
      /** From stealth: false leaves its dice (Sneak Attack) out. */ sneak?: boolean;
    }
  /** Give up this turn's movement to steady ranged shots (Bracing Shot). */
  | { type: 'brace'; creatureId: string }
  /** The action and a spell slot (the lowest left, or `level`): which of the creature types the ranger senses nearby (Primeval Awareness). */
  | { type: 'primeval.awareness'; creatureId: string; level?: number }
  /** Wild Shape: become a beast (`monsterId`), as an action, a use spent; or, with null, change back, as a bonus action. */
  | { type: 'wild.shape'; creatureId: string; monsterId: string | null }
  /** The action and 1 ki: two attacks against every enemy within reach (Whirlwind). */
  | { type: 'whirlwind'; creatureId: string; attackId: string }
  /** Channel Divinity: Time Flux (CreatureTraits.timeFlux). */
  | { type: 'timeflux'; creatureId: string }
  | { type: 'action.surge'; creatureId: string }
  /** Fast Hands: the spent bonus action back, once a turn. */
  | { type: 'fast.hands'; creatureId: string }
  | { type: 'second.wind'; creatureId: string }
  /** Song of the Dryad (CreatureTraits.dryadSong): a dryad at each point, within 60 ft. */
  | { type: 'dryad.summon'; creatureId: string; points: Cell[] }
  /** A dryad sings a song, or changes it, as its action. */
  | { type: 'dryad.sing'; creatureId: string; song: Song }
  | { type: 'reaction.respond'; reactionId: string; creatureId: string; take: boolean; attackId?: string }
  | { type: 'reaction.expire'; reactionId: string }
  | { type: 'turn.end'; creatureId: string }
  | { type: 'heal'; targetId: string; amount: number }
  | {
      type: 'cast';
      casterId: string;
      spellId: string;
      /** Slot level to cast with (default: the spell's level). Ignored for cantrips. */
      slot?: number;
      /** Creatures targeted. Magic Missile: one entry per dart, repeats allowed. */
      targets?: string[];
      /** Where an area spell is centred (Fireball, Sleep), in feet. */
      point?: Cell;
      /** Which way a cone points (Burning Hands): any point in that direction, in feet. */
      toward?: Cell;
      /**
       * Which form (a spell's `variants`, e.g. Protection from Energy's
       * damage type). Enlarge/Reduce: enlarge or reduce; left out, enlarge
       * an ally, reduce an enemy.
       */
      variant?: string;
      /** A sorcerer's Metamagic for this cast, paid in sorcery points (only Empowered goes with another). */
      meta?: Metamagic[];
      /** Heightened Spell: whose save has disadvantage (left out: the first enemy targeted). */
      heightened?: string;
      /** Elemental Affinity: 1 sorcery point to resist the ancestor's damage type for an hour. */
      ward?: boolean;
      /** Crimson Rite (Bloodbound): no slot spent, 5 hit points a slot level instead. */
      rite?: boolean;
      /** Ritual Casting: cast as a ritual, out of a fight, with no slot (it takes ten minutes more). */
      ritual?: boolean;
      /** Swift Change (a Transmuter): a transmutation spell of 1st to 3rd level with no slot, once a long rest. */
      swift?: boolean;
      /** Mirrorsoul: cast from the reflection's space (range, sight and areas measured from it). */
      glass?: boolean;
      /** A touch spell delivered by the caster's familiar (within 100 ft), with its reaction. */
      familiar?: boolean;
    }
  | {
      type: 'save.roll';
      promptId: string;
      /** The player's own d20 (two with advantage or disadvantage), where they may enter dice; without it the server rolls. */ natural?: number[];
    }
  | { type: 'save.expire'; promptId: string }
  /** Free one creature only (shaking a sleeper awake, shrugging a spell off by hand): the GM, or whoever controls it. */
  | { type: 'effect.end'; effectId: string; targetId?: string }
  /**
   * The GM puts something on a creature, at any time, for any reason: a
   * condition alone (no name, no time), or a named effect that may impose
   * conditions and may run out after `seconds` (null: until ended), with a
   * note on what it does. `bad` colours it as a hindrance.
   */
  | {
      type: 'effect.add';
      creatureId: string;
      name?: string;
      conditions: Condition[];
      seconds?: number | null;
      note?: string;
      bad?: boolean;
      /** The creature in this scene it comes from (who charmed it). */
      by?: string;
    }
  /** A condition taken off by hand (standing up from prone without the cost, a ruling): the GM, or whoever controls the creature. */
  | { type: 'condition.remove'; creatureId: string; condition: Condition }
  | { type: 'time.advance'; seconds: number }
  | { type: 'gm.set'; targetId: string; set: GmSetFields; reason?: string }
  | { type: 'gm.turn'; creatureId: string }
  /**
   * The GM's sweeping hand over several creatures at once (the GM HUD):
   * heal `amount`, deal `amount` damage (it can drop them), set to 1 hit
   * point, or drop to 0 (dying).
   */
  | { type: 'gm.mass'; op: MassOp; creatureIds: string[]; amount?: number; label?: string }
  /** Monsters made one step tougher (+1) or weaker (-1), as by a step of challenge rating (MONSTER_SCALE). */
  | { type: 'gm.scale'; creatureIds: string[]; step: 1 | -1 }
  /** A named countdown on the map (the GM's); `shown`: the players see it too. seconds 0 or less: no timer. */
  | { type: 'timer.set'; name: string; seconds: number; shown: boolean }
  | { type: 'timer.clear' }
  /** A moment everyone at the table sees: the screen shakes, or a blinding flash fades out. */
  | { type: 'screen.fx'; kind: ScreenFx }
  /** The GM darkens the screen for everyone (on) or lifts the dark (off). */
  | { type: 'screen.dark'; on: boolean }
  /** The GM brings on dark and windy weather (on) or ends it (off). */
  | { type: 'screen.gloom'; on: boolean }
  /** The GM sets how fast walks play out of combat, pct percent (one of PACE_STEPS; 100: as ever). */
  | { type: 'scene.pace'; pct: number }
  | { type: 'action.undo' }
  | {
      type: 'roll';
      /** A free roll: `2d6+3`. Give this or `check`. */
      dice?: string;
      /** A check the server works out from the creature's sheet. */
      check?: { creatureId: string; kind: 'ability' | 'save' | 'skill' | 'tool'; /** A tool's is `<tool>/<ability>`. */ key: string };
      /** Advantage or disadvantage on a check's d20. */
      mode?: RollMode;
      /** A check's d20s rolled by hand, typed in (two with advantage or disadvantage). */
      natural?: number[];
      label?: string;
      /** Seen by the GM only until revealed. GM only. */
      secret?: boolean;
    }
  | { type: 'roll.reveal'; rollId: string }
  | { type: 'chat'; text: string }
  /** Puts a line in the log that the GM has shown the players a piece of the campaign's lore (shown first through the server). GM only. */
  | { type: 'lore.share'; loreId: string; title: string }
  /** Posts a spell's description to the table's log: from a creature one controls, or (none) from oneself, as from the spell library. */
  | { type: 'spell.share'; creatureId?: string | null; spellId: string }
  | { type: 'feature.share'; creatureId: string; featureId: string }
  /** Posts one of a character's attacks to the log: its to-hit, damage and reach or range, as its sheet gives them. */
  | { type: 'attack.share'; creatureId: string; attackId: string }
  /**
   * Use a feature the GM rules on (an uploaded class's "With GM" feature):
   * in combat it costs what it says (action, bonus action or reaction), it
   * spends the uses it draws on, and a line in the log tells the table.
   */
  | { type: 'feature.use'; creatureId: string; featureId: string };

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
      /** The hit points were the beast's it had become (Wild Shape). */
      form?: boolean;
      /** The talents ruleset: what the target's armour rolled, and all that was stopped (already off the parts' `applied`). */
      armour?: ArmourRoll;
    }
  | {
      type: 'hp.healed';
      targetId: string;
      amount: number;
      hpBefore: number;
      hpAfter: number;
      roll?: { dice: string; rolls: number[]; bonus: number };
      form?: boolean;
    }
  /** Hit points paid for magic (Bloodbound's Blood Price and Crimson Rite): not damage, so nothing resists it and no concentration is tested. */
  | { type: 'hp.paid'; targetId: string; amount: number; hpBefore: number; hpAfter: number; reason: string; form?: boolean }
  /** Wild Shape: it becomes a beast. */
  | { type: 'form.taken'; targetId: string; form: BeastForm }
  /** Its own shape again: chosen, the beast dropped to 0 hit points, it fell unconscious, or the time ran out. */
  | { type: 'form.left'; targetId: string; reason: string }
  /** Temporary hit points from a feature (Dark One's Blessing): they replace fewer, never stack. */
  | { type: 'tempHp.gained'; targetId: string; before: number; after: number; source: string }
  /** A character spends uses of a feature in play (ki for Whirlwind): `used` is the new total spent. */
  | { type: 'uses.spent'; targetId: string; featureId: string; used: number; reason: string }
  | { type: 'condition.added'; targetId: string; condition: Condition; sourceId: string | null }
  | { type: 'condition.removed'; targetId: string; condition: Condition }
  | { type: 'creature.downed'; creatureId: string; dying: boolean }
  | {
      type: 'death.save';
      creatureId: string;
      cause: 'roll' | 'damage';
      roll: D20Roll | null;
      /** The player's own d20, typed in. */
      entered?: boolean;
      successes: number;
      failures: number;
    }
  | { type: 'death.outcome'; creatureId: string; outcome: 'stable' | 'dead' | 'massive-damage' }
  | { type: 'vitals.set'; targetId: string; before: Partial<Vitals>; after: Partial<Vitals>; cause: 'gm' | 'undo' | 'owner' | 'effect'; reason: string | null }
  /** `n`: how many (default 1); -1 is a slot made (Font of Magic), which a long rest takes away again. */
  | { type: 'slot.used'; targetId: string; level: number; n?: number }
  | { type: 'effect.gained'; targetId: string; effect: CreatureEffect }
  | { type: 'effect.lost'; targetId: string; effectId: string; reason: string }
  | { type: 'concentration.started'; targetId: string; concentration: Concentration }
  | { type: 'concentration.changed'; targetId: string; targets: CreatureRef[] }
  | { type: 'concentration.ended'; targetId: string; effectId: string; reason: string }
  /** A familiar or companion's record kept (its hit points as it leaves the map), or ended (null: it fell, or another took its place). */
  | { type: 'pet.set'; targetId: string; key: string; pet: PetRecord | null; reason: string };

export const LIVE_EVENT_TYPES: readonly LiveEvent['type'][] = [
  'damage.dealt',
  'hp.healed',
  'hp.paid',
  'condition.added',
  'condition.removed',
  'creature.downed',
  'death.save',
  'death.outcome',
  'vitals.set',
  'slot.used',
  'effect.gained',
  'effect.lost',
  'concentration.started',
  'concentration.changed',
  'concentration.ended',
  'tempHp.gained',
  'uses.spent',
  'pet.set',
  'form.taken',
  'form.left',
];

export interface InitiativeRoll {
  creatureId: string;
  roll: D20Roll;
  bonus: number;
  total: number;
  tiebreak: number;
}

export type TokenFields = Partial<Pick<Token, 'pos' | 'hidden' | 'side' | 'art' | 'light'>>;
export type MonsterFields = Partial<Pick<Monster, 'name' | 'ac' | 'maxHp' | 'speedFt' | 'controller'>>;
export interface CombatFields {
  initiative?: number;
  turn?: Partial<Pick<TurnBudget, 'movementUsedFt' | 'actionUsed' | 'bonusUsed' | 'reactionUsed'>>;
}

export type SceneEvent =
  | { type: 'scene.created'; id: string; campaignId: string | null; name: string; map: MapRef; settings: SceneSettings; clock: number; ruleset?: 'talents' }
  | { type: 'time.advanced'; seconds: number; clock: number; reason: 'round' | 'gm' }
  | { type: 'scene.locked'; locked: boolean; stops?: { creatureId: string; pos: Cell }[] }
  | { type: 'scene.pathfinding'; on: boolean }
  | { type: 'scene.rolls'; rolls: CampaignRolls; manual: boolean }
  | { type: 'rolls.set'; userId: string; rolls: RollPrefs }
  | { type: 'scene.rollsOff'; player: boolean; manual: boolean }
  | { type: 'rolls.manual'; userId: string; on: boolean | null }
  | { type: 'rolls.picked'; userId: string; by: RollBy | null }
  | { type: 'rolls.chosen'; userId: string; by: RollBy | null }
  | { type: 'scene.engine'; on: boolean }
  | { type: 'scene.backgrounded'; art: string | null }
  /** An attack made by hand (the engine off): it spends the action, as advice only. */
  | { type: 'attack.made'; creatureId: string; attackId: string }
  /** Squares (not feet): x, y of the top-left one, and how many across and down. */
  /*
   * A rectangle of cells painted one height, in cells of `ft` feet: 1 now;
   * missing in events from before, which counted in 5 ft squares.
   */
  /** levels 3: `level` is one of today's names; missing: from before three levels (see LegacyHeight). */
  | { type: 'scene.heightPainted'; x: number; y: number; w: number; h: number; level: Height | LegacyHeight; ft?: 1; levels?: 3 }
  | { type: 'scene.flattened' }
  | { type: 'scene.doorSet'; door: string; open: boolean }
  | { type: 'shape.added'; shape: MapShape }
  | { type: 'shape.removed'; id: string }
  | { type: 'shape.moved'; id: string; x: number; y: number }
  | { type: 'object.added'; object: MapObject }
  | { type: 'object.removed'; id: string; adopted?: boolean }
  | { type: 'label.added'; label: MapLabel }
  | { type: 'label.set'; id: string; label: MapLabel }
  | { type: 'label.removed'; id: string }
  /** `at`: where it now stands in the drawing order (missing: last). */
  /** at: where it goes in the drawing order (missing: on top, the end). */
  | { type: 'image.added'; image: MapImage; at?: number }
  | { type: 'image.set'; id: string; image: MapImage; at?: number }
  | { type: 'image.removed'; id: string }
  /** Ground that acts once a turn (AreaEffect) acted on a creature. */
  | { type: 'area.struck'; creatureId: string; name: string; mark: number }
  | { type: 'zone.added'; zone: SpellZone }
  | { type: 'zone.moved'; id: string; at: Cell }
  /** The caster used its zone (moved the beam, called a strike); in combat that took its action. */
  | { type: 'zone.acted'; id: string; casterId: string; cost: 'action' | 'bonus' | 'none'; point: Cell }
  | { type: 'zone.struck'; id: string; creatureId: string; mark: number }
  | { type: 'zone.removed'; id: string; reason: string }
  /** A mark (Hunter's Mark) moved to `targetId`; in combat it took the caster's bonus action. */
  | { type: 'mark.moved'; casterId: string; effectId: string; targetId: string; cost: 'bonus' | 'none' }
  | { type: 'inspired'; casterId: string; targetId: string; die: string; cost: 'bonus' | 'none' }
  /** Font of Magic: a slot made (`make`, its level) or burned into sorcery points (`burn`); `points` left after. */
  | { type: 'font.used'; creatureId: string; make?: number; burn?: number; points: number; cost: 'bonus' | 'none' }
  /** Gather the Weave: the staff's Charge after this turn's gain, and the d20 that checks it for Overflow (Overflow on roll <= charge). */
  | { type: 'weave.charged'; creatureId: string; gain: number; charge: number; roll: number }
  /** The staff overflows: `rolls` the d6s (two with Steady Hand), `result` the one kept; `charge` what it held. */
  | { type: 'weave.overflow'; creatureId: string; charge: number; rolls: number[]; result: number }
  /** Discharge: the staff's Charge loosed as this damage type. */
  | { type: 'weave.discharged'; creatureId: string; charge: number; damageType: DamageType }
  /** Glass Step: the sorcerer and its reflection swapped places. */
  | { type: 'glass.stepped'; creatureId: string; reflectionId: string; cost: 'bonus' | 'none' }
  | { type: 'shadows.merged'; creatureId: string; cost: 'action' | 'none' }
  /** Offering of Blood: the paladin took `amount` and each of `healed` regained it. */
  | { type: 'offering.given'; creatureId: string; amount: number; healed: string[] }
  /** Bear Their Wounds: the paladin took the damage meant for `forId`. */
  | { type: 'wounds.borne'; creatureId: string; forId: string }
  /** Nova: starlight bursts from the paladin over `foes`. */
  | { type: 'nova.burst'; creatureId: string; foes: string[] }
  | { type: 'chain.bound'; creatureId: string; targetId: string }
  /** A rage begins (`cost` bonus: a bonus action spent; `frenzy`: frenzied; `feral`: at once, surprised); `fed`: it has attacked or been hurt since its last turn ended (CombatState.fury). */
  | { type: 'raged'; creatureId: string; cost: 'bonus' | 'none'; frenzy: boolean; feral?: boolean }
  | { type: 'rage.fed'; creatureId: string; fed: boolean }
  | { type: 'rage.stopped'; creatureId: string; cost: 'bonus' | 'none' }
  | { type: 'reckless.struck'; creatureId: string }
  | { type: 'frenzy.struck'; creatureId: string }
  | { type: 'intimidated'; creatureId: string; targetId: string }
  /** Stormborn: lightning leaping on from a hit (once a turn), a flash across the field (a bonus action), a bolt called down (once a turn). */
  | { type: 'arc.leapt'; creatureId: string; fromId: string; toId: string }
  | { type: 'storm.ridden'; creatureId: string; cost: 'bonus' | 'none' }
  | { type: 'storm.called'; creatureId: string; targetId: string }
  | { type: 'ram.struck'; creatureId: string; targetId: string }
  | { type: 'earth.shaken'; creatureId: string; cost: 'action' | 'none' }
  | { type: 'storm.surged'; creatureId: string; cost: 'action' | 'none' }
  | { type: 'sun.struck'; creatureId: string; targetId: string }
  /** Executioner: the free strike after a crit or a kill (once a turn), a kill's momentum, and the reaping blow (once a turn). */
  | { type: 'cleave.struck'; creatureId: string; fromId: string; targetId: string }
  | { type: 'momentum.gained'; creatureId: string; ft: number }
  /** Defender: a shield bash (a bonus action); a drop to 0 held at 1 (Last Stand); an ally's wounds shared. */
  | { type: 'bash.struck'; creatureId: string; targetId: string }
  /** Sigil Knight: a sigil kindled (a bonus action in a fight), one gone dark in a burst. */
  | { type: 'sigil.kindled'; creatureId: string; sigil: Sigil; cost: 'bonus' | 'none' }
  | { type: 'sigil.released'; creatureId: string; sigil: Sigil; radiusFt: number }
  /** Fletchwarden: a marked shaft nocked (`spent`: it took a use), a Storm of Shafts loosed (the action), two waymarks linked (a bonus action). */
  | { type: 'shaft.nocked'; creatureId: string; shots: Shot[]; fated?: boolean; spent: boolean }
  | { type: 'volley.loosed'; creatureId: string; targetIds: string[] }
  | { type: 'waymark.linked'; creatureId: string; as: 'tripwire' | 'tether'; zoneId: string }
  /** A staked creature tried to pull free (its action). */
  | { type: 'pin.pulled'; creatureId: string; total: number; dc: number; success: boolean }
  | { type: 'stand.taken'; creatureId: string }
  | { type: 'wounds.shared'; creatureId: string; forId: string; amount: number }
  | { type: 'reap.struck'; creatureId: string; targetId: string; sure: boolean }
  | { type: 'sun.flared'; creatureId: string; cost: 'bonus' | 'none' }
  | { type: 'crossing.taken'; creatureId: string; targetId: string; cost: 'bonus' | 'none' }
  | { type: 'green.grown'; creatureId: string; targetId: string }
  | { type: 'phoenix.rose'; creatureId: string }
  | { type: 'stone.fell'; creatureId: string; cost: 'action' | 'none' }
  | { type: 'aspect.taken'; creatureId: string; aspects: Aspect[]; cost: 'bonus' | 'none' }
  /** Multiattack Defense: the attacker's other attacks on `targetId` this turn face +4 AC. */
  | { type: 'defense.braced'; creatureId: string; targetId: string }
  | { type: 'mist.walked'; creatureId: string; cost: 'bonus' | 'none' }
  | { type: 'stance.taken'; creatureId: string; cost: 'bonus' | 'none' }
  /** `struck`: with the engine off, a coating spent by the damage roll (the GM calls for the save). */
  | { type: 'substance.used'; creatureId: string; substance: Substance; cost: 'bonus' | 'none'; struck?: boolean }
  | { type: 'vanished'; creatureId: string; cost: 'bonus' | 'none' }
  | { type: 'ghost.shot'; creatureId: string; targetId: string }
  | { type: 'swarm.called'; creatureId: string; swarms: string[]; cost: 'bonus' | 'none' }
  /** A swarm has acted this turn; the bonus action that commands one commands them all. */
  | { type: 'swarm.commanded'; creatureId: string; swarmId: string }
  | { type: 'healing.denied'; targetId: string; byId: string }
  /** Lay on Hands: `amount` from the pool healed `targetId`, or 5 cured its poison. */
  | { type: 'hands.laid'; creatureId: string; targetId: string; amount: number; cured: boolean }
  /** Divine Sense: how many of each kind it felt within 60 ft. */
  | { type: 'divine.sensed'; creatureId: string; sensed: { celestial: number; fiend: number; undead: number } }
  /** Turn Undead / Turn the Unholy: `name`, over `targets`. */
  | { type: 'unholy.turned'; creatureId: string; name: string; targets: string[] }
  /** A channel of divinity used for an effect on itself (Sacred Weapon), as its action. */
  | { type: 'divinity.channeled'; creatureId: string; name: string }
  | { type: 'defend.shifted'; creatureId: string; amount: number }
  | { type: 'weapon.effected'; creatureId: string; effect: string; name: string; slipFt?: number; poised?: number; brace?: string }
  | { type: 'brace.struck'; creatureId: string; targetId: string }
  /** Wounding: wounds bled at the start of the holder's turn. */
  | { type: 'wounds.bled'; creatureId: string; wounds: number }
  /** Rewind: damage that would have dropped it to 0 HP never landed. */
  | { type: 'rewound'; creatureId: string; amount: number; source: string }
  /** Shatterpoint: the reflection burst where it stood. */
  | { type: 'reflection.shattered'; creatureId: string; at: Cell }
  /** Siphon: the staff's Charge made into a spell slot of this level. */
  | { type: 'weave.siphoned'; creatureId: string; charge: number; level: number; cost: 'bonus' | 'none' }
  | { type: 'mask.donned'; creatureId: string; mask: Mask; cost: 'action' | 'none' }
  | { type: 'verse.sung'; creatureId: string; verse: Verse; cost: 'bonus' | 'none' }
  | { type: 'dance.started'; creatureId: string; dance: Dance; targetId?: string }
  /** Ballet of the Warrior struck `targetId`; Tarantella tumbled through it. */
  | { type: 'dance.passed'; creatureId: string; targetId: string; dance: 'ballet' | 'tarantella' }
  | { type: 'spell.repeated'; casterId: string; spellId: string; targetId: string; cost: 'action' | 'none' }
  | { type: 'object.set'; id: string; before: { pos?: Cell; lit?: boolean }; after: { pos?: Cell; lit?: boolean } }
  | { type: 'fog.set'; on: boolean }
  | { type: 'fog.paused'; paused: boolean }
  | { type: 'fog.reset' }
  /** Cells the party has now seen: runs of (first cell, count), row-major. */
  /** z: the blocks that gained a cell, each whole (see fogPatch); runs: older events' runs of cells. */
  | { type: 'fog.revealed'; z?: string; runs?: number[] }
  | { type: 'scene.lit'; level: LightLevel }
  /** The GM's sweeping change over several creatures: said once in the log; each creature's own events follow. */
  | { type: 'gm.massed'; op: MassOp; creatureIds: string[]; amount: number; label: string | null }
  /** A monster made tougher or weaker by `steps` from how it was made (`base`): its numbers as they now are. */
  | {
      type: 'monster.scaled';
      targetId: string;
      steps: number;
      base: ScaleBase;
      ac: number;
      maxHp: number;
      hp: number;
      attacks: Attack[];
      spellcasting: Spellcasting | null;
    }
  | { type: 'timer.set'; timer: SceneTimer }
  | { type: 'timer.cleared' }
  | { type: 'screen.fx'; kind: ScreenFx }
  /**
   * Drawing only: a piece is carried from one place and turn to another,
   * along `path` (its pose at each waypoint: it turns there, then goes
   * straight on to the next), with its riders as they stood (the image.set
   * and the GM's moves after it put them there). `hidden`: the piece is
   * hidden from the players.
   */
  | {
      type: 'piece.carried';
      id: string;
      from: { x: number; y: number; rot: number };
      path: { x: number; y: number; rot: number }[];
      creatures: { id: string; from: Cell }[];
      pieces: { id: string; from: { x: number; y: number } }[];
      hidden?: true;
    }
  | { type: 'screen.dark'; on: boolean }
  /** Dark and windy begins (with the light before it, `was`) or ends. */
  | { type: 'screen.gloom'; on: boolean; was?: LightLevel }
  /** Every speed in the scene is now pct percent (was: before). */
  | { type: 'scene.paced'; pct: number; was: number }
  | { type: 'token.placed'; token: Token; monster: Monster | null }
  | { type: 'token.removed'; tokenId: string; combat: { order: string[]; turnIndex: number } | null }
  | { type: 'combat.started'; rolls: InitiativeRoll[]; order: string[]; surprised: string[]; encounterId?: string | null }
  | { type: 'initiative.prompted'; wait: InitiativeWait }
  | { type: 'death.prompted'; creatureId: string; deadline: number | null }
  | { type: 'attack.waiting'; wait: AttackWait }
  | { type: 'cast.waiting'; wait: CastWait }
  | { type: 'cast.settled'; casterId: string; by: 'cancel' | 'timeout' | 'gm' | 'moot' | null }
  | { type: 'attack.settled'; attackerId: string; by: 'cancel' | 'timeout' | 'gm' | 'moot' | null }
  /** The waiting death save is settled: rolled (by whom), or moot (no longer dying). */
  | { type: 'death.done'; creatureId: string; by: 'player' | 'entered' | 'timeout' | 'gm' | 'moot' }
  | { type: 'initiative.rolled'; roll: InitiativeRoll; by: 'player' | 'entered' | 'timeout' | 'gm' }
  | ({ type: 'combat.joined'; order: string[]; turnIndex: number } & InitiativeRoll)
  | { type: 'combat.left'; creatureId: string; order: string[]; turnIndex: number }
  | { type: 'combat.reordered'; creatureId?: string; order: string[]; turnIndex: number }
  | { type: 'encounter.created'; encounter: Encounter }
  | { type: 'encounter.updated'; encounter: Encounter }
  | { type: 'encounter.deleted'; encounterId: string }
  | { type: 'combat.ended' }
  | { type: 'turn.started'; creatureId: string; round: number; turnIndex: number }
  | { type: 'surprise.ended'; creatureId: string }
  /** gm: the GM moved a player's token (it ends nothing that lasts while the creature keeps still). instant: shown put there, not walked. */
  | { type: 'moved'; creatureId: string; from: Cell; path: Cell[]; costFt: number; gm?: true; instant?: true }
  /** Forced movement (Thunderwave): no cost, no opportunity attacks. `ft` is how far it went; `stoppedBy` what cut it short. */
  | { type: 'pushed'; creatureId: string; from: Cell; to: Cell; ft: number; stoppedBy: string | null; pulled?: boolean }
  | { type: 'teleported'; creatureId: string; from: Cell; to: Cell }
  | { type: 'summon.acted'; summonId: string; casterId: string; cost: 'action' | 'bonus' | 'none'; from: Cell; to: Cell }
  /** A familiar or companion came (`petId`: its token), or was sent away. `cost`: what it took of its owner's turn. */
  | { type: 'pet.called'; creatureId: string; key: string; petId: string; cost: 'action' | 'bonus' | 'none'; made: boolean }
  | { type: 'pet.dismissed'; creatureId: string; key: string; petId: string; cost: 'action' | 'bonus' | 'none' }
  /** Pact of the Chain: the master's attack given up (its Attack action spent so far), the familiar's reaction spent next. */
  | { type: 'familiar.struck'; creatureId: string; familiarId: string; targetId: string }
  /** Its action this turn is spent (reeling in Stinking Cloud). */
  | { type: 'action.lost'; creatureId: string; reason: string }
  | { type: 'move.stopped'; creatureId: string; reason: string }
  | { type: 'stood'; creatureId: string; costFt: number }
  /** `hasted`: Haste's extra action, not the creature's own. */
  /** `free`: Cunning Action's Dash or Disengage, which costs nothing. */
  | {
      type: 'action.taken';
      creatureId: string;
      action: 'dash' | 'dodge' | 'disengage' | 'reload';
      hasted?: boolean;
      bonus?: boolean;
      ki?: boolean;
      free?: boolean;
    }
  /** Flurry of Blows: the bonus action (its ki spent apart) for two unarmed strikes. */
  | { type: 'flurry.begun'; creatureId: string }
  /** Open Hand Technique: what its flurry's hits do now. */
  | { type: 'technique.set'; creatureId: string; technique: Technique }
  /** Sanctuary: `creatureId` failed its Wisdom save and cannot target the warded `targetId` this turn (nothing spent). */
  | { type: 'sanctuary.balked'; creatureId: string; targetId: string }
  /** Toll: the foes whose rings burst. */
  | { type: 'bell.tolled'; creatureId: string; targets: { id: string; rings: number }[] }
  /** Great Bell: its action, and the foes in the peal. */
  | { type: 'bell.pealed'; creatureId: string; targets: string[]; action: boolean }
  /** Venom Fang: the hit on `targetId` carried venom (`free`: by Thousand Fangs, which spends nothing and leaves the turn's use). */
  | { type: 'venom.bit'; creatureId: string; targetId: string; free: boolean }
  /** Thousand Fangs: its action, and the foes it strikes at. */
  | { type: 'fangs.struck'; creatureId: string; targets: string[]; action: boolean }
  /** Bronze Body: `amount` taken off a melee hit and rung back on `attackerId`. */
  | { type: 'bronze.rang'; creatureId: string; attackerId: string; amount: number }
  /** Inner Lantern opened or shuttered; `bonus`: in a fight, the bonus action spent. */
  | { type: 'lantern.set'; creatureId: string; open: boolean; bonus: boolean }
  /** A wizard's school feature at work (`name`), with what it cost in a fight; `note` says what came of it. */
  | { type: 'school.used'; creatureId: string; name: string; cost: 'action' | 'bonus' | 'none'; targetId?: string; note?: string }
  /** Moth to the Flame: darted at `targetId`, which had hit `forId`. */
  | { type: 'moth.darted'; creatureId: string; targetId: string; forId: string }
  /** Flare: its action, and the foes that saw it. */
  | { type: 'lantern.flared'; creatureId: string; targets: string[]; action: boolean }
  /** Wholeness of Body: `amount` hit points back (the healing has its own event); `action`: in a fight, the action spent. */
  | { type: 'body.mended'; creatureId: string; amount: number; action: boolean }
  /** Deflect Missiles: the reaction took `amount` off a ranged hit; `caught`: all of it, the missile in hand. */
  | { type: 'missile.deflected'; creatureId: string; amount: number; caught: boolean }
  /** Slow Fall (house rule): the reaction kept it on its feet. */
  | { type: 'fall.slowed'; creatureId: string }
  /** Stillness of Mind: the conditions it ended; `action`: in a fight, its action spent. */
  | { type: 'mind.stilled'; creatureId: string; ended: Condition[]; action: boolean }
  /** `action`: it spent the helper's action (in combat). */
  | { type: 'help.given'; help: Help; action: boolean }
  | { type: 'help.ended'; helpId: string; reason: 'used' | 'lapsed' | 'replaced' }
  | { type: 'braced'; creatureId: string }
  /** A talent used: what of the turn it took; `still`: its movement too. */
  | { type: 'talent.used'; creatureId: string; talentId: string; name: string; targetIds: string[]; cost: 'action' | 'bonus' | 'none'; still?: boolean }
  | { type: 'whirlwind.started'; creatureId: string; attackId: string; targets: string[] }
  /** Time Flux: its action spent; `foes` save or are slowed, `allies` are hasted, for a round. */
  | { type: 'timeflux.started'; creatureId: string; foes: string[]; allies: string[] }
  /** Action Surge: its action is back, and with it the attacks of an Attack action. */
  | { type: 'action.surged'; creatureId: string; source?: string }
  | { type: 'bonus.regained'; creatureId: string }
  /** Second Wind caught (its healing follows as hp.healed); in a fight, its bonus action spent. */
  | { type: 'wind.caught'; creatureId: string; cost: 'bonus' | 'none' }
  /** Primeval Awareness: the slot spent, and the kinds of creature sensed nearby (none: none of them). */
  | { type: 'awareness.sensed'; creatureId: string; level: number; types: string[]; cost: 'action' | 'none' }
  /** Wild Shape: it changed into a beast (`into`, its name) or back (null). `cost`: what it spent of its turn. */
  | { type: 'shape.changed'; creatureId: string; into: string | null; cost: 'action' | 'bonus' | 'none'; reason?: string }
  /** Song of the Dryad: the bonus action spent, and who came. */
  | { type: 'dryads.summoned'; creatureId: string; dryads: string[]; wolves: string[] }
  /** A dryad's action spent on a song. */
  | { type: 'song.sung'; creatureId: string; song: Song }
  | {
      type: 'attack.rolled';
      attackerId: string;
      targetId: string;
      attackId: string;
      /** true: made as a reaction (opportunity attack), using the reaction instead of the action. */
      reaction: boolean;
      /** A spell attack (Fire Bolt): the cast already paid for it, so it uses no attack of the Attack action. */
      spellId?: string;
      /** Made with Haste's extra action: one weapon attack, not the Attack action. */
      hasted?: boolean;
      /** Follow-Through's extra attack, or one of a Whirlwind's; `braced`: Bracing Shot added to it. */
      followThrough?: boolean;
      whirlwind?: boolean;
      /** One of a talent's attacks: the talent paid for it (talent.used). */
      talent?: boolean;
      /** The off hand's attack, a bonus action (two-weapon fighting). */
      offHand?: boolean;
      /** An attack made as a bonus action of its own (Attack.bonusAction), or a Martial Arts strike. */
      bonus?: boolean;
      /** One of Flurry of Blows' strikes. */
      flurry?: boolean;
      braced?: boolean;
      /** A ranged weapon attack from higher ground: the bonus it added (in toHit). */
      highGround?: number;
      bonusDice?: BonusDie[];
      roll: D20Roll;
      toHit: number;
      total: number;
      targetAc: number;
      outcome: 'hit' | 'crit' | 'miss';
      advantage: string[];
      disadvantage: string[];
      /** The talents ruleset: what is in `toHit` besides the attack's own, each by name. */
      notes?: { name: string; value: number }[];
      /** Conditional damage the hit earned (Sneak Attack), by feature id: those that count once a turn are spent. */
      extras?: string[];
      /** Why, for those that need advantage or an ally, by the same id. */
      why?: Record<string, EarnedBy>;
      /**
       * Mirror Image: the d20 that decides whether the attack goes to a
       * duplicate (`needed` or more, by how many are left). `struck`: it did;
       * the roll was against the duplicate's AC, and a hit destroys it and
       * harms no one.
       */
      mirror?: { natural: number; needed: number; images: number; struck: boolean };
      /** Song of the Wolf: what it added to hit and to damage (in toHit). */
      song?: number;
      /** The player's own d20s, typed in. */
      entered?: boolean;
      /** Chaos Channeler: a natural 1 on a spell attack, which hurts the caster. */
      backfire?: boolean;
      /** Crossbow Mechanic: the two bolts it held, fired (-2 in toHit, its dice once more on a hit), by its load ("<attack id>" or "<attack id>:off"). */
      doubleLoaded?: string;
      /** Cutting Words: the bard's die taken off the roll (in total). */
      cut?: { creatureId: string; die: string; roll: number };
      /** Bardic Inspiration: the attacker's die added to the roll (in total), from `creatureId`. */
      inspired?: { creatureId: string; die: string; roll: number };
      /** Pas de Deux: the partner's die, added to the roll (in total) and, on a hit, to the damage. */
      partnered?: { die: string; roll: number };
      /** Guiding Star: the paladin's bonus, added to a miss (in total) that it turned into a hit. */
      guided?: { creatureId: string; bonus: number };
      /** Ballet of the Warrior's strike, as the dancer passes: it costs no attack. */
      ballet?: boolean;
      /** Cleave: the free strike after a crit or a kill; it costs no attack. */
      cleave?: boolean;
      /** A Fletchwarden's shots: a ricochet, a creature along a skewer, a Storm of Shafts (none costs an attack); Nock and Loose (the bonus action). */
      ricochet?: boolean;
      /** Horde Breaker's second attack (no attack of the Attack action spent). */
      horde?: boolean;
      skewer?: boolean;
      volley?: boolean;
      nock?: boolean;
      /** The marked shaft it loosed (`fated`: the Fated Shaft, a sure critical hit). */
      shots?: Shot[];
      fated?: boolean;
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
      /** It succeeds without a roll (a summoned spell weapon). */
      autoSuccess?: boolean;
      /** What the save was for, and who rolled the d20. */
      label?: string;
      bonusDice?: BonusDie[];
      /** Bardic Inspiration: the die added to a failed save (in total), from `creatureId`. */
      inspired?: { creatureId: string; die: string; roll: number };
      /** Its own luck (Dark One's Own Luck): a die added to a failed save it could turn round (in total). */
      luck?: { name: string; die: string; roll: number };
      /** Indomitable: the failed roll before it was rolled again (`roll` and `total` are the new one's). */
      rerolled?: { name: string; roll: D20Roll; total: number };
      by?: 'server' | 'player' | 'entered' | 'timeout';
    }
  | {
      type: 'spell.cast';
      casterId: string;
      spellId: string;
      /** 0 for a cantrip. */
      slot: number;
      cost: 'action' | 'bonus' | 'reaction' | 'none';
      targets: string[];
      point: Cell | null;
      toward: Cell | null;
      /** Everyone inside the area, for area spells. */
      area: string[] | null;
      /** Sleep's hit point pool. */
      pool?: { dice: string; rolls: number[]; total: number };
      /** Metamagic used, and the sorcery points it cost (Elemental Affinity's ward included). */
      meta?: Metamagic[];
      points?: number;
      /** Cast by Crimson Rite (no slot); `from`: the Mirrorsoul's reflection's space, where it was cast from. */
      rite?: boolean;
      /** Cast as a ritual: no slot. */
      ritual?: boolean;
      /** Cast by Swift Change: no slot. */
      swift?: boolean;
      from?: Cell;
      /** Delivered by the caster's familiar (its token id): `from` is its space. */
      via?: string;
      /** Creatures it was aimed at or caught that a globe kept it from (Globe of Invulnerability): it does nothing to them. */
      warded?: string[];
    }
  | { type: 'save.prompted'; prompt: SavePrompt }
  | { type: 'save.closed'; promptId: string }
  | { type: 'reaction.pending'; reaction: PendingReaction }
  | { type: 'reaction.answered'; reactionId: string; creatureId: string; answer: ReactionAnswer }
  | { type: 'reaction.resolved'; reactionId: string }
  | { type: 'token.set'; targetId: string; before: TokenFields; after: TokenFields; reason: string | null }
  | { type: 'monster.set'; targetId: string; before: MonsterFields; after: MonsterFields; reason: string | null }
  | { type: 'combat.set'; targetId: string; before: CombatFields; after: CombatFields; order: string[]; turnIndex: number; reason: string | null }
  | ({ type: 'dice.rolled' } & DiceRoll)
  | { type: 'roll.revealed'; roll: DiceRoll }
  | { type: 'chat.said'; by: string; text: string }
  | { type: 'lore.shared'; loreId: string; title: string }
  | { type: 'spell.shared'; by: string; creatureId: string | null; spellId: string }
  /** A character's feature posted to the chat: its words as the sheet had them then. */
  /** An automatic reaction taken (Uncanny Dodge, Protection): the reaction is spent. */
  | { type: 'reaction.used'; creatureId: string; name: string; forId: string | null; guard?: true }
  /** `name`: the feature it guards by. */
  | { type: 'guard.set'; creatureId: string; allyId: string | null; name: string }
  | { type: 'feature.shared'; by: string; creatureId: string; featureId: string; name: string; summary: string }
  /** `spent`: the uses it took, and of what (a resource's name, or its own). */
  | {
      type: 'feature.used';
      by: string;
      creatureId: string;
      featureId: string;
      name: string;
      summary: string;
      cost: 'action' | 'bonus' | 'reaction' | 'none';
      spent?: { amount: number; of: string };
      /** Its roll table: the dice rolled, and the row they landed on. */
      rolled?: { dice: string; rolls: number[]; total: number; text: string };
    }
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
  | 'cannot_move'
  | 'unknown_spell'
  | 'no_slot'
  | 'no_ki'
  | 'save_pending'
  | 'initiative_pending'
  | 'death_pending'
  | 'attack_pending'
  | 'cast_pending'
  | 'charmed'
  | 'engine_off';

export class RuleError extends Error {
  constructor(
    public code: RuleErrorCode,
    message: string,
  ) {
    super(message);
  }
}
