/*
 * The monster library (#/monsters): every stat block Graywatch has, with the
 * same search and filters as a campaign's token library, for a GM reading up
 * outside any one campaign. Pictures are the built-in ones; a campaign's own
 * are chosen on its token library page.
 */

import { useMemo, useState } from 'react';
import { artUrl } from './art';
import { ANY, LIBRARY, searchLibrary, type LibraryQuery } from './library';
import { LibraryFilters } from './tokens/LibraryFilters';
import { StatBlock } from './tokens/StatBlock';

const title = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const src = (art: string) => artUrl(art, null);

export function MonsterLibraryPage() {
  const [query, setQuery] = useState<LibraryQuery>(ANY);
  const [chosen, setChosen] = useState<string | null>(null);
  const found = useMemo(() => searchLibrary(query), [query]);
  const entry = LIBRARY.find((e) => e.key === chosen) ?? null;
  return (
    <div className="page wide token-library monster-library">
      <h1>Monsters</h1>
      <div className="library-body">
        <section className="library-main">
          <LibraryFilters query={query} onQuery={setQuery} />
          <p className="muted small">
            {found.length === LIBRARY.length ? `${found.length} monsters` : `${found.length} of ${LIBRARY.length} monsters`}
            {query !== ANY && (
              <>
                {' · '}
                <button className="linklike" onClick={() => setQuery(ANY)}>
                  clear filters
                </button>
              </>
            )}
          </p>
          {!found.length && <p className="muted">Nothing matches.</p>}
          <ul className="library-grid">
            {found.map((e) => (
              <li key={e.key}>
                <button className={`library-card${chosen === e.key ? ' on' : ''}`} onClick={() => setChosen(chosen === e.key ? null : e.key)}>
                  {e.art ? <img src={src(e.art)} alt="" loading="lazy" /> : <span className="library-plain">{e.name.slice(0, 2)}</span>}
                  <b>{e.name}</b>
                  <span className="small muted">
                    CR {e.def.cr} · {title(e.def.size)} {e.family}
                  </span>
                  <span className="small muted">
                    AC {e.def.ac} · {e.def.hp} HP
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        {entry && (
          <aside className="library-detail" aria-label={entry.name}>
            <div className="card monster-detail">
              <button className="close" aria-label="Close" onClick={() => setChosen(null)}>
                ×
              </button>
              <StatBlock entry={entry} art={entry.art} src={src} />
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
