/*
 * The GM's Discord card on the campaign page: paste a channel's webhook
 * address and pick what goes there (chat, dice rolls, whose turn it is).
 * The address is never shown back, only the webhook's number.
 */

import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

interface Discord {
  webhookId: string | null;
  chat: boolean;
  rolls: boolean;
  turns: boolean;
  error: string | null;
}

const CHOICES = [
  ['chat', 'Chat', 'The table’s chat goes to the channel (and is hidden in the game’s log)'],
  ['rolls', 'Dice rolls', 'Open rolls go to the channel; secret rolls never do'],
  ['turns', 'Turns', 'Each turn in combat is announced (not for hidden creatures)'],
] as const;

export function DiscordCard({ campaignId }: { campaignId: number }) {
  const [d, setD] = useState<Discord | null>(null);
  const [url, setUrl] = useState('');
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const path = `/campaigns/${campaignId}/discord`;

  const load = useCallback(async () => setD(await api<Discord>('GET', path)), [path]);
  useEffect(() => {
    void load().catch((err) => setNote((err as Error).message));
  }, [load]);

  const run = async (f: () => Promise<string | null | void>) => {
    setBusy(true);
    try {
      setNote((await f()) ?? null);
      await load();
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = (webhookUrl: string | null, c: Pick<Discord, 'chat' | 'rolls' | 'turns'>) =>
    run(async () => {
      await api('PUT', path, { webhookUrl, chat: c.chat, rolls: c.rolls, turns: c.turns });
      setUrl('');
      setEditing(false);
    });

  if (!d) return null;
  const set = !!d.webhookId;
  return (
    <section className="card camp-discord">
      <h3>Discord</h3>
      {set && !editing ? (
        <>
          <p className="small">
            Posting to webhook <code>{d.webhookId}</code>.{' '}
            <button className="link" disabled={busy} onClick={() => setEditing(true)}>
              Change
            </button>{' '}
            ·{' '}
            <button
              className="link"
              disabled={busy}
              onClick={() => run(async () => (await api<{ error: string | null }>('POST', `${path}/test`)).error ?? 'Sent a test message.')}
            >
              Send a test
            </button>{' '}
            ·{' '}
            <button className="link danger-link" disabled={busy} onClick={() => save('', d)}>
              Remove
            </button>
          </p>
          <div className="discord-choices">
            {CHOICES.map(([k, label, title]) => (
              <label key={k} className="check" title={title}>
                <input type="checkbox" checked={d[k]} disabled={busy} onChange={(e) => save(null, { ...d, [k]: e.target.checked })} /> {label}
              </label>
            ))}
          </div>
          {d.error && <p className="error small">Last post failed: {d.error}</p>}
        </>
      ) : (
        <form
          className="discord-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) void save(url.trim(), d);
          }}
        >
          <p className="muted small">
            Send the table’s chat (and, if you like, rolls and turns) to a Discord channel. In Discord: the channel’s settings → Integrations → Webhooks → New
            Webhook → Copy Webhook URL, and paste it here.
          </p>
          <div className="row-actions">
            <input
              aria-label="Discord webhook URL"
              placeholder="https://discord.com/api/webhooks/…"
              value={url}
              autoComplete="off"
              onChange={(e) => setUrl(e.target.value)}
            />
            <button type="submit" className="primary" disabled={busy || !url.trim()}>
              {set ? 'Replace' : 'Connect'}
            </button>
            {editing && (
              <button type="button" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
      {note && <p className="small muted">{note}</p>}
    </section>
  );
}
