/*
 * A spell in words, wherever it is shown: its casting time, range and
 * duration; the small "to chat" button that posts it to the table's log;
 * and the card the log shows for it.
 */

import { spellEntry, type SpellEntry } from '@graywatch/engine';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SpellFullText } from './spellFullText';

/*
 * A tooltip that shows sooner than the browser's own (300ms, about 40% less),
 * drawn in a portal so a scrolling panel cannot clip it.
 */
export function QuickTip({ tip, children }: { tip: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>(undefined);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = () => {
    timer.current = window.setTimeout(() => {
      const r = ref.current?.getBoundingClientRect();
      if (r) setAt({ x: r.left + r.width / 2, y: r.bottom + 6 });
    }, 300);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setAt(null);
  };
  return (
    <span ref={ref} className="quick-tip" aria-label={tip} onMouseEnter={show} onMouseLeave={hide} onMouseDown={hide}>
      {children}
      {at &&
        createPortal(
          <div className="quick-tip-box" role="tooltip" style={{ left: Math.min(Math.max(at.x, 140), window.innerWidth - 140), top: at.y }}>
            {tip}
          </div>,
          document.body,
        )}
    </span>
  );
}

const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

export const spellRange = (s: SpellEntry) => s.rangeText ?? (typeof s.rangeFt === 'number' ? `${s.rangeFt} ft` : s.rangeFt);

export const spellDuration = (s: SpellEntry) =>
  s.duration ??
  (s.durationRounds === null
    ? 'instant'
    : s.durationRounds >= 600
      ? `${Math.round(s.durationRounds / 600)} hour${s.durationRounds >= 1200 ? 's' : ''}`
      : s.durationRounds >= 10
        ? `${Math.round(s.durationRounds / 10)} min`
        : `${s.durationRounds} round${s.durationRounds === 1 ? '' : 's'}`);

export const spellCasting = (s: SpellEntry) =>
  s.castingTime === 'bonus'
    ? 'bonus action'
    : s.castingTime === 'action'
      ? '1 action'
      : (s.castingText ?? (s.castingTime === 'reaction' ? 'reaction' : 'longer'));

/** "3rd-level evocation", "evocation cantrip". */
export const spellKind = (s: SpellEntry) => (s.level === 0 ? `${s.school} cantrip` : `${ordinal(s.level)}-level ${s.school}`);

/** Casting time, range, duration and the rest, on one line. */
export const spellMeta = (s: SpellEntry) =>
  [spellCasting(s), spellRange(s), spellDuration(s), s.concentration ? 'concentration' : '', s.ritual ? 'ritual' : ''].filter(Boolean).join(' · ');

/** The tiny "to chat" button beside a spell. `onShare` absent: nowhere to post it (shown, greyed, with the reason). */
export function ShareSpell({ spell, onShare, why }: { spell: SpellEntry; onShare?: (() => void) | undefined; why?: string }) {
  const title = onShare ? `Post ${spell.name} to the table's chat` : (why ?? 'Not at a table');
  return (
    <button
      type="button"
      className="share-spell"
      title={title}
      aria-label={title}
      disabled={!onShare}
      onClick={(e) => {
        e.stopPropagation();
        onShare?.();
      }}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
        <path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v6a1.5 1.5 0 0 1-1.5 1.5H7l-3 3v-3h-.5A1.5 1.5 0 0 1 2 9.5z" fill="currentColor" />
      </svg>
    </button>
  );
}

/** The same speech bubble, for a feature or an attack; without onShare it is greyed out, saying why. */
export function ShareFeature({ name, onShare, why }: { name: string; onShare?: (() => void) | undefined; why?: string }) {
  const title = onShare ? `Post ${name} to the table's chat` : (why ?? 'Not at a table');
  return (
    <button
      type="button"
      className="share-spell"
      title={title}
      aria-label={title}
      disabled={!onShare}
      onClick={(e) => {
        e.stopPropagation();
        onShare?.();
      }}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
        <path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v6a1.5 1.5 0 0 1-1.5 1.5H7l-3 3v-3h-.5A1.5 1.5 0 0 1 2 9.5z" fill="currentColor" />
      </svg>
    </button>
  );
}

/** A feature's speech bubble: opens its whole description, which has the button that posts it. */
export function AboutFeature({ name, onOpen }: { name: string; onOpen(): void }) {
  const title = `${name}: what it does, and post it to the table's chat`;
  return (
    <button
      type="button"
      className="share-spell"
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
        <path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v6a1.5 1.5 0 0 1-1.5 1.5H7l-3 3v-3h-.5A1.5 1.5 0 0 1 2 9.5z" fill="currentColor" />
      </svg>
    </button>
  );
}

/** What a feature (or an attack) is, shown in full */
export interface FeatureText {
  name: string;
  text: string;
  /** Settled at the table with the GM. */
  gm?: boolean;
  /** What else it is or does, each by name (a weapon's properties, a brand, a weapon effect). */
  notes?: { name: string; text: string }[];
  /** Posts it to the table's chat; or `why` it cannot. */
  onShare?: (() => void) | undefined;
  why?: string | undefined;
}

/** A feature's whole description in a pop-out, with Send to chat: closes on Esc, a click outside, or Close. */
export function FeatureTextModal({ f, onClose }: { f: FeatureText; onClose(): void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="hp-modal spell-text-modal" role="dialog" aria-label={f.name}>
        <h2>{f.name}</h2>
        {f.gm && (
          <div className="st-badges">
            <span className="cs-tag table" title="Shown on the sheet; the GM rules on it">
              with the GM
            </span>
          </div>
        )}
        <p>{f.text}</p>
        {f.notes?.map((n) => (
          <p key={n.name}>
            <b>{n.name}</b>
            {n.text ? `: ${n.text}` : ''}
          </p>
        ))}
        <div className="hp-buttons">
          <button
            type="button"
            disabled={!f.onShare}
            title={f.onShare ? `Post ${f.name} to the table's chat` : f.why}
            onClick={() => {
              f.onShare?.();
              onClose();
            }}
          >
            Send to chat
          </button>
          <button type="button" className="primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** A shared feature as the log shows it: its words as they were when shared. */
export function SharedFeature({ who, name, summary }: { who: string; name: string; summary: string }) {
  return (
    <div className="shared-spell">
      <div className="ss-head">
        <b>{name}</b> <span className="ss-kind">feature</span>
      </div>
      <div className="ss-text">{summary}</div>
      <div className="ss-by">shared by {who}</div>
    </div>
  );
}

/** A shared spell as the log shows it. */
export function SharedSpell({ who, spellId }: { who: string; spellId: string }) {
  const s = spellEntry(spellId);
  if (!s) return null;
  return (
    <div className="shared-spell">
      <div className="ss-head">
        <b>{s.name}</b> <ConcBadge spell={s} /> <span className="ss-kind">{spellKind(s)}</span>
      </div>
      <div className="ss-meta">{spellMeta(s)}</div>
      {/* Shared to be read: the whole of it, at once. */}
      <div className="ss-text">
        <SpellFullText spell={s} />
      </div>
      <div className="ss-by">shared by {who}</div>
    </div>
  );
}

/** The gold eye beside a spell that needs concentration: the same badge as on a concentrating token. */
/** A spell cast with a reaction: a small badge beside its name. */
export function ReactionBadge({ spell, size = 15 }: { spell: Pick<SpellEntry, 'castingTime'>; size?: number }) {
  if (spell.castingTime !== 'reaction') return null;
  const title = "Reaction: cast in answer to something, on anyone's turn; one reaction a round";
  return (
    <QuickTip tip={title}>
      <img className="conc-badge" src="/art/status/reaction.svg" width={size} height={size} alt="reaction" />
    </QuickTip>
  );
}

export function ConcBadge({ spell, size = 15 }: { spell: Pick<SpellEntry, 'concentration'>; size?: number }) {
  if (!spell.concentration) return null;
  const title = 'Concentration: one at a time; damage can break it (a Constitution save), and so can falling to 0 HP or being incapacitated';
  return (
    <QuickTip tip={title}>
      <img className="conc-badge" src="/art/status/concentration.svg" width={size} height={size} alt="concentration" />
    </QuickTip>
  );
}
