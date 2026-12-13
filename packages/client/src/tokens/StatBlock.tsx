/*
 * A monster's stat block: what it is, its defences, abilities, actions and
 * traits, as the library and the map show it.
 */

import { spellEntry, type SaveRider } from '@graywatch/engine';
import type { LibraryEntry } from '../library';

const mod = (score: number) => {
  const m = Math.floor((score - 10) / 2);
  return m >= 0 ? `+${m}` : `${m}`;
};
const title = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function StatBlock({ entry, art, src }: { entry: LibraryEntry; art: string | null; src(art: string): string }) {
  const d = entry.def;
  return (
    <>
      <div className="monster-head">
        {art ? <img className="monster-art" src={src(art)} alt="" /> : <span className="monster-art library-plain">{entry.name.slice(0, 2)}</span>}
        <div>
          <h2>{entry.name}</h2>
          <p className="muted">
            {title(d.size)} {d.type} · CR {d.cr} ({d.xp} XP)
          </p>
          <p>
            <b>AC</b> {d.ac}
            {d.acNote ? ` (${d.acNote})` : ''} · <b>HP</b> {d.hp} ({d.hpDice}) · <b>Speed</b> {d.speedFt} ft{d.speedNote ? `, ${d.speedNote}` : ''}
          </p>
          {d.senses || d.darkvisionFt ? (
            <p>
              <b>Senses</b> {d.senses ?? `darkvision ${d.darkvisionFt} ft`}
            </p>
          ) : null}
        </div>
      </div>
      <table className="monster-abilities">
        <thead>
          <tr>
            {(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((a) => (
              <th key={a}>{a.toUpperCase()}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((a) => (
              <td key={a}>
                {d.abilities[a]} <span className="muted">({mod(d.abilities[a])})</span>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      {(d.immune.length > 0 || d.resist.length > 0 || d.conditionImmune.length > 0 || d.vulnerable.length > 0) && (
        <p className="small">
          {d.resist.length > 0 && <>Resists {d.resist.join(', ')}. </>}
          {d.immune.length > 0 && <>Immune to {d.immune.join(', ')}. </>}
          {d.vulnerable.length > 0 && <>Vulnerable to {d.vulnerable.join(', ')}. </>}
          {d.conditionImmune.length > 0 && <>Cannot be {d.conditionImmune.join(', ')}.</>}
        </p>
      )}
      <h4>Actions{d.attacksPerAction > 1 ? ` (${d.attacksPerAction} attacks)` : ''}</h4>
      <ul className="plain monster-lines">
        {d.attacks.map((a) => (
          <li key={a.id}>
            <b>{a.name}.</b> {a.toHit >= 0 ? `+${a.toHit}` : a.toHit} to hit,{' '}
            {a.kind === 'melee' ? `reach ${a.reachFt ?? 5} ft` : `range ${a.rangeFt?.join('/')} ft`};{' '}
            {a.damage.map((p) => `${p.dice}${p.bonus ? (p.bonus > 0 ? `+${p.bonus}` : p.bonus) : ''} ${p.type}`).join(' plus ')}
            {a.onHit ? `; ${riderText(a.onHit)}` : ''}.
          </li>
        ))}
        {(d.actions ?? []).map((id) => {
          const x = spellEntry(id);
          return x ? (
            <li key={id}>
              <b>
                {x.name}
                {x.recharge ? ` (recharge ${x.recharge}–6)` : x.perDay ? ` (${x.perDay}/day)` : ''}.
              </b>{' '}
              {x.summary}
            </li>
          ) : null;
        })}
        {d.spellcasting && (
          <li>
            <b>Spellcasting.</b> Save DC {d.spellcasting.saveDc}, +{d.spellcasting.attackBonus} to hit.
          </li>
        )}
      </ul>
      {d.traits.length > 0 && (
        <>
          <h4>Traits</h4>
          <ul className="plain monster-lines">
            {d.traits.map((t) => (
              <li key={t.name}>
                <b>{t.name}.</b> {t.summary}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** What a hit also does on a failed save, in words. */
function riderText(r: SaveRider): string {
  const save = `DC ${r.save.dc} ${r.save.ability.toUpperCase()} save`;
  const dmg = r.damage?.length ? r.damage.map((p) => `${p.dice}${p.bonus ? `+${p.bonus}` : ''} ${p.type}`).join(' plus ') : '';
  if (dmg && r.condition) return `${save} or take ${dmg}${r.half ? ' (half on a success)' : ''} and be ${r.condition}`;
  if (dmg) return `${save} or take ${dmg}${r.half ? ' (half on a success)' : ''}`;
  return `${save} or ${r.condition}`;
}
