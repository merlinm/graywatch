/*
 * The welcome window a player sees after signing in, until they tick
 * "Don't show this again" (the account page turns it back on; the Help
 * menu opens it any time). Its main offer is the demo battle: the
 * account's own private fight, as one of the party or as the GM, the bot
 * playing the other side; continued, or started over. It opens once per
 * sign-in (a new tab counts as one): reloading the page does not bring it
 * back. Closing it leaves the player on their campaigns.
 */

import { useEffect, useState } from 'react';
import { ApiError, api, type Me } from '../api';

/*
 * The window opens only straight after signing in on the sign-in screen:
 * the screen marks this tab as it signs in (Google's round trip keeps the
 * tab's session storage), and the first account loaded after takes the
 * mark away. A new tab, a reload or a visit while signed in has no mark.
 */
const SIGNING_IN = 'graywatch.signingIn';

/** The sign-in screen, as it signs in. */
export const signingIn = () => sessionStorage.setItem(SIGNING_IN, '1');

/** Whether this tab has just signed in; asking takes the mark away. */
export const justSignedIn = (): boolean => {
  const was = sessionStorage.getItem(SIGNING_IN) === '1';
  sessionStorage.removeItem(SIGNING_IN);
  return was;
};

export interface Demo {
  campaignId: number;
  sceneId: number;
  side: 'player' | 'gm';
  /** As a player: which of the party is theirs. */
  pick?: number;
  /** Missing: 5e. */
  ruleset?: 'talents';
  /** By the Graywatch ruleset: everyone's level. */
  level?: number;
}
export interface DemoInfo {
  demo: Demo | null;
  party: { pick: number; name: string; role: string }[];
  about: string;
  /** The battle by the Graywatch ruleset. */
  graywatch: { party: DemoInfo['party']; about: string; levels: number[] };
}

/** What a new battle asks the server for. */
export const newDemo = (side: Demo['side'], pick: number, level?: number) => ({
  side,
  ...(side === 'player' ? { pick } : {}),
  ...(level ? { ruleset: 'talents' as const, level } : {}),
});

/** The ready-made party, to choose one to play. */
export function PartyPicker({ party, pick, onPick }: { party: DemoInfo['party']; pick: number; onPick: (pick: number) => void }) {
  return (
    <div className="welcome-party" role="radiogroup" aria-label="Your character">
      {party.map((c) => (
        <label key={c.pick} className={`welcome-pick${pick === c.pick ? ' on' : ''}`}>
          <input type="radio" name="demo-pick" checked={pick === c.pick} onChange={() => onPick(c.pick)} />
          <b>{c.name}</b>
          <span className="muted small">{c.role}</span>
        </label>
      ))}
    </div>
  );
}

function LevelPicker({ levels, level, onLevel }: { levels: number[]; level: number; onLevel: (level: number) => void }) {
  return (
    <label>
      Level{' '}
      <select value={level} onChange={(e) => onLevel(Number(e.target.value))}>
        {levels.map((l) => (
          <option key={l}>{l}</option>
        ))}
      </select>
    </label>
  );
}

/** Which rules the battle is played by, and by the Graywatch ones, at which level. `level`: null is 5e. */
export function DemoRules({ levels, level, onLevel }: { levels: number[]; level: number | null; onLevel: (level: number | null) => void }) {
  return (
    <div className="welcome-rules">
      <label>
        Ruleset{' '}
        <select value={level === null ? '' : 'talents'} onChange={(e) => onLevel(e.target.value ? levels[0]! : null)}>
          <option value="">5e</option>
          <option value="talents">Graywatch</option>
        </select>
      </label>
      {level !== null && <LevelPicker levels={levels} level={level} onLevel={onLevel} />}
    </div>
  );
}

export function Welcome({ me, onClose }: { me: Me; onClose: (changed: boolean) => void }) {
  const [hide, setHide] = useState(false);
  const [info, setInfo] = useState<DemoInfo | null>(null);
  /* Choosing a side for a new demo: shown at once when there is none, after "Start over" when there is. */
  const [choosing, setChoosing] = useState(false);
  const [pick, setPick] = useState(0);
  /* The ruleset, asked first. By the Graywatch one, everyone's level; null: 5e; undefined: not answered yet. */
  const [level, setLevel] = useState<number | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<DemoInfo>('GET', '/demo')
      .then(setInfo)
      .catch(() => setInfo({ demo: null, party: [], about: '', graywatch: { party: [], about: '', levels: [] } }));
  }, []);
  const close = async (to?: string) => {
    if (hide) await api('PUT', '/account/welcome', { showWelcome: false }).catch(() => undefined);
    if (to) location.hash = to;
    else if (location.hash === '#/welcome') location.hash = '#/';
    onClose(hide);
  };
  const enter = (d: Demo) => void close(`#/scene/${d.campaignId}/${d.sceneId}`);
  const start = async (side: 'player' | 'gm') => {
    setBusy(true);
    setError(null);
    try {
      enter(await api<Demo>('POST', '/demo', newDemo(side, pick, level ?? undefined)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not set up the battle; try again.');
      setBusy(false);
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !busy && void close();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  const demo = info?.demo ?? null;
  /* First the choice, battle or campaigns, side by side and alike; the battle's details only once it is chosen. */
  const [battle, setBattle] = useState(false);
  const offer = level === undefined ? null : level === null ? info : info?.graywatch;
  const picking = info && info.party.length > 0 && (choosing || !demo);
  return (
    <div className="hp-backdrop ask-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && void close()}>
      <div className="hp-modal welcome-modal" role="dialog" aria-label="Welcome to Graywatch">
        <h2>Welcome to Graywatch</h2>
        <p>
          A table for fifth-edition games, and for our own Graywatch rules: maps, characters and fights, with as much or as little of the rules handled for you
          as your table likes.
        </p>
        {!battle ? (
          <div className="welcome-choices">
            <button className="welcome-choice" onClick={() => setBattle(true)}>
              <b>Try a battle</b>
              <span>
                {demo
                  ? 'Pick up your fight where you left it, or start it over.'
                  : 'A short fight on a ready-made map: play one of the party, or run the raiders as the GM. The other side plays itself.'}
              </span>
            </button>
            <button className="welcome-choice" onClick={() => void close('#/')}>
              <b>Go to my campaigns</b>
              <span>Your campaigns and characters, on your home page.</span>
            </button>
          </div>
        ) : (
          <section className="welcome-demo">
            <h3>Try a battle</h3>
            {offer?.about && <p className="muted">{offer.about}</p>}
            {demo && !choosing && (
              <div className="welcome-actions">
                <button className="primary" autoFocus onClick={() => enter(demo)}>
                  Continue the battle ({demo.ruleset ? `Graywatch${demo.level ? `, level ${demo.level}` : ''}, ` : ''}
                  {demo.side === 'gm' ? 'as the GM' : 'as a player'})
                </button>
                <button onClick={() => setChoosing(true)}>Start over…</button>
                <button className="link" onClick={() => setBattle(false)}>
                  Back
                </button>
              </div>
            )}
            {picking && level === undefined && (
              <>
                <p>Which rules would you like to play by?{demo && ' Starting over throws away the battle you have.'}</p>
                <div className="welcome-choices">
                  <button className="welcome-choice" autoFocus onClick={() => setLevel(null)}>
                    <b>5e</b>
                    <span>The fifth-edition rules as you know them: classes, spells and a pack of monsters. Level 3.</span>
                  </button>
                  <button className="welcome-choice" onClick={() => setLevel(info.graywatch.levels[0]!)}>
                    <b>Graywatch</b>
                    <span>
                      Our own rules, still being tried out: talents you buy, and armour that stops part of each hit. Level{' '}
                      {info.graywatch.levels.join(', ').replace(/, (\d+)$/, ' or $1')}.
                    </span>
                  </button>
                </div>
                <button className="link" onClick={() => (demo ? setChoosing(false) : setBattle(false))}>
                  Back
                </button>
              </>
            )}
            {picking && offer && level !== undefined && (
              <>
                <p className="small">
                  Play one of the party: the others and the raiders are played for you. Or run the raiders as the GM, with the party played for you.
                  {demo && ' Starting over throws away the battle you have.'}
                </p>
                {level !== null && (
                  <div className="welcome-rules">
                    <LevelPicker levels={info.graywatch.levels} level={level} onLevel={setLevel} />
                  </div>
                )}
                <PartyPicker party={offer.party} pick={pick} onPick={setPick} />
                <div className="welcome-actions">
                  <button className="primary" disabled={busy} onClick={() => void start('player')}>
                    Play {offer.party[pick]?.name.split(' ')[0]}
                  </button>
                  <button disabled={busy} onClick={() => void start('gm')}>
                    Run it as the GM
                  </button>
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() => {
                      setPick(0);
                      setLevel(undefined);
                    }}
                  >
                    Back
                  </button>
                </div>
                {busy && <p className="muted small">Setting up the battle…</p>}
              </>
            )}
            {!info && <p className="muted small">Loading…</p>}
            {error && <p className="error">{error}</p>}
          </section>
        )}
        <p className="small">
          The{' '}
          <a href="#/help" onClick={() => void close('#/help')}>
            help pages
          </a>{' '}
          explain how play works; this window is under Help any time.
        </p>
        <div className="welcome-foot">
          <label className="welcome-hide">
            <input type="checkbox" checked={hide} onChange={(e) => setHide(e.currentTarget.checked)} />
            Don&rsquo;t show this again
          </label>
        </div>
      </div>
    </div>
  );
}
