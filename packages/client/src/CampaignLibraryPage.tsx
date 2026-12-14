/*
 * The campaign library, open to everyone: each built-in campaign, what it
 * is about, the levels it is for and its scenes; and the campaigns the
 * account plays in or runs. A GM starts one from "New campaign" at home.
 */

import { useEffect, useState } from 'react';
import { api, type CampaignPackageInfo, type Me } from './api';

export function CampaignLibraryPage({ me }: { me: Me }) {
  const [packs, setPacks] = useState<CampaignPackageInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ packages: CampaignPackageInfo[] }>('GET', '/packages').then(
      (r) => setPacks(r.packages),
      (err) => setError((err as Error).message),
    );
  }, []);
  return (
    <div className="page lore-page campaign-lib-page">
      <h1>Campaigns</h1>
      <p className="lore-lead">The built-in campaigns, ready to play: a GM starts one with “New campaign” at home.</p>
      {error && <p className="error">{error}</p>}
      {packs === null
        ? !error && <p className="loading">Loading…</p>
        : packs.map((p) => (
            <section className="card campaign-lib" key={p.id}>
              <h2>
                {p.title} <small className="muted">levels {p.levels}</small>
              </h2>
              <p>{p.summary}</p>
              <ol className="campaign-lib-scenes">
                {p.scenes.map((s, i) => (
                  <li key={i}>
                    {s.name}
                    {(s.encounters > 0 || s.npcs > 0) && (
                      <span className="muted small">
                        {' '}
                        ·{' '}
                        {[
                          s.encounters > 0 && `${s.encounters} ${s.encounters === 1 ? 'encounter' : 'encounters'}`,
                          s.npcs > 0 && `${s.npcs} ${s.npcs === 1 ? 'character' : 'characters'}`,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
              {p.lore > 0 && <p className="muted small">{p.lore} lore entries for the GM to reveal as play goes on.</p>}
            </section>
          ))}
      <section className="card campaign-lib">
        <h2>Your campaigns</h2>
        {me.campaigns.length ? (
          <ul>
            {me.campaigns.map((c) => (
              <li key={c.campaignId}>
                <a href={`#/campaign/${c.campaignId}`}>{c.name}</a> <span className="muted small">· {c.role === 'gm' ? 'you run it' : 'you play'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None yet.</p>
        )}
      </section>
    </div>
  );
}
