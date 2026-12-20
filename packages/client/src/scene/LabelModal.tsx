/*
 * A label or sign on the map, opened. The GM writes a new one or changes
 * one (its words, what it says when clicked, its size, whether players see
 * it); anyone else reads a sign.
 */

import { LABEL_LIMITS, type Cell, type LabelSize, type MapLabel, type SceneIntent } from '@graywatch/engine';
import { useEffect, useState } from 'react';

export type LabelOpen = { label: MapLabel } | { add: MapLabel['kind']; pos: Cell };

const SIZES: [LabelSize, string][] = [
  ['s', 'Small'],
  ['m', 'Medium'],
  ['l', 'Large'],
];

export function LabelModal({ open, gm, submit, onClose }: { open: LabelOpen; gm: boolean; submit(intent: SceneIntent): Promise<boolean>; onClose(): void }) {
  const was = 'label' in open ? open.label : null;
  const kind = was?.kind ?? ('add' in open ? open.add : 'sign');
  const [text, setText] = useState(was?.text ?? '');
  const [more, setMore] = useState(was?.more ?? '');
  const [size, setSize] = useState<LabelSize>(was?.size ?? 'm');
  const [hidden, setHidden] = useState(!!was?.hidden);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const send = async (intent: SceneIntent) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (await submit(intent)) onClose();
      else setError('Not saved: the reason shows at the top of the map.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!gm && was)
    return (
      <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="hp-modal label-modal" role="dialog" aria-label={was.text}>
          <h2>{was.text}</h2>
          {was.more && <p className="label-more">{was.more}</p>}
          <div className="hp-buttons">
            <button className="primary" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    );

  const what = kind === 'label' ? 'label' : 'sign';
  const words = { text: text.trim(), more: more.trim(), ...(kind === 'label' ? { size } : {}), hidden };
  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal label-modal"
        role="dialog"
        aria-label={was ? `Change the ${what}` : `Add a ${what}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (!words.text) return;
          if (was) void send({ type: 'label.set', id: was.id, ...words });
          else if ('add' in open) void send({ type: 'label.add', kind, pos: open.pos, ...words, more: words.more || undefined });
        }}
      >
        <h2>{was ? `Change the ${what}` : `Add a ${what}`}</h2>
        <p className="muted small">
          {kind === 'label'
            ? 'A place’s name in large lettering. Players see it once the party has explored that spot.'
            : 'A marker with a short line. Players see it while one of them can see that spot, and click it to read the rest.'}
        </p>
        <label className="effect-field">
          On the map
          <input autoFocus value={text} maxLength={LABEL_LIMITS.text} onChange={(e) => setText(e.currentTarget.value)} />
        </label>
        <label className="effect-field">
          <span>
            When clicked <span className="muted small">(optional)</span>
          </span>
          <textarea rows={4} value={more} maxLength={LABEL_LIMITS.more} onChange={(e) => setMore(e.currentTarget.value)} />
        </label>
        {kind === 'label' && (
          <div className="effect-field">
            Size
            <span className="seg" role="radiogroup" aria-label="Size">
              {SIZES.map(([z, name]) => (
                <button key={z} type="button" role="radio" aria-checked={size === z} className={size === z ? 'on' : ''} onClick={() => setSize(z)}>
                  {name}
                </button>
              ))}
            </span>
          </div>
        )}
        <label className="hud-check">
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.currentTarget.checked)} /> Hidden from players (a note for you)
        </label>
        {error && <p className="error small">{error}</p>}
        <div className="hp-buttons">
          {was && (
            <button type="button" className="danger" disabled={busy} onClick={() => void send({ type: 'label.remove', id: was.id })}>
              Remove
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!words.text || busy}>
            {was ? 'Save' : 'Add'}
          </button>
        </div>
      </form>
    </div>
  );
}
