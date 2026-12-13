/*
 * Hit points by hand: take damage, heal, set temporary hit points, change
 * the bonus to the maximum (Aid), or set current hit points outright. The
 * engine keeps hit points through play; this is how the owner (or the GM)
 * puts them right. Opened from the character sheet and the map's sidebar.
 */

import { DAMAGE_TYPES, type DamageType, type HpOp } from '@graywatch/engine';
import { useEffect, useRef, useState } from 'react';
import { session, type Me } from '../api';

export interface HpNow {
  hp: number;
  tempHp: number;
  /** The sheet's maximum, before any bonus. */
  baseMaxHp: number;
  maxHpBonus: number;
}

const OPS: { op: HpOp; label: string; hint: string }[] = [
  { op: 'damage', label: 'Damage', hint: 'Temporary hit points take it first.' },
  { op: 'heal', label: 'Heal', hint: 'Up to the maximum.' },
  { op: 'temp', label: 'Temporary', hint: 'They do not add up: choose the larger, or keep what you have. 0 clears them.' },
  { op: 'maxBonus', label: 'Max HP', hint: 'A bonus to the maximum, like Aid (+5). A rise lifts current hit points too; 0 ends it.' },
  { op: 'set', label: 'Set', hint: 'Current hit points, straight to this number.' },
];

export function HpModal({
  me,
  characterId,
  name,
  now,
  onClose,
  onDone,
}: {
  me: Me;
  characterId: number;
  name: string;
  now: HpNow;
  onClose(): void;
  onDone(): void;
}) {
  const [op, setOp] = useState<HpOp>('damage');
  const [value, setValue] = useState('');
  /* Damage by type: the first amount's type ('' untyped), and more parts of other types (8 slashing + 4 fire). */
  const [firstType, setFirstType] = useState<DamageType | ''>('');
  const [more, setMore] = useState<{ value: string; type: DamageType | '' }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const max = now.baseMaxHp + now.maxHpBonus;

  /* Each kind starts from what makes sense: nothing for damage and healing, the current value for the rest. */
  const pick = (o: HpOp) => {
    setOp(o);
    setError(null);
    setValue(o === 'temp' ? String(now.tempHp) : o === 'maxBonus' ? String(now.maxHpBonus) : o === 'set' ? String(now.hp) : '');
    setTimeout(() => input.current?.select(), 0);
  };
  useEffect(() => {
    input.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const amount = Number(value);
  const typed = op === 'damage' && (firstType !== '' || more.length > 0);
  const rows = [{ value, type: firstType }, ...more];
  const whole = (v: string) => v.trim() !== '' && Number.isInteger(Number(v));
  /* Typed, every part needs its type and an amount of at least 1. */
  const valid = typed ? rows.every((r) => r.type !== '' && whole(r.value) && Number(r.value) >= 1) : whole(value);
  const apply = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const parts = typed ? rows.map((r) => ({ type: r.type as DamageType, amount: Number(r.value) })) : undefined;
      const r = await session.submit(me.accountId, { characterId }, { type: 'character.hp', op, amount, ...(parts ? { parts } : {}) });
      if (r.ok) {
        onDone();
        onClose();
      } else setError(r.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const hint = OPS.find((o) => o.op === op)!.hint;

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal"
        role="dialog"
        aria-label={`Hit points: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void apply();
        }}
      >
        <h2>
          Hit points <span>· {name}</span>
        </h2>
        <div className="hp-now">
          <b>
            {now.hp}
            <small>/{max}</small>
          </b>
          <span>
            {now.tempHp > 0 && <>+{now.tempHp} temporary · </>}
            maximum {now.baseMaxHp}
            {now.maxHpBonus !== 0 && (
              <>
                {' '}
                {now.maxHpBonus > 0 ? '+' : '−'} {Math.abs(now.maxHpBonus)}
              </>
            )}
          </span>
        </div>
        <div className="seg hp-ops" role="tablist">
          {OPS.map((o) => (
            <button key={o.op} type="button" role="tab" aria-selected={op === o.op} className={op === o.op ? 'on' : ''} onClick={() => pick(o.op)}>
              {o.label}
            </button>
          ))}
        </div>
        <label className="hp-amount">
          <span>
            {op === 'damage'
              ? 'Damage taken'
              : op === 'heal'
                ? 'Hit points regained'
                : op === 'temp'
                  ? 'Temporary hit points'
                  : op === 'maxBonus'
                    ? 'Bonus to the maximum'
                    : 'Hit points now'}
          </span>
          <span className="hp-part">
            <input
              ref={input}
              type="number"
              inputMode="numeric"
              value={value}
              min={op === 'maxBonus' ? 1 - now.baseMaxHp : 0}
              onChange={(e) => setValue(e.target.value)}
            />
            {op === 'damage' && <TypePick value={firstType} onChange={setFirstType} untyped={!more.length} />}
            {op === 'damage' && more.length > 0 && <span className="hp-part-x" aria-hidden />}
          </span>
        </label>
        {op === 'damage' &&
          more.map((m, i) => (
            <span className="hp-part" key={i}>
              <input
                type="number"
                inputMode="numeric"
                aria-label={`Damage, part ${i + 2}`}
                value={m.value}
                min={1}
                onChange={(e) => setMore(more.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
              />
              <TypePick value={m.type} onChange={(t) => setMore(more.map((x, j) => (j === i ? { ...x, type: t } : x)))} untyped={false} />
              <button type="button" className="link hp-part-x" aria-label="Remove this part" onClick={() => setMore(more.filter((_, j) => j !== i))}>
                ✕
              </button>
            </span>
          ))}
        {op === 'damage' && more.length < 5 && (
          <button type="button" className="link hp-more" onClick={() => setMore([...more, { value: '', type: '' }])}>
            + another damage type
          </button>
        )}
        <p className="hp-hint">{hint}</p>
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!valid || busy}>
            {busy ? 'Applying…' : 'Apply'}
          </button>
        </div>
      </form>
    </div>
  );
}

/** A damage type to pick; untyped allowed only for damage in one part. */
function TypePick({ value, onChange, untyped }: { value: DamageType | ''; onChange(t: DamageType | ''): void; untyped: boolean }) {
  return (
    <select aria-label="Damage type" value={value} onChange={(e) => onChange(e.target.value as DamageType | '')}>
      <option value="">{untyped ? 'No type' : 'Type…'}</option>
      {DAMAGE_TYPES.map((t) => (
        <option key={t} value={t}>
          {t[0]!.toUpperCase() + t.slice(1)}
        </option>
      ))}
    </select>
  );
}
