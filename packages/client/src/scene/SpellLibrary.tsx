/*
 * Every spell there is, to look up at the table: search by name or words in
 * its description, narrow by level, class and how it is played, open one to
 * read it whole, and (at a table) post it to the chat.
 */

import { playable, SPELL_LIST, type SpellEntry } from '@graywatch/engine';
import { useMemo, useState } from 'react';
import { ConcBadge, ShareSpell, spellKind, spellMeta } from '../spellText';
import { SpellFullText } from '../spellFullText';

const isOriginal = (s: SpellEntry) => s.id.startsWith('original:');
const titled = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** Every class that has spells, A to Z. */
const CLASSES = [...new Set(SPELL_LIST.flatMap((s) => s.classes))].sort();

type How = 'all' | 'map' | 'gm';

export function SpellLibrary({ onShare }: { onShare?: (spellId: string) => void }) {
  const [text, setText] = useState('');
  const [level, setLevel] = useState<number | null>(null);
  const [cls, setCls] = useState('');
  const [how, setHow] = useState<How>('all');
  const [open, setOpen] = useState<string | null>(null);

  const shown = useMemo(() => {
    const f = text.trim().toLowerCase();
    return SPELL_LIST.filter(
      (s) =>
        (level === null || s.level === level) &&
        (!cls || s.classes.includes(cls)) &&
        (how === 'all' || (how === 'map') === playable(s)) &&
        (!f || s.name.toLowerCase().includes(f) || s.summary.toLowerCase().includes(f) || s.school.toLowerCase().includes(f)),
    ).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }, [text, level, cls, how]);

  const byLevel: [number, SpellEntry[]][] = [];
  for (const s of shown) {
    const last = byLevel.at(-1);
    if (last && last[0] === s.level) last[1].push(s);
    else byLevel.push([s.level, [s]]);
  }

  return (
    <div className="spell-library">
      <input
        className="sl-search"
        type="search"
        placeholder="Search spells…"
        aria-label="Search spells"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="sl-levels" role="radiogroup" aria-label="Level">
        {[null, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
          <button key={String(l)} role="radio" aria-checked={level === l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>
            {l === null ? 'All' : l === 0 ? 'Cantrip' : l}
          </button>
        ))}
      </div>
      <div className="sl-row">
        <select aria-label="Class" value={cls} onChange={(e) => setCls(e.target.value)}>
          <option value="">Every class</option>
          {CLASSES.map((c) => (
            <option key={c} value={c}>
              {titled(c)}
            </option>
          ))}
        </select>
        <select aria-label="How it is played" value={how} onChange={(e) => setHow(e.target.value as How)}>
          <option value="all">On the map or with the GM</option>
          <option value="map">Played on the map</option>
          <option value="gm">With the GM</option>
        </select>
      </div>
      <p className="sl-count muted">
        {shown.length} spell{shown.length === 1 ? '' : 's'}
      </p>
      {byLevel.map(([l, list]) => (
        <section key={l}>
          <h4 className="sl-level">{l === 0 ? 'Cantrips' : `Level ${l}`}</h4>
          <ul className="sl-list">
            {list.map((s) => {
              const isOpen = open === s.id;
              return (
                <li key={s.id} className={isOpen ? 'open' : ''}>
                  <div className="sl-head">
                    <button className="sl-name" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)}>
                      <b>{s.name}</b>
                      <ConcBadge spell={s} />
                      <span className={playable(s) ? 'cs-tag map' : 'cs-tag table'}>{playable(s) ? 'on the map' : 'with the GM'}</span>
                      <span className="sl-kind">{spellKind(s)}</span>
                    </button>
                    {onShare && <ShareSpell spell={s} onShare={() => onShare(s.id)} />}
                  </div>
                  {isOpen ? (
                    <div className="sl-body">
                      <div className="sl-meta">{spellMeta(s)}</div>
                      <SpellFullText spell={s} />
                      <div className="sl-tags">
                        {isOriginal(s) && <span className="source-tag">Graywatch original</span>}
                        <span className="sl-classes">{s.classes.map(titled).join(', ')}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="sl-sub">{s.summary}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!shown.length && <p className="muted">No spell matches.</p>}
      <p className="srd-credit">Spell descriptions from the System Reference Document 5.1 by Wizards of the Coast LLC, CC-BY-4.0.</p>
    </div>
  );
}
