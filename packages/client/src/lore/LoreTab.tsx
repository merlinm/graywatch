/*
 * The Lore tab beside the log: players see what has been shown to them (a
 * dot on what they have not opened yet) and open it again; the GM sees all
 * of it, what is not shown yet dimmed, and reveals it to every player or to
 * chosen ones, shows it again, or takes it back.
 */

import { useState } from 'react';
import { api, lorePictureUrl, type LoreEntry } from '../api';
import type { LoreRef } from './LoreViewer';

export interface LorePlayer {
  accountId: number;
  displayName: string;
}

const shown = (l: LoreEntry) => l.revealedAll || (l.revealedTo?.length ?? 0) > 0;

export function LoreTab({
  campaignId,
  gm,
  list,
  seen,
  players,
  onOpen,
  onChanged,
  onSharedAll,
}: {
  campaignId: number;
  gm: boolean;
  list: LoreEntry[];
  seen: Set<number>;
  players: LorePlayer[];
  onOpen(l: LoreRef): void;
  onChanged(): void;
  /** Shown to every player: the page puts a line in the log. */
  onSharedAll(l: LoreEntry): void;
}) {
  const [choosing, setChoosing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showGuides, setShowGuides] = useState(false);

  const reveal = async (l: LoreEntry, to: number[] | null) => {
    setError(null);
    try {
      await api('POST', `/campaigns/${campaignId}/lore/${l.id}/reveal`, to ? { to } : {});
      setChoosing(null);
      if (!to) onSharedAll(l);
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const hide = async (l: LoreEntry) => {
    setError(null);
    try {
      await api('POST', `/campaigns/${campaignId}/lore/${l.id}/hide`);
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!list.length)
    return (
      <div className="loretab">
        <p className="muted small">
          {gm ? (
            <>
              No lore yet. Add handouts and pictures, or a built-in campaign, on the <a href={`#/campaign/${campaignId}`}>campaign page</a>.
            </>
          ) : (
            'Nothing has been shown to you yet. When the GM shows you a letter, a map or a song, it stays here.'
          )}
        </p>
      </div>
    );

  const handouts = list.filter((l) => !l.gmOnly);
  const guides = list.filter((l) => l.gmOnly);
  const row = (l: LoreEntry) => (
    <li key={l.id} className={`lore-row ${gm && !l.gmOnly && !shown(l) ? 'unshown' : ''}`}>
      <button className="lore-open" title="Open" onClick={() => onOpen(l)}>
        {l.kind === 'image' ? (
          <img className="lore-thumb" src={lorePictureUrl(campaignId, l.id, l.updated)} alt="" loading="lazy" />
        ) : (
          <span className="lore-thumb book" aria-hidden>
            📖
          </span>
        )}
        <span className="lore-title">
          {l.title}
          {!gm && !seen.has(l.id) && <span className="new-dot" aria-label="new" />}
          {gm && !l.gmOnly && (
            <span className="muted small lore-who">
              {l.revealedAll
                ? 'shown to all'
                : l.revealedTo?.length
                  ? `shown to ${l.revealedTo.map((id) => players.find((p) => p.accountId === id)?.displayName ?? 'a player').join(', ')}`
                  : 'not shown'}
            </span>
          )}
        </span>
      </button>
      {gm && !l.gmOnly && (
        <span className="lore-acts">
          {shown(l) ? (
            <>
              <button
                className="link"
                title="Show it to the same players again: it pops up for them"
                onClick={() => reveal(l, l.revealedAll ? null : l.revealedTo!)}
              >
                Show again
              </button>
              <button className="link" onClick={() => setChoosing(choosing === l.id ? null : l.id)}>
                More…
              </button>
              <button className="link" title="Take it back from every player" onClick={() => hide(l)}>
                Hide
              </button>
            </>
          ) : (
            <>
              <button className="primary small" title="Show it to every player: it pops up for them" onClick={() => reveal(l, null)}>
                Reveal
              </button>
              <button className="link" onClick={() => setChoosing(choosing === l.id ? null : l.id)}>
                To…
              </button>
            </>
          )}
        </span>
      )}
      {gm && choosing === l.id && <Choose players={players} already={l.revealedTo ?? []} onReveal={(to) => reveal(l, to)} />}
    </li>
  );

  return (
    <div className="loretab">
      {error && <p className="error small">{error}</p>}
      <ul className="plain lore-list">{handouts.map(row)}</ul>
      {gm && guides.length > 0 && (
        <>
          <button className="link lore-guides-toggle" onClick={() => setShowGuides(!showGuides)}>
            {showGuides ? '▾' : '▸'} GM only ({guides.length})
          </button>
          {showGuides && <ul className="plain lore-list">{guides.map(row)}</ul>}
        </>
      )}
    </div>
  );
}

/** Chooses the players to show a piece of lore to. */
function Choose({ players, already, onReveal }: { players: LorePlayer[]; already: number[]; onReveal(to: number[]): void }) {
  const [to, setTo] = useState<Set<number>>(new Set());
  if (!players.length) return <p className="muted small lore-choose">No players in this campaign yet.</p>;
  return (
    <div className="lore-choose">
      {players.map((p) => (
        <label key={p.accountId}>
          <input
            type="checkbox"
            checked={to.has(p.accountId)}
            onChange={(e) => {
              const next = new Set(to);
              if (e.target.checked) next.add(p.accountId);
              else next.delete(p.accountId);
              setTo(next);
            }}
          />{' '}
          {p.displayName}
          {already.includes(p.accountId) && <span className="muted small"> (has it)</span>}
        </label>
      ))}
      <button className="primary small" disabled={!to.size} onClick={() => onReveal([...to])}>
        Show to {to.size || 'them'}
      </button>
    </div>
  );
}
