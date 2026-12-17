/*
 * How moves show on the map, the GM's say for a campaign: in an encounter
 * and out of one, each walked along its path or shown at once, at a slow,
 * medium or fast pace. Only the look: the rules are the same either way.
 */

import { useState } from 'react';
import { api } from './api';
import { Seg } from './rolls';

export type Speed = 'slow' | 'medium' | 'fast';
export interface MotionOne {
  walk: boolean;
  speed: Speed;
}
export interface Motion {
  combat: MotionOne;
  explore: MotionOne;
}

export const DEFAULT_MOTION: Motion = { combat: { walk: true, speed: 'medium' }, explore: { walk: true, speed: 'medium' } };

/** A campaign's motion from its stored settings, the defaults filling what is not set. */
export function motionOf(settings: Record<string, unknown> | null | undefined): Motion {
  const m = (settings?.motion ?? {}) as Partial<Record<keyof Motion, Partial<MotionOne>>>;
  const one = (o: Partial<MotionOne> | undefined, d: MotionOne): MotionOne => ({
    walk: typeof o?.walk === 'boolean' ? o.walk : d.walk,
    speed: o?.speed === 'slow' || o?.speed === 'medium' || o?.speed === 'fast' ? o.speed : d.speed,
  });
  return { combat: one(m.combat, DEFAULT_MOTION.combat), explore: one(m.explore, DEFAULT_MOTION.explore) };
}

/** How much longer a walk takes at a pace: slow is 30% slower, fast 30% faster. */
export const PACE: Record<Speed, number> = { slow: 1.3, medium: 1, fast: 1 / 1.3 };

const WALK = { yes: ['Walk', 'Tokens walk their path'], no: ['Instant', 'Tokens are shown where they end up at once'] } as const;
const SPEED = {
  slow: ['Slow', '30% slower than medium'],
  medium: ['Medium', 'The usual pace'],
  fast: ['Fast', '30% faster than medium'],
} as const satisfies Record<Speed, [string, string]>;

/** The GM's motion settings on the campaign page. */
export function MotionBox({
  campaignId,
  settings,
  reload,
  onError,
}: {
  campaignId: number;
  settings: Record<string, unknown>;
  reload: () => void;
  onError: (m: string | null) => void;
}) {
  const [motion, setMotion] = useState<Motion>(() => motionOf(settings));
  const [busy, setBusy] = useState(false);
  const save = async (next: Motion) => {
    const was = motion;
    setMotion(next);
    setBusy(true);
    onError(null);
    try {
      await api('POST', `/campaigns/${campaignId}/motion`, next);
      reload();
    } catch (err) {
      setMotion(was);
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const row = (k: keyof Motion, name: string) => (
    <div className="roll-row">
      <span>{name}</span>
      <span className="motion-segs">
        <Seg
          value={motion[k].walk ? 'yes' : 'no'}
          options={['yes', 'no']}
          names={WALK as unknown as Record<'yes' | 'no', [string, string]>}
          disabled={busy}
          onPick={(v) => void save({ ...motion, [k]: { ...motion[k], walk: v === 'yes' } })}
        />
        <Seg
          value={motion[k].speed}
          options={['slow', 'medium', 'fast']}
          names={SPEED as unknown as Record<Speed, [string, string]>}
          disabled={busy || !motion[k].walk}
          onPick={(v) => void save({ ...motion, [k]: { ...motion[k], speed: v } })}
        />
      </span>
    </div>
  );
  return (
    <div className="camp-rolls camp-motion">
      <h3>Movement</h3>
      <p className="muted small">
        How moves show on the map, for everyone: tokens walk their path, or appear where they end up at once. Walking needs pathfinding on.
      </p>
      <div className="roll-table">
        {row('combat', 'In an encounter')}
        {row('explore', 'Out of encounters')}
      </div>
      <p className="muted small">
        How moves show doesn&rsquo;t change the game: the same rules apply either way. The one notable exception is reactions. When a token walks, the table
        watches it go by and sees the moment it provokes, as it happens. Shown at once, it has already arrived.
      </p>
    </div>
  );
}
