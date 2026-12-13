/*
 * Combat effects drawn over the map: projectiles for ranged attacks and
 * darts, a clash of swords on whoever a melee attack is aimed at, bolts of
 * lightning, fireballs, and numbers that float up from a creature when it
 * is hurt or healed. Made only from events that arrive live (never from history), and
 * only from what the viewer's events already say: a player sees damage
 * numbers because the log shows them too.
 */

import { spell, spellArea, type Board, type Cell } from '@graywatch/engine';
import type { StoredEvent } from '../api';

export type Fx =
  | { id: number; kind: 'shot'; from: Cell; to: Cell; style: 'arrow' | 'thrown' | 'bolt' | 'dart'; delay: number; duration: number }
  | { id: number; kind: 'float'; at: Cell; text: string; tone: 'damage' | 'crit' | 'heal' | 'miss'; delay: number; rise: number }
  /** A bolt of lightning down a line (Lightning Bolt): `hits` are where it struck someone. */
  | { id: number; kind: 'lightning'; from: Cell; to: Cell; hits: Cell[]; seed: number; delay: number; duration: number }
  /**
   * A ball of fire (Fireball and the other fiery spheres): a bead flies
   * `fly` ms from `from` to `at`, then bursts to `radiusFt`; `hits` are
   * the creatures caught in it.
   */
  | { id: number; kind: 'fireball'; from: Cell; at: Cell; radiusFt: number; hits: Cell[]; seed: number; delay: number; fly: number; duration: number }
  /** Swords crossing over the target of a melee attack: `sizeFt` is the target's. */
  | { id: number; kind: 'clash'; at: Cell; sizeFt: number; outcome: 'hit' | 'crit' | 'miss'; delay: number; duration: number };

/** How long a lightning bolt crackles; it strikes in its first STRIKE_MS. */
export const LIGHTNING_MS = 1100;
export const STRIKE_MS = 140;

/** How long a fireball burns after it bursts, and how long a sword clash shows (the blades meet at CLASH_HIT_MS). */
export const FIREBALL_MS = 1700;
export const CLASH_MS = 750;
export const CLASH_HIT_MS = 190;

export const FLOAT_MS = 1400;
let next = 1;

/** The effects for a batch of fresh events, timed so a number appears when its projectile lands. */
export function effectsFor(events: StoredEvent[], board: Board): Fx[] {
  const out: Fx[] = [];
  /* When something last lands on each creature in this batch, and how many numbers it already has. */
  const lands = new Map<string, number>();
  const floats = new Map<string, number>();
  let shots = 0;
  let clashes = 0;

  const shoot = (fromId: string, toId: string, style: Extract<Fx, { kind: 'shot' }>['style'], miss: boolean) => {
    const a = board.creatures[fromId];
    const t = board.creatures[toId];
    if (!a || !t) return;
    const dist = Math.hypot(t.pos.x - a.pos.x, t.pos.y - a.pos.y);
    const delay = shots++ * (style === 'dart' ? 120 : 180);
    const duration = Math.min(650, 180 + dist * 5);
    let to = t.pos;
    if (miss) {
      /* A miss flies past: beyond the target and a little to one side. */
      const ux = (t.pos.x - a.pos.x) / (dist || 1);
      const uy = (t.pos.y - a.pos.y) / (dist || 1);
      const side = (shots % 2 ? 1 : -1) * (t.sizeFt / 2 + 2);
      to = { x: Math.round(t.pos.x + ux * 12 - uy * side), y: Math.round(t.pos.y + uy * 12 + ux * side) };
    }
    out.push({ id: next++, kind: 'shot', from: a.pos, to, style, delay, duration });
    lands.set(toId, Math.max(lands.get(toId) ?? 0, delay + duration * (miss ? 0.8 : 1)));
  };

  const float = (targetId: string, text: string, tone: Extract<Fx, { kind: 'float' }>['tone']) => {
    const t = board.creatures[targetId];
    if (!t) return;
    const n = floats.get(targetId) ?? 0;
    floats.set(targetId, n + 1);
    out.push({ id: next++, kind: 'float', at: t.pos, text, tone, delay: (lands.get(targetId) ?? 0) + n * 220, rise: n * 12 });
  };

  /* A line spell: the bolt runs from the caster's edge to the far end of its cells (a wall cuts it short). */
  const bolt = (casterId: string, sp: NonNullable<ReturnType<typeof spell>>, toward: Cell, struck: string[]) => {
    const caster = board.creatures[casterId];
    if (!caster || sp.target.kind !== 'line') return;
    const dx = toward.x - caster.pos.x;
    const dy = toward.y - caster.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    const [ux, uy] = [dx / len, dy / len];
    let far = caster.sizeFt / 2 + 1;
    try {
      const w = board.map.width;
      for (const k of spellArea(board, sp, caster, null, toward).cells)
        far = Math.max(far, ((k % w) - caster.pos.x) * ux + (Math.floor(k / w) - caster.pos.y) * uy);
    } catch {
      far = caster.sizeFt / 2 + sp.target.lengthFt;
    }
    const at = (d: number) => ({ x: caster.pos.x + ux * d, y: caster.pos.y + uy * d });
    const hits = struck.map((id) => board.creatures[id]?.pos).filter((x): x is Cell => !!x);
    out.push({
      id: next++,
      kind: 'lightning',
      from: at(caster.sizeFt / 2),
      to: at(far),
      hits,
      seed: Math.floor(Math.random() * 1e9),
      delay: 0,
      duration: LIGHTNING_MS,
    });
    for (const id of struck) lands.set(id, Math.max(lands.get(id) ?? 0, STRIKE_MS + 60));
  };

  /* Call Lightning: a bolt straight down out of the cloud onto the point; anyone within its radius is struck as it lands. */
  const skyBolt = (point: Cell, radiusFt: number) => {
    const struck = Object.values(board.creatures).filter((c) => Math.hypot(c.pos.x - point.x, c.pos.y - point.y) <= radiusFt + c.sizeFt / 2);
    out.push({
      id: next++,
      kind: 'lightning',
      from: { x: point.x + 4, y: point.y - 40 },
      to: point,
      hits: struck.map((c) => c.pos),
      seed: Math.floor(Math.random() * 1e9),
      delay: 0,
      duration: LIGHTNING_MS,
    });
    for (const c of struck) lands.set(c.id, Math.max(lands.get(c.id) ?? 0, STRIKE_MS + 60));
  };

  /* A fiery sphere: from the caster (Flame Strike falls from the sky) to the point, then the burst. */
  const fireball = (casterId: string, sp: NonNullable<ReturnType<typeof spell>>, at: Cell, struck: string[]) => {
    const caster = board.creatures[casterId];
    if (!caster || sp.target.kind !== 'sphere') return;
    const fromSky = /flame-strike$/.test(sp.id);
    const from = fromSky ? { x: at.x + 6, y: at.y - 60 } : caster.pos;
    const fly = Math.round(Math.min(520, 200 + Math.hypot(at.x - from.x, at.y - from.y) * 4));
    out.push({
      id: next++,
      kind: 'fireball',
      from,
      at,
      radiusFt: sp.target.radiusFt,
      hits: struck.map((id) => board.creatures[id]?.pos).filter((x): x is Cell => !!x),
      seed: Math.floor(Math.random() * 1e9),
      delay: 0,
      fly,
      duration: fly + FIREBALL_MS,
    });
    for (const id of struck) lands.set(id, Math.max(lands.get(id) ?? 0, fly + 140));
  };

  /* A melee attack: the blades meet over the target, one clash after another for several attacks. */
  const clash = (targetId: string, outcome: 'hit' | 'crit' | 'miss') => {
    const t = board.creatures[targetId];
    if (!t) return;
    const delay = clashes++ * 260;
    out.push({ id: next++, kind: 'clash', at: t.pos, sizeFt: t.sizeFt, outcome, delay, duration: CLASH_MS });
    lands.set(targetId, Math.max(lands.get(targetId) ?? 0, delay + CLASH_HIT_MS));
  };

  for (const e of events) {
    const p = e.payload;
    switch (e.type) {
      case 'attack.rolled': {
        const attacker = board.creatures[p.attackerId];
        const attack = attacker?.attacks.find((x) => x.id === p.attackId);
        const miss = p.outcome === 'miss';
        if (p.spellId) shoot(p.attackerId, p.targetId, 'bolt', miss);
        else if (attack?.kind === 'ranged') shoot(p.attackerId, p.targetId, /-thrown$/.test(p.attackId) ? 'thrown' : 'arrow', miss);
        else clash(p.targetId, miss ? 'miss' : p.outcome === 'crit' ? 'crit' : 'hit');
        if (miss) float(p.targetId, 'miss', 'miss');
        break;
      }
      case 'spell.cast': {
        const sp = spell(p.spellId);
        /* Darts (Magic Missile) need no attack roll: one per target named, repeats included. */
        if (sp?.target.kind === 'darts') for (const t of p.targets as string[]) shoot(p.casterId, t, 'dart', false);
        if (sp?.target.kind === 'line' && p.toward) bolt(p.casterId, sp, p.toward, (p.area as string[] | null) ?? []);
        if (sp?.target.kind === 'sphere' && p.point && FIERY.has(sp.id)) fireball(p.casterId, sp, p.point, (p.area as string[] | null) ?? []);
        break;
      }
      case 'zone.added':
        if (p.zone.kind === 'storm' && p.zone.at) skyBolt(p.zone.at, p.zone.radiusFt);
        break;
      case 'zone.acted': {
        const z = board.zones?.find((x) => x.id === p.id);
        if (z?.kind === 'storm') skyBolt(p.point, z.radiusFt);
        break;
      }
      case 'damage.dealt':
        float(p.targetId, p.crit ? `−${p.total}!` : `−${p.total}`, p.crit ? 'crit' : 'damage');
        break;
      case 'hp.healed':
        if (p.amount > 0) float(p.targetId, `+${p.amount}`, 'heal');
        break;
    }
  }
  return out;
}

/** The spheres that burst as fire: Fireball, Flame Strike, and Graywatch's Cinder Bloom. */
const FIERY = new Set(['srd51:spell:fireball', 'srd51:spell:flame-strike', 'original:spell:cinder-bloom']);

/** How long an effect stays on screen, so it can be removed afterwards. */
export const lifetime = (fx: Fx) => fx.delay + (fx.kind === 'float' ? FLOAT_MS : fx.duration) + 100;
