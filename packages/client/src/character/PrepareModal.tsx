/*
 * Choosing the spells prepared today. A cleric, druid or paladin picks from
 * the whole class list, a wizard from the spellbook, up to the class's limit.
 * Spells always prepared (a domain's, circle's or oath's) are shown ticked
 * and do not count.
 */

import { useMemo, useState } from 'react';
import { spellEntry, type SheetCasting, type SpellEntry } from '@graywatch/engine';

const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

export function PrepareModal({
  name,
  casting,
  onSave,
  onClose,
}: {
  name: string;
  casting: SheetCasting;
  /** Resolves to an error message, or null when saved. */
  onSave(spells: string[]): Promise<string | null>;
  onClose(): void;
}) {
  const [picked, setPicked] = useState<string[]>(casting.prepared);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const byLevel = useMemo(() => {
    const m = new Map<number, SpellEntry[]>();
    const list = [...casting.always, ...casting.preparable.filter((id) => !casting.always.includes(id))]
      .map((id) => spellEntry(id))
      .filter((s): s is SpellEntry => !!s)
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
    for (const s of list) m.set(s.level, [...(m.get(s.level) ?? []), s]);
    return [...m.entries()];
  }, [casting]);
  const full = picked.length >= casting.preparedMax;
  const shown = (s: SpellEntry) => !filter || s.name.toLowerCase().includes(filter.toLowerCase()) || s.school.includes(filter.toLowerCase());
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const save = async () => {
    setBusy(true);
    const err = await onSave(picked);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal prep-modal"
        role="dialog"
        aria-label={`Prepare spells: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2>
          Prepare spells <span>· {name}</span>
        </h2>
        <p className="hp-hint">
          {casting.prepares === 'spellbook' ? 'From your spellbook' : `From the whole ${casting.list} list`}, up to {ordinal(casting.maxSpellLevel)} level.{' '}
          <b className={full ? '' : 'need'}>
            {picked.length} of {casting.preparedMax}
          </b>{' '}
          prepared{casting.always.length ? '; spells your domain, circle or oath gives are always prepared and do not count' : ''}.
        </p>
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
                <h3>{ordinal(lvl)} level</h3>
                <div className="option-grid dense" role="group" aria-label={`${ordinal(lvl)} level`}>
                  {visible.map((s) => {
                    const always = casting.always.includes(s.id);
                    const on = always || picked.includes(s.id);
                    return (
                      <button
                        type="button"
                        key={s.id}
                        role="checkbox"
                        aria-checked={on}
                        className={on ? 'on' : ''}
                        disabled={always || (!on && full)}
                        title={always ? 'Always prepared' : `${s.school}${s.ritual ? ', ritual' : ''}: ${s.summary}`}
                        onClick={() => toggle(s.id)}
                      >
                        {s.name}
                        {always ? ' ✦' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Prepare'}
          </button>
        </div>
      </form>
    </div>
  );
}
