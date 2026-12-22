/*
 * A repeating picture as ground: how it is drawn out (AreaChoice, while one
 * is armed), and what it does to creatures on it (EffectFields, in its
 * properties). What each field means is AreaEffect's, in the engine.
 */

import {
  ABILITIES,
  AREA_PRESETS,
  areaEffect,
  CONDITIONS,
  DAMAGE_TYPES,
  type Ability,
  type AreaDamage,
  type AreaEffect,
  type Condition,
  type DamageType,
} from '@graywatch/engine';
import type { AreaDraw } from '../scene/MapImages';

const DRAWS: [AreaDraw, string, string][] = [
  ['rect', 'Rectangle', 'Drag from corner to corner'],
  ['circle', 'Circle', 'Drag out from its middle'],
  ['cone', 'Cone', 'Drag from its point to its far end'],
  ['line', 'Line', 'Drag from one end to the other: 5 ft wide'],
];

/** The shape the armed repeating picture is drawn out in, and whether walls stop it. */
export function AreaChoice({ draw, spreads, onChange }: { draw: AreaDraw; spreads: boolean; onChange(to: { draw?: AreaDraw; spreads?: boolean }): void }) {
  return (
    <div className="area-choice">
      <span className="seg" role="radiogroup" aria-label="Shape">
        {DRAWS.map(([v, label, title]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={draw === v}
            title={title}
            className={draw === v ? 'on' : ''}
            onClick={() => onChange({ draw: v })}
          >
            {label}
          </button>
        ))}
      </span>
      <label className="hud-check" title="It covers only the ground it can spread to from its middle (a cone, from its point), as Sleet Storm does">
        <input type="checkbox" checked={spreads} onChange={(e) => onChange({ spreads: e.currentTarget.checked })} /> Stops at walls
      </label>
    </div>
  );
}

/** What each way of drawing says to do. */
export const drawHint = (draw: AreaDraw, cloud = false) =>
  `${{ rect: 'Drag on the map to cover an area with it', circle: 'Drag out from the middle', cone: 'Drag from its point to its far end', line: 'Drag from one end to the other' }[draw]}, or click for ${cloud ? 'a small cloud' : 'one tile'} (it snaps to whole feet). Esc to stop.`;

/** An effect as its fields hold it while it is changed. */
export interface EffectDraft {
  name: string;
  costFt: number;
  slip: boolean;
  slipDc: string;
  thorns: DamageDraft;
  damage: DamageDraft;
  save: Ability | '';
  dc: string;
  half: boolean;
  fails: Condition | 'reel' | '';
  lasts: 'turn' | 'save';
  water: boolean;
}
interface DamageDraft {
  dice: string;
  type: DamageType;
  /** What else a spell's ground deals, kept as it is. */
  more: AreaDamage[];
}

const damageDraft = (d: AreaDamage[] | undefined, type: DamageType): DamageDraft => ({
  dice: d?.[0] ? `${d[0].dice}${d[0].bonus ? `+${d[0].bonus}` : ''}` : '',
  type: d?.[0]?.type ?? type,
  more: d?.slice(1) ?? [],
});

export const effectDraft = (e: AreaEffect | null | undefined): EffectDraft => ({
  name: e?.name ?? '',
  costFt: e?.costFt ?? 0,
  slip: !!e?.slipDc,
  slipDc: String(e?.slipDc ?? 10),
  thorns: damageDraft(e?.thorns, 'piercing'),
  damage: damageDraft(e?.damage, 'fire'),
  save: e?.save?.ability ?? '',
  dc: String(e?.save?.dc ?? 12),
  half: !!e?.save?.half,
  fails: e?.reel ? 'reel' : (e?.condition ?? ''),
  lasts: e?.lasts === 'save' ? 'save' : 'turn',
  water: !!e?.water,
});

/** The effect the fields describe; null if it does nothing or a part of it cannot be read. */
export function effectOf(d: EffectDraft, name: string): AreaEffect | null {
  const dealt = (x: DamageDraft) => (x.dice.trim() ? [{ dice: x.dice.trim(), type: x.type }, ...x.more] : []);
  const saves = d.save && (d.damage.dice.trim() || d.fails);
  return areaEffect({
    name: d.name || name,
    costFt: d.costFt,
    ...(d.slip ? { slipDc: Number(d.slipDc) } : {}),
    thorns: dealt(d.thorns),
    damage: dealt(d.damage),
    ...(saves ? { save: { ability: d.save, dc: Number(d.dc), half: d.half && !!d.damage.dice.trim() } } : {}),
    ...(d.fails === 'reel' ? { reel: true } : d.fails ? { condition: d.fails, ...(d.lasts === 'save' ? { lasts: 'save' } : {}) } : {}),
    ...(d.water ? { water: true } : {}),
  });
}

const COSTS = ['No slower', 'Slow: 2 ft of movement a foot', 'Very slow: 3 ft a foot', 'Overgrown: 4 ft a foot'];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const SAVES: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

export function EffectFields({ value: d, set }: { value: EffectDraft; set(v: EffectDraft): void }) {
  const put = (p: Partial<EffectDraft>) => set({ ...d, ...p });
  const dice = (key: 'thorns' | 'damage', label: string, title: string) => (
    <div className="effect-field" title={title}>
      {label}
      <span className="area-dice">
        <input
          value={d[key].dice}
          placeholder="none"
          aria-label={`${label}: dice`}
          onChange={(e) => put({ [key]: { ...d[key], dice: e.currentTarget.value } })}
        />
        <select value={d[key].type} aria-label={`${label}: kind`} onChange={(e) => put({ [key]: { ...d[key], type: e.currentTarget.value as DamageType } })}>
          {DAMAGE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
  return (
    <div className="area-effect">
      <label className="effect-field">
        Fill in as
        <select
          value=""
          onChange={(e) => {
            const p = AREA_PRESETS[e.currentTarget.value];
            if (p) set(effectDraft(p));
          }}
        >
          <option value="">Choose…</option>
          {Object.entries(AREA_PRESETS).map(([k, p]) => (
            <option key={k} value={k}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="effect-field">
        Moving on it
        <select value={d.costFt} onChange={(e) => put({ costFt: Number(e.currentTarget.value) })}>
          {COSTS.map((c, n) => (
            <option key={n} value={n}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <div className="area-line">
        <label className="hud-check" title="A Dexterity save for every 5 ft moved on it, or fall prone (in a fight)">
          <input type="checkbox" checked={d.slip} onChange={(e) => put({ slip: e.currentTarget.checked })} /> Slippery
        </label>
        {d.slip && (
          <label>
            DC <input type="number" min={1} max={30} value={d.slipDc} aria-label="Slippery: DC" onChange={(e) => put({ slipDc: e.currentTarget.value })} />
          </label>
        )}
      </div>
      {dice('thorns', 'Each 5 ft moved', 'Damage for every 5 ft a creature moves on it, with no save')}
      {dice('damage', 'Entering or starting a turn', 'Damage on coming onto it or starting a turn on it, at most once a turn')}
      <div className="effect-field">
        Save
        <span className="area-dice">
          <select value={d.save} aria-label="Save" onChange={(e) => put({ save: e.currentTarget.value as Ability | '' })}>
            <option value="">No save</option>
            {ABILITIES.map((a) => (
              <option key={a} value={a}>
                {SAVES[a]}
              </option>
            ))}
          </select>
          {d.save && <input type="number" min={1} max={30} value={d.dc} aria-label="Save DC" onChange={(e) => put({ dc: e.currentTarget.value })} />}
        </span>
      </div>
      {d.save && d.damage.dice.trim() && (
        <label className="hud-check">
          <input type="checkbox" checked={d.half} onChange={(e) => put({ half: e.currentTarget.checked })} /> A success still takes half the damage
        </label>
      )}
      <label className="effect-field">
        {d.save ? 'Failing it' : 'Condition'}
        <select value={d.fails} onChange={(e) => put({ fails: e.currentTarget.value as EffectDraft['fails'] })}>
          <option value="">{d.save ? 'Only the damage' : 'None'}</option>
          {CONDITIONS.map((k) => (
            <option key={k} value={k}>
              {cap(k)}
            </option>
          ))}
          {(d.save || d.fails === 'reel') && <option value="reel">Loses its action (starting a turn wholly inside)</option>}
        </select>
      </label>
      {d.fails && d.fails !== 'reel' && (
        <label className="effect-field">
          Until
          <select value={d.lasts} onChange={(e) => put({ lasts: e.currentTarget.value as 'turn' | 'save' })}>
            <option value="turn">Its next turn</option>
            {(d.save || d.lasts === 'save') && <option value="save">It saves, at the end of a turn</option>}
          </select>
        </label>
      )}
    </div>
  );
}
