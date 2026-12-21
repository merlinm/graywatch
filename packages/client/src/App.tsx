/* Sign-in and the pages; routes live in the URL hash: #/, #/admin, #/character/N, #/character/N/story (opened at Name & story), #/character/N/sheet, #/campaign/N, #/campaign/N/tokens, #/invite/CODE, #/scene/C/S, #/maps, #/map/A/M, #/pictures, #/spells, #/classes[/X], #/races[/X], #/feats, #/items, #/monsters, #/campaigns, #/help[/G[/S]], #/about (signed out too). */

import { TokenLibraryPage } from './tokens/TokenLibraryPage';
import { SpellLibrary } from './scene/SpellLibrary';
import { ClassLibraryPage, FeatLibraryPage, RaceLibraryPage } from './LorePages';
import { MyClassPage, MyClassView } from './character/MyClasses';
import { HomebrewPage } from './character/Homebrew';
import { ItemLibraryPage } from './ItemLibraryPage';
import { MonsterLibraryPage } from './MonsterLibraryPage';
import { useCallback, useEffect, useState } from 'react';
import { DialogHost } from './dialog';
import { ApiError, api, session, type Me } from './api';
import { CampaignPage, InvitePage } from './campaign/CampaignPage';
import { CharacterPage } from './character/CharacterPage';
import { Home } from './home/Home';
import { justSignedIn, signingIn, Welcome } from './home/Welcome';
import { ScenePage } from './scene/ScenePage';
import { CharacterSheetPage } from './character/CharacterSheetPage';
import { TopNav, crumbsFor } from './nav';
import { MapEditorPage } from './maps/MapEditorPage';
import { MapsPage } from './maps/MapsPage';
import { PicturesPage } from './pictures/PicturesPage';
import { CampaignLibraryPage } from './CampaignLibraryPage';
import { AccountPage, unchosenName } from './AccountPage';
import { CrestBadge } from './Crest';
import { HelpPage } from './help/HelpPage';
import { AboutPage } from './AboutPage';
import { AdminItems, AdminPage, loadAdmin, type AdminState } from './admin';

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
  /* Straight from the sign-in screen: the welcome window opens (if the account keeps it). */
  const [greet, setGreet] = useState(false);

  const load = useCallback(async () => {
    try {
      setMe(await api<Me>('GET', '/me'));
      if (justSignedIn()) setGreet(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setMe(null);
      else setError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, hash]);
  /* The site admin: whether this browser has unlocked it, and is signed in as a player by it. */
  const [admin, setAdmin] = useState<AdminState | null>(null);
  const reloadAdmin = useCallback(() => void loadAdmin().then(setAdmin), []);
  const signedIn = me?.accountId;
  useEffect(() => {
    if (signedIn) reloadAdmin();
  }, [signedIn, reloadAdmin]);
  /* Signed in as a player by the admin: the account's name shows red, here and on the map. */
  const acting = !!admin?.impersonating;
  useEffect(() => {
    document.documentElement.classList.toggle('acting', acting);
  }, [acting]);

  if (error) return <p className="error">{error}</p>;
  if (me === undefined) return <p>Loading…</p>;
  if (me === null) return hash === '#/about' ? <AboutPage signedOut /> : <SignIn onDone={load} />;

  const signOut = async () => {
    await api('POST', '/signout');
    session.forget();
    setGreet(false);
    setAdmin(null);
    setMe(null);
  };
  /* The Admin rows of the menu under the name, where this browser has unlocked it. */
  const adminRows = admin?.admin || admin?.impersonating ? (close: () => void) => <AdminItems state={admin} onChange={reloadAdmin} close={close} /> : null;
  /* Straight from signing in (or asked for): the welcome window, over whatever page the sign-in came back to, the map too. */
  const welcome = (hash === '#/welcome' || (greet && me.showWelcome)) && (
    <Welcome
      me={me}
      onClose={(changed) => {
        setGreet(false);
        if (changed) void load();
      }}
    />
  );
  const scene = /^#\/scene\/(\d+)\/(\d+)$/.exec(hash);
  /* The full-window pages draw their own frame; the confirm window goes with them, or their questions are never shown. */
  if (scene)
    return (
      <>
        <ScenePage key={hash} me={me} campaignId={Number(scene[1])} sceneId={Number(scene[2])} onSignOut={signOut} admin={adminRows} />
        {welcome}
        <DialogHost />
      </>
    );
  const mapPage = /^#\/map\/(\d+)\/(\d+)$/.exec(hash);
  if (mapPage)
    return (
      <>
        <MapEditorPage key={hash} owner={Number(mapPage[1])} mapId={Number(mapPage[2])} />
        {welcome}
        <DialogHost />
      </>
    );
  const fullSheet = /^#\/character\/(\d+)\/sheet$/.exec(hash);
  const character = /^#\/character\/(\d+)(\/story)?$/.exec(hash);
  const campaign = /^#\/campaign\/(\d+)$/.exec(hash);
  const tokens = /^#\/campaign\/(\d+)\/tokens$/.exec(hash);
  const lore = /^#\/(classes|races)(?:\/([a-z0-9-]+))?(?:\/([a-z0-9-]+))?$/.exec(hash);
  /* A homebrew class managed on the Homebrew page. */
  const homebrewClass = /^#\/homebrew\/classes\/([a-z0-9-]+)$/.exec(hash);
  const invite = /^#\/invite\/([\w-]+)$/.exec(hash);
  const help = /^#\/help(?:\/([a-z-]+)(?:\/([a-z-]+))?)?$/.exec(hash);
  return (
    <div className="shell">
      <TopNav me={me} crumbs={crumbsFor(hash, me)} onSignOut={signOut} admin={adminRows} />
      <main className="shell-main">
        {unchosenName(me.displayName) && hash !== '#/account' && (
          <p className="choose-name">
            Other players see you as “{me.displayName}”. <a href="#/account">Choose your name</a>
          </p>
        )}
        {hash === '#/account' ? (
          <AccountPage me={me} reloadMe={load} />
        ) : hash === '#/admin' ? (
          <AdminPage state={admin} onChange={reloadAdmin} />
        ) : fullSheet ? (
          <CharacterSheetPage key={hash} me={me} characterId={Number(fullSheet[1])} />
        ) : character ? (
          <CharacterPage key={hash} me={me} characterId={Number(character[1])} reloadMe={load} {...(character[2] ? { tab: 'story' } : {})} />
        ) : campaign ? (
          <CampaignPage key={hash} me={me} campaignId={Number(campaign[1])} reloadMe={load} />
        ) : tokens ? (
          <TokenLibraryPage key={hash} campaignId={Number(tokens[1])} />
        ) : lore ? (
          lore[1] === 'classes' && lore[2] === 'yours' && lore[3] ? (
            <MyClassView key={hash} classKey={lore[3]} />
          ) : lore[1] === 'classes' ? (
            <ClassLibraryPage key={hash} classSlug={lore[2]} />
          ) : (
            <RaceLibraryPage key={hash} raceSlug={lore[2]} />
          )
        ) : homebrewClass ? (
          <MyClassPage key={hash} classKey={homebrewClass[1]!} />
        ) : hash === '#/homebrew' ? (
          <HomebrewPage />
        ) : hash === '#/monsters' ? (
          <MonsterLibraryPage />
        ) : hash === '#/campaigns' ? (
          <CampaignLibraryPage me={me} />
        ) : hash === '#/maps' ? (
          <MapsPage />
        ) : hash === '#/pictures' ? (
          <PicturesPage />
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
        ) : hash === '#/about' ? (
          <AboutPage />
        ) : help ? (
          <HelpPage guide={help[1]} section={help[2]} />
        ) : invite ? (
          <InvitePage code={invite[1]!} reloadMe={load} />
        ) : (
          <Home me={me} reloadMe={load} />
        )}
      </main>
      {welcome}
      <DialogHost />
    </div>
  );
}

/*
 * Sign-in: with Google where the server has it set up, and the development
 * sign-in (pick an account) only where the server allows it. Coming back
 * from Google, the page asked for (an invite, say) opens again.
 */
function SignIn({ onDone }: { onDone: () => void }) {
  const [methods, setMethods] = useState<{ google: boolean; dev: boolean } | null>(null);
  const [accounts, setAccounts] = useState<{ accountId: number; displayName: string }[] | null>(null);
  const [error, setError] = useState<string | null>(() => new URLSearchParams(location.search).get('signin_error'));
  useEffect(() => {
    /* A failed Google sign-in comes back with its reason in the address: show it once, then tidy the address. */
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    api<{ google: boolean; dev: boolean }>('GET', '/auth/methods').then(
      (m) => {
        setMethods(m);
        if (m.dev) api<{ accountId: number; displayName: string }[]>('GET', '/dev/accounts').then(setAccounts, (err) => setError((err as Error).message));
      },
      (err) => setError((err as Error).message),
    );
  }, []);
  const next = location.hash.replace(/^#/, '') || '/';
  return (
    <div className="page signin">
      <h1>
        <CrestBadge className="signin-crest" />
      </h1>
      {error && <p className="error">Sign-in failed: {error}</p>}
      {methods && !methods.google && !methods.dev && <p className="error">Sign-in is not set up on this server yet.</p>}
      {methods?.google && (
        <p>
          <a
            className="button primary google-signin"
            href={`/api/auth/google?next=${encodeURIComponent(next)}`}
            onClick={() => {
              session.forget();
              signingIn();
            }}
          >
            Sign in with Google
          </a>
        </p>
      )}
      {methods?.dev && (
        <>
          <p>Development sign-in: choose who you are.</p>
          <div className="buttons">
            {accounts?.map((a) => (
              <button
                key={a.accountId}
                onClick={async () => {
                  session.forget();
                  signingIn();
                  await api('POST', '/dev/signin', { accountId: a.accountId });
                  onDone();
                }}
              >
                {a.displayName}
              </button>
            ))}
          </div>
        </>
      )}
      <p className="muted small">
        <a href="#/about">About</a> · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a>
      </p>
    </div>
  );
}
