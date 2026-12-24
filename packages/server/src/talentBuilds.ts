/*
 * Ready characters of the talents ruleset, for the battle simulator and its
 * tests: made through the same steps a player takes (choices, points, levels).
 */

import {
  deriveSheet,
  SRD_CONTENT,
  talents,
  type Ability,
  type CharacterBuild,
  type CharacterIntent,
  type CharacterState,
  type LevelHp,
  type Rng,
} from '@graywatch/engine';
import { madeCharacter } from './arena';

export interface Plan {
  name: string;
  /** Class, third focus, race, all by short id. */
  cls: string;
  focus: talents.TreeId;
  race: string;
  /** The standard array, best first. */
  scores: Ability[];
  armour: string;
  shield?: boolean;
  weapons: [string, string];
  hand?: 'melee' | 'ranged';
  /** Talents in the order they are bought, as far as the points go. */
  wants: string[];
}

const ARRAY = [15, 14, 13, 12, 10, 8];

/** Buys talents in order: each one it can afford and reach; what it cannot yet reach waits its turn. */
export function buy(wants: readonly string[], focuses: readonly talents.TreeId[], level: number): string[] {
  let left = talents.pointsAt(level);
  const got: string[] = [];
  for (let again = true; again;) {
    again = false;
    for (const id of wants) {
      const t = talents.talent(id);
      if (!t) throw new Error(`no talent ${id}`);
      if (got.includes(id) || !talents.reachable(t, got)) continue;
      const price = talents.priceOf(t, focuses);
      /* Saves up for the next one it wants, rather than buying past it. */
      if (price > left) return got;
      got.push(id);
      left -= price;
      again = true;
      break;
    }
  }
  return got;
}

/** The first of whatever is still open: languages, skills, a background's extras. */
function filled(build: CharacterBuild): CharacterBuild {
  for (let k = 0; k < 30; k++) {
    const r = deriveSheet(build);
    const open = r.choices.find((c) => (build.choices[c.id]?.length ?? 0) < c.count);
    if (!open) {
      if (!r.complete) throw new Error(`${build.details.name}: ${[...r.errors.map((e) => e.message), ...r.pending.map((p) => p.label)].join('; ')}`);
      return build;
    }
    let picks = [...(build.choices[open.id] ?? [])];
    const wrong = r.errors.length;
    for (const o of open.options) {
      if (picks.length >= open.count) break;
      if (picks.includes(o.id)) continue;
      const next = { ...build, choices: { ...build.choices, [open.id]: [...picks, o.id] } };
      if (deriveSheet(next).errors.length <= wrong) picks = [...picks, o.id];
    }
    build = { ...build, choices: { ...build.choices, [open.id]: picks } };
  }
  throw new Error(`${build.details.name}: too many choices`);
}

/** How a plan becomes a character of this level: its build at level 1, the levels gained, and what is done after them. */
export interface TalentSteps {
  build: CharacterBuild;
  levels: { choices: Record<string, string[]>; hp: LevelHp }[];
  then: CharacterIntent[];
}

export function talentSteps(plan: Plan, level: number): TalentSteps {
  const classId = talents.talentClassId(plan.cls);
  const base = Object.fromEntries(plan.scores.map((a, k) => [a, ARRAY[k]!])) as Record<Ability, number>;
  const race = plan.race.includes(':') ? plan.race : `srd51:race:${plan.race}`;
  const build = filled({
    ruleset: 'talents',
    race,
    subrace: SRD_CONTENT.races.find((x) => x.id === race)?.subraces[0]?.id ?? null,
    classId,
    background: 'srd51:background:acolyte',
    racialBonuses: 'two-one',
    abilities: { method: 'standard-array', base },
    choices: {
      [talents.FOCUS_CHOICE]: [plan.focus],
      'class/armour': [plan.armour],
      'class/weapons': plan.weapons.map((w) => `srd51:weapon:${w}`),
      'class/shield': [plan.shield ? 'shield' : 'none'],
      'race/bonus-2': [plan.scores[0]!],
      'race/bonus-1': [plan.scores[1]!],
    },
    details: { name: plan.name },
    talents: [],
  });
  const focuses = talents.focusesOf(classId, plan.focus);
  /* Two of the same light weapon: one in each hand, as a player would ready them. */
  const pair = plan.weapons[0] === plan.weapons[1] ? plan.weapons.map((w) => `srd51:weapon:${w}`) : undefined;
  return {
    build,
    levels: Array.from({ length: level - 1 }, () => ({ choices: {}, hp: 'average' as const })),
    then: [
      { type: 'character.talents', talents: buy(plan.wants, focuses, level) },
      ...(plan.hand || pair
        ? [
            {
              type: 'character.edit' as const,
              equipped: {
                armor: plan.armour === 'none' ? null : `srd51:armor:${plan.armour}`,
                shield: !!plan.shield,
                ...(plan.hand ? { hand: plan.hand } : {}),
                ...(pair ? { weapons: pair } : {}),
              },
            },
          ]
        : []),
    ],
  };
}

export function talentCharacter(id: string, plan: Plan, level: number, rng: Rng): CharacterState {
  const { build, levels, then } = talentSteps(plan, level);
  return madeCharacter(id, build, levels, rng, then);
}
