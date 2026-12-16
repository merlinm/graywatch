/*
 * A spell in words, wherever it is shown: its casting time, range and
 * duration; the small "to chat" button that posts it to the table's log;
 * and the card the log shows for it.
 */

import { spellEntry, type SpellEntry } from '@graywatch/engine';
import { SpellFullText } from './spellFullText';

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
  return <img className="conc-badge" src="/art/status/reaction.svg" width={size} height={size} alt="reaction" title={title} />;
}

export function ConcBadge({ spell, size = 15 }: { spell: Pick<SpellEntry, 'concentration'>; size?: number }) {
  if (!spell.concentration) return null;
  const title = 'Concentration: one at a time; damage can break it (a Constitution save), and so can falling to 0 HP or being incapacitated';
  return <img className="conc-badge" src="/art/status/concentration.svg" width={size} height={size} alt="concentration" title={title} />;
}
