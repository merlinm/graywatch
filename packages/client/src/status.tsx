/*
 * A creature's status, drawn: painted badges (on tokens, in the encounter
 * list) and the Status strip of a sheet, a chip per entry that opens to say
 * what it does, who caused it and how long it lasts, with End (or Remove,
 * for a plain condition) for whoever may end it. Everything comes from the engine's statusOf.
 */

import { useState } from 'react';
import type { CreatureRef, StatusEntry, StatusIcon } from '@graywatch/engine';

export const statusIconUrl = (icon: StatusIcon) => `/art/status/${icon}.svg`;

/** One line for a tooltip: "Bless (7 rounds)". */
export const statusLine = (e: StatusEntry) => `${e.label}${e.left ? ` (${e.left})` : ''}`;

/** A row of small badges, the first `max` and a count of the rest. */
export function StatusBadges({ entries, max = 4, size = 16 }: { entries: StatusEntry[]; max?: number; size?: number }) {
  if (!entries.length) return null;
  const shown = entries.slice(0, max);
  return (
    <span className="status-badges" title={entries.map(statusLine).join('\n')}>
      {shown.map((e) => (
        <img key={e.key} src={statusIconUrl(e.icon)} width={size} height={size} alt={e.label} />
      ))}
      {entries.length > max && <span className="status-more">+{entries.length - max}</span>}
    </span>
  );
}

export function StatusStrip({
  entries,
  nameOf,
  canEnd,
  onEnd,
}: {
  entries: StatusEntry[];
  /** A creature's name, for "from Ada" and whom concentration holds. */
  nameOf(ref: CreatureRef): string;
  canEnd(e: StatusEntry): boolean;
  onEnd(e: StatusEntry): void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  if (!entries.length) return null;
  const at = entries.find((e) => e.key === open);
  return (
    <div className="status-strip">
      <div className="status-chips">
        {entries.map((e) => (
          <button
            type="button"
            key={e.key}
            className={`status-chip${e.bad ? ' bad' : ''}${e.kind === 'concentration' ? ' conc' : ''}${open === e.key ? ' on' : ''}`}
            aria-expanded={open === e.key}
            onClick={() => {
              setOpen(open === e.key ? null : e.key);
              setConfirm(null);
            }}
          >
            <img src={statusIconUrl(e.icon)} width={18} height={18} alt="" />
            <span>{e.label}</span>
            {e.left && <small>{e.left}</small>}
          </button>
        ))}
      </div>
      {at && (
        <div className="status-detail" role="region" aria-label={at.label}>
          <img src={statusIconUrl(at.icon)} width={36} height={36} alt="" />
          <div>
            <b>{at.label}</b>
            {(at.source || at.left) && (
              <div className="status-meta">
                {at.source && <>from {nameOf(at.source)}</>}
                {at.source && at.left && ' · '}
                {at.left && <>{at.left} left</>}
              </div>
            )}
            {at.holds?.length ? <div className="status-meta">Holding {at.holds.map(nameOf).join(', ')}</div> : null}
            <p>{at.detail}</p>
            {(at.effectId || at.kind === 'condition') && canEnd(at) && (
              <div className="status-end">
                {confirm === at.key ? (
                  <>
                    <span>
                      {at.kind === 'concentration'
                        ? `Stop concentrating? ${at.label.replace(/^Concentrating on /, '')} ends for everyone it holds.`
                        : at.kind === 'condition'
                          ? `No longer ${at.label.toLowerCase()}?`
                          : `End ${at.label}?`}
                    </span>
                    <button type="button" onClick={() => setConfirm(null)}>
                      Keep
                    </button>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        onEnd(at);
                        setOpen(null);
                        setConfirm(null);
                      }}
                    >
                      {at.kind === 'concentration' ? 'Drop it' : at.kind === 'condition' ? 'Remove it' : 'End it'}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirm(at.key)}>
                    {at.kind === 'concentration' ? 'Drop concentration…' : at.kind === 'condition' ? 'Remove…' : 'End…'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * On the map, for a player: a gold eye beside the start button for each of
 * their creatures holding a spell. A click opens its card: the spell, the
 * time left, and a way to let it go (a second click to be sure).
 */
export function ConcentrationBar({
  items,
  onDrop,
  beside,
}: {
  items: { who: string; entry: StatusEntry }[];
  onDrop(effectId: string): void;
  beside?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  if (!items.length) return null;
  const at = items.find((x) => x.entry.key === open);
  const spell = (e: StatusEntry) => e.label.replace(/^Concentrating on /, '');
  return (
    <div className={`map-conc ${beside ? 'beside' : ''}`} aria-label="Concentration">
      {at && (
        <div className="map-conc-card" role="dialog" aria-label={at.entry.label}>
          <div className="map-conc-head">
            <img src={statusIconUrl('concentration')} width={28} height={28} alt="" />
            <div>
              <b>{spell(at.entry)}</b>
              <small>
                {at.who} concentrates{at.entry.left ? ` · ${at.entry.left} left` : ''}
              </small>
            </div>
          </div>
          {at.entry.detail && <p>{at.entry.detail}</p>}
          <div className="status-end">
            {sure ? (
              <>
                <span>Stop concentrating? {spell(at.entry)} ends for everyone it holds.</span>
                <button type="button" onClick={() => setSure(false)}>
                  Keep
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setSure(false);
                    setOpen(null);
                    onDrop(at.entry.effectId!);
                  }}
                >
                  Drop it
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setSure(true)}>
                Drop concentration…
              </button>
            )}
          </div>
        </div>
      )}
      {items.map(({ who, entry: e }) => (
        <button
          key={e.key}
          type="button"
          className={`map-conc-icon ${open === e.key ? 'open' : ''}`}
          title={`${who}: ${spell(e)}${e.left ? ` · ${e.left}` : ''}`}
          aria-label={`${who} concentrates on ${spell(e)}`}
          aria-expanded={open === e.key}
          onClick={() => {
            setSure(false);
            setOpen(open === e.key ? null : e.key);
          }}
        >
          <img src={statusIconUrl('concentration')} alt="" />
        </button>
      ))}
    </div>
  );
}
