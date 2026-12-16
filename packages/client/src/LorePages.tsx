/*
 * The class and race libraries: a card for each, each opening onto its own
 * page with the full write-up and a card for every subclass or subrace.
 * Everything is read from the same content the character sheet is built
 * from, so the library never says something the rules do not do.
 */

import { useMemo, useState, type CSSProperties } from 'react';
import {
  classIntro,
  FACTIONS,
  progression,
  raceIntro,
  type FactionId,
  spellEntry,
  SRD_CONTENT,
  type Ability,
  type ClassDef,
  type FeatDef,
  type RaceDef,
} from '@graywatch/engine';
import { ClassCallout } from './character/ClassGuide';
import { MyClasses } from './character/MyClasses';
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

/** Built-in classes: all from the SRD for now. Graywatch's own would carry `source: 'original'`, as races do. */
const CLASSIC_CLASSES = SRD_CONTENT.classes;

export function ClassLibraryPage({ classSlug }: { classSlug?: string | undefined }) {
  const cls = classSlug ? SRD_CONTENT.classes.find((c) => slug(c.id) === classSlug) : undefined;
  if (classSlug && cls) return <ClassPage cls={cls} />;
  return (
    <div className="page lore-page">
      <h1>Classes</h1>
      <p className="lore-lead">What each class does at the table, and the paths it can take. Pick one to read all about it.</p>
      <h2 className="lore-section">
        Classic <small>from the 5e SRD</small>
      </h2>
      <div className="lore-grid">
        {CLASSIC_CLASSES.map((c) => {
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
      <h2 className="lore-section">
        Graywatch originals <small>made for Graywatch</small>
      </h2>
      <p className="lore-lead">None yet: classes of Graywatch's own will be here.</p>
      <MyClasses />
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

const beastFolk = (faction: FactionId) => SRD_CONTENT.races.filter((r) => r.source === 'original' && raceIntro(r.id)?.faction === faction);

function FactionHead({ faction }: { faction: FactionId }) {
  const f = FACTIONS[faction];
  return (
    <>
      <h3 className={`faction-head ${faction}`}>
        {f.name} <small>{f.tagline}</small>
      </h3>
      <p className="lore-lead">{f.intro}</p>
    </>
  );
}

/** A race's side, on its card and its page. */
export function FactionTag({ faction, note }: { faction: FactionId; note?: string | undefined }) {
  return (
    <span className={`faction-tag ${faction}`} title={note ?? FACTIONS[faction].tagline}>
      {FACTIONS[faction].name}
      {note ? ', for now' : ''}
    </span>
  );
}

const RACE_GROUPS = [
  { key: 'srd', races: SRD_CONTENT.races.filter((r) => r.source !== 'original'), head: null },
  {
    key: 'beast',
    races: [],
    head: (
      <>
        <h3>Beast-folk</h3>
        <p className="lore-lead">
          Animal peoples who walk and talk like anyone else, with a tail, a nose or a pair of ears to show for it, and a war between them. Made for Graywatch.
        </p>
      </>
    ),
  },
  { key: 'hearth', races: beastFolk('hearth'), head: <FactionHead faction="hearth" /> },
  { key: 'fang', races: beastFolk('fang'), head: <FactionHead faction="fang" /> },
];

export function RaceLibraryPage({ raceSlug }: { raceSlug?: string | undefined }) {
  const race = raceSlug ? SRD_CONTENT.races.find((r) => slug(r.id) === raceSlug) : undefined;
  if (raceSlug && race) return <RacePage race={race} />;
  return (
    <div className="page lore-page">
      <h1>Races</h1>
      <p className="lore-lead">The peoples of the world, and the lineages within them. Pick one to read all about it.</p>
      {RACE_GROUPS.map(({ key, races, head }) => (
        <div key={key}>
          {head}
          {races.length > 0 && (
            <div className="lore-grid">
              {races.map((r) => {
                const intro = raceIntro(r.id);
                const bonus = bonusLine(r.grants.abilityBonus);
                return (
                  <a key={r.id} className="lore-card" href={`#/races/${slug(r.id)}`} style={glowStyle(raceGlow(r.id))}>
                    <span className="lore-emblem">
                      <RaceEmblem raceId={r.id} size={76} />
                    </span>
                    <span className="lore-name">
                      {r.name} <OriginalBadge source={r.source} />
                    </span>
                    {intro && <span className="lore-tagline">{intro.tagline}</span>}
                    {intro?.faction && <FactionTag faction={intro.faction} note={intro.factionNote} />}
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
          )}
        </div>
      ))}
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
              <b>{race.name}</b> <OriginalBadge source={race.source} />
              {intro && <span className="muted"> {intro.tagline}</span>}
              {intro?.faction && <FactionTag faction={intro.faction} note={intro.factionNote} />}
            </div>
          </div>
          {intro && <p>{intro.intro}</p>}
          {intro?.factionNote && <p className="muted">{intro.factionNote}</p>}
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

/* ------------------------------------------------------------------ */
/* Feats                                                               */
/* ------------------------------------------------------------------ */

const ABILITY_LONG: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

/** The ability scores a feat raises: fixed ones, and the ones the player picks. */
function featRaises(f: FeatDef): string | null {
  const fixed = Object.entries(f.grants.abilityBonus ?? {}).map(([a, v]) => `${ABILITY_SHORT[a as Ability]} +${v}`);
  const picks = (f.choices ?? [])
    .filter((c) => c.kind === 'ability')
    .map((c) => {
      const from = Array.isArray(c.from) ? (c.from as Ability[]) : [];
      return `+${c.amount ?? 1} to ${from.length ? from.map((a) => ABILITY_SHORT[a]).join(' or ') : 'any score'}`;
    });
  return [...fixed, ...picks].join(' · ') || null;
}

/** A feat's features, one line per name (a feat may give two parts under one name). */
function mergedFeatures(f: FeatDef): { name: string; summary: string }[] {
  const out: { name: string; summary: string }[] = [];
  for (const x of f.grants.features ?? []) {
    const same = out.find((y) => y.name === x.name);
    if (same) same.summary = `${same.summary.replace(/\.$/, '')}; ${x.summary.charAt(0).toLowerCase()}${x.summary.slice(1)}`;
    else out.push({ name: x.name, summary: x.summary });
  }
  return out;
}

export function FeatLibraryPage() {
  const [q, setQ] = useState('');
  const [source, setSource] = useState<'all' | 'srd' | 'original'>('all');
  const feats = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return [...SRD_CONTENT.feats]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((f) => source === 'all' || (source === 'original') === (f.source === 'original'))
      .filter(
        (f) =>
          !needle || [f.name, f.summary ?? '', ...(f.grants.features ?? []).flatMap((x) => [x.name, x.summary])].some((t) => t.toLowerCase().includes(needle)),
      );
  }, [q, source]);
  return (
    <div className="page lore-page">
      <h1>Feats</h1>
      <p className="lore-lead">Taken in place of an ability score improvement, where the campaign allows feats.</p>
      <div className="lore-filters">
        <input type="search" placeholder="Search feats…" value={q} onChange={(e) => setQ(e.currentTarget.value)} aria-label="Search feats" />
        <div className="seg" role="radiogroup" aria-label="Where from">
          {(
            [
              ['all', 'All'],
              ['srd', 'SRD'],
              ['original', 'Graywatch'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} role="radio" aria-checked={source === k} className={source === k ? 'on' : ''} onClick={() => setSource(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {feats.length === 0 && <p className="lore-lead">No feat matches.</p>}
      <div className="lore-grid wide">
        {feats.map((f) => {
          const needs = Object.entries(f.requires ?? {}) as [Ability, number][];
          const raises = featRaises(f);
          const manual = (f.grants.features ?? []).some((x) => !x.automated);
          return (
            <article key={f.id} className="lore-card sub open feat">
              <div className="lore-card-head">
                <span className="lore-medal" aria-hidden="true">
                  {f.name.replace(/^the /i, '')[0]}
                </span>
                <span className="lore-head-text">
                  <span className="lore-name">
                    {f.name} <OriginalBadge source={f.source} />
                  </span>
                  {f.summary && <span className="lore-tagline">{f.summary}</span>}
                  <span className="lore-facts left">
                    {needs.length > 0 && <span>needs {needs.map(([a, n]) => `${ABILITY_LONG[a]} ${n}`).join(', ')}</span>}
                    {raises && <span>{raises}</span>}
                    {manual && <span title="Part of it is played by hand: the GM rules on it">with the GM</span>}
                  </span>
                </span>
              </div>
              <div className="lore-body">
                <ul className="plain">
                  {mergedFeatures(f).map((x) => (
                    <li key={x.name}>
                      <b>{x.name}.</b> {x.summary}
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
