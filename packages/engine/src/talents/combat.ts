/*
 * The talents ruleset at the table: a talent used, what its hits and failed
 * saves bring, armour, wounds, and what turns starting and ending do. The
 * engine lends its own steps (`Table`), so every event is one it knows.
 */

import { rollDice, keptRolls } from '../dice';
import { fits, isAlive, isHostile, lineOfEffect, occupantsAt, pushTo, withinFt, distanceFt, isIncapacitated } from '../grid';
import type { Rng } from '../rng';
import { attackContext } from '../rules';
import type {
  Ability,
  ArmourRoll,
  Attack,
  Board,
  Cell,
  Condition,
  Creature,
  CreatureEffect,
  CreatureRef,
  DamageRecord,
  LiveEvent,
  RuleErrorCode,
  SaveOutcome,
  SceneEvent,
} from '../types';
import { bothHands, hasTalent, hurtRolls, statMod, talentFx, underCondition } from './context';
import { isMagic, linkMet, stepDice, talent, talentKey } from './data';
import { HEXED, MOST_DOSES, MOST_WOUNDS, RECOVERY_PART, SPELL_RANGE_FT, TIER_STEPS, WOUND_SAVE_BASE } from './numbers';
import type { TalentAttack, TalentMods, TalentTag, TreeId } from './types';
import { burning, chilled, hexed, jolted, useOf, type Amount, type Lasting, type Outcome, type TalentUse } from './uses';

type Body = Pick<Creature, 'pos' | 'sizeFt'>;

/** The engine's own steps, lent to this ruleset. */
export interface Table {
  rng: Rng;
  clock(): number;
  /** Where combat stands (engine.ts, turnMark). */
  mark(): number;
  id(): string;
  board(): Board;
  view(id: string): Creature;
  seek(id: string): Creature | null;
  ref(id: string): CreatureRef;
  fail(code: RuleErrorCode, message: string): never;
  scene(e: SceneEvent): void;
  live(id: string, e: LiveEvent): void;
  gain(id: string, fx: CreatureEffect): void;
  lose(id: string, effectId: string, reason: string): void;
  condition(id: string, k: Condition, sourceId: string | null): void;
  uncondition(id: string, k: Condition): void;
  ask(id: string, ability: Ability, dc: number, label: string, sourceId: string | null, then: SaveOutcome): void;
  /** A save the server rolls at once, whoever's it is. */
  save(id: string, ability: Ability, dc: number, label: string): boolean;
  hurt(sourceId: string | null, id: string, dice: string, bonus: number, type: Attack['damage'][number]['type']): void;
  heal(id: string, amount: number, roll?: { dice: string; rolls: number[]; bonus: number }): void;
  unfocus(id: string, reason: string): void;
  strike(attackerId: string, targetId: string, attack: Attack, how: 'talent' | 'bonus' | null): 'hit' | 'crit' | 'miss';
  /** The player rolls it: it waits for them. */
  waits(attackerId: string, targetId: string, attack: Attack, how: 'bonus' | null): boolean;
}

const RECOVERY = 'talent:recovery';
export const recoveriesLeft = (c: Pick<Creature, 'talents' | 'usesSpent'>) => Math.max(0, (c.talents?.recoveries ?? 0) - (c.usesSpent?.[RECOVERY] ?? 0));
export const RECOVERY_KEY = RECOVERY;

/** The stat a talent goes by: its own, or its weapon's. */
const statOf = (who: Creature, id: string, a?: Attack | null): Ability => talent(id)?.stat ?? a?.ability ?? (a?.kind === 'ranged' ? 'dex' : 'str');

const easeOf = (who: Creature) => Math.min(who.talents?.penalty ?? 0, Math.max(0, ...talentFx(who).map((fx) => fx.mods.talent.ease ?? 0)));

/** How hard its talent is to save against. */
export function saveAgainst(who: Creature, id: string, a?: Attack | null): number {
  const t = talent(id)!;
  const magic = isMagic(t.tree);
  return (
    8 +
    statMod(who, statOf(who, id, a)) +
    (who.talents?.mastery[t.tree] ?? 0) -
    (magic ? (who.talents?.penalty ?? 0) - easeOf(who) : 0) +
    (magic && underCondition(who, 'hexed') ? HEXED : 0)
  );
}

const GROUP = (tree: TreeId) => ['swords', 'polearms', 'heavy', 'ranged'].includes(tree);

/** Whether the hands hold what one of Grip's branches asks for. */
function gripFits(who: Creature, branch: number | null): boolean {
  const g = who.talents?.grip;
  return branch === null || (branch === 0 ? g === 'shield' : branch === 1 ? g === 'both' : g === 'empty' || g === 'two');
}

/** Why a talent can't be used right now, whatever its target; null: it can. */
export function talentRefused(b: Board | null, who: Creature, id: string): string | null {
  const t = talent(id);
  if (!t || !who.talents?.taken.includes(id)) return `${who.name} does not have that talent`;
  const use = useOf(id, linkMet(t, who.talents.ranks));
  if (!use) return `${t.name} is ${t.kind === 'passive' ? 'always on' : 'settled with the GM'}`;
  if (who.hp === 0 || isIncapacitated(who)) return `${who.name} cannot act`;
  const cost = use.cost ?? 'action';
  if (cost === 'action' && who.turn.actionUsed) return `${who.name} has already used their action`;
  if (cost === 'bonus' && who.turn.bonusUsed) return `${who.name} has already used their bonus action`;
  if ((t.kind === 'activated' || t.kind === 'long') && (who.usesSpent?.[talentKey(id)] ?? 0) > 0)
    return `${t.name} comes back after a ${t.kind === 'long' ? 'long' : 'short'} rest`;
  if (use.move && (who.turn.movementUsedFt > 0 || who.turn.dashed)) return `${t.name} takes the turn's movement`;
  if (underCondition(who, 'jolted') && who.turn.movementUsedFt > 0) return `${who.name} is jolted: move or act, not both`;
  if (t.tree === 'grip' && !gripFits(who, t.branch))
    return `${t.name} needs ${['a shield', 'a weapon in both hands', 'a hand free, or a second weapon'][t.branch!]}`;
  for (const n of use.needs ?? []) {
    if (n === 'still' && who.turn.movementUsedFt > 0) return `${t.name} is for a turn without moving`;
    if (n === 'ran' && who.turn.movementUsedFt < 10) return `${t.name} needs a run of 10 ft first`;
    if (n === 'hidden' && !who.effects.some((fx) => fx.mods.stealth) && !who.conditions.includes('invisible')) return `${t.name} is for an attack from hiding`;
    if (n === 'hurt' && who.hp >= who.maxHp / 2) return `${t.name} is for when below half hit points`;
    if (n === 'shield' && who.talents.grip !== 'shield') return `${t.name} needs a shield`;
    if (n === 'mail' && (!who.talents.armour || who.talents.armour.weight === 'light')) return `${t.name} needs medium or heavy armour`;
    if (n === 'attacked' && !who.turn.actionUsed) return `${t.name} follows an attack`;
  }
  if (use.recover && !recoveriesLeft(who)) return `${who.name} has no Recoveries left`;
  void b;
  return null;
}

/** The attacks a talent can be made with: those of its tree, or its own. */
export function talentAttacks(who: Creature, id: string): Attack[] {
  const t = talent(id);
  const st = who.talents;
  if (!t || !st) return [];
  const linked = linkMet(t, st.ranks);
  const use = useOf(id, linked);
  if (!use?.attack) return [];
  const magic = isMagic(t.tree);
  const how = (tree: TreeId | null): TalentAttack => ({
    tree,
    id,
    ...(linked ? { linked } : {}),
    ...(use.step ? { step: use.step } : {}),
    ...(use.armour ? { armour: use.armour, ...(use.only ? { only: use.only } : {}) } : {}),
    ...(use.tag ? { tag: use.tag, level: use.level ?? 1 } : {}),
    ...(use.half ? { half: true } : {}),
    ...(magic ? { magic: true } : {}),
  });
  if (use.attack === 'spell' || use.attack === 'body') {
    const tier = st.mastery[t.tree] ?? 0;
    const own = use.dice ?? '1d6';
    const mod = statMod(who, statOf(who, id));
    const range = use.rangeFt ?? SPELL_RANGE_FT;
    /* Around the caster itself it is no shot: nobody beside it spoils it. */
    const close = use.attack === 'body' || use.area?.from === 'user';
    return [
      {
        id: talentKey(id),
        name: t.name,
        kind: close ? 'melee' : 'ranged',
        toHit: mod + tier - (magic ? st.penalty : 0),
        ability: statOf(who, id),
        ...(close ? { reachFt: use.area?.ft ?? 5 } : { rangeFt: [range, range] as [number, number] }),
        damage: [
          {
            dice: stepDice(own, TIER_STEPS[tier]!),
            bonus: use.attack === 'body' ? Math.max(0, mod) : 0,
            type: TAG_TYPE[use.tag ?? ''] ?? TREE_TYPE[t.tree] ?? 'bludgeoning',
          },
        ],
        talent: { ...how(t.tree), own },
      } as Attack,
    ];
  }
  const kinds = use.attack === 'melee' ? ['melee'] : use.attack === 'ranged' ? ['ranged'] : ['melee', 'ranged'];
  return who.attacks
    .filter((a) => kinds.includes(a.kind) && (!GROUP(t.tree) || a.talent?.tree === t.tree))
    .map((a) => {
      let toHit = a.toHit;
      let bonus = 0;
      let dice: string | null = null;
      if (use.attack === 'blade') {
        /* A spell's Mastery and dice are its school's, whatever weapon carries it. */
        const tier = st.mastery[t.tree] ?? 0;
        toHit += tier - (a.talent?.tree ? (st.mastery[a.talent.tree] ?? 0) : 0);
        if (a.talent?.own) dice = stepDice(a.talent.own, TIER_STEPS[tier]!);
        /* The weapon guided by the talent's stat, where that is the better one. */
        const more = statMod(who, statOf(who, id)) - statMod(who, a.ability ?? 'str');
        toHit += Math.max(0, more) - (st.penalty - easeOf(who));
        bonus = Math.max(0, more);
      }
      return {
        ...a,
        name: `${a.name}: ${t.name}`,
        toHit: toHit + (use.toHit ?? 0),
        ...(a.kind === 'melee' && use.reachFt ? { reachFt: (a.reachFt ?? 5) + use.reachFt } : {}),
        ...(id === 'ranged/point-blank' ? { steady: true } : {}),
        damage: a.damage.map((d, k) => (k === 0 ? { ...d, ...(dice ? { dice } : {}), bonus: d.bonus + bonus } : d)),
        talent: { ...a.talent, ...how(a.talent?.tree ?? null), magic: false, own: a.talent?.own },
      } as Attack;
    });
}

const TAG_TYPE: Record<string, Attack['damage'][number]['type']> = {
  fire: 'fire',
  cold: 'cold',
  storm: 'lightning',
  radiant: 'radiant',
  venom: 'poison',
  shadow: 'necrotic',
};
const TREE_TYPE: Partial<Record<TreeId, Attack['damage'][number]['type']>> = {
  artifice: 'piercing',
  mending: 'radiant',
  warding: 'force',
  elements: 'lightning',
  veiling: 'psychic',
  calling: 'slashing',
};

const upright = (x: Creature) => isAlive(x) && !x.death.dead && x.hp > 0 && !x.ethereal;

/** Where it could stand next to a creature, the nearest first; so many feet from where it is, a clear way there. */
export function spotBeside(b: Board, who: Creature, t: Body & { id: string }, reachFt: number, ft: number): Cell | null {
  const gap = (who.sizeFt + t.sizeFt) / 2;
  const out: { to: Cell; d: number }[] = [];
  for (let dx = -gap - reachFt + 5; dx <= gap + reachFt - 5; dx += 5)
    for (let dy = -gap - reachFt + 5; dy <= gap + reachFt - 5; dy += 5) {
      const to = { x: Math.round(t.pos.x + dx), y: Math.round(t.pos.y + dy) };
      const d = Math.hypot(to.x - who.pos.x, to.y - who.pos.y);
      if (d > ft + 0.5 || !withinFt({ pos: to, sizeFt: who.sizeFt }, t, reachFt)) continue;
      if (!fits(b.map, to, who.sizeFt) || occupantsAt(b, to, who.sizeFt, who.id).length || !lineOfEffect(b.map, who.pos, to)) continue;
      out.push({ to, d });
    }
  return out.sort((p, q) => p.d - q.d)[0]?.to ?? null;
}

/** Everyone hostile an area takes in. */
export function caught(b: Board, who: Creature, use: TalentUse, aim: Creature | null): string[] {
  const area = use.area!;
  const foes = Object.values(b.creatures).filter((o) => isHostile(who, o) && upright(o));
  if (area.from === 'user') return foes.filter((o) => withinFt(who, o, area.ft)).map((o) => o.id);
  if (!aim) return [];
  if (area.from === 'target') return foes.filter((o) => o.id === aim.id || (withinFt(aim, o, area.ft) && lineOfEffect(b.map, aim.pos, o.pos))).map((o) => o.id);
  /* A line, 5 ft wide, from the user through the one aimed at. */
  const dx = aim.pos.x - who.pos.x;
  const dy = aim.pos.y - who.pos.y;
  const len = Math.hypot(dx, dy) || 1;
  return foes
    .filter((o) => {
      const x = o.pos.x - who.pos.x;
      const y = o.pos.y - who.pos.y;
      const along = (x * dx + y * dy) / len;
      const off = Math.abs(x * dy - y * dx) / len;
      return along > 0 && along <= area.ft + o.sizeFt / 2 && off <= 2.5 + o.sizeFt / 2 && lineOfEffect(b.map, who.pos, o.pos);
    })
    .map((o) => o.id);
}

const amount = (who: Creature, stat: Ability, n: Amount) => (typeof n === 'number' ? n : (n === 'stat' ? 1 : -1) * Math.max(1, statMod(who, stat)));

/** A lasting effect of a talent on a creature; the same one again starts over. */
function last(
  t: Table,
  user: Creature,
  id: string,
  targetId: string,
  l: Lasting,
  stat: Ability,
  retry?: { ability: Ability; dc: number },
  concentration = false,
) {
  const x = t.seek(targetId);
  if (!x || !isAlive(x) || x.death.dead) return;
  const same = x.effects.find((fx) => fx.mods.talent && fx.name === l.name);
  if (same) t.lose(targetId, same.id, 'it starts over');
  const { more, less, hurt, ...rest } = l.mods;
  const talentMods: TalentMods = {
    ...rest,
    ...(more !== undefined ? { more: amount(user, stat, more) } : {}),
    ...(less !== undefined ? { less: amount(user, stat, less) } : {}),
    ...(hurt !== undefined ? { hurt: amount(user, stat, hurt) } : {}),
    ...(rest.decoy ? { decoy: saveAgainst(user, id) } : {}),
    ...(rest.eye ? { eye: saveAgainst(user, id) } : {}),
    ...(retry ? { retry } : {}),
  };
  /* A trade-off the user takes on itself helps it on the whole: it ends as its next turn starts. */
  const harms = !!l.mods.bad && targetId !== user.id;
  const n = l.rounds === 'next' ? 1 : l.rounds;
  const speed =
    l.speed === 'half' ? { speedBonus: -Math.floor(x.speedFt / 2) } : l.speed === 'none' ? { speedTimes: 0 } : l.speed ? { speedBonus: l.speed } : {};
  t.gain(targetId, {
    id: `${t.id()}-${id.replace('/', '-')}`,
    spellId: talentKey(id),
    name: l.name,
    caster: t.ref(user.id),
    concentration,
    conditions: l.condition ? [l.condition] : [],
    mods: { talent: talentMods, ...speed, ...(l.ac ? { acBonus: l.ac } : {}), ...(l.dull ? { stifled: true } : {}) },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: concentration ? null : t.clock() + 6 * (harms ? n + 1 : n),
    tickOn: concentration ? null : user.id,
    ...(harms ? { untilTurnEnd: t.mark() + 1000 * (n - 1), ...(l.rounds === 'next' ? {} : { untilTurnEndOf: user.id }) } : {}),
  });
}

/** One more dose of poison; they are one effect, shaken off dose by dose. */
export function dose(t: Table, user: Creature, id: string, targetId: string, doses: number) {
  const x = t.seek(targetId);
  if (!x || !isAlive(x) || x.death.dead) return;
  const old = talentFx(x).find((fx) => fx.mods.talent.condition === 'poisoned');
  const n = Math.min(MOST_DOSES, (old?.mods.talent.doses ?? 0) + doses);
  if (old) t.lose(targetId, old.id, n > 0 ? 'the doses changed' : 'the poison is gone');
  if (n <= 0) return;
  t.gain(targetId, {
    id: `${t.id()}-poisoned`,
    spellId: talentKey(id),
    name: 'Poisoned',
    caster: t.ref(user.id),
    concentration: false,
    conditions: [],
    mods: { talent: { condition: 'poisoned', bad: true, doses: n, retry: old?.mods.talent.retry ?? { ability: 'con', dc: saveAgainst(user, id) } } },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: null,
    tickOn: null,
  });
}

export function giveWound(t: Table, targetId: string) {
  const x = t.seek(targetId);
  if (!x?.talents || x.death.dead) return;
  const n = talentFx(x).filter((fx) => fx.mods.talent.condition === 'wound').length;
  if (n >= MOST_WOUNDS) return;
  t.gain(targetId, {
    id: `${t.id()}-wound`,
    spellId: 'talent:wound',
    name: 'Wound',
    caster: t.ref(targetId),
    concentration: false,
    conditions: [],
    mods: { talent: { condition: 'wound', bad: true, doses: 1 } },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: null,
    tickOn: null,
  });
}

function shove(t: Table, user: Creature, targetId: string, ft: number, pull: boolean) {
  const x = t.seek(targetId);
  if (!x || x.death.dead) return 0;
  const p = pushTo(t.board(), x, user.pos, ft, pull);
  if (p.ft > 0 || p.stoppedBy)
    t.scene({ type: 'pushed', creatureId: targetId, from: { ...x.pos }, to: p.to, ft: p.ft, stoppedBy: p.stoppedBy, ...(pull ? { pulled: true } : {}) });
  return p.ft;
}

/** What a hit or a failed save brings on its target. */
export function outcome(t: Table, userId: string, id: string, targetId: string, o: Outcome, saved?: { ability: Ability; dc: number }) {
  const user = t.seek(userId);
  const x = t.seek(targetId);
  if (!user || !x || !isAlive(x) || x.death.dead) return;
  if (o.ifDazed && !underCondition(x, 'dazed')) return;
  const stat = statOf(user, id);
  if (o.swap && user.sizeFt === x.sizeFt) {
    const mine = { ...user.pos };
    t.scene({ type: 'moved', creatureId: userId, from: mine, path: [{ ...x.pos }], costFt: 0 });
    t.scene({
      type: 'pushed',
      creatureId: targetId,
      from: { ...x.pos },
      to: mine,
      ft: Math.round(Math.hypot(x.pos.x - mine.x, x.pos.y - mine.y)),
      stoppedBy: null,
    });
  }
  if (o.push) {
    const from = { ...user.pos };
    const ft = shove(t, user, targetId, o.push, false);
    const after = t.seek(targetId);
    if (o.follow && ft > 0 && after) {
      const to = spotBeside(t.board(), user, after, 5, ft + 2);
      if (to && (to.x !== from.x || to.y !== from.y)) t.scene({ type: 'moved', creatureId: userId, from, path: [to], costFt: 0 });
    }
  }
  if (o.pull) shove(t, user, targetId, o.pull, true);
  if (o.prone && x.hp > 0) t.condition(targetId, 'prone', userId);
  for (const l of o.effects ?? []) last(t, user, id, targetId, l, stat, saved);
  if (o.doses) dose(t, user, id, targetId, o.doses);
  if (o.unravel) t.unfocus(targetId, `${user.name} unravelled it`);
  if (o.bleedOut) {
    const bleed = talentFx(t.view(targetId)).find((fx) => fx.mods.talent.condition === 'bleeding');
    if (bleed) {
      const turns = Math.max(1, Math.round(((bleed.endsAt ?? t.clock() + 6) - t.clock()) / 6));
      t.lose(targetId, bleed.id, 'all of it at once');
      t.hurt(userId, targetId, `${turns}d4`, 0, 'slashing');
    }
  }
}

function tempUp(t: Table, targetId: string, dice: string, mod: number, source: string) {
  const x = t.view(targetId);
  const n = rollDice(dice, t.rng).total + Math.max(0, mod);
  if (n > x.tempHp) t.live(targetId, { type: 'tempHp.gained', targetId, before: x.tempHp, after: n, source });
}

/** A Recovery spent in the fight: a quarter of its hit points, and what is added. */
function recover(t: Table, id: string, extra: number) {
  const x = t.view(id);
  if (!recoveriesLeft(x)) return;
  t.live(id, { type: 'uses.spent', targetId: id, featureId: RECOVERY, used: (x.usesSpent?.[RECOVERY] ?? 0) + 1, reason: 'a Recovery' });
  t.heal(id, recoveryOf(x) + extra);
}
export const recoveryOf = (x: Pick<Creature, 'maxHp' | 'talents' | 'abilities'>) =>
  Math.floor(x.maxHp / RECOVERY_PART) + (x.talents?.taken.includes('endurance/hearty') ? Math.max(0, statMod(x, 'con')) : 0);

/** Ends conditions on it: Burning and Bleeding, or `any` one more. */
function clear(t: Table, id: string, which: 'fire-blood' | 'any') {
  const bad = talentFx(t.view(id)).filter((fx) => fx.mods.talent.bad && fx.mods.talent.condition !== 'wound' && fx.caster.id !== id);
  const gone = bad.filter((fx) => fx.mods.talent.condition === 'burning' || fx.mods.talent.condition === 'bleeding');
  for (const fx of gone.length || which !== 'any' ? gone : bad.slice(0, 1)) t.lose(id, fx.id, 'shaken off');
}

/** Tries again, with 2 more, the saves it failed. */
function retries(t: Table, id: string, n: number) {
  const again = talentFx(t.view(id)).filter((fx) => fx.mods.talent.retry && fx.mods.talent.condition !== 'wound');
  for (const fx of again.slice(0, n)) {
    const r = fx.mods.talent.retry!;
    t.ask(id, r.ability, r.dc - 2, fx.name, fx.caster.id, { op: 'talent', talentId: fx.spellId.slice(7), shed: fx.id });
  }
}

/** Slips out of sight: its stealth against the sharpest eye among its foes. */
function hide(t: Table, id: string, how: 'cover' | 'anywhere') {
  const me = t.view(id);
  if (me.effects.some((fx) => fx.mods.stealth)) return;
  const b = t.board();
  const foes = Object.values(b.creatures).filter((o) => isHostile(me, o) && upright(o));
  if (how === 'cover' && foes.some((o) => withinFt(o, me, 5))) return;
  if (underCondition(me, 'exposed')) return;
  const eyes = Math.max(0, ...foes.filter((o) => lineOfEffect(b.map, o.pos, me.pos)).map((o) => o.talents?.perception ?? 10 + statMod(o, 'wis')));
  const r = rollDice(me.talents?.armour?.noisy ? '2d20kl1' : '1d20', t.rng);
  const { wounds, poison } = hurtRolls(b, me);
  const total = r.total + (me.talents?.stealth ?? statMod(me, 'dex')) - wounds - poison;
  t.scene({
    type: 'dice.rolled',
    rollId: `t${t.id().split('/').pop()}`,
    by: me.controller ?? 'gm',
    creatureId: id,
    label: `Hides: ${total >= eyes ? 'out of sight' : 'seen'}`,
    expr: r.expr,
    terms: r.terms,
    total,
    secret: false,
  });
  if (total < eyes) return;
  t.gain(id, {
    id: `${t.id()}-stealth`,
    spellId: 'stealth',
    name: 'Stealth',
    caster: t.ref(id),
    concentration: false,
    conditions: [],
    mods: { stealth: true },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: null,
    tickOn: null,
  });
}

/** Moves on after it, provoking nothing: what it has left, and so many feet more. */
function moveOn(t: Table, id: string, talentId: string, ft: number) {
  const me = t.view(id);
  if (!me.turn.disengaged) t.scene({ type: 'action.taken', creatureId: id, action: 'disengage', free: true });
  if (ft) last(t, me, talentId, id, { name: `${talent(talentId)!.name}: move`, rounds: 1, mods: {}, speed: ft }, 'str');
}

/** A talent used on its user's turn. */
export function useTalent(t: Table, whoId: string, id: string, targetIds: string[], attackId?: string) {
  const who = t.view(whoId);
  const no = talentRefused(t.board(), who, id);
  if (no) t.fail('invalid', no);
  const tal = talent(id)!;
  const linked = linkMet(tal, who.talents!.ranks);
  const use = useOf(id, linked)!;
  const attacks = talentAttacks(who, id);
  if (use.attack && !attacks.length) t.fail('invalid', `${who.name} holds nothing ${tal.name} can be used with`);
  if (attackId !== undefined && !attacks.some((a) => a.id === attackId)) t.fail('unknown_attack', `${tal.name} cannot be used with that`);
  const cost = use.cost ?? 'action';
  const targets = targetIds.map((x) => t.view(x));

  /* ---- who it is for ---- */
  let struck: string[] = [];
  let helped: string[] = [];
  let attack: Attack | null = null;
  let jump: Cell | null = null;
  if (use.allies || use.hold?.on === 'ally') {
    const a = use.allies ?? { count: 1, ft: 60 };
    const near = (o: Creature) => o.side === who.side && !o.death.dead && isAlive(o) && (o.id === whoId ? !!a.self : withinFt(who, o, a.ft));
    if (a.count === 'all')
      helped = Object.values(t.board().creatures)
        .filter((o) => near(o) && o.hp > 0)
        .map((o) => o.id);
    else {
      helped = targets.filter((o) => o.side === who.side && (use.hold || o.id !== whoId)).map((o) => o.id);
      const most = a.count;
      if (!helped.length && !use.attack && !use.self) t.fail('invalid', `${tal.name} is for an ally: pick one`);
      if (helped.length > most) t.fail('invalid', `${tal.name} helps ${most} at most`);
      for (const h of helped) if (!near(t.view(h)) && h !== whoId) t.fail('out_of_range', `${t.view(h).name} is too far away`);
    }
    if (a.raise && !helped.some((h) => t.view(h).hp === 0)) t.fail('invalid', `${tal.name} is for an ally at 0 hit points`);
  }
  const foes = targets.filter((o) => o.side !== who.side);
  const spotted = (o: Creature, ft: number) => {
    if (!isAlive(o) || o.death.dead) t.fail('target_dead', `${o.name} is dead`);
    if (!withinFt(who, o, ft)) t.fail('out_of_range', `${o.name} is ${distanceFt(who, o)} ft away; ${tal.name} reaches ${ft} ft`);
    if (!lineOfEffect(t.board().map, who.pos, o.pos)) t.fail('blocked', `there is no clear line to ${o.name}`);
  };
  if (use.area) {
    const aim = foes[0] ?? null;
    if (use.area.from !== 'user') {
      if (!aim) t.fail('invalid', `${tal.name} needs a target`);
      spotted(aim!, use.area.from === 'line' ? use.area.ft : (use.rangeFt ?? SPELL_RANGE_FT));
    }
    struck = caught(t.board(), who, use, aim);
    if (!struck.length && !use.self) t.fail('invalid', `${tal.name} would catch no one`);
    attack = attacks[0] ?? null;
  } else if (use.attack || use.foes || use.save || use.hit) {
    const most = use.foes ?? 1;
    struck = foes.map((o) => o.id);
    if (!struck.length) t.fail('invalid', `${tal.name} needs a target`);
    if (struck.length > most) t.fail('invalid', `${tal.name} takes ${most} target${most > 1 ? 's' : ''} at most`);
    if (new Set(struck).size !== struck.length && !use.twice) t.fail('invalid', `${tal.name} takes different targets`);
    if (use.twice && struck.length === 1) struck = [struck[0]!, struck[0]!];
    if (use.near)
      for (const s of struck.slice(1)) if (!withinFt(foes[0]!, t.view(s), use.near)) t.fail('invalid', `they must stand within ${use.near} ft of each other`);
    if (!use.attack) for (const s of struck) spotted(t.view(s), use.rangeFt ?? SPELL_RANGE_FT);
    else {
      /* The attack named, or the first that reaches. */
      let why: unknown = null;
      for (const a of attackId ? attacks.filter((x) => x.id === attackId) : attacks) {
        try {
          if (use.leap && !withinFt(who, foes[0]!, a.reachFt ?? 5)) {
            const to = spotBeside(t.board(), who, foes[0]!, a.reachFt ?? 5, use.leap);
            if (!to) t.fail('out_of_reach', `${foes[0]!.name} is too far to leap at`);
            const b = t.board();
            attackContext({ ...b, creatures: { ...b.creatures, [whoId]: { ...who, pos: to! } } }, whoId, struck[0]!, a);
            jump = to;
          } else {
            attackContext(t.board(), whoId, struck[0]!, a);
            jump = null;
          }
          if (a.talent?.magic && !lineOfEffect(t.board().map, who.pos, foes[0]!.pos)) t.fail('blocked', `there is no clear line to ${foes[0]!.name}`);
          attack = a;
          break;
        } catch (err) {
          why ??= err;
        }
      }
      if (!attack) throw why;
    }
  }
  const first = struck[0] ? t.view(struck[0]) : null;
  const from = (k: 'missed' | 'avenge' | 'met') => {
    if (!first) return false;
    if (k === 'missed') return talentFx(who).some((fx) => fx.mods.talent.missed && fx.caster.id === first.id);
    if (k === 'met') return !talentFx(who).some((fx) => fx.mods.talent.note === `near:${first.id}`);
    return Object.values(t.board().creatures).some(
      (o) => o.side === who.side && o.id !== whoId && talentFx(o).some((fx) => fx.mods.talent.note === 'struck' && fx.caster.id === first.id),
    );
  };
  if (use.needs?.includes('missed') && !from('missed')) t.fail('invalid', `${tal.name} is for a foe who missed you since your last turn`);
  if (use.needs?.includes('avenge') && !from('avenge')) t.fail('invalid', `${tal.name} is for a foe who hit an ally since your last turn`);
  if (use.needs?.includes('met') && !from('met')) t.fail('invalid', `${tal.name} is for a foe who came into reach since your last turn`);
  if (use.needs?.includes('beside') && first && !withinFt(who, first, 5)) t.fail('invalid', `${tal.name} is for a foe next to you`);
  if (use.bind && !talentFx(who).some((fx) => fx.mods.talent.condition === 'wound')) t.fail('invalid', `${who.name} has no wounds`);
  if (use.retry && !talentFx(who).some((fx) => fx.mods.talent.retry)) t.fail('invalid', `${who.name} has no save to try again`);

  /* ---- it is used ---- */
  t.scene({
    type: 'talent.used',
    creatureId: whoId,
    talentId: id,
    name: tal.name,
    targetIds: [...new Set([...struck, ...helped])],
    cost,
    ...(use.move ? { still: true } : {}),
  });
  if (tal.kind === 'activated' || tal.kind === 'long')
    t.live(whoId, { type: 'uses.spent', targetId: whoId, featureId: talentKey(id), used: 1, reason: tal.name });
  const stat = statOf(who, id, attack);
  const mod = statMod(who, stat);
  const longer = tal.tree === 'warding' && hasTalent(who, 'warding/lasting-wards') ? 1 : 0;
  const lasts = (l: Lasting): Lasting => (longer && typeof l.rounds === 'number' ? { ...l, rounds: l.rounds + longer } : l);

  if (jump) t.scene({ type: 'moved', creatureId: whoId, from: { ...who.pos }, path: [jump], costFt: 0 });
  for (const l of use.self ?? []) last(t, t.view(whoId), id, whoId, lasts(l), stat);
  if (use.clear) clear(t, whoId, use.clear);
  if (use.temp) tempUp(t, whoId, use.temp, mod, tal.name);
  if (use.recover) recover(t, whoId, Math.max(0, mod));
  if (use.retry) retries(t, whoId, use.retry);
  if (use.sweat) dose(t, who, id, whoId, -use.sweat);
  if (use.bind) {
    const roll = rollDice('1d20', t.rng).total + mod;
    const wound = talentFx(who).find((fx) => fx.mods.talent.condition === 'wound');
    if (wound && (use.bind === 'sure' || roll >= 12)) t.lose(whoId, wound.id, 'bound');
  }
  if (use.hold) {
    const holder = use.hold.on === 'ally' ? (helped[0] ?? whoId) : whoId;
    if (who.concentration) t.unfocus(whoId, `${who.name} turned to ${tal.name}`);
    const fxId = `${t.id()}-${id.replace('/', '-')}`;
    t.live(whoId, {
      type: 'concentration.started',
      targetId: whoId,
      concentration: { effectId: fxId, spellId: talentKey(id), name: tal.name, targets: [], endsAt: null },
    });
    holding(t, t.view(whoId), id, holder, use.hold.effect, stat, fxId);
  }
  if (use.allies)
    for (const h of helped) {
      const a = use.allies;
      if (a.raise) {
        if (t.view(h).hp === 0) t.heal(h, 1);
      }
      if (a.clear) clear(t, h, 'any');
      if (a.temp) tempUp(t, h, a.temp, mod, tal.name);
      if (a.recover) recover(t, h, Math.max(0, mod));
      if (a.retry) retries(t, h, 1);
      if (a.refresh) refresh(t, h);
      for (const l of a.effects ?? []) last(t, t.view(whoId), id, h, lasts(l), stat);
    }
  if (use.dash) t.scene({ type: 'action.taken', creatureId: whoId, action: 'dash', free: true });
  if (use.extra !== undefined && !use.extraOnHit) moveOn(t, whoId, id, use.extra);

  /* ---- its attacks, or its saves ---- */
  if (attack) {
    const how = cost === 'bonus' ? 'bonus' : null;
    if (struck.length === 1 && !use.area && !attack.talent?.magic && t.waits(whoId, struck[0]!, attack, how)) return;
    for (const [k, s] of struck.entries()) {
      const me = t.seek(whoId);
      const x = t.seek(s);
      if (!me || me.hp === 0 || !x || !isAlive(x) || x.death.dead || (x.hp === 0 && k > 0)) continue;
      if (k > 0 && use.hop && !withinFt(me, x, attack.reachFt ?? 5)) {
        const to = spotBeside(t.board(), me, x, attack.reachFt ?? 5, use.hop);
        if (to) t.scene({ type: 'moved', creatureId: whoId, from: { ...me.pos }, path: [to], costFt: 0 });
      }
      try {
        /* In an area, whoever stands close is caught like the rest. */
        const made = use.area && attack.kind === 'ranged' ? { ...attack, steady: true, rangeFt: [500, 500] as [number, number] } : attack;
        attackContext(t.board(), whoId, s, made);
        t.strike(whoId, s, made, k === 0 && !attack.talent?.magic ? how : 'talent');
      } catch (err) {
        if (k === 0) throw err;
      }
    }
  } else if (use.save || use.hit) {
    for (const s of struck) {
      if (use.save) t.ask(s, use.save.by, saveAgainst(t.view(whoId), id), tal.name, whoId, { op: 'talent', talentId: id, fail: use.save.fail });
      else if (use.hit!.unravel)
        t.ask(s, 'wis', saveAgainst(t.view(whoId), id) + (use.hit!.unravel === 'more' ? 3 : 0), tal.name, whoId, {
          op: 'talent',
          talentId: id,
          fail: use.hit!,
        });
      else outcome(t, whoId, id, s, use.hit!);
    }
  }
  if (use.hide && t.seek(whoId)?.hp) hide(t, whoId, use.hide);
}

function holding(t: Table, user: Creature, id: string, holderId: string, l: Lasting, stat: Ability, fxId: string) {
  const { more, less, hurt, ...rest } = l.mods;
  t.gain(holderId, {
    id: fxId,
    spellId: talentKey(id),
    name: l.name,
    caster: t.ref(user.id),
    concentration: true,
    conditions: [],
    mods: {
      talent: {
        ...rest,
        ...(more !== undefined ? { more: amount(user, stat, more) } : {}),
        ...(less !== undefined ? { less: amount(user, stat, less) } : {}),
        ...(hurt !== undefined ? { hurt: amount(user, stat, hurt) } : {}),
      },
    },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: null,
    tickOn: null,
  });
}

/** One of its spent talents of the short rest comes back: the highest. */
function refresh(t: Table, id: string) {
  const x = t.view(id);
  const spent = (x.talents?.taken ?? []).filter((k) => talent(k)?.kind === 'activated' && (x.usesSpent?.[talentKey(k)] ?? 0) > 0);
  const best = spent.sort((p, q) => talent(q)!.tier - talent(p)!.tier)[0];
  if (best) t.live(id, { type: 'uses.spent', targetId: id, featureId: talentKey(best), used: 0, reason: `${talent(best)!.name} is ready again` });
}

/* ------------------------------------------------------------------ */
/* An attack's own steps, called by the engine as it makes one.        */
/* ------------------------------------------------------------------ */

/** Before the roll: a decoy, or a turned mind. True: the attack strikes nothing. */
export function fooled(t: Table, a: Creature, x: Creature): boolean {
  if (talentFx(a).some((fx) => fx.mods.talent.wasted)) return true;
  const decoy = talentFx(x).find((fx) => fx.mods.talent.decoy);
  return !!decoy && !t.save(a.id, 'wis', decoy.mods.talent.decoy!, decoy.name);
}

/** After the roll, hit or miss: what it used up, and what a miss leaves. */
export function rolled(t: Table, a: Creature, x: Creature, attack: Attack, hit: boolean) {
  for (const [who, fx] of attack.talent?.spent ?? []) t.lose(who, fx, 'an attack used it');
  /* The target remembers who missed it (Riposte), its side who hit it (Rebuke), until the end of its next turn. */
  const memo = (holder: Creature, name: string, mods: TalentMods) => {
    const old = holder.effects.find((fx) => fx.name === name && fx.caster.id === a.id);
    if (old) t.lose(holder.id, old.id, 'again');
    t.gain(holder.id, {
      id: `${t.id()}-memo-${holder.id}`,
      spellId: 'talent:memo',
      name,
      caster: t.ref(a.id),
      concentration: false,
      conditions: [],
      mods: { talent: mods },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: t.clock() + 12,
      tickOn: null,
      untilTurnEnd: t.mark(),
    });
  };
  if (!hit && ['swords/riposte', 'swords/answering-steel'].some((k) => hasTalent(x, k)))
    memo(x, `Missed by ${a.name}`, { missed: true, ...(bothHands(a, attack) ? { swung: true } : {}) });
  if (hit && Object.values(t.board().creatures).some((o) => o.side === x.side && hasTalent(o, 'warding/rebuke')))
    memo(x, `Hit by ${a.name}`, { note: 'struck' });
}

/** The target's armour against a hit: rolled, with what else comes off, taken from the damage. */
export function soaked(t: Table, x: Creature, attack: Attack, records: DamageRecord[]): { records: DamageRecord[]; armour?: ArmourRoll } {
  const s = attack.talent?.soak;
  if (!s) return { records };
  const all = records.reduce((n, p) => n + p.applied, 0);
  let rolls: number[] = [];
  let sum = 0;
  if (s.armour) {
    const r = rollDice(s.armour, t.rng);
    rolls = keptRolls(r);
    sum = r.total;
    if (s.twice) {
      const again = rollDice(s.armour, t.rng);
      if (again.total > sum) ((sum = again.total), (rolls = keptRolls(again)));
    }
  }
  const off = sum + (s.plus ?? 0) + (s.less ?? 0);
  let cut = Math.min(all, off);
  const stopped = cut;
  if (!off && !attack.talent?.half) return { records };
  void x;
  return {
    records: records.map((p) => {
      const take = Math.min(p.applied, cut);
      cut -= take;
      return take ? { ...p, applied: p.applied - take } : p;
    }),
    armour: {
      ...(s.armour ? { dice: s.armour } : {}),
      rolls,
      ...(s.plus ? { plus: s.plus } : {}),
      ...(s.less ? { less: s.less } : {}),
      ...(attack.talent?.half ? { half: true } : {}),
      stopped,
    },
  };
}

/** A hit has landed: its talent's outcomes, its tag, wounds, and the passives of whoever made it. */
export function landed(t: Table, attackerId: string, targetId: string, attack: Attack, crit: boolean, dealt: number, chain = true) {
  const how = attack.talent;
  if (!how) return;
  for (const [who, fx] of how.onHit ?? []) t.lose(who, fx, 'the hit used it');
  const a = t.seek(attackerId);
  if (!a) return;
  const down = () => {
    const x = t.seek(targetId);
    return !x || !isAlive(x) || x.death.dead || x.hp === 0;
  };
  const dropped = down();
  const use = how.id ? useOf(how.id, !!how.linked) : null;
  if (!dropped) {
    if (crit)
      t.ask(targetId, 'con', WOUND_SAVE_BASE + (how.tree ? (a.talents?.mastery[how.tree] ?? 0) : 0), 'a wound', attackerId, {
        op: 'talent',
        talentId: how.id ?? '',
        wound: true,
      });
    if (use?.hit) outcome(t, attackerId, how.id!, targetId, use.hit);
    if (use?.save)
      t.ask(targetId, use.save.by, saveAgainst(a, how.id!, attack), talent(how.id!)!.name, attackerId, {
        op: 'talent',
        talentId: how.id!,
        fail: use.save.fail,
      });
    if (how.tag) tagged(t, a, targetId, how.tag, how.level ?? 1, how);
    if (how.tree === 'heavy' && hasTalent(a, 'heavy/ruin'))
      last(t, a, 'heavy/ruin', targetId, { name: 'Ruin', rounds: 1, mods: { bad: true, armour: -1 } }, 'str');
    /* Force Edge: an ally who holds it makes every hit of its side push. */
    const edge = Object.values(t.board().creatures).find((o) => o.side === a.side && talentFx(o).some((fx) => fx.mods.talent.edge && fx.caster.id === o.id));
    if (edge && edge.id !== attackerId)
      t.ask(targetId, 'str', saveAgainst(edge, 'warding/force-edge'), 'Force Edge', edge.id, {
        op: 'talent',
        talentId: 'warding/force-edge',
        fail: { push: 5 },
      });
  }
  if (use?.extraOnHit && use.extra !== undefined) moveOn(t, attackerId, how.id!, use.extra);
  if (!chain) return;
  /* Run Through: whoever stands right behind takes half. */
  if (how.tree === 'polearms' && dealt > 1 && hasTalent(a, 'polearms/run-through')) {
    const x = t.seek(targetId);
    const behind =
      x &&
      Object.values(t.board().creatures).find((o) => {
        if (o.id === targetId || !isHostile(a, o) || !upright(o) || !withinFt(x, o, 5)) return false;
        const u = { x: x.pos.x - a.pos.x, y: x.pos.y - a.pos.y };
        const v = { x: o.pos.x - x.pos.x, y: o.pos.y - x.pos.y };
        return (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) || 1) * (Math.hypot(v.x, v.y) || 1)) > 0.85;
      });
    if (behind) t.hurt(attackerId, behind.id, '0', Math.floor(dealt / 2), attack.damage[0]?.type ?? 'piercing');
  }
  if (use?.follow && dropped) {
    const me = t.view(attackerId);
    const next = Object.values(t.board().creatures).find((o) => o.id !== targetId && isHostile(me, o) && upright(o) && withinFt(me, o, attack.reachFt ?? 5));
    const base = me.attacks.find((x) => x.id === attack.id);
    if (next && base) {
      const con = Math.max(0, statMod(me, 'con'));
      t.strike(attackerId, next.id, { ...base, damage: base.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus + con } : d)) }, 'talent');
    }
  }
}

/** What a tag leaves behind. */
function tagged(t: Table, a: Creature, targetId: string, tag: TalentTag, level: number, how: TalentAttack) {
  const id = how.id ?? (tag === 'cold' ? 'elements/icy-strikes' : 'elements/firebrand');
  const x = t.view(targetId);
  if (tag === 'fire') last(t, a, id, targetId, burning(2), 'int');
  if (tag === 'cold') last(t, a, id, targetId, chilled(1), 'int');
  if (tag === 'venom') dose(t, a, id, targetId, level);
  if (tag === 'shadow') last(t, a, id, targetId, hexed(1), 'cha');
  if (tag === 'radiant' && (x.creatureType === 'undead' || x.creatureType === 'fiend'))
    last(t, a, id, targetId, { name: 'Exposed', rounds: 1, mods: { bad: true, condition: 'exposed' } }, 'wis');
  if (tag === 'storm' && level > 1)
    t.ask(targetId, 'con', saveAgainst(a, id), level > 2 ? 'Stunned' : 'Jolted', a.id, {
      op: 'talent',
      talentId: id,
      fail: level > 2 ? { effects: [{ name: 'Stunned', rounds: 1, mods: { bad: true }, condition: 'stunned' }] } : { effects: [jolted()] },
    });
}

/** A talent's save has been rolled. */
export function savedOrNot(
  t: Table,
  targetId: string,
  success: boolean,
  then: Extract<SaveOutcome, { op: 'talent' }>,
  sourceId: string | null,
  ability?: Ability,
) {
  const x = t.seek(targetId);
  if (!x) return;
  if (then.shed) {
    if (!success) return;
    const fx = talentFx(x).find((f) => f.id === then.shed);
    if (!fx) return;
    if (fx.mods.talent.condition === 'poisoned') {
      const n = (fx.mods.talent.doses ?? 1) - 1;
      t.lose(targetId, fx.id, n ? 'a dose shaken off' : 'the poison is gone');
      if (n) t.gain(targetId, { ...structuredClone(fx), id: `${t.id()}-poisoned`, mods: { talent: { ...fx.mods.talent, doses: n } } });
    } else t.lose(targetId, fx.id, 'saved');
    return;
  }
  if (success) return;
  if (then.wound) return giveWound(t, targetId);
  const a = sourceId ? t.seek(sourceId) : null;
  if (a && then.fail) outcome(t, a.id, then.talentId, targetId, then.fail, ability ? { ability, dc: saveAgainst(a, then.talentId) } : undefined);
  /* Lingering Doubt: 2 less on its next save against anyone. */
  if (a && hasTalent(a, 'veiling/lingering-doubt'))
    last(t, a, 'veiling/lingering-doubt', targetId, { name: 'Lingering Doubt', rounds: 2, mods: { bad: true, saves: -2, once: true } }, 'cha');
}

/** Its turn starts: what burns and poisons it, and the storms it stands in. */
export function turnStarts(t: Table, id: string) {
  const who = t.seek(id);
  if (!who || who.hp === 0) return;
  for (const fx of talentFx(who)) {
    if (fx.mods.talent.condition === 'burning') t.hurt(fx.caster.id, id, '1d4', 0, 'fire');
    if (fx.mods.talent.condition === 'poisoned') t.hurt(fx.caster.id, id, '0', 1, 'poison');
  }
  for (const o of Object.values(t.board().creatures)) {
    if (o.id === id || !isHostile(o, who) || !upright(o) || !withinFt(o, who, 5)) continue;
    const eye = talentFx(o).find((fx) => fx.mods.talent.eye);
    if (!eye) continue;
    t.ask(id, 'con', eye.mods.talent.eye!, eye.name, o.id, { op: 'talent', talentId: 'elements/eye-of-the-storm', fail: { effects: [chilled(1)] } });
    if (eye.mods.talent.eyeDice) t.hurt(o.id, id, eye.mods.talent.eyeDice, 0, 'cold');
  }
  /* Who already stands in a spear's reach has not come into it (Receive Charge looks for the others next turn). */
}

/** Its turn ends: it bleeds if it moved or struck, and fights the poison; and who is near is remembered (Receive Charge). */
export function turnEnds(t: Table, id: string) {
  const who = t.seek(id);
  if (!who) return;
  for (const fx of talentFx(who)) {
    if (fx.mods.talent.condition === 'bleeding' && (who.turn.movementUsedFt > 0 || who.turn.attacksMade > 0)) t.hurt(fx.caster.id, id, '1d4', 0, 'slashing');
    if (fx.mods.talent.condition === 'poisoned' && fx.mods.talent.retry)
      t.ask(id, 'con', fx.mods.talent.retry.dc, 'Poisoned', fx.caster.id, { op: 'talent', talentId: fx.spellId.slice(7), shed: fx.id });
  }
  if (!hasTalent(who, 'polearms/receive-charge') || (who.usesSpent?.[talentKey('polearms/receive-charge')] ?? 0) > 0) return;
  const reach = Math.max(5, ...who.attacks.filter((a) => a.talent?.tree === 'polearms' && a.kind === 'melee').map((a) => a.reachFt ?? 5));
  for (const fx of talentFx(who)) if (fx.mods.talent.note?.startsWith('near:')) t.lose(id, fx.id, 'a new turn');
  for (const o of Object.values(t.board().creatures)) {
    if (!isHostile(who, o) || !upright(o) || !withinFt(who, o, reach)) continue;
    t.gain(id, {
      id: `${t.id()}-near-${o.id}`,
      spellId: 'talent:memo',
      name: `${o.name} was in reach`,
      caster: t.ref(o.id),
      concentration: false,
      conditions: [],
      mods: { talent: { note: `near:${o.id}` } },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: t.clock() + 60,
      tickOn: null,
    });
  }
}

/** Where a creature held by someone may not go. */
export function leashed(b: Board, who: Creature, path: Cell[]): string | null {
  for (const fx of talentFx(who)) {
    const kind = fx.mods.talent.leash;
    if (!kind) continue;
    const from = b.creatures[fx.caster.id];
    const at = (p: Cell): Body => ({ pos: p, sizeFt: who.sizeFt });
    const nearer = (o: Creature) => path.some((p) => distanceFt(at(p), o) < distanceFt(who, o));
    if (kind === 'anyone') {
      if (Object.values(b.creatures).some((o) => isHostile(who, o) && upright(o) && nearer(o))) return `${who.name} cannot come closer to a foe (${fx.name})`;
    } else if (!from || !upright(from)) continue;
    else if (kind === 'closer' && nearer(from)) return `${who.name} cannot come closer to ${from.name} (${fx.name})`;
    else if (kind === 'apart' && !withinFt(who, from, 5) && path.some((p) => withinFt(at(p), from, 5)))
      return `${who.name} cannot come next to ${from.name} (${fx.name})`;
    else if (kind === 'stay' && withinFt(who, from, 5) && path.some((p) => !withinFt(at(p), from, 5)))
      return `${who.name} cannot leave ${from.name} (${fx.name})`;
  }
  return null;
}
