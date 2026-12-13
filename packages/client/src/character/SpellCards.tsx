/*
 * The spell picker of character creation and levelling: a card per spell
 * with what it does in a few lines, and tags for what kind of pick it is
 * (cantrip or spell of a level), whether the GM plays it by hand rather
 * than the engine on the map, and whether it is one of Graywatch's own.
 */

import { useState } from 'react';
import { ConcBadge } from '../spellText';
import { playable, spellEntry, type SpellEntry } from '@graywatch/engine';

const CASTING: Record<SpellEntry['castingTime'], string> = { action: '1 action', bonus: 'bonus action', reaction: 'reaction', longer: '' };

/** Range, casting time and duration, in a line. */
function facts(s: SpellEntry): string {
  const range = s.rangeText ?? (typeof s.rangeFt === 'number' ? `${s.rangeFt} ft` : s.rangeFt);
  const time = s.castingText ?? CASTING[s.castingTime];
  const min = s.durationRounds ? s.durationRounds / 10 : 0;
  const lasts = s.concentration ? 'concentration' : (s.duration ?? (min ? (min >= 60 && min % 60 === 0 ? `${min / 60} h` : `${min} min`) : null));
  return [time, range, lasts, s.ritual ? 'ritual' : null].filter(Boolean).join(' · ');
}

const titleCase = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const isOriginal = (s: SpellEntry, source?: string) => source === 'original' || s.id.startsWith('original:');

export function SpellCards({
  label,
  options,
  picked,
  count,
  have,
  clash,
  onPick,
  haveTag = 'known',
  haveOn = false,
  filterable = true,
}: {
  label: string;
  options: { id: string; label: string; note?: string; source?: string }[];
  picked: string[];
  /** How many may be picked here. */
  count: number;
  /** Already known from elsewhere: shown, not pickable. */
  have(id: string): boolean;
  /** The engine's objection to a picked one, if any. */
  clash(id: string): { message: string } | undefined;
  onPick(ids: string[]): void;
  /** The tag on a card `have` marks: "known", "always prepared". */
  haveTag?: string;
  /** Show those cards as picked (always prepared), not as spent. */
  haveOn?: boolean;
  /** Offer a filter box over a long list (off where the page has its own). */
  filterable?: boolean;
}) {
  const [filter, setFilter] = useState('');
  const f = filter.trim().toLowerCase();
  const shown = options.filter((o) => !f || o.label.toLowerCase().includes(f) || (spellEntry(o.id)?.summary.toLowerCase().includes(f) ?? false));
  return (
    <>
      {filterable && options.length > 12 && (
        <input
          className="spell-filter"
          aria-label={`Filter ${label.toLowerCase()}`}
          placeholder="Filter by name or what it does…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      <div className="feat-cards spell-cards" role={count === 1 ? 'radiogroup' : 'group'} aria-label={label}>
        {shown.map((o) => {
          const s = spellEntry(o.id);
          const on = picked.includes(o.id);
          const already = have(o.id);
          const bad = clash(o.id);
          const full = count > 1 && picked.length >= count;
          return (
            <button
              type="button"
              key={o.id}
              role={count === 1 ? 'radio' : 'checkbox'}
              aria-checked={on}
              className={`feat-card spell-card${on || (already && haveOn) ? ' on' : ''}${already && haveOn ? ' fixed' : ''}${bad ? ' clash' : ''}`}
              title={bad?.message ?? (already ? (haveTag === 'known' ? 'You already have this' : titleCase(haveTag)) : undefined)}
              disabled={!on && (already || full)}
              onClick={() => onPick(count === 1 ? [o.id] : on ? picked.filter((p) => p !== o.id) : [...picked, o.id])}
            >
              <span className="fc-medal" aria-hidden title={s?.level ? `Level ${s.level}` : 'Cantrip'}>
                {s?.level || '✦'}
              </span>
              <span className="fc-body">
                <b>
                  {o.label} {s && <ConcBadge spell={s} size={16} />}
                </b>
                {s && <span className="spell-facts">{facts(s)}</span>}
                <small>{s?.summary ?? o.note}</small>
                {s && (
                  <span className="fc-tags">
                    <span className="spell-tag">{s.level ? `Level ${s.level} ${s.school}` : `Cantrip · ${s.school}`}</span>
                    {!playable(s) && (
                      <span className="fc-gm" title="The engine doesn't play this one on the map: the GM runs it, and you tick its slot off by hand">
                        with the GM
                      </span>
                    )}
                    {isOriginal(s, o.source) && <span className="source-tag">Graywatch original</span>}
                    {already && <span className="spell-tag">{haveTag}</span>}
                  </span>
                )}
              </span>
            </button>
          );
        })}
        {!shown.length && <p className="muted small">Nothing matches.</p>}
      </div>
    </>
  );
}
