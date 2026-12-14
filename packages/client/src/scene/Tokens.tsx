/*
 * The GM's token browser, in two parts: Players, the campaign's approved
 * characters, and NPCs, everything else (the library: what ships in the
 * code). Either is handed to the map by dragging it there; a character
 * on another of the campaign's maps leaves that one as it comes here.
 */

import { useMemo, useState } from 'react';
import { classText, nameOf } from '../home/Home';
import { ANY, artFor, LIBRARY, searchLibrary, type LibraryEntry, type LibraryQuery } from '../library';
import { LibraryFilters } from '../tokens/LibraryFilters';
import { artUrl } from '../art';
import type { CampaignView } from '../api';
import { SubTabs } from '../character/EditorParts';

type Player = CampaignView['characters'][number];

/** A character dragged from the Players list: its key in the drag data. */
export const characterKey = (id: number) => `character:${id}`;

/** The drag's data type, so the map accepts only tokens from here. */
export const TOKEN_DRAG = 'application/x-graywatch-token';

export function Tokens({
  hidden,
  onHidden,
  onDrag,
  players,
  sceneKey,
  campaignId,
  mapName,
  monsterArt,
}: {
  /** The campaign's own pictures for library monsters. */
  monsterArt: Record<string, string>;
  /** Tokens dropped now are placed hidden. */
  hidden: boolean;
  onHidden(on: boolean): void;
  /** The entry being dragged, or null when the drag ends. */
  onDrag(e: LibraryEntry | null): void;
  /** The campaign's characters (pending ones are shown, not placeable). */
  players: Player[];
  /** This scene's "<campaign>.<scene>", to tell who is already here. */
  sceneKey: string;
  campaignId: number;
  /** A scene's name from its "<campaign>.<scene>". */
  mapName(key: string): string;
}) {
  const [part, setPart] = useState<'players' | 'npcs'>('players');
  const free = players.filter((p) => p.status === 'approved' && !p.onScene).length;
  return (
    <div className="tokens">
      <SubTabs
        tabs={[
          { id: 'players', label: 'Players', left: free || null },
          { id: 'npcs', label: 'NPCs', left: null },
        ]}
        current={part}
        onGo={(id) => setPart(id as 'players' | 'npcs')}
      />
      {part === 'players' ? (
        <PlayerList players={players} sceneKey={sceneKey} campaignId={campaignId} mapName={mapName} onDrag={onDrag} />
      ) : (
        <NpcList hidden={hidden} onHidden={onHidden} onDrag={onDrag} monsterArt={monsterArt} campaignId={campaignId} />
      )}
    </div>
  );
}

const rank = (p: Player, sceneKey: string) => (p.status !== 'approved' ? 3 : !p.onScene ? 0 : p.onScene === sceneKey ? 1 : 2);

/** The campaign's characters: dragged in from no map or from another; each says where it is. */
function PlayerList({
  players,
  sceneKey,
  campaignId,
  mapName,
  onDrag,
}: {
  players: Player[];
  sceneKey: string;
  campaignId: number;
  mapName(key: string): string;
  onDrag(e: LibraryEntry | null): void;
}) {
  if (!players.length) return <p className="muted">No characters in this campaign yet. Players join with the invite link on the campaign page.</p>;
  return (
    <>
      <div className="token-bar">
        <span className="muted">Drag a character onto the map, even from another map. Players see their own at once.</span>
      </div>
      <ul className="rows">
        {[...players]
          /* Those that can be placed first, then those on this map, then the rest. */
          .sort((a, b) => rank(a, sceneKey) - rank(b, sceneKey))
          .map((p) => {
            const here = p.onScene === sceneKey;
            const free = p.status === 'approved' && !here;
            const where = p.status !== 'approved' ? 'awaiting approval' : here ? 'on this map' : p.onScene ? `on ${mapName(p.onScene)}` : null;
            return (
              <li
                key={p.characterId}
                className={`token-item player${free ? '' : ' placed'}`}
                draggable={free}
                aria-label={p.name}
                aria-disabled={!free}
                title={p.onScene && free ? `${p.name} is ${where}: dropped here, it leaves that map` : where ? `${p.name} is ${where}` : undefined}
                onDragStart={(ev) => {
                  if (!free) return ev.preventDefault();
                  ev.dataTransfer.setData(TOKEN_DRAG, characterKey(p.characterId));
                  ev.dataTransfer.effectAllowed = 'copy';
                  onDrag(null);
                }}
              >
                {p.portrait ? (
                  <img className="token-thumb" src={artUrl(p.portrait, campaignId, p.characterId)} alt="" draggable={false} />
                ) : (
                  <span className="token-thumb plain">{p.name.slice(0, 2)}</span>
                )}
                <span className="token-text">
                  <span className="row-name">{p.name}</span>
                  <span className="row-sub">
                    Level {p.level} {nameOf(p.race)} {classText(p)} · {p.ownerName}
                  </span>
                </span>
                {where && <span className={`token-where${here ? ' here' : ''}`}>{where}</span>}
              </li>
            );
          })}
      </ul>
    </>
  );
}

/** Everything else: the library's creatures, searched and filtered; the full library has its own page. */
function NpcList({
  hidden,
  onHidden,
  onDrag,
  monsterArt,
  campaignId,
}: {
  hidden: boolean;
  onHidden(on: boolean): void;
  onDrag(e: LibraryEntry | null): void;
  monsterArt: Record<string, string>;
  campaignId: number;
}) {
  const [query, setQuery] = useState<LibraryQuery>(ANY);
  const found = useMemo(() => searchLibrary(query), [query]);
  return (
    <>
      <LibraryFilters query={query} onQuery={setQuery} compact />
      <div className="token-bar">
        <label>
          <input type="checkbox" checked={hidden} onChange={(e) => onHidden(e.currentTarget.checked)} /> place hidden
        </label>
        <span className="muted">
          {found.length === LIBRARY.length ? `${found.length}` : `${found.length} of ${LIBRARY.length}`} ·{' '}
          <a href={`#/campaign/${campaignId}/tokens`} target="_blank" rel="noreferrer" title="Browse the whole library and manage pictures, in a new tab">
            Token library ↗
          </a>
        </span>
      </div>
      {!found.length && <p className="muted">No match.</p>}
      <ul className="rows">
        {found.map((t) => (
          <li
            key={t.key}
            className="token-item"
            draggable
            aria-label={t.name}
            onDragStart={(ev) => {
              ev.dataTransfer.setData(TOKEN_DRAG, t.key);
              ev.dataTransfer.effectAllowed = 'copy';
              onDrag(t);
            }}
            onDragEnd={() => onDrag(null)}
          >
            {artFor(t, monsterArt) ? (
              <img className="token-thumb" src={artUrl(artFor(t, monsterArt)!, campaignId)} alt="" draggable={false} loading="lazy" />
            ) : (
              <span className="token-thumb plain">{t.name.slice(0, 2)}</span>
            )}
            <span className="token-text">
              <span className="row-name">{t.name}</span>
              <span className="row-sub">{t.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
