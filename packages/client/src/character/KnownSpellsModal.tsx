/*
 * Changing the spells a class knows (bard, ranger, sorcerer, warlock), at any
 * time: every spell the class may know now is a card, on or off, up to the
 * limit. Spells come in pools: the class's own spells known, across the
 * levels that gave them, and each Magical Secrets or Mystic Arcanum on its
 * own, as their options differ. The GM keeps to the rules on when, if they
 * wish.
 */

import { useMemo, useState } from 'react';
import { deriveSheet, spellEntry, type CharacterState, type SpellEntry } from '@graywatch/engine';
import { SpellCards } from './SpellCards';

const ordinal = (n: number) => (n === 0 ? 'Cantrips' : `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'} level`);

type Pool = { key: string; title: string; ids: string[]; counts: number[]; options: SpellEntry[]; was: string[][] };

/** Hands a pool's picks back to its choices: each keeps what it still has, the rest fill the gaps. */
function share(pool: Pool, picked: string[]): string[][] {
  const left = new Set(picked);
  const out = pool.was.map((was) => was.filter((id) => left.delete(id)));
  const rest = [...left];
  return out.map((keep, i) => [...keep, ...rest.splice(0, pool.counts[i]! - keep.length)]);
}

export function KnownSpellsModal({
  name,
  state,
  onSave,
  onClose,
}: {
  name: string;
  state: CharacterState;
  /** Resolves to an error message, or null when saved. */
  onSave(choices: Record<string, string[]>): Promise<string | null>;
  onClose(): void;
}) {
  const pools = useMemo(() => {
    const spellChoices = deriveSheet(state.build, { levels: state.levels, rolled: state.rolled }).choices.filter((c) => c.kind === 'spell' && c.picked.length);
    const m = new Map<string, Pool>();
    for (const c of spellChoices) {
      const key = c.options
        .map((o) => o.id)
        .sort()
        .join(',');
      const p = m.get(key);
      if (p) {
        p.ids.push(c.id);
        p.counts.push(c.count);
        p.was.push(c.picked);
        continue;
      }
      const options = c.options
        .map((o) => spellEntry(o.id))
        .filter((s): s is SpellEntry => !!s)
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
      const title = /spells? you know/i.test(c.label) ? 'Spells you know' : c.label.replace(/:.*$/, '');
      m.set(key, { key, title, ids: [c.id], counts: [c.count], options, was: [c.picked] });
    }
    return [...m.values()];
  }, [state]);
  const [picked, setPicked] = useState<Record<string, string[]>>(() => Object.fromEntries(pools.map((p) => [p.key, p.was.flat()])));
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const f = filter.trim().toLowerCase();
  const shown = (s: SpellEntry) => !f || s.name.toLowerCase().includes(f) || s.school.includes(f) || s.summary.toLowerCase().includes(f);
  const total = (p: Pool) => p.counts.reduce((a, b) => a + b, 0);
  const short = pools.find((p) => picked[p.key]!.length < total(p));
  const changed = pools.filter((p) => [...picked[p.key]!].sort().join() !== [...p.was.flat()].sort().join());

  const save = async () => {
    const choices: Record<string, string[]> = {};
    for (const p of changed) share(p, picked[p.key]!).forEach((ids, i) => (choices[p.ids[i]!] = ids));
    setBusy(true);
    const err = await onSave(choices);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal prep-modal"
        role="dialog"
        aria-label={`Change spells: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2>
          Change spells <span>· {name}</span>
        </h2>
        <p className="hp-hint">
          Turn spells off to make room, then on to learn them.{' '}
          {pools.map((p, i) => (
            <span key={p.key}>
              {i > 0 && ' · '}
              {p.title}{' '}
              <b className={picked[p.key]!.length < total(p) ? 'need' : ''}>
                {picked[p.key]!.length} of {total(p)}
              </b>
            </span>
          ))}
        </p>
        <input
          className="prep-filter"
          placeholder="Filter by name, school or what it does…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Filter spells"
        />
        <div className="prep-list">
          {pools.map((p) => {
            const mine = picked[p.key]!;
            /* A spell known through another pool can't be learned twice. */
            const elsewhere = new Set(pools.filter((o) => o !== p).flatMap((o) => picked[o.key]!));
            const levels = [...new Set(p.options.map((s) => s.level))];
            return (
              <section key={p.key} className="known-pool">
                {pools.length > 1 && (
                  <h3 className="known-pool-head">
                    {p.title}{' '}
                    <span>
                      {mine.length} of {total(p)}
                    </span>
                  </h3>
                )}
                {levels.map((lvl) => {
                  const visible = p.options.filter((s) => s.level === lvl && shown(s));
                  if (!visible.length) return null;
                  return (
                    <div key={lvl}>
                      {levels.length > 1 && <h3>{ordinal(lvl)}</h3>}
                      <SpellCards
                        label={`${p.title}, ${ordinal(lvl)}`}
                        options={visible.map((s) => ({ id: s.id, label: s.name }))}
                        picked={mine}
                        count={total(p)}
                        have={(id) => elsewhere.has(id)}
                        clash={() => undefined}
                        onPick={(ids) => {
                          setPicked({ ...picked, [p.key]: ids });
                          setError(null);
                        }}
                        filterable={false}
                      />
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !!short || !changed.length}>
            {busy ? 'Saving…' : short ? `${short.title}: choose ${total(short) - picked[short.key]!.length} more` : 'Save spells'}
          </button>
        </div>
      </form>
    </div>
  );
}
