/*
 * A campaign's page. Players see the maps, who is playing, and bring a
 * character. The GM also adds maps and their pictures, manages the invite
 * link, and approves characters and grants levels (milestone levelling).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CharacterIntent } from '@graywatch/engine';
import { ApiError, api, session, storedMapPicture, type CampaignView, type InvitePreview, type LibraryMap, type Me, type StoredMapEntry } from '../api';
import { artUrl, pickImage, thumbUrl, upload } from '../art';
import { nameOf } from '../home/Home';
import { MapIntake } from './MapIntake';
import { fileOf, gridCrop, imageSize, pickFile, readMapFileData, squaresOf, type MapFileData } from '../maps/mapFiles';

const MAX_SQUARES = 80;
const clampSquares = (n: number) => Math.max(1, Math.min(MAX_SQUARES, Math.round(n) || 1));

type Scene = CampaignView['scenes'][number];

/** The campaign's maps: open one; the GM adds maps and changes their pictures. */
function Maps({ me, view, reload, onError }: { me: Me; view: CampaignView; reload: () => Promise<void>; onError: (m: string | null) => void }) {
  const gm = view.role === 'gm';
  const campaignId = view.campaignId;
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [across, setAcross] = useState(16);
  const [down, setDown] = useState(10);
  /*
   * Where a new map starts: a picture of the GM's own (through intake), a
   * map file, a library map, or blank floor. The library is fetched when the
   * GM first opens "Add a map".
   */
  const [start, setStart] = useState<
    | { kind: 'picture'; file: File }
    | { kind: 'file'; data: MapFileData; fileName: string; picture?: File }
    | { kind: 'library'; map: LibraryMap }
    | { kind: 'stored'; map: StoredMapEntry }
    | { kind: 'blank' }
    | null
  >(null);
  const [library, setLibrary] = useState<LibraryMap[] | null>(null);
  /* Words to find a map by, in its name or description. */
  const [find, setFind] = useState('');
  const found = (...texts: (string | undefined)[]) => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = texts.join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  /* The name, the details and the Add button, brought into view once a map is chosen. */
  const actions = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (start) actions.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [start]);
  /* The GM's own maps and those others share, newest first. */
  const [stored, setStored] = useState<StoredMapEntry[]>([]);
  useEffect(() => {
    if (!adding || library) return;
    api<{ maps: LibraryMap[] }>('GET', '/maps/library').then(
      (r) => setLibrary(r.maps),
      () => setLibrary([]),
    );
    api<{ mine: StoredMapEntry[]; shared: StoredMapEntry[] }>('GET', '/maps').then(
      (r) => setStored([...r.mine, ...r.shared]),
      () => setStored([]),
    );
  }, [adding, library]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
      onError(null);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const done = async () => {
    setAdding(false);
    setStart(null);
    setName('');
    setAcross(16);
    setDown(10);
    onError(null);
    await reload();
  };
  const choosePicture = async () => {
    const f = await pickImage();
    if (f) setStart({ kind: 'picture', file: f });
  };
  const chooseMapFile = () =>
    run(async () => {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      const data = await readMapFileData(f);
      setStart({ kind: 'file', data, fileName: f.name });
      setName((String(data.name ?? '').trim() || f.name.replace(/(\.graywatch-map)?\.json$/i, '').replace(/[-_]+/g, ' ')).slice(0, 80));
    });
  /*
   * New material (a picture, a map file, a blank floor) becomes a map in the
   * GM's library first, and the scene opens on it: the scene shows the
   * map's picture rather than a copy of it.
   */
  const openOn = async (m: { accountId: number; mapId: number }, sceneName: string) => {
    const r = await session.submit(
      me.accountId,
      { campaignId, newScene: true },
      { type: 'scene.open', name: sceneName, map: { accountId: m.accountId, mapId: m.mapId } },
    );
    if (!r.ok) throw new Error(r.message);
  };
  const add = () =>
    run(async () => {
      if (start?.kind === 'library') {
        const r = await session.submit(me.accountId, { campaignId, newScene: true }, { type: 'scene.open', name: name.trim(), library: start.map.id });
        if (!r.ok) throw new Error(r.message);
      } else if (start?.kind === 'stored') await openOn(start.map, name.trim());
      else if (start?.kind === 'file') {
        /* The picture goes up on its own (the request would be too big with it); a built-in one is named in the file. */
        const pic = start.data.picture;
        const made = await api<StoredMapEntry>('POST', '/maps', {
          name: name.trim(),
          mapFile: { ...start.data, picture: pic && 'builtin' in pic ? pic : null },
        });
        if (pic && 'data' in pic) await upload(`/maps/${made.accountId}/${made.mapId}/picture`, fileOf(pic));
        else if (start.picture) {
          /* A picture given with the file: cut to the file's grid, so the squares line up; with no grid, stretched over the map. */
          const [w, h] = await imageSize(start.picture);
          await upload(`/maps/${made.accountId}/${made.mapId}/picture${gridCrop(start.data, w, h)}`, start.picture);
        }
        await openOn(made, name.trim());
      } else {
        const made = await api<StoredMapEntry>('POST', '/maps', { name: name.trim(), widthFt: clampSquares(across) * 5, heightFt: clampSquares(down) * 5 });
        await openOn(made, name.trim());
      }
      await done();
    });
  const changePicture = (s: Scene) =>
    run(async () => {
      const f = await pickImage();
      if (!f) return;
      const { art } = await upload<{ art: string }>(`/campaigns/${campaignId}/assets/map`, f);
      const r = await session.submit(me.accountId, { campaignId, sceneId: s.sceneId }, { type: 'scene.background', art });
      if (!r.ok) throw new Error(r.message);
      await reload();
    });
  const removePicture = (s: Scene) =>
    run(async () => {
      const r = await session.submit(me.accountId, { campaignId, sceneId: s.sceneId }, { type: 'scene.background', art: null });
      if (!r.ok) throw new Error(r.message);
      await reload();
    });
  /* Players see only the map they are on: the GM picks it. */
  const movePlayers = (s: Scene) =>
    run(async () => {
      await api('POST', `/campaigns/${campaignId}/current`, { sceneId: s.sceneId });
      await reload();
    });

  /* Open the campaign to the players (on the map they were last on, or the first) or close it. */
  const setOpen = (open: boolean) =>
    run(async () => {
      const sceneId = open ? (view.currentSceneId ?? view.scenes[0]?.sceneId ?? null) : null;
      await api('POST', `/campaigns/${campaignId}/open`, { open, sceneId });
      await reload();
    });

  /* A player does not choose a map: they enter the campaign, on the map the GM has put them on. */
  if (!gm) {
    const at = view.scenes.find((s) => s.sceneId === view.currentSceneId);
    return (
      <section className="card enter-campaign">
        <h3>Play</h3>
        {at ? (
          <>
            <a className="button primary" href={`#/scene/${campaignId}/${at.sceneId}`}>
              Enter the campaign
            </a>
            <p className="muted small">The GM chooses the map you play on.</p>
          </>
        ) : !view.open ? (
          <p className="muted">The campaign is closed: the GM has not opened it to players yet.</p>
        ) : (
          <p className="muted">The GM has no map ready yet.</p>
        )}
      </section>
    );
  }

  return (
    <section className="card">
      <h3>Maps</h3>
      <div className="open-row">
        <button
          className={`open-toggle ${view.open ? 'on' : ''}`}
          aria-pressed={view.open}
          disabled={busy || (!view.open && view.scenes.length === 0)}
          title={
            view.open
              ? 'Players can enter, on the map marked "Players here". Click to close the campaign to them.'
              : 'Players see no map. Click to open the campaign to them.'
          }
          onClick={() => setOpen(!view.open)}
        >
          {view.open ? 'Open to players' : 'Closed to players'}
        </button>
        <span className="muted small">
          {view.open
            ? 'Players can enter, on the map marked “Players here”.'
            : view.scenes.length
              ? 'Players cannot enter until you open the campaign.'
              : 'Add a map, then open the campaign to players.'}
        </span>
      </div>
      {view.scenes.length === 0 ? (
        <p className="muted">No maps yet. Add one below.</p>
      ) : (
        <ul className="plain map-list">
          {view.scenes.map((s) => (
            <li key={s.sceneId}>
              <a className="map-thumb" href={`#/scene/${campaignId}/${s.sceneId}`} aria-label={`Open ${s.name}`}>
                {s.background ? <img src={thumbUrl(artUrl(s.background, campaignId))} alt="" /> : <span>no picture</span>}
              </a>
              <div>
                <a href={`#/scene/${campaignId}/${s.sceneId}`}>
                  <b>{s.name}</b>
                </a>
                {s.sceneId === view.currentSceneId && <span className="tag players-tag">{view.open ? 'Players here' : 'Players start here'}</span>}
                <div className="muted small">
                  {s.widthFt / 5} × {s.heightFt / 5} squares · {s.mode === 'combat' ? 'in combat' : s.status}
                </div>
                {gm && (
                  <div className="row-actions">
                    <button disabled={busy} onClick={() => changePicture(s)}>
                      {s.background ? 'Change picture…' : 'Add picture…'}
                    </button>
                    {s.background && (
                      <button className="link" disabled={busy} onClick={() => removePicture(s)}>
                        Remove picture
                      </button>
                    )}
                    <a className="button" href={`/api/scenes/${campaignId}/${s.sceneId}/map-file`} download>
                      Download map
                    </a>
                    {s.background && (
                      <a className="link small" href={artUrl(s.background, campaignId)} download={`${s.name}.webp`}>
                        Download picture
                      </a>
                    )}
                    {s.sceneId !== view.currentSceneId && (
                      <button disabled={busy} title="Players see only the map they are on" onClick={() => movePlayers(s)}>
                        Move players here
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {gm &&
        (adding && start?.kind === 'picture' ? (
          <section className="add-map" aria-label="Add a map">
            <h4>Add a map</h4>
            <MapIntake
              file={start.file}
              save={async (m) => {
                const made = await api<StoredMapEntry>('POST', '/maps', { name: m.name, widthFt: m.widthFt, heightFt: m.heightFt });
                await upload(`/maps/${made.accountId}/${made.mapId}/picture${m.crop}`, start.file);
                await openOn(made, m.name);
                await done();
              }}
              onCancel={() => setStart(null)}
            />
          </section>
        ) : adding ? (
          <form
            className="add-map"
            aria-label="Add a map"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <h4>Add a map</h4>
            <input
              type="search"
              className="map-find"
              placeholder="Find a map by name…"
              aria-label="Find a map"
              value={find}
              onChange={(e) => setFind(e.currentTarget.value)}
            />
            <div className="map-library" role="radiogroup" aria-label="Start from">
              <button type="button" role="radio" aria-checked={false} className="map-choice" disabled={busy} onClick={() => void choosePicture()}>
                <span className="map-thumb">
                  <span>your picture</span>
                </span>
                <b>Your own picture…</b>
                <span className="muted small">Set its scale, crop it</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={start?.kind === 'file'}
                className="map-choice"
                disabled={busy}
                onClick={() => void chooseMapFile()}
              >
                <span className="map-thumb">
                  <span>{start?.kind === 'file' ? start.fileName : 'map file'}</span>
                </span>
                <b>Map file…</b>
                <span className="muted small">
                  From "Download map", or written to the{' '}
                  <a href="/map-format.html" target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                    map format
                  </a>
                </span>
              </button>
              {(library ?? [])
                .filter((m) => found(m.name, m.about))
                .map((m) => (
                  <button
                    type="button"
                    role="radio"
                    key={m.id}
                    aria-checked={start?.kind === 'library' && start.map.id === m.id}
                    className="map-choice"
                    title={m.about}
                    onClick={() => {
                      setStart({ kind: 'library', map: m });
                      setName(m.name);
                    }}
                  >
                    <span className="map-thumb">
                      <img src={thumbUrl(artUrl(m.picture, campaignId))} alt="" loading="lazy" decoding="async" />
                    </span>
                    <b>{m.name}</b>
                    <span className="muted small">
                      {m.widthFt / 5} × {m.heightFt / 5} squares
                    </span>
                  </button>
                ))}
              {stored
                .filter((m) => found(m.name, m.owner))
                .map((m) => (
                  <button
                    type="button"
                    role="radio"
                    key={`${m.accountId}.${m.mapId}`}
                    aria-checked={start?.kind === 'stored' && start.map.accountId === m.accountId && start.map.mapId === m.mapId}
                    className="map-choice"
                    onClick={() => {
                      setStart({ kind: 'stored', map: m });
                      setName(m.name);
                    }}
                  >
                    <span className="map-thumb">
                      {storedMapPicture(m) ? <img src={thumbUrl(storedMapPicture(m)!)} alt="" loading="lazy" decoding="async" /> : <span>no picture</span>}
                    </span>
                    <b>{m.name}</b>
                    <span className="muted small">
                      {m.widthFt / 5} × {m.heightFt / 5} squares · {m.mine ? 'yours' : `shared by ${m.owner}`}
                    </span>
                  </button>
                ))}
              <button
                type="button"
                role="radio"
                aria-checked={start?.kind === 'blank'}
                className="map-choice"
                onClick={() => {
                  setStart({ kind: 'blank' });
                  setName('');
                }}
              >
                <span className="map-thumb">
                  <span>no picture</span>
                </span>
                <b>Blank floor</b>
                <span className="muted small">Open floor, any size</span>
              </button>
            </div>
            {library === null && <p className="muted small">Loading the map library…</p>}
            {start && (
              <label>
                Name
                <input value={name} maxLength={80} required onChange={(e) => setName(e.currentTarget.value)} />
              </label>
            )}
            {start?.kind === 'library' && <p className="muted small">{start.map.about} It comes with its walls, doors and terrain; you place the monsters.</p>}
            {start?.kind === 'stored' && (
              <p className="muted small">
                A new scene on this map as it stands, with its heights and lights.{' '}
                {start.map.mine && <a href={`#/map/${start.map.accountId}/${start.map.mapId}`}>Edit the map</a>}
              </p>
            )}
            {start?.kind === 'file' &&
              (() => {
                const [c, r] = squaresOf(start.data);
                const pic = start.data.picture;
                const pps = Number(start.data.grid?.pixelsPerSquare);
                return (
                  <>
                    <p className="muted small">
                      {c} × {r} squares ({c * 5} × {r * 5} ft), with its walls and doors
                      {Array.isArray(start.data.rows) ? '' : ', heights and lights, as it was saved'}.
                    </p>
                    {!pic && (
                      <div className="row-actions">
                        <button type="button" disabled={busy} onClick={() => void pickImage().then((f) => f && setStart({ ...start, picture: f }))}>
                          {start.picture ? 'Change picture…' : 'Add its picture…'}
                        </button>
                        <span className="muted small">
                          {start.picture ? `${start.picture.name}: ` : ''}
                          {pps > 0
                            ? `lined up by the file's grid, ${pps} px a square from ${Number(start.data.grid?.originX) || 0}, ${Number(start.data.grid?.originY) || 0}.`
                            : 'the file has no grid, so the picture is stretched over the map.'}
                        </span>
                      </div>
                    )}
                  </>
                );
              })()}
            {start?.kind === 'blank' && (
              <div className="row-actions">
                <label>
                  Squares across
                  <input type="number" min={1} max={MAX_SQUARES} value={across} onChange={(e) => setAcross(Number(e.currentTarget.value))} />
                </label>
                <label>
                  down
                  <input type="number" min={1} max={MAX_SQUARES} value={down} onChange={(e) => setDown(Number(e.currentTarget.value))} />
                </label>
              </div>
            )}
            <div className="row-actions" ref={actions}>
              {start && (
                <button className="primary" type="submit" disabled={busy || !name.trim()}>
                  {busy ? 'Adding…' : 'Add map'}
                </button>
              )}
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => {
                  setAdding(false);
                  setStart(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button onClick={() => setAdding(true)}>Add a map…</button>
        ))}
    </section>
  );
}

export function CampaignPage({ me, campaignId, reloadMe }: { me: Me; campaignId: number; reloadMe: () => void }) {
  const [view, setView] = useState<CampaignView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bring, setBring] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await api<CampaignView>('GET', `/campaigns/${campaignId}`));
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? 'No such campaign, or you are not in it.' : (err as Error).message);
    }
  }, [campaignId]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (characterId: number, intent: CharacterIntent) => {
    setBusy(true);
    try {
      const r = await session.submit(me.accountId, { characterId }, intent);
      setError(r.ok ? null : r.message);
      await load();
      reloadMe();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const deleteCampaign = async () => {
    const typed = prompt(`This deletes “${view!.name}” for good, and cannot be undone. Type its name to delete it:`);
    if (typed === null) return;
    if (typed.trim() !== view!.name.trim()) return setError('The name did not match: nothing was deleted.');
    setBusy(true);
    try {
      const r = await session.submit(me.accountId, { campaignId, deleteCampaign: true }, { type: 'campaign.delete' });
      if (!r.ok) throw new Error(r.message);
      reloadMe();
      location.hash = '#/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const invite = async (on: boolean) => {
    setBusy(true);
    try {
      await api('POST', `/campaigns/${campaignId}/invite`, { on });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!view) return <p className={`page ${error ? 'error' : ''}`}>{error ?? 'Loading…'}</p>;
  const gm = view.role === 'gm';
  const link = view.inviteCode ? `${location.origin}${location.pathname}#/invite/${view.inviteCode}` : null;
  const mine = view.characters.filter((c) => c.ownerId === me.accountId);
  /* Finished characters of mine that are in no campaign. */
  const free = me.characters.filter((c) => c.status === 'active' && !c.joined);

  return (
    <div className="page wide">
      <div className="editor-head">
        <h1>{view.name}</h1>
        <span className="tag">{gm ? 'You are the GM' : 'Player'}</span>
        {gm && (
          <a className="button" href={`#/campaign/${view.campaignId}/tokens`}>
            Token library
          </a>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="home">
        <section>
          <Maps me={me} view={view} reload={load} onError={setError} />

          <section className="card">
            <h3>Characters</h3>
            {view.characters.length === 0 && <p className="muted">No characters yet.</p>}
            <ul className="plain char-list">
              {view.characters.map((c) => (
                <li key={c.characterId}>
                  <div>
                    <b>{c.name}</b>{' '}
                    <span className="muted">
                      level {c.level} {nameOf(c.race)} {nameOf(c.classId)} · {c.ownerName}
                    </span>
                    {c.status === 'pending' && <span className="tag warn">waiting for approval</span>}
                    {c.levelsGranted > 0 && <span className="tag">level {c.level + c.levelsGranted} granted</span>}
                  </div>
                  {c.warnings.length > 0 && (gm || c.ownerId === me.accountId) && (
                    <div className="warnings small">Outside the campaign's rules: {c.warnings.join('; ')}</div>
                  )}
                  <div className="row-actions">
                    {c.ownerId === me.accountId && <a href={`#/character/${c.characterId}`}>Open</a>}
                    {gm && c.status === 'pending' && (
                      <button className="primary" disabled={busy} onClick={() => act(c.characterId, { type: 'character.approve' })}>
                        Approve
                      </button>
                    )}
                    {gm && c.status === 'approved' && (
                      <button disabled={busy} onClick={() => act(c.characterId, { type: 'character.grantLevel' })}>
                        Grant a level
                      </button>
                    )}
                    {gm && (
                      <button className="link" disabled={busy} onClick={() => act(c.characterId, { type: 'character.detach', reason: 'removed by the GM' })}>
                        {c.status === 'pending' ? 'Turn away' : 'Remove'}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {!gm && mine.length === 0 && (
              <div className="bring">
                <h4>Bring a character</h4>
                {free.length > 0 ? (
                  <div className="row-actions">
                    <select aria-label="Character to bring" value={bring} onChange={(e) => setBring(e.target.value)}>
                      <option value="">Choose one of yours…</option>
                      {free.map((c) => (
                        <option key={c.characterId} value={c.characterId}>
                          {c.name}, level {c.level}
                        </option>
                      ))}
                    </select>
                    <button
                      className="primary"
                      disabled={!bring || busy}
                      onClick={() => act(Number(bring), { type: 'character.attach', campaignId: String(campaignId) })}
                    >
                      Ask to join
                    </button>
                  </div>
                ) : (
                  <p className="muted">You have no finished characters free to bring.</p>
                )}
                <p className="small">
                  Or <a href="#/">make a new one</a> on the home page, finish it, and bring it here.
                </p>
              </div>
            )}
          </section>
        </section>

        <section>
          {gm && (
            <section className="card">
              <h3>Invite players</h3>
              {link ? (
                <>
                  <p>Anyone signed in who opens this link joins as a player:</p>
                  <div className="row-actions">
                    <input className="invite-link" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
                    <button
                      onClick={async () => {
                        await navigator.clipboard?.writeText(link).catch(() => undefined);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      }}
                    >
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="row-actions">
                    <button disabled={busy} onClick={() => invite(true)}>
                      New link
                    </button>
                    <button className="link" disabled={busy} onClick={() => invite(false)}>
                      Turn invites off
                    </button>
                  </div>
                  <p className="muted small">A new link stops the old one from working.</p>
                </>
              ) : (
                <>
                  <p className="muted">Invites are off.</p>
                  <button className="primary" disabled={busy} onClick={() => invite(true)}>
                    Make an invite link
                  </button>
                </>
              )}
            </section>
          )}
          <section className="card">
            <h3>People</h3>
            <ul className="plain">
              {view.members.map((m) => (
                <li key={m.accountId}>
                  {m.displayName} <span className="muted">{m.role === 'gm' ? 'GM' : 'player'}</span>
                </li>
              ))}
            </ul>
          </section>
          {gm && (
            <section className="card danger-zone">
              <h3>Delete the campaign</h3>
              <p className="muted small">
                Its scenes, tokens, pictures and log go for good. Characters stay with their players, free to join another campaign; maps stay in your maps.
              </p>
              <button className="danger" disabled={busy} onClick={() => void deleteCampaign()}>
                Delete campaign…
              </button>
            </section>
          )}
        </section>
      </div>
    </div>
  );
}

/** What an invite link opens: the campaign's name and a Join button. */
export function InvitePage({ code, reloadMe }: { code: string; reloadMe: () => void }) {
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<InvitePreview>('GET', `/invites/${encodeURIComponent(code)}`).then(setInvite, (err) => setError((err as Error).message));
  }, [code]);
  if (error)
    return (
      <div className="page">
        <p className="error">{error}</p>
        <a href="#/">Home</a>
      </div>
    );
  if (!invite) return <p className="page">Loading…</p>;
  return (
    <div className="page">
      <section className="card invite">
        <h2>{invite.name}</h2>
        <p>{invite.gm ? `${invite.gm} invites you to play in this campaign.` : 'You are invited to play in this campaign.'}</p>
        {invite.role ? (
          <a className="button primary" href={`#/campaign/${invite.campaignId}`}>
            You are already in it: open the campaign
          </a>
        ) : (
          <button
            className="primary"
            onClick={async () => {
              try {
                const r = await api<{ campaignId: number }>('POST', `/invites/${encodeURIComponent(code)}`);
                reloadMe();
                location.hash = `#/campaign/${r.campaignId}`;
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            Join as a player
          </button>
        )}
        <p className="muted small">After joining, bring one of your characters or make a new one.</p>
      </section>
    </div>
  );
}
