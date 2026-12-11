/*
 * A campaign's page. Players see the scenes, who is playing, and bring a
 * character. The GM also manages the invite link and approves characters
 * and grants levels (milestone levelling).
 */

import { useCallback, useEffect, useState } from 'react';
import type { CharacterIntent } from '@graywatch/engine';
import { ApiError, api, session, type CampaignView, type InvitePreview, type Me } from '../api';
import { nameOf } from '../home/Home';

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
        <a href="#/">← Home</a>
        <h1>{view.name}</h1>
        <span className="tag">{gm ? 'You are the GM' : 'Player'}</span>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="home">
        <section>
          <section className="card">
            <h3>Scenes</h3>
            {view.scenes.length === 0 ? (
              <p className="muted">{gm ? 'No scenes yet. Scene building comes with the GM tools.' : 'No scenes yet.'}</p>
            ) : (
              <ul className="plain">
                {view.scenes.map((s) => (
                  <li key={s.sceneId}>
                    <a href={`#/scene/${campaignId}/${s.sceneId}`}>{s.name}</a> <span className="muted">{s.mode === 'combat' ? 'in combat' : s.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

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
