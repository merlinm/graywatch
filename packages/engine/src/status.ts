/*
 * What is going on with a creature, as people read it: one entry per
 * condition, lasting effect and concentration, with what it does, who caused
 * it, how long it has left and who may end it. The map's token badges, the
 * scene sheet, the encounter list and the character sheet all read this, so
 * they agree.
 */

import type { Condition, Creature, CreatureEffect, CreatureRef, CreatureTraits, EffectMods, Help, Vitals } from './types';
import type { TalentCondition, TalentMods } from './talents/types';

/** The badge an entry wears: a condition's own, or one for a kind of effect. */
export type StatusIcon =
  Condition | 'concentration' | 'haste' | 'lethargic' | 'outlined' | 'weakened' | 'ward' | 'boon' | 'bane' | 'tally' | 'ringing' | 'lantern' | 'drawn';

export interface StatusEntry {
  /** Unique in the list. */
  key: string;
  kind: 'condition' | 'effect' | 'concentration';
  icon: StatusIcon;
  /** "Prone", "Bless", "Concentrating on Hold Person". */
  label: string;
  /** What it does, in a line. */
  detail: string;
  /** Harmful to the creature: drawn in warning colours. */
  bad: boolean;
  /** Who cast it, for an effect. */
  source: CreatureRef | null;
  /** How long it has left: "7 rounds", "9 min", "until the end of its next turn"; null when until ended. */
  left: string | null;
  /** The effect to end (`effect.end`): an effect, or the one concentration holds. */
  effectId: string | null;
  /** Not doing anything just now (a guard out of reach): its badge is drawn faint. */
  dim?: boolean;
  /** For concentration: whom it holds. */
  holds?: CreatureRef[];
}

/** What each condition does, in our own words. */
export const CONDITION_TEXT: Record<Condition, string> = {
  blinded: "Can't see: fails checks that need sight; its attacks have disadvantage, attacks against it advantage.",
  charmed: "Can't attack the charmer or harm it with magic; the charmer has advantage on social checks against it.",
  deafened: "Can't hear: fails checks that need hearing.",
  frightened: "Disadvantage on checks and attacks while it can see the source of its fear; can't move closer to it.",
  grappled: 'Speed 0 while held.',
  incapacitated: 'No actions or reactions.',
  invisible: "Can't be seen without magic: its attacks have advantage, attacks against it disadvantage.",
  paralyzed: "Incapacitated, can't move or speak; fails Strength and Dexterity saves; hits from within 5 ft are critical.",
  petrified: 'Turned to stone: incapacitated, resists all damage, immune to poison and disease.',
  poisoned: 'Disadvantage on attack rolls and ability checks.',
  prone: 'Crawls or stands up (half its speed); attacks from within 5 ft have advantage, from further away disadvantage.',
  restrained: 'Speed 0; its attacks and Dexterity saves have disadvantage, attacks against it advantage.',
  stunned: "Incapacitated, can't move, speaks falteringly; fails Strength and Dexterity saves; attacks against it have advantage.",
  unconscious: 'Out cold: drops what it holds and falls prone; fails Strength and Dexterity saves; hits from within 5 ft are critical.',
};

/** What the talents ruleset's own conditions do. */
const TALENT_TEXT: Record<TalentCondition, string> = {
  burning: 'takes 1d4 fire damage at the start of its turn',
  bleeding: 'takes 1d4 damage at the end of any turn in which it moves or attacks',
  chilled: '5 ft slower',
  poisoned: '−1 to its d20 rolls for each dose',
  hexed: '−2 to its spell rolls',
  exposed: "can't hide or be healed",
  jolted: 'may move or act on its next turn, not both',
  taunted: '−2 to hit anyone but the one who taunted it',
  dazed: 'attacks against it have +2 to hit; no reactions',
  wound: '−1 to all its d20 rolls; a Recovery treats it',
};

/** What a talent's effect does to the numbers, in a line. */
function talentText(m: TalentMods): string[] {
  const out: string[] = [];
  const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
  const steps = (n: number) => `${n < 0 ? 'down' : 'up'} ${Math.abs(n)} step${Math.abs(n) === 1 ? '' : 's'}`;
  if (m.condition) out.push(TALENT_TEXT[m.condition] + ((m.doses ?? 1) > 1 ? ` (${m.doses} doses)` : ''));
  if (m.note) out.push(m.note);
  if (m.condition) return out;
  if (m.toHit) out.push(`${signed(m.toHit)} to its attack rolls${m.vs ? ' against the one it comes from' : ''}`);
  if (m.hitMe) out.push(`${signed(m.hitMe)} to attack rolls against it${m.others ? ", but not its maker's" : ''}`);
  if (m.saves) out.push(`${signed(m.saves)} to saves`);
  if (m.blow) out.push(`the next hit on it is down ${m.blow.steps} steps, or ${m.blow.both} if swung with both hands`);
  if (m.less) out.push(`hits on it do ${m.less} less`);
  if (m.armour) out.push(`its armour is ${steps(m.armour)}`);
  if (m.twice) out.push('its armour is rolled twice, the better roll kept');
  if (m.plus) out.push(`its armour stops ${m.plus} more`);
  if (m.air) out.push(`stops ${m.air} of each hit, as armour`);
  if (m.step) out.push(`its damage is ${steps(m.step)}`);
  if (m.more) out.push(`its hits do ${Math.abs(m.more)} ${m.more < 0 ? 'less' : 'more'}`);
  if (m.hurt) out.push(`hits on it do ${m.hurt} more`);
  if (m.spellStep) out.push(`its spells are ${steps(m.spellStep)}`);
  if (m.tag) out.push(`its weapon carries ${m.tag}`);
  if (m.leash === 'stay') out.push("can't move away from the one it comes from");
  else if (m.leash) out.push(`can't come ${m.leash === 'apart' ? 'next to' : 'closer to'} ${m.leash === 'anyone' ? 'any foe' : 'the one it comes from'}`);
  if (m.floor) out.push("can't drop below 1 hit point");
  if (m.wasted) out.push('its next attack misses');
  if (m.decoy) out.push(`attackers must make a DC ${m.decoy} save or strike a decoy`);
  if (m.eye) out.push(`foes starting their turn next to it must make a DC ${m.eye} save or be chilled${m.eyeDice ? `, and take ${m.eyeDice}` : ''}`);
  if (m.reach) out.push(`its reach is ${m.reach} ft longer`);
  if (m.hedge) out.push('foes in its reach move at half speed');
  if (m.unshielded) out.push('its shield is no use');
  if (m.nimble) out.push('its armour does not slow it');
  if (m.ease) out.push('its armour hampers its spells less');
  if (m.aura) out.push(`${signed(m.aura.hitMe)} to attack rolls against its allies within ${m.aura.ft} ft`);
  if (m.edge) out.push('foes its allies hit may be pushed 5 ft');
  if (m.short) out.push("can't see past 5 ft");
  if (m.retry) out.push(`a ${m.retry.ability.toUpperCase()} save (DC ${m.retry.dc}) ends it`);
  if (m.once && out.length) out.push('spent by the first roll or hit it counts for');
  return out;
}

/** Conditions no one minds having. */
const GOOD_CONDITIONS: readonly Condition[] = ['invisible'];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What an effect does to the numbers, in a line. */
function modsText(m: EffectMods): string[] {
  const out: string[] = [];
  const dice = (d: string) => (d.startsWith('-') ? `−${d.slice(1)}` : `+${d}`);
  if (m.attackDice && m.attackDice === m.saveDice) out.push(`${dice(m.attackDice)} to attacks and saves`);
  else {
    if (m.attackDice) out.push(`${dice(m.attackDice)} to attacks`);
    if (m.saveDice) out.push(`${dice(m.saveDice)} to saves`);
  }
  if (m.acBase) out.push(`AC ${m.acBase} + Dex without armor`);
  if (m.acBonus) out.push(`${m.acBonus > 0 ? '+' : '−'}${Math.abs(m.acBonus)} AC`);
  if (m.speedTimes && m.speedTimes !== 1) out.push(m.speedTimes > 1 ? `speed ×${m.speedTimes}` : 'speed halved');
  if (m.saveAdvantage?.length) out.push(`advantage on ${m.saveAdvantage.map((a) => a.toUpperCase()).join(', ')} saves`);
  if (m.hasted) out.push('an extra action: Dash, Disengage or one weapon attack');
  if (m.outlined) out.push('attacks against it have advantage; it cannot hide');
  if (m.smite) out.push(`next weapon hit: +${m.smite} radiant`);
  if (m.glowing) out.push('sheds light; invisibility does not hide it');
  if (m.resize === 'enlarge') out.push('twice the size; advantage on Strength checks and saves; weapon hits +1d4');
  if (m.resize === 'reduce') out.push('half the size; disadvantage on Strength checks and saves; weapon hits −1d4');
  if (m.heroism) out.push(`can't be frightened; ${m.heroism} temporary HP each turn`);
  if (m.guided) out.push('the next attack against it has advantage');
  if (m.edge) out.push('advantage on its next attack roll');
  if (m.ward) out.push('the next attack against it has disadvantage');
  if (m.climbing) out.push('climbs walls and ledges at its walking speed');
  if (m.slowed) out.push('−2 to attacks and Dexterity saves; no reactions');
  if (m.stifled) out.push('no reactions');
  if (m.weave) out.push(`the staff gains ${m.weave} Charge each turn`);
  if (m.weakened) out.push('Strength weapon attacks deal half damage');
  if (m.lethargic) out.push("can't move or act until after its next turn");
  if (m.speedBonus) out.push(`speed +${m.speedBonus} ft`);
  if (m.acMin) out.push(`AC at least ${m.acMin}`);
  if (m.darkvisionFt) out.push(`darkvision ${m.darkvisionFt} ft`);
  if (m.resist?.length) out.push(`resists ${m.resist.join(', ')} damage`);
  if (m.untilActs) out.push('ends if it attacks or casts a spell');
  if (m.sanctuary) out.push(`a foe must make a DC ${m.sanctuary} Wisdom save to attack it or cast at it; ends if it attacks or casts at a foe`);
  if (m.blurred) out.push('attacks against it have disadvantage');
  if (m.dazzled) out.push('disadvantage on its next attack roll');
  if (m.readBy) out.push('disadvantage attacking the wizard who read it, or a friend beside that wizard');
  if (m.seenBy) out.push('disadvantage attacking the wizard who saw it coming; that wizard has advantage on saves against it');
  if (m.withered) out.push('regains only half from healing');
  if (m.doorstep) out.push('may step up to 10 ft to a space it can see, this turn');
  if (m.compel) out.push('may walk the creature that failed against its enchantment up to 10 ft, this turn');
  if (m.swimming) out.push('swims at its walking speed; water does not slow it');
  if (m.images) out.push(`${m.images} illusory duplicate${m.images === 1 ? '' : 's'}: an attack may strike one instead (AC 10 + Dex)`);
  if (m.hitDice) out.push(`weapon hits +${m.hitDice.dice} ${m.hitDice.type}`);
  if (m.flyFt) out.push(`flies ${m.flyFt} ft; heights and ledges do not stop it`);
  if (m.deathWard) out.push('the first drop to 0 hit points stops at 1');
  if (m.retaliate) out.push(`melee attackers that hit take ${m.retaliate.dice} ${m.retaliate.type}`);
  if (m.weaponBonus) out.push(`+${m.weaponBonus} to weapon attack and damage rolls`);
  if (m.lastStand) out.push('holds at 1 hit point; foes within 30 ft can attack no one else');
  if (m.pinned) out.push(`speed 0: staked until it pulls free (an action, Strength DC ${m.pinned})`);
  if (m.rings) out.push(`${m.rings} ring${m.rings === 1 ? '' : 's'}: its monk's Toll deals ${m.rings}d8 thunder`);
  if (m.lantern) out.push('sheds light 15 ft bright, 15 ft dim; foes in its bright light have disadvantage attacking anyone else');
  if (m.drawnTo) out.push('disadvantage on attacks against anyone but the monk it is drawn to; a Wisdom save at the end of each of its turns ends it');
  if (m.talent) out.push(...talentText(m.talent));
  if (m.tally) out.push(`${m.tally} tally mark${m.tally === 1 ? '' : 's'}: its marker's melee weapon hits deal +1d4 a mark`);
  return out;
}

const harmful = (fx: CreatureEffect) =>
  fx.conditions.some((c) => !GOOD_CONDITIONS.includes(c)) ||
  !!fx.mods.attackDice?.startsWith('-') ||
  !!fx.mods.saveDice?.startsWith('-') ||
  !!fx.mods.talent?.bad ||
  !!fx.mods.outlined ||
  !!fx.mods.glowing ||
  !!fx.mods.slowed ||
  !!fx.mods.stifled ||
  fx.mods.resize === 'reduce' ||
  (fx.mods.acBonus ?? 0) < 0 ||
  !!fx.mods.weakened ||
  !!fx.mods.lethargic ||
  !!fx.mods.tally ||
  !!fx.mods.rings ||
  !!fx.mods.drawnTo ||
  !!fx.mods.pinned ||
  (fx.mods.speedTimes ?? 1) < 1;

function iconOf(fx: CreatureEffect, bad: boolean): StatusIcon {
  const m = fx.mods;
  if (m.talent?.condition === 'poisoned') return 'poisoned';
  if (m.hasted) return 'haste';
  if (m.lethargic) return 'lethargic';
  if (m.tally) return 'tally';
  if (m.rings) return 'ringing';
  if (m.lantern) return 'lantern';
  if (m.drawnTo) return 'drawn';
  if (m.pinned) return 'restrained';
  if (fx.conditions[0]) return fx.conditions[0];
  if (m.outlined || m.glowing) return 'outlined';
  if (m.weakened) return 'weakened';
  if (m.slowed) return 'bane';
  if (m.acBase || m.acBonus || m.acMin || m.resist?.length || m.deathWard || m.retaliate || m.lastStand || m.sanctuary) return 'ward';
  return bad ? 'bane' : 'boon';
}

/** Time left, from the game clock: rounds in combat (6 s each), minutes or hours outside. No clock (off the map): not told. */
export function timeLeft(endsAt: number | null, clock: number | null, inCombat: boolean): string | null {
  if (endsAt === null || clock === null) return null;
  const s = Math.max(0, endsAt - clock);
  if (inCombat && s <= 600) {
    const r = Math.max(1, Math.ceil(s / 6));
    return `${r} round${r === 1 ? '' : 's'}`;
  }
  if (s < 60) return 'under a minute';
  if (s < 3600) return `${Math.ceil(s / 60)} min`;
  const h = s / 3600;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
}

/**
 * The status of a creature (a scene's creature, or a character's live state
 * off the map). `clock` is the game clock in seconds; null where it isn't known.
 */
/** Its adjusted gear in use (CreatureTraits.gear), as standing effects: armor and a shield a ward, a weapon a boon. */
export function gearStatus(traits: CreatureTraits | undefined): StatusEntry[] {
  return (traits?.gear ?? []).map((g, i) => ({
    key: `gear:${i}`,
    kind: 'effect',
    icon: g.kind === 'weapon' ? 'boon' : 'ward',
    label: g.name,
    detail: `${g.detail}.`,
    bad: false,
    source: null,
    left: null,
    effectId: null,
  }));
}

export function statusOf(
  v: Pick<Vitals, 'conditions' | 'effects' | 'concentration'> & {
    helps?: Help[];
    guardedBy?: Creature['guardedBy'];
    traits?: CreatureTraits;
    usesSpent?: Record<string, number>;
  },
  clock: number | null,
  inCombat = false,
): StatusEntry[] {
  const out: StatusEntry[] = [];
  /* A monk's Tranquility, unbroken since its last long rest: a ward like Sanctuary's. */
  const calm = v.traits?.monk;
  if (calm?.tranquility && (v.usesSpent?.tranquility ?? 0) < 1)
    out.push({
      key: 'tranquility',
      kind: 'effect',
      icon: 'ward',
      label: 'Tranquility',
      detail: `A foe must make a DC ${calm.dc} Wisdom save to attack it or cast at it. Ends if it attacks or casts at a foe; back after a long rest.`,
      bad: false,
      source: null,
      left: null,
      effectId: null,
    });
  /* The Help action, waiting: on an enemy it is bad news for it; on an ally a boon. */
  for (const h of v.helps ?? [])
    out.push({
      key: `help:${h.id}`,
      kind: 'effect',
      icon: h.kind === 'attack' ? 'bane' : 'boon',
      label: h.kind === 'attack' ? 'Helped against' : 'Helped',
      detail:
        h.kind === 'attack'
          ? 'The next attack roll against it by an ally of the helper has advantage.'
          : 'Advantage on its next ability check (a skill or a tool too); the roll uses it up.',
      bad: h.kind === 'attack',
      source: { id: h.helperId, sceneId: null },
      left: inCombat ? "until the helper's next turn" : null,
      effectId: null,
    });
  /* An ally watching over it (Protection, Guardian's Instinct). */
  for (const g of v.guardedBy ?? [])
    out.push({
      key: `guard:${g.id}`,
      kind: 'effect',
      icon: 'ward',
      label: `Guarded: ${g.name}`,
      detail: g.near
        ? 'When a foe attacks it, its guard steps in, if their reaction is free: the attack has disadvantage.'
        : 'Its guard is too far away to step in: they must be within 5 ft of it.',
      bad: false,
      source: { id: g.id, sceneId: null },
      left: null,
      effectId: null,
      ...(g.near ? {} : { dim: true }),
    });
  if (v.concentration) {
    const k = v.concentration;
    out.push({
      key: `conc:${k.effectId}`,
      kind: 'concentration',
      icon: 'concentration',
      label: `Concentrating on ${k.name}`,
      detail: `Holds ${k.targets.length} creature${k.targets.length === 1 ? '' : 's'}. Damage calls for a Constitution save (DC 10 or half the damage); dropping to 0 HP or being incapacitated ends it.`,
      bad: false,
      source: null,
      left: timeLeft(k.endsAt, clock, inCombat),
      effectId: k.effectId,
      holds: k.targets,
    });
  }
  /* A condition an effect imposes is told with the effect (Hold Person: paralyzed). */
  const fromEffects = new Set(v.effects.flatMap((fx) => fx.conditions));
  for (const fx of v.effects) {
    /* What a talent keeps in mind (who missed whom) is nobody's status. */
    if (fx.spellId === 'talent:memo') continue;
    const bad = fx.gm ? fx.gm.bad : harmful(fx);
    const parts = [...fx.conditions.map((c) => cap(c)), ...modsText(fx.mods)];
    if (fx.repeatSave) parts.push(`a ${fx.repeatSave.ability.toUpperCase()} save (DC ${fx.repeatSave.dc}) at the end of each of its turns ends it`);
    if (fx.endsOnDamage) parts.push('taking damage ends it');
    if (fx.concentration) parts.push('lasts while its caster concentrates');
    out.push({
      key: `fx:${fx.id}`,
      kind: 'effect',
      icon: iconOf(fx, bad),
      label: fx.name,
      detail: [parts.length ? `${cap(parts.join('; '))}.` : '', fx.gm?.note ?? ''].filter(Boolean).join(' '),
      bad,
      source: fx.gm ? null : fx.caster,
      left: fx.untilTurnEnd != null ? 'until the end of its next turn' : timeLeft(fx.endsAt, clock, inCombat),
      effectId: fx.id,
    });
  }
  for (const c of v.conditions) {
    if (fromEffects.has(c)) continue;
    out.push({
      key: `cond:${c}`,
      kind: 'condition',
      icon: c,
      label: cap(c),
      detail: CONDITION_TEXT[c],
      bad: !GOOD_CONDITIONS.includes(c),
      source: null,
      left: null,
      effectId: null,
    });
  }
  return out;
}
