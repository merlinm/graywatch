/*
 * The library's Pictures page (#/pictures): your own pictures to place on
 * maps, to add, name, file under a category and remove; and Graywatch's,
 * to look through. Placing them happens on the map (the GM HUD's Map tab)
 * and in the map editor.
 */

import { useEffect, useState } from 'react';
import { api } from '../api';
import { ask } from '../dialog';
import {
  addOwn,
  CATEGORY_NAMES,
  loadOwn,
  loadProps,
  matches,
  PICTURE_CATEGORIES,
  pickImages,
  pictureSrc,
  propArt,
  type OwnPicture,
  type PictureCategory,
  type Prop,
} from './pictures';

function Filter({
  category,
  setCategory,
  query,
  setQuery,
}: {
  category: PictureCategory | 'all';
  setCategory(c: PictureCategory | 'all'): void;
  query: string;
  setQuery(q: string): void;
}) {
  return (
    <div className="picture-filter">
      <select value={category} aria-label="Category" onChange={(e) => setCategory(e.target.value as PictureCategory | 'all')}>
        <option value="all">All kinds</option>
        {PICTURE_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_NAMES[c]}
          </option>
        ))}
      </select>
      <input type="search" placeholder="Search by name" aria-label="Search pictures" value={query} onChange={(e) => setQuery(e.target.value)} />
    </div>
  );
}

function OwnCard({ p, onChanged, onError }: { p: OwnPicture; onChanged(): void; onError(m: string): void }) {
  const [name, setName] = useState(p.name);
  const [owner, n] = p.art.slice(1).split('.');
  const save = async (next: { name?: string; category?: PictureCategory }) => {
    try {
      await api('PATCH', `/images/${owner}/${n}`, { name: next.name ?? name, category: next.category ?? p.category });
      onChanged();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const remove = async () => {
    if (
      !(await ask({
        title: 'Remove picture',
        body: `Take “${p.name || 'this picture'}” out of your library? Maps and scenes that show it keep it.`,
        ok: 'Remove',
        danger: true,
      }))
    )
      return;
    try {
      await api('DELETE', `/images/${owner}/${n}`);
      onChanged();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  return (
    <div className="picture-card">
      <span className="picture-thumb">
        <img src={pictureSrc(p.art, true)} alt="" loading="lazy" decoding="async" />
      </span>
      <input
        aria-label="Name"
        placeholder="Name it"
        maxLength={60}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name !== p.name && void save({ name })}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <select aria-label="Category" value={p.category} onChange={(e) => void save({ category: e.target.value as PictureCategory })}>
        {PICTURE_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_NAMES[c]}
          </option>
        ))}
      </select>
      <span className="muted small">{p.svg ? 'SVG' : 'Picture'}</span>
      <button className="danger" onClick={() => void remove()}>
        Remove
      </button>
    </div>
  );
}

export function PicturesPage() {
  const [own, setOwn] = useState<{ pictures: OwnPicture[]; max: number } | null>(null);
  const [props, setProps] = useState<Prop[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<{ category: PictureCategory | 'all'; query: string }>({ category: 'all', query: '' });
  const [theirs, setTheirs] = useState<{ category: PictureCategory | 'all'; query: string }>({ category: 'all', query: '' });
  const reload = () => loadOwn().then(setOwn, (e) => setError((e as Error).message));
  useEffect(() => {
    void reload();
    void loadProps().then(setProps);
  }, []);
  const add = async () => {
    const files = await pickImages();
    if (!files.length) return;
    setBusy(true);
    setError(null);
    try {
      await addOwn(files, mine.category === 'all' ? 'other' : mine.category);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      void reload();
    }
  };
  if (!own) return error ? <p className="error">{error}</p> : <p className="loading">Loading…</p>;
  const shown = own.pictures.filter((p) => matches(p, mine.category, mine.query));
  return (
    <div className="page pictures-page">
      <h1>Pictures</h1>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <h2>
          Your pictures{' '}
          <span className="muted small">
            {own.pictures.length} of {own.max}
          </span>
        </h2>
        <p className="muted small">
          Pictures to lay on maps: a rug, a cart, a roof. Place them from the map's GM HUD (the Map tab) or in the map editor. PNG, JPEG, WebP or GIF are kept
          as WebP of at most 256 KB, 2048 px on their long side; an SVG is kept as it is, up to 512 KB, without anything in it that could run. Removing one here
          leaves it on the maps and scenes that show it.
        </p>
        <div className="picture-tools">
          <button className="primary" disabled={busy} onClick={() => void add()}>
            {busy ? 'Sending…' : 'Add pictures…'}
          </button>
          <Filter
            category={mine.category}
            setCategory={(category) => setMine({ ...mine, category })}
            query={mine.query}
            setQuery={(query) => setMine({ ...mine, query })}
          />
        </div>
        <div className="picture-cards">
          {shown.map((p) => (
            <OwnCard key={`${p.art}:${p.name}:${p.category}`} p={p} onChanged={() => void reload()} onError={setError} />
          ))}
          {!shown.length && <p className="muted">{own.pictures.length ? 'None match.' : 'None yet.'}</p>}
        </div>
      </section>
      <section className="card">
        <h2>Graywatch's pictures</h2>
        <p className="muted small">Drawn for Graywatch, free for anyone to use; on any map, from the same places.</p>
        <Filter
          category={theirs.category}
          setCategory={(category) => setTheirs({ ...theirs, category })}
          query={theirs.query}
          setQuery={(query) => setTheirs({ ...theirs, query })}
        />
        <div className="picture-cards">
          {props
            .filter((p) => matches(p, theirs.category, theirs.query))
            .map((p) => (
              <div key={p.file} className="picture-card">
                <span className="picture-thumb">
                  <img src={pictureSrc(propArt(p))} alt="" loading="lazy" decoding="async" />
                </span>
                <b>{p.name}</b>
                <span className="muted small">
                  {CATEGORY_NAMES[p.category]} · {p.w} × {p.h} ft{p.layer === 'over' ? ' · overhead' : ''}
                </span>
              </div>
            ))}
        </div>
      </section>
    </div>
  );
}
