/*
 * The gear on an inventory row: one weapon, armor or shield made one of a
 * kind. A weapon takes a bonus to hit and to damage, armor and a shield a
 * bonus to AC; each takes the brands of its kind (BRANDS_FOR), and may have
 * a name of its own. One taken from a stack stands alone in the
 * inventory; made plain again, it goes back on its stack.
 */

import { useState } from 'react';
import {
  BRAND_DICE,
  BRANDS_FOR,
  CREATURE_TYPES,
  DAMAGE_TYPES,
  ELEMENTS,
  brandWords,
  type Brand,
  type DamageType,
  type GearKind,
  type ItemMod,
} from '@graywatch/engine';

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
  kind,
  mod,
  onSave,
  onClose,
}: {
  /** The item's name now, and the plain item's. */
  name: string;
  plain: string;
  kind: GearKind;
  mod: ItemMod | undefined;
  /** Resolves to an error message, or null once saved. null: plain again. */
  onSave(mod: ItemMod | null): Promise<string | null>;
  onClose(): void;
}) {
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
    setBusy(true);
    const err = await onSave(m);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };
  const next: ItemMod =
    kind === 'weapon'
      ? { ...(own.trim() ? { name: own.trim() } : {}), ...(hit ? { hit } : {}), ...(dmg ? { dmg } : {}), ...(brands.length ? { brands } : {}) }
      : { ...(own.trim() ? { name: own.trim() } : {}), ...(ac ? { ac } : {}), ...(brands.length ? { brands } : {}) };

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal adj-modal"
        role="dialog"
        aria-label={`Adjust ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void save(next);
        }}
      >
        <h2>
          Adjust <span>· {name}</span>
        </h2>
        <p className="hp-hint">
          {mod
            ? 'This one is one of a kind.'
            : 'One taken from what is carried becomes one of a kind, kept apart in the inventory; made plain again, it goes back.'}
        </p>
        <label className="adj-name">
          Name
          <input value={own} maxLength={60} placeholder={plain} onChange={(e) => setOwn(e.target.value)} />
        </label>
        {kind === 'weapon' ? (
          <>
            <Stepper label="To hit" value={hit} onChange={setHit} />
            <Stepper label="Damage" value={dmg} onChange={setDmg} />
          </>
        ) : (
          <Stepper label="AC" value={ac} onChange={setAc} />
        )}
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
                  <select aria-label="Element" value={b.element} onChange={(e) => setBrand(n, { ...b, element: e.target.value as (typeof ELEMENTS)[number] })}>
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
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          {mod && (
            <button type="button" disabled={busy} onClick={() => void save(null)}>
              Make plain
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
