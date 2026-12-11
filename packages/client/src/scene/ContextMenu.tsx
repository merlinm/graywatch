/*
 * The map's right-click menu. Items may open a submenu of options (attacks,
 * spells); an option that cannot be used now is shown greyed with its reason.
 * Long submenus scroll and get a filter box.
 */

import { useEffect, useRef, useState } from 'react';
import type { Option } from './targeting';

export interface MenuItem {
  label: string;
  note?: string;
  /** Run it; the menu closes. */
  run?: () => void;
  /** Why it cannot be done now. */
  reason?: string | null;
  sub?: Option[];
  /** Pick from a submenu. */
  pick?: (o: Option) => void;
  /** Hovering a submenu option (to preview an area); null when leaving. */
  hover?: (o: Option | null) => void;
}

export function ContextMenu({
  x,
  y,
  title,
  subtitle,
  items,
  onClose,
}: {
  x: number;
  y: number;
  title: string;
  subtitle?: string;
  items: MenuItem[];
  onClose(): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [filter, setFilter] = useState('');
  const [place, setPlace] = useState({ x, y, flip: false });

  /* Keep it on screen: inside the map area, and open submenus to the left near the right edge. */
  useEffect(() => {
    const el = box.current;
    const area = el?.offsetParent?.getBoundingClientRect();
    if (!el || !area) return;
    const r = el.getBoundingClientRect();
    setPlace({ x: Math.min(x, area.width - r.width - 8), y: Math.min(y, area.height - r.height - 8), flip: x + r.width + 300 > area.width });
  }, [x, y]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && onClose();
    addEventListener('keydown', onKey);
    addEventListener('pointerdown', onDown, true);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('pointerdown', onDown, true);
    };
  }, [onClose]);

  return (
    <div ref={box} className="ctxmenu" role="menu" aria-label={title} style={{ left: place.x, top: place.y }} onContextMenu={(e) => e.preventDefault()}>
      <div className="ctx-title">
        {title}
        {subtitle && <div className="muted">{subtitle}</div>}
      </div>
      {items.map((it, i) => {
        const disabled = !!it.reason || (!!it.sub && it.sub.length === 0);
        const shown = it.sub?.filter((o) => !filter || o.label.toLowerCase().includes(filter.toLowerCase())) ?? [];
        return (
          <div key={it.label} className="ctx-item-wrap" onMouseEnter={() => (it.sub ? setOpen(i) : setOpen(null))}>
            <button
              role="menuitem"
              aria-haspopup={it.sub ? 'menu' : undefined}
              aria-expanded={it.sub ? open === i : undefined}
              className={`ctx-item ${open === i ? 'open' : ''}`}
              disabled={disabled}
              title={it.reason ?? undefined}
              onClick={() => {
                if (it.sub) setOpen(open === i ? null : i);
                else {
                  it.run?.();
                  onClose();
                }
              }}
            >
              <span>{it.label}</span>
              {it.sub ? <span className="caret">›</span> : it.note ? <small className="muted">{it.note}</small> : null}
            </button>
            {it.reason && <div className="ctx-reason">{it.reason}</div>}
            {it.sub && open === i && it.sub.length > 0 && (
              <div className={`ctx-sub ${place.flip ? 'flip' : ''}`} role="menu" aria-label={it.label} onMouseLeave={() => it.hover?.(null)}>
                {it.sub.length > 8 && (
                  <input
                    className="ctx-filter"
                    aria-label={`Filter ${it.label.toLowerCase()}`}
                    placeholder="Filter…"
                    value={filter}
                    autoFocus
                    onChange={(e) => setFilter(e.target.value)}
                  />
                )}
                <div className="ctx-sub-list">
                  {shown.map((o, k) => (
                    <button
                      key={`${o.label}-${k}`}
                      role="menuitem"
                      className="ctx-option"
                      disabled={!!o.reason}
                      onMouseEnter={() => it.hover?.(o.reason ? null : o)}
                      onClick={() => {
                        it.pick?.(o);
                        onClose();
                      }}
                    >
                      <span className="ctx-option-label">{o.label}</span>
                      <small>{o.reason ?? o.note}</small>
                    </button>
                  ))}
                  {!shown.length && <div className="ctx-reason">Nothing matches.</div>}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
