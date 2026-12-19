/*
 * The small book beside an attack that does more than its numbers (a
 * Holy Avenger, Overdraw): a click opens a card that tells what, with a
 * button to post the card to the table's chat. A span, not a button, so it
 * sits inside a menu row that is itself a button.
 */

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface AttackNote {
  name: string;
  text: string;
}

/** A name with its book held to the last word, so a long name that wraps never leaves the book a line to itself. */
export function NamedBook({ name, notes, onShare, children }: { name: string; notes: AttackNote[]; onShare?: (() => void) | undefined; children?: ReactNode }) {
  const cut = name.lastIndexOf(' ');
  return (
    <>
      {name.slice(0, cut + 1)}
      <span className="atk-book-tail">
        {name.slice(cut + 1)}
        {children}
        <AttackBook name={name} notes={notes} onShare={onShare} />
      </span>
    </>
  );
}

export function AttackBook({ name, notes, onShare }: { name: string; notes: AttackNote[]; onShare?: (() => void) | undefined }) {
  const ref = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  /* Shut by a click elsewhere, or Escape. */
  useEffect(() => {
    if (!at) return;
    const down = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node) && !ref.current?.contains(e.target as Node)) setAt(null);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setAt(null);
    addEventListener('pointerdown', down, true);
    addEventListener('keydown', key);
    return () => {
      removeEventListener('pointerdown', down, true);
      removeEventListener('keydown', key);
    };
  }, [at]);
  if (!notes.length) return null;
  const toggle = (e: { stopPropagation(): void; preventDefault(): void }) => {
    e.stopPropagation();
    e.preventDefault();
    if (at) return setAt(null);
    const r = ref.current?.getBoundingClientRect();
    if (r) setAt({ x: r.left, y: r.bottom + 6 });
  };
  return (
    <span
      ref={ref}
      className="atk-book"
      role="button"
      tabIndex={0}
      title={`${name}: what it does`}
      aria-label={`${name}: what it does`}
      aria-expanded={!!at}
      onClick={toggle}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && toggle(e)}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
        <path
          d="M2 2.5h4.5A1.5 1.5 0 0 1 8 4v10a1.5 1.5 0 0 0-1.5-1.5H2zM14 2.5H9.5A1.5 1.5 0 0 0 8 4v10a1.5 1.5 0 0 1 1.5-1.5H14z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </svg>
      {at &&
        createPortal(
          <div
            ref={card}
            className="atk-book-card"
            role="dialog"
            aria-label={name}
            style={{ left: Math.min(at.x, window.innerWidth - 300), top: Math.min(at.y, window.innerHeight - 220) }}
            onClick={(e) => e.stopPropagation()}
          >
            <b className="atk-book-name">{name}</b>
            {notes.map((n) => (
              <p key={n.name}>
                <b>{n.name}</b>
                {n.text ? ` ${n.text}` : ''}
              </p>
            ))}
            {onShare && (
              <button
                type="button"
                className="atk-book-share"
                onClick={() => {
                  onShare();
                  setAt(null);
                }}
              >
                Post to chat
              </button>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}
