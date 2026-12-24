/*
 * What the Graywatch ruleset adds to making a character: the choice of
 * ruleset, its classes, its gear in words, and the talent trees with the
 * points to spend in them. What is allowed comes from the engine, which the
 * server checks with too.
 */

import { useMemo, useState, type ReactNode } from 'react';
import { talents, type CharacterSheet, type ClassDef } from '@graywatch/engine';
import { Emblem } from './Emblem';

const ABILITY_NAME: Record<string, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

export type Ruleset = 'talents' | undefined;

/** Marks what is played by the Graywatch ruleset; 5e has no mark. */
export const GwChip = () => <span className="hm-chip gw-chip">Graywatch</span>;

export function RulesetIcon({ gw }: { gw: boolean }) {
  return (
    <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill={gw ? '#2f5a45' : '#6d2323'} stroke="#d9b45b" strokeWidth="2" />
      <g fill="none" stroke="#fff4d8" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round">
        {gw ? (
          <>
            <path d="M24 38V24M24 24l-9-8M24 24l9-8M24 24V11" />
            <circle cx="24" cy="10" r="2" />
            <circle cx="14" cy="15" r="2" />
            <circle cx="34" cy="15" r="2" />
          </>
        ) : (
          <>
            <path d="M24 9l13 7.5v15L24 39l-13-7.5v-15z" />
            <path d="M24 16l8 13H16z" />
          </>
        )}
      </g>
    </svg>
  );
}

/** What a ruleset is, beside the two tiles. */
export function RulesetCallout({ gw }: { gw: boolean }) {
  return (
    <>
      <h3 style={{ marginTop: 0 }}>{gw ? 'Graywatch' : '5e'}</h3>
      {gw ? (
        <>
          <p>Our own rules, with levels up to {talents.MAX_LEVEL}. You spend points in talent trees, and your class makes some trees cheaper.</p>
          <ul>
            <li>Armour reduces the damage of a hit.</li>
            <li>Most talents come back on a short rest.</li>
            <li>Critical hits can leave wounds.</li>
          </ul>
        </>
      ) : (
        <>
          <p>The game as you know it: races, classes, subclasses, feats and spells, with levels up to 20.</p>
          <p>Every character and campaign made before now uses it.</p>
        </>
      )}
      <p className="muted small">You can’t change this later. A character can only join a campaign with the same ruleset.</p>
    </>
  );
}

const treeName = (id: string) => talents.tree(id)?.name ?? id;

/** A Graywatch class: what it is good at. */
export function GwClassCallout({ cls, preview }: { cls: ClassDef; preview: boolean }) {
  const focus = talents.FIXED_FOCUS[cls.id] ?? [];
  return (
    <div className={`class-callout ${preview ? 'preview' : ''}`}>
      <div className="callout-head with-emblem">
        <Emblem classId={cls.id} size={72} />
        <div>
          <b>{cls.name}</b>
          <span className="muted"> {talents.CLASS_SUMMARY[cls.id]}</span>
        </div>
      </div>
      <dl className="callout-facts">
        <dt>Focuses</dt>
        <dd>{focus.map(treeName).join(', ')}, and one you pick</dd>
        <dt>Saves</dt>
        <dd>{cls.saveProfs.map((a) => ABILITY_NAME[a]).join(', ')}</dd>
      </dl>
      {focus.map((id) => (
        <p key={id}>
          <b>{treeName(id)}.</b> {talents.tree(id)?.about} <span className="muted">({talents.tree(id)?.stats})</span>
        </p>
      ))}
      <p className="muted small">Any class may take talents from any tree; those of a focus cost less. Every class may wear any armour and use any weapon.</p>
    </div>
  );
}

const KIND: Record<string, string> = {
  'at-will': 'at will',
  free: 'free',
  activated: 'short rest',
  long: 'long rest',
  passive: 'always on',
};
const GROUPS = [
  { id: 'focus', label: 'Your focuses' },
  { id: 'weapons', label: 'Weapons' },
  { id: 'arms', label: 'Arms and craft' },
  { id: 'magic', label: 'Magic' },
];

/**
 * The trees down the left, the one picked on the right, tier by tier. A click takes a talent or lets it go; letting one go lets go of those that
 * hung under it.
 */
export function TalentPicker({
  taken,
  focuses,
  level,
  onChange,
}: {
  taken: string[];
  focuses: talents.TreeId[];
  level: number;
  onChange: (next: string[]) => void;
}) {
  const [picked, setPicked] = useState<talents.TreeId>(() => focuses[0] ?? 'swords');
  const { mastery, ranks } = useMemo(() => talents.standing(taken), [taken]);
  const spent = taken.reduce((n, id) => n + (talents.talent(id) ? talents.priceOf(talents.talent(id)!, focuses) : 0), 0);
  const all = talents.pointsAt(level);
  const left = all - spent;
  const tree = talents.tree(picked)!;
  const own = talents.TALENTS.filter((t) => t.tree === picked);

  const letGo = (id: string) => {
    let next = taken.filter((x) => x !== id);
    for (;;) {
      const kept = next.filter((x) => talents.talent(x) && talents.reachable(talents.talent(x)!, next));
      if (kept.length === next.length) return next;
      next = kept;
    }
  };

  const card = (t: talents.Talent) => {
    const on = taken.includes(t.id);
    const price = talents.priceOf(t, focuses);
    const open = talents.reachable(t, taken);
    const why = on ? null : !open ? 'Needs the one above it first' : price > left ? `Costs ${price}: ${left} left` : null;
    const falls = on ? taken.length - letGo(t.id).length - 1 : 0;
    const linked = !!t.link && talents.linkMet(t, ranks);
    const played = talents.TALENT_USES[t.id];
    return (
      <button
        key={t.id}
        type="button"
        className={`gt-card ${on ? 'on' : why ? 'shut' : ''}`}
        style={{ gridColumn: t.branch === null ? undefined : t.branch + 1 }}
        aria-pressed={on}
        disabled={!!why}
        title={on ? `Taken: click to let it go${falls ? ` (and ${falls} under it)` : ''}` : (why ?? `Take it for ${price}`)}
        onClick={() => onChange(on ? letGo(t.id) : [...taken, t.id])}
      >
        <span className="gt-head">
          <b>{t.name}</b>
          <span className="gt-price">{on ? '✓' : price}</span>
        </span>
        <span className="gt-kind">
          {KIND[t.kind] ?? t.kind}
          {t.price ? ` ${t.price}` : ''}
          {t.stat ? ` · ${t.stat.toUpperCase()}` : ''}
          {played ? '' : ' · with the GM'}
        </span>
        <span className="gt-text">{t.text}</span>
        {t.link && (
          <span className={`gt-link ${linked ? 'met' : ''}`}>
            With {t.link.ranks} in {treeName(t.link.tree)}: {t.link.text}
          </span>
        )}
      </button>
    );
  };

  const row = (id: talents.TreeId) => (
    <button key={id} type="button" className={`gt-tree ${picked === id ? 'on' : ''}`} aria-pressed={picked === id} onClick={() => setPicked(id)}>
      <span>{treeName(id)}</span>
      <small>{ranks[id] ? `${ranks[id]} taken · Mastery ${mastery[id]}` : ''}</small>
    </button>
  );

  return (
    <div className="gt">
      <div className="gt-trees">
        <div className={`gt-points ${left < 0 ? 'over' : ''}`}>
          <b>{left}</b> of {all} points left
        </div>
        {GROUPS.map((g) => {
          const ids = g.id === 'focus' ? focuses : talents.TREES.filter((t) => t.group === g.id && !focuses.includes(t.id)).map((t) => t.id);
          return ids.length ? (
            <div key={g.id} role="group" aria-label={g.label}>
              <h5>{g.label}</h5>
              {ids.map(row)}
            </div>
          ) : null;
        })}
      </div>
      <div className="gt-main">
        <h4>
          {tree.name} <span className="muted small">{tree.stats}</span>
        </h4>
        <p className="muted small">
          {tree.about} {focuses.includes(picked) ? 'One of your focuses.' : 'Not a focus: its talents cost more.'}
        </p>
        {[1, 2, 3, 4, 5].map((tier) => (
          <div key={tier} className={`gt-tier ${tier === 1 || tier === 5 ? 'pair' : ''}`}>
            {own.filter((t) => t.tier === tier).map(card)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** What the ruleset adds to a sheet, in lines: armour, Burden, points and Mastery. */
export function GwFacts({ sheet }: { sheet: CharacterSheet }): ReactNode {
  const t = sheet.talents;
  if (!t) return null;
  const armour = t.armour;
  return (
    <p className="small gw-facts">
      <b>Armour:</b> {armour ? `${armour.name}, stops ${armour.dice} of each hit${armour.noisy ? '; noisy, so Stealth has disadvantage' : ''}` : 'none'}
      <br />
      <b>Burden:</b> {t.burden}
      {t.penalty > 0
        ? `, ${t.penalty} over: that much off AC, spells and stealth${t.slowFt ? `, and ${t.slowFt} ft slower` : ''}`
        : t.burden
          ? ', carried without trouble'
          : ''}
      <br />
      <b>Talent points:</b> {t.points.spent} of {t.points.all} spent
      {Object.keys(t.mastery).length > 0 && (
        <>
          <br />
          <b>Mastery:</b>{' '}
          {Object.entries(t.mastery)
            .map(([id, n]) => `${treeName(id)} ${n}`)
            .join(', ')}
        </>
      )}
    </p>
  );
}
