/*
 * A campaign's Discord channel (gw.campaign_discord). The GM gives a
 * channel's webhook address; after each move the server posts there what
 * the GM picked: the table's chat, dice rolls, whose turn it is. Nothing
 * waits on Discord: posts go out after the move is answered, one channel at
 * a time and in order, waiting when Discord asks the server to slow down.
 * Secret rolls and hidden creatures never go.
 */

import { creatureOf, type SceneState, type World } from '@graywatch/engine';
import type pg from 'pg';
import type { StoredEvent } from './store';
import { sceneView } from './views';

export interface DiscordConfig {
  webhookUrl: string;
  chat: boolean;
  rolls: boolean;
  turns: boolean;
}

/** What one post to a webhook carries: a name to post under and the text. Mentions never ping. */
export interface DiscordMessage {
  username: string;
  content: string;
}

/** Posts one message; the HTTP status back, and how long Discord asks to wait on a 429. */
export type DiscordPost = (url: string, m: DiscordMessage) => Promise<{ status: number; retryAfterMs?: number }>;

export const WEBHOOK_URL = /^https:\/\/((ptb|canary)\.)?discord(app)?\.com\/api\/webhooks\/\d{1,30}\/[A-Za-z0-9_-]{1,100}$/;

/** The webhook's own number, which says which webhook it is without the part that lets one post. */
export const webhookId = (url: string) => /\/webhooks\/(\d+)\//.exec(url)?.[1] ?? '';

const fetchPost: DiscordPost = async (url, m) => {
  const res = await fetch(`${url}?wait=false`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...m, allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status !== 429) return { status: res.status };
  const body = (await res.json().catch(() => ({}))) as { retry_after?: number };
  return { status: 429, retryAfterMs: Math.ceil((body.retry_after ?? 1) * 1000) };
};

/** Discord refuses names with "discord" in them, and longer than 80. */
const asName = (s: string) =>
  s
    .replace(/discord/gi, '')
    .trim()
    .slice(0, 80) || 'Graywatch';
const MAX = 2000;

export interface DiscordRelay {
  /** The channel and choices of a campaign (cached), or null. */
  config(campaignId: number): Promise<DiscordConfig | null>;
  /** The campaign's channel changed: read it again next time. */
  forget(campaignId: number): void;
  /** Posts what a move did, as the campaign's choices say. Never throws. */
  relay(campaignId: number, sceneId: number, events: StoredEvent[]): void;
  /** Posts one message now (the GM's test), and says how it went. */
  test(url: string, m: DiscordMessage): Promise<string | null>;
  /** The last failure posting for the campaign, if its last post failed. */
  lastError(campaignId: number): string | null;
  /** Settles once everything queued has gone (tests). */
  idle(): Promise<void>;
}

export function createDiscordRelay(pool: pg.Pool, post: DiscordPost = fetchPost): DiscordRelay {
  const configs = new Map<number, Promise<DiscordConfig | null>>();
  const names = new Map<string, { name: string; at: number }>();
  const errors = new Map<number, string>();
  let queue: Promise<void> = Promise.resolve();

  const config = (campaignId: number) => {
    let c = configs.get(campaignId);
    if (!c) {
      c = pool
        .query<{ webhook_url: string; chat: boolean; rolls: boolean; turns: boolean }>(
          'SELECT d.webhook_url, d.chat, d.rolls, d.turns FROM gw.campaign_discord d WHERE d.campaign_id = $1',
          [campaignId],
        )
        .then((r) => {
          const x = r.rows[0];
          return x ? { webhookUrl: x.webhook_url, chat: x.chat, rolls: x.rolls, turns: x.turns } : null;
        });
      configs.set(campaignId, c);
      c.catch(() => configs.delete(campaignId));
    }
    return c;
  };

  /** An account's name, kept a few minutes. */
  const nameOf = async (accountId: string) => {
    const k = names.get(accountId);
    if (k && Date.now() - k.at < 300_000) return k.name;
    const n = /^\d+$/.test(accountId)
      ? ((await pool.query<{ display_name: string }>('SELECT a.display_name FROM gw.account a WHERE a.account_id = $1', [Number(accountId)])).rows[0]
          ?.display_name ?? 'someone')
      : 'someone';
    names.set(accountId, { name: n, at: Date.now() });
    return n;
  };

  /** Posts in turn; waits as Discord asks on a 429 (twice at most), and gives up on anything else. */
  const send = async (url: string, m: DiscordMessage): Promise<string | null> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await post(url, m);
        if (r.status >= 200 && r.status < 300) return null;
        if (r.status === 429) {
          await new Promise((res) => setTimeout(res, Math.min(r.retryAfterMs ?? 1000, 30_000)));
          continue;
        }
        return r.status === 404 || r.status === 401 ? 'Discord no longer knows that webhook (deleted?)' : `Discord answered ${r.status}`;
      } catch (err) {
        return `Discord could not be reached (${(err as Error).message})`;
      }
    }
    return 'Discord kept asking to slow down';
  };

  /** What the move says, as posts: chat, rolls and turns as picked, a speaker's lines run together. */
  const messages = async (cfg: DiscordConfig, campaignId: number, sceneId: number, events: StoredEvent[]): Promise<DiscordMessage[]> => {
    const out: DiscordMessage[] = [];
    let scene: { state: SceneState; world: World } | null = null;
    const add = (username: string, line: string) => {
      const last = out[out.length - 1];
      if (last && last.username === username && last.content.length + line.length + 1 <= MAX) last.content += `\n${line}`;
      else out.push({ username, content: line.slice(0, MAX) });
    };
    for (const e of events) {
      const p = e.payload as Record<string, unknown>;
      if (e.type === 'chat.said' && cfg.chat) add(asName(await nameOf(String(p.by))), String(p.text));
      if (cfg.rolls && (e.type === 'dice.rolled' || e.type === 'roll.revealed')) {
        const r = (e.type === 'roll.revealed' ? p.roll : p) as {
          by: string;
          label: string | null;
          expr: string;
          total: number;
          secret: boolean;
          terms: { rolls?: number[]; kept?: number[] }[];
        };
        if (e.type === 'dice.rolled' && r.secret) continue;
        const dice = r.terms.flatMap((t) => (t.rolls ? t.rolls.map((v, i) => (t.kept?.includes(i) ? `${v}` : `~~${v}~~`)) : []));
        add(
          asName(await nameOf(String(r.by))),
          `🎲 ${e.type === 'roll.revealed' ? 'reveals ' : ''}${r.label ? `${r.label}: ` : ''}\`${r.expr}\` → ${dice.length ? `[${dice.join(', ')}] = ` : ''}**${r.total}**`,
        );
      }
      if (e.type === 'turn.started' && cfg.turns) {
        if (!scene) {
          const v = await sceneView(pool, campaignId, sceneId);
          if (!v) continue;
          scene = { state: v.scene, world: { scene: v.scene, characters: v.characters, map: v.map } };
        }
        const id = String(p.creatureId);
        if (scene.state.tokens[id]?.hidden) continue;
        const who = creatureOf(scene.world, id);
        if (who) add('Graywatch', `**Round ${String(p.round)}: ${who.name}'s turn**`);
      }
    }
    return out;
  };

  return {
    config,
    forget: (campaignId) => configs.delete(campaignId),
    relay(campaignId, sceneId, events) {
      if (!events.some((e) => e.type === 'chat.said' || e.type === 'dice.rolled' || e.type === 'roll.revealed' || e.type === 'turn.started')) return;
      queue = queue
        .then(async () => {
          const cfg = await config(campaignId);
          if (!cfg) return;
          for (const m of await messages(cfg, campaignId, sceneId, events)) {
            const err = await send(cfg.webhookUrl, m);
            if (err) errors.set(campaignId, err);
            else errors.delete(campaignId);
          }
        })
        .catch((err) => console.warn('discord:', (err as Error).message));
    },
    test: (url, m) => send(url, m),
    lastError: (campaignId) => errors.get(campaignId) ?? null,
    idle: () => queue,
  };
}
