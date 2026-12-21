/*
 * Choosing a picture to place on a map, in the GM HUD and the map editor:
 * Graywatch's own or the account's library, by category and name. Adding
 * pictures here puts them in the library.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  addOwn,
  CATEGORY_NAMES,
  dragPicture,
  loadOwn,
  loadProps,
  matches,
  PICTURE_CATEGORIES,
  pickImages,
  pictureSrc,
  placeOwn,
  placeProp,
  propArt,
  type OwnPicture,
  type PictureCategory,
  type Placeable,
  type Prop,
} from './pictures';

type Source = 'graywatch' | 'mine';

/** Picks a picture to place; `armed` is the art waiting to be placed, picked again to stop. */
export function PicturePicker({ armed, onPick }: { armed: string | null; onPick(p: Placeable | null): void }) {
  const [source, setSource] = useState<Source>('graywatch');
  const [category, setCategory] = useState<PictureCategory | 'all'>('all');
  const [query, setQuery] = useState('');
  const [props, setProps] = useState<Prop[]>([]);
  const [own, setOwn] = useState<OwnPicture[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => void loadProps().then(setProps), []);
  const reloadOwn = () =>
    loadOwn().then(
      (r) => setOwn(r.pictures),
      (e) => setErr((e as Error).message),
    );
  useEffect(() => {
    if (source === 'mine' && !own) void reloadOwn();
  }, [source]);

  const shown = useMemo(
    () =>
      source === 'graywatch'
        ? props
            .filter((p) => matches(p, category, query))
            .map((p) => ({ key: p.file, art: propArt(p), name: p.name, get: () => Promise.resolve(placeProp(p)) }))
        : (own ?? []).filter((p) => matches(p, category, query)).map((p) => ({ key: p.art, art: p.art, name: p.name || 'Unnamed', get: () => placeOwn(p) })),
    [source, props, own, category, query],
  );

  const add = async () => {
    const files = await pickImages();
    if (!files.length) return;
    setBusy(true);
    setErr(null);
    try {
      const arts = await addOwn(files, category === 'all' ? 'other' : category);
      const r = await loadOwn();
      setOwn(r.pictures);
      setSource('mine');
      /* One picture: ready to place at once. */
      const one = arts.length === 1 ? r.pictures.find((p) => p.art === arts[0]) : undefined;
      if (one) onPick(await placeOwn(one));
    } catch (e) {
      setErr((e as Error).message);
      void reloadOwn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="picture-picker">
      <div className="picture-sources" role="tablist">
        {(['graywatch', 'mine'] as const).map((s) => (
          <button key={s} role="tab" aria-selected={source === s} className={source === s ? 'on' : ''} onClick={() => setSource(s)}>
            {s === 'graywatch' ? 'Graywatch' : 'Mine'}
          </button>
        ))}
        <button className="picture-add" disabled={busy} title="Add pictures of your own to your library" onClick={() => void add()}>
          {busy ? 'Sending…' : 'Add…'}
        </button>
      </div>
      <div className="picture-filter">
        <select value={category} aria-label="Category" onChange={(e) => setCategory(e.target.value as PictureCategory | 'all')}>
          <option value="all">All kinds</option>
          {PICTURE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_NAMES[c]}
            </option>
          ))}
        </select>
        <input type="search" placeholder="Search" aria-label="Search pictures" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {err && <p className="error small">{err}</p>}
      <div className="picture-grid" aria-label="Pictures to place">
        {shown.map((p) => (
          <button
            key={p.key}
            className={armed === p.art ? 'on' : ''}
            title={armed === p.art ? `${p.name}: click the map to place it (click here to stop)` : `${p.name}: drag it onto the map, or click it, then the map`}
            draggable
            onDragStart={(e) => dragPicture(e.dataTransfer, p.get())}
            onClick={() => (armed === p.art ? onPick(null) : void p.get().then(onPick))}
          >
            <img src={pictureSrc(p.art, true)} alt="" draggable={false} loading="lazy" />
            <span>{p.name}</span>
          </button>
        ))}
        {!shown.length && (
          <p className="muted small">
            {source === 'mine' && own && !own.length ? 'No pictures of your own yet: Add… puts some in your library.' : 'None match.'}
          </p>
        )}
      </div>
    </div>
  );
}
