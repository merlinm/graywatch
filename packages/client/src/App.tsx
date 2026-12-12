/* Sign-in and the pages; routes live in the URL hash: #/, #/character/N, #/character/N/sheet, #/campaign/N, #/campaign/N/tokens, #/invite/CODE, #/scene/C/S, #/spells, #/classes[/X], #/races[/X], #/feats, #/items, #/monsters (GMs). */

import { TokenLibraryPage } from './tokens/TokenLibraryPage';
import { SpellLibrary } from './scene/SpellLibrary';
import { ClassLibraryPage, FeatLibraryPage, RaceLibraryPage } from './LorePages';
import { ItemLibraryPage } from './ItemLibraryPage';
import { MonsterLibraryPage } from './MonsterLibraryPage';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, session, type Me } from './api';
import { CampaignPage, InvitePage } from './campaign/CampaignPage';
import { CharacterPage } from './character/CharacterPage';
import { Home } from './home/Home';
import { ScenePage } from './scene/ScenePage';
import { CharacterSheetPage } from './character/CharacterSheetPage';
import { TopNav, crumbsFor } from './nav';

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
  const character = /^#\/character\/(\d+)$/.exec(hash);
  const campaign = /^#\/campaign\/(\d+)$/.exec(hash);
  const tokens = /^#\/campaign\/(\d+)\/tokens$/.exec(hash);
  const lore = /^#\/(classes|races)(?:\/([a-z0-9-]+))?$/.exec(hash);
  const invite = /^#\/invite\/([\w-]+)$/.exec(hash);
  const signOut = async () => {
    await api('POST', '/signout');
    session.forget();
    setMe(null);
  };
  return (
    <div className="shell">
      <TopNav me={me} crumbs={crumbsFor(hash, me)} onSignOut={signOut} />
      <main className="shell-main">
        {fullSheet ? (
          <CharacterSheetPage key={hash} me={me} characterId={Number(fullSheet[1])} />
        ) : character ? (
          <CharacterPage key={hash} me={me} characterId={Number(character[1])} />
        ) : campaign ? (
          <CampaignPage key={hash} me={me} campaignId={Number(campaign[1])} reloadMe={load} />
        ) : tokens ? (
          <TokenLibraryPage key={hash} campaignId={Number(tokens[1])} />
        ) : lore ? (
          lore[1] === 'classes' ? (
            <ClassLibraryPage key={hash} classSlug={lore[2]} />
          ) : (
            <RaceLibraryPage key={hash} raceSlug={lore[2]} />
          )
        ) : hash === '#/monsters' && me.campaigns.some((c) => c.role === 'gm') ? (
          <MonsterLibraryPage />
        ) : hash === '#/items' ? (
          <ItemLibraryPage />
        ) : hash === '#/feats' ? (
          <FeatLibraryPage />
        ) : hash === '#/spells' ? (
          <div className="page spells-page">
            <h1>Spell library</h1>
            <div className="card">
              <SpellLibrary />
            </div>
          </div>
        ) : invite ? (
          <InvitePage code={invite[1]!} reloadMe={load} />
        ) : (
          <Home me={me} />
        )}
      </main>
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
