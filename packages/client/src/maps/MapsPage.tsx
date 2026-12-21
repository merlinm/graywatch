/*
 * Maps in the library, everyone's, open to every player: the viewer's own
 * (made here or by adding a map to a campaign), edited on the map page;
 * everyone else's, to look at; and the built-in maps. A map is opened in a
 * campaign from its "Add a map".
 */

import { useEffect, useState } from 'react';
import { api, storedMapPicture, type LibraryMap, type StoredMapEntry } from '../api';
import { artUrl, pickImage, thumbUrl, upload } from '../art';
import { MapIntake } from '../campaign/MapIntake';
import {
  gridCrop,
  MAP_FILE_ACCEPT,
  mapNameOf,
  mapPictureOf,
  imageSize,
  pickFile,
  readMapFileData,
  squaresOf,
  withOwnImages,
  type MapFileData,
} from './mapFiles';

const MAX_SQUARES = 80;
const open = (m: { accountId: number; mapId: number }) => (location.hash = `#/map/${m.accountId}/${m.mapId}`);

/*
 * A new map, apart from any campaign: from a picture (scaled and cropped
 * to its grid), a map file, or blank floor. It opens on its map page.
 */
function NewMap({ onError }: { onError: (m: string | null) => void }) {
  const [mode, setMode] = useState<
    null | { kind: 'picture'; file: File } | { kind: 'blank' } | { kind: 'filePicture'; data: MapFileData; made: StoredMapEntry }
  >(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [across, setAcross] = useState(16);
  const [down, setDown] = useState(10);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    onError(null);
    try {
      await f();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const fromFile = () =>
    run(async () => {
      const f = await pickFile(MAP_FILE_ACCEPT);
      if (!f) return;
      const data = await withOwnImages(await readMapFileData(f));
      const pic = data.picture;
      const made = await api<StoredMapEntry>('POST', '/maps', {
        name: String(data.name ?? '').trim() || mapNameOf(f.name),
        mapFile: { ...data, picture: pic && 'builtin' in pic ? pic : null },
      });
      if (pic && 'data' in pic) await upload(`/maps/${made.accountId}/${made.mapId}/picture`, await mapPictureOf(pic));
      /* A file drawn over a picture (the authoring form's grid) asks for that picture, to cut it to the grid. */
      if (!pic && data.grid) setMode({ kind: 'filePicture', data, made });
      else open(made);
    });
  const filePicture = (data: MapFileData, made: StoredMapEntry) =>
    run(async () => {
      const f = await pickImage();
      if (!f) return;
      const [w, h] = await imageSize(f);
      await upload(`/maps/${made.accountId}/${made.mapId}/picture${gridCrop(data, w, h)}`, f);
      open(made);
    });

  if (mode?.kind === 'picture')
    return (
      <MapIntake
        file={mode.file}
        save={async (m) => {
          const made = await api<StoredMapEntry>('POST', '/maps', { name: m.name, widthFt: m.widthFt, heightFt: m.heightFt });
          await upload(`/maps/${made.accountId}/${made.mapId}/picture${m.crop}`, mode.file);
          open(made);
        }}
        onCancel={() => setMode(null)}
      />
    );
  return (
    <div className="new-map">
      <div className="new-map-choices">
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const f = await pickImage();
              if (f) setMode({ kind: 'picture', file: f });
            })
          }
        >
          From a picture…
        </button>
        <button disabled={busy} onClick={() => void fromFile()}>
          From a map file…
        </button>
        <button disabled={busy} className={mode?.kind === 'blank' ? 'on' : ''} onClick={() => setMode({ kind: 'blank' })}>
          Blank floor
        </button>
        <a className="small" href="/map-format.html" target="_blank" rel="noopener">
          The map file format
        </a>
      </div>
      {mode?.kind === 'filePicture' && (
        <p>
          “{mode.made.name}” is drawn over a picture ({squaresOf(mode.data).join(' × ')} squares).{' '}
          <button disabled={busy} onClick={() => void filePicture(mode.data, mode.made)}>
            Add its picture…
          </button>{' '}
          <button className="link" onClick={() => open(mode.made)}>
            Without a picture
          </button>
        </p>
      )}
      {mode?.kind === 'blank' && (
        <form
          className="new-map-blank"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              open(await api<StoredMapEntry>('POST', '/maps', { name: name.trim(), widthFt: across * 5, heightFt: down * 5 }));
            });
          }}
        >
          <label>
            Name
            <input value={name} maxLength={80} required onChange={(e) => setName(e.currentTarget.value)} />
          </label>
          <label>
            Squares across
            <input
              type="number"
              min={1}
              max={MAX_SQUARES}
              value={across}
              onChange={(e) => setAcross(Math.max(1, Math.min(MAX_SQUARES, Number(e.currentTarget.value) || 1)))}
            />
          </label>
          <label>
            Down
            <input
              type="number"
              min={1}
              max={MAX_SQUARES}
              value={down}
              onChange={(e) => setDown(Math.max(1, Math.min(MAX_SQUARES, Number(e.currentTarget.value) || 1)))}
            />
          </label>
          <button disabled={busy || !name.trim()}>Make it</button>
        </form>
      )}
    </div>
  );
}

/** Downloads a map as a map file (walls, doors, heights, lights, labels, pictures and its picture), to keep, edit or add elsewhere. */
function MapDownload({ href, name }: { href: string; name: string }) {
  return (
    <a className="map-download" href={href} download title={`Download “${name}” as a map file`} aria-label={`Download ${name}`}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path d="M8 2v8M4.5 6.8 8 10.3l3.5-3.5M3 13.5h10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </a>
  );
}

function MapCard({ m }: { m: StoredMapEntry }) {
  const pic = storedMapPicture(m);
  return (
    <div className="map-card">
      <a className="map-open" href={`#/map/${m.accountId}/${m.mapId}`}>
        <span className="map-thumb">{pic ? <img src={thumbUrl(pic)} alt="" /> : <span>no picture</span>}</span>
        <b>{m.name}</b>
        <span className="muted small">
          {m.widthFt / 5} × {m.heightFt / 5} squares · {m.mine ? 'yours' : `by ${m.owner}`}
          {m.campaigns > 0 && ` · in ${m.campaigns === 1 ? 'a campaign' : `${m.campaigns} campaigns`}`}
        </span>
      </a>
      <MapDownload href={`/api/maps/${m.accountId}/${m.mapId}/file`} name={m.name} />
    </div>
  );
}

/* A built-in map: ready to play, added to a campaign from its "Add a map". */
function BuiltinCard({ m }: { m: LibraryMap }) {
  return (
    <div className="map-card" title={m.about}>
      <span className="map-thumb">
        <img src={thumbUrl(artUrl(m.picture, null))} alt="" loading="lazy" decoding="async" />
      </span>
      <b>{m.name}</b>
      <span className="muted small">
        {m.widthFt / 5} × {m.heightFt / 5} squares · built in
      </span>
      <MapDownload href={`/api/maps/library/${m.id}/file`} name={m.name} />
    </div>
  );
}

export function MapsPage() {
  const [maps, setMaps] = useState<{ mine: StoredMapEntry[]; others: StoredMapEntry[] } | null>(null);
  const [builtin, setBuiltin] = useState<LibraryMap[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const fail = (err: unknown) => setError((err as Error).message);
    api<{ mine: StoredMapEntry[]; others: StoredMapEntry[] }>('GET', '/maps').then(setMaps, fail);
    api<{ maps: LibraryMap[] }>('GET', '/maps/library').then((r) => setBuiltin(r.maps), fail);
  }, []);
  if (!maps) return error ? <p className="error">{error}</p> : <p className="loading">Loading…</p>;
  return (
    <div className="page maps-page">
      <h1>Maps</h1>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <h2>Your maps</h2>
        <NewMap onError={setError} />
        <p className="muted small">
          Make maps here, or add them to a campaign with “Add a map…”: both are kept here, and everyone can see them and open scenes on them. Open one to edit
          its walls, doors, heights, lights, labels and signs, and pictures laid on it. A new scene on a map starts from it as it stands; scenes already open
          keep their own copy.
        </p>
        {maps.mine.length ? (
          <div className="map-grid">
            {maps.mine.map((m) => (
              <MapCard key={m.mapId} m={m} />
            ))}
          </div>
        ) : (
          <p className="muted">No maps yet.</p>
        )}
      </section>
      <section className="card">
        <h2>Everyone else’s maps</h2>
        {maps.others.length ? (
          <div className="map-grid">
            {maps.others.map((m) => (
              <MapCard key={`${m.accountId}.${m.mapId}`} m={m} />
            ))}
          </div>
        ) : (
          <p className="muted">None yet.</p>
        )}
      </section>
      <section className="card">
        <h2>Built-in maps</h2>
        {builtin === null ? (
          <p className="muted">Loading…</p>
        ) : (
          <div className="map-grid">
            {builtin.map((m) => (
              <BuiltinCard key={m.id} m={m} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
