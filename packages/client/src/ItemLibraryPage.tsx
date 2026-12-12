/*
 * The item library: the same search as adding an item to a character, on a
 * whole page, with what the chosen item is beside the list: a weapon's
 * damage and properties, armor's class, a pack's contents, a magic item's
 * rarity and what it does.
 */

import { useMemo, useState, type CSSProperties } from 'react';
import { RARITIES, SOURCES, SRD_CONTENT } from '@graywatch/engine';
import { KINDS, magicLine, searchItems, type Found } from './character/ItemSearchModal';

const RARITY_GLOW: Record<string, string> = {
  none: '#c9a24a',
  common: '#b8b2a4',
  uncommon: '#4fb05a',
  rare: '#4a86d0',
  'very rare': '#9a5ad0',
  legendary: '#e08a2a',
  artifact: '#d04a3a',
};
const KIND_ICON: Record<Found['kind'], string> = { weapon: '⚔', armor: '⛨', gear: '⚒', pack: '🎒', magic: '✦' };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const itemName = (id: string) =>
  [...SRD_CONTENT.items, ...SRD_CONTENT.weapons, ...SRD_CONTENT.armor].find((x) => x.id === id)?.name ?? id.split(':').pop()!.replace(/-/g, ' ');

export function ItemLibraryPage() {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('all');
  const [source, setSource] = useState('all');
  const [rarity, setRarity] = useState('all');
  const [picked, setPicked] = useState<string | null>(null);
  const found = useMemo(() => searchItems(q, kind, source, rarity), [q, kind, source, rarity]);
  const shown = found.find((f) => f.id === picked) ?? found[0] ?? null;
  return (
    <div className="page lore-page item-lib-page">
      <h1>Items</h1>
      <p className="lore-lead">Weapons, armor, adventuring gear, packs and magic items. Pick one to see it in full.</p>
      <div className="item-lib">
        <section className="item-lib-search" aria-label="Find an item">
          <div className="item-search">
            <input autoFocus placeholder="Search: rope, longsword, potion, ring…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
          </div>
          <div className="item-search">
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
                    {cap(r)}
                  </option>
                ))}
              </select>
            </label>
            <span className="hp-hint">{found.length === 1 ? '1 item' : `${found.length} items`}</span>
          </div>
          <ul className="item-results" role="listbox" aria-label="Items found">
            {found.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={shown?.id === f.id}
                  className={shown?.id === f.id ? 'on' : ''}
                  onClick={() => setPicked(f.id)}
                >
                  <i className="item-lib-dot" style={{ background: RARITY_GLOW[f.rarity] ?? RARITY_GLOW.none }} aria-hidden="true" />
                  <b>{f.name}</b>
                  <small>{f.note}</small>
                </button>
              </li>
            ))}
            {found.length === 0 && <li className="cs-none">Nothing matches.</li>}
          </ul>
        </section>
        <div className="item-lib-detail">{shown ? <ItemDetail item={shown} /> : <p className="lore-lead">Nothing matches.</p>}</div>
      </div>
    </div>
  );
}

function ItemDetail({ item }: { item: Found }) {
  const weapon = SRD_CONTENT.weapons.find((w) => w.id === item.id);
  const armor = SRD_CONTENT.armor.find((a) => a.id === item.id);
  const gear = SRD_CONTENT.items.find((i) => i.id === item.id);
  const glow = RARITY_GLOW[item.rarity] ?? RARITY_GLOW.none!;
  const source = SOURCES.find((s) => s.id === item.source)?.name ?? item.source;
  const facts: [string, string][] = [];
  let what = '';
  if (weapon) {
    what = `${cap(weapon.category)} ${weapon.kind} weapon`;
    facts.push(['Damage', `${weapon.damage} ${weapon.type}${weapon.versatile ? ` (${weapon.versatile} two-handed)` : ''}`]);
    if (weapon.rangeFt) facts.push(['Range', `${weapon.rangeFt[0]} ft, up to ${weapon.rangeFt[1]} ft at disadvantage`]);
    if (weapon.properties.length) facts.push(['Properties', weapon.properties.join(', ')]);
  } else if (armor) {
    what = armor.category === 'shield' ? 'Shield' : `${cap(armor.category)} armor`;
    facts.push([
      'Armor class',
      armor.category === 'shield' ? `+${armor.base}` : `${armor.base}${armor.dexMax === 0 ? '' : armor.dexMax ? ` + Dex (max ${armor.dexMax})` : ' + Dex'}`,
    ]);
    if (armor.strength) facts.push(['Strength', `${armor.strength} or slower by 10 ft`]);
    if (armor.stealthDisadvantage) facts.push(['Stealth', 'disadvantage']);
  } else if (gear) {
    what = gear.magic ? magicLine(gear.magic) : gear.contents ? 'Equipment pack' : cap(gear.category ?? 'gear');
    if (gear.cost) facts.push(['Cost', gear.cost]);
    if (gear.weightLb) facts.push(['Weight', `${gear.weightLb} lb`]);
  }
  return (
    <article className="lore-card sub open item-detail" style={{ '--glow': glow } as CSSProperties}>
      <div className="lore-card-head">
        <span className="lore-medal item-medal" aria-hidden="true">
          {KIND_ICON[item.kind]}
        </span>
        <span className="lore-head-text">
          <span className="lore-name">{item.name}</span>
          <span className="lore-tagline">{what}</span>
          <span className="lore-facts left">
            {item.rarity !== 'none' && <span style={{ borderColor: glow }}>{cap(item.rarity)}</span>}
            {gear?.magic?.attunement && <span>{gear.magic.attunement === true ? 'needs attunement' : `attunement ${gear.magic.attunement}`}</span>}
            <span>{source}</span>
          </span>
        </span>
      </div>
      <div className="lore-body">
        {gear?.magic && <p className="item-detail-text">{gear.magic.summary}</p>}
        {gear?.magic && <p className="small muted">Its effects are played with the GM.</p>}
        {facts.length > 0 && (
          <dl className="item-facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {gear?.contents && (
          <>
            <h4 className="item-detail-h">Inside</h4>
            <ul className="plain item-contents">
              {gear.contents.map((c, i) => (
                <li key={i}>{c.startsWith('srd51:') || c.includes(':') ? itemName(c) : c}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </article>
  );
}
