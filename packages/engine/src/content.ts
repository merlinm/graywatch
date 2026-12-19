import originalMonstersJson from './content/original/monsters.json';
import monstersJson from './content/srd51/monsters.json';
import weaponsJson from './content/srd51/weapons.json';
import weaponEffectsJson from './content/original/weapon-effects.json';
import { SIZE_FT, type SizeCategory } from './grid';
import { abilityMod } from './rules';
import { fromSource } from './sources';
import type { Ability, Attack, Condition, DamageType, ItemMod, MonsterInit, Spellcasting } from './types';

export interface Trait {
  name: string;
  /** false: shown to the table, not yet enforced by the engine. */
  automated: boolean;
  summary: string;
}

export interface MonsterDef {
  id: string;
  name: string;
  size: SizeCategory;
  type: string;
  cr: string;
  xp: number;
  ac: number;
  acNote: string;
  hp: number;
  hpDice: string;
  speedFt: number;
  /** Other ways it moves, in words: "climb 30 ft, fly 60 ft". Not yet played on the map. */
  speedNote?: string;
  /** Darkvision, blindsight and the like, in words: "darkvision 60 ft". */
  senses?: string;
  /** How far it sees in the dark, played on lit maps. */
  darkvisionFt?: number;
  abilities: Record<Ability, number>;
  profBonus: number;
  saveProfs: Ability[];
  resist: DamageType[];
  immune: DamageType[];
  vulnerable: DamageType[];
  conditionImmune: Condition[];
  attacksPerAction: number;
  attacks: Attack[];
  spellcasting?: Spellcasting;
  /** Its own special actions, played like spells (a breath weapon): ids in monster-actions.json. */
  actions?: string[];
  /** Advantage on attacks against a creature one of its allies stands within 5 ft of. */
  packTactics?: boolean;
  traits: Trait[];
}

export interface WeaponDef {
  id: string;
  name: string;
  category: 'simple' | 'martial';
  kind: 'melee' | 'ranged';
  damage: string;
  type: DamageType;
  properties: string[];
  rangeFt?: [number, number];
  versatile?: string;
  /** Where it comes from: see SOURCES. */
  source?: string;
  /** One made one of a kind (a character's own, `base#n`): its bonus and brands. */
  mod?: ItemMod;
}

/** The SRD's monsters, then Graywatch's own: the beast-folk of the Hearth and the Fang. */
export const MONSTERS: readonly MonsterDef[] = [...(monstersJson as MonsterDef[]), ...(originalMonstersJson as MonsterDef[])];
export const WEAPONS: readonly WeaponDef[] = fromSource('srd51', weaponsJson as WeaponDef[]);

/**
 * A weapon effect: a special use a weapon class gives to every weapon made on it
 * (magic or not), used with that weapon in hand, once between short rests (a
 * long rest too). What is spent is the effect itself, once per character,
 * whichever weapon it goes off with (Vitals.usesSpent[`wfx:<id>`]).
 * cost 'attack': it is one attack of the Attack action, so Extra Attack's other
 * attacks still follow. This is the rule for every action-style weapon effect.
 * cost 'bonus': a bonus action on its own turn; ac: that much AC until the start
 * of its next turn.
 * weapons: the weapon classes that have it, and what it adds with each.
 * (Effects a single magic item grants, spent once for the whole party, are to come.)
 */
export interface WeaponEffectDef {
  id: string;
  name: string;
  cost: 'attack' | 'bonus';
  toHit?: number;
  ac?: number;
  /** More damage dice on a hit, of the weapon's own type. */
  dice?: string;
  /** Nothing gives the attack disadvantage (Measured Strike). */
  steady?: boolean;
  /** A hit drives the target this far straight back (Crushing Blow). */
  pushFt?: number;
  /** A hit knocks the target prone: after a failed save of this ability (DC 8 + proficiency + its modifier), or only creatures of these types. */
  prone?: { save?: Ability; vs?: string[] };
  /** The wound bleeds these dice more at the start of the target's next turn (Twist the Blade). */
  bleed?: string;
  /** The target's next attack roll before the end of its next turn has disadvantage (Rattle). */
  rattle?: boolean;
  /** Its next this many feet of movement this turn provoke no opportunity attacks (Flourish). */
  slipFt?: number;
  /** Added to its next attack roll this turn (Flourish). */
  poised?: number;
  /** A bonus-action attack: the weapon thrown at a target, without the ability modifier on its damage (Quick Throw). */
  throw?: boolean;
  /** Its damage without the ability modifier (Cleave). */
  diceOnly?: boolean;
  /** One swing at two creatures next to each other, both in reach, each with its own roll (Cleave). */
  second?: boolean;
  /** Until the start of its next turn, each foe that moves into its reach takes the weapon's damage, once (Brace). */
  brace?: boolean;
  weapons: Record<string, { damage?: number }>;
  summary: string;
}
export const WEAPON_EFFECTS: readonly WeaponEffectDef[] = weaponEffectsJson as unknown as WeaponEffectDef[];
export const weaponEffect = (id: string) => WEAPON_EFFECTS.find((e) => e.id === id);
/** Where a character's use of a weapon effect is counted, in its usesSpent. */
export const weaponEffectKey = (id: string) => `wfx:${id}`;
/** The weapon effects an attack made with this weapon has: a one of a kind (`base#n`) has its base's. */
export const weaponEffectsOf = (source: string | undefined): WeaponEffectDef[] =>
  source ? WEAPON_EFFECTS.filter((e) => e.weapons[source.split('#')[0]!]) : [];

export const monster = (id: string) => MONSTERS.find((m) => m.id === id || m.id === `srd51:monster:${id}`);
export const weapon = (id: string) => WEAPONS.find((w) => w.id === id || w.id === `srd51:weapon:${id}`);

/** A monster's other speeds, read from its speed note ("climb 30 ft, fly 60 ft"); 0 where it has none. */
export function otherSpeeds(def: MonsterDef): { flyFt: number; swimFt: number; climbFt: number } {
  const ft = (k: string) => Number(new RegExp(`${k} (\\d+) ft`).exec(def.speedNote ?? '')?.[1] ?? 0);
  return { flyFt: ft('fly'), swimFt: ft('swim'), climbFt: ft('climb') };
}

/** A challenge rating as a number: "1/4" is 0.25. */
export function crNumber(cr: string): number {
  const [n = '0', d = '1'] = cr.split('/');
  return Number(n) / Number(d);
}

/**
 * The beasts a Wild Shape lets a druid become: challenge `maxCr` or lower,
 * and a flying or swimming speed only where allowed.
 */
export function wildShapeBeasts(w: { maxCr: number; fly: boolean; swim: boolean }): MonsterDef[] {
  return MONSTERS.filter((m) => {
    if (m.type.split(' ')[0] !== 'beast' || crNumber(m.cr) > w.maxCr) return false;
    const o = otherSpeeds(m);
    return (w.fly || !o.flyFt) && (w.swim || !o.swimFt);
  });
}

/** A monster ready to place in a scene (with `token.place`). */
export function monsterInit(def: MonsterDef, opts: { id: string; name?: string; controller?: string | null; hp?: number }): MonsterInit {
  return {
    id: opts.id,
    name: opts.name ?? def.name,
    sourceRef: def.id,
    controller: opts.controller ?? null,
    sizeFt: SIZE_FT[def.size],
    creatureType: def.type.split(' ')[0]!,
    ac: def.ac,
    hp: opts.hp ?? def.hp,
    maxHp: opts.hp ?? def.hp,
    speedFt: def.speedFt,
    abilities: { ...def.abilities },
    profBonus: def.profBonus,
    saveProfs: [...def.saveProfs],
    initiativeBonus: abilityMod(def.abilities.dex),
    attacksPerAction: def.attacksPerAction,
    attacks: structuredClone(def.attacks),
    resist: [...def.resist],
    immune: [...def.immune],
    vulnerable: [...def.vulnerable],
    conditionImmune: [...def.conditionImmune],
    spellcasting: spellcastingOf(def),
    ...(def.packTactics ? { traits: { packTactics: true } } : {}),
    ...(def.darkvisionFt ? { darkvisionFt: def.darkvisionFt } : {}),
  };
}

/** Its spells and its own actions together: a monster with actions and no spells gets a caster's block for them alone. */
function spellcastingOf(def: MonsterDef): Spellcasting | null {
  const actions = def.actions ?? [];
  if (def.spellcasting) return { ...structuredClone(def.spellcasting), spells: [...def.spellcasting.spells, ...actions] };
  if (!actions.length) return null;
  return {
    ability: 'con',
    saveDc: 8 + def.profBonus + abilityMod(def.abilities.con),
    attackBonus: def.profBonus,
    casterLevel: 1,
    spells: [...actions],
    slots: [0],
  };
}

/** Builds an attack from a weapon for a creature with these scores. */
export function weaponAttack(
  w: WeaponDef,
  who: { abilities: Record<Ability, number>; profBonus: number; proficient: boolean },
  opts: { twoHanded?: boolean } = {},
): Attack {
  const str = abilityMod(who.abilities.str);
  const dex = abilityMod(who.abilities.dex);
  const mod = w.properties.includes('finesse') ? Math.max(str, dex) : w.kind === 'ranged' ? dex : str;
  const dice = opts.twoHanded && w.versatile ? w.versatile : w.damage;
  const attack: Attack = {
    id: w.id.split(':').pop()!,
    name: w.name,
    kind: w.kind,
    ability: mod === str && (w.kind === 'melee' || w.properties.includes('finesse')) ? 'str' : 'dex',
    toHit: mod + (who.proficient ? who.profBonus : 0),
    damage: [{ dice, bonus: mod, type: w.type }],
  };
  if (!who.proficient) attack.notProficient = true;
  if (w.kind === 'melee') attack.reachFt = w.properties.includes('reach') ? 10 : 5;
  else attack.rangeFt = w.rangeFt ?? [5, 5];
  return attack;
}
