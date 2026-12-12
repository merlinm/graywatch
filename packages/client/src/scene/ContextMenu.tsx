/*
 * The map's right-click menu. Items may open a submenu of options (attacks,
 * spells); an option that cannot be used now is shown greyed with its reason.
 * Long submenus scroll and get a filter box.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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

/**
 * Which submenu is open, switched with a little patience: a pointer on its way
 * to an open submenu crosses other rows, and those must not snatch it away.
 * Switching waits a moment and is called off once the pointer reaches the
 * submenu (`hold`).
 */
function useHoverIntent() {
  const [open, setOpen] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hold = () => clearTimeout(timer.current);
  const enter = (i: number | null) => {
    hold();
    if (i === open) return;
    if (open === null) return setOpen(i);
    timer.current = window.setTimeout(() => setOpen(i), 220);
  };
  const set = (i: number | null) => {
    hold();
    setOpen(i);
  };
  return { open, set, enter, hold };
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
  const { open, set: setOpen, enter } = useHoverIntent();
  const [place, setPlace] = useState({ x, y, flip: false });

  /* Keep it on screen: inside the map area, and open submenus to the left near the right edge. */
  useEffect(() => {
    const el = box.current;
    const area = el?.offsetParent?.getBoundingClientRect();
    if (!el || !area) return;
    const r = el.getBoundingClientRect();
    setPlace({ x: Math.min(x, area.width - r.width - 8), y: Math.min(y, area.height - r.height - 8), flip: x + r.width + 300 > area.width });
  }, [x, y]);

  const area = () => box.current?.offsetParent?.getBoundingClientRect();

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
        return (
          <div key={it.label} className="ctx-item-wrap" onMouseEnter={() => enter(it.sub ? i : null)}>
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
              <SubMenu label={it.label} options={it.sub} flip={place.flip} area={area} pick={it.pick} hover={it.hover} onClose={onClose} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * A submenu of options. An option with its own `sub` (a slot level's
 * spells) opens a further column beside this one, level with its top.
 */
function SubMenu({
  label,
  options,
  flip,
  area,
  pick,
  hover,
  onClose,
  top,
  onEnter,
}: {
  label: string;
  options: Option[];
  flip: boolean;
  /** Where its top sits in the column it opens from: level with the row that opened it. */
  top?: number;
  /** The pointer reached it. */
  onEnter?: () => void;
  /** The map area the menu must stay inside. */
  area(): DOMRect | undefined;
  pick?: (o: Option) => void;
  hover?: (o: Option | null) => void;
  onClose(): void;
}) {
  const [filter, setFilter] = useState('');
  const { open, set: setOpen, enter, hold } = useHoverIntent();
  const el = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  /* The open row's top within this column, for the column it opens. */
  const rowTop = (k: number) => {
    const b = rows.current[k];
    const list = b?.parentElement;
    return b && list ? list.offsetTop + b.offsetTop - list.scrollTop - 5 : undefined;
  };
  /* Which side it opens on, and how far it slides to stay inside the map area when neither side has room (over the column before). */
  const [fit, setFit] = useState<{ flip: boolean; dx: number; dy: number }>({ flip, dx: 0, dy: 0 });
  useLayoutEffect(() => {
    const box = el.current;
    const a = area();
    const parent = box?.parentElement?.getBoundingClientRect();
    if (!box || !a || !parent) return;
    const r = box.getBoundingClientRect();
    const right = a.right - parent.right;
    const left = parent.left - a.left;
    const side = r.width <= right ? false : r.width <= left ? true : left > right;
    const x = side ? parent.left - r.width : parent.right;
    const dx = Math.min(0, a.right - 4 - (x + r.width)) + Math.max(0, a.left + 4 - x);
    const dy = Math.min(0, a.bottom - 4 - r.bottom);
    setFit({ flip: side, dx, dy });
  }, [options]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = options.filter((o) => !filter || o.label.toLowerCase().includes(filter.toLowerCase()));
  const nested = open !== null ? shown[open] : undefined;
  return (
    <div
      ref={el}
      className={`ctx-sub ${fit.flip ? 'flip' : ''}`}
      style={{ ...(top !== undefined ? { top } : {}), ...(fit.dx || fit.dy ? { transform: `translate(${fit.dx}px, ${fit.dy}px)`, zIndex: 2 } : {}) }}
      role="menu"
      aria-label={label}
      onMouseEnter={onEnter}
      onMouseLeave={() => hover?.(null)}
    >
      {options.length > 8 && (
        <input
          className="ctx-filter"
          aria-label={`Filter ${label.toLowerCase()}`}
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
            ref={(b) => {
              rows.current[k] = b;
            }}
            role="menuitem"
            aria-haspopup={o.sub ? 'menu' : undefined}
            aria-expanded={o.sub ? open === k : undefined}
            className={`ctx-option ${o.sub ? 'has-sub' : ''} ${open === k ? 'open' : ''}`}
            disabled={!!o.reason}
            title={o.reason ?? undefined}
            onMouseEnter={() => {
              enter(o.sub && !o.reason ? k : null);
              hover?.(o.reason || o.sub ? null : o);
            }}
            onClick={() => {
              if (o.sub) return setOpen(open === k ? null : k);
              pick?.(o);
              onClose();
            }}
          >
            <span className="ctx-option-label">
              {o.label}
              {o.sub && <span className="caret">›</span>}
            </span>
            <small>{o.reason ?? o.note}</small>
          </button>
        ))}
        {!shown.length && <div className="ctx-reason">Nothing matches.</div>}
      </div>
      {nested?.sub && (
        <SubMenu
          key={open}
          label={nested.label}
          options={nested.sub}
          flip={fit.flip}
          top={rowTop(open!)}
          area={area}
          pick={pick}
          hover={hover}
          onClose={onClose}
          onEnter={hold}
        />
      )}
    </div>
  );
}
