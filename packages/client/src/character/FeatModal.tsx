/*
 * Changing what a level's ability score improvement went on, at any time:
 * the scores, or a feat in their place. The level stays where it was taken;
 * only its pick changes. The GM keeps to stricter rules if they wish.
 */

import { useMemo, useState } from 'react';
import { ABILITIES, deriveSheet, SRD_CONTENT, type Ability, type CharacterBuild, type CharacterState } from '@graywatch/engine';

const ABILITY_NAME: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const isAbility = (id: string): id is Ability => (ABILITIES as readonly string[]).includes(id);

/** "+2 Strength", or "+1 Strength, +1 Dexterity". */
export function raises(picks: string[]): string {
  const n = new Map<string, number>();
  for (const p of picks) n.set(p, (n.get(p) ?? 0) + 1);
  return [...n.entries()].map(([a, k]) => `+${k} ${isAbility(a) ? ABILITY_NAME[a] : a}`).join(', ');
}

/** The build's picks for `path` and everything under it, with an old-style pick (two abilities) read as the improvement. */
export function picksAt(build: CharacterBuild, path: string): { pick: string | null; sub: Record<string, string[]> } {
  const own = build.choices[path] ?? [];
  if (own.length && own.every(isAbility)) return { pick: 'abilities', sub: { [`${path}=abilities/scores`]: own } };
  const sub = Object.fromEntries(Object.entries(build.choices).filter(([k]) => k.startsWith(`${path}=`)));
  return { pick: own[0] ?? null, sub };
}

export function FeatModal({
  name,
  state,
  path,
  level,
  onSave,
  onClose,
}: {
  name: string;
  state: CharacterState;
  path: string;
  level: number;
  /** Resolves to an error message, or null when saved. */
  onSave(choices: Record<string, string[]>): Promise<string | null>;
  onClose(): void;
}) {
  const start = useMemo(() => picksAt(state.build, path), [state, path]);
  const [pick, setPick] = useState<string | null>(start.pick);
  const [sub, setSub] = useState<Record<string, string[]>>(start.sub);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /* The build as it would be, laid out by the engine: the options, the picks the option asks for, and what is wrong. */
  const tried = useMemo(() => {
    const rest = Object.fromEntries(Object.entries(state.build.choices).filter(([k]) => k !== path && !k.startsWith(`${path}=`)));
    const mine = pick ? { [path]: [pick], ...Object.fromEntries(Object.entries(sub).filter(([k]) => k.startsWith(`${path}=${pick}/`))) } : {};
    const r = deriveSheet({ ...state.build, choices: { ...rest, ...mine } }, { levels: state.levels, rolled: state.rolled });
    return {
      mine,
      top: r.choices.find((c) => c.id === path),
      children: r.choices.filter((c) => c.id.startsWith(`${path}=`)),
      problems: r.errors.filter((e) => e.path === path || e.path.startsWith(`${path}=`)).map((e) => e.message),
      open: r.pending.filter((p) => p.id.startsWith(`${path}=`)),
    };
  }, [state, path, pick, sub]);
  /* With no pick yet the engine shows the scores layout; ask it again with one to list every option. */
  const options = useMemo(() => {
    const r = deriveSheet({ ...state.build, choices: { ...state.build.choices, [path]: ['abilities'] } }, { levels: state.levels, rolled: state.rolled });
    return r.choices.find((c) => c.id === path)?.options ?? tried.top?.options ?? [];
  }, [state, path, tried.top]);
  /* A feat the campaign gives: no ability scores in its place. */
  const free = path.startsWith('free@');
  const unchanged = JSON.stringify(tried.mine) === JSON.stringify({ [path]: [start.pick], ...start.sub });

  const save = async () => {
    setBusy(true);
    const err = await onSave(tried.mine);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal prep-modal feat-modal"
        role="dialog"
        aria-label={`Level ${level} ${free ? 'free feat' : 'improvement'}: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2>
          {ordinal(level)} level {free ? 'free feat' : 'improvement'} <span>· {name}</span>
        </h2>
        <p className="hp-hint">
          {free
            ? 'A feat your campaign gives at this level. You can change it again whenever you like.'
            : 'Raise your ability scores, or take a feat instead. You can change it again whenever you like.'}
        </p>
        <div className="prep-list">
          <FeatCards
            options={options}
            value={pick}
            scores={state.sheet?.abilities}
            onPick={(id) => {
              setPick(id);
              setError(null);
            }}
          />
        </div>
        {tried.children.map((c) => (
          <div key={c.id} className="feat-picks">
            <span>{c.label}</span>
            {Array.from({ length: c.count }, (_, i) => (
              <select
                key={i}
                aria-label={`${c.label} ${i + 1}`}
                value={c.picked[i] ?? ''}
                onChange={(e) => {
                  const next = [...c.picked];
                  next[i] = e.target.value;
                  setSub({ ...sub, [c.id]: next.filter(Boolean) });
                  setError(null);
                }}
              >
                <option value="">Choose…</option>
                {c.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {isAbility(o.id) ? ABILITY_NAME[o.id] : o.label}
                  </option>
                ))}
              </select>
            ))}
          </div>
        ))}
        {tried.problems.map((m) => (
          <p key={m} className="error">
            {m}
          </p>
        ))}
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !pick || unchanged || tried.open.length > 0 || tried.problems.length > 0}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * The improvement or the feats as cards: a medallion, the name, what it does,
 * and its tags. A prerequisite the scores miss shows in red (the engine still decides).
 */
export function FeatCards({
  options,
  value,
  onPick,
  scores,
  label = 'Improvement',
}: {
  options: { id: string; label: string; note?: string; source?: string }[];
  value: string | null | undefined;
  onPick: (id: string) => void;
  scores?: Record<Ability, number> | undefined;
  label?: string;
}) {
  return (
    <div className="feat-cards" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const f = SRD_CONTENT.feats.find((x) => x.id === o.id);
        const scoresOption = o.id === 'abilities';
        const name = scoresOption ? 'Ability scores' : (f?.name ?? o.label.replace(/^Feat: /, ''));
        const needs = Object.entries(f?.requires ?? {}) as [Ability, number][];
        const unmet = !!scores && needs.some(([a, n]) => scores[a] < n);
        const on = value === o.id;
        return (
          <button
            type="button"
            key={o.id}
            role="radio"
            aria-checked={on}
            className={`feat-card${on ? ' on' : ''}${unmet ? ' unmet' : ''}`}
            onClick={() => onPick(o.id)}
          >
            <span className="fc-medal" aria-hidden>
              {scoresOption ? '+2' : name.replace(/^the /i, '')[0]}
            </span>
            <span className="fc-body">
              <b>{name}</b>
              <small>{scoresOption ? '+2 to one score, or +1 to two.' : o.note}</small>
              <span className="fc-tags">
                {needs.length > 0 && (
                  <span className={`fc-need${unmet ? ' unmet' : ''}`}>needs {needs.map(([a, n]) => `${ABILITY_NAME[a]} ${n}`).join(', ')}</span>
                )}
                {o.source === 'original' && <span className="source-tag">Graywatch original</span>}
                {f && (f.grants.features ?? []).some((x) => !x.automated) && <span className="fc-gm">with the GM</span>}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
