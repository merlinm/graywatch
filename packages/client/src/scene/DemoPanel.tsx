/*
 * The demo battle, on its map: a hint the first time it is the newcomer's
 * move, and the end of the fight (won or lost) with the ways on: the same
 * battle again, the other side, or back to their campaigns. Shown only on
 * the account's own demo scene.
 */

import { isAlive, type Board } from '@graywatch/engine';
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { PartyPicker, type Demo, type DemoInfo } from '../home/Welcome';

/** The account's demo, if this scene is it. */
export function useDemo(campaignId: number, sceneId: number): DemoInfo | null {
  const [info, setInfo] = useState<DemoInfo | null>(null);
  useEffect(() => {
    let live = true;
    api<DemoInfo>('GET', '/demo')
      .then((i) => live && setInfo(i.demo?.campaignId === campaignId && i.demo.sceneId === sceneId ? i : null))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [campaignId, sceneId]);
  return info;
}

/** Who is still on their feet: the fight is over when one side has nobody. */
export function demoOutcome(board: Board | null): 'won' | 'lost' | null {
  if (!board) return null;
  const up = (side: string) => Object.values(board.creatures).some((c) => c.side === side && isAlive(c) && c.hp > 0);
  if (!up('foe')) return 'won';
  if (!up('party')) return 'lost';
  return null;
}

const HINT = (campaignId: number) => `graywatch.demoHint.${campaignId}`;

/** A few words on how to play, once per demo, at the newcomer's first move. */
export function DemoHint({ demo, name, onHelp }: { demo: Demo; name: string | null; onHelp: () => void }) {
  const [shown, setShown] = useState(() => localStorage.getItem(HINT(demo.campaignId)) !== null);
  if (shown) return null;
  const done = () => {
    localStorage.setItem(HINT(demo.campaignId), '1');
    setShown(true);
  };
  const gm = demo.side === 'gm';
  return (
    <aside className="demo-hint" role="note" aria-label="How to play">
      <h3>{gm ? 'The raiders’ move' : `Your turn${name ? `, ${name.split(' ')[0]}` : ''}`}</h3>
      {gm ? (
        <ul>
          <li>Each raider acts on its own turn, marked in the strip along the top.</li>
          <li>Drag it to move; drag it onto a hero to walk up and strike. Its attacks are in the panel on the left.</li>
          <li>
            <b>End turn</b> passes play on. The party plays itself, a moment apart.
          </li>
        </ul>
      ) : (
        <ul>
          <li>Drag your token to move; the shading shows how far you can still go.</li>
          <li>Drag onto a raider to walk up and strike it, or pick an attack or spell on the left and then click its target.</li>
          <li>
            <b>End turn</b> when you are done. Your friends and the raiders play themselves, a moment apart.
          </li>
        </ul>
      )}
      <div className="demo-hint-foot">
        {gm && (
          <button className="link" onClick={onHelp}>
            What is everything on this screen?
          </button>
        )}
        <button className="primary" autoFocus onClick={done}>
          Got it
        </button>
      </div>
    </aside>
  );
}

/** The fight is over: how it went, and what next. */
export function DemoEnd({ info, outcome, onClose, onExplore }: { info: DemoInfo; outcome: 'won' | 'lost'; onClose: () => void; onExplore: () => void }) {
  const demo = info.demo!;
  const [pick, setPick] = useState(demo.pick ?? 0);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async (side: 'player' | 'gm', p = pick) => {
    setBusy(true);
    setError(null);
    try {
      const d = await api<Demo>('POST', '/demo', side === 'player' ? { side, pick: p } : { side });
      location.hash = `#/scene/${d.campaignId}/${d.sceneId}`;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not set up the battle; try again.');
      setBusy(false);
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  const gm = demo.side === 'gm';
  const heroesWon = outcome === 'won';
  const title = gm ? (heroesWon ? 'The party takes the lookout' : 'The raiders hold the lookout') : heroesWon ? 'Victory!' : 'The party has fallen';
  const words = heroesWon
    ? gm
      ? 'The last raider is down. As the GM you lose most fights: the story is the win.'
      : 'The last raider is down and the lookout’s fire goes out.'
    : gm
      ? 'Every hero is down. Well played, though a real table may want a gentler GM.'
      : 'Every hero is down. Raiders are tougher than they look; try another of the party, or a different plan.';
  return (
    <div className="hp-backdrop ask-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="hp-modal welcome-modal demo-end" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        <p>{words}</p>
        {picking ? (
          <>
            <p className="small">Pick one of the party to play; the others and the raiders are played for you.</p>
            <PartyPicker party={info.party} pick={pick} onPick={setPick} />
            <div className="welcome-actions">
              <button className="primary" disabled={busy} onClick={() => void start('player')}>
                Play {info.party[pick]?.name.split(' ')[0]}
              </button>
              <button className="link" disabled={busy} onClick={() => setPicking(false)}>
                Back
              </button>
            </div>
          </>
        ) : (
          <div className="welcome-actions">
            <button className="primary" autoFocus disabled={busy} onClick={() => void start(demo.side)}>
              Play again{gm ? ' as the GM' : ` as ${info.party[demo.pick ?? 0]?.name.split(' ')[0] ?? 'before'}`}
            </button>
            {gm ? (
              <button disabled={busy} onClick={() => setPicking(true)}>
                Switch sides: play a hero
              </button>
            ) : (
              <>
                <button disabled={busy} onClick={() => setPicking(true)}>
                  Play someone else
                </button>
                <button disabled={busy} onClick={() => void start('gm')}>
                  Switch sides: run the raiders
                </button>
              </>
            )}
          </div>
        )}
        {busy && <p className="muted small">Setting up the battle…</p>}
        {error && <p className="error">{error}</p>}
        <div className="welcome-foot">
          <button className="link" disabled={busy} onClick={onExplore}>
            Look over the battlefield
          </button>
          <button disabled={busy} onClick={() => (location.hash = '#/')}>
            To my campaigns
          </button>
        </div>
      </div>
    </div>
  );
}
