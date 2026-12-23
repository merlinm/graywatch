/*
 * A class a player uploads to their account (docs/homebrew-format.md): the
 * file's form read and checked, and turned into the ClassDef the character
 * rules play. What it gives back says, feature by feature, what the engine
 * plays and what goes to the GM, and every problem with where it is in the
 * file. A file with problems makes no class.
 *
 * Its id is `home:<account>:<the file's id>`: a source of its own, the
 * owner's, never mixed with Graywatch's content.
 */

import type { Ability, Condition, DamageType, SaveThreat } from './types';
import { ABILITIES, DAMAGE_TYPES } from './types';
import {
  SRD_CONTENT,
  type ChoiceDef,
  type ClassCasting,
  type ClassDef,
  type ClassLevelDef,
  type Content,
  type FeatureData,
  type FeatureGrant,
  type GmFeature,
  type Grants,
  type ItemGrant,
  type OptionDef,
  type AmountSpec,
  type CompanionAttackDef,
  type CompanionDef,
  type WeaponRider,
} from './character';

export interface ClassReport {
  /** Features the engine plays, at their level, and how. */
  automated: { level: number; subclass?: string; name: string; how: string }[];
  /** Features the GM rules on. */
  gm: { level: number; subclass?: string; name: string; note?: string }[];
  /** What keeps the file from making a class, each with where it is. */
  problems: { path: string; message: string }[];
  /** What is read but not (yet) played as the file says. */
  warnings: { path: string; message: string }[];
  /** Each companion a feature brings, in words: its numbers are worked out from the character, so they are given as formulas. */
  companions?: CompanionReport[];
}

export interface CompanionReport {
  level: number;
  subclass?: string;
  feature: string;
  name: string;
  /** "medium construct" */
  kind: string;
  ac: string;
  hp: string;
  speed: string;
  /** "Bite: spell attack, 1d8 + proficiency bonus piercing" */
  attacks: string[];
  /** How it acts, how it is made, how long it lasts, how it comes back. */
  notes: string[];
}

const ABBR: Record<Ability, string> = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };

/** An amount in words: "13 + proficiency bonus", "2 + Int + 5 per level". */
export function amountWords(a: AmountSpec): string {
  const parts: string[] = [];
  if (a.base) parts.push(String(a.base));
  if (a.byLevel)
    parts.push(
      `by level (${Object.entries(a.byLevel)
        .map(([k, n]) => `${n} at ${k}`)
        .join(', ')})`,
    );
  if (a.mod) parts.push(ABBR[a.mod]);
  if (a.pb) parts.push(a.pb === 1 ? 'proficiency bonus' : `${a.pb} × proficiency bonus`);
  if (a.perLevel) parts.push(`${a.perLevel} per ${a.characterLevel ? 'character level' : 'level'}`);
  const w = parts.join(' + ') || '0';
  return a.atLeast ? `${w} (at least ${a.atLeast})` : w;
}

export type ClassFileResult = { ok: true; def: ClassDef; key: string; name: string; report: ClassReport } | { ok: false; report: ClassReport };

const CONDITIONS: readonly Condition[] = [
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
const THREATS: readonly SaveThreat[] = ['magic', 'poison', 'charmed', 'frightened', 'blinded', 'concentration'];
const BUILTIN_LISTS = ['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard'];
const PROPERTIES = ['finesse', 'heavy', 'thrown', 'light', 'reach', 'versatile', 'two-handed', 'ammunition', 'loading', 'simple', 'martial', 'unarmed'];
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DICE = /^\d{1,2}d(4|6|8|10|12|20)$/;
const MAX_LEVEL = 20;

/** Built-in features a class can use by name: what each is in the engine. */
const BUILTINS: Record<string, { id: string; data?: FeatureData; how: string }> = {
  'extra-attack': { id: 'extra-attack', data: { attacksPerAction: 2 }, how: 'two attacks per Attack action' },
  'cunning-action': { id: 'cunning-action', how: 'Dash, Disengage and Hide as a bonus action' },
  'uncanny-dodge': { id: 'uncanny-dodge', how: "halves an attack's damage as a reaction" },
  'martial-arts': { id: 'martial-arts', how: 'martial arts' },
  'unarmored-defense-barbarian': { id: 'unarmored-defense-barbarian', how: 'AC 10 + Dex + Con without armor' },
  'unarmored-defense-monk': { id: 'unarmored-defense-monk', how: 'AC 10 + Dex + Wis without armor or shield' },
  'style-archery': { id: 'style-archery', how: '+2 to hit with ranged weapons' },
  'style-defense': { id: 'style-defense', how: '+1 AC in armor' },
  'style-dueling': { id: 'style-dueling', how: '+2 damage with a one-handed melee weapon' },
  'style-two-weapon': { id: 'style-two-weapon', how: 'ability modifier on the off-hand attack' },
  'style-protection': { id: 'style-protection', how: 'protects an ally you pick, with a shield (a reaction)' },
};

/**
 * Spell slots by caster level (index 0 = 1st), each a count per spell level
 * from 1st: the full caster's table (SRD 5.1), which the half and third
 * casters read at their reduced caster level.
 */
const FULL_SLOTS: number[][] = [
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
/** Pact Magic: slots and their level by class level. */
const PACT: [number, number][] = [
  [1, 1],
  [2, 1],
  [2, 2],
  [2, 2],
  [2, 3],
  [2, 3],
  [2, 4],
  [2, 4],
  [2, 5],
  [2, 5],
  [3, 5],
  [3, 5],
  [3, 5],
  [3, 5],
  [3, 5],
  [3, 5],
  [4, 5],
  [4, 5],
  [4, 5],
  [4, 5],
];
export type Progression = 'full' | 'half' | 'half-up' | 'third' | 'pact';
/**
 * The row of the full caster's table a class level reads, for a progression: a half caster's own
 * table from 2nd level and a third caster's from 3rd, both rounded up (multiclassing rounds down, elsewhere).
 */
export const casterLevel = (p: Exclude<Progression, 'pact'>, k: number) =>
  p === 'full' ? k : p === 'half' ? (k >= 2 ? Math.ceil(k / 2) : 0) : p === 'half-up' ? Math.ceil(k / 2) : k >= 3 ? Math.ceil(k / 3) : 0;
const slotTable = (p: Progression): number[][] =>
  Array.from({ length: MAX_LEVEL }, (_, i) => {
    if (p === 'pact') {
      const [n, lv] = PACT[i]!;
      return Array.from({ length: lv }, (_, j) => (j === lv - 1 ? n : 0));
    }
    const c = casterLevel(p, i + 1);
    return c ? [...FULL_SLOTS[c - 1]!] : [];
  });

/* ------------------------------------------------------------------ */

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads a class file: the class, or the problems. */
export function compileClassFile(file: unknown, opts: { accountId: string | number; content?: Content }): ClassFileResult {
  const content = opts.content ?? SRD_CONTENT;
  const report: ClassReport = { automated: [], gm: [], problems: [], warnings: [] };
  const bad = (path: string, message: string) => void report.problems.push({ path, message });
  const warn = (path: string, message: string) => void report.warnings.push({ path, message });

  if (!isObj(file)) {
    bad('', 'the file is not a JSON object');
    return { ok: false, report };
  }
  if (file.format !== 'graywatch-class') bad('format', 'must be "graywatch-class"');
  if (file.version !== 1) bad('version', 'must be 1');
  const key = typeof file.id === 'string' && ID.test(file.id) && file.id.length <= 40 ? file.id : '';
  if (!key) bad('id', 'lower case letters, digits and hyphens, at most 40');
  const name = typeof file.name === 'string' ? file.name.trim().slice(0, 40) : '';
  if (!name) bad('name', 'a name is needed');
  const classId = `home:${opts.accountId}:${key}`;

  /* --- names --- */
  const skillIds = new Set(content.skills.map((s) => s.id));
  const toolIds = new Set(content.tools.map((t) => t.id));
  const langIds = new Set(content.languages.map((l) => l.id));
  const itemIds = new Set([...content.weapons.map((w) => w.id), ...content.armor.map((a) => a.id), ...content.items.map((i) => i.id)]);
  const spellLevel = new Map(content.spells.map((s) => [s.id, s.level]));

  const ability = (v: unknown, path: string): Ability | undefined => {
    if (typeof v === 'string' && (ABILITIES as readonly string[]).includes(v)) return v as Ability;
    bad(path, `an ability: ${ABILITIES.join(', ')}`);
    return undefined;
  };
  const list = <T extends string>(v: unknown, path: string, ok: (s: string) => boolean, what: string): T[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      bad(path, `a list of ${what}`);
      return [];
    }
    const out: T[] = [];
    v.forEach((x, i) => {
      if (typeof x === 'string' && ok(x)) out.push(x as T);
      else bad(`${path}[${i}]`, `not ${what}: ${JSON.stringify(x)}`);
    });
    return out;
  };
  const abilities = (v: unknown, path: string) => list<Ability>(v, path, (s) => (ABILITIES as readonly string[]).includes(s), 'an ability');
  const damageTypes = (v: unknown, path: string) => list<DamageType>(v, path, (s) => (DAMAGE_TYPES as readonly string[]).includes(s), 'a damage type');
  const skills = (v: unknown, path: string) => list<string>(v, path, (s) => skillIds.has(s), 'a skill');
  const tools = (v: unknown, path: string) => list<string>(v, path, (s) => toolIds.has(s), 'a tool');
  const weaponProfs = (v: unknown, path: string) =>
    list<string>(v, path, (s) => s === 'simple' || s === 'martial' || content.weapons.some((w) => w.id === s), 'simple, martial or a weapon id');
  const armorProfs = (v: unknown, path: string) =>
    list<string>(v, path, (s) => ['light', 'medium', 'heavy', 'shield'].includes(s), 'light, medium, heavy or shield');
  const num = (v: unknown, path: string, lo: number, hi: number): number | undefined => {
    if (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi) return v;
    bad(path, `a whole number from ${lo} to ${hi}`);
    return undefined;
  };
  const levelTable = (v: unknown, path: string, lo = 0, hi = 99): Map<number, number> => {
    const m = new Map<number, number>();
    if (!isObj(v)) {
      bad(path, 'a table of class level to number: { "1": 2, "5": 3 }');
      return m;
    }
    for (const [k, x] of Object.entries(v)) {
      const lv = Number(k);
      if (!Number.isInteger(lv) || lv < 1 || lv > MAX_LEVEL) bad(`${path}.${k}`, `a level from 1 to ${MAX_LEVEL}`);
      else {
        const n = num(x, `${path}.${k}`, lo, hi);
        if (n !== undefined) m.set(lv, n);
      }
    }
    return m;
  };
  /** A table's value at a level: the highest level reached. */
  const at = (t: Map<number, number>, lv: number) => {
    let best: number | undefined;
    let bestLv = 0;
    for (const [k, n] of t) if (k <= lv && k >= bestLv) [best, bestLv] = [n, k];
    return best;
  };

  /* --- levels and where things go --- */
  const levels: Record<string, ClassLevelDef> = {};
  const lvl = (n: number): ClassLevelDef => (levels[n] ??= { grants: {}, choices: [] });
  const bySub = (n: number, sub: string) => {
    const l = lvl(n);
    l.bySubclass ??= {};
    return (l.bySubclass[sub] ??= { grants: {}, choices: [] });
  };
  /** Adds to a Grants: lists are joined, numbers added. */
  const merge = (g: Grants, more: Grants) => {
    for (const [k, v] of Object.entries(more) as [keyof Grants, unknown][]) {
      if (Array.isArray(v)) (g as Record<string, unknown[]>)[k] = [...(((g as Record<string, unknown[]>)[k] as unknown[]) ?? []), ...v];
      else if (k === 'abilityBonus') {
        const ab = (g.abilityBonus ??= {});
        for (const [a, n] of Object.entries(v as Record<Ability, number>)) ab[a as Ability] = (ab[a as Ability] ?? 0) + n;
      } else if (typeof v === 'number') (g as Record<string, number>)[k] = Math.max(((g as Record<string, number>)[k] as number) ?? 0, v);
      else (g as Record<string, unknown>)[k] = v;
    }
  };

  /* --- resources: features of their own (with uses), spent by others --- */
  const resources = new Map<string, { name: string; per: 'short' | 'long'; max: Amount; from: number; spentBy: string[] }>();
  if (file.resources !== undefined) {
    if (!Array.isArray(file.resources)) bad('resources', 'a list');
    else
      file.resources.forEach((r, i) => {
        const p = `resources[${i}]`;
        if (!isObj(r)) return bad(p, 'an object');
        const id = typeof r.id === 'string' && ID.test(r.id) ? r.id : '';
        if (!id) return bad(`${p}.id`, 'lower case letters, digits and hyphens');
        if (resources.has(id)) return bad(`${p}.id`, `"${id}" is used twice`);
        const per = r.per === 'short' || r.per === 'long' ? r.per : (bad(`${p}.per`, 'short or long'), 'long');
        const max = amount(r.max, `${p}.max`);
        const from = r.from === undefined ? (max?.byLevel ? Math.min(...max.byLevel.keys()) : 1) : (num(r.from, `${p}.from`, 1, MAX_LEVEL) ?? 1);
        resources.set(id, {
          name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : id,
          per,
          max: max ?? { base: 1 },
          from,
          spentBy: [],
        });
      });
  }

  /** An amount: a number, or a sum of parts (docs: Amounts). */
  interface Amount {
    base?: number;
    byLevel?: Map<number, number>;
    mod?: Ability;
    pb?: number;
    perLevel?: number;
    characterLevel?: boolean;
    atLeast?: number;
  }
  function amount(v: unknown, path: string): Amount | undefined {
    if (typeof v === 'number') return num(v, path, 0, 999) === undefined ? undefined : { base: v };
    if (!isObj(v)) {
      bad(path, 'a number, or an amount ({ "base": 2, "mod": "int", … })');
      return undefined;
    }
    const a: Amount = {};
    for (const k of Object.keys(v))
      if (!['base', 'byLevel', 'mod', 'pb', 'perLevel', 'characterLevel', 'atLeast'].includes(k)) bad(`${path}.${k}`, 'not part of an amount');
    if (v.base !== undefined) a.base = num(v.base, `${path}.base`, 0, 999);
    if (v.byLevel !== undefined) a.byLevel = levelTable(v.byLevel, `${path}.byLevel`, 0, 999);
    if (v.mod !== undefined) a.mod = ability(v.mod, `${path}.mod`);
    if (v.pb !== undefined) a.pb = num(v.pb, `${path}.pb`, 1, 4);
    if (v.perLevel !== undefined) a.perLevel = num(v.perLevel, `${path}.perLevel`, 1, 20);
    if (v.characterLevel === true) a.characterLevel = true;
    if (v.atLeast !== undefined) a.atLeast = num(v.atLeast, `${path}.atLeast`, 0, 99);
    return a;
  }
  /** An amount as the character rules read it. */
  const spec = (a: Amount): AmountSpec => ({
    ...(a.base !== undefined ? { base: a.base } : {}),
    ...(a.byLevel ? { byLevel: Object.fromEntries([...a.byLevel].map(([k, n]) => [String(k), n])) } : {}),
    ...(a.mod ? { mod: a.mod } : {}),
    ...(a.pb ? { pb: a.pb } : {}),
    ...(a.perLevel ? { perLevel: a.perLevel } : {}),
    ...(a.characterLevel ? { characterLevel: true } : {}),
    ...(a.atLeast !== undefined ? { atLeast: a.atLeast } : {}),
  });
  /** Uses as the sheet counts them, at a level (a table restated where it grows). */
  const usesAt = (a: Amount, per: 'short' | 'long', lv: number): FeatureGrant['uses'] => ({
    max: (a.base ?? 0) + (a.byLevel ? (at(a.byLevel, lv) ?? 0) : 0),
    per,
    ...(a.mod ? { plusMod: a.mod } : {}),
    ...(a.perLevel ? { perLevel: a.perLevel } : {}),
    ...(a.pb ? { pb: a.pb } : {}),
    ...(a.atLeast !== undefined ? { atLeast: a.atLeast } : {}),
  });
  /** The levels at which an amount changes (its table's levels), from a first level. */
  const stepsOf = (a: Amount, from: number) => [from, ...[...(a.byLevel?.keys() ?? [])].filter((k) => k > from)].sort((x, y) => x - y);

  /* --- features --- */
  const SIMPLE_DATA = ['attacksPerAction', 'initiativeAdvantage', 'evasion', 'lucky', 'potentCantrip', 'packTactics', 'noMagicSleep'] as const;
  /* What each grant piece does, as the report says it. */
  const GRANT_WORDS: Record<string, string> = {
    skills: 'skill proficiencies',
    tools: 'tool proficiencies',
    languages: 'languages',
    weapons: 'weapon proficiencies',
    armor: 'armor proficiencies',
    saves: 'saving throw proficiencies',
    resist: 'resistances',
    darkvisionFt: 'darkvision',
    abilityBonus: 'ability score increases',
    hpPerLevel: 'more hit points each level',
    expertise: 'expertise',
  };
  const GRANT_KEYS = ['skills', 'tools', 'languages', 'weapons', 'armor', 'saves', 'resist', 'darkvisionFt', 'abilityBonus', 'hpPerLevel', 'expertise'];

  /** One feature's mechanics (`auto`): the data the sheet reads, and what goes in the level's grants. */
  const auto = (v: unknown, path: string): { data: FeatureData; grants: Grants; how: string[] } | null => {
    if (!isObj(v)) {
      bad(path, 'an object of mechanics');
      return null;
    }
    const data: FeatureData = {};
    const grants: Grants = {};
    const how: string[] = [];
    for (const [k, x] of Object.entries(v)) {
      const p = `${path}.${k}`;
      if ((SIMPLE_DATA as readonly string[]).includes(k)) {
        if (k === 'attacksPerAction') {
          const n = num(x, p, 2, 4);
          if (n) ((data.attacksPerAction = n), how.push(`${n} attacks per Attack action`));
        } else if (x === true) ((data[k] = true), how.push(k.replace(/([A-Z])/g, ' $1').toLowerCase()));
        else bad(p, 'true');
      } else if (k === 'acFormula') {
        if (!isObj(x)) bad(p, '{ "base": 10, "add": ["dex", "con"] }');
        else {
          const base = num(x.base, `${p}.base`, 0, 30);
          const add = abilities(x.add, `${p}.add`);
          if (base !== undefined)
            ((data.acFormula = { base, add, ...(x.noShield === true ? { noShield: true } : {}) }), how.push(`AC ${base} + ${add.join(' + ')}`));
        }
      } else if (k === 'acBonus') {
        if (!isObj(x)) bad(p, '{ "value": 1 }');
        else {
          const value = num(x.value, `${p}.value`, 1, 5);
          const when =
            x.when === undefined ? undefined : x.when === 'armored' || x.when === 'unarmored' ? x.when : (bad(`${p}.when`, 'armored or unarmored'), undefined);
          if (value) ((data.acBonus = { value, ...(when ? { when } : {}) }), how.push(`+${value} AC`));
        }
      } else if (k === 'weapon') {
        const r = rider(x, p);
        if (r) ((data.weapon = r), how.push('a rider on attacks'));
      } else if (k === 'initiative') {
        if (typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 10) data.initiative = x;
        else if (typeof x === 'string' && (ABILITIES as readonly string[]).includes(x)) data.initiative = x as Ability;
        else bad(p, 'a number from 1 to 10, or an ability');
        how.push('initiative bonus');
      } else if (k === 'saveAdvantage') {
        if (!isObj(x)) bad(p, '{ "vs": "frightened" }');
        else {
          const vs =
            x.vs === undefined ? undefined : THREATS.includes(x.vs as SaveThreat) ? (x.vs as SaveThreat) : (bad(`${p}.vs`, THREATS.join(', ')), undefined);
          const ab = x.abilities === undefined ? undefined : abilities(x.abilities, `${p}.abilities`);
          data.saveAdvantage = { ...(ab ? { abilities: ab } : {}), ...(vs ? { vs } : {}) };
          how.push('advantage on saves');
        }
      } else if (k === 'immune') ((data.immune = damageTypes(x, p)), how.push('immunities'));
      else if (k === 'conditionImmune')
        ((data.conditionImmune = list<Condition>(x, p, (s) => (CONDITIONS as readonly string[]).includes(s), 'a condition')), how.push('condition immunities'));
      else if (k === 'healBonus') {
        const h = isObj(x) ? x : { amount: x };
        for (const key of Object.keys(h))
          if (!['amount', 'plusSpellLevel', 'spells', 'school'].includes(key))
            bad(`${p}.${key}`, 'not part of healBonus (amount, plusSpellLevel, spells, school)');
        const a = amount(h.amount, `${p}.amount`);
        if (a) {
          data.heal = {
            amount: spec(a),
            ...(h.plusSpellLevel === true ? { plusSpellLevel: true } : {}),
            ...(h.spells !== undefined ? { spells: list<string>(h.spells, `${p}.spells`, (s) => spellLevel.has(s), 'a spell Graywatch has') } : {}),
            ...(typeof h.school === 'string' ? { school: h.school } : {}),
          };
          how.push('more healing');
        }
      } else if (k === 'spellDamage') {
        if (!isObj(x) || (x.add === undefined && x.dice === undefined)) bad(p, '{ "types": ["fire"], "add": "int" } or { "dice": "1d8" }');
        else {
          const add = x.add === undefined ? undefined : ability(x.add, `${p}.add`);
          const sd: FeatureData['spellDamage'] = { ...(add ? { add } : {}) };
          if (x.dice !== undefined) {
            if (typeof x.dice === 'string' && DICE.test(x.dice)) sd.dice = x.dice;
            else bad(`${p}.dice`, 'dice: 1d8');
          }
          if (x.school !== undefined) sd.school = String(x.school);
          if (x.types !== undefined) sd.types = damageTypes(x.types, `${p}.types`);
          if (x.spells !== undefined) sd.spells = list<string>(x.spells, `${p}.spells`, (s) => spellLevel.has(s), 'a spell Graywatch has');
          if (x.eachHit === true) sd.eachHit = true;
          data.spellDamage = sd;
          how.push('more spell damage');
        }
      } else if (k === 'tempHpOnKill') {
        const a = ability(x, p);
        if (a) ((data.tempHpOnKill = a), how.push('temporary HP on a kill'));
      } else if (k === 'natural') {
        if (!isObj(x)) bad(p, '{ "id", "name", "dice", "type" }');
        else {
          const id = typeof x.id === 'string' && ID.test(x.id) ? x.id : (bad(`${p}.id`, 'lower case and hyphens'), 'natural');
          const dice = typeof x.dice === 'string' && DICE.test(x.dice) ? x.dice : (bad(`${p}.dice`, 'dice: 1d6'), '1d4');
          const type = (DAMAGE_TYPES as readonly string[]).includes(String(x.type))
            ? (x.type as DamageType)
            : (bad(`${p}.type`, 'a damage type'), 'bludgeoning');
          for (const key of Object.keys(x))
            if (!['id', 'name', 'dice', 'type', 'finesse', 'ability', 'rangeFt', 'riders'].includes(key)) bad(`${p}.${key}`, 'not part of a natural weapon');
          const ab = x.ability === undefined ? undefined : ability(x.ability, `${p}.ability`);
          const range = x.rangeFt === undefined ? undefined : num(x.rangeFt, `${p}.rangeFt`, 5, 300);
          const own = x.riders === undefined ? undefined : rider(x.riders, `${p}.riders`);
          data.natural = {
            id,
            name: typeof x.name === 'string' ? x.name.slice(0, 40) : id,
            dice,
            type,
            ...(x.finesse === true ? { finesse: true } : {}),
            ...(ab ? { ability: ab } : {}),
            ...(range ? { rangeFt: range } : {}),
            ...(own ? { rider: own } : {}),
          };
          how.push(`${data.natural.name} (${dice} ${type})`);
        }
      } else if (k === 'speedFt') {
        const n = num(x, p, 5, 60);
        if (n) ((data.speedBonus = n), how.push(`+${n} ft speed`));
      } else if (GRANT_KEYS.includes(k)) {
        const g: Grants = {};
        if (k === 'skills') g.skills = skills(x, p);
        else if (k === 'tools') g.tools = tools(x, p);
        else if (k === 'languages') g.languages = list<string>(x, p, (s) => langIds.has(s), 'a language');
        else if (k === 'weapons') g.weaponProf = weaponProfs(x, p);
        else if (k === 'armor') g.armorProf = armorProfs(x, p);
        else if (k === 'saves') g.saveProfs = abilities(x, p);
        else if (k === 'resist') g.resist = damageTypes(x, p);
        else if (k === 'darkvisionFt') g.darkvisionFt = num(x, p, 5, 300);
        else if (k === 'hpPerLevel') g.hpPerLevel = num(x, p, 1, 5);
        else if (k === 'expertise') g.expertise = list<string>(x, p, (s) => skillIds.has(s) || toolIds.has(s), 'a skill or tool');
        else if (k === 'abilityBonus') {
          if (!isObj(x)) bad(p, '{ "wis": 1 }');
          else {
            const ab: Partial<Record<Ability, number>> = {};
            for (const [a, n] of Object.entries(x)) {
              const ok = ability(a, `${p}.${a}`);
              const nn = num(n, `${p}.${a}`, 1, 4);
              if (ok && nn) ab[ok] = nn;
            }
            g.abilityBonus = ab;
          }
        }
        merge(grants, g);
        how.push(GRANT_WORDS[k] ?? k);
      } else bad(p, `not a mechanic Graywatch knows (see the list of pieces)`);
    }
    return { data, grants, how };
  };

  function rider(v: unknown, path: string): WeaponRider | undefined {
    if (!isObj(v)) {
      bad(path, 'an object');
      return undefined;
    }
    const r: WeaponRider = {};
    for (const [k, x] of Object.entries(v)) {
      const p = `${path}.${k}`;
      if (k === 'kind') r.kind = x === 'melee' || x === 'ranged' ? x : (bad(p, 'melee or ranged'), undefined);
      else if (k === 'needs' || k === 'not') {
        const props = list<string>(x, p, (s) => PROPERTIES.includes(s) || s === 'magic', 'a weapon property');
        if (props.includes('magic')) warn(p, 'Graywatch\'s weapons are not marked magic: "magic" counts for every weapon');
        r[k] = props.filter((s) => s !== 'magic');
      } else if (k === 'toHit') r.toHit = num(x, p, 1, 5);
      else if (k === 'damage') r.damage = typeof x === 'string' ? ability(x, p) : num(x, p, 1, 10);
      else if (k === 'extra') {
        if (!isObj(x) || typeof x.dice !== 'string' || !DICE.test(x.dice)) bad(p, '{ "dice": "1d8", "type": "radiant" }');
        else
          r.extra = {
            dice: x.dice,
            ...(x.type !== undefined
              ? { type: (DAMAGE_TYPES as readonly string[]).includes(String(x.type)) ? (x.type as DamageType) : (bad(`${p}.type`, 'a damage type'), 'force') }
              : {}),
            ...(x.oncePerTurn === true ? { oncePerTurn: true } : {}),
            ...(x.when !== undefined
              ? {
                  when:
                    x.when === 'advantage-or-ally' || x.when === 'wounded' || x.when === 'bloodied'
                      ? x.when
                      : (bad(`${p}.when`, 'advantage-or-ally, wounded or bloodied'), undefined),
                }
              : {}),
          };
      } else if (k === 'critOn') r.critOn = num(x, p, 17, 20);
      else if (k === 'critDice') r.critDice = num(x, p, 1, 3);
      else if (k === 'reroll') r.reroll = num(x, p, 1, 2);
      else if (k === 'reachFt') r.reachFt = num(x, p, 5, 10);
      else if (k === 'ability') r.ability = ability(x, p);
      else if (k === 'ifHigher') {
        if (x === true) r.ifHigher = true;
        else if (x !== false) bad(p, 'true or false');
      } else bad(p, 'not part of a weapon rider');
    }
    return r;
  }

  /** The feature ids seen (a restated feature is the same one, a later level). */
  const seen = new Map<string, string>();
  /**
   * One feature at a class level: into the level's grants (or a subclass's),
   * with its report line. Returns the grants it makes, for a choice's option.
   */
  const feature = (
    v: unknown,
    path: string,
    lv: number,
    sub?: string,
  ): { grants: Grants; label: string; id: string; summary: string; grow?: { a: Amount; per: 'short' | 'long' } } | null => {
    if (!isObj(v)) {
      bad(path, 'a feature: { "id", "name", "text", … }');
      return null;
    }
    const id = typeof v.id === 'string' && ID.test(v.id) ? v.id : '';
    if (!id) bad(`${path}.id`, 'lower case letters, digits and hyphens');
    const fname = typeof v.name === 'string' && v.name.trim() ? v.name.trim().slice(0, 60) : (bad(`${path}.name`, 'a name'), id);
    const text = typeof v.text === 'string' && v.text.trim() ? v.text.trim().slice(0, 2000) : (bad(`${path}.text`, 'what it does, in words'), '');
    const kinds = ['auto', 'builtin', 'gm', 'choose', 'companion'].filter((k) => v[k] !== undefined);
    if (kinds.length !== 1 && !(kinds.length === 2 && kinds.includes('choose') && kinds.includes('gm')))
      bad(path, 'give one of "auto", "builtin", "gm", "choose" or "companion"');
    const grants: Grants = {};
    let grow: { a: Amount; per: 'short' | 'long' } | undefined;
    const line = { level: lv, ...(sub ? { subclass: sub } : {}), name: fname };
    const prev = seen.get(id);
    if (prev && prev !== (sub ?? '')) bad(`${path}.id`, `"${id}" is used by another feature`);
    seen.set(id, sub ?? '');

    if (v.auto !== undefined) {
      const a = auto(v.auto, `${path}.auto`);
      if (a) {
        merge(grants, a.grants);
        grants.features = [{ id, name: fname, summary: text, automated: true, ...(Object.keys(a.data).length ? { data: a.data } : {}) }];
        report.automated.push({ ...line, how: a.how.join('; ') });
      }
    } else if (v.builtin !== undefined) {
      const b = BUILTINS[String(v.builtin)];
      if (!b) {
        warn(`${path}.builtin`, `Graywatch has no built-in "${String(v.builtin)}": it is With GM`);
        grants.features = [{ id, name: fname, summary: text, automated: false, gm: {} }];
        report.gm.push({ ...line, note: 'unknown built-in' });
      } else {
        const data: FeatureData = { ...(b.data ?? {}) };
        if (b.id === 'martial-arts') data.die = typeof v.die === 'string' && DICE.test(v.die) ? v.die : '1d4';
        if (b.id === 'extra-attack' && v.attacks !== undefined) data.attacksPerAction = num(v.attacks, `${path}.attacks`, 2, 4) ?? 2;
        grants.features = [{ id: b.id, name: fname, summary: text, automated: true, ...(Object.keys(data).length ? { data } : {}) }];
        report.automated.push({ ...line, how: b.how });
      }
    } else if (v.companion !== undefined) {
      const cd = companion(v.companion, `${path}.companion`, fname, text);
      if (cd) {
        grants.features = [{ id, name: fname, summary: text, automated: true, data: { companion: cd } }];
        const how = [
          `${cd.name}, a ${cd.size} ${cd.creatureType}`,
          cd.turn === 'own-turn'
            ? 'with its own turn'
            : `acting in its owner's turn${cd.actCost !== 'none' ? ` (its attacks cost the owner's ${cd.actCost === 'bonus' ? 'bonus action' : 'action'})` : ''}`,
          cd.summon.when === 'rest' ? 'made at the end of a long rest' : 'made by using the feature',
          ...(cd.lasts ? [`lasting ${cd.lasts >= 3600 ? `${cd.lasts / 3600} hour` : `${cd.lasts / 60} minutes`}`] : []),
        ];
        report.automated.push({ ...line, how: how.join(', ') });
        const saves = [...cd.attacks, ...(cd.modes ?? []).flatMap((m) => m.attacks)].filter((a) => a.save);
        for (const a of saves) report.gm.push({ ...line, name: `${cd.name}: ${a.name}`, note: 'a save or an area: the GM rules on it from its words' });
        (report.companions ??= []).push(companionWords(cd, line));
      }
    } else if (v.gm !== undefined) {
      const g = gm(v.gm, `${path}.gm`, id, fname, lv);
      if (g) {
        grants.features = [{ id, name: fname, summary: text, automated: false, gm: g.gm, ...(g.uses ? { uses: g.uses } : {}) }];
        report.gm.push(line);
        if (g.grow) grow = g.grow;
      }
    }
    if (v.choose !== undefined) {
      const c = choice(v.choose, `${path}.choose`, id, fname, lv, sub);
      if (c) {
        const where = sub ? bySub(lv, sub) : lvl(lv);
        (where.choices ??= []).push(...c);
        if (!grants.features && v.gm === undefined) {
          /* The pick is the feature: what it gives is in its options. */
        }
      }
    }
    return { grants, label: fname, id, summary: text, ...(grow ? { grow } : {}) };
  };

  /** A companion: a creature the feature brings, its numbers as amounts of the owner's (docs: Companions). */
  function companion(v: unknown, path: string, featureName: string, text: string): CompanionDef | null {
    if (!isObj(v)) {
      bad(path, 'a companion: { "id", "name", "size", "ac", "hp", … }');
      return null;
    }
    const KEYS = [
      'id',
      'name',
      'size',
      'kind',
      'ac',
      'hp',
      'speedFt',
      'flyFt',
      'swimFt',
      'abilities',
      'saves',
      'skills',
      'resist',
      'immune',
      'conditionImmune',
      'darkvisionFt',
      'attacks',
      'turn',
      'actCost',
      'summon',
      'lasts',
      'limit',
      'rebuild',
      'modes',
    ];
    for (const k of Object.keys(v)) if (!KEYS.includes(k)) bad(`${path}.${k}`, 'not part of a companion');
    const cid = typeof v.id === 'string' && ID.test(v.id) ? v.id : (bad(`${path}.id`, 'lower case letters, digits and hyphens'), 'companion');
    const cname = typeof v.name === 'string' && v.name.trim() ? v.name.trim().slice(0, 40) : (bad(`${path}.name`, 'a name'), featureName);
    const SIZES = ['tiny', 'small', 'medium', 'large', 'huge'] as const;
    const size = SIZES.includes(v.size as (typeof SIZES)[number]) ? (v.size as CompanionDef['size']) : (bad(`${path}.size`, SIZES.join(', ')), 'medium');
    const kind =
      typeof v.kind === 'string' && /^[a-z]{2,20}$/.test(v.kind) ? v.kind : (bad(`${path}.kind`, 'beast, construct, elemental, fey, object, …'), 'beast');
    const ac = amount(v.ac, `${path}.ac`);
    const hp = amount(v.hp, `${path}.hp`);
    const speed = (k: string) => (v[k] === undefined ? undefined : num(v[k], `${path}.${k}`, 0, 120));
    const abil = {} as Record<Ability, number>;
    if (!isObj(v.abilities)) bad(`${path}.abilities`, '{ "str": 14, "dex": 12, … }, all six');
    for (const a of ABILITIES) abil[a] = isObj(v.abilities) ? (num(v.abilities[a], `${path}.abilities.${a}`, 1, 30) ?? 10) : 10;
    const conds = list<Condition>(v.conditionImmune, `${path}.conditionImmune`, (x) => (CONDITIONS as readonly string[]).includes(x), 'a condition');
    const attacks = (x: unknown, p: string): CompanionAttackDef[] => {
      if (x === undefined) return [];
      if (!Array.isArray(x)) {
        bad(p, 'a list of attacks');
        return [];
      }
      const out: CompanionAttackDef[] = [];
      x.forEach((a, i) => {
        const q = `${p}[${i}]`;
        if (!isObj(a)) return bad(q, 'an attack: { "id", "name", "kind", "dice", "type", … }');
        for (const k of Object.keys(a))
          if (!['id', 'name', 'kind', 'reachFt', 'rangeFt', 'toHit', 'dice', 'plus', 'type', 'save', 'area'].includes(k))
            bad(`${q}.${k}`, 'not part of an attack');
        const aid = typeof a.id === 'string' && ID.test(a.id) ? a.id : (bad(`${q}.id`, 'lower case and hyphens'), `attack-${i}`);
        const aname = typeof a.name === 'string' && a.name.trim() ? a.name.trim().slice(0, 40) : (bad(`${q}.name`, 'a name'), aid);
        const akind = a.kind === 'melee' || a.kind === 'ranged' ? a.kind : (bad(`${q}.kind`, 'melee or ranged'), 'melee');
        const dice = typeof a.dice === 'string' && DICE.test(a.dice) ? a.dice : (bad(`${q}.dice`, 'dice, as "1d8"'), '1d4');
        const type = (DAMAGE_TYPES as readonly string[]).includes(String(a.type)) ? (a.type as DamageType) : (bad(`${q}.type`, 'a damage type'), 'bludgeoning');
        const plus = a.plus === undefined ? undefined : amount(a.plus, `${q}.plus`);
        const att: CompanionAttackDef = { id: aid, name: aname, kind: akind, toHit: 'spell', dice, type, ...(plus ? { plus: spec(plus) } : {}) };
        if (akind === 'melee' && a.reachFt !== undefined) att.reachFt = num(a.reachFt, `${q}.reachFt`, 5, 30);
        if (akind === 'ranged')
          att.rangeFt = a.rangeFt === undefined ? (bad(`${q}.rangeFt`, 'its range in feet'), 30) : (num(a.rangeFt, `${q}.rangeFt`, 5, 600) ?? 30);
        if (isObj(a.save)) {
          const ab = ability(a.save.ability, `${q}.save.ability`) ?? 'dex';
          const dc = a.save.dc === 'spell' ? 'spell' : (num(a.save.dc, `${q}.save.dc`, 5, 30) ?? 10);
          const area =
            isObj(a.area) && typeof a.area.shape === 'string' && typeof a.area.ft === 'number'
              ? { shape: a.area.shape.slice(0, 20), ft: a.area.ft }
              : undefined;
          att.save = { ability: ab, dc, ...(a.save.half === true ? { half: true } : {}), ...(area ? { area } : {}) };
        } else if (a.save !== undefined) bad(`${q}.save`, '{ "ability": "dex", "dc": "spell", "half": true }');
        else if (a.toHit !== undefined && a.toHit !== 'spell') {
          const t = amount(a.toHit, `${q}.toHit`);
          if (t) att.toHit = spec(t);
        }
        out.push(att);
      });
      return out;
    };
    const turn =
      v.turn === undefined
        ? 'own-turn'
        : v.turn === 'own-turn' || v.turn === 'owner-turn'
          ? v.turn
          : (bad(`${path}.turn`, 'own-turn or owner-turn'), 'own-turn');
    const COSTS = ['action', 'bonus', 'none'] as const;
    const cost = (x: unknown, p: string, dflt: (typeof COSTS)[number]) =>
      x === undefined ? dflt : COSTS.includes(x as (typeof COSTS)[number]) ? (x as (typeof COSTS)[number]) : (bad(p, 'action, bonus or none'), dflt);
    const actCost = cost(v.actCost, `${path}.actCost`, 'none');
    if (turn === 'own-turn' && actCost !== 'none')
      bad(`${path}.actCost`, "a companion with its own turn has no owner's action to spend: make it owner-turn, or leave actCost out");
    const spendsOf = (x: unknown, p: string, slot: boolean): string | undefined => {
      if (x === undefined) return undefined;
      if (slot && x === 'spell-slot') return 'spell-slot';
      if (typeof x === 'string' && resources.has(x)) {
        resources.get(x)!.spentBy.push(featureName);
        return x;
      }
      bad(p, `${slot ? '"spell-slot", or ' : ''}a resource's id (${[...resources.keys()].join(', ') || 'none given'})`);
      return undefined;
    };
    let summon: CompanionDef['summon'] = { when: 'rest', cost: 'none' };
    if (isObj(v.summon)) {
      const s0 = v.summon;
      for (const k of Object.keys(s0)) if (!['when', 'cost', 'spends', 'spendsAmount'].includes(k)) bad(`${path}.summon.${k}`, 'not part of summon');
      const when = s0.when === undefined ? 'rest' : s0.when === 'rest' || s0.when === 'use' ? s0.when : (bad(`${path}.summon.when`, 'rest or use'), 'rest');
      const sp = spendsOf(s0.spends, `${path}.summon.spends`, false);
      summon = {
        when,
        cost: cost(s0.cost, `${path}.summon.cost`, 'none'),
        ...(sp ? { spends: sp } : {}),
        ...(s0.spendsAmount !== undefined ? { amount: num(s0.spendsAmount, `${path}.summon.spendsAmount`, 1, 20) ?? 1 } : {}),
      };
    } else if (v.summon !== undefined) bad(`${path}.summon`, '{ "when": "rest" } or { "when": "use", "cost": "action", "spends": "…" }');
    const LASTS: Record<string, number | null> = { 'until-dead': null, '1 hour': 3600, '10 minutes': 600, '1 minute': 60, '8 hours': 28800 };
    const lasts =
      v.lasts === undefined ? null : String(v.lasts) in LASTS ? LASTS[String(v.lasts)]! : (bad(`${path}.lasts`, Object.keys(LASTS).join(', ')), null);
    if (summon.when === 'use' && lasts === null && !summon.spends && summon.cost === 'none')
      warn(`${path}.summon`, 'made by using the feature, it costs nothing and lasts until destroyed: there is no limit on making it again');
    let rebuild: CompanionDef['rebuild'];
    if (isObj(v.rebuild)) {
      const sp = spendsOf(v.rebuild.spends, `${path}.rebuild.spends`, true);
      if (sp) rebuild = { cost: cost(v.rebuild.cost, `${path}.rebuild.cost`, 'action'), spends: sp };
      else if (v.rebuild.spends === undefined) bad(`${path}.rebuild.spends`, '"spell-slot", or a resource\'s id');
    } else if (v.rebuild !== undefined) bad(`${path}.rebuild`, '{ "cost": "action", "spends": "spell-slot" }');
    let modes: CompanionDef['modes'];
    if (v.modes !== undefined) {
      if (!Array.isArray(v.modes) || v.modes.length < 2) bad(`${path}.modes`, 'two or more modes to choose from');
      else
        modes = v.modes.flatMap((m, i) => {
          const q = `${path}.modes[${i}]`;
          if (!isObj(m)) return (bad(q, 'a mode: { "id", "name", "text", "attacks" }'), []);
          const mid = typeof m.id === 'string' && ID.test(m.id) ? m.id : (bad(`${q}.id`, 'lower case and hyphens'), `mode-${i}`);
          const mname = typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 40) : (bad(`${q}.name`, 'a name'), mid);
          const mtext = typeof m.text === 'string' ? m.text.trim().slice(0, 500) : '';
          return [{ id: mid, name: mname, text: mtext, attacks: attacks(m.attacks, `${q}.attacks`) }];
        });
    }
    return {
      id: cid,
      name: cname,
      text,
      size,
      creatureType: kind,
      ac: ac ? spec(ac) : { base: 10 },
      hp: hp ? spec(hp) : { base: 1 },
      speedFt: speed('speedFt') ?? 30,
      ...(speed('flyFt') ? { flyFt: speed('flyFt') } : {}),
      ...(speed('swimFt') ? { swimFt: speed('swimFt') } : {}),
      abilities: abil,
      saves: abilities(v.saves, `${path}.saves`),
      skills: skills(v.skills, `${path}.skills`),
      resist: damageTypes(v.resist, `${path}.resist`),
      immune: damageTypes(v.immune, `${path}.immune`),
      conditionImmune: conds,
      ...(v.darkvisionFt !== undefined ? { darkvisionFt: num(v.darkvisionFt, `${path}.darkvisionFt`, 0, 300) ?? 0 } : {}),
      attacks: attacks(v.attacks, `${path}.attacks`),
      turn,
      actCost,
      summon,
      lasts,
      limit: v.limit === undefined ? 1 : (num(v.limit, `${path}.limit`, 1, 6) ?? 1),
      ...(rebuild ? { rebuild } : {}),
      ...(modes ? { modes } : {}),
    };
  }

  function companionWords(cd: CompanionDef, line: { level: number; subclass?: string; name: string }): CompanionReport {
    const atk = (a: CompanionAttackDef) =>
      a.save
        ? `${a.name}: ${ABBR[a.save.ability]} save (DC ${a.save.dc === 'spell' ? 'your spell save DC' : a.save.dc}), ${a.dice} ${a.type}${a.save.half ? ', half on a save' : ''}`
        : `${a.name}: ${a.toHit === 'spell' ? 'your spell attack' : `+(${amountWords(a.toHit)})`} to hit, ${a.dice}${a.plus ? ` + ${amountWords(a.plus)}` : ''} ${a.type}${
            a.kind === 'ranged' ? `, range ${a.rangeFt} ft` : a.reachFt && a.reachFt > 5 ? `, reach ${a.reachFt} ft` : ''
          }`;
    const cost = (c: string) => (c === 'bonus' ? 'your bonus action' : c === 'action' ? 'your action' : 'nothing');
    const notes = [
      cd.turn === 'own-turn'
        ? 'It rolls initiative and takes its own turns.'
        : `You move it in your turn${cd.actCost !== 'none' ? `; its attacks spend ${cost(cd.actCost)}` : ''}.`,
      cd.summon.when === 'rest'
        ? 'Made after a long rest.'
        : `Made by using the feature (${cost(cd.summon.cost)}${cd.summon.spends ? `, spends ${cd.summon.spends}` : ''}).`,
      ...(cd.lasts
        ? [`Lasts ${cd.lasts >= 3600 ? `${cd.lasts / 3600} hour${cd.lasts > 3600 ? 's' : ''}` : `${cd.lasts / 60} minute${cd.lasts > 60 ? 's' : ''}`}.`]
        : []),
      ...(cd.rebuild ? [`Rebuilt with ${cost(cd.rebuild.cost)} and ${cd.rebuild.spends === 'spell-slot' ? 'a spell slot' : cd.rebuild.spends}.`] : []),
      ...(cd.limit > 1 ? [`Up to ${cd.limit} at once.`] : []),
      ...(cd.immune.length ? [`Immune to ${cd.immune.join(', ')}.`] : []),
      ...(cd.conditionImmune.length ? [`Can't be ${cd.conditionImmune.join(' or ')}.`] : []),
      ...(cd.modes ? [`Modes: ${cd.modes.map((m) => m.name).join(', ')}.`] : []),
    ];
    const speeds = [`${cd.speedFt} ft`, ...(cd.flyFt ? [`fly ${cd.flyFt} ft`] : []), ...(cd.swimFt ? [`swim ${cd.swimFt} ft`] : [])];
    return {
      level: line.level,
      ...(line.subclass ? { subclass: line.subclass } : {}),
      feature: line.name,
      name: cd.name,
      kind: `${cd.size} ${cd.creatureType}`,
      ac: amountWords(cd.ac),
      hp: amountWords(cd.hp),
      speed: speeds.join(', '),
      attacks: cd.attacks.map(atk),
      notes,
    };
  }

  /** A With GM feature: its cost, what it spends, its own uses. */
  function gm(
    v: unknown,
    path: string,
    id: string,
    name: string,
    lv: number,
  ): { gm: GmFeature; uses?: FeatureGrant['uses']; grow?: { a: Amount; per: 'short' | 'long' } } | null {
    if (!isObj(v)) {
      bad(path, '{ "cost": "action", "spends": "…" }, or {}');
      return null;
    }
    const out: GmFeature = {};
    let uses: FeatureGrant['uses'];
    let grow: { a: Amount; per: 'short' | 'long' } | undefined;
    for (const [k, x] of Object.entries(v)) {
      const p = `${path}.${k}`;
      if (k === 'cost') {
        if (x === 'action' || x === 'bonus' || x === 'reaction' || x === 'none') out.cost = x;
        else bad(p, 'action, bonus, reaction or none');
      } else if (k === 'spends') {
        if (x === 'self') out.spends = id;
        else if (typeof x === 'string' && resources.has(x)) {
          out.spends = x;
          resources.get(x)!.spentBy.push(name);
        } else bad(p, `"self", or a resource's id (${[...resources.keys()].join(', ') || 'none given'})`);
      } else if (k === 'spendsAmount') out.amount = num(x, p, 1, 20);
      else if (k === 'uses') {
        if (!isObj(x)) bad(p, '{ "max": …, "per": "long" }');
        else {
          const per = x.per === 'short' || x.per === 'long' ? x.per : (bad(`${p}.per`, 'short or long'), 'long');
          const a = amount(x.max, `${p}.max`);
          if (a) uses = usesAt(a, per, lv);
          if (a?.byLevel) grow = { a, per };
        }
      } else if (k === 'roll') {
        const r = rollTable(x, p);
        if (r) out.roll = r;
      } else bad(p, 'not part of a With GM feature');
    }
    if (out.spends === id && !uses) bad(`${path}.spends`, '"self" needs the feature\'s own "uses"');
    return { gm: out, ...(uses ? { uses } : {}), ...(grow ? { grow } : {}) };
  }

  /** A roll table: dice, and the text for each result ("1", or a range "3-4"); every result covered once. */
  function rollTable(v: unknown, path: string): GmFeature['roll'] | undefined {
    if (!isObj(v) || typeof v.dice !== 'string' || !/^1d(4|6|8|10|12|20|100)$/.test(v.dice) || !isObj(v.table)) {
      bad(path, '{ "dice": "1d6", "table": { "1": "…", "2-3": "…" } }');
      return undefined;
    }
    const top = Number(v.dice.slice(2));
    const table: { from: number; to: number; text: string }[] = [];
    for (const [k, t] of Object.entries(v.table)) {
      const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(k);
      const from = m ? Number(m[1]) : 0;
      const to = m?.[2] ? Number(m[2]) : from;
      if (!m || from < 1 || to < from || to > top) bad(`${path}.table.${k}`, `a result from 1 to ${top}, or a range of them ("3-4")`);
      else if (typeof t !== 'string' || !t.trim()) bad(`${path}.table.${k}`, 'what that result does, in words');
      else table.push({ from, to, text: t.trim().slice(0, 500) });
    }
    table.sort((a, b) => a.from - b.from);
    let next = 1;
    for (const r of table) {
      if (r.from !== next) bad(`${path}.table`, r.from < next ? `${r.from} is in two rows` : `nothing for ${next}${r.from - 1 > next ? `-${r.from - 1}` : ''}`);
      next = Math.max(next, r.to + 1);
    }
    if (table.length && next <= top) bad(`${path}.table`, `nothing for ${next}${top > next ? `-${top}` : ''}`);
    return { dice: v.dice, table };
  }

  /** A pick: of features (options), or of skills, tools or languages. */
  function choice(v: unknown, path: string, id: string, label: string, lv: number, sub?: string): ChoiceDef[] | null {
    if (!isObj(v)) {
      bad(path, '{ "count": 1, "options": [ … ] }');
      return null;
    }
    const counts: Map<number, number> = new Map();
    if (typeof v.count === 'number') counts.set(lv, num(v.count, `${path}.count`, 1, 10) ?? 1);
    else if (isObj(v.count) && isObj(v.count.byLevel)) for (const [k, n] of levelTable(v.count.byLevel, `${path}.count.byLevel`, 1, 20)) counts.set(k, n);
    else bad(`${path}.count`, 'a number, or { "byLevel": { … } }');
    const swap = v.swap === 'on-level';
    if (v.swap !== undefined && v.swap !== 'never' && !swap) bad(`${path}.swap`, 'on-level or never');
    if (swap && v.options === undefined) warn(`${path}.swap`, 'only a pick of options is traded as the class levels: this one is not');
    /* Options reported once, at the first level they are offered. */
    const reported = new Set<number>();
    const out: ChoiceDef[] = [];
    let before = 0;
    for (const [k, n] of [...counts].sort((a, b) => a[0] - b[0])) {
      const more = n - before;
      before = n;
      if (more <= 0) continue;
      const cid = k === lv ? id : `${id}-${k}`;
      let def: ChoiceDef | null = null;
      if (v.options !== undefined) {
        if (!Array.isArray(v.options) || !v.options.length) bad(`${path}.options`, 'a list of features to pick from');
        else {
          const options: OptionDef[] = [];
          (v.options as unknown[]).forEach((o, i) => {
            const min = isObj(o) && o.minLevel !== undefined ? (num(o.minLevel, `${path}.options[${i}].minLevel`, 1, MAX_LEVEL) ?? 1) : 1;
            /* A pick that is traded as the class levels offers every option, each from its level; another only those it has reached. */
            if (min > k && !swap) return;
            const r = optionFeature(o, `${path}.options[${i}]`, Math.max(k, min), sub, reported.has(i));
            reported.add(i);
            if (r) options.push({ id: r.id, label: r.label, summary: r.summary, grants: r.grants, ...(min > 1 && swap ? { minLevel: min } : {}) });
          });
          def = {
            id: cid,
            label: k === lv ? label : `${label} (${n} in all)`,
            kind: 'option',
            count: more,
            options,
            ...(swap ? { swap: true, classId } : {}),
          };
        }
      } else {
        const kind = v.skills !== undefined ? 'skill' : v.tools !== undefined ? 'tool' : v.languages !== undefined ? 'language' : null;
        const raw = kind === 'skill' ? v.skills : kind === 'tool' ? v.tools : v.languages;
        if (!kind) bad(path, 'give "options", "skills", "tools" or "languages"');
        else if (v.expertise === true) def = { id: cid, label, kind: 'expertise', count: more, from: raw === 'proficient' ? 'proficient' : (raw as string[]) };
        else if (raw === 'any') def = { id: cid, label, kind, count: more, from: 'any' };
        else
          def = {
            id: cid,
            label,
            kind,
            count: more,
            from:
              kind === 'skill'
                ? skills(raw, `${path}.skills`)
                : kind === 'tool'
                  ? tools(raw, `${path}.tools`)
                  : list(raw, `${path}.languages`, (s) => langIds.has(s), 'a language'),
          };
      }
      if (!def) continue;
      if (k === lv) out.push(def);
      else ((sub ? bySub(k, sub) : lvl(k)).choices ??= []).push(def);
    }
    return out;
  }
  /** An option of a pick: a feature, put nowhere but in the option. */
  const optionFeature = (o: unknown, path: string, lv: number, sub: string | undefined, again: boolean) => {
    const before = [report.automated.length, report.gm.length];
    const r = feature(o, path, lv, sub);
    if (r?.grow && !again) warn(`${path}.gm.uses`, "an option's uses do not grow: they stay as at the level it is picked (use a resource that grows)");
    if (again) {
      report.automated.length = before[0]!;
      report.gm.length = before[1]!;
    }
    return r;
  };

  /** A level's features, from the file's list. */
  const levelFeatures = (v: unknown, path: string, lv: number, sub?: string) => {
    if (!Array.isArray(v)) return bad(path, 'a list of features');
    v.forEach((f, i) => {
      const r = feature(f, `${path}[${i}]`, lv, sub);
      if (!r) return;
      const at = (k: number) => (sub ? bySub(k, sub).grants! : lvl(k).grants);
      merge(at(lv), r.grants);
      /* Its own uses grow: the feature again, with more, at each level they grow. */
      const f0 = r.grants.features?.find((x) => x.id === r.id);
      if (r.grow && f0)
        for (const k of stepsOf(r.grow.a, lv).filter((k) => k > lv)) merge(at(k), { features: [{ ...f0, uses: usesAt(r.grow.a, r.grow.per, k) }] });
    });
  };

  /* --- the class --- */
  const hitDie = [6, 8, 10, 12].includes(file.hitDie as number) ? (file.hitDie as number) : (bad('hitDie', '6, 8, 10 or 12'), 8);
  const saves = abilities(file.saves, 'saves');
  if (saves.length !== 2) bad('saves', 'two saving throws');
  if (file.armor === undefined) bad('armor', 'a list (empty for none)');
  if (file.weapons === undefined) bad('weapons', 'a list (empty for none)');
  const def: ClassDef = {
    id: classId,
    name,
    hitDie,
    saveProfs: saves,
    armorProf: armorProfs(file.armor, 'armor'),
    weaponProf: weaponProfs(file.weapons, 'weapons'),
    tools: tools(file.tools, 'tools'),
    levels,
  };

  /* Skills, equipment: 1st level's picks. */
  if (!isObj(file.skills)) bad('skills', '{ "count": 2, "from": [ … ] }');
  else {
    const n = num(file.skills.count, 'skills.count', 0, 6) ?? 2;
    if (n)
      lvl(1).choices.push({
        id: 'skills',
        label: `${n === 1 ? 'A skill' : `${n} skills`}`,
        kind: 'skill',
        count: n,
        ...(file.skills.from === 'any' ? {} : { from: skills(file.skills.from, 'skills.from') }),
      });
  }
  const items = (v: unknown, path: string): ItemGrant[] =>
    !Array.isArray(v)
      ? (bad(path, 'a list of item ids'), [])
      : v.flatMap((x, i) => {
          const id = typeof x === 'string' ? x : isObj(x) ? String(x.id) : '';
          if (!itemIds.has(id)) {
            bad(`${path}[${i}]`, `Graywatch has no item "${id}"`);
            return [];
          }
          const qty = isObj(x) && x.qty !== undefined ? num(x.qty, `${path}[${i}].qty`, 1, 99) : undefined;
          return [{ id, ...(qty && qty > 1 ? { qty } : {}) }];
        });
  if (file.equipment !== undefined) {
    if (!Array.isArray(file.equipment)) bad('equipment', 'a list');
    else
      file.equipment.forEach((e, i) => {
        const p = `equipment[${i}]`;
        if (!isObj(e)) return bad(p, 'an object');
        if (e.items !== undefined) merge(lvl(1).grants, { items: items(e.items, `${p}.items`) });
        if (e.choose !== undefined) {
          if (!Array.isArray(e.choose) || e.choose.length < 2) return bad(`${p}.choose`, 'two or more options');
          lvl(1).choices.push({
            id: `equip-${i + 1}`,
            label: 'Equipment',
            kind: 'option',
            count: 1,
            options: e.choose.map((o, j) => {
              const q = `${p}.choose[${j}]`;
              const oo = isObj(o) ? o : (bad(q, 'an object'), {} as Json);
              const pick =
                oo.pick === undefined
                  ? null
                  : ['weapons:simple', 'weapons:simple-melee', 'weapons:martial', 'weapons:martial-melee'].includes(String(oo.pick))
                    ? String(oo.pick)
                    : (bad(`${q}.pick`, 'weapons:simple, weapons:simple-melee, weapons:martial or weapons:martial-melee'), null);
              return {
                id: `o${j + 1}`,
                label: typeof oo.name === 'string' ? oo.name.slice(0, 60) : `Option ${j + 1}`,
                ...(oo.items !== undefined ? { grants: { items: items(oo.items, `${q}.items`) } } : {}),
                ...(pick ? { choices: [{ id: 'weapon', label: 'Weapon', kind: 'weapon' as const, count: 1, from: pick }] } : {}),
              };
            }),
          });
        }
      });
  }

  /* Levels. */
  if (!isObj(file.levels)) bad('levels', 'a table of level to features: { "1": [ … ] }');
  else
    for (const [k, v] of Object.entries(file.levels)) {
      const lv = Number(k);
      if (!Number.isInteger(lv) || lv < 1 || lv > MAX_LEVEL) bad(`levels.${k}`, `a level from 1 to ${MAX_LEVEL}`);
      else levelFeatures(v, `levels.${k}`, lv);
    }
  const asiLevels = file.asiLevels === undefined ? [4, 8, 12, 16, 19] : list<string>(file.asiLevels, 'asiLevels', () => true, 'a level').map(Number);
  for (const lv of asiLevels)
    if (Number.isInteger(lv) && lv >= 1 && lv <= MAX_LEVEL)
      lvl(lv).choices.push({ id: 'asi', label: 'Ability score improvement or a feat', kind: 'asi', count: 1 });
    else bad('asiLevels', `levels from 1 to ${MAX_LEVEL}`);

  /* Spellcasting. */
  const casting = (v: unknown, path: string, forClass: boolean): ClassCasting | undefined => {
    if (!isObj(v)) {
      bad(path, 'an object');
      return undefined;
    }
    const ab = ability(v.ability, `${path}.ability`) ?? 'int';
    const prog = v.progression;
    let slots: number[][];
    let progression: Progression | 'slots' = 'full';
    if (prog === 'full' || prog === 'half' || prog === 'half-up' || prog === 'third' || prog === 'pact') slots = slotTable((progression = prog));
    else if (prog === 'slots') {
      progression = 'slots';
      slots = [];
      if (!isObj(v.slots)) bad(`${path}.slots`, 'a table of class level to slots: { "1": [2], "3": [4, 2] }');
      else {
        for (let lv = 1; lv <= MAX_LEVEL; lv++) {
          const row = v.slots[String(lv)];
          if (row === undefined) slots.push([...(slots[lv - 2] ?? [])]);
          else if (Array.isArray(row) && row.length <= 9 && row.every((n) => Number.isInteger(n) && n >= 0 && n <= 9)) slots.push(row as number[]);
          else bad(`${path}.slots.${lv}`, 'a list of slots per spell level: [4, 3, 2]');
        }
      }
    } else {
      bad(`${path}.progression`, 'full, half, half-up, third, pact or slots');
      slots = slotTable('full');
    }
    const prepares =
      v.prepares === 'list' || v.prepares === 'known' || v.prepares === 'spellbook'
        ? v.prepares
        : (bad(`${path}.prepares`, 'list, known or spellbook'), 'list');
    const listName =
      v.list === undefined
        ? classId
        : BUILTIN_LISTS.includes(String(v.list))
          ? String(v.list)
          : (bad(`${path}.list`, `one of ${BUILTIN_LISTS.join(', ')}, or left out`), classId);
    const own = [
      ...list<string>(v.spells, `${path}.spells`, (s) => spellLevel.has(s), 'a spell Graywatch has'),
      ...list<string>(v.addSpells, `${path}.addSpells`, (s) => spellLevel.has(s), 'a spell Graywatch has'),
    ];
    if (listName === classId && !own.length && forClass) bad(`${path}.spells`, 'a list of spells, or a built-in "list"');
    const mc = v.multiclass ?? (progression === 'slots' || progression === 'pact' ? 'none' : progression);
    if (!['full', 'half', 'half-up', 'third', 'none'].includes(String(mc))) bad(`${path}.multiclass`, 'full, half, half-up, third or none');
    return {
      ability: ab,
      list: listName,
      slots,
      prepares,
      ...(progression === 'half' || progression === 'third' ? { halfLevel: true } : {}),
      ...(progression === 'half-up' ? { halfLevel: true, roundUp: true } : {}),
      ...(progression === 'pact' ? { pact: true } : {}),
      ...(own.length ? { spells: own } : {}),
      multiclassAs: mc as ClassCasting['multiclassAs'],
    };
  };
  /** Cantrips and spells known by level, as picks; always-prepared spells as grants. */
  const castingPicks = (v: Json, path: string, cc: ClassCasting, sub?: string) => {
    const at$ = (k: number) => (sub ? bySub(k, sub) : lvl(k));
    const maxAt = (k: number) => {
      const row = cc.pact ? cc.slots[k - 1] : cc.slots[k - 1];
      return row ? row.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0) : 0;
    };
    const ids = (lo: number, hi: number) =>
      cc.list === classId
        ? (cc.spells ?? []).filter((s) => (spellLevel.get(s) ?? 99) >= lo && (spellLevel.get(s) ?? 99) <= hi)
        : `spells:${cc.list}:${lo}-${hi}`;
    if (v.cantrips !== undefined) {
      let had = 0;
      for (const [k, n] of [...levelTable(v.cantrips, `${path}.cantrips`, 0, 10)].sort((a, b) => a[0] - b[0])) {
        if (n > had)
          at$(k).choices!.push({
            id: `cantrips-${k}`,
            label: n - had === 1 ? 'A cantrip' : `${n - had} cantrips`,
            kind: 'cantrip',
            count: n - had,
            from: ids(0, 0),
          });
        had = Math.max(had, n);
      }
    }
    if (cc.prepares === 'known' || cc.prepares === 'spellbook') {
      if (v.known === undefined) bad(`${path}.known`, `spells ${cc.prepares === 'known' ? 'known' : 'added to the spellbook'} by level: { "1": 2, "2": 3 }`);
      else {
        let had = 0;
        for (const [k, n] of [...levelTable(v.known, `${path}.known`, 0, 30)].sort((a, b) => a[0] - b[0])) {
          if (n > had)
            at$(k).choices!.push({
              id: `spells-${k}`,
              label: n - had === 1 ? 'A new spell' : `${n - had} new spells`,
              kind: 'spell',
              count: n - had,
              from: ids(1, Math.max(1, maxAt(k))),
            });
          had = Math.max(had, n);
        }
      }
    }
    if (v.alwaysPrepared !== undefined) {
      if (!isObj(v.alwaysPrepared)) bad(`${path}.alwaysPrepared`, '{ "3": [spell ids] }');
      else
        for (const [k, sp] of Object.entries(v.alwaysPrepared)) {
          const lv = Number(k);
          if (!Number.isInteger(lv) || lv < 1 || lv > MAX_LEVEL) bad(`${path}.alwaysPrepared.${k}`, 'a level');
          else merge(at$(lv).grants!, { spells: list<string>(sp, `${path}.alwaysPrepared.${k}`, (s) => spellLevel.has(s), 'a spell Graywatch has') });
        }
    }
  };
  if (file.spellcasting !== undefined) {
    const cc = casting(file.spellcasting, 'spellcasting', true);
    if (cc) {
      def.spellcasting = cc;
      castingPicks(file.spellcasting as Json, 'spellcasting', cc);
    }
  }

  /* Multiclassing. */
  if (isObj(file.multiclass)) {
    const m = file.multiclass;
    const req: Partial<Record<Ability, number>> = {};
    if (!isObj(m.requires)) bad('multiclass.requires', '{ "str": 13 }');
    else
      for (const [a, n] of Object.entries(m.requires))
        if (ability(a, `multiclass.requires.${a}`)) req[a as Ability] = num(n, `multiclass.requires.${a}`, 1, 20) ?? 13;
    const sk = isObj(m.skills) ? m.skills : null;
    def.multiclass = {
      requires: req,
      ...(m.requiresAny === true ? { requiresAny: true } : {}),
      grants: {
        armorProf: armorProfs(m.armor, 'multiclass.armor'),
        weaponProf: weaponProfs(m.weapons, 'multiclass.weapons'),
        tools: tools(m.tools, 'multiclass.tools'),
      },
      ...(sk
        ? {
            choices: [
              {
                id: 'skill',
                label: 'A skill',
                kind: 'skill' as const,
                count: num(sk.count, 'multiclass.skills.count', 1, 3) ?? 1,
                from: skills(sk.from, 'multiclass.skills.from'),
              },
            ],
          }
        : {}),
    };
  } else if (file.multiclass !== undefined) bad('multiclass', 'an object');

  /* Subclasses: one pick at their level; what each gives later, by level. */
  if (file.subclass !== undefined) {
    const s = isObj(file.subclass) ? file.subclass : (bad('subclass', 'an object'), null);
    if (s) {
      const at$ = num(s.level, 'subclass.level', 1, MAX_LEVEL) ?? 3;
      const label = typeof s.label === 'string' && s.label.trim() ? s.label.trim().slice(0, 40) : 'Subclass';
      const options: OptionDef[] = [];
      if (!Array.isArray(s.options) || !s.options.length) bad('subclass.options', 'one or more subclasses');
      else
        s.options.forEach((o, i) => {
          const p = `subclass.options[${i}]`;
          if (!isObj(o)) return bad(p, 'an object');
          const sid = typeof o.id === 'string' && ID.test(o.id) ? o.id : (bad(`${p}.id`, 'lower case and hyphens'), `sub-${i}`);
          const sname = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 60) : (bad(`${p}.name`, 'a name'), sid);
          if (!isObj(o.levels)) bad(`${p}.levels`, '{ "3": [ … ] }');
          else
            for (const [k, v] of Object.entries(o.levels)) {
              const lv = Number(k);
              if (!Number.isInteger(lv) || lv < at$ || lv > MAX_LEVEL) bad(`${p}.levels.${k}`, `a level from ${at$} to ${MAX_LEVEL}`);
              else levelFeatures(v, `${p}.levels.${k}`, lv, sid);
            }
          if (isObj(o.spellcasting)) {
            if (o.spellcasting.ability !== undefined) {
              const cc = casting(o.spellcasting, `${p}.spellcasting`, true);
              if (cc) {
                if (def.spellcasting) bad(`${p}.spellcasting`, 'the class casts already: a subclass only adds alwaysPrepared or addSpells');
                else {
                  (def.subclassCasting ??= {})[sid] = cc;
                  castingPicks(o.spellcasting, `${p}.spellcasting`, cc, sid);
                }
              }
            } else if (def.spellcasting) {
              if (o.spellcasting.addSpells !== undefined) {
                const add = list<string>(o.spellcasting.addSpells, `${p}.spellcasting.addSpells`, (x) => spellLevel.has(x), 'a spell Graywatch has');
                merge(bySub(at$, sid).grants!, { spellList: add });
              }
              castingPicks({ alwaysPrepared: o.spellcasting.alwaysPrepared }, `${p}.spellcasting`, def.spellcasting, sid);
            } else bad(`${p}.spellcasting`, 'the class does not cast spells');
          }
          /* The subclass's own level's grants go in its option; later ones stay in bySubclass. */
          const first = levels[at$]?.bySubclass?.[sid];
          options.push({
            id: sid,
            label: sname,
            ...(typeof o.summary === 'string' ? { summary: o.summary.slice(0, 200) } : {}),
            grants: first?.grants ?? {},
            ...(first?.choices?.length ? { choices: first.choices } : {}),
          });
          if (first) delete levels[at$]!.bySubclass![sid];
        });
      lvl(at$).choices.push({ id: 'subclass', label, kind: 'option', count: 1, options, subclass: true });
    }
  }

  /* Resources: a feature each, with its uses, restated where they grow; one never spent is reported. */
  for (const [id, r] of resources) {
    if (!r.spentBy.length) warn(`resources.${id}`, 'no feature spends it');
    const summary = `${r.name}: ${r.per === 'short' ? 'back after a short or long rest' : 'back after a long rest'}.${r.spentBy.length ? ` Spent by ${r.spentBy.join(', ')}.` : ''}`;
    for (const k of stepsOf(r.max, r.from))
      merge(lvl(k).grants, { features: [{ id, name: r.name, summary, automated: false, resource: true, uses: usesAt(r.max, r.per, k) }] });
  }

  if (!levels[1]) bad('levels', 'the class gives nothing at 1st level');
  for (const k of Object.keys(levels)) {
    const l = levels[k]!;
    if (l.bySubclass && !Object.keys(l.bySubclass).length) delete l.bySubclass;
  }
  if (report.problems.length) return { ok: false, report };
  return { ok: true, def, key, name, report };
}
