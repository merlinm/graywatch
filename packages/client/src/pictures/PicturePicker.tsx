/*
 * Choosing a picture to place on a map, in the GM HUD and the map editor:
 * the account's own (marked) and Graywatch's in one grid, by kind and name.
 * Upload… adds one to the library, with how it is placed.
 */

import { isCloudArt } from '../scene/GroundArt';
import { useEffect, useMemo, useState } from 'react';
import { PictureDialog } from './PictureDialog';
import {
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

type Kind = PictureCategory | 'all' | 'mine';

/** Picks a picture to place; `armed` is the art waiting to be placed, picked again to stop. */
export function PicturePicker({ armed, onPick }: { armed: string | null; onPick(p: Placeable | null): void }) {
  const [kind, setKind] = useState<Kind>('all');
  const [query, setQuery] = useState('');
  const [props, setProps] = useState<Prop[]>([]);
  const [own, setOwn] = useState<OwnPicture[]>([]);
  const [uploading, setUploading] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => void loadProps().then(setProps), []);
  const reloadOwn = () =>
    loadOwn().then(
      (r) => (setOwn(r.pictures), r.pictures),
      (e) => (setErr((e as Error).message), [] as OwnPicture[]),
    );
  useEffect(() => void reloadOwn(), []);

  /* The GM's own first, marked, then Graywatch's. */
  const shown = useMemo(() => {
    const category = kind === 'mine' ? 'all' : kind;
    const mine = own
      .filter((p) => matches(p, category, query))
      .map((p) => ({ key: p.art, art: p.art, name: p.name || 'Unnamed', mine: true, tile: p.place?.tile, get: () => placeOwn(p) }));
    if (kind === 'mine') return mine;
    return [
      ...mine,
      ...props
        .filter((p) => matches(p, category, query))
        .map((p) => ({ key: p.file, art: propArt(p), name: p.name, mine: false, tile: p.tile, get: () => Promise.resolve(placeProp(p)) })),
    ];
  }, [kind, props, own, query]);

  const upload = async () => {
    const [file] = await pickImages(false);
    if (file) setUploading(file);
  };
  const uploaded = async (art?: string | null) => {
    setUploading(null);
    if (!art) return;
    setErr(null);
    /* Ready to place at once. */
    const one = (await reloadOwn()).find((p) => p.art === art);
    if (one) onPick(await placeOwn(one));
  };

  return (
    <div className="picture-picker">
      <div className="picture-filter">
        <select value={kind} aria-label="Kind" onChange={(e) => setKind(e.target.value as Kind)}>
          <option value="all">All kinds</option>
          <option value="mine">Mine</option>
          {PICTURE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_NAMES[c]}
            </option>
          ))}
        </select>
        <input type="search" placeholder="Search" aria-label="Search pictures" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="picture-add primary" title="Add a picture of your own to your library" onClick={() => void upload()}>
          Upload…
        </button>
      </div>
      {err && <p className="error small">{err}</p>}
      <div className="picture-grid" aria-label="Pictures to place">
        {shown.map((p) => (
          <button
            key={p.key}
            className={armed === p.art ? 'on' : ''}
            title={
              p.tile
                ? armed === p.art
                  ? `${p.name}: drag on the map to cover an area with it (click here to stop)`
                  : `${p.name}, ${isCloudArt(p.art) ? 'a drifting cloud' : `repeating every ${p.tile} ft`}: click it, then drag on the map to cover an area`
                : armed === p.art
                  ? `${p.name}: click the map to place it (click here to stop)`
                  : `${p.name}: drag it onto the map, or click it, then the map`
            }
            draggable
            onDragStart={(e) => dragPicture(e.dataTransfer, p.get())}
            onClick={() => (armed === p.art ? onPick(null) : void p.get().then(onPick))}
          >
            {p.mine && <span className="picture-mine">Mine</span>}
            {p.tile && !isCloudArt(p.art) ? <span className="picture-tile">{p.tile} ft</span> : null}
            <img src={pictureSrc(p.art, true)} alt="" draggable={false} loading="lazy" />
            <span>{p.name}</span>
          </button>
        ))}
        {!shown.length && <p className="muted small">{kind === 'mine' && !own.length ? 'No pictures of your own yet: Upload… adds one.' : 'None match.'}</p>}
      </div>
      {uploading && (
        <PictureDialog
          open={{ kind: 'upload', file: uploading, category: kind === 'all' || kind === 'mine' ? 'other' : kind }}
          onClose={(art) => void uploaded(art)}
        />
      )}
    </div>
  );
}
