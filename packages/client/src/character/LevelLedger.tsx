/*
 * A finished character's levels as a timeline: each level taken with its hit
 * points, what it brought and what was chosen, then the levels still to come, up to 12th.
 * Shown on the editor's Levels tab whenever no level is being taken.
 */

import {
  levelAt,
  progression,
  spellEntry,
  SRD_CONTENT,
  withClasses,
  type CharacterState,
  type ChoicePoint,
  type ClassDef,
  type ProgressionRow,
} from '@graywatch/engine';
import { picksAt, raises } from './FeatModal';

/* Equipment and skill picks are setup, not milestones: the timeline names the rest. */
const worthNaming = (c: ChoicePoint) => !/(^|\/)(equip-\d|skills)/.test(c.id) && !c.id.includes('=') && c.kind !== 'cantrip' && c.kind !== 'spell';

/** What was picked at a choice, in words. */
function pickedText(c: ChoicePoint, state: CharacterState): string | null {
  if (c.asi) {
    const { pick, sub } = picksAt(state.build, c.id);
    if (!pick) return null;
    if (pick === 'abilities') return raises(Object.values(sub).flat());
    const feat = SRD_CONTENT.feats.find((f) => f.id === pick);
    const extra = Object.values(sub).flat();
    return `${feat?.name ?? pick}${extra.length ? ` (${raises(extra)})` : ''}`;
  }
  const labels = c.picked.map((id) => c.options.find((o) => o.id === id)?.label ?? id);
  return labels.length ? labels.join(', ') : null;
}

/** The class's and the subclass's rows for one level, together. */
function rowAt(rows: ProgressionRow[], subRows: ProgressionRow[], level: number) {
  const a = rows.find((r) => r.level === level);
  const b = subRows.find((r) => r.level === level);
  return { features: [...(a?.features ?? []), ...(b?.features ?? [])], subclass: a?.subclass, spells: [...(a?.spells ?? []), ...(b?.spells ?? [])] };
}

/** How far the timeline looks ahead. */
const LOOK_AHEAD_TO = 12;

const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

/** What a level adds to spellcasting over the one before, in words: slots (new levels, more of those held) and spells to pick. */
export function slotGains(cls: ClassDef, level: number): string[] {
  const sc = cls.spellcasting;
  if (!sc || level < 2) return [];
  const before = sc.slots[level - 2] ?? [];
  const after = sc.slots[level - 1] ?? [];
  const out: string[] = [];
  for (let i = 0; i < after.length; i++) {
    const was = before[i] ?? 0;
    const is = after[i] ?? 0;
    if (is <= was) continue;
    const kind = `${ordinal(i + 1)}-level ${sc.pact ? 'pact ' : ''}slot`;
    out.push(was ? `${kind}s: ${was} → ${is}` : `First ${kind}${is > 1 ? `s (${is})` : ''}`);
  }
  /* New spells and cantrips to pick (beyond those any level-up brings by its other choices). */
  const picks = (kind: 'spell' | 'cantrip') =>
    (cls.levels[String(level)]?.choices ?? []).filter((c) => c.kind === kind && !c.beyondSlots).reduce((n, c) => n + c.count, 0);
  const spells = picks('spell');
  const cantrips = picks('cantrip');
  if (spells) out.push(`${spells} new spell${spells > 1 ? 's' : ''}`);
  if (cantrips) out.push(`${cantrips} new cantrip${cantrips > 1 ? 's' : ''}`);
  /* Pact slots move up a level, all together: the count may not grow, but the level does. */
  if (sc.pact && !out.some((x) => x.includes('slot'))) {
    const top = (a: number[]) => a.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
    if (top(after) > top(before)) out.push(`Pact slots rise to ${ordinal(top(after))} level`);
  }
  return out;
}

/** The subclass picked for a class, from the build's choices (each class's levels have their own prefixes). */
export function subclassFor(state: Pick<CharacterState, 'levels'>, choices: ChoicePoint[], classId: string): string | null {
  const prefixes = state.levels
    .map((_, i) => levelAt(state.levels, i + 1))
    .filter((a) => a.classId === classId)
    .map((a) => a.prefix);
  return choices.find((c) => c.subclass && prefixes.some((p) => c.id.startsWith(p)))?.picked[0] ?? null;
}

export function LevelLedger({
  state,
  choices,
  next,
}: {
  state: CharacterState;
  /** Every choice of the build as it stands (deriveSheet's). */
  choices: ChoicePoint[];
  /** The next level, when it can be taken. */
  next: number | null;
}) {
  const classOf = (id: string) => withClasses(SRD_CONTENT, state.build.classes).classes.find((c) => c.id === id);
  const classIds = [...new Set(state.levels.map((l) => l.classId))];
  const multi = classIds.length > 1;
  /* Each class's table, and its subclass's, once. */
  const tables = new Map(
    classIds.map((id) => {
      const cls = classOf(id)!;
      const sub = subclassFor(state, choices, id);
      return [id, { cls, rows: progression(cls), subRows: sub ? progression(cls, sub) : [] }];
    }),
  );
  const classLevels = (id: string) => state.levels.filter((l) => l.classId === id).length;
  /*
   * Still ahead: one class, every level up to the cap the timeline looks to;
   * several (multiclassing), the next level of each, any of which may be taken.
   */
  const ahead = !next
    ? []
    : multi
      ? classIds.map((id, i) => ({ n: next, classId: id, k: classLevels(id) + 1, alt: i > 0 })).filter((x) => tables.get(x.classId)!.cls.levels[String(x.k)])
      : Array.from({ length: Math.max(0, LOOK_AHEAD_TO - next + 1) }, (_, i) => ({ n: next + i, classId: classIds[0]!, k: next + i, alt: false }));
  return (
    <ol className="level-ledger">
      {state.levels.map((l, i) => {
        const n = i + 1;
        const at = levelAt(state.levels, n);
        const t = tables.get(at.classId)!;
        const row = rowAt(t.rows, t.subRows, at.classLevel);
        const picks = choices
          .filter((c) => c.id.startsWith(at.prefix) && worthNaming(c))
          .map((c) => ({ label: c.label, text: pickedText(c, state) }))
          .filter((p) => p.text);
        const head =
          n === 1
            ? `${t.cls.name}, first level`
            : !multi
              ? `Level ${n}`
              : at.classLevel === 1
                ? `Level ${n} · ${t.cls.name}, first level (multiclass)`
                : `Level ${n} · ${t.cls.name} ${at.classLevel}`;
        return (
          <li key={n} className="ll-level">
            <span className="ll-medal" aria-hidden>
              {n}
            </span>
            <div className="ll-body">
              <div className="ll-head">
                <b>{head}</b>
                <span className="ll-hp">
                  {n === 1
                    ? `${l.hp} HP to start`
                    : `+${l.hp} on the d${t.cls.hitDie} (${l.hpMethod === 'rolled' ? 'rolled' : l.hpMethod === 'entered' ? 'your roll' : 'average'})`}
                </span>
              </div>
              {picks.length > 0 && (
                <ul className="ll-picks">
                  {picks.map((p) => (
                    <li key={p.label}>
                      <span>{p.label}</span> {p.text}
                    </li>
                  ))}
                </ul>
              )}
              {row.features.length > 0 && (
                <ul className="ll-features">
                  {row.features.map((f) => (
                    <li key={f.name} title={f.summary}>
                      {f.name}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        );
      })}
      {ahead.map(({ n, classId, k, alt }) => {
        const t = tables.get(classId)!;
        const row = rowAt(t.rows, t.subRows, k);
        const gains = slotGains(t.cls, k);
        const asi = (t.cls.levels[String(k)]?.choices ?? []).some((c) => c.kind === 'asi');
        return (
          <li key={`${n}-${classId}`} className={`ll-level ll-next ${alt ? 'll-alt' : ''}`}>
            <span className="ll-medal" aria-hidden>
              {alt ? 'or' : n}
            </span>
            <div className="ll-body">
              <div className="ll-head">
                <b>{multi ? `${alt ? '' : `Level ${n} · `}${t.cls.name} ${k}` : `Level ${n}`}</b>
                <span className="ll-hp">{n === next ? 'next' : 'still to come'}</span>
              </div>
              <ul className="ll-features">
                {row.subclass && <li>Choose: {row.subclass}</li>}
                {asi && <li title="Raise ability scores, or take a feat">Ability score improvement</li>}
                {gains.map((g) => (
                  <li key={g} className="ll-slot" title="Spell slots">
                    {g}
                  </li>
                ))}
                {row.spells.length > 0 && (
                  <li className="ll-slot" title="Spells always ready, beyond those you pick">
                    Always ready: {row.spells.map((id) => spellEntry(id)?.name ?? id).join(', ')}
                  </li>
                )}
                {row.features.map((f) => (
                  <li key={f.name} title={f.summary}>
                    {f.name}
                  </li>
                ))}
                {!row.subclass && !asi && !row.features.length && !gains.length && !row.spells.length && <li>More hit points</li>}
              </ul>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
