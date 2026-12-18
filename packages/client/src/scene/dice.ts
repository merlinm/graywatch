/*
 * The dice a batch of live events rolled, ready to be shown rolling on the
 * map. Nothing here rolls: every die is one the server already rolled, read
 * back from the events, so what lands is what the log says.
 */

import type { Board } from '@graywatch/engine';
import type { StoredEvent } from '../api';

export interface ShownDie {
  sides: number;
  value: number;
  /** Rolled but not counted: the lower d20 of advantage, a die a keep-rule dropped. */
  dropped?: boolean;
}

export interface Throw {
  id: number;
  label: string;
  dice: ShownDie[];
  /** What the dice came to: "18 vs AC 15 · hit", "11 fire". */
  result: string;
  tone: 'good' | 'bad' | 'plain';
  /** The account whose seat at the table the dice come from (null: the GM's). */
  by: string | null;
  /** The creature the roll is for, if any: the GM's creatures each throw from a seat of their own. */
  from: string | null;
  /** From the dice roller (a roll asked for by hand): its caption names only who threw. */
  plain?: boolean;
}

let next = 1;

/** The sides of each die in a roll: `dice` is its expression ("2d6", "1d8+1d6"), `count` how many were rolled (a critical hit doubles them). */
export function sidesOf(dice: string, count: number): number[] {
  const terms = [...dice.matchAll(/(\d*)d(\d+|%)/g)].map((m) => ({ n: m[1] ? Number(m[1]) : 1, sides: m[2] === '%' ? 100 : Number(m[2]) }));
  if (!terms.length) return [];
  const base = terms.reduce((a, t) => a + t.n, 0);
  const times = base > 0 && count >= base * 2 ? 2 : 1;
  const out: number[] = [];
  terms.forEach((t, i) => {
    /* Extra dice past doubling (Savage Attacks) are the first term's. */
    const extra = i === 0 ? Math.max(0, count - base * times) : 0;
    for (let k = 0; k < t.n * times + extra; k++) out.push(t.sides);
  });
  return out.slice(0, count);
}

const d20 = (roll: { mode: string; rolls: number[]; natural: number; lucky?: boolean }): ShownDie[] => {
  let used = false;
  /* The die that counted is the natural; with Lucky, the last (the reroll). */
  const keep = roll.lucky ? roll.rolls.length - 1 : -1;
  return roll.rolls.map((v, i) => {
    const counts = keep >= 0 ? i === keep : !used && v === roll.natural;
    if (counts) used = true;
    return { sides: 20, value: v, dropped: !counts };
  });
};

const bonus = (b: { dice: string; rolls: number[] }[] | undefined): ShownDie[] =>
  (b ?? []).flatMap((x) => sidesOf(x.dice, x.rolls.length).map((sides, i) => ({ sides, value: x.rolls[i]! })));

/**
 * The throws in a batch of live events, those `shows` lets through: it is
 * given the creature the dice were rolled for (null for a plain roll), and
 * the account that rolled them when the events say.
 */
export function throwsFor(events: StoredEvent[], board: Board, shows: (creatureId: string | null, by: string | null) => boolean): Throw[] {
  const out: Throw[] = [];
  const name = (id: string | null | undefined) => (id && board.creatures[id]?.name) || 'Someone';
  /* Who rolls for a creature: its player, or the GM. */
  const whose = (id: string | null | undefined) => (id && board.creatures[id]?.controller) || null;
  /* Who acted in this batch: damage and healing are theirs. */
  let actor: string | null = null;
  const damage = new Map<string, { t: Throw; hit: number }>();
  const saves = new Map<string, { t: Throw; saved: number; failed: number }>();

  for (const e of events) {
    const p = e.payload;
    switch (e.type) {
      case 'spell.cast': {
        actor = p.casterId;
        if (p.pool?.rolls?.length && shows(p.casterId, null))
          out.push({
            id: next++,
            by: whose(p.casterId),
            from: p.casterId ?? null,
            label: `${name(p.casterId)}: hit points the spell can reach`,
            dice: sidesOf(p.pool.dice, p.pool.rolls.length).map((sides, i) => ({ sides, value: p.pool.rolls[i] })),
            result: `${p.pool.total} HP`,
            tone: 'plain',
          });
        break;
      }
      case 'attack.rolled': {
        actor = p.attackerId;
        if (!shows(p.attackerId, null)) break;
        const hit = p.outcome !== 'miss';
        out.push({
          id: next++,
          by: whose(p.attackerId),
          from: p.attackerId ?? null,
          label: `${name(p.attackerId)} attacks ${p.mirror?.struck ? 'a duplicate of ' : ''}${name(p.targetId)}`,
          dice: [...d20(p.roll), ...bonus(p.bonusDice)],
          result: `${p.total} vs AC ${p.targetAc} · ${p.outcome === 'crit' ? 'critical hit' : hit ? 'hit' : 'miss'}`,
          tone: hit ? 'good' : 'bad',
        });
        break;
      }
      case 'damage.dealt': {
        const src = p.sourceId ?? actor;
        const parts = (p.parts as { type: string; dice: string; rolls: number[]; raw: number }[]).filter((x) => x.rolls.length);
        if (!parts.length || !shows(src, null)) break;
        /* An area's damage is rolled once for everyone in it: show it once. */
        const key = `${src}|${JSON.stringify(parts.map((x) => [x.dice, x.rolls]))}`;
        const raw = parts.reduce((a, x) => a + x.raw, 0);
        const types = [...new Set(parts.map((x) => x.type))].join(' and ');
        const had = damage.get(key);
        if (had) {
          had.t.label = `${name(src)}: damage to ${++had.hit} creatures`;
          break;
        }
        const t: Throw = {
          id: next++,
          by: whose(src),
          from: src ?? null,
          label: `${name(src)}: damage to ${name(p.targetId)}`,
          dice: parts.flatMap((x) => sidesOf(x.dice, x.rolls.length).map((sides, i) => ({ sides, value: x.rolls[i]! }))),
          result: `${raw} ${types}`,
          tone: 'plain',
        };
        damage.set(key, { t, hit: 1 });
        out.push(t);
        break;
      }
      case 'save.rolled': {
        if (!p.roll || !shows(p.targetId, null)) break;
        /* Many creatures saving against one thing roll together. */
        const key = `${p.ability}|${p.dc}|${p.label ?? ''}`;
        const had = saves.get(key);
        const dice = [...d20(p.roll), ...bonus(p.bonusDice)];
        if (had) {
          had.t.dice.push(...dice);
          if (p.success) had.saved++;
          else had.failed++;
          had.t.label = `${p.ability.toUpperCase()} saves`;
          had.t.result = `DC ${p.dc} · ${had.saved} saved, ${had.failed} failed`;
          had.t.tone = 'plain';
          break;
        }
        const t: Throw = {
          id: next++,
          by: whose(p.targetId),
          from: p.targetId ?? null,
          label: `${name(p.targetId)}: ${p.ability.toUpperCase()} save`,
          dice,
          result: `${p.total} vs DC ${p.dc} · ${p.success ? 'saved' : 'failed'}`,
          tone: p.success ? 'good' : 'bad',
        };
        saves.set(key, { t, saved: p.success ? 1 : 0, failed: p.success ? 0 : 1 });
        out.push(t);
        break;
      }
      case 'death.save': {
        if (!p.roll || !shows(p.creatureId, null)) break;
        const n = p.roll.natural;
        out.push({
          id: next++,
          by: whose(p.creatureId),
          from: p.creatureId ?? null,
          label: `${name(p.creatureId)}: death save`,
          dice: d20(p.roll),
          result: n === 20 ? 'back on their feet' : n >= 10 ? `success (${p.successes} of 3)` : `failure (${p.failures} of 3)`,
          tone: n >= 10 ? 'good' : 'bad',
        });
        break;
      }
      case 'hp.healed': {
        if (!p.roll?.rolls?.length || !shows(actor ?? p.targetId, null)) break;
        out.push({
          id: next++,
          by: whose(actor ?? p.targetId),
          from: actor ?? p.targetId ?? null,
          label: `${name(p.targetId)} is healed`,
          dice: sidesOf(p.roll.dice, p.roll.rolls.length).map((sides, i) => ({ sides, value: p.roll.rolls[i] })),
          result: `+${p.amount} HP`,
          tone: 'good',
        });
        break;
      }
      case 'dice.rolled': {
        if (!shows(p.creatureId, p.by)) break;
        const dice: ShownDie[] = [];
        for (const t of p.terms as { sides?: number; rolls?: number[]; kept?: number[] }[])
          if (t.sides && t.rolls) t.rolls.forEach((v, i) => dice.push({ sides: t.sides!, value: v, dropped: !t.kept?.includes(i) }));
        if (!dice.length) break;
        out.push({
          id: next++,
          by: p.by ?? whose(p.creatureId),
          from: p.creatureId ?? null,
          plain: true,
          label: p.label ? `${p.creatureId ? `${name(p.creatureId)}: ` : ''}${p.label}` : `${p.creatureId ? `${name(p.creatureId)} rolls ` : ''}${p.expr}`,
          dice,
          result: String(p.total),
          tone: 'plain',
        });
        break;
      }
    }
  }
  return out;
}
