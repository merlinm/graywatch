/*
 * A spell in the SRD's own words (SRD 5.1 by Wizards of the Coast LLC,
 * CC-BY-4.0), where there is room to read it: the spell library's open
 * entry, the character sheet's pop-out (its book icon), and a spell shared
 * to the log.
 * The text loads the first time any of it is shown, apart from the app.
 * A spell Graywatch plays by a house rule says so above the SRD's text;
 * a Graywatch original has no SRD text and shows its summary.
 */

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { playable, type SpellEntry } from '@graywatch/engine';
import { ConcBadge, ReactionBadge, spellKind } from './spellText';

interface SrdText {
  text: string[];
  higher?: string[];
}
type Texts = Record<string, SrdText>;

let texts: Texts | null = null;
let loading: Promise<Texts> | null = null;
const load = () => (loading ??= import('./data/srd-spell-text.json').then((m) => (texts = m.default as Texts)));

/** Spells Graywatch plays otherwise than the SRD reads: their summary says how. */
const HOUSE_RULED = new Set(['srd51:spell:shield', 'srd51:spell:spiritual-weapon', 'srd51:spell:slow']);

/** The words the SRD gives a spell, or its summary when it has none. */
export function SpellFullText({ spell }: { spell: SpellEntry }) {
  const [all, setAll] = useState(texts);
  useEffect(() => {
    if (!all) void load().then(setAll);
  }, [all]);
  if (!all) return <p className="muted small">Loading the spell's text…</p>;
  const t = all[spell.id];
  if (!t) return <p>{spell.summary}</p>;
  return (
    <div className="spell-full">
      {HOUSE_RULED.has(spell.id) && (
        <p className="house-note">
          <b>How Graywatch plays it:</b> {spell.summary}
        </p>
      )}
      <Blocks lines={t.text} />
      {t.higher && <Blocks lines={t.higher} lead="At higher levels." />}
    </div>
  );
}

/** A small book: opens a spell's whole text in a pop-out. */
export function SpellTextButton({ spell, onOpen }: { spell: SpellEntry; onOpen(): void }) {
  const title = `${spell.name}: the full text`;
  return (
    <button
      type="button"
      className="share-spell spell-text-btn"
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
        <path d="M1.5 3c1.8-.9 4.2-.9 6 .3v10.2c-1.8-1-4.2-1-6-.2zm13 0c-1.8-.9-4.2-.9-6 .3v10.2c1.8-1 4.2-1 6-.2z" fill="currentColor" />
      </svg>
    </button>
  );
}

/** A spell's whole text in a pop-out: closes on Esc, a click outside, or Close. */
export function SpellTextModal({ spell, meta, onClose }: { spell: SpellEntry; meta?: string; onClose(): void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="hp-modal spell-text-modal" role="dialog" aria-label={spell.name}>
        <h2>{spell.name}</h2>
        {/* What kind of spell, where it is played, and what asks for care: concentration, a reaction. */}
        <div className="st-badges">
          <span className="st-kind">{spellKind(spell)}</span>
          {playable(spell) ? (
            <span className="cs-tag map" title="Played on the map">
              on the map
            </span>
          ) : (
            <span className="cs-tag table" title="Settled at the table with the GM">
              with the GM
            </span>
          )}
          {spell.concentration && (
            <span className="st-emph" title="One at a time; damage can break it (a Constitution save), and so can falling to 0 HP or being incapacitated">
              <ConcBadge spell={spell} size={13} /> Concentration
            </span>
          )}
          {spell.castingTime === 'reaction' && (
            <span className="st-emph" title="Cast with your reaction: one a round, on anyone's turn">
              <ReactionBadge spell={spell} size={13} /> Reaction
            </span>
          )}
          {spell.ritual && <span className="cs-tag table">ritual</span>}
        </div>
        {meta && <div className="cs-meta">{meta}</div>}
        <SpellFullText spell={spell} />
        <div className="hp-buttons">
          <button type="button" className="primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** The SRD's lines as paragraphs, with its small tables and bullet lists. */
function Blocks({ lines, lead }: { lines: string[]; lead?: string }) {
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!;
    if (line.startsWith('|')) {
      const rows: string[][] = [];
      for (; i < lines.length && lines[i]!.startsWith('|'); i++) {
        const cells = lines[i]!.split('|')
          .slice(1, -1)
          .map((c) => c.trim());
        if (!cells.every((c) => /^-+$/.test(c))) rows.push(cells);
      }
      out.push(
        <table key={i} className="srd-table">
          <thead>
            <tr>
              {rows[0]!.map((c, k) => (
                <th key={k}>{inline(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map((r, j) => (
              <tr key={j}>
                {r.map((c, k) => (
                  <td key={k}>{inline(c)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
    } else if (line.startsWith('- ')) {
      const items: string[] = [];
      for (; i < lines.length && lines[i]!.startsWith('- '); i++) items.push(lines[i]!.slice(2));
      out.push(
        <ul key={i}>
          {items.map((x, k) => (
            <li key={k}>{inline(x)}</li>
          ))}
        </ul>,
      );
    } else {
      out.push(
        <p key={i}>
          {lead && out.length === 0 && <b>{lead} </b>}
          {inline(line)}
        </p>,
      );
      i++;
    }
  }
  return <>{out}</>;
}

/** The SRD's bold and italic marks: ***bold italic***, **bold**, *italic*. */
function inline(s: string): ReactNode {
  return s.split(/(\*{1,3}[^*]+\*{1,3})/).map((part, k) => {
    const m = /^(\*{1,3})([^*]+)\1$/.exec(part);
    if (!m) return <Fragment key={k}>{part}</Fragment>;
    return m[1]!.length === 1 ? <i key={k}>{m[2]}</i> : <b key={k}>{m[2]}</b>;
  });
}
