/*
 * The GM puts something on a creature, at any time, for any reason: one or
 * more conditions, and if wanted a name, how long it lasts and a note on
 * what it does. A single condition with nothing else is a plain condition;
 * anything more is an effect, ended by hand or when its time runs out.
 */

import { CONDITION_TEXT, CONDITIONS, type Condition, type SceneIntent } from '@graywatch/engine';
import { useEffect, useState } from 'react';

const DURATIONS: [string, number | null][] = [
  ['Until ended', null],
  ['1 round', 6],
  ['1 minute', 60],
  ['10 minutes', 600],
  ['1 hour', 3600],
  ['8 hours', 8 * 3600],
  ['24 hours', 24 * 3600],
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function EffectModal({
  name,
  creatureId,
  has,
  fighting,
  others,
  submit,
  onClose,
}: {
  /** The creature's name. */
  name: string;
  creatureId: string;
  /** The conditions it has now (shown, not offered again as plain conditions). */
  has: Condition[];
  /** In the running fight: prone is for combat only. */
  fighting: boolean;
  /** The other creatures on the map: one may be named as the charmer. */
  others: { id: string; name: string }[];
  /** Sends it; false if refused (the page shows why). */
  submit(intent: SceneIntent): Promise<boolean>;
  onClose(): void;
}) {
  const [picked, setPicked] = useState<Condition[]>([]);
  const [title, setTitle] = useState('');
  const [seconds, setSeconds] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [by, setBy] = useState('');
  const [bad, setBad] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const charmer = picked.includes('charmed') ? by : '';
  const plain = !title.trim() && !note.trim() && seconds === null && !charmer && picked.length === 1;
  const valid = picked.length > 0 || title.trim().length > 0;
  const apply = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await submit({
        type: 'effect.add',
        creatureId,
        conditions: picked,
        ...(title.trim() ? { name: title.trim() } : {}),
        ...(seconds !== null ? { seconds } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(bad !== null ? { bad } : {}),
        ...(charmer ? { by: charmer } : {}),
      });
      if (ok) onClose();
      else setError('Not added: the reason shows at the top of the map.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal effect-modal"
        role="dialog"
        aria-label={`Add an effect: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void apply();
        }}
      >
        <h2>
          Add an effect <span>· {name}</span>
        </h2>
        <fieldset className="effect-conds">
          <legend>Conditions</legend>
          {CONDITIONS.map((k) => (
            <label
              key={k}
              title={k === 'prone' && !fighting ? 'Prone is for combat only' : CONDITION_TEXT[k]}
              className={has.includes(k) || (k === 'prone' && !fighting) ? 'has' : ''}
            >
              <input
                type="checkbox"
                disabled={k === 'prone' && !fighting}
                checked={picked.includes(k)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, k] : picked.filter((x) => x !== k))}
              />
              <img src={`/art/status/${k}.svg`} width={16} height={16} alt="" />
              {cap(k)}
            </label>
          ))}
        </fieldset>
        {picked.includes('charmed') && (
          <label className="effect-field" title="A charmed creature cannot attack its charmer or aim harmful magic at it">
            <span>Charmed by</span>
            <select value={by} onChange={(e) => setBy(e.target.value)}>
              <option value="">No one on this map</option>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="effect-field">
          <span>Name</span>
          <input
            value={title}
            maxLength={60}
            placeholder={picked.length ? picked.map(cap).join(', ') : 'Cursed, Tangled in nets, Blessed by the shrine…'}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="effect-row">
          <label className="effect-field">
            <span>Lasts</span>
            <select value={seconds ?? ''} onChange={(e) => setSeconds(e.target.value ? Number(e.target.value) : null)}>
              {DURATIONS.map(([l, s]) => (
                <option key={l} value={s ?? ''}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <div className="seg effect-kind" role="radiogroup" aria-label="Kind">
            {(
              [
                [null, 'As its conditions'],
                [false, 'Boon'],
                [true, 'Hindrance'],
              ] as const
            ).map(([v, l]) => (
              <button key={l} type="button" role="radio" aria-checked={bad === v} className={bad === v ? 'on' : ''} onClick={() => setBad(v)}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <label className="effect-field">
          <span>What it does</span>
          <textarea
            rows={2}
            maxLength={300}
            value={note}
            placeholder="Disadvantage on Wisdom saves until the moon sets."
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <p className="muted small">
          {plain
            ? `${cap(picked[0]!)}, as a plain condition: it stays until someone removes it.`
            : 'Shown on its sheet and token; the GM or its player can end it, and a timed one runs out by itself.'}
        </p>
        {error && <p className="error small">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!valid || busy}>
            Add
          </button>
        </div>
      </form>
    </div>
  );
}
