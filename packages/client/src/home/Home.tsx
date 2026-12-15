/*
 * The page after sign-in: your characters and your campaigns. Characters
 * belong to the account and join one campaign at a time; anyone can start a
 * campaign and run it as GM.
 */

import { useEffect, useState } from 'react';
import { SRD_CONTENT } from '@graywatch/engine';
import { api, session, type CampaignPackageInfo, type Me } from '../api';
import { deleteCampaign } from '../campaign/deleteCampaign';
import { installPackage } from '../lore/packages';
import { readBackup, restoreCharacter } from './restore';
import { homeKey, homeName } from '../character/MyClasses';

export const nameOf = (id: string | null | undefined) =>
  id ? ([...SRD_CONTENT.races, ...SRD_CONTENT.classes, ...SRD_CONTENT.backgrounds].find((x) => x.id === id)?.name ?? (homeKey(id) ? homeName(id) : id)) : '';

/** "Wizard", or "Fighter 3 / Wizard 1" for a character with more than one class. */
export const classText = (x: { classId?: string | null; classes?: { classId: string; level: number }[] | null | undefined }) =>
  x.classes && x.classes.length > 1 ? x.classes.map((k) => `${nameOf(k.classId)} ${k.level}`).join(' / ') : nameOf(x.classId);

export function Home({ me, reloadMe }: { me: Me; reloadMe: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [campaignName, setCampaignName] = useState('');
  const [making, setMaking] = useState(false);
  /* The built-in campaigns one can start from; '' starts a blank one. */
  const [packs, setPacks] = useState<CampaignPackageInfo[]>([]);
  const [from, setFrom] = useState('');
  const pack = packs.find((p) => p.id === from);

  useEffect(() => {
    if (making && !packs.length)
      api<{ packages: CampaignPackageInfo[] }>('GET', '/packages').then(
        (r) => setPacks(r.packages),
        () => {},
      );
  }, [making, packs.length]);

  const newCharacter = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await session.submit(me.accountId, { newCharacter: true }, { type: 'character.create', name: '' });
      if (!r.ok) throw new Error(r.message);
      location.hash = `#/character/${r.characterId}`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /* A backup file comes back as a new character; the one it was made from is never touched. */
  const restore = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setBusy(true);
      setError(null);
      try {
        location.hash = `#/character/${await restoreCharacter(me.accountId, await readBackup(file))}`;
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    };
    input.click();
  };

  const newCampaign = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ campaignId: number }>('POST', '/campaigns', { name: campaignName.trim() || pack?.title });
      if (pack) await installPackage(me.accountId, r.campaignId, pack.id);
      location.hash = `#/campaign/${r.campaignId}`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const campaignName_ = (id: number | null) => me.campaigns.find((c) => c.campaignId === id)?.name;

  return (
    <div className="page wide">
      {error && <p className="error">{error}</p>}
      <div className="home">
        <section>
          <div className="section-head">
            <h2>Your characters</h2>
            <div className="row-actions">
              <button disabled={busy} title="Bring back a character from a backup file, as a new copy" onClick={restore}>
                Restore from backup…
              </button>
              <button className="primary" disabled={busy} onClick={newCharacter}>
                New character
              </button>
            </div>
          </div>
          {me.characters.length === 0 && <p className="muted">No characters yet. Make one, then bring it to a campaign.</p>}
          <ul className="cards">
            {me.characters.map((c) => (
              <li key={c.characterId}>
                <a className="card link-card" href={`#/character/${c.characterId}`}>
                  <strong>{c.name || 'Unnamed character'}</strong>
                  <span className="muted">
                    {c.status === 'draft' ? 'Draft: not finished' : `Level ${c.level}`}
                    {c.hp !== null && ` · ${c.hp}/${c.maxHp} HP`}
                  </span>
                  {c.joined && (
                    <span className={`tag ${c.joined.status === 'pending' ? 'warn' : ''}`}>
                      {c.joined.status === 'pending' ? 'waiting to join' : 'playing in'} {campaignName_(c.joined.campaignId) ?? 'a campaign'}
                    </span>
                  )}
                </a>
                <a className="backup-link small" href={`/api/characters/${c.characterId}/backup`} download>
                  Download backup
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <div className="section-head">
            <h2>Your campaigns</h2>
            {!making && (
              <button disabled={busy} onClick={() => setMaking(true)}>
                New campaign
              </button>
            )}
          </div>
          {making && (
            <form
              className="card inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                newCampaign();
              }}
            >
              <label>
                Start from{' '}
                <select value={from} onChange={(e) => setFrom(e.target.value)}>
                  <option value="">A blank campaign</option>
                  {packs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} (levels {p.levels})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Campaign name{' '}
                <input autoFocus value={campaignName} maxLength={80} placeholder={pack?.title} onChange={(e) => setCampaignName(e.target.value)} />
              </label>
              <button className="primary" disabled={busy || !(campaignName.trim() || pack)}>
                {busy && pack ? 'Setting up…' : 'Create'}
              </button>
              <button type="button" className="link" onClick={() => setMaking(false)}>
                cancel
              </button>
              {pack && <p className="small">{pack.summary} Its handouts, GM guides and maps come with it; you reveal the handouts in play.</p>}
              <p className="muted">You will be its GM. Invite players from the campaign page.</p>
            </form>
          )}
          {me.campaigns.length === 0 && !making && <p className="muted">You are in no campaigns yet. A GM can send you an invite link, or start your own.</p>}
          <ul className="cards">
            {me.campaigns.map((c) => {
              /* The map the players are on; players are only ever sent there. */
              const live = c.scenes.find((s) => s.sceneId === c.currentSceneId) ?? c.scenes[0];
              return (
                <li key={c.campaignId} className="card">
                  <div className="section-head">
                    <a href={`#/campaign/${c.campaignId}`}>
                      <strong>{c.name}</strong>
                    </a>
                    <span className="tag">{c.role === 'gm' ? 'GM' : 'player'}</span>
                    {!c.open && <span className="tag muted">closed</span>}
                  </div>
                  <div className="row-actions">
                    {live && (
                      <a className="button primary" href={`#/scene/${c.campaignId}/${live.sceneId}`}>
                        {c.role === 'gm' ? `Enter ${live.name}` : 'Enter the campaign'}
                      </a>
                    )}
                    {!live && c.role === 'player' && !c.open && <span className="muted small">The GM has not opened it to players yet.</span>}
                    <a href={`#/campaign/${c.campaignId}`}>Campaign page</a>
                    {c.role === 'gm' && (
                      <button
                        className="link danger-link"
                        disabled={busy}
                        onClick={async () => {
                          setError(null);
                          try {
                            if (await deleteCampaign(me.accountId, c)) reloadMe();
                          } catch (err) {
                            setError((err as Error).message);
                          }
                        }}
                      >
                        Delete…
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
