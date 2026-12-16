/*
 * The token library page (#/campaign/N/tokens): everyone in the campaign
 * browses every monster the library has, with search and filters, reads its
 * stat block and sees the picture it is placed with in this campaign: the
 * built-in one, or one of the campaign's own. The GM picks that picture; the
 * Pictures tab holds them, and the GM uploads them here (several at once, or
 * dropped onto the page).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type CampaignView } from '../api';
import { artUrl, tokenFile, upload } from '../art';
import { ANY, artFor, LIBRARY, searchLibrary, type LibraryEntry, type LibraryQuery } from '../library';
import { LibraryFilters } from './LibraryFilters';
import { StatBlock } from './StatBlock';

interface Picture {
  art: string;
  kind: 'token' | 'map';
  created: string;
}

const title = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';

export function TokenLibraryPage({ campaignId }: { campaignId: number }) {
  const [view, setView] = useState<CampaignView | null>(null);
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'monsters' | 'pictures'>('monsters');
  const [query, setQuery] = useState<LibraryQuery>(ANY);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [v, p] = await Promise.all([
        api<CampaignView>('GET', `/campaigns/${campaignId}`),
        api<{ pictures: Picture[] }>('GET', `/campaigns/${campaignId}/assets`),
      ]);
      setView(v);
      setPictures(p.pictures);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [campaignId]);
  useEffect(() => void load(), [load]);

  const found = useMemo(() => searchLibrary(query), [query]);
  const entry = chosen ? (LIBRARY.find((e) => e.key === chosen) ?? null) : null;

  /** Uploads token pictures, one after another; returns the new ids. */
  const uploadAll = async (files: File[]): Promise<string[]> => {
    setBusy(true);
    const added: string[] = [];
    try {
      for (const f of files) added.push((await upload<{ art: string }>(`/campaigns/${campaignId}/assets`, await tokenFile(f))).art);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      await load();
    }
    return added;
  };

  const setArt = async (e: LibraryEntry, art: string | null) => {
    try {
      await api('PUT', `/campaigns/${campaignId}/monster-art`, { sourceRef: e.key, art });
      setError(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!view) return <p className={`page ${error ? 'error' : ''}`}>{error ?? 'Loading…'}</p>;
  const gm = view.role === 'gm';

  const tokens = pictures.filter((p) => p.kind === 'token');
  const maps = pictures.filter((p) => p.kind === 'map');
  const usedBy = (art: string) => LIBRARY.filter((e) => view.monsterArt[e.key] === art).map((e) => e.name);
  const src = (art: string) => artUrl(art, campaignId);

  return (
    <div
      className="page wide token-library"
      onDragOver={(ev) => {
        if (gm && ev.dataTransfer.types.includes('Files')) ev.preventDefault();
      }}
      onDrop={(ev) => {
        if (!gm || !ev.dataTransfer.files.length) return;
        ev.preventDefault();
        setTab('pictures');
        void uploadAll([...ev.dataTransfer.files]);
      }}
    >
      <div className="editor-head">
        <h1>Token library</h1>
        <a className="button" href={`#/campaign/${campaignId}`}>
          Back to {view.name}
        </a>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="library-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'monsters'} className={tab === 'monsters' ? 'on' : ''} onClick={() => setTab('monsters')}>
          Monsters <span className="count">{LIBRARY.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'pictures'} className={tab === 'pictures' ? 'on' : ''} onClick={() => setTab('pictures')}>
          Pictures <span className="count">{tokens.length}</span>
        </button>
      </div>

      {tab === 'monsters' ? (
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
              {found.map((e) => {
                const art = artFor(e, view.monsterArt);
                return (
                  <li key={e.key}>
                    <button className={`library-card${chosen === e.key ? ' on' : ''}`} onClick={() => setChosen(chosen === e.key ? null : e.key)}>
                      {art ? <img src={src(art)} alt="" loading="lazy" /> : <span className="library-plain">{e.name.slice(0, 2)}</span>}
                      <b>{e.name}</b>
                      <span className="small muted">
                        CR {e.def.cr} · {title(e.def.size)} {e.family}
                      </span>
                      <span className="small muted">
                        AC {e.def.ac} · {e.def.hp} HP
                      </span>
                      {view.monsterArt[e.key] && <span className="library-own">your picture</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          {entry && (
            <aside className="library-detail" aria-label={entry.name}>
              <MonsterDetail
                entry={entry}
                art={artFor(entry, view.monsterArt)}
                own={view.monsterArt[entry.key] ?? null}
                tokens={tokens}
                src={src}
                busy={busy}
                gm={gm}
                onArt={(art) => void setArt(entry, art)}
                onUpload={async (files) => {
                  const [first] = await uploadAll(files);
                  if (first) await setArt(entry, first);
                }}
                onClose={() => setChosen(null)}
              />
            </aside>
          )}
        </div>
      ) : (
        <section className="library-pictures">
          {gm && (
            <label className={`dropzone${busy ? ' busy' : ''}`}>
              <input
                type="file"
                accept={ACCEPT}
                multiple
                onChange={(ev) => {
                  const files = [...(ev.currentTarget.files ?? [])];
                  ev.currentTarget.value = '';
                  if (files.length) void uploadAll(files);
                }}
              />
              <b>{busy ? 'Uploading…' : 'Add token pictures'}</b>
              <span className="small muted">
                Choose files or drop them anywhere on this page. PNG, JPEG, WebP, GIF or SVG; each becomes a 256 px round-ready token.
              </span>
            </label>
          )}
          {!tokens.length && <p className="muted">No token pictures yet.</p>}
          <ul className="picture-grid">
            {tokens.map((p) => {
              const users = usedBy(p.art);
              return (
                <li key={p.art}>
                  <img src={src(p.art)} alt="" loading="lazy" />
                  <span className="small muted">{users.length ? `For ${users.join(', ')}` : 'Not given to a monster'}</span>
                </li>
              );
            })}
          </ul>
          {maps.length > 0 && (
            <>
              <h3>Map pictures</h3>
              <p className="muted small">Added with the campaign’s maps; listed here for reference.</p>
              <ul className="picture-grid maps">
                {maps.map((p) => (
                  <li key={p.art}>
                    <img src={src(p.art)} alt="" loading="lazy" />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function MonsterDetail({
  entry,
  art,
  own,
  tokens,
  src,
  busy,
  gm,
  onArt,
  onUpload,
  onClose,
}: {
  entry: LibraryEntry;
  art: string | null;
  own: string | null;
  tokens: Picture[];
  src(art: string): string;
  busy: boolean;
  /** The GM picks the picture; everyone else sees it. */
  gm: boolean;
  onArt(art: string | null): void;
  onUpload(files: File[]): Promise<void>;
  onClose(): void;
}) {
  const d = entry.def;
  return (
    <div className="card monster-detail">
      <button className="close" aria-label="Close" onClick={onClose}>
        ×
      </button>
      <StatBlock entry={entry} art={art} src={src} />

      {gm && (
        <>
          <h4>Picture in this campaign</h4>
          <p className="small muted">Placing a {entry.name} from the library uses this picture. Tokens already on a map keep theirs.</p>
          <ul className="picture-pick">
            {entry.art && (
              <li>
                <button className={!own ? 'on' : ''} title="The built-in picture" onClick={() => onArt(null)}>
                  <img src={src(entry.art)} alt="" />
                </button>
                <span className="small">Built-in</span>
              </li>
            )}
            {tokens.map((p) => (
              <li key={p.art}>
                <button className={own === p.art ? 'on' : ''} title="One of the campaign’s pictures" onClick={() => onArt(p.art)}>
                  <img src={src(p.art)} alt="" loading="lazy" />
                </button>
              </li>
            ))}
            <li>
              <label className={`picture-upload${busy ? ' busy' : ''}`} title="Upload a picture and use it">
                <input
                  type="file"
                  accept={ACCEPT}
                  onChange={(ev) => {
                    const files = [...(ev.currentTarget.files ?? [])];
                    ev.currentTarget.value = '';
                    if (files.length) void onUpload(files);
                  }}
                />
                <span>{busy ? '…' : '+'}</span>
              </label>
              <span className="small">Upload</span>
            </li>
          </ul>
          {own && !entry.art && (
            <button className="linklike small" onClick={() => onArt(null)}>
              Use no picture
            </button>
          )}
        </>
      )}
    </div>
  );
}
