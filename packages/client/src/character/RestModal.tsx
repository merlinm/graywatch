/*
 * Resting, short or long, in one window. A short rest spends hit dice to
 * heal (each die rolled + the Constitution modifier; the server rolls) and
 * gives back short-rest features. A long rest gives back hit points, spell
 * slots, every feature and half the hit dice. A feature that wins back
 * spent spell slots on a short rest (Arcane Recovery) picks them here.
 */

import { useState } from 'react';

export type RestKind = 'short' | 'long';

/** A feature that wins back spent slots on a short rest: slot levels adding up to `budget`, none above `maxLevel`; `spent` by slot level. */
export interface SlotRecovery {
  name: string;
  budget: number;
  maxLevel: number;
  spent: number[];
}

export function RestModal({
  name,
  die,
  con,
  left,
  level,
  hp,
  maxHp,
  recovery,
  onRest,
  onClose,
}: {
  name: string;
  die: number;
  con: number;
  /** Hit dice left, and the most there can be (the character's level). */
  left: number;
  level: number;
  hp: number;
  maxHp: number;
  recovery: SlotRecovery | null;
  /** Resolves to an error message, or null when rested. `recover`: the slot levels won back, one entry a slot. */
  onRest(kind: RestKind, hitDice: number, recover: number[]): Promise<string | null>;
  onClose(): void;
}) {
  const [kind, setKind] = useState<RestKind>('short');
  const [dice, setDice] = useState(0);
  /* Slots to win back, by level. */
  const [won, setWon] = useState<number[]>([]);
  const wonLevels = won.flatMap((n, l) => Array.from({ length: n }, () => l));
  const wonTotal = wonLevels.reduce((t, l) => t + l, 0);
  const levels = recovery ? Array.from({ length: recovery.maxLevel }, (_, i) => i + 1).filter((l) => (recovery.spent[l] ?? 0) > 0) : [];
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bonus = con === 0 ? '' : con > 0 ? ` + ${con}` : ` − ${-con}`;
  const regained = Math.min(level, left + Math.max(1, Math.floor(level / 2))) - left;
  const rest = async () => {
    setBusy(true);
    const err = await onRest(kind, kind === 'short' ? dice : 0, kind === 'short' ? wonLevels : []);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal"
        role="dialog"
        aria-label={`Rest: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void rest();
        }}
      >
        <h2>
          Rest <span>· {name}</span>
        </h2>
        <div className="hp-now">
          <b>
            {hp}
            <small>/{maxHp}</small>
          </b>
          <span>
            hit points · {left} of {level} hit {level === 1 ? 'die' : 'dice'} left (d{die})
          </span>
        </div>
        <div className="seg hp-ops" role="tablist">
          {(['short', 'long'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => (setKind(k), setError(null))}>
              {k === 'short' ? 'Short rest' : 'Long rest'}
            </button>
          ))}
        </div>
        {kind === 'short' ? (
          <>
            <p className="hp-hint">
              An hour of rest. Features that come back on a short rest are restored. Spend hit dice to heal: each is d{die}
              {bonus}.
            </p>
            <label className="hp-amount">
              Hit dice to spend
              <span className="rest-dice" role="group" aria-label="Hit dice to spend">
                <button type="button" aria-label="Fewer" disabled={dice <= 0} onClick={() => setDice(dice - 1)}>
                  −
                </button>
                <b aria-live="polite">{dice}</b>
                <button type="button" aria-label="More" disabled={dice >= left || hp === 0} onClick={() => setDice(dice + 1)}>
                  +
                </button>
              </span>
            </label>
            {hp === 0 && <p className="hp-hint">At 0 hit points no hit dice can be spent.</p>}
            {recovery && (
              <>
                <p className="hp-hint">
                  {recovery.name}: win back spent spell slots whose levels add up to {recovery.budget} or less
                  {recovery.maxLevel < 9 ? `, none above level ${recovery.maxLevel}` : ''}. Once a day.
                </p>
                {levels.length === 0 && <p className="hp-hint">No spent slots to win back.</p>}
                {levels.map((l) => (
                  <label key={l} className="hp-amount">
                    Level {l} slots back
                    <span className="rest-dice" role="group" aria-label={`Level ${l} slots to win back`}>
                      <button type="button" aria-label="Fewer" disabled={!won[l]} onClick={() => setWon(Object.assign([...won], { [l]: (won[l] ?? 0) - 1 }))}>
                        −
                      </button>
                      <b aria-live="polite">{won[l] ?? 0}</b>
                      <button
                        type="button"
                        aria-label="More"
                        disabled={(won[l] ?? 0) >= (recovery.spent[l] ?? 0) || wonTotal + l > recovery.budget}
                        onClick={() => setWon(Object.assign([...won], { [l]: (won[l] ?? 0) + 1 }))}
                      >
                        +
                      </button>
                    </span>
                  </label>
                ))}
              </>
            )}
          </>
        ) : (
          <p className="hp-hint">
            Eight hours. Hit points back to {maxHp}, every spell slot and feature restored, and{' '}
            {regained > 0 ? `${regained} hit ${regained === 1 ? 'die' : 'dice'}` : 'no hit dice'} regained (half your level, at least one).
            {hp === 0 && ' A long rest needs at least 1 hit point.'}
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || (kind === 'long' && hp === 0)}>
            {busy ? 'Resting…' : kind === 'long' ? 'Take a long rest' : dice ? `Rest and roll ${dice}d${die}` : 'Take a short rest'}
          </button>
        </div>
      </form>
    </div>
  );
}
