/*
 * A character sheet by the talents ruleset. The 5e builder works out what the
 * two share (scores, saves, skills, gear, what is in the hands); this puts in
 * its own hit points, defence, attacks and talents. The sheet keeps one shape.
 */

import { SRD_CONTENT, type CharacterBuild, type CharacterSheet, type DeriveOptions, type DeriveResult, type SheetFeature } from '../character';
import { FOCUS_CHOICE, focusesOf, talentContent } from './classes';
import { isMagic, pointsAt, priceOf, standing, stepDice, talent, talentKey, talentProblems } from './data';
import {
  ARMOUR,
  BASE_AC,
  DEFAULT_RACE_HP,
  HP_PER_CON,
  HP_PER_LEVEL,
  PENALTY_PER_5FT,
  RACE_HP,
  RECOVERIES,
  SAVE_BASE,
  SHIELD,
  TIER_STEPS,
  TRAINING,
  WEAPON_TREE,
} from './numbers';
import type { Grip, TalentStats, TreeId } from './types';
import { TALENT_USES } from './uses';

const nameOf = (id: string) => id.split('#')[0]!.split(':').pop()!;
/** The tree a weapon is used with; null: none (fists, things picked up). */
export const treeOfWeapon = (id: string): TreeId | null => WEAPON_TREE[nameOf(id)] ?? null;

/** How hard a talent of this tree is to save against. */
export const saveDifficulty = (tree: TreeId, mod: number, mastery: TalentStats['mastery'], penalty: number) =>
  SAVE_BASE + mod + (mastery[tree] ?? 0) - (isMagic(tree) ? penalty : 0);

export function deriveTalentSheet(
  build: CharacterBuild,
  opts: DeriveOptions,
  derive: (build: CharacterBuild, opts: DeriveOptions) => DeriveResult,
): DeriveResult {
  const content = talentContent(opts.content ?? SRD_CONTENT);
  const { ruleset: _r, talents: _t, classes: _c, freeFeats: _f, prepared: _p, ...plain } = build;
  const r = derive(plain, { ...opts, content });
  const base = r.sheet;
  const taken = build.talents ?? [];
  const has = (id: string) => taken.includes(id);
  const focuses = focusesOf(build.classId, build.choices[FOCUS_CHOICE]?.[0]);
  const { mastery, ranks } = standing(taken);
  const { mods, level } = base;

  /* Armour, and what it weighs on its wearer. */
  const wornDef = base.armorWorn ? content.armor.find((x) => x.id === base.armorWorn) : undefined;
  const piece = base.armorWorn ? ARMOUR[nameOf(base.armorWorn)] : undefined;
  const burden = (piece?.burden ?? 0) + (base.shield ? SHIELD.burden : 0);
  const training = Object.entries(TRAINING).reduce((n, [id, by]) => n + (has(id) ? by : 0), 0);
  /* Carrying nothing weighs on no one, however weak. */
  const penalty = burden ? Math.max(0, burden - mods.str - training) : 0;
  const slowFt = 5 * Math.floor(penalty / PENALTY_PER_5FT);

  /* What the hands hold. */
  const wielded = base.attacks.filter((a) => a.source !== 'basic');
  const w = base.wield;
  const pair = !!base.traits?.offHand;
  const twoHanded = wielded.some(
    (a) => a.kind === 'melee' && (a.id.endsWith('-2h') || content.weapons.find((x) => x.id === a.source.split('#')[0])?.properties.includes('two-handed')),
  );
  const grip: Grip = base.shield ? 'shield' : pair ? 'two' : twoHanded ? 'both' : w?.hand === 'ranged' ? 'none' : 'empty';
  const master = has('grip/master-stance');

  /* Defence: 10 + DEX less the penalty, however low that goes; then the shield, and talents. */
  const parts: string[] = [`10 + Dex ${mods.dex}`];
  let ac = BASE_AC + mods.dex;
  if (penalty) {
    ac -= penalty;
    parts.push(`Burden -${penalty}`);
  }
  const more = (n: number, why: string) => {
    ac += n;
    parts.push(`${why} ${n}`);
  };
  if (base.shield) more(SHIELD.ac, 'shield');
  if (base.shield && has('grip/shield-training')) more(1, 'Shield Training');
  if (grip === 'empty' && master) more(2, 'Master Stance');
  const light = !piece || piece.weight === 'light';
  if (light && has('motion/evasive')) more(2, 'Evasive');
  if (light && has('motion/evasive') && has('motion/never-still')) more(2, 'Never Still');

  /* Attacks: the stat and the weapon tree's Mastery to hit; its die up the ladder by tier. */
  const flat = grip === 'both' ? (master ? 2 : has('grip/firm-grip') ? 1 : 0) : 0;
  const attacks = base.attacks.map((a) => {
    const tree = treeOfWeapon(a.source);
    const tier = tree ? (mastery[tree] ?? 0) : 0;
    const known = a.notProficient ? 0 : base.profBonus;
    const { notProficient: _n, monk: _m, heavy: _h, conditional: _c2, critExtraDice: _x, rerollBelow: _rr, doubleLoad: _d, ...rest } = a;
    const thrown = a.id.endsWith('-thrown') && grip === 'empty' && has('grip/light-hand') ? 2 : 0;
    const own = a.damage[0]!;
    return {
      ...rest,
      toHit: a.toHit - known + tier + thrown,
      damage: [{ ...own, dice: stepDice(own.dice, TIER_STEPS[tier]!), bonus: own.bonus + (a.kind === 'melee' ? flat : 0) }],
      talent: { tree, own: own.dice },
    };
  });

  const {
    offHand,
    saveAdvantage,
    saveBonus,
    darkvision: _dv,
    ...others
  } = (base.traits ?? {}) as NonNullable<CharacterSheet['traits']> & Record<string, unknown>;

  const traits = {
    ...(saveAdvantage ? { saveAdvantage } : {}),
    ...(saveBonus ? { saveBonus } : {}),
    ...(offHand ? { offHand: { attackId: offHand.attackId, ...(has('grip/light-hand') ? { fullDamage: true } : {}) } } : {}),
    ...(base.traits?.lucky ? { lucky: true as const } : {}),
  } as NonNullable<CharacterSheet['traits']>;

  const stats: TalentStats = {
    taken: [...taken],
    points: { all: pointsAt(level), spent: taken.reduce((n, id) => n + (talent(id) ? priceOf(talent(id)!, focuses) : 0), 0) },
    focuses,
    mastery,
    ranks,
    burden,
    penalty,
    slowFt,
    armour: piece
      ? {
          name: content.armor.find((x) => nameOf(x.id) === nameOf(base.armorWorn!))?.name ?? 'Armour',
          dice: piece.dice,
          weight: piece.weight,
          metal: piece.metal,
          /* Mithral makes no noise. */
          noisy: piece.noisy && wornDef?.stealthDisadvantage !== false,
        }
      : null,
    grip,
    wields: [...new Set(wielded.map((a) => treeOfWeapon(a.source)).filter((t): t is TreeId => !!t))],
    stealth: (base.skills.stealth?.bonus ?? mods.dex) - penalty,
    perception: base.passivePerception,
    recoveries: RECOVERIES,
  };

  const features: SheetFeature[] = [
    ...base.features,
    {
      id: 'talent:recovery',
      name: 'Recoveries',
      summary: 'On a short rest, a Recovery gives back a quarter of your hit points, or treats a wound.',
      automated: true,
      source: 'talents',
      uses: { max: RECOVERIES, per: 'long' as const },
    },
    ...taken.flatMap((id) => {
      const t = talent(id);
      if (!t) return [];
      const f: SheetFeature = {
        id: talentKey(id),
        name: t.name,
        summary: `${t.text}${t.link ? ` With ${t.link.ranks} in ${t.link.tree}: ${t.link.text}` : ''}`,
        automated: !!TALENT_USES[id],
        source: 'talents',
        ...(t.kind === 'activated' || t.kind === 'long' ? { uses: { max: 1, per: t.kind === 'long' ? ('long' as const) : ('short' as const) } } : {}),
      };
      return [f];
    }),
  ];

  /* 5e takes 10 ft off for heavy armour without the Strength for it; here the penalty says what is lost. */
  const given = wornDef && wornDef.strength > base.abilities.str && !base.features.some((f) => f.id === 'dwarf-speed') ? 10 : 0;
  const skills = { ...base.skills };
  if (skills.stealth && penalty) skills.stealth = { ...skills.stealth, bonus: skills.stealth.bonus - penalty };
  const { traits: _old, armorAlerts: _alerts, hitDice: _hd, casting: _cast, castings: _casts, ...sheet } = base;
  const errors = [...r.errors, ...talentProblems(taken, focuses, level).map((message) => ({ path: 'talents', message }))];
  return {
    ...r,
    errors,
    complete: r.pending.length === 0 && errors.length === 0,
    sheet: {
      ...sheet,
      speedFt: Math.max(5, base.speedFt + given - slowFt),
      skills,
      hitDie: 0,
      maxHp: Math.max(1, (RACE_HP[build.race ?? ''] ?? DEFAULT_RACE_HP) + HP_PER_CON * mods.con + HP_PER_LEVEL * (level - 1)),
      attacksPerAction: 1,
      ac: { value: ac, breakdown: parts.join(' + ').replace('+ Burden -', '- Burden ') },
      resist: [],
      cantrips: [],
      spellcasting: null,
      ...(Object.keys(traits).length ? { traits } : {}),
      attacks,
      features,
      talents: stats,
    },
  };
}
