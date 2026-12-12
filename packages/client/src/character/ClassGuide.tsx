/*
 * What a class or subclass is, for a player choosing one: a few lines about
 * it, then what each level brings. Everything but the intro comes from the
 * same content the sheet is built from, so the table never drifts from play.
 */

import { useState } from 'react';
import { Emblem } from './Emblem';
import { classIntro, progression, spellEntry, type Ability, type ClassDef, type ProgressionRow } from '@graywatch/engine';

const ABILITY_NAME: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const ORDINAL = [
  '',
  '1st',
  '2nd',
  '3rd',
  '4th',
  '5th',
  '6th',
  '7th',
  '8th',
  '9th',
  '10th',
  '11th',
  '12th',
  '13th',
  '14th',
  '15th',
  '16th',
  '17th',
  '18th',
  '19th',
  '20th',
];
const proficiency = (level: number) => 2 + Math.floor((level - 1) / 4);
const tidy = (s: string) => s.split(':').pop()!.replace(/-/g, ' ');

export function ClassCallout({ cls, preview }: { cls: ClassDef; preview?: boolean }) {
  const intro = classIntro(cls.id);
  const rows = progression(cls);
  const casting = cls.spellcasting;
  return (
    <div className={`class-callout ${preview ? 'preview' : ''}`} aria-live="polite">
      <div className="callout-head with-emblem">
        <Emblem classId={cls.id} size={72} />
        <div>
          <b>{cls.name}</b>
          {intro && <span className="muted"> {intro.tagline}</span>}
        </div>
      </div>
      {intro && <p>{intro.intro}</p>}
      <dl className="callout-facts">
        {intro && (
          <>
            <dt>Key abilities</dt>
            <dd>{intro.primary.map((a) => ABILITY_NAME[a]).join(', ')}</dd>
          </>
        )}
        <dt>Hit die</dt>
        <dd>d{cls.hitDie}</dd>
        <dt>Saves</dt>
        <dd>{cls.saveProfs.map((a) => ABILITY_NAME[a]).join(', ')}</dd>
        <dt>Armor</dt>
        <dd>{cls.armorProf.map(tidy).join(', ') || 'none'}</dd>
        <dt>Weapons</dt>
        <dd>{cls.weaponProf.map(tidy).join(', ')}</dd>
        {casting && (
          <>
            <dt>Spells</dt>
            <dd>
              {ABILITY_NAME[casting.ability]};{' '}
              {casting.pact
                ? 'few slots, all at your highest level, back on a short rest'
                : casting.prepares === 'known'
                  ? 'knows a set of spells'
                  : casting.prepares === 'spellbook'
                    ? 'prepares from a spellbook'
                    : 'prepares from the whole list each day'}
            </dd>
          </>
        )}
      </dl>
      <Progression rows={rows} casting={!!casting} />
    </div>
  );
}

export function SubclassCallout({ cls, subclassId, label, summary }: { cls: ClassDef; subclassId: string; label: string; summary?: string }) {
  const rows = progression(cls, subclassId);
  return (
    <div className="class-callout" aria-live="polite">
      <div className="callout-head with-emblem">
        <Emblem classId={cls.id} subclassId={subclassId} size={72} />
        <div>
          <b>{label}</b>
          {summary && <span className="muted"> {summary}</span>}
        </div>
      </div>
      <Progression rows={rows} casting={false} />
    </div>
  );
}

function Progression({ rows, casting }: { rows: ProgressionRow[]; casting: boolean }) {
  const [full, setFull] = useState(false);
  return (
    <>
      <label className="small callout-toggle">
        <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} /> Show what each feature does
      </label>
      <table className="progression">
        <thead>
          <tr>
            <th>Level</th>
            <th title="Proficiency bonus">Prof.</th>
            <th>Features</th>
            {casting && <th>Spells to</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.level}>
              <td>{ORDINAL[r.level] ?? r.level}</td>
              <td>+{proficiency(r.level)}</td>
              <td>
                {full ? (
                  <ul className="plain">
                    {r.features.map((f, i) => (
                      <li key={i}>
                        <b>{f.name}.</b> {f.summary}
                      </li>
                    ))}
                    {extras(r).map((x) => (
                      <li key={x} className="muted">
                        {x}
                      </li>
                    ))}
                  </ul>
                ) : (
                  [...r.features.map((f) => f.name), ...extras(r)].map((x, i, all) => (
                    <span key={i} title={r.features[i]?.summary}>
                      {x}
                      {i < all.length - 1 ? ', ' : ''}
                    </span>
                  ))
                )}
              </td>
              {casting && <td>{r.slotLevel ? ORDINAL[r.slotLevel] : '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** The parts of a level that are not features: what is chosen, the subclass, spells always ready. */
function extras(r: ProgressionRow): string[] {
  return [
    ...(r.subclass ? [`choose: ${r.subclass.toLowerCase()}`] : []),
    ...r.choices.map((c) => `choose: ${c.charAt(0).toLowerCase()}${c.slice(1)}`),
    ...(r.spells.length ? [`spells: ${r.spells.map((id) => spellEntry(id)?.name ?? id).join(', ')}`] : []),
  ];
}
