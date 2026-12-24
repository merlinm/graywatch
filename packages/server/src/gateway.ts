/*
 * The gateway: HTTP for reads and intents, a WebSocket for live events.
 *
 * Signing in sets an HttpOnly cookie holding a random token; the database
 * keeps only its SHA-256 (gw.session.token_hash). Each browser tab then
 * opens a session of its own (POST /api/sessions) and numbers its intents
 * within it, so a retried request is answered from the first outcome.
 *
 * Live events: one connection LISTENs on graywatch_events. A client
 * watches a scene over the WebSocket and is sent that scene's events, and
 * those of characters standing on it, as they are written.
 *
 * Sign-in is with Google (see google.ts), or, for testing only, the
 * development sign-in (pick an account), enabled by GRAYWATCH_DEV_SIGNIN=1.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { createGzip, gzipSync } from 'node:zlib';
import {
  ENGINE_VERSION,
  MAP_LIMITS,
  mapFileOf,
  MapFileError,
  MONSTERS,
  readMapFile,
  sceneCharacterIds,
  type CharacterIntent,
  type MapFile,
  type SceneIntent,
  LOG_KIND_IDS,
  type LogKind,
  rollPrefsOf,
  campaignRollsOf,
  freeFeatLevels,
  GuideError,
  PICTURE_CATEGORIES,
  picturePlace,
  PROP_ART,
  type PictureCategory,
} from '@graywatch/engine';
import type pg from 'pg';
import { WebSocket, WebSocketServer } from 'ws';
import {
  EVENTS_CHANNEL,
  createCampaign,
  createCharacter,
  createScene,
  endSession,
  nextIntentNo,
  deleteCampaign,
  deleteScene,
  removeMember,
  renameAccount,
  setDiceRolls,
  setNumbersAt,
  setShowWelcome,
  setRollPrefs,
  setCampaignRolls,
  setFreeFeats,
  loadMap,
  loadScene,
  openSession,
  readEvents,
  readSceneLog,
  roleOf,
  sessionAccount,
  submitCharacterIntent,
  submitSceneIntent,
  SceneDenied,
  type StoredEvent,
} from './store';
import {
  campaignAsset,
  campaignAssetsById,
  embedded,
  stampImage,
  putAccountImage,
  accountImage,
  accountPictures,
  accountPictureToCampaign,
  campaignPictureSource,
  PictureLimitError,
  removeAccountPicture,
  setAccountPicture,
  campaignAssets,
  characterAsset,
  characterPictureRole,
  ImageError,
  PICTURE_LIMITS,
  mapImage,
  putCampaignAsset,
  putCharacterAsset,
  tokenImage,
  type Crop,
  type PictureLimits,
  type Image,
  keptThumb,
  thumbOf,
} from './assets';
import { authUrl, exchange, SignInError, type GoogleOptions } from './google';
import { libraryMap, libraryMapFile, MAP_LIBRARY } from './mapLibrary';
import { DEMO_ABOUT } from './demo';
import { demoBot } from './demoBot';
import { demoOf, demoParty, gwDemo, startDemo } from './demoCampaign';
import {
  createStoredMap,
  MapSaveError,
  openingOf,
  rememberMap,
  deleteStoredMap,
  scenePicture,
  saveStoredMap,
  setStoredMapPicture,
  storedMap,
  storedMapFile,
  mapPictureRead,
  storedMaps,
} from './mapStore';
import { backupFileName, characterBackup } from './backup';
import { stage, timing } from './timing';
import { avatarSig, createDiscordRelay, WEBHOOK_URL, webhookId, type DiscordPost } from './discord';
import { ClassLimitError, deleteClass, listClasses, readClass, uploadClass } from './classes';
import { addGuide, putGuide, readGuide } from './guide';
import { campaignPackages, deleteLore, hideLore, listLore, LoreError, lorePicture, putLore, readLore, revealLore } from './lore';
import {
  campaignView,
  characterView,
  hiddenIds,
  home,
  invitePreview,
  playsGraywatch,
  redactScene,
  sceneRead,
  scenesOfCharacter,
  sessionActive,
  visibleEvents,
  type SceneAccess,
  type SceneView,
} from './views';

export interface GatewayOptions {
  pool: pg.Pool;
  /** Allow picking an account without a password. Never in production. */
  devSignIn: boolean;
  /** Built client files to serve at /, if any. */
  staticDir?: string | null;
  /** Mark the sign-in cookie Secure (behind HTTPS). */
  secureCookies?: boolean;
  /** Google sign-in, if set up. */
  google?: GoogleOptions | null;
  /** Serve HTTPS with this certificate (PEM) rather than plain HTTP, for running without a reverse proxy. */
  tls?: { cert: Buffer; key: Buffer } | null;
  /** How posts reach Discord (tests stand in for it); missing: over HTTPS. */
  discordPost?: DiscordPost;
  /** Where the site is reached from outside (https://…), for links Discord fetches (token pictures). */
  publicUrl?: string | null;
  /** Picture sizes; missing: PICTURE_LIMITS. */
  pictureLimits?: PictureLimits;
  /** Play the bot's side of demo battles (demoBot.ts); `pauseMs` between its moves. Missing: no bot. */
  demoBot?: { pauseMs?: number } | null;
  /** The site admin's secret (GRAYWATCH_ADMIN_TOKEN): whoever enters it may list, ban and act as players. Missing: no admin. */
  adminToken?: string | null;
}

export interface Gateway {
  server: http.Server | https.Server;
  /** A renewed certificate, taken up without a restart (HTTPS only). */
  setTls(tls: { cert: Buffer; key: Buffer }): void;
  close(): Promise<void>;
}

const COOKIE = 'gw_signin';
/* While signing in with Google: the state sent there, and the page to come back to. */
const OAUTH_COOKIE = 'gw_oauth';
/* The admin, unlocked by the admin token: an expiry and its signature, keyed by the token (a new token undoes every unlock). */
const ADMIN_COOKIE = 'gw_admin';
const ADMIN_MS = 12 * 3600_000;
/* While the admin acts as a player: the admin's own sign-in, to come back to. */
const BACK_COOKIE = 'gw_back';
const MAX_BODY = 1 << 20;

/*
 * Players see only the map the GM has open, and none while the campaign is
 * closed; the GM sees every map. The reader's role, if they may be here.
 */
function allowed(a: SceneAccess | null | undefined, sceneId: number): 'gm' | 'player' {
  if (!a?.role) throw new HttpError(404, 'not_found', 'no such campaign');
  if (a.role !== 'gm') {
    if (!a.is_open) throw new HttpError(403, 'closed', 'the campaign is offline');
    if (a.current !== sceneId) throw new HttpError(403, 'forbidden', 'the GM has not opened this map to players');
  }
  return a.role;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const hashToken = (token: string) => createHash('sha256').update(token).digest();

function cookieValue(req: http.IncomingMessage, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=') || null;
  }
  return null;
}
const cookieToken = (req: http.IncomingMessage) => cookieValue(req, COOKIE);

/* A page to come back to after signing in: a hash route such as /invite/abc, nothing else. */
const safeNext = (v: unknown) => (typeof v === 'string' && /^\/[\w/-]{0,200}$/.test(v) ? v : '/');

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'too_large', 'request body too large');
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw new HttpError(400, 'invalid', 'body must be a JSON object');
}

/** An uploaded picture, as a token image. */
/** ?crop=x,y,w,h&of=W,H on a map upload: the part of the picture to keep (see Crop). */
function cropOf(url: URL): Crop | undefined {
  if (!url.searchParams.has('crop')) return undefined;
  const nums = (k: string, n: number) => {
    const v = (url.searchParams.get(k) ?? '').split(',').map(Number);
    if (v.length !== n || v.some((x) => !Number.isFinite(x) || x < 0 || x > 1e6)) throw new HttpError(400, 'invalid', `${k} is ${n} numbers`);
    return v;
  };
  const [x, y, w, h] = nums('crop', 4) as [number, number, number, number];
  const [ow, oh] = nums('of', 2) as [number, number];
  if (w < 1 || h < 1 || ow < 1 || oh < 1) throw new HttpError(400, 'invalid', 'the part to keep is empty');
  /* &ft=W,H: the map's size in feet, so the picture comes out at a set number of pixels a foot. */
  const ft = url.searchParams.has('ft') ? (nums('ft', 2) as [number, number]) : null;
  if (ft && (ft[0] < 1 || ft[1] < 1)) throw new HttpError(400, 'invalid', 'ft is the map size in feet');
  return { x, y, w, h, of: { w: ow, h: oh }, ...(ft ? { ft: { w: ft[0], h: ft[1] } } : {}) };
}

/** Bytes as people say them: 10 MB, 1.5 MB, 800 KB. */
/** A library picture's name as kept: one line, at most 60 letters. */
const pictureName = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : '');
/** A library picture's category; anything else is filed under other. */
const pictureCategory = (v: unknown): PictureCategory => ((PICTURE_CATEGORIES as readonly unknown[]).includes(v) ? (v as PictureCategory) : 'other');
/** A query parameter holding JSON: what it holds, or nothing if it is missing or not JSON. */
const jsonParam = (v: string | null): unknown => {
  if (!v) return undefined;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
};
const sizeText = (n: number) => (n >= 1 << 20 ? `${+(n / (1 << 20)).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

async function readImage(req: http.IncomingMessage, use: 'token' | 'map' | 'stamp', crop: Crop | undefined, maps: PictureLimits): Promise<Image> {
  const chunks: Buffer[] = [];
  let size = 0;
  const max = use === 'token' ? maps.tokenUpload : maps.mapUpload;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max) throw new HttpError(413, 'too_large', `pictures can be at most ${sizeText(max)}`);
    chunks.push(chunk as Buffer);
  }
  if (!size) throw new HttpError(400, 'invalid', 'send the picture as the request body');
  try {
    const body = Buffer.concat(chunks);
    return await (use === 'map'
      ? mapImage(body, crop, maps.mapStored)
      : use === 'stamp'
        ? stampImage(body, maps.pictureStored, maps.svgStored)
        : tokenImage(body, maps.tokenStored));
  } catch (err) {
    if (err instanceof ImageError) throw new HttpError(400, 'invalid', err.message);
    throw err;
  }
}

/*
 * Pictures never change under their number, so they can be cached; private, as they are behind sign-in.
 * A map's own picture can be replaced under the same address (`changes`): the browser asks again each
 * time, and gets "not modified" while it is the same.
 */
function sendImage(res: http.ServerResponse, img: Image | null, changes?: http.IncomingMessage) {
  if (!img) throw new HttpError(404, 'not_found', 'no such picture');
  const etag = `"${img.sha256}"`;
  const headers: Record<string, string> = {
    'cache-control': changes ? 'private, no-cache' : 'private, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    etag,
  };
  /* An SVG opened on its own runs nothing and fetches nothing, should its cleaning have missed anything. */
  if (img.mime === 'image/svg+xml') headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";
  if (changes && changes.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  res.writeHead(200, { 'content-type': img.mime, ...headers });
  res.end(img.bytes);
}

/** The sha256 a request already holds, from If-None-Match (a thumbnail's marked .t). */
function heldSha(req: http.IncomingMessage): string | null {
  const m = /^(?:W\/)?"([0-9a-f]{64})(\.t)?"$/.exec(req.headers['if-none-match'] ?? '');
  return m ? m[1]! : null;
}

/** The sha256 last seen for each map picture, so a kept thumbnail can be named as known. */
const lastSha = new Map<string, string>();

/*
 * A map's picture, or with ?thumb its thumbnail, in one query. The browser
 * asks again each time (the picture can be replaced); when its copy is
 * current, or the server keeps the thumbnail, no picture bytes are read.
 */
async function sendMapPicture(
  pool: pg.Pool,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  viewer: number,
  campaignId: number | null,
  owner: number,
  mapId: number,
) {
  const thumb = url.searchParams.has('thumb');
  const key = `${owner}.${mapId}`;
  const known: string[] = [];
  const held = heldSha(req);
  if (held) known.push(held);
  const last = thumb ? lastSha.get(key) : undefined;
  if (last && keptThumb(last)) known.push(last);
  let r = await mapPictureRead(pool, viewer, campaignId, owner, mapId, known);
  if (!r) throw new HttpError(404, 'not_found', 'no such picture');
  lastSha.set(key, r.sha256);
  if (lastSha.size > 4096) lastSha.delete(lastSha.keys().next().value!);
  const etag = `"${r.sha256}${thumb ? '.t' : ''}"`;
  const headers = { 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff', etag };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  let img: Image | null = r.bytes ? { mime: r.mime, bytes: r.bytes, sha256: r.sha256 } : thumb ? keptThumb(r.sha256) : null;
  if (!img) {
    /* Named as known but not to hand after all (a thumbnail let go meanwhile): read it whole. */
    r = await mapPictureRead(pool, viewer, campaignId, owner, mapId, []);
    if (!r?.bytes) throw new HttpError(404, 'not_found', 'no such picture');
    img = { mime: r.mime, bytes: r.bytes, sha256: r.sha256 };
  }
  if (thumb) img = await thumbOf(img);
  res.writeHead(200, { 'content-type': img.mime, ...headers });
  res.end(img.bytes);
}

/**
 * The fog's blocks a page lacks: those written since the version it holds
 * (?fogSince=<version>&fogEpoch=<epoch>), or all of them when it holds
 * none or the GM has reset the fog since (full).
 */
function fogSince(view: SceneView, url: URL): { epoch: number; full: boolean; blocks: [number, string][] } | null {
  if (!view.scene.fog) return null;
  const epoch = view.scene.fog.epoch ?? 0;
  const since = Number(url.searchParams.get('fogSince'));
  const full = !url.searchParams.has('fogSince') || !Number.isSafeInteger(since) || Number(url.searchParams.get('fogEpoch')) !== epoch;
  const blocks = (view.fogBlocks ?? []).filter(([, v]) => full || v > since).map(([b, , bits]) => [b, bits] as [number, string]);
  return { epoch, full, blocks };
}

/* Responses whose browser takes gzip. */
const gzipOk = new WeakSet<http.ServerResponse>();
/* Smaller than this, a body goes as it is. */
const GZIP_FROM = 1400;
const COMPRESSIBLE = /^(text\/|application\/(json|javascript)|image\/svg)/;

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}) {
  let since = performance.now();
  const json = JSON.stringify(body);
  stage('json', since);
  since = performance.now();
  const zipped = gzipOk.has(res) && json.length >= GZIP_FROM ? gzipSync(json, { level: 4 }) : null;
  if (zipped) stage('gzip', since);
  const t = timing.getStore();
  const head: Record<string, string | string[]> = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers };
  if (t) head['server-timing'] = [`db;dur=${t.db.toFixed(1)};desc="${t.n} queries"`, ...t.each, `app;dur=${(performance.now() - t.t0).toFixed(1)}`].join(', ');
  if (zipped) {
    res.writeHead(status, { ...head, 'content-encoding': 'gzip', vary: 'Accept-Encoding' });
    return res.end(zipped);
  }
  res.writeHead(status, head);
  res.end(json);
}

/* A name for an account: 3 to 24 letters, digits, spaces and - _ . ', starting with a letter or digit. */
function accountName(v: unknown): string {
  const name = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 3 || name.length > 24) throw new HttpError(400, 'invalid', 'a name is 3 to 24 characters');
  if (!/^[\p{L}\p{N}][\p{L}\p{N} '._-]*$/u.test(name))
    throw new HttpError(400, 'invalid', "a name is letters, digits, spaces and - _ . ', starting with a letter or digit");
  return name;
}

const posInt = (v: unknown, what: string): number => {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (!Number.isSafeInteger(n) || (n as number) < 1) throw new HttpError(400, 'invalid', `${what} must be a whole number from 1`);
  return n as number;
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export function createGateway(opts: GatewayOptions): Gateway {
  const { pool } = opts;
  const bot = opts.demoBot ? demoBot(pool, opts.demoBot) : null;
  const pictureLimits = opts.pictureLimits ?? PICTURE_LIMITS;
  const readPicture = (req: http.IncomingMessage, use: 'token' | 'map' | 'stamp' = 'token', crop?: Crop) => readImage(req, use, crop, pictureLimits);
  const discord = createDiscordRelay(pool, opts.discordPost, opts.publicUrl?.replace(/\/+$/, '') ?? null);
  /* Time spent waiting on the database, for the request that asked. */
  const query = pool.query.bind(pool) as (...a: unknown[]) => unknown;
  pool.query = ((...a: unknown[]) => {
    const t = timing.getStore();
    const r = query(...a);
    if (t && r instanceof Promise) {
      const q = ++t.n;
      const start = performance.now();
      const done = () => {
        const ms = performance.now() - start;
        t.db += ms;
        /* Each query on its own: the database function it calls, else its first words. */
        const sql = typeof a[0] === 'string' ? a[0] : String((a[0] as { text?: unknown } | undefined)?.text ?? '');
        const what = (/gw\.(\w+)/.exec(sql)?.[1] ?? sql.replace(/\s+/g, ' ').slice(0, 40)).replace(/["\\]/g, '');
        if (t.each.length < 20) t.each.push(`q${q};dur=${ms.toFixed(1)};desc="${what}"`);
      };
      r.then(done, done);
    }
    return r;
  }) as typeof pool.query;
  const staticRoot = opts.staticDir && existsSync(opts.staticDir) ? resolve(opts.staticDir) : null;
  /* The client's build, as the page it loads names its scripts: the live feed tells each page, so one left open across a deploy knows. */
  const build =
    staticRoot && existsSync(join(staticRoot, 'index.html'))
      ? createHash('sha256')
          .update(readFileSync(join(staticRoot, 'index.html')))
          .digest('hex')
          .slice(0, 12)
      : null;
  const cookieFlags = `Path=/; HttpOnly; SameSite=Lax${opts.secureCookies ? '; Secure' : ''}`;

  /*
   * Signed-in browsers and their tabs' intent sessions, remembered for a
   * while: a request then needs no database round trip to say who sent it.
   * Signing out (here, on this one server) forgets them at once.
   */
  const signedIn = new Map<string, { accountId: number; until: number }>();
  const liveSessions = new Set<string>();
  const REMEMBER_MS = 5 * 60_000;

  async function accountOf(req: http.IncomingMessage): Promise<number | null> {
    const token = cookieToken(req);
    if (!token) return null;
    const now = Date.now();
    const hit = signedIn.get(token);
    if (hit && hit.until > now) return hit.accountId;
    const accountId = await sessionAccount(pool, hashToken(token));
    if (accountId === null) signedIn.delete(token);
    else {
      if (signedIn.size > 10_000) signedIn.clear();
      signedIn.set(token, { accountId, until: now + REMEMBER_MS });
    }
    return accountId;
  }

  async function requireSession(accountId: number, sessionId: number) {
    const key = `${accountId}.${sessionId}`;
    if (liveSessions.has(key)) return;
    if (!(await sessionActive(pool, accountId, sessionId))) throw new HttpError(404, 'not_found', 'no such session');
    if (liveSessions.size > 10_000) liveSessions.clear();
    liveSessions.add(key);
  }

  async function requireAccount(req: http.IncomingMessage): Promise<number> {
    const a = await accountOf(req);
    if (a === null) throw new HttpError(401, 'signed_out', 'sign in first');
    return a;
  }

  async function requireMember(accountId: number, campaignId: number) {
    const role = await roleOf(pool, campaignId, accountId);
    if (!role) throw new HttpError(404, 'not_found', 'no such campaign');
    return role;
  }

  /* Who may see a scene (allowed): one round trip. */
  async function requireSceneAccess(accountId: number, campaignId: number, sceneId: number) {
    const r = (
      await pool.query<SceneAccess>(
        'SELECT gw.member_role(c.campaign_id, $2) AS role, c.is_open, gw.campaign_current(c.campaign_id) AS current FROM gw.campaign c WHERE c.campaign_id = $1',
        [campaignId, accountId],
      )
    ).rows[0];
    return allowed(r, sceneId);
  }

  async function signInCookie(accountId: number) {
    const token = randomBytes(32).toString('base64url');
    await openSession(pool, accountId, hashToken(token));
    return `${COOKIE}=${token}; ${cookieFlags}; Max-Age=${30 * 86400}`;
  }
  async function signIn(res: http.ServerResponse, accountId: number) {
    send(res, 200, { accountId }, { 'set-cookie': await signInCookie(accountId) });
  }
  const redirect = (res: http.ServerResponse, location: string, cookies: string[]) => {
    res.writeHead(302, { location, 'cache-control': 'no-store', 'set-cookie': cookies });
    res.end();
  };

  /* ---------------- the site admin ---------------- */

  const adminSig = (exp: string) => createHmac('sha256', opts.adminToken!).update(`admin.${exp}`).digest('base64url');
  const sameSecret = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

  function isAdmin(req: http.IncomingMessage): boolean {
    if (!opts.adminToken) return false;
    const [exp, sig] = (cookieValue(req, ADMIN_COOKIE) ?? '').split('.');
    return !!exp && !!sig && /^\d+$/.test(exp) && Number(exp) > Date.now() && sameSecret(sig, adminSig(exp));
  }
  function requireAdmin(req: http.IncomingMessage) {
    if (!isAdmin(req)) throw new HttpError(403, 'not_admin', 'unlock admin first');
  }

  /* Wrong tokens, per address: a few tries, then a wait. */
  const adminMisses = new Map<string, { n: number; since: number }>();
  const MISS_LIMIT = 5;
  const MISS_MS = 15 * 60_000;
  function adminUnlock(req: http.IncomingMessage, token: unknown): string {
    const who = req.socket.remoteAddress ?? '?';
    const now = Date.now();
    const m = adminMisses.get(who);
    const tries = m && now - m.since < MISS_MS ? m : { n: 0, since: now };
    if (tries.n >= MISS_LIMIT) throw new HttpError(429, 'too_many', 'too many wrong tokens; try again later');
    if (!opts.adminToken || typeof token !== 'string' || !sameSecret(token.trim(), opts.adminToken)) {
      if (adminMisses.size > 10_000) adminMisses.clear();
      adminMisses.set(who, { n: tries.n + 1, since: tries.since });
      throw new HttpError(403, 'wrong_token', 'that is not the admin token');
    }
    adminMisses.delete(who);
    const exp = String(now + ADMIN_MS);
    return `${ADMIN_COOKIE}=${exp}.${adminSig(exp)}; ${cookieFlags}; Max-Age=${ADMIN_MS / 1000}`;
  }

  /* A banned account: every remembered sign-in and tab of it forgotten, its live pages cut off. */
  function forgetAccount(accountId: number) {
    for (const [token, v] of signedIn) if (v.accountId === accountId) signedIn.delete(token);
    for (const key of liveSessions) if (key.startsWith(`${accountId}.`)) liveSessions.delete(key);
    for (const w of watchers) if (w.accountId === accountId) w.ws.close(4003, 'banned');
  }

  async function admin(req: http.IncomingMessage, res: http.ServerResponse, route: string, path: string[]) {
    if (!opts.adminToken) throw new HttpError(404, 'not_found', 'no such route');
    if (route === 'GET /admin/me') return send(res, 200, { admin: isAdmin(req), impersonating: !!cookieValue(req, BACK_COOKIE) });
    if (route === 'POST /admin/unlock') return send(res, 200, { admin: true }, { 'set-cookie': adminUnlock(req, (await readJson(req)).token) });
    if (route === 'POST /admin/lock') return send(res, 200, { admin: false }, { 'set-cookie': `${ADMIN_COOKIE}=; ${cookieFlags}; Max-Age=0` });

    /* Back from acting as a player: that sign-in ends, the admin's own returns. Needs no unlock, only the admin's own sign-in kept aside. */
    if (route === 'POST /admin/return') {
      const back = cookieValue(req, BACK_COOKIE);
      if (!back) throw new HttpError(409, 'not_impersonating', 'not acting as anyone');
      const token = cookieToken(req);
      if (token && token !== back) {
        await endSession(pool, hashToken(token));
        signedIn.delete(token);
      }
      return send(
        res,
        200,
        { ok: true },
        { 'set-cookie': [`${COOKIE}=${back}; ${cookieFlags}; Max-Age=${30 * 86400}`, `${BACK_COOKIE}=; ${cookieFlags}; Max-Age=0`] },
      );
    }

    requireAdmin(req);
    if (route === 'GET /admin/accounts') {
      const r = await pool.query<{
        account_id: number;
        display_name: string;
        emails: string[];
        created: Date;
        last_seen: Date | null;
        banned: Date | null;
        campaigns: number;
        characters: number;
      }>('SELECT * FROM gw.admin_accounts()');
      const me = await accountOf(req);
      return send(
        res,
        200,
        r.rows.map((a) => ({
          accountId: Number(a.account_id),
          displayName: a.display_name,
          emails: a.emails,
          created: a.created,
          lastSeen: a.last_seen,
          banned: a.banned,
          campaigns: a.campaigns,
          characters: a.characters,
          you: Number(a.account_id) === me,
        })),
      );
    }
    if (path.length === 4 && path[1] === 'accounts') {
      const accountId = posInt(path[2], 'account');
      if (route === `POST /admin/accounts/${path[2]}/ban`) {
        const ban = (await readJson(req)).banned;
        if (typeof ban !== 'boolean') throw new HttpError(400, 'bad_request', 'banned must be true or false');
        if (ban && accountId === (await accountOf(req))) throw new HttpError(409, 'yourself', 'you cannot ban the account you are signed in as');
        const r = await pool.query<{ ok: boolean }>('SELECT gw.account_ban($1, $2) AS ok', [accountId, ban]);
        if (!r.rows[0]!.ok) throw new HttpError(404, 'not_found', 'no such account');
        if (ban) forgetAccount(accountId);
        return send(res, 200, { accountId, banned: ban });
      }
      /* Act as a player: signed in as them, the admin's own sign-in kept aside to come back to. */
      if (route === `POST /admin/accounts/${path[2]}/impersonate`) {
        const back = cookieValue(req, BACK_COOKIE);
        const token = cookieToken(req);
        const fresh = randomBytes(32).toString('base64url');
        const r = await pool.query('SELECT gw.session_open(a.account_id, $2) FROM gw.account a WHERE a.account_id = $1 AND a.banned IS NULL AND NOT a.bot', [
          accountId,
          hashToken(fresh),
        ]);
        if (!r.rowCount) throw new HttpError(404, 'not_found', 'no such account, or it is banned');
        /* Already acting as someone: that sign-in ends; the admin's own stays aside. */
        if (back && token && token !== back) {
          await endSession(pool, hashToken(token));
          signedIn.delete(token);
        }
        const keep = back ?? token;
        const cookies = [`${COOKIE}=${fresh}; ${cookieFlags}; Max-Age=${86400}`];
        if (keep) cookies.push(`${BACK_COOKIE}=${keep}; ${cookieFlags}; Max-Age=${30 * 86400}`);
        return send(res, 200, { accountId }, { 'set-cookie': cookies });
      }
    }
    throw new HttpError(404, 'not_found', 'no such route');
  }

  /* Google: off to Google, then back with a code that becomes a signed-in account. */
  async function google(req: http.IncomingMessage, res: http.ServerResponse, route: string, url: URL) {
    const g = opts.google;
    if (!g) throw new HttpError(404, 'not_found', 'Google sign-in is not set up on this server');
    const clear = `${OAUTH_COOKIE}=; ${cookieFlags}; Max-Age=0`;
    if (route === 'GET /auth/google') {
      const state = randomBytes(24).toString('base64url');
      const next = Buffer.from(safeNext(url.searchParams.get('next'))).toString('base64url');
      return redirect(res, authUrl(g, state), [`${OAUTH_COOKIE}=${state}.${next}; ${cookieFlags}; Max-Age=600`]);
    }
    const [state, nextB64] = (cookieValue(req, OAUTH_COOKIE) ?? '').split('.');
    const next = safeNext(nextB64 ? Buffer.from(nextB64, 'base64url').toString('utf8') : '/');
    const fail = (message: string) => redirect(res, `/?signin_error=${encodeURIComponent(message)}#${next}`, [clear]);
    if (url.searchParams.get('error')) return fail('sign-in was cancelled');
    const code = url.searchParams.get('code');
    if (!state || !code || url.searchParams.get('state') !== state) return fail('the sign-in took too long or was started elsewhere; try again');
    try {
      const who = await exchange(g, code);
      /* The provider's name for the person is not used: their name here is their own choice, on the account page. */
      /* An account made by this very sign-in is not seen by the join (one statement, one snapshot): new, so not banned. */
      const r = await pool.query<{ account_id: number; banned: boolean }>(
        'SELECT l.account_id, a.banned IS NOT NULL AS banned FROM gw.account_login($1, $2, $3) l LEFT JOIN gw.account a ON a.account_id = l.account_id',
        ['google', who.subject, who.email],
      );
      if (r.rows[0]!.banned) return fail('this account is banned');
      return redirect(res, `/#${next}`, [clear, await signInCookie(Number(r.rows[0]!.account_id))]);
    } catch (err) {
      if (err instanceof SignInError) return fail(err.message);
      throw err;
    }
  }

  /* ---------------- routes ---------------- */

  async function api(req: http.IncomingMessage, res: http.ServerResponse, path: string[], url: URL) {
    const method = req.method ?? 'GET';
    const route = `${method} /${path.join('/')}`;

    if (route === 'GET /health') return send(res, 200, { ok: true });
    if (route === 'GET /auth/methods') return send(res, 200, { google: !!opts.google, dev: opts.devSignIn, admin: !!opts.adminToken });
    if (path[0] === 'admin') return admin(req, res, route, path);
    if (route === 'GET /auth/google' || route === 'GET /auth/google/callback') return google(req, res, route, url);

    if (path[0] === 'dev') {
      if (!opts.devSignIn) throw new HttpError(404, 'not_found', 'no such route');
      if (route === 'GET /dev/accounts') {
        const r = await pool.query<{ account_id: number; display_name: string }>(
          'SELECT account_id, display_name FROM gw.account WHERE NOT bot ORDER BY account_id',
        );
        return send(
          res,
          200,
          r.rows.map((x) => ({ accountId: x.account_id, displayName: x.display_name })),
        );
      }
      if (route === 'POST /dev/signin') {
        const body = await readJson(req);
        const accountId = posInt(body.accountId, 'accountId');
        const ok = await pool.query<{ banned: boolean }>('SELECT banned IS NOT NULL AS banned FROM gw.account WHERE account_id = $1', [accountId]);
        if (!ok.rowCount) throw new HttpError(404, 'not_found', 'no such account');
        if (ok.rows[0]!.banned) throw new HttpError(403, 'banned', 'this account is banned');
        return signIn(res, accountId);
      }
    }

    if (route === 'POST /signout') {
      /* Acting as a player, the admin's own sign-in kept aside ends too. */
      for (const token of [cookieToken(req), cookieValue(req, BACK_COOKIE)]) {
        if (!token) continue;
        await endSession(pool, hashToken(token));
        signedIn.delete(token);
      }
      return send(res, 200, { ok: true }, { 'set-cookie': [`${COOKIE}=; ${cookieFlags}; Max-Age=0`, `${BACK_COOKIE}=; ${cookieFlags}; Max-Age=0`] });
    }

    /* A token picture for the campaign's Discord channel, which fetches it without signing in: the link is signed (avatarSig). */
    if (method === 'GET' && path[0] === 'discord-avatar' && path.length === 5) {
      const campaignId = posInt(path[1], 'campaign');
      const [art, characterId, sig] = [path[2]!, path[3]!, path[4]!];
      const cfg = /^[cp]\d+$/.test(art) && /^\d+$/.test(characterId) ? await discord.config(campaignId) : null;
      if (!cfg || sig !== avatarSig(cfg.webhookUrl, campaignId, art, characterId)) throw new HttpError(404, 'not_found', 'no such picture');
      const n = Number(art.slice(1));
      const img = art.startsWith('c') ? await campaignAsset(pool, campaignId, n) : await characterAsset(pool, Number(characterId), n);
      return sendImage(res, img && (await thumbOf(img)));
    }

    const accountId = await requireAccount(req);

    if (route === 'GET /me') return send(res, 200, await home(pool, accountId, isAdmin(req)));
    /* The account's name, the one every other player sees: its own choice, unique on the server. */
    if (route === 'PUT /account') {
      const name = accountName((await readJson(req)).displayName);
      if (!(await renameAccount(pool, accountId, name))) throw new HttpError(409, 'taken', `“${name}” is taken: try another`);
      return send(res, 200, { displayName: name });
    }
    /* Which dice the account sees roll on the map. */
    if (route === 'PUT /account/dice') {
      const v = (await readJson(req)).diceRolls;
      if (v !== 'none' && v !== 'mine' && v !== 'players' && v !== 'everything')
        throw new HttpError(400, 'invalid', 'diceRolls is none, mine, players or everything');
      await setDiceRolls(pool, accountId, v);
      return send(res, 200, { diceRolls: v });
    }
    /* Where the account sees damage and healing numbers. */
    if (route === 'PUT /account/numbers') {
      const v = (await readJson(req)).numbersAt;
      if (v !== 'map' && v !== 'initiative') throw new HttpError(400, 'invalid', 'numbersAt is map or initiative');
      await setNumbersAt(pool, accountId, v);
      return send(res, 200, { numbersAt: v });
    }
    /* The account's demo battle, if it has one, and the characters it can play. */
    if (route === 'GET /demo') {
      const graywatch = isAdmin(req) || (await playsGraywatch(pool, accountId));
      return send(res, 200, { demo: await demoOf(pool, accountId), party: demoParty(), about: DEMO_ABOUT, ...(graywatch ? { graywatch: gwDemo() } : {}) });
    }
    /* A new demo battle in place of any old one: as the GM, or as a player playing the character picked. */
    if (route === 'POST /demo') {
      const b = await readJson(req);
      if (b.side !== 'player' && b.side !== 'gm') throw new HttpError(400, 'invalid', 'side is player or gm');
      const pick = b.side === 'player' ? b.pick : 0;
      if (b.ruleset !== undefined && b.ruleset !== 'talents') throw new HttpError(400, 'invalid', 'no such ruleset');
      const gw = b.ruleset ? gwDemo() : null;
      if (gw && !gw.levels.includes(b.level as number)) throw new HttpError(400, 'invalid', `level is one of ${gw.levels.join(', ')}`);
      if (gw && !isAdmin(req) && !(await playsGraywatch(pool, accountId))) throw new HttpError(403, 'forbidden', 'the Graywatch ruleset is not open yet');
      if (!Number.isInteger(pick) || (pick as number) < 0 || (pick as number) >= (gw?.party ?? demoParty()).length)
        throw new HttpError(400, 'invalid', 'no such character');
      const demo = await startDemo(pool, accountId, b.side, pick as number, gw ? (b.level as number) : undefined);
      bot?.poke(demo.campaignId, demo.sceneId, true);
      return send(res, 200, demo);
    }
    /* The demo fight is over and the newcomer looks round: with the bot as the GM, the bot ends the fight. */
    if (route === 'POST /demo/explore') {
      const demo = await demoOf(pool, accountId);
      if (!demo) throw new HttpError(404, 'not_found', 'no demo battle');
      return send(res, 200, { ended: (await bot?.endFight(demo.campaignId, demo.sceneId)) ?? false });
    }
    /* Whether the welcome window opens after signing in. */
    if (route === 'PUT /account/welcome') {
      const v = (await readJson(req)).showWelcome;
      if (typeof v !== 'boolean') throw new HttpError(400, 'invalid', 'showWelcome is true or false');
      await setShowWelcome(pool, accountId, v);
      return send(res, 200, { showWelcome: v });
    }
    /* Who rolls the account's dice, where a campaign leaves it to the player. */
    if (route === 'PUT /account/rolls') {
      const rolls = rollPrefsOf((await readJson(req)).rolls);
      if (!rolls) throw new HttpError(400, 'invalid', 'rolls gives engine, player or manual for each kind of roll');
      await setRollPrefs(pool, accountId, rolls);
      return send(res, 200, { rolls });
    }
    if (route === 'GET /maps/library') return send(res, 200, { maps: MAP_LIBRARY });
    /* A built-in map as a file, as a scene opened on it would give it. */
    if (method === 'GET' && path[0] === 'maps' && path[1] === 'library' && path.length === 4 && path[3] === 'file') {
      const file = libraryMapFile(path[2]!, ENGINE_VERSION);
      if (!file) throw new HttpError(404, 'not_found', 'no such map');
      return send(res, 200, file, { 'content-disposition': `attachment; filename="${path[2]!.replace(/[^\w-]+/g, '')}.graywatch-map.json"` });
    }
    /* The built-in campaigns a GM can add to a campaign: what each is, without its lore. */
    if (route === 'GET /packages')
      return send(res, 200, {
        packages: campaignPackages().map((p) => ({
          id: p.id,
          title: p.title,
          levels: p.levels,
          summary: p.summary,
          scenes: p.scenes.map((s) => ({ name: s.name, library: s.library, encounters: s.encounters?.length ?? 0, npcs: s.npcs?.length ?? 0 })),
          lore: p.lore.length,
        })),
      });
    /* Maps in the library: the viewer's own (edited on the map page) and those other GMs share. */
    if (route === 'GET /maps') return send(res, 200, await storedMaps(pool, accountId));
    /* A new map in the viewer's library, apart from any campaign: blank floor of a size, or a map file. */
    if (route === 'POST /maps') {
      try {
        const made = await createStoredMap(pool, accountId, await readJson(req));
        return send(res, 200, await storedMap(pool, accountId, made.accountId, made.mapId));
      } catch (err) {
        if (err instanceof MapSaveError) throw new HttpError(400, 'invalid', err.message);
        throw err;
      }
    }
    /*
     * Classes the viewer uploaded (docs/homebrew-format.md), theirs alone: the
     * list, one with its file and report, an upload (POST {file}: the report,
     * and the class kept only if the file has no problems), a removal.
     */
    if (route === 'GET /classes') return send(res, 200, { classes: await listClasses(pool, accountId) });
    if (route === 'POST /classes') {
      try {
        return send(res, 200, await uploadClass(pool, accountId, (await readJson(req)).file));
      } catch (err) {
        if (err instanceof ClassLimitError) throw new HttpError(400, 'invalid', err.message);
        throw err;
      }
    }
    if (path[0] === 'classes' && path.length === 2) {
      const key = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(path[1]!) ? path[1]! : '';
      if (method === 'GET') {
        const k = key ? await readClass(pool, accountId, key) : null;
        if (!k) throw new HttpError(404, 'not_found', 'no such class of yours');
        return send(res, 200, k);
      }
      if (method === 'DELETE') {
        if (!key || !(await deleteClass(pool, accountId, key))) throw new HttpError(404, 'not_found', 'no such class of yours');
        return send(res, 200, { ok: true });
      }
    }
    /*
     * Each account's own pictures (a<account>.<n>): its library, to place on maps. Anyone signed in sees one
     * (as they see the library maps it is on); each lists, adds, names and removes their own.
     * POST /images?name=…&category=…: the picture is the body.
     */
    if (route === 'GET /images') return send(res, 200, { pictures: await accountPictures(pool, accountId), max: pictureLimits.perAccount });
    if (route === 'POST /images') {
      const listed = {
        max: pictureLimits.perAccount,
        name: pictureName(url.searchParams.get('name')),
        category: pictureCategory(url.searchParams.get('category')),
        place: picturePlace(jsonParam(url.searchParams.get('place'))),
      };
      try {
        return send(res, 200, { art: `a${accountId}.${await putAccountImage(pool, accountId, await readPicture(req, 'stamp'), listed)}` });
      } catch (err) {
        if (err instanceof PictureLimitError) throw new HttpError(409, 'too_many', err.message);
        throw err;
      }
    }
    if (path[0] === 'images' && path.length === 3) {
      const owner = posInt(path[1], 'account');
      const imageId = posInt(path[2], 'picture');
      if (method === 'GET') {
        const img = await accountImage(pool, owner, imageId);
        return sendImage(res, img && url.searchParams.has('thumb') ? await thumbOf(img) : img);
      }
      if (owner !== accountId) throw new HttpError(403, 'forbidden', 'that picture is not yours');
      if (method === 'PATCH') {
        const b = await readJson(req);
        if (
          !(await setAccountPicture(
            pool,
            accountId,
            imageId,
            pictureName(b.name),
            pictureCategory(b.category),
            'place' in b ? picturePlace(b.place) : undefined,
          ))
        )
          throw new HttpError(404, 'not_found', 'no such picture of yours');
        return send(res, 200, { ok: true });
      }
      if (method === 'DELETE') {
        const outcome = await removeAccountPicture(pool, accountId, imageId);
        if (!outcome) throw new HttpError(404, 'not_found', 'no such picture of yours');
        return send(res, 200, { outcome });
      }
    }
    if (path[0] === 'maps' && path.length >= 3 && /^\d+$/.test(path[1]!)) {
      const owner = posInt(path[1], 'map owner');
      const mapId = posInt(path[2], 'map');
      if (method === 'GET' && path.length === 3) {
        const m = await storedMap(pool, accountId, owner, mapId);
        if (!m) throw new HttpError(404, 'not_found', 'no such map');
        return send(res, 200, m);
      }
      if (method === 'GET' && path[3] === 'picture' && path.length === 4) return sendMapPicture(pool, req, res, url, accountId, null, owner, mapId);
      if (method === 'GET' && path[3] === 'file' && path.length === 4) {
        const file = await storedMapFile(pool, accountId, owner, mapId);
        if (!file) throw new HttpError(404, 'not_found', 'no such map');
        const fileName = `${
          file.name
            .replace(/[^\w -]+/g, '')
            .trim()
            .replace(/\s+/g, '-')
            .slice(0, 60) || 'map'
        }.graywatch-map.json`;
        return send(res, 200, file, { 'content-disposition': `attachment; filename="${fileName}"` });
      }
      if (method === 'POST' && path[3] === 'picture' && path.length === 4) {
        if (owner !== accountId) throw new HttpError(403, 'forbidden', 'only its owner changes a map');
        if (!(await setStoredMapPicture(pool, accountId, mapId, await readPicture(req, 'map', cropOf(url)))))
          throw new HttpError(404, 'not_found', 'no such map of yours');
        return send(res, 200, await storedMap(pool, accountId, owner, mapId));
      }
      if (method === 'DELETE' && path.length === 3) {
        if (owner !== accountId) throw new HttpError(403, 'forbidden', 'only its owner deletes a map');
        const gone = await deleteStoredMap(pool, accountId, mapId);
        if (gone === 'in use') throw new HttpError(409, 'in_use', 'a campaign has a scene on this map: delete those first');
        if (!gone) throw new HttpError(404, 'not_found', 'no such map of yours');
        return send(res, 200, { ok: true });
      }
      if (method === 'PUT' && path.length === 3) {
        if (owner !== accountId) throw new HttpError(403, 'forbidden', 'only its owner edits a map');
        try {
          if (!(await saveStoredMap(pool, accountId, mapId, await readJson(req)))) throw new HttpError(404, 'not_found', 'no such map of yours');
        } catch (err) {
          if (err instanceof MapSaveError) throw new HttpError(400, 'invalid', err.message);
          throw err;
        }
        return send(res, 200, await storedMap(pool, accountId, owner, mapId));
      }
    }

    /* A session for one browser tab: it numbers its intents from 1. */
    if (route === 'POST /sessions') {
      const sessionId = await openSession(pool, accountId);
      return send(res, 200, { sessionId, nextIntentNo: 1 });
    }
    if (method === 'GET' && path[0] === 'sessions' && path.length === 2) {
      const sessionId = posInt(path[1], 'session');
      if (!(await sessionActive(pool, accountId, sessionId))) throw new HttpError(404, 'not_found', 'no such session');
      return send(res, 200, { sessionId, nextIntentNo: await nextIntentNo(pool, accountId, sessionId) });
    }

    if (route === 'POST /intents') {
      const body = await readJson(req);
      const sessionId = posInt(body.sessionId, 'sessionId');
      const intentNo = posInt(body.intentNo, 'intentNo');
      await requireSession(accountId, sessionId);
      const target = (body.target ?? {}) as Record<string, unknown>;
      const intent = body.intent;
      if (!intent || typeof intent !== 'object') throw new HttpError(400, 'invalid', 'intent must be an object');
      const actor = { accountId, sessionId, intentNo };
      /* A new character: numbered like any intent, so a retry returns the same one. */
      if (target.newCharacter === true) {
        const i = intent as { type?: unknown; name?: unknown };
        if (i.type !== 'character.create') throw new HttpError(400, 'invalid', 'a new character starts with character.create');
        const { characterId } = await createCharacter(pool, { ...actor, name: String(i.name ?? '').slice(0, 80) });
        return send(res, 200, { ok: true, events: [], replayed: false, characterId });
      }
      /* The campaign's maker deletes it, letting its characters go; numbered like any intent. */
      if (target.deleteCampaign === true) {
        if ((intent as { type?: unknown }).type !== 'campaign.delete') throw new HttpError(400, 'invalid', 'deleting a campaign is campaign.delete');
        const campaignId = posInt(target.campaignId, 'campaignId');
        if (!(await deleteCampaign(pool, actor, campaignId))) throw new HttpError(404, 'not_found', 'no such campaign of yours');
        return send(res, 200, { ok: true, events: [], replayed: false });
      }
      /* The GM deletes a map from the campaign: its characters step off it first; numbered like any intent. */
      if (target.deleteScene === true) {
        if ((intent as { type?: unknown }).type !== 'scene.delete') throw new HttpError(400, 'invalid', 'deleting a map is scene.delete');
        const campaignId = posInt(target.campaignId, 'campaignId');
        const sceneId = posInt(target.sceneId, 'sceneId');
        try {
          if (!(await deleteScene(pool, actor, campaignId, sceneId))) throw new HttpError(404, 'not_found', 'no such map in this campaign');
        } catch (err) {
          const code = (err as { code?: string }).code;
          if (err instanceof HttpError || !code) throw err;
          throw new HttpError(code === 'forbidden' ? 403 : 400, code, (err as Error).message);
        }
        return send(res, 200, { ok: true, events: [], replayed: false });
      }
      /* The GM removes a player: their characters leave the maps and the campaign, then they do; numbered like any intent. */
      if (target.removeMember === true) {
        const i = intent as { type?: unknown; accountId?: unknown };
        if (i.type !== 'campaign.removeMember') throw new HttpError(400, 'invalid', 'removing a player is campaign.removeMember');
        const campaignId = posInt(target.campaignId, 'campaignId');
        try {
          await removeMember(pool, actor, campaignId, posInt(i.accountId, 'accountId'));
        } catch (err) {
          const code = (err as { code?: string }).code;
          if (code === 'forbidden') throw new HttpError(403, code, (err as Error).message);
          if (code) throw new HttpError(400, code, (err as Error).message);
          throw err;
        }
        return send(res, 200, { ok: true, events: [], replayed: false });
      }
      /* A new map for a campaign (GM): open floor of the given size, with its picture; numbered like any intent. */
      if (target.newScene === true) {
        const i = intent as {
          type?: unknown;
          name?: unknown;
          widthFt?: unknown;
          heightFt?: unknown;
          background?: unknown;
          library?: unknown;
          mapFile?: unknown;
          map?: { accountId?: unknown; mapId?: unknown };
        };
        if (i.type !== 'scene.open') throw new HttpError(400, 'invalid', 'a new map starts with scene.open');
        const name = typeof i.name === 'string' ? i.name.trim().slice(0, 80) : '';
        /* A map from the library: its walls, terrain, heights and picture; the name is the GM's or the library's. */
        const lib = i.library === undefined ? undefined : libraryMap(String(i.library));
        if (i.library !== undefined && !lib) throw new HttpError(400, 'invalid', 'no such map in the library');
        /* A map file: its terrain, heights, doors and lights; its picture uploaded first (background), or a built-in one it names. */
        let file: ReturnType<typeof readMapFile> | undefined;
        if (i.mapFile !== undefined) {
          try {
            file = readMapFile(i.mapFile);
          } catch (err) {
            if (err instanceof MapFileError) throw new HttpError(400, 'invalid', err.message);
            throw err;
          }
        }
        const campaignId = posInt(target.campaignId, 'campaignId');
        /* A map in the library (anyone's): its terrain as it stands, and the picture, heights, light and lights it starts with. */
        if (i.map !== undefined && (await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM opens scenes');
        const stored =
          i.map === undefined ? undefined : await openingOf(pool, accountId, campaignId, posInt(i.map?.accountId, 'map owner'), posInt(i.map?.mapId, 'map'));
        if (stored === null) throw new HttpError(400, 'invalid', 'no such map in the library');
        if (!name && !lib && !file?.name && !stored) throw new HttpError(400, 'invalid', 'a map needs a name');
        const ft = (v: unknown, what: string) => {
          if (!Number.isInteger(v) || (v as number) < 5 || (v as number) > MAP_LIMITS.maxFt || (v as number) % 5)
            throw new HttpError(400, 'invalid', `${what} is 5 to ${MAP_LIMITS.maxFt} ft, in whole squares`);
          return v as number;
        };
        let open: Parameters<typeof createScene>[1];
        if (stored) open = { ...actor, campaignId, name: name || stored.name, fromMap: stored.fromMap, background: stored.background, steps: stored.steps };
        else if (file) {
          const pic = (i.mapFile as { picture?: { builtin?: unknown } }).picture;
          const builtin = typeof pic?.builtin === 'string' && /^builtin\/[a-z0-9][\w.-]{0,80}$/.test(pic.builtin) ? pic.builtin : null;
          const background = typeof i.background === 'string' ? i.background : builtin;
          open = { ...actor, campaignId, name: name || file.name, map: file.map, background, steps: file.steps };
        } else if (lib)
          open = {
            ...actor,
            campaignId,
            name: name || lib.name,
            map: lib.map,
            background: lib.background,
            steps: lib.steps,
          };
        else {
          const width = ft(i.widthFt, 'width');
          const height = ft(i.heightFt, 'height');
          const background = typeof i.background === 'string' ? i.background : null;
          open = { ...actor, campaignId, name, map: { width, height, terrain: '.'.repeat(width * height) }, background };
        }
        try {
          const r = await createScene(pool, open);
          /* New material makes a map in the GM's library, with what the scene opened with. */
          if (!stored) {
            const scene = await loadScene(pool, campaignId, r.sceneId);
            if (scene) await rememberMap(pool, accountId, campaignId, scene, lib ? String(i.library) : undefined);
          }
          return send(res, 200, { ok: true, events: [], replayed: false, sceneId: r.sceneId });
        } catch (err) {
          const code = (err as { code?: string }).code;
          if (code) return send(res, 200, { ok: false, code, message: (err as Error).message, replayed: false });
          throw err;
        }
      }
      if (target.characterId !== undefined) {
        const r = await submitCharacterIntent(pool, { ...actor, characterId: posInt(target.characterId, 'characterId'), intent: intent as CharacterIntent });
        return send(res, 200, r);
      }
      const campaignId = posInt(target.campaignId, 'campaignId');
      const sceneId = posInt(target.sceneId, 'sceneId');
      /* Who may act here is checked as the scene is locked (gate): no round trip of its own. */
      const r = await submitSceneIntent(pool, { ...actor, campaignId, sceneId, intent: intent as SceneIntent, gate: true }).catch((err) => {
        if (err instanceof SceneDenied) throw new HttpError(err.status, err.code, err.message);
        throw err;
      });
      /* The campaign's Discord channel hears of it, after the answer. */
      if (r.ok && !r.replayed) discord.relay(campaignId, sceneId, r.events);
      /* The scene as it now stands, as its page would read it (players: redacted), so the page needn't ask. */
      if (r.ok && r.view) {
        const { scene: held, characters, role } = r.view;
        /* The fog's cells stay out: the page puts this intent's fog events into the blocks it holds. */
        const scene = held.fog ? { ...held, fog: { ...held.fog, revealed: null } } : held;
        return send(res, 200, { ...r, view: { scene: role === 'gm' ? scene : redactScene(scene), characters } });
      }
      return send(res, 200, r);
    }

    /*
     * A character's pictures: its owner and everyone in its campaign see them;
     * its owner and its campaign's GM add them (then set one with character.portrait).
     */
    if (path[0] === 'characters' && path[2] === 'pictures') {
      const characterId = posInt(path[1], 'character');
      const role = await characterPictureRole(pool, characterId, accountId);
      if (!role) throw new HttpError(404, 'not_found', 'no such character');
      if (method === 'GET' && path.length === 4) return sendImage(res, await characterAsset(pool, characterId, posInt(path[3], 'picture')));
      if (method === 'POST' && path.length === 3) {
        if (role === 'player') throw new HttpError(403, 'forbidden', "only the owner or the GM changes a character's picture");
        return send(res, 200, { art: `p${await putCharacterAsset(pool, characterId, await readPicture(req))}` });
      }
    }
    /* A character's backup file, for its owner: restored as a new character from the home page. */
    if (method === 'GET' && path[0] === 'characters' && path[2] === 'backup' && path.length === 3) {
      const file = await characterBackup(pool, posInt(path[1], 'character'), accountId);
      if (!file) throw new HttpError(404, 'not_found', 'no such character of yours');
      return send(res, 200, file, { 'content-disposition': `attachment; filename="${backupFileName(file.name)}"` });
    }
    /* The owner deletes a character for good; not while it is in a campaign. */
    if (method === 'DELETE' && path[0] === 'characters' && path.length === 2) {
      const r = await pool.query<{ r: string }>('SELECT gw.character_delete($1, $2) AS r', [accountId, posInt(path[1], 'character')]);
      const outcome = r.rows[0]?.r;
      if (outcome === 'not_found') throw new HttpError(404, 'not_found', 'no such character of yours');
      if (outcome === 'in_campaign') throw new HttpError(409, 'invalid', 'the character is in a campaign: leave it first, from its page');
      return send(res, 200, { deleted: true });
    }
    if (method === 'GET' && path[0] === 'characters' && path.length === 2) {
      const v = await characterView(pool, posInt(path[1], 'character'), accountId);
      if (!v) throw new HttpError(404, 'not_found', 'no such character');
      return send(res, 200, v);
    }
    if (route === 'POST /campaigns') {
      const body = await readJson(req);
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
      if (!name) throw new HttpError(400, 'invalid', 'a campaign needs a name');
      if (body.ruleset !== undefined && body.ruleset !== 'talents') throw new HttpError(400, 'invalid', 'no such ruleset');
      /* The Graywatch ruleset is still being tried out: the admin's to start campaigns with. */
      if (body.ruleset && !isAdmin(req)) throw new HttpError(403, 'forbidden', 'the Graywatch ruleset is not open yet');
      return send(res, 200, { campaignId: await createCampaign(pool, accountId, name, body.ruleset as 'talents' | undefined) });
    }
    if (path[0] === 'campaigns' && path.length >= 2) {
      const campaignId = posInt(path[1], 'campaign');
      /* Campaign pictures: any member sees them; the GM uploads them. They go with the campaign. */
      if (path[2] === 'assets') {
        const role = await requireMember(accountId, campaignId);
        if (method === 'GET' && path.length === 4) {
          const img = await campaignAsset(pool, campaignId, posInt(path[3], 'asset'));
          return sendImage(res, img && url.searchParams.has('thumb') ? await thumbOf(img) : img);
        }
        /* POST .../assets: a token picture (256 px square); .../assets/map: a map picture (its own shape). */
        if (method === 'POST' && (path.length === 3 || (path.length === 4 && path[3] === 'map'))) {
          if (role !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM adds pictures');
          const kind = path.length === 4 ? 'map' : 'token';
          const crop = kind === 'map' ? cropOf(url) : undefined;
          return send(res, 200, { art: `c${await putCampaignAsset(pool, campaignId, await readPicture(req, kind, crop), kind)}` });
        }
        /* GET .../assets/<n>/library: the GM's own library picture this one was copied from, to set how it is placed. */
        if (method === 'GET' && path.length === 5 && path[4] === 'library') {
          if (role !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM sets pictures');
          const art = await campaignPictureSource(pool, campaignId, posInt(path[3], 'asset'), accountId);
          if (!art) throw new HttpError(404, 'not_found', 'not one of your library pictures');
          return send(res, 200, { art });
        }
        /* POST .../assets/from-library {art: a<me>.<n>}: a copy of one of the GM's own pictures, to place on the campaign's maps. */
        if (method === 'POST' && path.length === 4 && path[3] === 'from-library') {
          if (role !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM adds pictures');
          const art = (await readJson(req)).art;
          const m = typeof art === 'string' ? /^a(\d{1,15})\.(\d{1,9})$/.exec(art) : null;
          if (!m || Number(m[1]) !== accountId) throw new HttpError(400, 'invalid', 'art is one of your own pictures');
          const copy = await accountPictureToCampaign(pool, campaignId, accountId, Number(m[2]));
          if (!copy) throw new HttpError(404, 'not_found', 'no such picture of yours');
          return send(res, 200, { art: copy });
        }
        /* GET .../assets: the list, for the token library page. */
        if (method === 'GET' && path.length === 3) return send(res, 200, { pictures: await campaignAssets(pool, campaignId) });
      }
      /*
       * The campaign's Discord channel, for the GM alone: whether one is set
       * (only the webhook's number shows, never the part that lets one post),
       * what goes to it, and the last failure; set, changed or taken away; tried.
       */
      if (path[2] === 'discord') {
        if (method === 'GET' && path.length === 3) {
          const r = (
            await pool.query<{ role: string | null; webhook_url: string | null; active: boolean | null; sends: LogKind[] | null }>(
              `SELECT gw.member_role($1, $2) AS role, d.webhook_url, d.active, d.sends
               FROM (SELECT 1) x
               LEFT JOIN gw.campaign_discord d ON d.campaign_id = $1`,
              [campaignId, accountId],
            )
          ).rows[0]!;
          if (!r.role) throw new HttpError(404, 'not_found', 'no such campaign');
          if (r.role !== 'gm') throw new HttpError(403, 'forbidden', "only the GM sees the campaign's Discord channel");
          return send(res, 200, {
            webhookId: r.webhook_url ? webhookId(r.webhook_url) : null,
            active: r.active ?? true,
            sends: r.sends ?? ['chat'],
            error: discord.lastError(campaignId),
          });
        }
        if (method === 'PUT' && path.length === 3) {
          const b = await readJson(req);
          const url = b.webhookUrl === undefined || b.webhookUrl === null ? null : typeof b.webhookUrl === 'string' ? b.webhookUrl.trim() : undefined;
          if (url === undefined || (url !== null && url !== '' && !WEBHOOK_URL.test(url)))
            throw new HttpError(
              400,
              'invalid',
              "that is not a Discord webhook address (https://discord.com/api/webhooks/…): copy it from the channel's Integrations",
            );
          if (typeof b.active !== 'boolean') throw new HttpError(400, 'invalid', 'active is true or false');
          if (!Array.isArray(b.sends) || !b.sends.every((k: unknown) => LOG_KIND_IDS.includes(k as LogKind)))
            throw new HttpError(400, 'invalid', `sends lists some of ${LOG_KIND_IDS.join(', ')}`);
          const ok = (
            await pool.query<{ ok: boolean }>('SELECT gw.campaign_discord_set($1, $2, $3, $4, $5) AS ok', [
              campaignId,
              accountId,
              url,
              b.active,
              [...new Set(b.sends as LogKind[])],
            ])
          ).rows[0]!.ok;
          if (!ok) throw new HttpError(403, 'forbidden', "only the GM sets the campaign's Discord channel");
          discord.forget(campaignId);
          return send(res, 200, { ok: true });
        }
        if (method === 'POST' && path.length === 4 && path[3] === 'test') {
          if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM tries the Discord channel');
          const cfg = await discord.config(campaignId);
          if (!cfg) throw new HttpError(400, 'invalid', 'no Discord channel is set');
          const error = await discord.test(cfg.webhookUrl, {
            username: 'Graywatch',
            content: 'Graywatch is connected: this channel will hear from the table.',
          });
          return send(res, 200, { ok: !error, error });
        }
      }
      /*
       * Lore: every member lists what they may see (the GM all of it, a player what was shown to them) and reads it;
       * the GM adds, changes, deletes, reveals and hides it.
       */
      /* The GM's guide to the campaign (places, events, people, puzzles): the GM's alone, read and kept whole. */
      if (path[2] === 'guide' && path.length === 3) {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', "only the GM reads the campaign's guide");
        if (method === 'GET') return send(res, 200, { guide: await readGuide(pool, campaignId) });
        if (method === 'PUT') {
          try {
            return send(res, 200, { guide: await putGuide(pool, campaignId, (await readJson(req)).guide) });
          } catch (err) {
            if (err instanceof GuideError) throw new HttpError(400, 'invalid', err.message);
            throw err;
          }
        }
      }
      if (path[2] === 'lore') {
        const role = await requireMember(accountId, campaignId);
        const gmOnly = () => {
          if (role !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM manages lore');
        };
        const loreId = path.length >= 4 && path[3] !== 'picture' ? posInt(path[3], 'lore') : undefined;
        const put = async (input: Parameters<typeof putLore>[2]) => {
          try {
            const id = await putLore(pool, campaignId, input);
            if (id === null) throw new HttpError(404, 'not_found', 'no such lore');
            return id;
          } catch (err) {
            if (err instanceof LoreError) throw new HttpError(400, 'invalid', err.message);
            throw err;
          }
        };
        if (method === 'GET' && path.length === 3) return send(res, 200, { lore: await listLore(pool, campaignId, accountId) });
        /* New lore: POST .../lore with {title, body, gmOnly}; a picture: POST .../lore/picture?title=...&gmOnly=1 with the picture. */
        if (method === 'POST' && path.length === 3) {
          gmOnly();
          const b = await readJson(req);
          return send(res, 200, { id: await put({ title: b.title, body: b.body ?? '', gmOnly: b.gmOnly }) });
        }
        if (method === 'POST' && path.length === 4 && path[3] === 'picture') {
          gmOnly();
          const assetId = await putCampaignAsset(pool, campaignId, await readPicture(req, 'map'), 'lore');
          return send(res, 200, { id: await put({ title: url.searchParams.get('title'), assetId, gmOnly: url.searchParams.get('gmOnly') === '1' }) });
        }
        if (loreId !== undefined) {
          if (method === 'GET' && path.length === 4) {
            const l = await readLore(pool, campaignId, accountId, loreId);
            if (!l) throw new HttpError(404, 'not_found', 'no such lore');
            return send(res, 200, l);
          }
          if (method === 'GET' && path.length === 5 && path[4] === 'picture') return sendImage(res, await lorePicture(pool, campaignId, accountId, loreId));
          /* Renamed, its text replaced, or made GM-only (which takes it back from the players). */
          if (method === 'PUT' && path.length === 4) {
            gmOnly();
            const b = await readJson(req);
            return send(res, 200, { id: await put({ loreId, title: b.title, body: b.body, gmOnly: b.gmOnly }) });
          }
          /* Its picture replaced. */
          if (method === 'POST' && path.length === 5 && path[4] === 'picture') {
            gmOnly();
            const assetId = await putCampaignAsset(pool, campaignId, await readPicture(req, 'map'), 'lore');
            return send(res, 200, { id: await put({ loreId, assetId }) });
          }
          if (method === 'DELETE' && path.length === 4) {
            gmOnly();
            if (!(await deleteLore(pool, campaignId, loreId))) throw new HttpError(404, 'not_found', 'no such lore');
            return send(res, 200, { ok: true });
          }
          /* Shown to every player ({}), or to those named ({to: [account ids]}); again, it pops up again. */
          if (method === 'POST' && path.length === 5 && path[4] === 'reveal') {
            gmOnly();
            const b = await readJson(req);
            const to = b.to === undefined || b.to === null ? null : Array.isArray(b.to) ? b.to.map((a) => posInt(a, 'player')) : undefined;
            if (to === undefined || (to && !to.length)) throw new HttpError(400, 'invalid', 'to is a list of players, or absent for all');
            if (!(await revealLore(pool, campaignId, loreId, to)))
              throw new HttpError(400, 'invalid', 'GM-only lore stays hidden, and it is shown only to players here');
            return send(res, 200, { ok: true });
          }
          if (method === 'POST' && path.length === 5 && path[4] === 'hide') {
            gmOnly();
            if (!(await hideLore(pool, campaignId, loreId))) throw new HttpError(404, 'not_found', 'no such lore');
            return send(res, 200, { ok: true });
          }
        }
      }
      /* A built-in campaign's lore, added to this campaign (again: brought up to date, keeping what was shown); its scenes the page opens. */
      if (method === 'POST' && path.length === 4 && path[2] === 'packages') {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM adds a campaign package');
        const pkg = campaignPackages().find((p) => p.id === path[3]);
        if (!pkg) throw new HttpError(404, 'not_found', 'no such campaign package');
        for (const l of pkg.lore) {
          if (l.kind === 'text') await putLore(pool, campaignId, { title: l.title, body: readFileSync(l.file, 'utf8'), gmOnly: l.gmOnly, packageRef: l.ref });
          else {
            const assetId = await putCampaignAsset(pool, campaignId, await mapImage(readFileSync(l.file), undefined, pictureLimits.mapStored), 'lore');
            await putLore(pool, campaignId, { title: l.title, assetId, gmOnly: l.gmOnly, packageRef: l.ref });
          }
        }
        await addGuide(pool, campaignId, pkg.guide);
        return send(res, 200, { lore: pkg.lore.length, scenes: pkg.scenes });
      }
      /* The picture of a library map a scene here is on (scene art m<account>.<map>): any member sees it. */
      if (method === 'GET' && path.length === 5 && path[2] === 'map-pictures') {
        await requireMember(accountId, campaignId);
        return sendMapPicture(pool, req, res, url, accountId, campaignId, posInt(path[3], 'map owner'), posInt(path[4], 'map'));
      }
      /* The campaign's own picture for a library monster (the GM's), or back to the built-in one with art null. */
      if (method === 'PUT' && path.length === 3 && path[2] === 'monster-art') {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM sets pictures');
        const body = await readJson(req);
        const sourceRef = typeof body.sourceRef === 'string' ? body.sourceRef : '';
        if (!MONSTERS.some((m) => m.id === sourceRef)) throw new HttpError(400, 'invalid', 'no such monster in the library');
        const art = body.art ?? null;
        if (art !== null) {
          const own = typeof art === 'string' ? /^c([1-9]\d{0,9})$/.exec(art) : null;
          const builtin = typeof art === 'string' && /^builtin\/[a-z0-9][\w.-]{0,80}$/.test(art);
          if (!own && !builtin) throw new HttpError(400, 'invalid', 'art is c<number>, builtin/<file> or null');
          if (own && !(await campaignAsset(pool, campaignId, Number(own[1])))) throw new HttpError(404, 'not_found', 'no such picture in this campaign');
        }
        await pool.query('SELECT gw.campaign_monster_art_set($1, $2, $3)', [campaignId, sourceRef, art]);
        return send(res, 200, { sourceRef, art });
      }
      if (method === 'GET' && path.length === 2) {
        const v = await campaignView(pool, campaignId, accountId);
        if (!v) throw new HttpError(404, 'not_found', 'no such campaign');
        return send(res, 200, v);
      }
      /* The GM moves the players to another map: theirs is the only one they see. */
      if (method === 'POST' && path.length === 3 && path[2] === 'current') {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM moves the players');
        const sceneId = posInt((await readJson(req)).sceneId, 'sceneId');
        const was = (await pool.query<{ current: number | null }>('SELECT gw.campaign_current($1) AS current', [campaignId])).rows[0]?.current ?? null;
        const r = await pool.query<{ ok: boolean }>('SELECT gw.campaign_current_set($1, $2) AS ok', [campaignId, sceneId]);
        if (!r.rows[0]?.ok) throw new HttpError(404, 'not_found', 'no such map in this campaign');
        /* A screen the GM darkened lifts when the players leave that map. */
        if (was !== null && was !== sceneId && (await loadScene(pool, campaignId, was))?.dark) {
          const sessionId = await openSession(pool, accountId);
          await submitSceneIntent(pool, { accountId, sessionId, intentNo: 1, campaignId, sceneId: was, intent: { type: 'screen.dark', on: false } });
        }
        return send(res, 200, { currentSceneId: sceneId });
      }
      /* The GM opens the campaign to the players (on a map) or closes it. */
      if (method === 'POST' && path.length === 3 && path[2] === 'open') {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM opens or closes the campaign');
        const body = await readJson(req);
        if (typeof body.open !== 'boolean') throw new HttpError(400, 'invalid', 'open is true or false');
        const sceneId = body.sceneId === undefined || body.sceneId === null ? null : posInt(body.sceneId, 'sceneId');
        const r = await pool.query<{ ok: boolean }>('SELECT gw.campaign_open_set($1, $2, $3) AS ok', [campaignId, body.open, sceneId]);
        if (!r.rows[0]?.ok) throw new HttpError(404, 'not_found', 'no such map in this campaign');
        const c = await pool.query<{ current: number | null }>('SELECT gw.campaign_current($1) AS current', [campaignId]);
        return send(res, 200, { open: body.open, currentSceneId: c.rows[0]?.current ?? null });
      }
      /* The GM's joining settings: listed on everyone's home page, and whether characters wait for approval. */
      if (method === 'POST' && path.length === 3 && path[2] === 'joining') {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM changes how players join');
        const body = await readJson(req);
        if (typeof body.lookingForPlayers !== 'boolean' || typeof body.approvalRequired !== 'boolean')
          throw new HttpError(400, 'invalid', 'lookingForPlayers and approvalRequired are true or false');
        await pool.query('SELECT gw.campaign_joining_set($1, $2, $3)', [campaignId, body.lookingForPlayers, body.approvalRequired]);
        return send(res, 200, { lookingForPlayers: body.lookingForPlayers, approvalRequired: body.approvalRequired });
      }
      /* The GM's say on who rolls: for each kind of roll, and whether players may type in their own dice. */
      if (method === 'POST' && path.length === 3 && path[2] === 'rolls') {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM changes who rolls');
        const body = await readJson(req);
        const rolls = campaignRollsOf(body.rolls);
        if (!rolls || typeof body.manual !== 'boolean')
          throw new HttpError(400, 'invalid', 'rolls gives engine, player or choice for each kind; manual is true or false');
        await setCampaignRolls(pool, accountId, campaignId, rolls, body.manual);
        return send(res, 200, { rolls, manual: body.manual });
      }
      /* The GM's say on how moves show: walked or at once, and the pace, in an encounter and out of one. */
      if (method === 'POST' && path.length === 3 && path[2] === 'motion') {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM changes how moves show');
        const body = await readJson(req);
        const one = (m: unknown) => {
          const o = m as { walk?: unknown; speed?: unknown } | null;
          return o && typeof o.walk === 'boolean' && (o.speed === 'slow' || o.speed === 'medium' || o.speed === 'fast')
            ? { walk: o.walk, speed: o.speed }
            : null;
        };
        const motion = { combat: one(body.combat), explore: one(body.explore) };
        if (!motion.combat || !motion.explore)
          throw new HttpError(400, 'invalid', 'combat and explore each give walk (true or false) and speed (slow, medium or fast)');
        await pool.query('SELECT gw.campaign_motion_set($1, $2)', [campaignId, JSON.stringify(motion)]);
        return send(res, 200, motion);
      }
      /* The GM's free feats: the character levels at which every character in the campaign picks a feat. */
      if (method === 'POST' && path.length === 3 && path[2] === 'free-feats') {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM gives free feats');
        const body = await readJson(req);
        const levels = freeFeatLevels(body.levels);
        if (!levels) throw new HttpError(400, 'invalid', 'levels is a list of character levels from 1 to 20');
        await setFreeFeats(pool, accountId, campaignId, levels);
        return send(res, 200, { levels });
      }
      /* Anyone joins, as a player, a campaign looking for players; not one they were removed from. */
      if (method === 'POST' && path.length === 3 && path[2] === 'join') {
        const r = await pool.query<{ ok: boolean }>('SELECT gw.campaign_join_listed($1, $2) AS ok', [campaignId, accountId]);
        if (!r.rows[0]?.ok) throw new HttpError(404, 'not_found', 'this campaign is not looking for players');
        return send(res, 200, { campaignId });
      }
      /* The GM turns the invite link on (a fresh code each time) or off. */
      if (method === 'POST' && path.length === 3 && path[2] === 'invite') {
        if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM manages invites');
        const body = await readJson(req);
        const code = body.on === false ? null : randomBytes(9).toString('base64url');
        await pool.query('SELECT gw.campaign_invite_set($1, $2)', [campaignId, code]);
        return send(res, 200, { inviteCode: code });
      }
    }
    if (path[0] === 'invites' && path.length === 2) {
      const code = path[1]!.slice(0, 40);
      if (method === 'GET') {
        const v = await invitePreview(pool, code, accountId);
        if (!v) throw new HttpError(404, 'not_found', 'this invite link is not valid any more');
        return send(res, 200, v);
      }
      if (method === 'POST') {
        const r = await pool.query<{ campaign_id: number | null }>('SELECT campaign_id FROM gw.invite_accept($1, $2)', [code, accountId]);
        const campaignId = r.rows[0]?.campaign_id;
        if (!campaignId) throw new HttpError(404, 'not_found', 'this invite link is not valid any more');
        return send(res, 200, { campaignId: Number(campaignId) });
      }
    }
    /* A map as a file (GM): terrain, heights, doors, light, lights and its picture; added to a campaign from "Add a map". */
    if (method === 'GET' && path[0] === 'scenes' && path.length === 4 && path[3] === 'map-file') {
      const campaignId = posInt(path[1], 'campaign');
      const sceneId = posInt(path[2], 'scene');
      if ((await requireMember(accountId, campaignId)) !== 'gm') throw new HttpError(403, 'forbidden', 'only the GM downloads maps');
      const scene = await loadScene(pool, campaignId, sceneId);
      const map = scene && (await loadMap(pool, scene.map.id));
      if (!scene || !map) throw new HttpError(404, 'not_found', 'no such scene');
      const file: MapFile = mapFileOf(scene, map, ENGINE_VERSION);
      const bg = scene.background ?? null;
      const shared = bg ? /^m(\d+)\.(\d+)$/.exec(bg) : null;
      if (bg?.startsWith('builtin/')) file.picture = { builtin: bg };
      else if (shared) {
        const img = await scenePicture(pool, campaignId, Number(shared[1]), Number(shared[2]));
        if (img) file.picture = { mime: img.mime, data: Buffer.from(img.bytes).toString('base64') };
      } else if (bg && /^c\d+$/.test(bg)) {
        const img = await campaignAsset(pool, campaignId, Number(bg.slice(1)));
        if (img) file.picture = { mime: img.mime, data: Buffer.from(img.bytes).toString('base64') };
      }
      /* The pictures placed on it go inside, each the image itself. */
      const num = (art: unknown) => (typeof art === 'string' && /^c\d+$/.test(art) ? Number(art.slice(1)) : 0);
      const placed = await campaignAssetsById(pool, campaignId, (file.images ?? []).map((m) => num(m.art)).filter(Boolean));
      file.images = (file.images ?? []).flatMap((m) => {
        if (typeof m.art === 'string' && PROP_ART.test(m.art)) return [m];
        const img = placed.get(num(m.art));
        return img ? [{ ...m, art: embedded(img) }] : [];
      });
      const fileName = `${
        scene.name
          .replace(/[^\w -]+/g, '')
          .trim()
          .replace(/\s+/g, '-')
          .slice(0, 60) || 'map'
      }.graywatch-map.json`;
      return send(res, 200, file, { 'content-disposition': `attachment; filename="${fileName}"` });
    }
    if (method === 'GET' && path[0] === 'scenes' && (path.length === 3 || (path.length === 4 && path[3] === 'events'))) {
      const campaignId = posInt(path[1], 'campaign');
      const sceneId = posInt(path[2], 'scene');
      const read = await sceneRead(pool, accountId, campaignId, sceneId);
      const role = allowed(read?.access, sceneId);
      const view = read?.view;
      if (!view) throw new HttpError(404, 'not_found', 'no such scene');
      const gm = role === 'gm';
      const url = new URL(req.url ?? '/', 'http://x');
      /* The map the page already holds (?map=<id>): a map id names one version for good, so it needn't come again. */
      if (path.length === 3) {
        const kept = view.map !== null && url.searchParams.get('map') === view.scene.map.id;
        const { fogBlocks, ...rest } = view;
        return send(res, 200, { ...rest, map: kept ? undefined : view.map, scene: gm ? view.scene : redactScene(view.scene), role, fog: fogSince(view, url) });
      }
      const after = url.searchParams.has('after') ? Number(url.searchParams.get('after')) : Math.max(0, view.scene.version - 200);
      if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, 'invalid', 'after must be a whole number');
      const characterIds = sceneCharacterIds(view.scene)
        .filter((id) => /^\d+$/.test(id))
        .map(Number);
      /* The log shows that the fog was revealed, not what: the page has its blocks. */
      const events = (await readSceneLog(pool, campaignId, sceneId, after, characterIds)).map((e) =>
        e.type === 'fog.revealed' ? { ...e, payload: { type: 'fog.revealed' } } : e,
      );
      return send(res, 200, gm ? events : visibleEvents(events, hiddenIds(view.scene)));
    }

    throw new HttpError(404, 'not_found', 'no such route');
  }

  function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string) {
    if (!staticRoot || (req.method !== 'GET' && req.method !== 'HEAD')) return send(res, 404, { code: 'not_found' });
    let file = resolve(staticRoot, '.' + normalize(decodeURIComponent(pathname)));
    if (file !== staticRoot && !file.startsWith(staticRoot + sep)) return send(res, 404, { code: 'not_found' });
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(staticRoot, 'index.html'); /* client-side routes */
    if (!existsSync(file)) return send(res, 404, { code: 'not_found' });
    const hashed = /\/assets\//.test(file);
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    const zip = gzipOk.has(res) && COMPRESSIBLE.test(type) && statSync(file).size >= GZIP_FROM;
    res.writeHead(200, {
      'content-type': type,
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(zip ? { 'content-encoding': 'gzip', vary: 'Accept-Encoding' } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    if (zip)
      createReadStream(file)
        .pipe(createGzip({ level: 6 }))
        .pipe(res);
    else createReadStream(file).pipe(res);
  }

  const handle = (req: http.IncomingMessage, res: http.ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) gzipOk.add(res);
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
    const path = url.pathname.slice(5).split('/').filter(Boolean);
    timing
      .run({ t0: performance.now(), db: 0, n: 0, each: [] }, () => api(req, res, path, url))
      .catch((err: unknown) => {
        if (err instanceof HttpError) return send(res, err.status, { ok: false, code: err.code, message: err.message });
        const coded = err as { code?: string; message?: string };
        if (coded.code === 'forbidden' || coded.code === 'not_found' || coded.code === 'invalid')
          return send(res, coded.code === 'invalid' ? 400 : coded.code === 'forbidden' ? 403 : 404, { ok: false, code: coded.code, message: coded.message });
        console.error(err);
        send(res, 500, { ok: false, code: 'internal', message: 'something went wrong' });
      });
  };
  const server = opts.tls ? https.createServer({ cert: opts.tls.cert, key: opts.tls.key }, handle) : http.createServer(handle);
  /*
   * Browsers keep a connection open between requests; Node's default closes
   * it after 5 idle seconds, so a move after a pause paid a new connection
   * and TLS handshake (a few round trips). Two minutes covers a turn.
   */
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;

  /* ---------------- live events ---------------- */

  interface Watcher {
    ws: WebSocket;
    accountId: number;
    /* Watched scenes ('campaign.scene') and the watcher's role in each. */
    scenes: Map<string, string>;
    /* Campaigns the watcher is a member of and listens to: it hears when they open, close or move. */
    campaigns: Set<number>;
  }
  const watchers = new Set<Watcher>();
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return socket.destroy();
    accountOf(req)
      .then((accountId) => {
        if (accountId === null) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          return socket.destroy();
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          const w: Watcher = { ws, accountId, scenes: new Map(), campaigns: new Set() };
          watchers.add(w);
          ws.on('close', () => watchers.delete(w));
          ws.on('message', (data) => {
            onMessage(w, String(data)).catch((err) => {
              ws.send(JSON.stringify({ op: 'error', message: err instanceof HttpError ? err.message : 'something went wrong' }));
            });
          });
          ws.send(JSON.stringify({ op: 'hello', accountId, build }));
        });
      })
      .catch(() => socket.destroy());
  });

  async function onMessage(w: Watcher, text: string) {
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'invalid', 'messages are JSON');
    }
    if (m.op === 'watch') {
      const campaignId = posInt(m.campaignId, 'campaignId');
      const sceneId = posInt(m.sceneId, 'sceneId');
      await requireMember(w.accountId, campaignId);
      w.campaigns.add(campaignId);
      w.scenes.set(`${campaignId}.${sceneId}`, await requireSceneAccess(w.accountId, campaignId, sceneId));
      w.ws.send(JSON.stringify({ op: 'watching', campaignId, sceneId }));
      /* A demo left on the bot's move (the server restarted mid-turn) picks up again when someone looks. */
      bot?.poke(campaignId, sceneId);
    } else if (m.op === 'campaign') {
      /* A page with no map to watch (the campaign is closed) still hears when it opens. */
      const campaignId = posInt(m.campaignId, 'campaignId');
      await requireMember(w.accountId, campaignId);
      w.campaigns.add(campaignId);
      w.ws.send(JSON.stringify({ op: 'listening', campaignId }));
    } else if (m.op === 'unwatch') {
      w.scenes.delete(`${m.campaignId}.${m.sceneId}`);
    } else if (m.op === 'ping') {
      w.ws.send(JSON.stringify({ op: 'pong' }));
    } else if (m.op === 'mark') {
      /* A ping on the map: passed to everyone watching the scene, never stored. */
      const key = `${posInt(m.campaignId, 'campaignId')}.${posInt(m.sceneId, 'sceneId')}`;
      if (!w.scenes.has(key)) throw new HttpError(403, 'forbidden', 'watch the scene first');
      const pos = m.pos as { x?: unknown; y?: unknown } | undefined;
      if (!pos || !Number.isInteger(pos.x) || !Number.isInteger(pos.y)) throw new HttpError(400, 'invalid', 'pos needs integer x and y');
      const msg = JSON.stringify({
        op: 'mark',
        campaignId: Number(m.campaignId),
        sceneId: Number(m.sceneId),
        pos: { x: pos.x, y: pos.y },
        accountId: w.accountId,
      });
      for (const o of watchers) if (o.ws.readyState === WebSocket.OPEN && o.scenes.has(key)) o.ws.send(msg);
    } else throw new HttpError(400, 'invalid', 'unknown op');
  }

  /* One connection listens for every stream; events go to whoever watches the scene. */
  let listener: pg.PoolClient | null = null;
  let closed = false;
  const listen = async () => {
    listener = await pool.connect();
    listener.on('notification', (n) => {
      if (n.channel !== EVENTS_CHANNEL || !n.payload) return;
      const p = JSON.parse(n.payload);
      if (p.op === 'current') return moved(p);
      if (p.op === 'lore') return loreChanged(p);
      if (p.op === 'motion') return motionChanged(p);
      if (bot && p.stream === 'scene') {
        const [c, sc] = String(p.streamId).split('.').map(Number) as [number, number];
        bot.poke(c, sc);
      }
      forward(p).catch((err) => console.error('forwarding events', err));
    });
    listener.on('error', (err) => {
      console.error('event listener', err);
      listener?.release(err);
      listener = null;
      if (!closed) setTimeout(() => listen().catch((e) => console.error(e)), 1000);
    });
    await listener.query(`LISTEN ${EVENTS_CHANNEL}`);
  };
  const ready = listen();

  /*
   * The GM moved the players to another map, or opened or closed the
   * campaign: every page open on the campaign hears of it, and players' pages
   * follow. A player watching a map that is no longer theirs (any map, while
   * closed) stops getting its events.
   */
  function moved(p: { campaignId: number; sceneId: number | null; open: boolean }) {
    const prefix = `${p.campaignId}.`;
    const msg = JSON.stringify({ op: 'current', campaignId: p.campaignId, sceneId: p.sceneId, open: p.open });
    for (const w of watchers) {
      if (!w.campaigns.has(p.campaignId)) continue;
      const keys = [...w.scenes.keys()].filter((k) => k.startsWith(prefix));
      for (const k of keys) if (w.scenes.get(k) !== 'gm' && (!p.open || k !== `${prefix}${p.sceneId}`)) w.scenes.delete(k);
      if (w.ws.readyState === WebSocket.OPEN) w.ws.send(msg);
    }
  }

  /* The GM's movement settings changed: every open page of the campaign takes them up. */
  function motionChanged(p: { campaignId: number; motion: unknown }) {
    const msg = JSON.stringify({ op: 'motion', campaignId: p.campaignId, motion: p.motion });
    for (const w of watchers) if (w.campaigns.has(p.campaignId) && w.ws.readyState === WebSocket.OPEN) w.ws.send(msg);
  }

  /*
   * Lore changed: every open page of the campaign hears which piece (not what it is), and reads its list again;
   * the players it was just shown to (to: their ids, or null for all) are told to show it.
   */
  function loreChanged(p: { campaignId: number; loreId: number; to: number[] | null; shown: boolean }) {
    for (const w of watchers) {
      if (!w.campaigns.has(p.campaignId) || w.ws.readyState !== WebSocket.OPEN) continue;
      const shown = p.shown && (p.to === null || p.to.includes(w.accountId));
      w.ws.send(JSON.stringify({ op: 'lore', campaignId: p.campaignId, loreId: p.loreId, shown }));
    }
  }

  async function forward(n: { stream: 'scene' | 'character'; streamId: string; fromSeq: number; toSeq: number }) {
    if (!watchers.size) return;
    let scenes: string[];
    let events: StoredEvent[];
    if (n.stream === 'scene') {
      const [c, s] = n.streamId.split('.').map(Number) as [number, number];
      scenes = [n.streamId];
      if (![...watchers].some((w) => w.scenes.has(n.streamId))) return;
      events = await readEvents(pool, { stream: 'scene', campaignId: c, sceneId: s }, n.fromSeq - 1, n.toSeq);
    } else {
      const id = Number(n.streamId);
      scenes = await scenesOfCharacter(pool, id);
      if (![...watchers].some((w) => scenes.some((s) => w.scenes.has(s)))) return;
      events = await readEvents(pool, { stream: 'character', characterId: id }, n.fromSeq - 1, n.toSeq);
    }
    /* GMs get every event; players get those that name no hidden token, per scene. */
    const msg = (evs: StoredEvent[]) => JSON.stringify({ op: 'events', stream: n.stream, streamId: n.streamId, events: evs });
    const full = msg(events);
    const forPlayers = new Map<string, string>();
    for (const w of watchers) {
      if (w.ws.readyState !== WebSocket.OPEN) continue;
      const watched = scenes.filter((s) => w.scenes.has(s));
      if (!watched.length) continue;
      if (watched.some((s) => w.scenes.get(s) === 'gm')) {
        w.ws.send(full);
        continue;
      }
      const s = watched[0]!;
      if (!forPlayers.has(s)) {
        const [c, id] = s.split('.').map(Number) as [number, number];
        const scene = await loadScene(pool, c, id);
        forPlayers.set(s, msg(scene ? visibleEvents(events, hiddenIds(scene)) : []));
      }
      w.ws.send(forPlayers.get(s)!);
    }
  }

  /* Keep connections alive through proxies that drop idle ones. */
  const heartbeat = setInterval(() => {
    for (const w of watchers) if (w.ws.readyState === WebSocket.OPEN) w.ws.ping();
  }, 30_000);

  return {
    server,
    setTls(tls) {
      if (server instanceof https.Server) server.setSecureContext({ cert: tls.cert, key: tls.key });
    },
    async close() {
      closed = true;
      bot?.stop();
      await bot?.idle();
      clearInterval(heartbeat);
      for (const w of watchers) w.ws.terminate();
      wss.close();
      await ready.catch(() => {});
      if (listener) {
        await listener.query(`UNLISTEN ${EVENTS_CHANNEL}`).catch(() => {});
        listener.release();
      }
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
