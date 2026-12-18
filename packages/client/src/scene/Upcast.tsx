/*
 * Upcast: a spell cast from a higher slot. Shown only when one is free; a
 * click floats up the slot levels it could use, each a Roman numeral in its
 * own colour (the same for that level everywhere), more striking as they
 * climb.
 */

import { useEffect, useRef, useState } from 'react';

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];

/** A slot level's badge: its numeral in its colour. */
export function SlotBadge({ level, small = false }: { level: number; small?: boolean }) {
  return <span className={`slot-badge lv${level} ${small ? 'small' : ''}`}>{ROMAN[level]}</span>;
}

export function Upcast({
  base,
  slot,
  levels,
  onPick,
}: {
  base: number;
  slot: number;
  levels: { level: number; left: number; note?: string }[];
  onPick(level: number): void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);
  /* Only with a slot above the spell's own level free. */
  if (!levels.some((l) => l.level > base)) return null;
  return (
    <span className="upcast" ref={box}>
      {open && (
        <span className="upcast-stack" role="menu" aria-label="Cast from slot level">
          {levels.map((l, i) => (
            <button
              key={l.level}
              role="menuitemradio"
              aria-checked={l.level === slot}
              className={`upcast-pick ${l.level === slot ? 'on' : ''}`}
              style={{ animationDelay: `${i * 60}ms` }}
              title={l.note ? `Level ${l.level}, by Crimson Rite (${l.note})` : `Level ${l.level} slot (${l.left} left)`}
              onClick={() => {
                onPick(l.level);
                setOpen(false);
              }}
            >
              <SlotBadge level={l.level} />
              <small>{l.note ?? `${l.left} left`}</small>
            </button>
          ))}
        </span>
      )}
      <button
        className={`upcast-button ${slot > base ? 'up' : ''}`}
        aria-expanded={open}
        title={`Cast from a level ${slot} slot: click to change`}
        onClick={() => setOpen(!open)}
      >
        Upcast
        <SlotBadge level={slot} small />
      </button>
    </span>
  );
}
