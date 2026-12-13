/*
 * Maps in the library: the viewer's own (made by adding a picture, a map
 * file or a blank floor to a campaign), edited on the map page, and the
 * maps other GMs share. A map is opened in a campaign from its "Add a map".
 */

import { useEffect, useState } from 'react';
import { api, storedMapPicture, type StoredMapEntry } from '../api';

function MapCard({ m }: { m: StoredMapEntry }) {
  const pic = storedMapPicture(m);
  return (
    <a className="map-card" href={`#/map/${m.accountId}/${m.mapId}`}>
      <span className="map-thumb">{pic ? <img src={pic} alt="" /> : <span>no picture</span>}</span>
      <b>{m.name}</b>
      <span className="muted small">
        {m.widthFt / 5} × {m.heightFt / 5} squares · {m.mine ? (m.shared ? 'shared' : 'private') : `shared by ${m.owner}`}
      </span>
    </a>
  );
}

export function MapsPage() {
  const [maps, setMaps] = useState<{ mine: StoredMapEntry[]; shared: StoredMapEntry[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ mine: StoredMapEntry[]; shared: StoredMapEntry[] }>('GET', '/maps').then(setMaps, (err) => setError((err as Error).message));
  }, []);
  if (error) return <p className="error">{error}</p>;
  if (!maps) return <p className="loading">Loading…</p>;
  return (
    <div className="page maps-page">
      <h1>Maps</h1>
      <section className="card">
        <h2>Your maps</h2>
        <p className="muted small">
          Each map you add to a campaign is kept here. Open one to edit its walls, doors, heights and lights, or to share it with other GMs. A new scene on a
          map starts from it as it stands; scenes already open keep their own copy.
        </p>
        {maps.mine.length ? (
          <div className="map-grid">
            {maps.mine.map((m) => (
              <MapCard key={m.mapId} m={m} />
            ))}
          </div>
        ) : (
          <p className="muted">No maps yet: add one to a campaign with “Add a map…”.</p>
        )}
      </section>
      <section className="card">
        <h2>Shared by other GMs</h2>
        {maps.shared.length ? (
          <div className="map-grid">
            {maps.shared.map((m) => (
              <MapCard key={`${m.accountId}.${m.mapId}`} m={m} />
            ))}
          </div>
        ) : (
          <p className="muted">None yet.</p>
        )}
      </section>
    </div>
  );
}
