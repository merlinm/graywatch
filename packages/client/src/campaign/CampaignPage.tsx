/*
 * A campaign's page. Players see the maps, who is playing, and bring a
 * character. The GM also adds maps and their pictures, manages the invite
 * link, and approves characters and grants levels (milestone levelling).
 */

import { useCallback, useEffect, useState } from 'react';
import type { CharacterIntent } from '@graywatch/engine';
import { ApiError, api, session, type CampaignView, type InvitePreview, type LibraryMap, type Me } from '../api';
import { artUrl, pickImage, upload } from '../art';
import { nameOf } from '../home/Home';

const MAX_SQUARES = 80;
const clampSquares = (n: number) => Math.max(1, Math.min(MAX_SQUARES, Math.round(n) || 1));

/** Squares across and down for a picture: its shape, 20 squares on the long side. */
function squaresFor(w: number, h: number): [number, number] {
  return w >= h ? [20, clampSquares((20 * h) / w)] : [clampSquares((20 * w) / h), 20];
}

function imageSize(file: File): Promise<[number, number]> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve([img.naturalWidth, img.naturalHeight]);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      reject(new Error('That file is not a picture this browser can read.'));
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

type Scene = CampaignView['scenes'][number];

/** The campaign's maps: open one; the GM adds maps and changes their pictures. */
function Maps({ me, view, reload, onError }: { me: Me; view: CampaignView; reload: () => Promise<void>; onError: (m: string | null) => void }) {
  const gm = view.role === 'gm';
  const campaignId = view.campaignId;
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [across, setAcross] = useState(16);
  const [down, setDown] = useState(10);
  /* The built-in maps, fetched when the GM first opens "Add a map"; the one picked, or null for a picture of their own. */
  const [library, setLibrary] = useState<LibraryMap[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    if (!adding || library) return;
    api<{ maps: LibraryMap[] }>('GET', '/maps/library').then(
      (r) => setLibrary(r.maps),
      () => setLibrary([]),
    );
  }, [adding, library]);
  const fromLibrary = library?.find((m) => m.id === picked) ?? null;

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
  const choose = async (f: File | null) => {
    setFile(f);
    if (!f) return;
    if (!name.trim())
      setName(
        f.name
          .replace(/\.[^.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .slice(0, 80),
      );
    try {
      const [w, h] = await imageSize(f);
      const [a, d] = squaresFor(w, h);
      setAcross(a);
      setDown(d);
    } catch (err) {
      onError((err as Error).message);
    }
  };
  const add = () =>
    run(async () => {
      let r;
      if (fromLibrary)
        r = await session.submit(me.accountId, { campaignId, newScene: true }, { type: 'scene.open', name: name.trim(), library: fromLibrary.id });
      else {
        const background = file ? (await upload<{ art: string }>(`/campaigns/${campaignId}/assets/map`, file)).art : null;
        r = await session.submit(
          me.accountId,
          { campaignId, newScene: true },
          { type: 'scene.open', name: name.trim(), widthFt: clampSquares(across) * 5, heightFt: clampSquares(down) * 5, background },
        );
      }
      if (!r.ok) throw new Error(r.message);
      setAdding(false);
      setPicked(null);
      setName('');
      setFile(null);
      setAcross(16);
      setDown(10);
      await reload();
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
      <h3>
        Maps <span className="tag muted">{view.open ? 'open to players' : 'closed to players'}</span>
      </h3>
      <p className="muted small">Open or close the campaign from the bar above any map. While it is open, players see the map you have open.</p>
      {view.scenes.length === 0 ? (
        <p className="muted">No maps yet. Add one below.</p>
      ) : (
        <ul className="plain map-list">
          {view.scenes.map((s) => (
            <li key={s.sceneId}>
              <a className="map-thumb" href={`#/scene/${campaignId}/${s.sceneId}`} aria-label={`Open ${s.name}`}>
                {s.background ? <img src={artUrl(s.background, campaignId)} alt="" /> : <span>no picture</span>}
              </a>
              <div>
                <a href={`#/scene/${campaignId}/${s.sceneId}`}>
                  <b>{s.name}</b>
                </a>
                {s.sceneId === view.currentSceneId && <span className="tag players-tag">Players here</span>}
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
        (adding ? (
          <form
            className="add-map"
            aria-label="Add a map"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <h4>Add a map</h4>
            <div className="map-library" role="radiogroup" aria-label="Start from">
              <button type="button" role="radio" aria-checked={picked === null} className="map-choice" onClick={() => setPicked(null)}>
                <span className="map-thumb">
                  <span>your picture</span>
                </span>
                <b>Your own picture</b>
                <span className="muted small">Open floor, any size</span>
              </button>
              {(library ?? []).map((m) => (
                <button
                  type="button"
                  role="radio"
                  key={m.id}
                  aria-checked={picked === m.id}
                  className="map-choice"
                  title={m.about}
                  onClick={() => {
                    setPicked(m.id);
                    if (!name.trim() || library?.some((l) => l.name === name.trim())) setName(m.name);
                  }}
                >
                  <span className="map-thumb">
                    <img src={artUrl(m.picture, campaignId)} alt="" />
                  </span>
                  <b>{m.name}</b>
                  <span className="muted small">
                    {m.widthFt / 5} × {m.heightFt / 5} squares
                  </span>
                </button>
              ))}
            </div>
            {library === null && <p className="muted small">Loading the map library…</p>}
            {!fromLibrary && (
              <label>
                Picture
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  onChange={(e) => void choose(e.currentTarget.files?.[0] ?? null)}
                />
              </label>
            )}
            <label>
              Name
              <input value={name} maxLength={80} required onChange={(e) => setName(e.currentTarget.value)} />
            </label>
            {fromLibrary ? (
              <p className="muted small">{fromLibrary.about} It comes with its walls, doors and terrain; you place the monsters.</p>
            ) : (
              <>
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
                <p className="muted small">
                  A square is 5 ft; the picture is stretched over the grid. The map starts as open floor: walls and terrain are drawn on it later.
                </p>
              </>
            )}
            <div className="row-actions">
              <button className="primary" type="submit" disabled={busy || !name.trim()}>
                {busy ? 'Adding…' : 'Add map'}
              </button>
              <button type="button" className="link" disabled={busy} onClick={() => setAdding(false)}>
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
