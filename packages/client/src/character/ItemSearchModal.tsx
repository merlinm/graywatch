/*
 * Adding to what a character carries: search the items Graywatch knows (the
 * SRD's weapons, armor, adventuring gear and magic items), pick one and how
 * many.
 */

import { useMemo, useState } from 'react';
import { itemRarity, RARITIES, SOURCES, sourceOf, SRD_CONTENT, type MagicInfo } from '@graywatch/engine';

export interface Found {
  id: string;
  name: string;
  kind: 'weapon' | 'armor' | 'gear' | 'pack' | 'magic';
  source: string;
  rarity: ReturnType<typeof itemRarity>;
  note: string;
  /** Searched as well, not shown in the list. */
  more?: string;
}

/** "Rare wondrous item · attunement": the SRD's own way of heading one. */
export function magicLine(m: MagicInfo): string {
  const att = m.attunement === true ? 'attunement' : m.attunement ? `attunement ${m.attunement}` : '';
  return [`${m.rarity.charAt(0).toUpperCase()}${m.rarity.slice(1)} ${m.type}`, att].filter(Boolean).join(' · ');
}

export const ALL_ITEMS: Found[] = [
  ...SRD_CONTENT.weapons.map((w) => ({
    id: w.id,
    name: w.name,
    kind: 'weapon' as const,
    source: w.source ?? sourceOf(w.id),
    rarity: 'none' as const,
    note: `${w.category} ${w.kind} weapon · ${w.damage} ${w.type}${w.properties.length ? ` · ${w.properties.join(', ')}` : ''}`,
  })),
  ...SRD_CONTENT.armor.map((a) => ({
    id: a.id,
    name: a.name,
    kind: 'armor' as const,
    source: a.source ?? sourceOf(a.id),
    rarity: 'none' as const,
    note:
      a.category === 'shield' ? `shield · +${a.base} AC` : `${a.category} armor · AC ${a.base}${a.dexMax === 0 ? '' : a.dexMax ? ' + Dex (max 2)' : ' + Dex'}`,
  })),
  ...SRD_CONTENT.items.map((i) => ({
    id: i.id,
    name: i.name,
    kind: i.contents ? ('pack' as const) : i.magic && !i.cost ? ('magic' as const) : ('gear' as const),
    source: i.source ?? sourceOf(i.id),
    rarity: itemRarity(i),
    note: i.contents
      ? `pack: ${i.contents.join(', ')}`
      : i.magic && !i.cost
        ? `${magicLine(i.magic)} — ${i.magic.summary}`
        : [i.cost, i.weightLb ? `${i.weightLb} lb` : ''].filter(Boolean).join(' · ') || 'gear',
    more: i.magic ? `magic ${i.magic.rarity} ${i.magic.summary}` : undefined,
  })),
].sort((a, b) => a.name.localeCompare(b.name));

export const KINDS = [
  ['all', 'All'],
  ['weapon', 'Weapons'],
  ['armor', 'Armor'],
  ['gear', 'Gear'],
  ['pack', 'Packs'],
  ['magic', 'Magic'],
] as const;

/** Items matching a search and the filters; names that match come before things that only mention it (a pack holding rope). */
export function searchItems(q: string, kind: string, source: string, rarity: string): Found[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = ALL_ITEMS.filter(
    (f) =>
      (kind === 'all' || f.kind === kind) &&
      (source === 'all' || f.source === source) &&
      (rarity === 'all' || f.rarity === rarity) &&
      words.every((w) => `${f.name} ${f.note} ${f.more ?? ''}`.toLowerCase().includes(w)),
  );
  const byName = (f: Found) => words.every((w) => f.name.toLowerCase().includes(w));
  return [...hits.filter(byName), ...hits.filter((f) => !byName(f))];
}

export function ItemSearchModal({
  name,
  onAdd,
  onCustom,
  onClose,
}: {
  name: string;
  /** Custom: a weapon, armor or shield of its own, or a custom item, made in the adjust dialog. */
  onCustom?(): void;
  /** Resolves to an error message, or null when added. */
  onAdd(item: string, qty: number): Promise<string | null>;
  onClose(): void;
}) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('all');
  const [source, setSource] = useState('all');
  const [rarity, setRarity] = useState('all');
  const [picked, setPicked] = useState<Found | null>(null);
  const [qty, setQty] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const found = useMemo(() => searchItems(q, kind, source, rarity), [q, kind, source, rarity]);
  const add = async () => {
    if (!picked) return;
    setBusy(true);
    setError(null);
    const err = await onAdd(picked.id, qty);
    setBusy(false);
    if (err) return setError(err);
    /* Stays open, so several things can be added in a row. */
    setAdded((a) => [...a, qty > 1 ? `${picked.name} ×${qty}` : picked.name]);
    setPicked(null);
    setQty(1);
  };

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal item-modal"
        role="dialog"
        aria-label={`Add an item: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <h2>
          Add an item <span>· {name}</span>
        </h2>
        <div className="item-search">
          <input autoFocus placeholder="Search: rope, longsword, potion, ring…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
          <span className="seg" role="group" aria-label="Kind">
            {KINDS.map(([k, label]) => (
              <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
                {label}
              </button>
            ))}
          </span>
        </div>
        <div className="item-filters">
          <label>
            Source{' '}
            <select value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="all">All sources</option>
              {SOURCES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Rarity{' '}
            <select value={rarity} onChange={(e) => setRarity(e.target.value)}>
              <option value="all">Any rarity</option>
              <option value="none">Not magic</option>
              {RARITIES.map((r) => (
                <option key={r} value={r}>
                  {r.charAt(0).toUpperCase() + r.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <span className="hp-hint">{found.length === 1 ? '1 item' : `${found.length} items`}</span>
        </div>
        <ul className="item-results" role="listbox" aria-label="Items found">
          {found.slice(0, 200).map((f) => (
            <li key={f.id}>
              <button
                type="button"
                role="option"
                aria-selected={picked?.id === f.id}
                className={picked?.id === f.id ? 'on' : ''}
                onClick={() => setPicked(f)}
                onDoubleClick={() => (setPicked(f), void onAdd(f.id, 1).then((err) => (err ? setError(err) : setAdded((a) => [...a, f.name]))))}
              >
                <b>{f.name}</b>
                <small>{f.note}</small>
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="cs-none">Nothing matches.</li>}
        </ul>
        {added.length > 0 && <p className="hp-hint">Added: {added.join(', ')}.</p>}
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          {onCustom && (
            <button
              type="button"
              className="item-custom"
              title="A weapon, armor or shield of its own, or a custom item with a name and notes"
              onClick={onCustom}
            >
              Custom…
            </button>
          )}
          <label className="item-qty">
            How many{' '}
            <input type="number" min={1} max={999} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(999, Math.floor(Number(e.target.value) || 1))))} />
          </label>
          <button type="button" onClick={onClose}>
            {added.length ? 'Done' : 'Cancel'}
          </button>
          <button type="submit" className="primary" disabled={!picked || busy}>
            {busy ? 'Adding…' : picked ? `Add ${picked.name}` : 'Add'}
          </button>
        </div>
      </form>
    </div>
  );
}
