/*
 * The class and race libraries: a card for each, each opening onto its own
 * page with the full write-up and a card for every subclass or subrace.
 * Everything is read from the same content the character sheet is built
 * from, so the library never says something the rules do not do.
 */

import { useState, type CSSProperties } from 'react';
import { classIntro, progression, raceIntro, spellEntry, SRD_CONTENT, type Ability, type ClassDef, type RaceDef } from '@graywatch/engine';
import { ClassCallout } from './character/ClassGuide';
import { Emblem, emblemGlow, RaceEmblem, raceGlow } from './character/Emblem';
import { Traits } from './character/EditorParts';

const ABILITY_SHORT: Record<Ability, string> = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };
const ORDINAL = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const glowStyle = (glow: string) => ({ '--glow': glow }) as CSSProperties;
const slug = (id: string) => id.split(':').pop()!;

/** The level a class picks its subclass, the choice's label, and its options. */
function subclassPick(cls: ClassDef) {
  for (const [n, l] of Object.entries(cls.levels)) {
    const pick = l.choices.find((c) => c.subclass);
    if (pick) return { level: Number(n), label: pick.label, options: pick.options ?? [] };
  }
  return null;
}

function OriginalBadge({ source }: { source?: string | undefined }) {
  return source === 'original' ? (
    <span className="lore-badge" title="Made for Graywatch, not from the SRD">
      Graywatch
    </span>
  ) : null;
}

/* ------------------------------------------------------------------ */
/* Classes                                                             */
/* ------------------------------------------------------------------ */

export function ClassLibraryPage({ classSlug }: { classSlug?: string | undefined }) {
  const cls = classSlug ? SRD_CONTENT.classes.find((c) => slug(c.id) === classSlug) : undefined;
  if (classSlug && cls) return <ClassPage cls={cls} />;
  return (
    <div className="page lore-page">
      <h1>Classes</h1>
      <p className="lore-lead">What each class does at the table, and the paths it can take. Pick one to read all about it.</p>
      <div className="lore-grid">
        {SRD_CONTENT.classes.map((c) => {
          const intro = classIntro(c.id);
          const pick = subclassPick(c);
          return (
            <a key={c.id} className="lore-card" href={`#/classes/${slug(c.id)}`} style={glowStyle(emblemGlow(c.id))}>
              <span className="lore-emblem">
                <Emblem classId={c.id} size={76} />
              </span>
              <span className="lore-name">{c.name}</span>
              {intro && <span className="lore-tagline">{intro.tagline}</span>}
              <span className="lore-facts">
                <span>d{c.hitDie} hit die</span>
                {intro && <span>{intro.primary.map((a) => ABILITY_SHORT[a]).join(' · ')}</span>}
                {c.spellcasting && <span>spells</span>}
              </span>
              {pick && (
                <span className="lore-foot">
                  {pick.options.length} {pick.label.toLowerCase()}
                  {pick.options.length === 1 ? '' : 's'} from {ORDINAL(pick.level)} level
                </span>
              )}
            </a>
          );
        })}
      </div>
    </div>
  );
}

function ClassPage({ cls }: { cls: ClassDef }) {
  const pick = subclassPick(cls);
  return (
    <div className="page lore-page">
      <p className="lore-back">
        <a href="#/classes">← All classes</a>
      </p>
      <div className="card lore-detail" style={glowStyle(emblemGlow(cls.id))}>
        <ClassCallout cls={cls} />
      </div>
      {pick && (
        <>
          <h2 className="lore-section">
            {pick.label}s <small>chosen at {ORDINAL(pick.level)} level</small>
          </h2>
          <div className="lore-grid wide">
            {pick.options.map((o) => (
              <SubclassCard key={o.id} cls={cls} id={o.id} label={o.label} summary={o.summary} source={o.source} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function SubclassCard({
  cls,
  id,
  label,
  summary,
  source,
}: {
  cls: ClassDef;
  id: string;
  label: string;
  summary?: string | undefined;
  source?: string | undefined;
}) {
  const rows = progression(cls, id);
  const [open, setOpen] = useState(false);
  const spells = [...new Set(rows.flatMap((r) => r.spells))];
  return (
    <article className={`lore-card sub ${open ? 'open' : ''}`} style={glowStyle(emblemGlow(cls.id, id))}>
      <button className="lore-card-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="lore-emblem">
          <Emblem classId={cls.id} subclassId={id} size={60} />
        </span>
        <span className="lore-head-text">
          <span className="lore-name">
            {label} <OriginalBadge source={source} />
          </span>
          {summary && <span className="lore-tagline">{summary}</span>}
          {!open && (
            <span className="lore-foot">
              {rows.map((r) => `${ORDINAL(r.level)}: ${r.features.map((f) => f.name).join(', ') || r.choices.join(', ')}`).join(' · ')}
            </span>
          )}
        </span>
        <span className="lore-chevron" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
      </button>
      {open && (
        <div className="lore-body">
          {rows.map((r) => (
            <section key={r.level} className="lore-level">
              <h4>{ORDINAL(r.level)} level</h4>
              <ul className="plain">
                {r.features.map((f, i) => (
                  <li key={i}>
                    <b>{f.name}.</b> {f.summary}
                  </li>
                ))}
                {r.choices.map((c) => (
                  <li key={c} className="muted">
                    You choose: {c}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {spells.length > 0 && (
            <p className="small">
              <b>Always prepared:</b> {spells.map((s) => spellEntry(s)?.name ?? slug(s).replace(/-/g, ' ')).join(', ')}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Races                                                               */
/* ------------------------------------------------------------------ */

const bonusLine = (b: Partial<Record<Ability, number>> | undefined) =>
  Object.entries(b ?? {})
    .map(([a, v]) => `${ABILITY_SHORT[a as Ability]} +${v}`)
    .join(' · ');

export function RaceLibraryPage({ raceSlug }: { raceSlug?: string | undefined }) {
  const race = raceSlug ? SRD_CONTENT.races.find((r) => slug(r.id) === raceSlug) : undefined;
  if (raceSlug && race) return <RacePage race={race} />;
  return (
    <div className="page lore-page">
      <h1>Races</h1>
      <p className="lore-lead">The peoples of the world, and the lineages within them. Pick one to read all about it.</p>
      <div className="lore-grid">
        {SRD_CONTENT.races.map((r) => {
          const intro = raceIntro(r.id);
          const bonus = bonusLine(r.grants.abilityBonus);
          return (
            <a key={r.id} className="lore-card" href={`#/races/${slug(r.id)}`} style={glowStyle(raceGlow(r.id))}>
              <span className="lore-emblem">
                <RaceEmblem raceId={r.id} size={76} />
              </span>
              <span className="lore-name">{r.name}</span>
              {intro && <span className="lore-tagline">{intro.tagline}</span>}
              <span className="lore-facts">
                <span>{r.speedFt} ft</span>
                <span>{r.size}</span>
                {bonus && <span>{bonus}</span>}
                {r.grants.darkvisionFt ? <span>darkvision</span> : null}
              </span>
              {r.subraces.length > 0 && (
                <span className="lore-foot">
                  {r.subraces.length} {r.subraces.length === 1 ? 'lineage' : 'lineages'}: {r.subraces.map((x) => x.name).join(', ')}
                </span>
              )}
            </a>
          );
        })}
      </div>
    </div>
  );
}

function RacePage({ race }: { race: RaceDef }) {
  const intro = raceIntro(race.id);
  return (
    <div className="page lore-page">
      <p className="lore-back">
        <a href="#/races">← All races</a>
      </p>
      <div className="card lore-detail" style={glowStyle(raceGlow(race.id))}>
        <div className="class-callout">
          <div className="callout-head with-emblem">
            <RaceEmblem raceId={race.id} size={72} />
            <div>
              <b>{race.name}</b>
              {intro && <span className="muted"> {intro.tagline}</span>}
            </div>
          </div>
          {intro && <p>{intro.intro}</p>}
          <p className="small">
            Speed {race.speedFt} ft · {race.size}
          </p>
          <Traits grants={[race.grants]} />
        </div>
      </div>
      {race.subraces.length > 0 && (
        <>
          <h2 className="lore-section">
            Lineages <small>{race.subraceOptional ? 'optional: a character may keep to the race alone' : 'every character picks one'}</small>
          </h2>
          <div className="lore-grid wide">
            {race.subraces.map((x) => {
              const gone = (x.replaces?.features ?? []).map((id) => race.grants.features?.find((f) => f.id === id)?.name ?? id);
              return (
                <article key={x.id} className="lore-card sub open" style={glowStyle(raceGlow(race.id, x.id))}>
                  <div className="lore-card-head">
                    <span className="lore-emblem">
                      <RaceEmblem raceId={race.id} subraceId={x.id} size={60} />
                    </span>
                    <span className="lore-head-text">
                      <span className="lore-name">
                        {x.name} <OriginalBadge source={x.source} />
                      </span>
                      {x.summary && <span className="lore-tagline">{x.summary}</span>}
                    </span>
                  </div>
                  <div className="lore-body">
                    <Traits grants={[x.grants]} />
                    {gone.length > 0 && <p className="small muted">In place of: {gone.join(', ')}</p>}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
