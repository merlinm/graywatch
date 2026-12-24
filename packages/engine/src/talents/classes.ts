/*
 * The classes of the talents ruleset: three focuses (two set, one picked),
 * saves and skills. Working suggestions, not agreed yet.
 */

import type { ChoiceDef, ClassDef, ClassLevelDef, Content, OptionDef, RaceDef } from '../character';
import type { Ability } from '../types';
import { TREES, tree } from './data';
import { ARMOUR, MAX_LEVEL, SHIELD, WEAPON_TREE } from './numbers';
import type { TreeId } from './types';

const CLASS_ROWS: { id: string; name: string; summary: string; focus: [TreeId, TreeId]; saves: [Ability, Ability]; skills: string[] }[] = [
  {
    id: 'warden',
    name: 'Warden',
    summary: 'Stands in front, in armour, and keeps others standing.',
    focus: ['grip', 'armour'],
    saves: ['str', 'con'],
    skills: ['athletics', 'insight', 'intimidation', 'medicine', 'perception', 'survival'],
  },
  {
    id: 'breaker',
    name: 'Breaker',
    summary: 'Hits hard, and takes what comes back.',
    focus: ['heavy', 'endurance'],
    saves: ['str', 'con'],
    skills: ['acrobatics', 'animal-handling', 'athletics', 'intimidation', 'perception', 'survival'],
  },
  {
    id: 'duelist',
    name: 'Duelist',
    summary: 'Quick feet and a quick blade.',
    focus: ['swords', 'motion'],
    saves: ['dex', 'int'],
    skills: ['acrobatics', 'athletics', 'deception', 'insight', 'performance', 'persuasion', 'sleight-of-hand'],
  },
  {
    id: 'captain',
    name: 'Captain',
    summary: 'A long weapon and a loud voice: the line holds around them.',
    focus: ['polearms', 'command'],
    saves: ['str', 'cha'],
    skills: ['athletics', 'history', 'insight', 'intimidation', 'perception', 'persuasion'],
  },
  {
    id: 'stalker',
    name: 'Stalker',
    summary: 'Unseen, far away, and patient.',
    focus: ['ranged', 'shadow'],
    saves: ['dex', 'wis'],
    skills: ['animal-handling', 'investigation', 'nature', 'perception', 'stealth', 'survival'],
  },
  {
    id: 'trickster',
    name: 'Trickster',
    summary: 'Never where you strike, nor who you think.',
    focus: ['shadow', 'veiling'],
    saves: ['dex', 'cha'],
    skills: ['acrobatics', 'deception', 'insight', 'performance', 'sleight-of-hand', 'stealth'],
  },
  {
    id: 'tinker',
    name: 'Tinker',
    summary: 'Builds the answer, and stands behind it.',
    focus: ['artifice', 'warding'],
    saves: ['int', 'con'],
    skills: ['arcana', 'history', 'investigation', 'medicine', 'perception', 'sleight-of-hand'],
  },
  {
    id: 'mender',
    name: 'Mender',
    summary: 'Keeps the others alive, and going.',
    focus: ['mending', 'command'],
    saves: ['wis', 'cha'],
    skills: ['history', 'insight', 'medicine', 'nature', 'persuasion', 'religion'],
  },
  {
    id: 'elementalist',
    name: 'Elementalist',
    summary: 'Fire, frost and storm, and a ward against their own.',
    focus: ['elements', 'warding'],
    saves: ['int', 'wis'],
    skills: ['arcana', 'history', 'insight', 'investigation', 'nature', 'religion'],
  },
  {
    id: 'caller',
    name: 'Caller',
    summary: 'Never fights alone: something always answers.',
    focus: ['calling', 'endurance'],
    saves: ['wis', 'con'],
    skills: ['animal-handling', 'medicine', 'nature', 'perception', 'religion', 'survival'],
  },
  {
    id: 'spellguard',
    name: 'Spellguard',
    summary: 'Magic from inside a suit of armour.',
    focus: ['elements', 'armour'],
    saves: ['int', 'con'],
    skills: ['arcana', 'athletics', 'history', 'intimidation', 'investigation', 'perception'],
  },
  {
    id: 'enchanter',
    name: 'Enchanter',
    summary: 'Turns heads, and calls what does not mind being called.',
    focus: ['veiling', 'calling'],
    saves: ['cha', 'wis'],
    skills: ['arcana', 'deception', 'insight', 'performance', 'persuasion', 'religion'],
  },
];

export const talentClassId = (name: string) => `talents:class:${name}`;
export const FIXED_FOCUS: Record<string, [TreeId, TreeId]> = Object.fromEntries(CLASS_ROWS.map((r) => [talentClassId(r.id), r.focus]));
export const CLASS_SUMMARY: Record<string, string> = Object.fromEntries(CLASS_ROWS.map((r) => [talentClassId(r.id), r.summary]));
/** Where the third focus is picked. */
export const FOCUS_CHOICE = 'class/focus';

const worn = (id: string) => {
  const a = ARMOUR[id];
  return a
    ? `Stops ${a.dice} of each hit; Burden ${a.burden}; ${a.weight}${a.metal ? ', metal' : ''}${a.noisy ? ', noisy' : ''}.`
    : `+${SHIELD.ac} AC; Burden ${SHIELD.burden}; a hand taken.`;
};
const armour = (id: string, label: string): OptionDef => ({ id, label, summary: worn(id), grants: { items: [{ id: `srd51:armor:${id}` }] } });

/** Every class starts with the same choice of gear. */
const GEAR: ChoiceDef[] = [
  {
    id: 'armour',
    label: 'Armour',
    kind: 'option',
    count: 1,
    options: [
      { id: 'none', label: 'No armour', summary: 'Nothing to carry, nothing to stop a blow.' },
      armour('leather', 'Leather'),
      armour('padded', 'Padded'),
      armour('studded-leather', 'Studded leather'),
      armour('chain-shirt', 'Chain shirt'),
      armour('hide', 'Hide'),
      armour('breastplate', 'Breastplate'),
      armour('scale-mail', 'Scale mail'),
      armour('half-plate', 'Half plate'),
      armour('ring-mail', 'Ring mail'),
      armour('splint', 'Splint'),
      armour('chain-mail', 'Chain mail'),
      armour('plate', 'Plate'),
    ],
  },
  { id: 'weapons', label: 'Two weapons', kind: 'weapon', count: 2, from: Object.keys(WEAPON_TREE).map((id) => `srd51:weapon:${id}`), allowDuplicates: true },
  {
    id: 'shield',
    label: 'Shield',
    kind: 'option',
    count: 1,
    options: [{ id: 'none', label: 'No shield', summary: 'Keeps the hand free.' }, armour('shield', 'A shield')],
  },
];

export const TALENT_CLASSES: ClassDef[] = CLASS_ROWS.map((r) => {
  const first: ClassLevelDef = {
    grants: { features: [] },
    choices: [
      { id: 'skills', label: 'Three skills', kind: 'skill', count: 3, from: r.skills },
      {
        id: 'focus',
        label: 'Third focus',
        kind: 'option',
        count: 1,
        options: TREES.filter((t) => !r.focus.includes(t.id)).map((t) => ({ id: t.id, label: t.name, summary: t.about })),
      },
      ...GEAR,
    ],
  };
  const levels: ClassDef['levels'] = { '1': first };
  for (let n = 2; n <= MAX_LEVEL; n += 1) levels[String(n)] = { grants: { features: [] }, choices: [] };
  return {
    id: talentClassId(r.id),
    name: r.name,
    hitDie: 8,
    saveProfs: r.saves,
    armorProf: ['light', 'medium', 'heavy', 'shield'],
    weaponProf: ['simple', 'martial'],
    tools: [],
    levels,
  };
});

export const focusesOf = (classId: string | null, picked: string | undefined): TreeId[] => [
  ...(FIXED_FOCUS[classId ?? ''] ?? []),
  ...(picked && tree(picked) ? [picked as TreeId] : []),
];

/**
 * A race as this ruleset has it: its scores, senses, skills and passive
 * traits. What fights by 5e's numbers is left out for now: natural weapons,
 * cantrips, resistances, armour of its own, and anything with uses.
 */
function plainRace(r: RaceDef): RaceDef {
  const plain = <G extends RaceDef['grants']>(g: G): G => {
    const { resist: _r, hpPerLevel: _h, cantrips: _c, castingAbility: _a, features, ...rest } = g;
    return {
      ...rest,
      features: (features ?? []).filter(
        (f) => !f.uses && !f.data?.natural && !f.data?.acFormula && !f.data?.acBonus && !f.data?.weapon && !f.data?.packTactics && !f.data?.action,
      ),
    } as unknown as G;
  };
  const picks = (cs: ChoiceDef[]) =>
    cs
      .filter((c) => c.kind !== 'cantrip')
      .map((c) => (c.options ? { ...c, options: c.options.map((o) => (o.grants ? { ...o, grants: plain(o.grants) } : o)) } : c));
  return {
    ...r,
    grants: plain(r.grants),
    choices: picks(r.choices),
    subraces: r.subraces.map((x) => ({ ...x, grants: plain(x.grants), ...(x.choices ? { choices: picks(x.choices) } : {}) })),
  };
}

let made: { from: Content; to: Content } | null = null;
/** The content this ruleset's characters are built from: its own classes, races without 5e's combat traits, and no feats. */
export function talentContent(base: Content): Content {
  if (made?.from !== base) made = { from: base, to: { ...base, races: base.races.map(plainRace), classes: TALENT_CLASSES, feats: [] } };
  return made.to;
}
