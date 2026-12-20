/*
 * The gear on an inventory row: one weapon, armor or shield made one of a
 * kind. A weapon takes a bonus to hit and to damage, armor and a shield a
 * bonus to AC; each takes the brands of its kind (BRANDS_FOR), and may have
 * a name of its own and notes. One taken from a stack stands alone in the
 * inventory; made plain again, it goes back on its stack.
 *
 * Opened from the add menu's Custom (`create`), it makes a new one: an item
 * type first (a weapon, armor or a shield, made from which; or a custom
 * item, a name and notes with no powers of its own).
 */

import { useState } from 'react';
import {
  SRD_CONTENT,
  BRAND_DICE,
  BRANDS_FOR,
  CREATURE_TYPES,
  DAMAGE_TYPES,
  ELEMENTS,
  brandWords,
  type Brand,
  type DamageType,
  type ItemMod,
  type ModKind,
} from '@graywatch/engine';

/** What a new custom item is: its type, as the add menu's Custom offers them. */
const TYPES: [ModKind, string][] = [
  ['weapon', 'Weapon'],
  ['armor', 'Armor'],
  ['shield', 'Shield'],
  ['gear', 'Custom'],
];
/** The plain items of a type, to make a new one from. */
const basesOf = (k: ModKind): { id: string; name: string }[] =>
  k === 'weapon'
    ? [...SRD_CONTENT.weapons].sort((a, b) => a.name.localeCompare(b.name))
    : k === 'armor'
      ? SRD_CONTENT.armor.filter((a) => a.category !== 'shield')
      : k === 'shield'
        ? SRD_CONTENT.armor.filter((a) => a.category === 'shield')
        : [];

type Dice = (typeof BRAND_DICE)[number];

const BRAND_NAMES: Record<Brand['id'], string> = {
  bane: 'Bane',
  elemental: 'Elemental',
  'holy-avenger': 'Holy Avenger',
  vicious: 'Vicious',
  'life-stealing': 'Life-stealing',
  wounding: 'Wounding',
  swift: 'Swift',
  defending: 'Defending',
  adamantine: 'Adamantine',
  mithral: 'Mithral',
  resistance: 'Resistance',
  'arrow-catching': 'Arrow-catching',
};

/** A brand as it comes, ready to be set. */
const fresh = (id: Brand['id']): Brand =>
  id === 'bane'
    ? { id, types: ['undead'], dice: '2d6', type: 'radiant' }
    : id === 'elemental'
      ? { id, element: 'fire', dice: '1d6' }
      : id === 'resistance'
        ? { id, type: 'fire' }
        : ({ id } as Brand);

function Stepper({ label, value, onChange }: { label: string; value: number; onChange(n: number): void }) {
  return (
    <label className="hp-amount adj-step">
      <span className="adj-step-label">{label}</span>
      <span className="rest-dice" role="group" aria-label={label}>
        <button type="button" aria-label="Less" disabled={value <= -5} onClick={() => onChange(value - 1)}>
          −
        </button>
        <b aria-live="polite">{value < 0 ? value : `+${value}`}</b>
        <button type="button" aria-label="More" disabled={value >= 5} onClick={() => onChange(value + 1)}>
          +
        </button>
      </span>
    </label>
  );
}

export function ItemAdjustModal({
  name,
  plain,
  kind: was,
  mod,
  create = false,
  onSave,
  onClose,
}: {
  /** The item's name now, and the plain item's. */
  name: string;
  plain: string;
  kind: ModKind;
  mod: ItemMod | undefined;
  /** A new one, from the add menu's Custom: its type and what it is made from are picked here. */
  create?: boolean;
  /** Resolves to an error message, or null once saved. null: plain again. `base`: a new one's plain item ('custom' for a custom item). */
  onSave(mod: ItemMod | null, base?: string): Promise<string | null>;
  onClose(): void;
}) {
  const [kind, setKind] = useState<ModKind>(was);
  const [base, setBase] = useState(() => basesOf(was)[0]?.id ?? 'custom');
  const [notes, setNotes] = useState(mod?.notes ?? '');
  const [own, setOwn] = useState(mod?.name ?? '');
  const [hit, setHit] = useState(mod?.hit ?? 0);
  const [dmg, setDmg] = useState(mod?.dmg ?? 0);
  const [ac, setAc] = useState(mod?.ac ?? 0);
  const [brands, setBrands] = useState<Brand[]>(mod?.brands ?? []);
  const [adding, setAdding] = useState<Brand['id'] | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setBrand = (n: number, b: Brand) => setBrands(brands.map((x, i) => (i === n ? b : x)));
  const save = async (m: ItemMod | null) => {
    if (kind === 'gear' && m && !m.name) return setError('A custom item needs a name.');
    setBusy(true);
    const err = await onSave(m, create ? (kind === 'gear' ? 'custom' : base) : undefined);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };
  const named = { ...(own.trim() ? { name: own.trim() } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}) };
  const next: ItemMod =
    kind === 'gear'
      ? named
      : kind === 'weapon'
        ? { ...named, ...(hit ? { hit } : {}), ...(dmg ? { dmg } : {}), ...(brands.length ? { brands } : {}) }
        : { ...named, ...(ac ? { ac } : {}), ...(brands.length ? { brands } : {}) };
  /* A new one's type changed: what it is made from, and the brands it may keep. */
  const pickType = (k: ModKind) => {
    setKind(k);
    setBase(basesOf(k)[0]?.id ?? 'custom');
    setBrands(k === 'gear' ? [] : brands.filter((b) => BRANDS_FOR[k].includes(b.id)));
  };
  const baseName = basesOf(kind).find((b) => b.id === base)?.name;

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal adj-modal"
        role="dialog"
        aria-label={create ? 'A custom item' : `Adjust ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void save(next);
        }}
      >
        <h2>
          {create ? (
            'A custom item'
          ) : (
            <>
              Adjust <span>· {name}</span>
            </>
          )}
        </h2>
        <p className="hp-hint">
          {create
            ? 'A weapon, armor or a shield of its own, or a custom item: a thing with a name and notes, and no powers of its own.'
            : kind === 'gear'
              ? 'A custom item: its name and notes.'
              : mod
                ? 'This one is one of a kind.'
                : 'One taken from what is carried becomes one of a kind, kept apart in the inventory; made plain again, it goes back.'}
        </p>
        {create && (
          <div className="adj-row adj-type">
            <label>
              Item type{' '}
              <select value={kind} onChange={(e) => pickType(e.target.value as ModKind)}>
                {TYPES.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {kind !== 'gear' && basesOf(kind).length > 1 && (
              <label>
                Made from{' '}
                <select value={base} onChange={(e) => setBase(e.target.value)}>
                  {basesOf(kind).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        <label className="adj-name">
          Name
          <input
            value={own}
            maxLength={60}
            required={kind === 'gear'}
            placeholder={create ? (kind === 'gear' ? 'What it is called' : (baseName ?? '')) : plain}
            onChange={(e) => setOwn(e.target.value)}
          />
        </label>
        <label className="adj-name adj-notes">
          Notes
          <textarea
            value={notes}
            maxLength={500}
            rows={3}
            placeholder="Where it came from, what it does, what the table agreed"
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        {kind === 'gear' ? null : kind === 'weapon' ? (
          <>
            <Stepper label="To hit" value={hit} onChange={setHit} />
            <Stepper label="Damage" value={dmg} onChange={setDmg} />
          </>
        ) : (
          <Stepper label="AC" value={ac} onChange={setAc} />
        )}
        {kind !== 'gear' && (
          <>
            <h3 className="adj-head">Brands</h3>
            {brands.length === 0 && <p className="hp-hint">None.</p>}
            <ul className="adj-brands">
              {brands.map((b, n) => (
                <li key={n}>
                  <div className="adj-brand-top">
                    <b>{BRAND_NAMES[b.id]}</b>
                    <button
                      type="button"
                      className="cs-remove"
                      aria-label={`Take off ${BRAND_NAMES[b.id]}`}
                      onClick={() => setBrands(brands.filter((_, i) => i !== n))}
                    >
                      <svg viewBox="0 0 10 10" aria-hidden="true">
                        <path d="M3 3l4 4M7 3l-4 4" />
                      </svg>
                    </button>
                  </div>
                  {b.id === 'bane' && (
                    <>
                      <div className="adj-types" role="group" aria-label="Against">
                        {CREATURE_TYPES.map((t) => {
                          const on = b.types.includes(t);
                          return (
                            <button
                              key={t}
                              type="button"
                              className={on ? 'on' : ''}
                              aria-pressed={on}
                              disabled={!on && b.types.length >= 4}
                              onClick={() => setBrand(n, { ...b, types: on ? b.types.filter((x) => x !== t) : [...b.types, t] })}
                            >
                              {t}
                            </button>
                          );
                        })}
                      </div>
                      <div className="adj-row">
                        <select aria-label="Dice" value={b.dice} onChange={(e) => setBrand(n, { ...b, dice: e.target.value as Dice })}>
                          {BRAND_DICE.map((d) => (
                            <option key={d}>{d}</option>
                          ))}
                        </select>
                        <select aria-label="Damage type" value={b.type} onChange={(e) => setBrand(n, { ...b, type: e.target.value as DamageType })}>
                          {DAMAGE_TYPES.map((d) => (
                            <option key={d}>{d}</option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                  {b.id === 'resistance' && (
                    <div className="adj-row">
                      <select aria-label="Resists" value={b.type} onChange={(e) => setBrand(n, { ...b, type: e.target.value as DamageType })}>
                        {DAMAGE_TYPES.map((d) => (
                          <option key={d}>{d}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {b.id === 'elemental' && (
                    <div className="adj-row">
                      <select aria-label="Dice" value={b.dice} onChange={(e) => setBrand(n, { ...b, dice: e.target.value as Dice })}>
                        {BRAND_DICE.map((d) => (
                          <option key={d}>{d}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Element"
                        value={b.element}
                        onChange={(e) => setBrand(n, { ...b, element: e.target.value as (typeof ELEMENTS)[number] })}
                      >
                        {ELEMENTS.map((d) => (
                          <option key={d}>{d}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <p className="hp-hint">{brandWords(b)}</p>
                </li>
              ))}
            </ul>
            {brands.length < 4 && (
              <div className="adj-row">
                <select aria-label="Brand to add" value={adding} onChange={(e) => setAdding(e.target.value as Brand['id'] | '')}>
                  <option value="">Add a brand…</option>
                  {BRANDS_FOR[kind]
                    .filter((id) => id === 'bane' || !brands.some((b) => b.id === id))
                    .map((id) => (
                      <option key={id} value={id}>
                        {BRAND_NAMES[id]}
                      </option>
                    ))}
                </select>
                <button type="button" disabled={!adding} onClick={() => adding && (setBrands([...brands, fresh(adding)]), setAdding(''))}>
                  Add
                </button>
              </div>
            )}
          </>
        )}
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          {mod && kind !== 'gear' && (
            <button type="button" disabled={busy} onClick={() => void save(null)}>
              Make plain
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : create ? 'Add' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
