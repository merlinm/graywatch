/*
 * Swapping a spell known (bard, ranger, sorcerer, warlock) for another, at
 * any time. Pick the spell to let go, then what takes its place: whatever the
 * choice that gave it allows now (the class list up to the highest slot
 * level; any class's list for Magical Secrets). The GM keeps to the rules on
 * when, if they wish.
 */

import { useMemo, useState } from 'react';
import { deriveSheet, spellEntry, type CharacterState, type SpellEntry } from '@graywatch/engine';

const ordinal = (n: number) => (n === 0 ? 'Cantrip' : `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'} level`);

export function SwapSpellModal({
  name,
  state,
  onSwap,
  onClose,
}: {
  name: string;
  state: CharacterState;
  /** Resolves to an error message, or null when saved. */
  onSwap(from: string, to: string): Promise<string | null>;
  onClose(): void;
}) {
  /* The spell choices made so far, each with what it may hold now. */
  const choices = useMemo(
    () => deriveSheet(state.build, { levels: state.levels, rolled: state.rolled }).choices.filter((c) => c.kind === 'spell' && c.picked.length),
    [state],
  );
  const known = useMemo(() => new Set(choices.flatMap((c) => c.picked)), [choices]);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const entries = (ids: string[]) =>
    ids
      .map((id) => spellEntry(id))
      .filter((s): s is SpellEntry => !!s)
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const mine = entries([...known]);
  const holder = choices.find((c) => from && c.picked.includes(from));
  const shown = (s: SpellEntry) => !filter || s.name.toLowerCase().includes(filter.toLowerCase()) || s.school.includes(filter.toLowerCase());
  const byLevel = useMemo(() => {
    const m = new Map<number, SpellEntry[]>();
    for (const s of entries((holder?.options ?? []).map((o) => o.id).filter((id) => !known.has(id)))) m.set(s.level, [...(m.get(s.level) ?? []), s]);
    return [...m.entries()];
  }, [holder, known]);

  const save = async () => {
    if (!from || !to) return;
    setBusy(true);
    const err = await onSwap(from, to);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal prep-modal"
        role="dialog"
        aria-label={`Swap a spell: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2>
          Swap a spell <span>· {name}</span>
        </h2>
        <p className="hp-hint">Choose a spell you know to let go, then the spell that takes its place.</p>
        <div className="option-grid dense" role="radiogroup" aria-label="Spell to let go">
          {mine.map((s) => (
            <button
              type="button"
              key={s.id}
              role="radio"
              aria-checked={from === s.id}
              className={from === s.id ? 'on' : ''}
              title={`${ordinal(s.level)} ${s.school}: ${s.summary}`}
              onClick={() => {
                setFrom(s.id);
                setTo(null);
                setError(null);
              }}
            >
              {s.name}
            </button>
          ))}
        </div>
        {from && (
          <>
            <input
              className="prep-filter"
              placeholder="Filter by name or school"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Filter spells"
            />
            <div className="prep-list">
              {byLevel.map(([lvl, list]) => {
                const visible = list.filter(shown);
                if (!visible.length) return null;
                return (
                  <div key={lvl}>
                    <h3>{ordinal(lvl)}</h3>
                    <div className="option-grid dense" role="radiogroup" aria-label={ordinal(lvl)}>
                      {visible.map((s) => (
                        <button
                          type="button"
                          key={s.id}
                          role="radio"
                          aria-checked={to === s.id}
                          className={to === s.id ? 'on' : ''}
                          title={`${s.school}${s.ritual ? ', ritual' : ''}: ${s.summary}`}
                          onClick={() => setTo(s.id)}
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !from || !to}>
            {busy ? 'Saving…' : from && to ? `Swap ${spellEntry(from)?.name} for ${spellEntry(to)?.name}` : 'Swap'}
          </button>
        </div>
      </form>
    </div>
  );
}
