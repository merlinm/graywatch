/*
 * Combat effects drawn over the map: projectiles for ranged attacks and
 * darts, and numbers that float up from a creature when it is hurt or
 * healed. Made only from events that arrive live (never from history), and
 * only from what the viewer's events already say: a player sees damage
 * numbers because the log shows them too.
 */

import { spell, type Board, type Cell } from '@graywatch/engine';
import type { StoredEvent } from '../api';

export type Fx =
  | { id: number; kind: 'shot'; from: Cell; to: Cell; style: 'arrow' | 'thrown' | 'bolt' | 'dart'; delay: number; duration: number }
  | { id: number; kind: 'float'; at: Cell; text: string; tone: 'damage' | 'crit' | 'heal' | 'miss'; delay: number; rise: number };

export const FLOAT_MS = 1400;
let next = 1;

/** The effects for a batch of fresh events, timed so a number appears when its projectile lands. */
export function effectsFor(events: StoredEvent[], board: Board): Fx[] {
  const out: Fx[] = [];
  /* When something last lands on each creature in this batch, and how many numbers it already has. */
  const lands = new Map<string, number>();
  const floats = new Map<string, number>();
  let shots = 0;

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

  for (const e of events) {
    const p = e.payload;
    switch (e.type) {
      case 'attack.rolled': {
        const attacker = board.creatures[p.attackerId];
        const attack = attacker?.attacks.find((x) => x.id === p.attackId);
        const miss = p.outcome === 'miss';
        if (p.spellId) shoot(p.attackerId, p.targetId, 'bolt', miss);
        else if (attack?.kind === 'ranged') shoot(p.attackerId, p.targetId, /-thrown$/.test(p.attackId) ? 'thrown' : 'arrow', miss);
        if (miss) float(p.targetId, 'miss', 'miss');
        break;
      }
      case 'spell.cast': {
        /* Darts (Magic Missile) need no attack roll: one per target named, repeats included. */
        if (spell(p.spellId)?.target.kind === 'darts') for (const t of p.targets as string[]) shoot(p.casterId, t, 'dart', false);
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

/** How long an effect stays on screen, so it can be removed afterwards. */
export const lifetime = (fx: Fx) => fx.delay + (fx.kind === 'shot' ? fx.duration : FLOAT_MS) + 100;
