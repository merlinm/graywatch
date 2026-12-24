/*
 * A campaign's page, fitted to the screen in two columns. On the left: who
 * is in it (and, for the GM, the invite link) and the characters. On the
 * right, in tabs: for the GM, the maps (a list, and the picked map large
 * or the map browser) and the lore; for a player, the way into play and
 * the lore shown to them. The page opens on the first tab.
 */

import { MotionBox } from '../motion';
import { CampaignRollsBox } from '../rolls';
import { LoreManager } from '../lore/LoreManager';
import { GuideEditor } from './GuideEditor';
import { useLore } from '../lore/useLore';
import { deleteCampaign } from './deleteCampaign';
import { ask } from '../dialog';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CharacterIntent } from '@graywatch/engine';
import { ApiError, api, session, storedMapPicture, type CampaignView, type InvitePreview, type LibraryMap, type Me, type StoredMapEntry } from '../api';
import { artUrl, pickImage, thumbUrl, upload } from '../art';
import { classText, nameOf } from '../home/Home';
import { GwChip } from '../character/Talents';
import { DiscordSwitch } from './DiscordSwitch';
import { MapIntake } from './MapIntake';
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
} from '../maps/mapFiles';

const MAX_SQUARES = 80;
const clampSquares = (n: number) => Math.max(1, Math.min(MAX_SQUARES, Math.round(n) || 1));

type Scene = CampaignView['scenes'][number];

/** A busy flag and a runner that reports failures (and clears them on success). */
function useRun(onError: (m: string | null) => void): [boolean, (f: () => Promise<void>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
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
  return [busy, run];
}

const sizeOf = (s: { widthFt: number; heightFt: number }) => `${s.widthFt / 5} × ${s.heightFt / 5}`;

/** The GM's switch: open the campaign to the players (on the map they were last on, or the first), or close it. */
function OpenSwitch({ view, reload, onError }: { view: CampaignView; reload: () => Promise<void>; onError: (m: string | null) => void }) {
  const [busy, run] = useRun(onError);
  return (
    <button
      className={`open-toggle head-open ${view.open ? 'on' : ''}`}
      aria-pressed={view.open}
      disabled={busy || (!view.open && view.scenes.length === 0)}
      title={
        view.open
          ? 'Playing: players can enter, on the map marked "Players here". Click to take the campaign offline.'
          : view.scenes.length
            ? 'Offline: players see no map. Click to start playing.'
            : 'Add a map, then start playing.'
      }
      onClick={() =>
        void run(async () => {
          const open = !view.open;
          const sceneId = open ? (view.currentSceneId ?? view.scenes[0]?.sceneId ?? null) : null;
          await api('POST', `/campaigns/${view.campaignId}/open`, { open, sceneId });
          await reload();
        })
      }
    >
      {view.open ? 'Playing' : 'Offline'}
    </button>
  );
}

/** The GM's list of the campaign's maps: pick one to see it on the right, or add one. */
function MapList({
  view,
  picked,
  onPick,
  adding,
  onAdd,
}: {
  view: CampaignView;
  picked: number | null;
  onPick(id: number): void;
  adding: boolean;
  onAdd(): void;
}) {
  /* Keep the picked map in sight (a map just added is at the end). */
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [picked, view.scenes.length]);
  return (
    <div className="camp-maps">
      <h4>
        Maps
        <button className={adding ? 'pressed' : ''} aria-pressed={adding} onClick={onAdd}>
          {adding ? 'Adding…' : '+ Add a map'}
        </button>
      </h4>
      {view.scenes.length === 0 ? (
        <p className="muted">No maps yet.</p>
      ) : (
        <ul ref={list} className="plain camp-map-list" role="listbox" aria-label="The campaign's maps">
          {view.scenes.map((s) => (
            <li
              key={s.sceneId}
              role="option"
              tabIndex={0}
              aria-selected={!adding && s.sceneId === picked}
              onClick={() => onPick(s.sceneId)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick(s.sceneId))}
              onDoubleClick={() => (location.hash = `#/scene/${view.campaignId}/${s.sceneId}`)}
            >
              <span className="map-thumb">
                {s.background ? <img src={thumbUrl(artUrl(s.background, view.campaignId))} alt="" loading="lazy" decoding="async" /> : <span>no picture</span>}
              </span>
              <span>
                <b>{s.name}</b>
                {s.sceneId === view.currentSceneId && <span className="tag players-tag">{view.open ? 'Players here' : 'Players start here'}</span>}
                <span className="muted small">
                  {sizeOf(s)} · {s.mode === 'combat' ? 'in combat' : s.status}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The picked map, large: open it, show it to the players, change or download its picture, download it. */
function MapDetail({
  me,
  view,
  scene,
  reload,
  onError,
}: {
  me: Me;
  view: CampaignView;
  scene: Scene;
  reload: () => Promise<void>;
  onError: (m: string | null) => void;
}) {
  const [busy, run] = useRun(onError);
  const campaignId = view.campaignId;
  const background = (art: string | null) =>
    run(async () => {
      const r = await session.submit(me.accountId, { campaignId, sceneId: scene.sceneId }, { type: 'scene.background', art });
      if (!r.ok) throw new Error(r.message);
      await reload();
    });
  const changePicture = async () => {
    const f = await pickImage();
    if (!f) return;
    await run(async () => {
      const { art } = await upload<{ art: string }>(`/campaigns/${campaignId}/assets/map`, f);
      const r = await session.submit(me.accountId, { campaignId, sceneId: scene.sceneId }, { type: 'scene.background', art });
      if (!r.ok) throw new Error(r.message);
      await reload();
    });
  };
  /* Deleted for good, with its tokens and log; characters on it step off and stay in the campaign. */
  const remove = async () => {
    const who = here && view.open ? ' The players are on it now: they will be on no map until you show them another.' : '';
    if (
      !(await ask({
        title: 'Delete scene',
        body: `Delete “${scene.name}” from the campaign for good? Its tokens, fights and log go with it; characters on it step off and stay in the campaign.${who} The map in the library is not touched. This cannot be undone.`,
        ok: 'Delete scene',
        danger: true,
      }))
    )
      return;
    return run(async () => {
      const r = await session.submit(me.accountId, { campaignId, sceneId: scene.sceneId, deleteScene: true }, { type: 'scene.delete' });
      if (!r.ok) throw new Error(r.message);
      await reload();
    });
  };
  const here = scene.sceneId === view.currentSceneId;
  const href = `#/scene/${campaignId}/${scene.sceneId}`;
  return (
    <div className="camp-detail map-detail">
      <h3>
        {scene.name}
        {here && <span className="tag players-tag">{view.open ? 'Players here' : 'Players start here'}</span>}
        <a className="button primary" href={href}>
          Open the map
        </a>
      </h3>
      <a className="map-detail-picture" href={href} aria-label={`Open ${scene.name}`}>
        {scene.background ? <img src={artUrl(scene.background, campaignId)} alt="" decoding="async" /> : <span>no picture: open floor</span>}
      </a>
      <p className="muted small">
        {sizeOf(scene)} squares ({scene.widthFt} × {scene.heightFt} ft) · {scene.mode === 'combat' ? 'in combat' : scene.status}
      </p>
      <div className="row-actions">
        {!here && (
          <button
            disabled={busy}
            title="Players see only the map they are on: move them to this one"
            onClick={() =>
              void run(async () => {
                await api('POST', `/campaigns/${campaignId}/current`, { sceneId: scene.sceneId });
                await reload();
              })
            }
          >
            Show to players
          </button>
        )}
        <button disabled={busy} onClick={() => void changePicture()}>
          {scene.background ? 'Change picture…' : 'Add picture…'}
        </button>
        {scene.background && (
          <button disabled={busy} onClick={() => void background(null)}>
            Remove picture
          </button>
        )}
        <a className="button" href={`/api/scenes/${campaignId}/${scene.sceneId}/map-file`} download>
          Download map
        </a>
        {scene.background && (
          <a className="button" href={artUrl(scene.background, campaignId)} download={`${scene.name}.webp`}>
            Download picture
          </a>
        )}
        <button className="danger" disabled={busy} onClick={() => void remove()}>
          Delete map…
        </button>
      </div>
    </div>
  );
}

/** A player's way in: the map the GM has put the players on. */
function Play({ view }: { view: CampaignView }) {
  const at = view.scenes.find((s) => s.sceneId === view.currentSceneId);
  return (
    <section className="card camp-pane enter-campaign" role="tabpanel">
      <h3>
        {at && view.open ? at.name : 'Play'}
        {at && view.open && <span className="muted small camp-sub">the map your party is on</span>}
        {at && view.open && (
          <a className="button primary" href={`#/scene/${view.campaignId}/${at.sceneId}`}>
            Enter: {at.name}
          </a>
        )}
      </h3>
      {at && view.open ? (
        <>
          <a className="map-detail-picture" href={`#/scene/${view.campaignId}/${at.sceneId}`} aria-label={`Enter ${at.name}`}>
            {at.background ? <img src={artUrl(at.background, view.campaignId)} alt="" decoding="async" /> : <span>open floor</span>}
          </a>
          <p className="muted small">The GM chooses the map you play on.</p>
        </>
      ) : !view.open ? (
        <p className="muted">The campaign is offline: the GM has not started playing yet.</p>
      ) : (
        <p className="muted">The GM has no map ready yet.</p>
      )}
    </section>
  );
}

/**
 * Adding a map, beside the list of maps: start from a picture of the
 * GM's own (through intake), a map file, a library map, one of the GM's
 * maps or anyone's, or blank floor. The name, the details and
 * the Add button sit at the foot, out of the scrolling.
 */
function AddMap({
  me,
  view,
  reload,
  onError,
  onClose,
}: {
  me: Me;
  view: CampaignView;
  reload: () => Promise<void>;
  onError: (m: string | null) => void;
  onClose(sceneId?: number): void;
}) {
  const campaignId = view.campaignId;
  const [busy, run] = useRun(onError);
  const [name, setName] = useState('');
  const [across, setAcross] = useState(16);
  const [down, setDown] = useState(10);
  const [start, setStart] = useState<
    | { kind: 'picture'; file: File }
    | { kind: 'file'; data: MapFileData; fileName: string; picture?: File }
    | { kind: 'library'; map: LibraryMap }
    | { kind: 'stored'; map: StoredMapEntry }
    | { kind: 'blank' }
    | null
  >(null);
  const [library, setLibrary] = useState<LibraryMap[] | null>(null);
  /* The GM's own maps and those others share, newest first. */
  const [stored, setStored] = useState<StoredMapEntry[]>([]);
  useEffect(() => {
    api<{ maps: LibraryMap[] }>('GET', '/maps/library').then(
      (r) => setLibrary(r.maps),
      () => setLibrary([]),
    );
    api<{ mine: StoredMapEntry[]; others: StoredMapEntry[] }>('GET', '/maps').then(
      (r) => setStored([...r.mine, ...r.others]),
      () => setStored([]),
    );
  }, []);
  /* Words to find a map by, in its name or description. */
  const [find, setFind] = useState('');
  const found = (...texts: (string | undefined)[]) => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = texts.join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  };

  /* Done: the list again, with the new map picked. */
  const done = async (sceneId?: number) => {
    await reload();
    onClose(sceneId);
  };
  const choosePicture = async () => {
    const f = await pickImage();
    if (f) setStart({ kind: 'picture', file: f });
  };
  const chooseMapFile = () =>
    run(async () => {
      const f = await pickFile(MAP_FILE_ACCEPT);
      if (!f) return;
      const data = await readMapFileData(f);
      setStart({ kind: 'file', data, fileName: f.name });
      setName((String(data.name ?? '').trim() || mapNameOf(f.name)).slice(0, 80));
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
    return r.sceneId;
  };
  const add = () =>
    run(async () => {
      let sceneId: number | undefined;
      if (start?.kind === 'library') {
        const r = await session.submit(me.accountId, { campaignId, newScene: true }, { type: 'scene.open', name: name.trim(), library: start.map.id });
        if (!r.ok) throw new Error(r.message);
        sceneId = r.sceneId;
      } else if (start?.kind === 'stored') sceneId = await openOn(start.map, name.trim());
      else if (start?.kind === 'file') {
        /* The picture goes up on its own (the request would be too big with it); a built-in one is named in the file. */
        const pic = start.data.picture;
        const made = await api<StoredMapEntry>('POST', '/maps', {
          name: name.trim(),
          mapFile: { ...(await withOwnImages(start.data)), picture: pic && 'builtin' in pic ? pic : null },
        });
        if (pic && 'data' in pic) await upload(`/maps/${made.accountId}/${made.mapId}/picture`, await mapPictureOf(pic));
        else if (start.picture) {
          /* A picture given with the file: cut to the file's grid, so the squares line up; with no grid, stretched over the map. */
          const [w, h] = await imageSize(start.picture);
          await upload(`/maps/${made.accountId}/${made.mapId}/picture${gridCrop(start.data, w, h)}`, start.picture);
        }
        sceneId = await openOn(made, name.trim());
      } else {
        const made = await api<StoredMapEntry>('POST', '/maps', { name: name.trim(), widthFt: clampSquares(across) * 5, heightFt: clampSquares(down) * 5 });
        sceneId = await openOn(made, name.trim());
      }
      await done(sceneId);
    });

  if (start?.kind === 'picture')
    return (
      <div className="camp-detail add-map" aria-label="Add a map">
        <h3>Add a map: your picture</h3>
        <div className="camp-scroll">
          <MapIntake
            file={start.file}
            save={async (m) => {
              const made = await api<StoredMapEntry>('POST', '/maps', { name: m.name, widthFt: m.widthFt, heightFt: m.heightFt });
              await upload(`/maps/${made.accountId}/${made.mapId}/picture${m.crop}`, start.file);
              await done(await openOn(made, m.name));
            }}
            onCancel={() => setStart(null)}
          />
        </div>
      </div>
    );

  return (
    <form
      className="camp-detail add-map"
      aria-label="Add a map"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <h3>
        Add a map
        <input
          type="search"
          className="map-find"
          placeholder="Find a map by name…"
          aria-label="Find a map"
          value={find}
          onChange={(e) => setFind(e.currentTarget.value)}
        />
        <button type="button" className="link" disabled={busy} onClick={() => onClose()}>
          Close
        </button>
      </h3>
      <div className="camp-scroll map-library" role="radiogroup" aria-label="Start from">
        <button type="button" role="radio" aria-checked={false} className="map-choice" disabled={busy} onClick={() => void choosePicture()}>
          <span className="map-thumb">
            <span>your picture</span>
          </span>
          <b>Your own picture…</b>
          <span className="muted small">Set its scale, crop it</span>
        </button>
        <button type="button" role="radio" aria-checked={start?.kind === 'file'} className="map-choice" disabled={busy} onClick={() => void chooseMapFile()}>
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
              <span className="muted small">{sizeOf(m)} squares</span>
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
                {sizeOf(m)} squares · {m.mine ? 'yours' : `by ${m.owner}`}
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
        {library === null && <p className="muted small">Loading the map library…</p>}
      </div>
      <div className="add-map-foot">
        {!start ? (
          <p className="muted small">Choose where the map starts from: a picture, a map file, the library or your maps, or blank floor.</p>
        ) : (
          <>
            <div className="row-actions">
              <label className="add-map-name">
                Name
                <input value={name} maxLength={80} required onChange={(e) => setName(e.currentTarget.value)} />
              </label>
              {start.kind === 'blank' && (
                <>
                  <label>
                    Squares across
                    <input type="number" min={1} max={MAX_SQUARES} value={across} onChange={(e) => setAcross(Number(e.currentTarget.value))} />
                  </label>
                  <label>
                    down
                    <input type="number" min={1} max={MAX_SQUARES} value={down} onChange={(e) => setDown(Number(e.currentTarget.value))} />
                  </label>
                </>
              )}
              <button className="primary" type="submit" disabled={busy || !name.trim()}>
                {busy ? 'Adding…' : 'Add map'}
              </button>
            </div>
            {start.kind === 'library' && <p className="muted small">{start.map.about} It comes with its walls, doors and terrain; you place the monsters.</p>}
            {start.kind === 'stored' && (
              <p className="muted small">
                A new scene on this map as it stands, with its heights and lights.{' '}
                {start.map.mine && <a href={`#/map/${start.map.accountId}/${start.map.mapId}`}>Edit the map</a>}
              </p>
            )}
            {start.kind === 'blank' && <p className="muted small">Open floor; draw walls and terrain on it from the map.</p>}
            {start.kind === 'file' &&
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
          </>
        )}
      </div>
    </form>
  );
}

export function CampaignPage({ me, campaignId, reloadMe }: { me: Me; campaignId: number; reloadMe: () => void }) {
  const [view, setView] = useState<CampaignView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bring, setBring] = useState('');
  const [copied, setCopied] = useState(false);
  /* The GM's picked map (shown on the right), and whether the right holds the map browser instead. */
  const [picked, setPicked] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  /* The right side's tab: the first (maps, or play) each time the page opens. */
  const [tab, setTab] = useState<'main' | 'lore' | 'guide'>('main');
  const lore = useLore(campaignId, me.accountId);

  const load = useCallback(async () => {
    try {
      setView(await api<CampaignView>('GET', `/campaigns/${campaignId}`));
    } catch (err) {
      /* Gone, or not theirs (an old link): home, rather than a dead end. */
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) location.replace('#/');
      else setError((err as Error).message);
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
  const removeCampaign = async () => {
    setBusy(true);
    try {
      if (await deleteCampaign(me.accountId, view!)) {
        reloadMe();
        location.hash = '#/';
        return;
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  const removeMember = async (m: { accountId: number; displayName: string }) => {
    if (
      !(await ask({
        title: 'Remove player',
        body: `Remove ${m.displayName} from “${view!.name}”? Their characters leave its maps and the campaign; the characters themselves are kept. It is no longer offered to them on their home page; an invite link lets them back in.`,
        ok: 'Remove',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    try {
      const r = await session.submit(me.accountId, { campaignId, removeMember: true }, { type: 'campaign.removeMember', accountId: m.accountId });
      setError(r.ok ? null : r.message);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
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
  const ruleset = view.settings.ruleset === 'talents' ? 'talents' : undefined;
  const free = me.characters.filter((c) => c.status === 'active' && !c.joined && c.ruleset === ruleset);
  /* The map on the right: the one picked, else the players', else the first. */
  const shown = view.scenes.find((s) => s.sceneId === picked) ?? view.scenes.find((s) => s.sceneId === view.currentSceneId) ?? view.scenes[0];
  const browsing = gm && (adding || view.scenes.length === 0);

  return (
    <div className="page wide campaign fitted">
      <div className="editor-head">
        <h1>
          {view.name} {ruleset && <GwChip />}
        </h1>
        <span className="tag">{gm ? 'You are the GM' : 'Player'}</span>
        {/* The token library is in the Library menu. */}
        {gm && <OpenSwitch view={view} reload={load} onError={setError} />}
        {gm && <DiscordSwitch campaignId={campaignId} />}
        {gm && (
          <button className="link danger-link head-delete" disabled={busy} onClick={() => void removeCampaign()}>
            Delete campaign…
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="camp-grid">
        <div className="camp-col">
          <section className="card">
            <h3>
              People
              {gm && !link && (
                <button disabled={busy} onClick={() => invite(true)}>
                  Invite link…
                </button>
              )}
            </h3>
            <ul className="plain camp-people">
              {view.members.map((m) => (
                <li key={m.accountId}>
                  <b>{m.displayName}</b> <span className="muted">{m.role === 'gm' ? 'GM' : 'player'}</span>
                  {!gm && m.accountId === me.accountId && <span className="muted"> · you</span>}
                  {gm && m.role === 'player' && (
                    <button
                      className="icon-x"
                      disabled={busy}
                      title={`Take ${m.displayName} out of the campaign, with their characters`}
                      aria-label={`Remove ${m.displayName}`}
                      onClick={() => void removeMember(m)}
                    >
                      ×
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {gm && link && (
              <div className="camp-invite">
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
                <p className="muted small">
                  Anyone signed in who opens this link joins as a player.{' '}
                  <button className="link" disabled={busy} onClick={() => invite(true)}>
                    New link
                  </button>{' '}
                  (stops the old one) ·{' '}
                  <button className="link" disabled={busy} onClick={() => invite(false)}>
                    Turn invites off
                  </button>
                </p>
              </div>
            )}
            {gm && <JoiningBox view={view} reload={load} onError={setError} />}
            {gm && <CampaignRollsBox campaignId={view.campaignId} settings={view.settings} reload={load} onError={setError} />}
            {gm && <MotionBox campaignId={view.campaignId} settings={view.settings} reload={load} onError={setError} />}
            {gm && !ruleset && <FreeFeatsBox view={view} reload={load} onError={setError} />}
          </section>

          <section className="card camp-chars">
            <h3>Characters</h3>
            {view.characters.length === 0 && <p className="muted">No characters yet.</p>}
            <ul className="plain char-list">
              {view.characters.map((c) => (
                <li key={c.characterId}>
                  <div className="char-line" title={`${c.name}: level ${c.level} ${nameOf(c.race)} ${classText(c)} · ${c.ownerName}`}>
                    <b>{c.name}</b>{' '}
                    <span className="muted">
                      level {c.level} {nameOf(c.race)} {classText(c)} · {c.ownerName}
                    </span>
                    {c.status === 'pending' && <span className="tag warn">waiting for approval</span>}
                    {c.levelsGranted > 0 && <span className="tag">level {c.level + c.levelsGranted} granted</span>}
                  </div>
                  {c.warnings.length > 0 && (gm || c.ownerId === me.accountId) && (
                    <div className="warnings small">Outside the campaign's rules: {c.warnings.join('; ')}</div>
                  )}
                  <div className="row-actions">
                    {c.ownerId === me.accountId && <a href={`#/character/${c.characterId}`}>Open</a>}
                    {/* A player takes their own character out: a request withdrawn, or the campaign left (joining again asks the GM again). */}
                    {!gm && c.ownerId === me.accountId && (
                      <button
                        className="link"
                        disabled={busy || !!c.onScene}
                        title={c.onScene ? 'The GM must take it off the map first' : undefined}
                        onClick={async () =>
                          (c.status === 'pending' ||
                            (await ask({
                              title: 'Leave the campaign',
                              body: `Take ${c.name} out of “${view!.name}”? The character is kept; joining again asks the GM again.`,
                              ok: 'Leave',
                            }))) &&
                          void act(c.characterId, { type: 'character.detach' })
                        }
                      >
                        {c.status === 'pending' ? 'Withdraw' : 'Leave'}
                      </button>
                    )}
                    {gm && c.status === 'pending' && (
                      <button className="primary" disabled={busy} onClick={() => act(c.characterId, { type: 'character.approve' })}>
                        Approve
                      </button>
                    )}
                    {gm && (
                      <button
                        className="icon-x"
                        disabled={busy}
                        title={c.status === 'pending' ? `Turn ${c.name} away` : `Remove ${c.name} from the campaign`}
                        aria-label={c.status === 'pending' ? `Turn ${c.name} away` : `Remove ${c.name}`}
                        onClick={() => act(c.characterId, { type: 'character.detach', reason: 'removed by the GM' })}
                      >
                        ×
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {!gm && (mine.length === 0 || free.length > 0) && (
              <div className="bring">
                <h4>{mine.length ? 'Bring another character' : 'Bring a character'}</h4>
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
                  <p className="muted">
                    {ruleset
                      ? 'You have no Graywatch characters free to bring. Your 5e characters can’t join this campaign.'
                      : 'You have no finished characters free to bring.'}
                  </p>
                )}
                <p className="small">
                  Or <a href="#/">make a new one</a> on the home page, finish it, and bring it here.
                </p>
              </div>
            )}
          </section>
        </div>

        <div className="camp-col camp-right">
          <div className="camp-tabs" role="tablist" aria-label="Campaign">
            <button role="tab" aria-selected={tab === 'main'} className={tab === 'main' ? 'on' : ''} onClick={() => setTab('main')}>
              {gm ? 'Maps' : 'Play'}
              {gm && <span className="count">{view.scenes.length}</span>}
            </button>
            <button role="tab" aria-selected={tab === 'lore'} className={tab === 'lore' ? 'on' : ''} onClick={() => setTab('lore')}>
              Lore<span className="count">{lore.list.length}</span>
            </button>
            {gm && (
              <button role="tab" aria-selected={tab === 'guide'} className={tab === 'guide' ? 'on' : ''} onClick={() => setTab('guide')}>
                Guide
              </button>
            )}
          </div>
          {tab === 'guide' && gm ? (
            <GuideEditor view={view} />
          ) : tab === 'lore' ? (
            <LoreManager me={me} view={view} reload={load} lore={lore} />
          ) : !gm ? (
            <Play view={view} />
          ) : (
            <section className="card camp-pane camp-split" role="tabpanel">
              <MapList
                view={view}
                picked={shown?.sceneId ?? null}
                onPick={(id) => {
                  setPicked(id);
                  setAdding(false);
                }}
                adding={browsing}
                onAdd={() => setAdding(!adding)}
              />
              {browsing ? (
                <AddMap
                  me={me}
                  view={view}
                  reload={load}
                  onError={setError}
                  onClose={(id) => {
                    if (id) setPicked(id);
                    setAdding(false);
                  }}
                />
              ) : (
                shown && <MapDetail key={shown.sceneId} me={me} view={view} scene={shown} reload={load} onError={setError} />
              )}
            </section>
          )}
        </div>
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
        <h2>
          {invite.name} {invite.ruleset && <GwChip />}
        </h2>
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
        <p className="muted small">
          {invite.ruleset
            ? 'This campaign uses the Graywatch ruleset, so your 5e characters can’t join it. After joining, make a new one.'
            : 'After joining, bring one of your characters or make a new one.'}
        </p>
      </section>
    </div>
  );
}

/** The GM's joining settings: listed on everyone's home page for players to join, and whether characters wait for approval. */
/* The character levels at which every character in the campaign picks a feat, besides what its classes give. */
function FreeFeatsBox({ view, reload, onError }: { view: CampaignView; reload: () => void; onError: (m: string | null) => void }) {
  const stored = Array.isArray(view.settings.freeFeats) ? (view.settings.freeFeats as number[]) : [];
  const [levels, setLevels] = useState<number[]>(stored);
  const [busy, setBusy] = useState(false);
  const toggle = async (n: number) => {
    const was = levels;
    const next = levels.includes(n) ? levels.filter((x) => x !== n) : [...levels, n].sort((a, b) => a - b);
    setLevels(next);
    setBusy(true);
    onError(null);
    try {
      await api('POST', `/campaigns/${view.campaignId}/free-feats`, { levels: next });
      reload();
    } catch (err) {
      setLevels(was);
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="camp-free-feats">
      <h3>Free feats</h3>
      <p className="muted small">
        Each character picks a feat at the levels marked, besides its class&rsquo;s improvements. Characters past a level get theirs to pick now; a character
        that leaves loses them, and has its picks back if it returns.
      </p>
      <div className="free-feat-levels" role="group" aria-label="Levels with a free feat">
        {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            className={levels.includes(n) ? 'on' : ''}
            aria-pressed={levels.includes(n)}
            disabled={busy}
            onClick={() => void toggle(n)}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

function JoiningBox({ view, reload, onError }: { view: CampaignView; reload: () => void; onError: (m: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const approval = view.settings.approvalRequired !== false;
  const save = async (lookingForPlayers: boolean, approvalRequired: boolean) => {
    setBusy(true);
    onError(null);
    try {
      await api('POST', `/campaigns/${view.campaignId}/joining`, { lookingForPlayers, approvalRequired });
      reload();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="camp-joining">
      <label className="check">
        <input type="checkbox" checked={view.lookingForPlayers} disabled={busy} onChange={(e) => void save(e.target.checked, approval)} />
        Looking for players: list it on everyone's home page, to join without an invite
      </label>
      <label className="check">
        <input type="checkbox" checked={approval} disabled={busy} onChange={(e) => void save(view.lookingForPlayers, e.target.checked)} />
        Characters that join wait for my approval
      </label>
    </div>
  );
}
