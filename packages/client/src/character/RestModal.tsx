/*
 * A short rest: spend hit dice to heal (each die rolled + the Constitution
 * modifier), and get back the features a short rest restores. The server
 * rolls the dice.
 */

import { useState } from 'react';

export function RestModal({
  name,
  die,
  con,
  left,
  hp,
  maxHp,
  onRest,
  onClose,
}: {
  name: string;
  die: number;
  con: number;
  left: number;
  hp: number;
  maxHp: number;
  /** Resolves to an error message, or null when rested. */
  onRest(hitDice: number): Promise<string | null>;
  onClose(): void;
}) {
  const [dice, setDice] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bonus = con === 0 ? '' : con > 0 ? ` + ${con}` : ` − ${-con}`;
  const rest = async () => {
    setBusy(true);
    const err = await onRest(dice);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal"
        role="dialog"
        aria-label={`Short rest: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void rest();
        }}
      >
        <h2>
          Short rest <span>· {name}</span>
        </h2>
        <p className="hp-hint">
          An hour of rest. Features that come back on a short rest are restored. Spend hit dice to heal: each is d{die}
          {bonus}.
        </p>
        <div className="hp-now">
          <b>
            {hp} / {maxHp}
          </b>{' '}
          hit points · <b>{left}</b> hit {left === 1 ? 'die' : 'dice'} left
        </div>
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
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Resting…' : dice ? `Rest and roll ${dice}d${die}` : 'Rest'}
          </button>
        </div>
      </form>
    </div>
  );
}
