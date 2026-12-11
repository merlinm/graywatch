/* Sign-in and the pages; routes live in the URL hash: #/, #/character/N, #/character/N/sheet, #/campaign/N, #/invite/CODE, #/scene/C/S. */

import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, session, type Me } from './api';
import { CampaignPage, InvitePage } from './campaign/CampaignPage';
import { CharacterPage } from './character/CharacterPage';
import { Home } from './home/Home';
import { ScenePage } from './scene/ScenePage';
import { CharacterSheetPage } from './character/CharacterSheetPage';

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

  const scene = /^#\/scene\/(\d+)\/(\d+)$/.exec(hash);
  if (scene) return <ScenePage key={hash} me={me} campaignId={Number(scene[1])} sceneId={Number(scene[2])} />;
  const fullSheet = /^#\/character\/(\d+)\/sheet$/.exec(hash);
  if (fullSheet) return <CharacterSheetPage key={hash} me={me} characterId={Number(fullSheet[1])} />;
  const character = /^#\/character\/(\d+)$/.exec(hash);
  const campaign = /^#\/campaign\/(\d+)$/.exec(hash);
  const invite = /^#\/invite\/([\w-]+)$/.exec(hash);
  return (
    <>
      <header className="bar topnav">
        <a href="#/">
          <strong>Graywatch</strong>
        </a>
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
      {character ? (
        <CharacterPage key={hash} me={me} characterId={Number(character[1])} />
      ) : campaign ? (
        <CampaignPage key={hash} me={me} campaignId={Number(campaign[1])} reloadMe={load} />
      ) : invite ? (
        <InvitePage code={invite[1]!} reloadMe={load} />
      ) : (
        <Home me={me} />
      )}
    </>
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
