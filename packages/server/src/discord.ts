/*
 * A campaign's Discord channel (gw.campaign_discord). The GM gives a
 * channel's webhook address and picks the kinds of log line that go there
 * (LOG_KINDS: chat, rolls by hand, attacks, saves, ...); after each move the
 * server posts those lines, worded as the game's own log words them and seen
 * as a player sees them: secret rolls and hidden creatures never go, and
 * under fog a creature none of the party sees is "something". Chat and
 * rolls by hand go under the speaker's character, its token as the picture.
 * Nothing waits on Discord: posts go out after the move is answered, in
 * order, waiting when Discord asks the server to slow down.
 */

import { createHmac } from 'node:crypto';
import { boardOf, lightCells, logKind, logLine, partySight, seenBoard, type LogContext, type LogKind, type World } from '@graywatch/engine';
import type pg from 'pg';
import type { StoredEvent } from './store';
import { hiddenIds, sceneView, visibleEvents } from './views';

export interface DiscordConfig {
  webhookUrl: string;
  /** Paused (false): nothing goes, and the address is kept. */
  active: boolean;
  sends: LogKind[];
}

/** What one post to a webhook carries: a name and picture to post under, and the text. Mentions never ping. */
export interface DiscordMessage {
  username: string;
  avatar_url?: string;
  content: string;
}

/** Posts one message; the HTTP status back, and how long Discord asks to wait on a 429. */
export type DiscordPost = (url: string, m: DiscordMessage) => Promise<{ status: number; retryAfterMs?: number }>;

export const WEBHOOK_URL = /^https:\/\/((ptb|canary)\.)?discord(app)?\.com\/api\/webhooks\/\d{1,30}\/[A-Za-z0-9_-]{1,100}$/;

/** The webhook's own number, which says which webhook it is without the part that lets one post. */
export const webhookId = (url: string) => /\/webhooks\/(\d+)\//.exec(url)?.[1] ?? '';

/**
 * A token picture for Discord to fetch, which it does without signing in: the
 * link is signed with the channel's own (secret) address, so it cannot be
 * guessed and stops working when the channel changes.
 */
export const avatarSig = (webhookUrl: string, campaignId: number, art: string, characterId: string) =>
  createHmac('sha256', webhookUrl).update(`${campaignId}/${art}/${characterId}`).digest('base64url').slice(0, 24);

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
/** The game's lines are plain text: Discord would read * _ ~ ` | > as markup. */
const plain = (s: string) => s.replace(/([*_~`|>\\])/g, '\\$1');
/* A critical gets the burst the map shows, as an emoji: Discord takes text. */
const crits = (s: string) => s.replace(/CRITICAL HIT|\(critical\)/g, (m) => (m === 'CRITICAL HIT' ? '💥 CRITICAL HIT' : '(💥 critical)'));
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

/** publicUrl: where Discord can fetch token pictures (none: posts go without them). */
export function createDiscordRelay(pool: pg.Pool, post: DiscordPost = fetchPost, publicUrl: string | null = null): DiscordRelay {
  const configs = new Map<number, Promise<DiscordConfig | null>>();
  const errors = new Map<number, string>();
  let queue: Promise<void> = Promise.resolve();

  const config = (campaignId: number) => {
    let c = configs.get(campaignId);
    if (!c) {
      c = pool
        .query<{ webhook_url: string; active: boolean; sends: LogKind[] }>(
          'SELECT d.webhook_url, d.active, d.sends FROM gw.campaign_discord d WHERE d.campaign_id = $1',
          [campaignId],
        )
        .then((r) => {
          const x = r.rows[0];
          return x ? { webhookUrl: x.webhook_url, active: x.active, sends: x.sends } : null;
        });
      configs.set(campaignId, c);
      c.catch(() => configs.delete(campaignId));
    }
    return c;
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

  /** The move's lines of the picked kinds, as posts: each under its speaker, a speaker's lines run together. */
  const messages = async (cfg: DiscordConfig, campaignId: number, sceneId: number, events: StoredEvent[]): Promise<DiscordMessage[]> => {
    const v = await sceneView(pool, campaignId, sceneId);
    if (!v) return [];
    const world: World = { scene: v.scene, characters: v.characters, map: v.map };
    const who = (userId: string) => v.members.find((m) => String(m.accountId) === userId)?.displayName ?? 'someone';
    /* Under fog, as the players see it: a creature none of the party sees now is "something", as in their log. */
    const full = v.map ? boardOf(world) : null;
    const light = v.scene.light ?? 'bright';
    const seen = full && v.scene.fog?.on ? seenBoard(full, partySight(full, light, [], light !== 'bright' ? lightCells(full) : undefined)) : full;
    const ctx: LogContext = {
      name: (id) => seen?.creatures[id]?.name ?? (full?.creatures[id] ? 'something' : (v.characters[id]?.sheet?.name ?? 'someone')),
      who,
      exactHp: (id) => v.scene.tokens[id]?.kind !== 'monster',
    };
    const avatar = (art: string | null, characterId: string) => {
      if (!art || !publicUrl) return undefined;
      if (art.startsWith('builtin/')) return `${publicUrl}/art/${art.slice(8)}`;
      if (!/^[cp]\d+$/.test(art)) return undefined;
      return `${publicUrl}/api/discord-avatar/${campaignId}/${art}/${characterId}/${avatarSig(cfg.webhookUrl, campaignId, art, characterId)}`;
    };
    /* Who speaks: a player as their character on this map (if one is here), the GM as themself. */
    const speaker = (userId: string): Pick<DiscordMessage, 'username' | 'avatar_url'> => {
      const ch = Object.values(v.characters).find((c) => c.ownerId === userId && v.scene.tokens[c.id] && !v.scene.tokens[c.id]!.hidden);
      if (!ch) return { username: asName(who(userId)) };
      const art = ch.portrait ?? v.scene.tokens[ch.id]!.art ?? null;
      const m = { username: asName(`${ctx.name(ch.id)} (${who(userId)})`), avatar_url: avatar(art, ch.id) };
      if (!m.avatar_url) delete m.avatar_url;
      return m;
    };

    const out: DiscordMessage[] = [];
    const add = (from: Pick<DiscordMessage, 'username' | 'avatar_url'>, line: string) => {
      const last = out[out.length - 1];
      if (last && last.username === from.username && last.avatar_url === from.avatar_url && last.content.length + line.length + 1 <= MAX)
        last.content += `\n${line}`;
      else out.push({ ...from, content: line.slice(0, MAX) });
    };
    const game = { username: 'Graywatch' };
    for (const e of visibleEvents(events, hiddenIds(v.scene))) {
      if (!cfg.sends.includes(logKind(e.type))) continue;
      const p = e.payload as Record<string, unknown>;
      if (e.type === 'chat.said') {
        add(speaker(String(p.by)), String(p.text));
        continue;
      }
      const line = logLine(e, ctx);
      if (!line) continue;
      if (e.type === 'dice.rolled') add(speaker(String(p.by)), `🎲 ${crits(plain(line))}`);
      else add(game, crits(plain(line)));
    }
    return out;
  };

  return {
    config,
    forget: (campaignId) => configs.delete(campaignId),
    relay(campaignId, sceneId, events) {
      queue = queue
        .then(async () => {
          const cfg = await config(campaignId);
          if (!cfg?.active || !events.some((e) => cfg.sends.includes(logKind(e.type)))) return;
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
