/*
 * The welcome window a player sees after signing in, until they tick
 * "Don't show this again" (the account page turns it back on). Once a
 * browser tab has shown it, that tab does not show it again. Closing it
 * leaves them on their campaigns.
 */

import { useEffect, useState } from 'react';
import { api, type Me } from '../api';

const SEEN = 'graywatch.welcomed';

/** Whether this tab should open the window for this account. */
export const welcomeDue = (me: Me) => me.showWelcome && sessionStorage.getItem(SEEN) !== String(me.accountId);

export function Welcome({ me, onClose }: { me: Me; onClose: (changed: boolean) => void }) {
  const [hide, setHide] = useState(false);
  const close = async () => {
    sessionStorage.setItem(SEEN, String(me.accountId));
    if (hide) await api('PUT', '/account/welcome', { showWelcome: false }).catch(() => undefined);
    onClose(hide);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && void close();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  return (
    <div className="hp-backdrop ask-backdrop" onPointerDown={(e) => e.target === e.currentTarget && void close()}>
      <div className="hp-modal welcome-modal" role="dialog" aria-label="Welcome to Graywatch">
        <h2>Welcome to Graywatch</h2>
        <p>A table for fifth-edition games: maps, characters and fights, with as much or as little of the rules handled for you as your table likes.</p>
        <p>
          Your campaigns and characters are on your home page. New here? The{' '}
          <a href="#/help" onClick={() => void close()}>
            help pages
          </a>{' '}
          explain how play works.
        </p>
        <div className="welcome-foot">
          <label className="welcome-hide">
            <input type="checkbox" checked={hide} onChange={(e) => setHide(e.currentTarget.checked)} />
            Don&rsquo;t show this again
          </label>
          <button className="primary" autoFocus onClick={() => void close()}>
            To my campaigns
          </button>
        </div>
      </div>
    </div>
  );
}
