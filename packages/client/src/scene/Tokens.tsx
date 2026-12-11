/*
 * The GM's token browser: searches the library (what ships in the code) and
 * hands a token to the map by dragging it there.
 */

import { useMemo, useState } from 'react';
import { searchLibrary, type LibraryEntry } from '../library';

/** The drag's data type, so the map accepts only tokens from here. */
export const TOKEN_DRAG = 'application/x-graywatch-token';

export function Tokens({
  hidden,
  onHidden,
  onDrag,
}: {
  /** Tokens dropped now are placed hidden. */
  hidden: boolean;
  onHidden(on: boolean): void;
  /** The entry being dragged, or null when the drag ends. */
  onDrag(e: LibraryEntry | null): void;
}) {
  const [q, setQ] = useState('');
  const found = useMemo(() => searchLibrary(q), [q]);
  return (
    <div className="tokens">
      <input
        className="token-search"
        type="search"
        placeholder="Search tokens…"
        aria-label="Search tokens"
        value={q}
        onChange={(e) => setQ(e.currentTarget.value)}
      />
      <div className="token-bar">
        <label>
          <input type="checkbox" checked={hidden} onChange={(e) => onHidden(e.currentTarget.checked)} /> place hidden
        </label>
        <span className="muted">Drag a token onto the map.</span>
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
            {t.art ? (
              <img className="token-thumb" src={`/art/${t.art.slice(8)}`} alt="" draggable={false} />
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
    </div>
  );
}
