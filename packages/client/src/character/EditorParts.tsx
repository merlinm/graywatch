/*
 * The character editor's frame: a breadcrumb of tabs across the top, and the
 * game-like tiles its big picks (race, class, background, subclass) are
 * made with.
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Ability } from '@graywatch/engine';

export interface Crumb {
  id: string;
  label: string;
  /** How much is left to choose there (0: done; null: nothing to count). */
  left: number | null;
}

/** Tabs as a breadcrumb: each step numbered, ticked when done, the current one lit. Gated, the steps open left to right: none past the first unfinished one, and the trail behind the current step is gilded. */
export function Crumbs({
  crumbs,
  current,
  onGo,
  label,
  gated,
}: {
  crumbs: Crumb[];
  current: string;
  onGo: (id: string) => void;
  label: string;
  gated?: boolean;
}) {
  const firstOpen = crumbs.findIndex((c) => c.left);
  const at = crumbs.findIndex((c) => c.id === current);
  return (
    <nav className={`crumbs ${gated ? 'gated' : ''}`} aria-label={label}>
      <ol role="tablist">
        {crumbs.map((c, i) => (
          <li key={c.id}>
            <button
              role="tab"
              id={`crumb-${c.id}`}
              aria-selected={c.id === current}
              aria-controls={`tab-${c.id}`}
              className={`crumb ${c.id === current ? 'current' : ''} ${c.left === 0 ? 'done' : c.left ? 'open' : ''} ${gated && i < at ? 'past' : ''}`}
              disabled={gated && firstOpen >= 0 && i > firstOpen && c.id !== current}
              title={gated && firstOpen >= 0 && i > firstOpen ? `Finish ${crumbs[firstOpen]!.label} first` : undefined}
              onClick={() => onGo(c.id)}
            >
              <span className="crumb-mark" aria-hidden>
                {c.left === 0 ? '✓' : c.left ? c.left : i + 1}
              </span>
              {c.label}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Smaller tabs inside a tab (the Choices tab's sources). */
export function SubTabs({ tabs, current, onGo }: { tabs: Crumb[]; current: string; onGo: (id: string) => void }) {
  return (
    <div className="subtabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === current} className={t.id === current ? 'current' : ''} onClick={() => onGo(t.id)}>
          {t.label}
          {t.left ? <span className="need-badge">{t.left}</span> : t.left === 0 ? <span className="done-badge">✓</span> : null}
        </button>
      ))}
    </div>
  );
}

export interface Tile {
  id: string;
  label: string;
  note?: string;
  icon?: ReactNode;
  /** The colour it glows in when pointed at or chosen. */
  glow?: string;
  tag?: string;
  disabled?: boolean;
  title?: string;
}

/**
 * Big picks as game tiles: lift and glow on hover, a pulsing gilt frame and a ribbon once chosen.
 * `wide`: short tiles in a row (a subclass among a class's few), the name with a small icon beside it,
 * no note (it shows on hover) and no ribbon: the gilt frame says it is chosen.
 */
export function TileGrid({
  tiles,
  value,
  onPick,
  onPreview,
  label,
  size = 'normal',
}: {
  tiles: Tile[];
  value: string | null | undefined;
  onPick: (id: string) => void;
  onPreview?: (id: string | null) => void;
  label: string;
  size?: 'normal' | 'small' | 'wide';
}) {
  const wide = size === 'wide';
  return (
    <div className={`tile-grid ${size}`} role="radiogroup" aria-label={label} onMouseLeave={() => onPreview?.(null)}>
      {tiles.map((t) => {
        const on = value === t.id;
        return (
          <button
            key={t.id}
            role="radio"
            aria-checked={on}
            disabled={t.disabled}
            title={t.title ?? (wide && t.tag ? [t.note, t.tag].filter(Boolean).join(' · ') : t.note)}
            className={`tile ${on ? 'chosen' : ''} ${t.icon ? '' : 'plain'}`}
            style={t.glow ? ({ '--glow': t.glow } as CSSProperties) : undefined}
            onClick={() => (onPick(t.id), onPreview?.(null))}
            onMouseEnter={() => onPreview?.(t.id)}
            onFocus={() => onPreview?.(t.id)}
            onBlur={() => onPreview?.(null)}
          >
            {t.icon && !wide && <span className="tile-icon">{t.icon}</span>}
            <span className="tile-name">{t.label}</span>
            {t.icon && wide && <span className="tile-icon">{t.icon}</span>}
            {t.tag && !wide && <span className="tile-tag">{t.tag}</span>}
            {t.note && !wide && <span className="tile-note">{t.note}</span>}
            {on && !wide && <span className="tile-ribbon">Chosen</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Holds content that changes as the pointer moves (a callout for the tile
 * pointed at) at the tallest it has been, so it never shrinks under the
 * pointer. Otherwise, scrolled to the bottom, a shorter callout pulls the
 * page up, another tile slides under the pointer, its callout swaps in, and
 * the screen jitters. A new `group` (another choice) starts afresh; `hold`
 * false (the pointer is not on the tiles) lets it take its own height.
 */
export function Steady({ group, hold = true, children }: { group: string; hold?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const tallest = useRef(0);
  const [min, setMin] = useState(0);
  /* A new group, or the pointer gone from the tiles (the jitter is only theirs): back to its own height, so a shorter callout (features folded away) does not leave empty room. */
  useEffect(() => {
    if (hold) return;
    tallest.current = 0;
    setMin(0);
  }, [hold]);
  useEffect(() => {
    tallest.current = 0;
    setMin(0);
  }, [group]);
  useEffect(() => {
    const el = box.current?.firstElementChild;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      const h = (el as HTMLElement).offsetHeight;
      if (hold && h > tallest.current) setMin((tallest.current = h));
    });
    watch.observe(el);
    return () => watch.disconnect();
  });
  return (
    <div ref={box} style={min ? { minHeight: min } : undefined}>
      <div>{children}</div>
    </div>
  );
}

const ABILITY_NAME: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/** A race's (and subrace's) traits: ability bonuses and darkvision, then each feature. */
export function Traits({
  grants,
}: {
  grants: (
    { abilityBonus?: Partial<Record<Ability, number>>; features?: { id: string; name: string; summary: string }[]; darkvisionFt?: number } | undefined
  )[];
}) {
  const bonus = new Map<Ability, number>();
  for (const g of grants) for (const [k, v] of Object.entries(g?.abilityBonus ?? {})) bonus.set(k as Ability, (bonus.get(k as Ability) ?? 0) + (v ?? 0));
  const features = grants.flatMap((g) => g?.features ?? []);
  const dark = Math.max(0, ...grants.map((g) => g?.darkvisionFt ?? 0));
  return (
    <div className="small traits">
      {bonus.size > 0 && (
        <p>
          {[...bonus].map(([a, v]) => `${ABILITY_NAME[a]} ${fmt(v)}`).join(', ')}
          {dark ? ` · darkvision ${dark} ft` : ''}
        </p>
      )}
      <ul className="plain">
        {features.map((f) => (
          <li key={f.id}>
            <b>{f.name}.</b> {f.summary}
          </li>
        ))}
      </ul>
    </div>
  );
}
