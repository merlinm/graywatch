/*
 * The site admin: unlocked in this browser by the server's admin token
 * (GRAYWATCH_ADMIN_TOKEN), it lists the players and can ban them or sign in
 * as one; a banner then leads back to the admin's own account.
 */

import { useEffect, useMemo, useState } from 'react';
import { ApiError, api, session } from './api';
import { ask } from './dialog';
import { useMenuBox } from './nav';

export interface AdminState {
  /** The server has an admin token at all. */
  enabled: boolean;
  /** This browser has unlocked it. */
  admin: boolean;
  /** Signed in as a player by the admin, the admin's own sign-in kept aside. */
  impersonating: boolean;
}

export const NO_ADMIN: AdminState = { enabled: false, admin: false, impersonating: false };

export async function loadAdmin(): Promise<AdminState> {
  try {
    return { enabled: true, ...(await api<{ admin: boolean; impersonating: boolean }>('GET', '/admin/me')) };
  } catch {
    return NO_ADMIN;
  }
}

/* Another account's sign-in: this tab's session and open pages start afresh. */
function freshStart(hash: string) {
  session.forget();
  location.hash = hash;
  location.reload();
}

export async function backToAdmin() {
  await api('POST', '/admin/return');
  freshStart('#/admin');
}

/** The top bar's Admin menu, once unlocked. */
export function AdminMenu({ onChange }: { onChange(): void }) {
  const box = useMenuBox();
  const close = () => box.current && (box.current.open = false);
  return (
    <details ref={box} className="nav-menu admin-menu">
      <summary>Admin</summary>
      <div className="nav-menu-list" role="menu">
        <a role="menuitem" href="#/admin" onClick={close}>
          Players
        </a>
        <button
          role="menuitem"
          className="link"
          onClick={async () => {
            close();
            await api('POST', '/admin/lock');
            onChange();
          }}
        >
          Lock admin
        </button>
      </div>
    </details>
  );
}

/** While signed in as a player: who, and the way back. */
export function ActingBanner({ name, floating = false }: { name: string; floating?: boolean }) {
  return (
    <div className={`acting-banner ${floating ? 'floating' : ''}`} role="status">
      Signed in as <b>{name}</b> by the admin
      <button className="link" onClick={() => void backToAdmin()}>
        Back to my account
      </button>
    </div>
  );
}

interface Account {
  accountId: number;
  displayName: string;
  emails: string[];
  created: string;
  lastSeen: string | null;
  banned: string | null;
  campaigns: number;
  characters: number;
  you: boolean;
}

/* A short date: the year only when it is not this one. */
const when = (t: string | null) => {
  if (!t) return '—';
  const d = new Date(t);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: '2-digit' } : {}) });
};

/** #/admin: the unlock, then the players. */
export function AdminPage({ state, onChange }: { state: AdminState | null; onChange(): void }) {
  if (!state) return <p>Loading…</p>;
  if (!state.enabled)
    return (
      <div className="page admin-page">
        <h1>Admin</h1>
        <p className="muted">Not available.</p>
      </div>
    );
  return state.admin ? <Players /> : <Unlock onChange={onChange} />;
}

function Unlock({ onChange }: { onChange(): void }) {
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="page admin-page">
      <h1>Admin</h1>
      <form
        className="card admin-unlock"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api('POST', '/admin/unlock', { token });
            setToken('');
            onChange();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label htmlFor="admin-token">Token</label>
        <input id="admin-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} autoFocus />
        <button className="primary" disabled={busy || !token.trim()}>
          Unlock
        </button>
        {error && <p className="error">{error}</p>}
        <p className="muted small">This browser stays unlocked for 12 hours, or until you lock it from the Admin menu.</p>
      </form>
    </div>
  );
}

function Players() {
  const [list, setList] = useState<Account[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const load = () =>
    api<Account[]>('GET', '/admin/accounts').then(setList, (err) =>
      setError(err instanceof ApiError && err.status === 403 ? 'Admin is locked: reload the page.' : err.message),
    );
  useEffect(() => {
    void load();
  }, []);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (list ?? []).filter(
      (a) => !f || a.displayName.toLowerCase().includes(f) || a.emails.some((e) => e.toLowerCase().includes(f)) || String(a.accountId) === f,
    );
  }, [list, filter]);

  const ban = async (a: Account, banned: boolean) => {
    if (
      banned &&
      !(await ask({
        title: `Ban ${a.displayName}?`,
        body: 'They are signed out everywhere at once and cannot sign in again until unbanned. Their characters and campaigns stay as they are.',
        ok: 'Ban',
        danger: true,
      }))
    )
      return;
    try {
      await api('POST', `/admin/accounts/${a.accountId}/ban`, { banned });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const actAs = async (a: Account) => {
    if (
      !(await ask({
        title: `Sign in as ${a.displayName}?`,
        body: 'You see and do everything as them, until you go back to your own account from the banner.',
        ok: 'Sign in as them',
      }))
    )
      return;
    try {
      await api('POST', `/admin/accounts/${a.accountId}/impersonate`);
      freshStart('#/');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="page admin-page">
      <h1>Players</h1>
      {error && <p className="error">{error}</p>}
      <div className="admin-tools">
        <input
          type="search"
          placeholder="Find by name, email or number"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Find a player"
        />
        {list && (
          <span className="muted">
            {list.length} accounts · {list.filter((a) => a.banned).length} banned
          </span>
        )}
      </div>
      {list === null ? (
        !error && <p>Loading…</p>
      ) : (
        <div className="card">
          <table className="admin-players">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Email</th>
                <th>Joined</th>
                <th>Seen</th>
                <th title="Campaigns, as GM or player">Games</th>
                <th title="Characters">Chars</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.accountId} className={a.banned ? 'banned' : ''}>
                  <td>{a.accountId}</td>
                  <td>
                    {a.displayName}
                    {a.you && <small className="muted"> (you)</small>}
                    {a.banned && <small className="admin-banned"> banned {when(a.banned)}</small>}
                  </td>
                  <td>{a.emails.join(', ') || <span className="muted">—</span>}</td>
                  <td>{when(a.created)}</td>
                  <td>{when(a.lastSeen)}</td>
                  <td>{a.campaigns}</td>
                  <td>{a.characters}</td>
                  <td className="admin-actions">
                    {!a.you && !a.banned && (
                      <button className="link" onClick={() => void actAs(a)}>
                        Sign in as
                      </button>
                    )}
                    {a.banned ? (
                      <button className="link" onClick={() => void ban(a, false)}>
                        Unban
                      </button>
                    ) : (
                      !a.you && (
                        <button className="link danger" onClick={() => void ban(a, true)}>
                          Ban
                        </button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
