import monstersJson from './content/srd51/monsters.json';
import weaponsJson from './content/srd51/weapons.json';
import { SIZE_FT, type SizeCategory } from './grid';
import { abilityMod } from './rules';
import type { Ability, Attack, Condition, DamageType, MonsterInit, Spellcasting } from './types';

/**
 * Rules content comes only from the System Reference Document 5.1, used under
 * CC-BY-4.0. Show this notice wherever the content is presented.
 */
export const SRD_ATTRIBUTION =
  'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC, ' +
  'available at https://dnd.wizards.com/resources/systems-reference-document. ' +
  'The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License, ' +
  'available at https://creativecommons.org/licenses/by/4.0/legalcode.';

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
}

export const MONSTERS: readonly MonsterDef[] = monstersJson as MonsterDef[];
export const WEAPONS: readonly WeaponDef[] = weaponsJson as WeaponDef[];

export const monster = (id: string) => MONSTERS.find((m) => m.id === id || m.id === `srd51:monster:${id}`);
export const weapon = (id: string) => WEAPONS.find((w) => w.id === id || w.id === `srd51:weapon:${id}`);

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
    spellcasting: def.spellcasting ? structuredClone(def.spellcasting) : null,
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
    toHit: mod + (who.proficient ? who.profBonus : 0),
    damage: [{ dice, bonus: mod, type: w.type }],
  };
  if (w.kind === 'melee') attack.reachFt = w.properties.includes('reach') ? 10 : 5;
  else attack.rangeFt = w.rangeFt ?? [5, 5];
  return attack;
}
