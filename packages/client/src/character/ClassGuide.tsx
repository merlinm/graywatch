/*
 * What a class or subclass is, for a player choosing one: a few lines about
 * it, then what each level brings. Everything but the intro comes from the
 * same content the sheet is built from, so the table never drifts from play.
 */

import { useState, type CSSProperties, type ReactNode } from 'react';
import { Emblem, emblemGlow } from './Emblem';
import { Scroller } from '../Scroller';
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

/**
 * `sub`: a subclass whose features are woven into the level table, marked
 * out so what it adds is easy to pick out (the class library).
 */
export function ClassCallout({ cls, preview, sub }: { cls: ClassDef; preview?: boolean; sub?: { id: string; label: string } | undefined }) {
  const intro = classIntro(cls.id);
  const rows = progression(cls);
  const subRows = sub ? progression(cls, sub.id) : undefined;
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
      <Progression rows={rows} casting={!!casting} sub={sub && subRows ? { label: sub.label, rows: subRows } : undefined} />
    </div>
  );
}

/** A subclass for a player choosing one: the class's level table, with what this subclass adds marked at its levels. */
export function SubclassCallout({ cls, subclassId, label, summary }: { cls: ClassDef; subclassId: string; label: string; summary?: string }) {
  const rows = progression(cls);
  const subRows = progression(cls, subclassId);
  return (
    <div className="class-callout" aria-live="polite">
      <div className="callout-head sub-head">
        <div className="sub-title">
          <b>{label}</b>
          <ProgKey />
        </div>
        {summary && <span className="sub-summary">{summary}</span>}
      </div>
      <Progression rows={rows} casting={!!cls.spellcasting} sub={{ label, rows: subRows }} keyShown />
    </div>
  );
}

/**
 * A class's level table for a character taking a level in it: the levels it
 * has greyed, the one it is taking marked, its subclass (if picked) woven in.
 */
export function LevelTable({ cls, subclassId, have }: { cls: ClassDef; subclassId: string | null; have: number }) {
  const label = subclassPick(cls)?.options.find((o) => o.id === subclassId)?.label ?? subclassId ?? '';
  return (
    <div className="class-callout level-table">
      <Progression
        rows={progression(cls)}
        casting={!!cls.spellcasting}
        sub={subclassId ? { label, rows: progression(cls, subclassId) } : undefined}
        mark={{ have, taking: have + 1 }}
      />
    </div>
  );
}

function Progression({
  rows,
  casting,
  sub,
  mark,
  keyShown,
}: {
  rows: ProgressionRow[];
  casting: boolean;
  /** A subclass's own rows, shown in the class's at their levels. */
  sub?: { label: string; rows: ProgressionRow[] } | undefined;
  /** A character's place in the table: the levels it has, and the one it is taking. */
  mark?: { have: number; taking: number };
  /** The chips' key is shown elsewhere (beside the subclass's name). */
  keyShown?: boolean;
}) {
  const [full, setFull] = useState(false);
  return (
    <>
      <label className="small callout-toggle">
        <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} /> Show what each feature does
      </label>
      {sub && !keyShown && (
        <p className="small prog-key">
          {sub.label}: <ProgKey />
        </p>
      )}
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
          {rows.map((r) => {
            const s = sub?.rows.find((x) => x.level === r.level);
            /* The subclass's part of this level: its features, then its choices and spells. */
            /* A feature's chip says where it plays: on the map (by itself) or With GM; its choices and spells are plain. */
            const own: { name: string; summary: string; kind: string }[] = s
              ? [
                  ...s.features.map((f) => ({ ...f, kind: f.automated ? 'map' : 'gm' })),
                  ...extras({ ...s, subclass: undefined }).map((x) => ({ name: x, summary: '', kind: 'extra' })),
                ]
              : [];
            return (
              <tr
                key={r.level}
                className={
                  [own.length ? 'sub-row' : '', mark && r.level <= mark.have ? 'had' : '', mark?.taking === r.level ? 'taking' : ''].join(' ').trim() ||
                  undefined
                }
              >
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
                      {own.map((f, i) => (
                        <li key={`s${i}`} className="prog-sub-full">
                          <span className={`prog-sub ${f.kind}`}>{f.name}</span> {f.summary}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <>
                      {[...r.features.map((f) => f.name), ...extras(r)].map((x, i, all) => (
                        <span key={i} title={r.features[i]?.summary}>
                          {x}
                          {i < all.length - 1 ? ', ' : ''}
                        </span>
                      ))}
                      {own.map((f, i) => (
                        <span
                          key={`s${i}`}
                          className={`prog-sub ${f.kind}`}
                          title={`${sub!.label}${f.kind === 'map' ? ' · plays on the map' : f.kind === 'gm' ? ' · With GM' : ''}${f.summary ? `: ${f.summary}` : ''}`}
                        >
                          {f.name}
                        </span>
                      ))}
                    </>
                  )}
                </td>
                {casting && <td>{r.slotLevel ? ORDINAL[r.slotLevel] : '—'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** What the subclass chips' colours mean. */
function ProgKey() {
  return (
    <span className="prog-key-chips">
      <span className="prog-sub map" title="Played out on the map by itself">
        plays on the map
      </span>{' '}
      <span className="prog-sub gm" title="Your GM applies it">
        With GM
      </span>
    </span>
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

/** The level a class picks its subclass, the choice's label, and its options. */
export function subclassPick(cls: ClassDef) {
  for (const [n, l] of Object.entries(cls.levels)) {
    const pick = l.choices.find((c) => c.subclass);
    if (pick) return { level: Number(n), label: pick.label, options: pick.options ?? [] };
  }
  return null;
}

export function OriginalBadge({ source }: { source?: string | undefined }) {
  return source === 'original' ? (
    <span className="lore-badge" title="Made for Graywatch, not from the SRD">
      Graywatch
    </span>
  ) : null;
}

const glowStyle = (glow: string) => ({ '--glow': glow }) as CSSProperties;

/**
 * A class in full, for reading (the class library, a homebrew class's
 * page): its subclasses down the left, as short cards to pick from, and the
 * class itself on the right, with the picked subclass's features woven into
 * the level table. `fitted`: the two fill the window and scroll on their own.
 * `side` goes atop the left column; `before` and `after` around the class
 * on the right, scrolling with it (a homebrew class's controls and report).
 */
export function ClassWithSubclasses({
  cls,
  fitted,
  side,
  before,
  after,
}: {
  cls: ClassDef;
  fitted?: boolean;
  side?: ReactNode;
  before?: ReactNode;
  after?: ReactNode;
}) {
  const pick = subclassPick(cls);
  const [picked, setPicked] = useState(pick?.options[0]?.id);
  const shown = pick?.options.find((o) => o.id === picked);
  return (
    <div className={`class-split ${fitted ? 'fitted' : ''}`}>
      {(side || (pick && pick.options.length > 0)) && (
        <aside className="class-subs">
          {side && <div className="class-side">{side}</div>}
          {pick && pick.options.length > 0 && (
            <>
              <h2 className="lore-section">
                {pick.label}s <small>chosen at {ORDINAL[pick.level]} level</small>
              </h2>
              <p className="class-subs-hint">Pick one to see what it adds in the table.</p>
              <Scroller className="class-subs-list" label={`${pick.label.toLowerCase()}s`}>
                {pick.options.map((o) => (
                  <article key={o.id} className={`lore-card sub ${o.id === picked ? 'on' : ''}`} style={glowStyle(emblemGlow(cls.id, o.id))}>
                    <button className="lore-card-head" aria-pressed={o.id === picked} onClick={() => setPicked(o.id)}>
                      <span className="lore-emblem">
                        <Emblem classId={cls.id} subclassId={o.id} size={60} />
                      </span>
                      <span className="lore-head-text">
                        <span className="lore-name">
                          {o.label} <OriginalBadge source={o.source} />
                        </span>
                        {o.summary && <span className="lore-tagline">{o.summary}</span>}
                      </span>
                    </button>
                  </article>
                ))}
              </Scroller>
            </>
          )}
        </aside>
      )}
      <div className="class-main">
        {before}
        <div className="card lore-detail" style={glowStyle(emblemGlow(cls.id))}>
          <ClassCallout cls={cls} sub={shown ? { id: shown.id, label: shown.label } : undefined} />
        </div>
        {after}
      </div>
    </div>
  );
}
