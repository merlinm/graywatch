/*
 * A finished character's levels as a timeline: each level taken with its hit
 * points, what it brought and what was chosen, then the level still to come.
 * Shown on the editor's Levels tab whenever no level is being taken.
 */

import { progression, SRD_CONTENT, type CharacterState, type ChoicePoint, type ClassDef, type ProgressionRow } from '@graywatch/engine';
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
  return { features: [...(a?.features ?? []), ...(b?.features ?? [])], subclass: a?.subclass };
}

export function LevelLedger({
  state,
  cls,
  choices,
  subclassId,
  next,
}: {
  state: CharacterState;
  cls: ClassDef;
  /** Every choice of the build as it stands (deriveSheet's). */
  choices: ChoicePoint[];
  subclassId: string | null;
  /** The next level, when it can be taken. */
  next: number | null;
}) {
  const rows = progression(cls);
  const subRows = subclassId ? progression(cls, subclassId) : [];
  const atLevel = (n: number) => choices.filter((c) => c.id.startsWith(n === 1 ? 'class/' : `class@${n}/`) && worthNaming(c));
  const ahead = next ? rowAt(rows, subRows, next) : null;
  return (
    <ol className="level-ledger">
      {state.levels.map((l, i) => {
        const n = i + 1;
        const row = rowAt(rows, subRows, n);
        const picks = atLevel(n)
          .map((c) => ({ label: c.label, text: pickedText(c, state) }))
          .filter((p) => p.text);
        return (
          <li key={n} className="ll-level">
            <span className="ll-medal" aria-hidden>
              {n}
            </span>
            <div className="ll-body">
              <div className="ll-head">
                <b>{n === 1 ? `${cls.name}, first level` : `Level ${n}`}</b>
                <span className="ll-hp">
                  {n === 1
                    ? `${l.hp} HP to start`
                    : `+${l.hp} on the hit die (${l.hpMethod === 'rolled' ? 'rolled' : l.hpMethod === 'entered' ? 'your roll' : 'average'})`}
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
      {ahead && next && (
        <li className="ll-level ll-next">
          <span className="ll-medal" aria-hidden>
            {next}
          </span>
          <div className="ll-body">
            <div className="ll-head">
              <b>Level {next}</b>
              <span className="ll-hp">still to come</span>
            </div>
            <ul className="ll-features">
              {ahead.subclass && <li>Choose: {ahead.subclass}</li>}
              {ahead.features.map((f) => (
                <li key={f.name} title={f.summary}>
                  {f.name}
                </li>
              ))}
              {!ahead.subclass && !ahead.features.length && <li>More hit points</li>}
            </ul>
          </div>
        </li>
      )}
    </ol>
  );
}
