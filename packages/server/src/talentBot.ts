/*
 * What the demo bot weighs for a character of the talents ruleset: each
 * attack and talent it has, with a rough worth in hit points. Simple sums,
 * no looking ahead.
 */

import { distanceFt, isAlive, talents, withinFt, type Attack, type Board, type Creature, type SceneIntent } from '@graywatch/engine';
import type { Option } from './demoBot';

const DIST = new Map<string, number[]>();
/** The chance of each total of some dice. */
function chances(dice: string): number[] {
  const had = DIST.get(dice);
  if (had) return had;
  let out = [1];
  const [n, d] = dice.split('d').map(Number) as [number, number | undefined];
  if (d === undefined) out = [...Array<number>(n).fill(0), 1];
  else
    for (let k = 0; k < n; k++) {
      const next = Array<number>(out.length + d).fill(0);
      out.forEach((p, sum) => {
        for (let f = 1; f <= d; f++) next[sum + f]! += p / d;
      });
      out = next;
    }
  DIST.set(dice, out);
  return out;
}

const mean = (dice: string) => chances(dice).reduce((s, p, k) => s + p * k, 0);

/** What gets through on average: dice and bonus, less armour's roll and what else comes off. */
export function through(dice: string, bonus: number, armour: string | undefined, less: number, half = false): number {
  const a = chances(dice);
  const b = armour ? chances(armour) : [1];
  let sum = 0;
  a.forEach((p, x) => p && b.forEach((q, y) => q && (sum += p * q * Math.max(0, (half ? Math.floor((x + bonus) / 2) : x + bonus) - y - less))));
  return sum;
}

const chanceToHit = (toHit: number, ac: number) => Math.min(0.95, Math.max(0.05, (21 - (ac - toHit)) / 20));

/** What an attack is worth against a creature, armour and all. */
export function attackWorth(board: Board, me: Creature, t: Creature, attack: Attack): number {
  const { attack: a, disadvantage } = talents.talentRoll(board, me, t, attack);
  const p = chanceToHit(a.toHit, t.ac);
  const soak = a.talent?.soak ?? {};
  const d = a.damage[0]!;
  const close = attack.kind === 'ranged' && !attack.steady && Object.values(board.creatures).some((o) => o.side !== me.side && o.hp > 0 && withinFt(o, me, 5));
  return (disadvantage.length || close ? p * p : p) * through(d.dice, d.bonus, soak.armour, (soak.less ?? 0) + (soak.plus ?? 0), a.talent?.half);
}

const WORTH: Record<string, number> = { dazed: 2, bleeding: 2.5, burning: 3.5, chilled: 0.5, hexed: 1, jolted: 3, exposed: 1, poisoned: 2 };

/** What so many steps off its weapon take from a foe's best hit. */
function stepsOff(t: Creature, steps: number): number {
  const best = Math.max(0, ...t.attacks.map((a) => mean(a.damage[0]?.dice ?? '1')));
  const a = t.attacks.find((x) => mean(x.damage[0]?.dice ?? '1') === best);
  return a?.damage[0] ? best - mean(talents.stepDice(a.damage[0].dice, -steps)) : 0;
}

/** What a lasting effect is worth on a foe. */
function harm(l: talents.Lasting, mod: number, t: Creature, company: boolean): number {
  const m = l.mods;
  /* What only its allies can use is worth nothing alone. */
  if (m.others && !company) return 0;
  const rounds = typeof l.rounds === 'number' ? Math.min(2, l.rounds) : 1;
  let v = m.condition ? (WORTH[m.condition] ?? 0) : 0;
  if (l.condition === 'stunned') v += 6;
  if (m.armour) v += -1.2 * m.armour * rounds;
  if (m.step) v += m.step < 0 ? 0.65 * stepsOff(t, -m.step) * rounds : -m.step * rounds;
  if (m.more) v += (m.more === '-stat' ? mod : -Number(m.more)) * 0.6 * rounds;
  if (m.toHit) v += -0.5 * m.toHit * rounds;
  if (m.hitMe && m.condition !== 'dazed') v += 0.6 * m.hitMe * rounds;
  if (m.hurt) v += 0.6 * mod;
  if (m.unshielded) v += 2;
  if (m.wasted) v += 5;
  if (m.short) v += 1;
  if (l.speed || m.leash) v += 0.7;
  return v;
}

function outcomeWorth(o: talents.Outcome | undefined, mod: number, t: Creature, company: boolean): number {
  if (!o || (o.ifDazed && !talents.underCondition(t, 'dazed'))) return 0;
  return (
    (o.effects ?? []).reduce((s, l) => s + harm(l, mod, t, company), 0) +
    (o.prone && !t.conditions.includes('prone') ? 2.5 : 0) +
    (o.push ? 0.5 : 0) +
    (o.bleedOut && talents.underCondition(t, 'bleeding') ? 2.5 : 0) +
    (o.doses ?? 0) * 1.5 +
    (o.unravel && t.concentration ? 4 : 0)
  );
}

/** What it is worth to a friend with so many foes about it. */
function good(l: talents.Lasting, mod: number, foesNear: number): number {
  const m = l.mods;
  const rounds = typeof l.rounds === 'number' ? Math.min(2.5, l.rounds) : 1;
  const hits = 0.6 * (m.once ? Math.min(1, foesNear) : foesNear) * rounds;
  let v = 0;
  if (m.less) v += hits * (m.less === 'stat' ? mod : Number(m.less));
  if (m.blow) v += hits * 1.3 * m.blow.steps;
  if (m.armour) v += hits * m.armour;
  if (m.twice) v += hits * 2;
  if (m.air) v += hits * 3;
  if (m.hitMe) v += -0.05 * m.hitMe * 6 * foesNear * rounds;
  if (l.ac) v += 0.05 * l.ac * 6 * foesNear * rounds;
  if (m.more) v += 0.6 * (m.more === 'stat' ? mod : Number(m.more)) * (m.once ? 1 : rounds);
  if (m.step) v += m.step * 0.6 * rounds;
  if (m.level) v += 2.5;
  if (m.decoy) v += foesNear * 2;
  if (m.eye) v += foesNear * 1.5;
  if (m.reach || m.hedge) v += 0.5;
  if (m.floor) v += 0;
  return v;
}

const failChance = (t: Creature, by: keyof Creature['abilities'], dc: number) => {
  const bonus = Math.floor((t.abilities[by] - 10) / 2) + (t.saveProfs.includes(by) ? t.profBonus : 0) + (t.auraSave ?? 0);
  return Math.min(0.95, Math.max(0.05, (dc - 1 - bonus) / 20));
};

const mean0 = (dice: string | undefined, mod: number) => (dice ? mean(dice) + Math.max(0, mod) : 0);
const statOf = (me: Creature, id: string) => Math.max(1, talents.statMod(me, talents.talent(id)?.stat ?? 'str'));

/** Friends a talent would help most, and what that is worth. */
function helpFor(board: Board, me: Creature, use: talents.TalentUse, mod: number, foes: Creature[], allies: Creature[]): { ids: string[]; worth: number } {
  const a = use.allies ?? (use.hold?.on === 'ally' ? { count: 1 as const, ft: 60, effects: [use.hold.effect] } : null);
  if (!a) return { ids: [], worth: 0 };
  const self = 'self' in a && a.self;
  const worth = (o: Creature) => {
    const near = foes.filter((f) => withinFt(f, o, 10)).length;
    let v = 0;
    if ('raise' in a && a.raise) return o.hp === 0 ? 14 : 0;
    if (o.hp <= 0) return 0;
    if ('temp' in a && a.temp) v += Math.max(0, mean0(a.temp, mod) - o.tempHp) * (near || o.hp < o.maxHp ? 0.8 : 0.3);
    if ('recover' in a && a.recover && talents.recoveriesLeft(o)) v += Math.min(o.maxHp - o.hp, o.maxHp / 4 + mod);
    if ('clear' in a && a.clear && talents.talentFx(o).some((fx) => fx.mods.talent.bad && fx.mods.talent.condition !== 'wound')) v += 2;
    if ('retry' in a && a.retry && talents.talentFx(o).some((fx) => fx.mods.talent.retry)) v += 2;
    if ('refresh' in a && a.refresh && Object.keys(o.usesSpent ?? {}).some((k) => k.startsWith('talent:') && o.usesSpent![k])) v += 3;
    for (const l of a.effects ?? []) if (!o.effects.some((fx) => fx.name === l.name)) v += good(l, mod, near);
    return v;
  };
  const able = allies
    .filter((o) => (o.id === me.id ? self || use.hold : withinFt(me, o, a.ft)) && !o.death.dead)
    .map((o) => ({ id: o.id, v: worth(o) }))
    .sort((p, q) => q.v - p.v);
  void board;
  const some = a.count === 'all' ? able.filter((x) => allies.find((o) => o.id === x.id)!.hp > 0) : able.slice(0, a.count).filter((x) => x.v > 0);
  return { ids: some.map((x) => x.id), worth: some.reduce((s, x) => s + x.v, 0) };
}

/** What using it does for its user. */
function selfWorth(me: Creature, use: talents.TalentUse, mod: number, foes: Creature[]): number {
  const near = foes.filter((f) => withinFt(f, me, 10)).length;
  let v = 0;
  for (const l of use.self ?? []) if (!me.effects.some((fx) => fx.name === l.name && !l.mods.once && l.rounds !== 1)) v += good(l, mod, Math.max(near, 0.5));
  if (use.hold?.on === 'self' && !me.concentration) v += good(use.hold.effect, mod, near) + 1;
  if (use.temp) v += Math.max(0, mean0(use.temp, mod) - me.tempHp) * (near ? 0.9 : 0.4);
  if (use.recover && me.hp < me.maxHp * 0.6) v += Math.min(me.maxHp - me.hp, me.maxHp / 4 + mod);
  if (use.recover && me.hp >= me.maxHp * 0.6) v -= 3;
  if (use.clear && talents.talentFx(me).some((fx) => ['burning', 'bleeding'].includes(fx.mods.talent.condition ?? ''))) v += 2;
  if (use.retry && talents.talentFx(me).some((fx) => fx.mods.talent.retry)) v += 2;
  if (use.sweat && talents.underCondition(me, 'poisoned')) v += 2;
  if (use.hide) v += 1;
  if (use.extra) v += 0.2;
  if (use.self?.some((l) => l.mods.floor) && me.hp < me.maxHp / 4) v += 8;
  return v;
}

const active = (me: Creature) =>
  (me.talents?.taken ?? []).flatMap((id) => {
    const use = talents.useOf(id, talents.linkMet(talents.talent(id)!, me.talents!.ranks));
    return use ? [{ id, use, kind: talents.talent(id)!.kind }] : [];
  });

/** The ways it can spend its action. */
export function talentOptions(board: Board, me: Creature, foes: Creature[], allies: Creature[]): Option[] {
  const company = allies.some((o) => o.id !== me.id && o.hp > 0);
  const out: Option[] = me.attacks.map((a) => ({
    rangeFt: a.kind === 'melee' ? (a.reachFt ?? 5) : (a.rangeFt?.[0] ?? 30),
    melee: a.kind === 'melee',
    intent: (t) => ({ type: 'attack', attackerId: me.id, targetId: t.id, attackId: a.id }),
    value: (t) => attackWorth(board, me, t, a),
  }));
  /* From afar, a shot that costs the move lets a foe walk up and strike; one that moves away from a foe spares it that. */
  const blow = (f: Creature) => Math.max(0, ...f.attacks.filter((a) => a.kind === 'melee').map((a) => attackWorth(board, f, me, a)));
  const held = foes.filter((f) => withinFt(f, me, reachOf(f)));
  const coming = held.length ? [] : foes.filter((f) => distanceFt(me, f) <= reachOf(f) + f.speedFt + 5);
  const caught = 0.6 * Math.max(0, ...coming.map(blow));
  const freed = 0.6 * Math.max(0, ...held.map(blow));
  for (const { id, use, kind } of active(me)) {
    if ((use.cost ?? 'action') !== 'action' || use.bind || (!use.attack && !use.save && !use.hit && !use.allies && !use.self)) continue;
    if (talents.talentRefused(board, me, id)) continue;
    const mod = statOf(me, id);
    const help = helpFor(board, me, use, mod, foes, allies);
    const own = selfWorth(me, use, mod, foes);
    /* What a rest gives back is worth using, a little less readily. */
    const thrift = kind === 'long' ? 0.8 : 1;
    if (!use.attack && !use.save && !use.hit) {
      const worth = help.worth + own;
      if (worth > 0)
        out.push({
          rangeFt: 500,
          melee: false,
          intent: () => ({ type: 'talent.use', creatureId: me.id, talentId: id, targetIds: help.ids }),
          value: () => worth * thrift,
        });
      continue;
    }
    const after = (t: Creature, a: Attack | null) => {
      const save = use.save ? failChance(t, use.save.by, talents.saveAgainst(me, id, a)) * outcomeWorth(use.save.fail, mod, t, company) : 0;
      return (
        save +
        outcomeWorth(use.hit, mod, t, company) +
        (use.tag ? { fire: 3, cold: 0.5, storm: 1, radiant: 0.5, venom: 1.5 * (use.level ?? 1), shadow: 1 }[use.tag] : 0)
      );
    };
    const each = (t: Creature, a: Attack | null) => (a ? attackWorth(board, me, t, a) + chanceToHit(a.toHit, t.ac) * after(t, a) : after(t, null));
    const others = (t: Creature, a: Attack | null) => {
      if (use.area)
        return talents
          .caught(board, me, use, t)
          .filter((x) => x !== t.id)
          .map((x) => board.creatures[x]!);
      if (!use.foes || use.foes < 2) return [];
      const reach = (a?.reachFt ?? 5) + (use.hop ?? 0);
      const more = foes.filter(
        (o) => o.id !== t.id && (use.near ? withinFt(o, t, use.near) : a?.kind === 'melee' ? withinFt(o, me, reach) : withinFt(o, me, a?.rangeFt?.[0] ?? 60)),
      );
      return more.slice(0, use.foes - 1);
    };
    for (const a of use.attack ? talents.talentAttacks(me, id) : [null]) {
      const range =
        use.area?.from === 'user'
          ? use.area.ft
          : a
            ? a.kind === 'melee'
              ? (a.reachFt ?? 5) + (use.leap ?? 0)
              : (a.rangeFt?.[0] ?? 60)
            : use.area?.from === 'line'
              ? use.area.ft
              : (use.rangeFt ?? 60);
      out.push({
        rangeFt: range,
        melee: range <= 10 || a?.kind === 'melee',
        intent: (t): SceneIntent => {
          const more = use.area ? [] : others(t, a).map((x) => x.id);
          return {
            type: 'talent.use',
            creatureId: me.id,
            talentId: id,
            targetIds: [t.id, ...more, ...help.ids],
            ...(a && !a.id.startsWith('talent:') ? { attackId: a.id } : {}),
          };
        },
        value: (t) => {
          const rest = others(t, a);
          const twice = use.twice && !rest.length ? each(t, a) : 0;
          return (
            (each(t, a) + twice + rest.reduce((s, x) => s + each(x, a), 0) + own + help.worth) * thrift -
            (a?.kind === 'ranged' ? (use.move ? caught : 0) - (use.extra !== undefined ? freed : 0) : 0)
          );
        },
      });
    }
  }
  /* What does nothing for anyone now is not worth its action (no foe in sight: they still say how near it wants to be). */
  return foes.length ? out.filter((o) => foes.some((f) => o.value(f) > 0)) : out;
}

/** What it may do besides: talents that take a bonus action or nothing, best first, then its second weapon. */
export function talentHelp(board: Board, me: Creature, foes: Creature[], allies: Creature[]): SceneIntent[] {
  const out: { v: number; intent: SceneIntent }[] = [];
  for (const { id, use } of active(me)) {
    if ((use.cost ?? 'action') === 'action' || talents.talentRefused(board, me, id)) continue;
    const mod = statOf(me, id);
    if (use.attack) {
      const a = talents.talentAttacks(me, id)[0];
      const t = foes.find((f) => a && withinFt(f, me, a.reachFt ?? 5));
      if (a && t) out.push({ v: attackWorth(board, me, t, a) + 1, intent: { type: 'talent.use', creatureId: me.id, talentId: id, targetIds: [t.id] } });
      continue;
    }
    const help = helpFor(board, me, use, mod, foes, allies);
    /* Taking up another thing to concentrate on would end the first. */
    if (use.hold && me.concentration) continue;
    /* What helps for a moment waits until there is something to help with. */
    const v = help.worth + selfWorth(me, use, mod, foes) + (use.save && use.area ? talents.caught(board, me, use, null).length : 0);
    if (use.move && me.turn.actionUsed === false) continue;
    if (v > 1.5) out.push({ v, intent: { type: 'talent.use', creatureId: me.id, talentId: id, targetIds: help.ids } });
  }
  const off = me.traits?.offHand;
  if (off && me.turn.attacksMade > 0 && !me.turn.bonusUsed)
    for (const t of foes.filter((f) => isAlive(f)).sort((p, q) => p.hp - q.hp)) {
      const a = me.attacks.find((x) => x.id === off.attackId);
      if (a && distanceFt(me, t) <= (a.reachFt ?? 5) + 2)
        out.push({ v: attackWorth(board, me, t, a), intent: { type: 'attack', attackerId: me.id, targetId: t.id, attackId: a.id, offHand: true } });
    }
  return out.sort((p, q) => q.v - p.v).map((x) => x.intent);
}

/** How far a creature strikes in melee. */
const reachOf = (c: Creature) => Math.max(5, ...c.attacks.filter((a) => a.kind === 'melee').map((a) => a.reachFt ?? 5));

/**
 * Its action spent, one that fights best from afar backs off with what it has
 * left to walk: how good a place is, up to where no foe could walk up and
 * strike. Null: it stays (it fights hand to hand, or walking off would give a
 * foe a free strike).
 */
export function backingOff(board: Board, me: Creature, foes: Creature[]): ((pos: Creature['pos']) => number) | null {
  const near = foes.filter((f) => reachOf(f) + f.speedFt + 5 > distanceFt(me, f));
  if (!near.length || (!me.turn.disengaged && foes.some((f) => withinFt(f, me, reachOf(f))))) return null;
  const fresh = { ...me, turn: { ...me.turn, actionUsed: false, attacksMade: 0 } };
  const options = talentOptions({ ...board, creatures: { ...board.creatures, [me.id]: fresh } }, fresh, foes, []);
  const target = near.reduce((p, q) => (distanceFt(me, q) < distanceFt(me, p) ? q : p));
  const best = options.reduce<Option | null>((p, o) => (!p || o.value(target) > p.value(target) ? o : p), null);
  if (!best || best.melee || best.rangeFt < 30) return null;
  const far = Math.min(best.rangeFt, Math.max(...foes.map((f) => reachOf(f) + f.speedFt + 5)));
  return (pos) => Math.min(far, ...foes.map((f) => distanceFt({ pos, sizeFt: me.sizeFt }, f)));
}
