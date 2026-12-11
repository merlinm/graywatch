/* Sign-in, the campaign list, and scenes; routes live in the URL hash. */

import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, session, type Me } from './api';
import { ScenePage } from './scene/ScenePage';

const useHash = () => {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
};

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const hash = useHash();

  const load = useCallback(async () => {
    try {
      setMe(await api<Me>('GET', '/me'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setMe(null);
      else setError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, hash]);

  if (error) return <p className="error">{error}</p>;
  if (me === undefined) return <p>Loading…</p>;
  if (me === null) return <SignIn onDone={load} />;

  const m = /^#\/scene\/(\d+)\/(\d+)$/.exec(hash);
  if (m) return <ScenePage key={hash} me={me} campaignId={Number(m[1])} sceneId={Number(m[2])} />;
  return (
    <div className="page">
      <header className="bar">
        <strong>Graywatch</strong>
        <span>Signed in as {me.displayName}</span>
        <button
          className="link"
          onClick={async () => {
            await api('POST', '/signout');
            session.forget();
            setMe(null);
          }}
        >
          Sign out
        </button>
      </header>
      {me.campaigns.length === 0 && <p>You are in no campaigns yet.</p>}
      {me.campaigns.map((c) => (
        <section key={c.campaignId} className="card">
          <h2>
            {c.name} <small>{c.role === 'gm' ? 'GM' : 'player'}</small>
          </h2>
          <ul>
            {c.scenes.map((s) => (
              <li key={s.sceneId}>
                <a href={`#/scene/${c.campaignId}/${s.sceneId}`}>{s.name}</a> <small>{s.mode === 'combat' ? 'in combat' : s.status}</small>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {me.characters.length > 0 && (
        <section className="card">
          <h2>Your characters</h2>
          <ul>
            {me.characters.map((c) => (
              <li key={c.characterId}>
                {c.name}, level {c.level} <small>{c.hp !== null ? `${c.hp}/${c.maxHp} HP` : c.status}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/* Development sign-in: pick an account. Only offered when the server allows it. */
function SignIn({ onDone }: { onDone: () => void }) {
  const [accounts, setAccounts] = useState<{ accountId: number; displayName: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ accountId: number; displayName: string }[]>('GET', '/dev/accounts').then(setAccounts, (err) =>
      setError(err instanceof ApiError && err.status === 404 ? 'Sign-in is not set up on this server yet.' : err.message),
    );
  }, []);
  return (
    <div className="page signin">
      <h1>Graywatch</h1>
      <p>Development sign-in: choose who you are.</p>
      {error && <p className="error">{error}</p>}
      <div className="buttons">
        {accounts?.map((a) => (
          <button
            key={a.accountId}
            onClick={async () => {
              session.forget();
              await api('POST', '/dev/signin', { accountId: a.accountId });
              onDone();
            }}
          >
            {a.displayName}
          </button>
        ))}
      </div>
    </div>
  );
}
