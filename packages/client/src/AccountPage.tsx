/*
 * The account page. One setting for now: the name every other player sees,
 * the account's own choice (not the sign-in provider's), unique on the
 * server.
 */

import { useState } from 'react';
import { ApiError, api, type Me } from './api';

/* A new account's name until its player chooses one. */
export const unchosenName = (name: string) => /^Adventurer( \d+)?$/.test(name);

export function AccountPage({ me, reloadMe }: { me: Me; reloadMe: () => void }) {
  const [name, setName] = useState(me.displayName);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api<{ displayName: string }>('PUT', '/account', { displayName: name });
      setName(r.displayName);
      setNote({ error: false, text: 'Saved.' });
      reloadMe();
    } catch (err) {
      setNote({ error: true, text: err instanceof ApiError ? err.message : 'Could not save; try again.' });
    } finally {
      setBusy(false);
    }
  };
  const tidy = name.trim().replace(/\s+/g, ' ');
  return (
    <div className="page account-page">
      <h1>Your account</h1>
      <section className="card">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="field">
            Your name
            <input value={name} maxLength={40} autoComplete="nickname" onChange={(e) => setName(e.currentTarget.value)} />
          </label>
          <p className="muted small">
            Everyone you play with sees this name: in campaigns, on the map and in the log. Nobody else on Graywatch can have it. It is not the name from your
            Google account, which other players never see. 3 to 24 letters, digits, spaces and - _ . '
          </p>
          <div className="row-actions">
            <button className="primary" disabled={busy || tidy === me.displayName || tidy.length < 3}>
              Save
            </button>
            {note && <span className={note.error ? 'error' : 'muted'}>{note.text}</span>}
          </div>
        </form>
      </section>
    </div>
  );
}
