import { talentRoll } from './talents/context';
import { d20Chance, resolveMode, type RollMode } from './dice';
import { charmedBy, distanceFt, highGround, isAlive, isHostile, isIncapacitated, meleeAcross, withinFt } from './grid';
import { RuleError, type Ability, type Attack, type Board, type Creature, type DamagePart, type DamageRecord, type Help, type SaveThreat } from './types';

export const abilityMod = (score: number) => Math.floor((score - 10) / 2);
export const proficiencyBonus = (level: number) => Math.ceil(level / 4) + 1;

export function saveBonus(c: Creature, ability: Ability): number {
  return abilityMod(c.abilities[ability]) + (c.saveProfs.includes(ability) ? c.profBonus : 0);
}

export interface SaveContext {
  bonus: number;
  mode: RollMode;
  autoFail: boolean;
}

/** `threats`: what the save is against (a spell is magic), for features that give advantage against some things. */
export function saveContext(c: Creature, ability: Ability, threats: readonly SaveThreat[] = []): SaveContext {
  const out = ['paralyzed', 'stunned', 'unconscious', 'petrified'].some((k) => c.conditions.includes(k as never));
  const autoFail = out && (ability === 'str' || ability === 'dex');
  /* Heightened Spell: the first save against the spell. */
  const dis =
    (ability === 'dex' && c.conditions.includes('restrained')) ||
    (ability === 'str' && c.resize === 'reduce') ||
    threats.includes('heightened') ||
    (!!c.frayed && threats.includes('concentration'));
  /* Danger Sense lapses while blinded, deafened or incapacitated. */
  const senses = !['blinded', 'deafened', 'incapacitated', 'paralyzed', 'stunned', 'unconscious', 'petrified'].some((k) => c.conditions.includes(k as never));
  const adv =
    (ability === 'str' && c.resize === 'enlarge') ||
    /* Iron in the Blood (Bloodbound): below half its hit points, concentration holds. */
    (!!c.traits?.bloodbound?.iron && threats.includes('concentration') && c.hp * 2 < c.maxHp) ||
    /* Seen It Before (a Diviner): against the one it has seen. */
    threats.includes('foreseen') ||
    (c.traits?.saveAdvantage ?? []).some(
      (x) => (!x.abilities || x.abilities.includes(ability)) && (!x.vs || threats.includes(x.vs)) && (!x.unlessBlinded || senses),
    );
  /* Slowed: -2 to Dexterity saves. */
  const slow = c.slowed && ability === 'dex' ? -2 : 0;
  /* Aura of Protection: a friendly paladin's Charisma modifier. */
  return { bonus: saveBonus(c, ability) + slow + (c.auraSave ?? 0), mode: resolveMode(adv, dis), autoFail };
}

export interface AttackContext {
  attack: Attack;
  distanceFt: number;
  mode: RollMode;
  advantage: string[];
  disadvantage: string[];
  /** A hit from within 5 ft against a paralyzed or unconscious target is a critical hit. */
  autoCrit: boolean;
  hitChance: number;
  /** A ranged weapon attack from higher ground: its bonus to hit (+2 a level), already in attack.toHit. */
  highGround: number;
  /** The Help that gives this attack advantage (used up by it), if any. */
  help: Help | null;
  /** Song of the Wolf: what it added to hit and to damage (already in attack). */
  song: number;
  /** The talents ruleset: what else is in attack.toHit, by name. */
  notes?: { name: string; value: number }[];
}

/**
 * Everything about an attack that can be known before rolling. Shared by the
 * server (to resolve) and the client (to preview odds and highlight targets).
 * Throws RuleError if the attack is not legal right now, ignoring turn order
 * and action economy (those are checked by the intent handler).
 */
export function attackContext(board: Board, attackerId: string, targetId: string, attackId: string | Attack): AttackContext {
  const a = board.creatures[attackerId];
  const t = board.creatures[targetId];
  if (!a || !t) throw new RuleError('unknown_creature', 'no such creature');
  if (a.id === t.id) throw new RuleError('invalid', 'cannot attack yourself');
  if (t.ethereal) throw new RuleError('invalid', `${t.name} is ethereal: nothing can target it`);
  if (!isAlive(t)) throw new RuleError('target_dead', `${t.name} is dead`);
  if (isIncapacitated(a) || a.hp === 0) throw new RuleError('incapacitated', `${a.name} cannot act`);
  if (charmedBy(a).includes(t.id)) throw new RuleError('charmed', `${a.name} is charmed by ${t.name} and cannot attack them`);
  /* A spell attack is built by the caller; weapon and natural attacks come from the creature. */
  const own = typeof attackId === 'string' ? a.attacks.find((x) => x.id === attackId) : attackId;
  if (!own) throw new RuleError('unknown_attack', `${a.name} has no attack "${String(attackId)}"`);

  /* Magic Weapon: its weapon attacks (not spells) hit more surely and harder. */
  const magic =
    typeof attackId === 'string' && a.weaponBonus
      ? { ...own, toHit: own.toHit + a.weaponBonus, damage: own.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus + a.weaponBonus! } : d)) }
      : own;
  /* Sacred Weapon: its own attacks (not spells) hit more surely. */
  const sacred = typeof attackId === 'string' && a.weaponToHit ? { ...magic, toHit: magic.toHit + a.weaponToHit } : magic;
  /* Defending: the bonus moved to AC this turn is gone from the weapon's attacks. */
  const moved = typeof attackId === 'string' && a.defending && a.traits?.defending?.attackIds.includes(own.id) ? a.defending : 0;
  const attack = moved
    ? { ...sacred, toHit: sacred.toHit - moved, damage: sacred.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus - moved } : d)) }
    : sacred;
  const dist = distanceFt(a, t);
  const near = withinFt(a, t, 5);
  const adv: string[] = [];
  const dis: string[] = [];

  if (attack.kind === 'melee') {
    const reach = attack.reachFt ?? 5;
    if (!withinFt(a, t, reach)) throw new RuleError('out_of_reach', `${t.name} is ${dist} ft away; reach is ${reach} ft`);
    if (!meleeAcross(board, a.pos, t.pos))
      throw new RuleError('out_of_reach', `${t.name} is on another level: melee goes across a ledge only from a ramp or a ladder`);
  } else {
    const [normal, long] = attack.rangeFt ?? [5, 5];
    if (!withinFt(a, t, long)) throw new RuleError('out_of_range', `${t.name} is ${dist} ft away; long range is ${long} ft`);
    if (!withinFt(a, t, normal)) dis.push('long range');
    const adjacentFoe = Object.values(board.creatures).some(
      (o) => o.id !== a.id && !o.ethereal && isHostile(a, o) && isAlive(o) && o.hp > 0 && !isIncapacitated(o) && withinFt(a, o, 5),
    );
    if (adjacentFoe) dis.push('hostile creature within 5 ft');
  }

  const has = (c: Creature, k: string) => c.conditions.includes(k as never);
  if (has(a, 'blinded')) dis.push('attacker blinded');
  if (has(a, 'poisoned')) dis.push('attacker poisoned');
  if (has(a, 'prone')) dis.push('attacker prone');
  if (has(a, 'restrained')) dis.push('attacker restrained');
  if (has(a, 'frightened')) dis.push('attacker frightened');
  if (has(a, 'invisible') && !a.outlined && !a.glowing) adv.push('attacker unseen');

  if (has(t, 'blinded')) adv.push('target blinded');
  /* Blur (blindsight and truesight, which see through it, are not kept). */
  if (t.blurred) dis.push('target blurred');
  if (has(t, 'restrained')) adv.push('target restrained');
  if (has(t, 'stunned')) adv.push('target stunned');
  if (has(t, 'paralyzed')) adv.push('target paralyzed');
  if (has(t, 'petrified')) adv.push('target petrified');
  if (has(t, 'unconscious')) adv.push('target unconscious');
  if (has(t, 'prone')) (near ? adv : dis).push(near ? 'target prone, within 5 ft' : 'target prone, at range');
  if (has(t, 'invisible') && !t.outlined && !t.glowing) dis.push('target unseen');
  if (t.outlined) adv.push('target outlined');
  if (t.guided) adv.push(`target lit by ${t.effects.find((fx) => fx.mods.guided)?.name ?? 'Guiding Bolt'}`);
  if (a.edge) adv.push('Shimmery Barbs');
  if (a.rattled) dis.push('rattled');
  /* Reckless Attack: its own Strength melee attacks this turn; attacks on it until its next turn. */
  if (a.reckless && attack.kind === 'melee' && (attack.ability ?? 'str') === 'str') adv.push('reckless attack');
  if (t.exposed) adv.push('target attacking recklessly');
  if (t.warded) dis.push('target warded by Shimmery Barbs');
  /* A wizard's school: Dazzling Shell's glare on the attacker; Read the Foe and Seen It Before on what it means to hit. */
  if (a.dazzled) dis.push('dazzled');
  const reader = (a.readBy ?? [])
    .map((id) => board.creatures[id])
    .find((r) => r && (r.id === t.id || (r.id !== a.id && !isHostile(r, t) && withinFt(r, t, 5))));
  if (reader) dis.push(`read by ${reader.name}`);
  else if ((a.seenBy ?? []).includes(t.id)) dis.push(`${t.name} has seen it before`);
  if (t.waltzing) dis.push('target dancing (Waltz of the Mirror)');
  /* Inner Lantern: a foe in a Lantern Moth's bright light is lured to it; Flare: one drawn to it, wherever it is. */
  const lure = Object.values(board.creatures).find(
    (l) => l.lanternLit && l.id !== t.id && l.id !== a.id && isAlive(l) && !l.death.dead && isHostile(a, l) && withinFt(l, a, 15),
  );
  if (lure) dis.push(`lured by ${lure.name}'s lantern`);
  else if (a.drawnTo && a.drawnTo !== t.id && board.creatures[a.drawnTo]) dis.push(`drawn to ${board.creatures[a.drawnTo]!.name}`);
  /* The Help action: an ally of the attacker (not the attacker) helped against this target. */
  const help =
    (t.helps ?? []).find((h) => h.kind === 'attack' && h.helperId !== a.id && board.creatures[h.helperId]?.side === a.side && a.side !== 'neutral') ?? null;
  if (help) adv.push(`helped by ${board.creatures[help.helperId]!.name}`);
  /* Pack Tactics: one of the attacker's allies, able to act, stands within 5 ft of the target. */
  if (
    a.traits?.packTactics &&
    Object.values(board.creatures).some(
      (o) =>
        o.id !== a.id &&
        o.id !== t.id &&
        !o.ethereal &&
        !isHostile(o, a) &&
        isHostile(o, t) &&
        isAlive(o) &&
        o.hp > 0 &&
        !isIncapacitated(o) &&
        withinFt(o, t, 5),
    )
  )
    adv.push('pack tactics');
  if (t.turn.dodging && !isIncapacitated(t) && !(has(a, 'invisible') && !a.outlined && !a.glowing)) dis.push('target dodging');

  /* Measured Strike: nothing gives it disadvantage. */
  if (attack.steady) dis.length = 0;
  const mode = resolveMode(adv.length, dis.length);
  const autoCrit = near && (has(t, 'paralyzed') || has(t, 'unconscious'));
  /* Shooting or throwing down from higher ground: +2 to hit a level. Weapons only (a spell attack comes built, not by id). */
  const highUp = attack.kind === 'ranged' && (typeof attackId === 'string' || (attack.talent && !attack.talent.magic)) ? highGround(board, a.pos, t.pos) : 0;
  /* Slowed: -2 to attack rolls. */
  const slow = a.slowed ? -2 : 0;
  const song = wolfSong(board, a, t);
  const sung = song ? { ...attack, damage: attack.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus + song } : d)) } : attack;
  const made = highUp || slow || song ? { ...sung, toHit: sung.toHit + highUp + slow + song } : attack;
  /* The talents ruleset: what talents, conditions and armour make of it. */
  const rolled = a.talents || t.talents ? talentRoll(board, a, t, made) : null;
  if (rolled) {
    if (!attack.steady) dis.push(...rolled.disadvantage);
    const now = resolveMode(adv.length, dis.length);
    return {
      attack: rolled.attack,
      distanceFt: dist,
      mode: now,
      advantage: adv,
      disadvantage: dis,
      autoCrit,
      hitChance: d20Chance(rolled.attack.toHit, t.ac, now),
      highGround: highUp,
      help,
      song,
      notes: rolled.notes,
    };
  }
  return {
    attack: made,
    distanceFt: dist,
    mode,
    advantage: adv,
    disadvantage: dis,
    autoCrit,
    hitChance: d20Chance(made.toHit, t.ac, mode),
    highGround: highUp,
    help,
    song,
  };
}

/**
 * Song of the Wolf: +2 to hit and damage for each friendly dryad singing it
 * within 30 ft of the attacker, while a friend of the attacker (not the
 * target, not a dryad) stands within 5 ft of it.
 */
export function wolfSong(board: Board, a: Creature, t: Creature): number {
  if (a.ethereal) return 0;
  const friend = (o: Creature) => o.side === a.side && !isHostile(o, a);
  const singers = Object.values(board.creatures).filter(
    (d) => d.singer && friend(d) && d.effects.some((fx) => fx.mods.song === 'wolf') && withinFt(d, a, 30),
  ).length;
  if (!singers) return 0;
  const beside = Object.values(board.creatures).some(
    (o) => o.id !== a.id && o.id !== t.id && !o.ethereal && friend(o) && isAlive(o) && o.hp > 0 && withinFt(o, a, 5),
  );
  return beside ? 2 * singers : 0;
}

/** Applies resistance, immunity and vulnerability to already-rolled damage. */
export function adjustDamage(target: Creature, part: DamagePart, raw: number): Pick<DamageRecord, 'applied' | 'modifier'> {
  if (target.immune.includes(part.type)) return { applied: 0, modifier: 'immune' };
  if (target.resist.includes(part.type) && target.vulnerable.includes(part.type)) return { applied: Math.floor(raw / 2) * 2, modifier: 'none' };
  if (target.resist.includes(part.type)) return { applied: Math.floor(raw / 2), modifier: 'resisted' };
  if (target.vulnerable.includes(part.type)) return { applied: raw * 2, modifier: 'vulnerable' };
  return { applied: raw, modifier: 'none' };
}
