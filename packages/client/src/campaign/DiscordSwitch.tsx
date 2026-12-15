/*
 * The GM's Discord switch in the campaign page's heading: a pill whose lamp
 * is lit while the table posts to the campaign's Discord channel (click to
 * pause or go on), and a cog for the settings: the channel's webhook address
 * (never shown back, only its number) and, kind by kind, what goes there.
 */

import { useCallback, useEffect, useState } from 'react';
import { LOG_KINDS, type LogKind } from '@graywatch/engine';
import { api } from '../api';

interface Discord {
  webhookId: string | null;
  active: boolean;
  sends: LogKind[];
  error: string | null;
}

export function DiscordSwitch({ campaignId }: { campaignId: number }) {
  const [d, setD] = useState<Discord | null>(null);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const path = `/campaigns/${campaignId}/discord`;

  const load = useCallback(async () => setD(await api<Discord>('GET', path)), [path]);
  useEffect(() => {
    void load().catch(() => setD(null));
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
  const save = (webhookUrl: string | null, c: Pick<Discord, 'active' | 'sends'>) => {
    /* The switches answer at once; the load after the save puts them right if it failed. */
    if (webhookUrl === null) setD((x) => x && { ...x, active: c.active, sends: c.sends });
    return run(async () => {
      await api('PUT', path, { webhookUrl, active: c.active, sends: c.sends });
      if (webhookUrl !== null) setUrl('');
    });
  };

  if (!d) return null;
  const set = !!d.webhookId;
  const lit = set && d.active;
  return (
    <>
      <span className="discord-switch">
        <button
          className={`open-toggle head-open ${lit ? 'on' : ''} ${d.error && lit ? 'failing' : ''}`}
          aria-pressed={lit}
          disabled={busy}
          title={
            !set
              ? 'Not connected to Discord. Click to set it up.'
              : d.active
                ? `Posting to Discord${d.error ? ` (the last post failed: ${d.error})` : ''}. Click to pause.`
                : 'Discord is paused. Click to go on posting.'
          }
          onClick={() => (set ? void save(null, { ...d, active: !d.active }) : setOpen(true))}
        >
          Discord
        </button>
        <button className="discord-cog" title="Discord settings" aria-label="Discord settings" onClick={() => setOpen(true)}>
          ⚙
        </button>
      </span>
      {open && (
        <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="hp-modal discord-modal" role="dialog" aria-label="Discord settings">
            <h2>Discord</h2>
            {set ? (
              <p className="small">
                Posting to webhook <code>{d.webhookId}</code>.{' '}
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => run(async () => (await api<{ error: string | null }>('POST', `${path}/test`)).error ?? 'Sent a test message.')}
                >
                  Send a test
                </button>{' '}
                ·{' '}
                <button className="link danger-link" disabled={busy} onClick={() => save('', d)}>
                  Disconnect
                </button>
              </p>
            ) : (
              <p className="muted small">
                Post the table to a Discord channel. In Discord: the channel’s settings → Integrations → Webhooks → New Webhook → Copy Webhook URL, and paste it
                here.
              </p>
            )}
            <form
              className="row-actions discord-url"
              onSubmit={(e) => {
                e.preventDefault();
                if (url.trim()) void save(url.trim(), { ...d, active: true });
              }}
            >
              <input
                aria-label="Discord webhook URL"
                placeholder={set ? 'A new webhook URL, to change channel' : 'https://discord.com/api/webhooks/…'}
                value={url}
                autoComplete="off"
                onChange={(e) => setUrl(e.target.value)}
              />
              <button type="submit" className="primary" disabled={busy || !url.trim()}>
                {set ? 'Change' : 'Connect'}
              </button>
            </form>
            {d.error && <p className="error small">Last post failed: {d.error}</p>}
            <fieldset className="discord-kinds" disabled={!set || busy}>
              <legend>What goes to the channel</legend>
              <label className="check discord-on">
                <input type="checkbox" checked={d.active} onChange={(e) => save(null, { ...d, active: e.target.checked })} /> Posting (untick to pause)
              </label>
              {LOG_KINDS.map((k) => (
                <label key={k.kind} className="check" title={k.title}>
                  <input
                    type="checkbox"
                    checked={d.sends.includes(k.kind)}
                    onChange={(e) => save(null, { ...d, sends: e.target.checked ? [...d.sends, k.kind] : d.sends.filter((x) => x !== k.kind) })}
                  />{' '}
                  {k.label}
                </label>
              ))}
            </fieldset>
            <p className="muted small">
              Lines read as in the game’s log, as players see it: secret rolls and hidden creatures never go. Chat and dice rolled by hand go under the
              speaker’s character and its token. While chat goes to Discord, the game’s log hides it unless a player ticks Show chat.
            </p>
            {note && <p className="small muted">{note}</p>}
            <div className="buttons">
              <button onClick={() => setOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
