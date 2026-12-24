/*
 * Resting by the Graywatch ruleset: a short rest brings back most talents,
 * and each Recovery spent on it heals or treats a wound; a long one brings
 * back everything but health that wounds have taken.
 */

import { useState } from 'react';
import type { RestKind } from './RestModal';

export function GwRestModal({
  name,
  left,
  each,
  wounds,
  hp,
  maxHp,
  onRest,
  onClose,
}: {
  name: string;
  /** Recoveries left, and what one gives back. */
  left: number;
  each: number;
  wounds: number;
  hp: number;
  maxHp: number;
  onRest(kind: RestKind, heal: number, treat: number): Promise<string | null>;
  onClose(): void;
}) {
  const [kind, setKind] = useState<RestKind>('short');
  const [heal, setHeal] = useState(0);
  const [treat, setTreat] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const spare = left - heal - treat;
  const rest = async () => {
    setBusy(true);
    const err = await onRest(kind, kind === 'short' ? heal : 0, kind === 'short' ? treat : 0);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };
  const row = (label: string, n: number, set: (n: number) => void, more: boolean) => (
    <label className="hp-amount">
      {label}
      <span className="rest-dice" role="group" aria-label={label}>
        <button type="button" aria-label="Fewer" disabled={n <= 0} onClick={() => set(n - 1)}>
          −
        </button>
        <b aria-live="polite">{n}</b>
        <button type="button" aria-label="More" disabled={!more || spare <= 0 || hp === 0} onClick={() => set(n + 1)}>
          +
        </button>
      </span>
    </label>
  );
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
            hit points · {left} {left === 1 ? 'Recovery' : 'Recoveries'} left{wounds ? ` · ${wounds} ${wounds === 1 ? 'wound' : 'wounds'}` : ''}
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
              An hour of rest. Talents that come back on a short rest are ready again. Each Recovery spent gives back {each} hit points, or treats a wound.
            </p>
            {row('Recoveries to heal with', heal, setHeal, hp + heal * each < maxHp)}
            {wounds > 0 && row('Wounds to treat', treat, setTreat, treat < wounds)}
            {hp === 0 && <p className="hp-hint">At 0 hit points no Recovery can be spent.</p>}
          </>
        ) : (
          <p className="hp-hint">
            Eight hours. Hit points back to {maxHp}, every talent and Recovery restored.
            {wounds > 0 && ' Wounds stay until a Recovery treats them.'}
            {hp === 0 && ' A long rest needs at least 1 hit point.'}
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || (kind === 'long' && hp === 0)}>
            {busy ? 'Resting…' : kind === 'long' ? 'Take a long rest' : 'Take a short rest'}
          </button>
        </div>
      </form>
    </div>
  );
}
