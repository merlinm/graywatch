/*
 * Lore: a campaign's handouts and background (text or a picture), which the
 * GM reveals to the players. The rules live in the database (020_lore.sql);
 * this is the server's side of them, and the campaign packages that bring
 * lore of their own.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import type { Image } from './assets';

type Db = Pick<pg.Pool, 'query'>;

/** A piece of lore as the list shows it: no text. The GM also sees who it was shown to and where it came from. */
export interface LoreEntry {
  id: number;
  title: string;
  kind: 'text' | 'image';
  gmOnly: boolean;
  revealedAll: boolean;
  /** GM only: the players it was shown to, one by one. */
  revealedTo?: number[];
  /** GM only: its place in a campaign package. */
  packageRef?: string;
  /** Characters of text. */
  size: number;
  updated: string;
}

export interface Lore {
  id: number;
  title: string;
  kind: 'text' | 'image';
  gmOnly: boolean;
  body?: string;
}

export const LORE_LIMITS = { title: 120, body: 200_000 };

export class LoreError extends Error {}

interface ListRow {
  lore_id: number;
  title: string;
  kind: 'text' | 'image';
  gm_only: boolean;
  revealed_all: boolean;
  revealed_to: string[] | null;
  package_ref: string | null;
  size: number;
  updated: Date;
}

/** The lore a member may see, in order; nothing for one who is not a member. */
export async function listLore(db: Db, campaignId: number, accountId: number): Promise<LoreEntry[]> {
  const r = await db.query<ListRow>('SELECT * FROM gw.lore_list($1, $2)', [campaignId, accountId]);
  return r.rows.map((l) => ({
    id: l.lore_id,
    title: l.title,
    kind: l.kind,
    gmOnly: l.gm_only,
    revealedAll: l.revealed_all,
    ...(l.revealed_to ? { revealedTo: l.revealed_to.map(Number) } : {}),
    ...(l.package_ref ? { packageRef: l.package_ref } : {}),
    size: l.size,
    updated: l.updated.toISOString(),
  }));
}

/** One piece of lore with its text, if the member may see it. */
export async function readLore(db: Db, campaignId: number, accountId: number, loreId: number): Promise<Lore | null> {
  const r = await db.query<{ lore_id: number; title: string; kind: 'text' | 'image'; body: string | null; gm_only: boolean }>(
    'SELECT lore_id, title, kind, body, gm_only FROM gw.lore_read($1, $2, $3)',
    [campaignId, accountId, loreId],
  );
  const l = r.rows[0];
  if (!l) return null;
  return { id: l.lore_id, title: l.title, kind: l.kind, gmOnly: l.gm_only, ...(l.body !== null ? { body: l.body } : {}) };
}

/** The picture of a piece of lore, if the member may see it. */
export async function lorePicture(db: Db, campaignId: number, accountId: number, loreId: number): Promise<Image | null> {
  const r = await db.query<Image>(
    `SELECT a.mime, a.bytes, a.sha256
     FROM gw.lore_read($1, $2, $3) l
     JOIN gw.campaign_asset a ON a.campaign_id = $1 AND a.asset_id = l.asset_id`,
    [campaignId, accountId, loreId],
  );
  return r.rows[0] ?? null;
}

const cleanTitle = (t: unknown): string | null => {
  if (t === undefined || t === null) return null;
  const s = String(t).replace(/\s+/g, ' ').trim().slice(0, LORE_LIMITS.title);
  if (!s) throw new LoreError('lore needs a title');
  return s;
};

const cleanBody = (b: unknown): string | null => {
  if (b === undefined || b === null) return null;
  if (typeof b !== 'string') throw new LoreError('the text is a string');
  const s = b.replace(/\r\n?/g, '\n');
  if (s.length > LORE_LIMITS.body) throw new LoreError(`lore text can be at most ${LORE_LIMITS.body} characters`);
  return s;
};

/**
 * Adds lore, or (`loreId` given) changes it: what is not given stays as it
 * was. A package's lore (`packageRef`) replaces what the campaign already has
 * from that place. Returns the lore's id, or null for lore that is not there.
 */
export async function putLore(
  db: Db,
  campaignId: number,
  input: { loreId?: number; title?: unknown; body?: unknown; assetId?: number; gmOnly?: unknown; packageRef?: string },
): Promise<number | null> {
  const title = cleanTitle(input.title);
  const body = cleanBody(input.body);
  const kind = body !== null ? 'text' : input.assetId !== undefined ? 'image' : null;
  if (input.loreId === undefined && (!title || !kind)) throw new LoreError('new lore needs a title and its text or picture');
  if (input.gmOnly !== undefined && typeof input.gmOnly !== 'boolean') throw new LoreError('gmOnly is true or false');
  const r = await db.query<{ lore_id: number | null }>('SELECT lore_id FROM gw.lore_put($1, $2, $3, $4, $5, $6, $7, $8)', [
    campaignId,
    input.loreId ?? null,
    title,
    kind,
    body,
    input.assetId ?? null,
    input.gmOnly ?? null,
    input.packageRef ?? null,
  ]);
  return r.rows[0]?.lore_id ?? null;
}

/** Shows lore to every player (`to` absent) or to those named. False: no such lore, GM-only lore, or not a player here. */
export async function revealLore(db: Db, campaignId: number, loreId: number, to: number[] | null): Promise<boolean> {
  const r = await db.query<{ ok: boolean }>('SELECT gw.lore_reveal($1, $2, $3) AS ok', [campaignId, loreId, to]);
  return !!r.rows[0]?.ok;
}

export async function hideLore(db: Db, campaignId: number, loreId: number): Promise<boolean> {
  const r = await db.query<{ ok: boolean }>('SELECT gw.lore_hide($1, $2) AS ok', [campaignId, loreId]);
  return !!r.rows[0]?.ok;
}

export async function deleteLore(db: Db, campaignId: number, loreId: number): Promise<boolean> {
  const r = await db.query<{ ok: boolean }>('SELECT gw.lore_delete($1, $2) AS ok', [campaignId, loreId]);
  return !!r.rows[0]?.ok;
}

/** A text file's title: its first `# ` heading, else the file's name without its number or extension. */
export function loreTitle(fileName: string, text?: string): string {
  const h = text && /^#\s+(.+?)\s*#*\s*$/m.exec(text);
  if (h) return h[1]!.slice(0, LORE_LIMITS.title);
  const base = fileName
    .replace(/\.[^.]*$/, '')
    .replace(/^\d+[-_ ]+/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, LORE_LIMITS.title) || 'Lore';
}

/* ---------------- campaign packages ---------------- */

/**
 * A fight prepared on a package's scene: its monsters placed hidden, and an
 * encounter of those needed for a party of three. A monster with `from` is
 * for bigger parties: placed (hidden, its name saying so) but left out of
 * the roster, for the GM to add.
 */
export interface PackageEncounter {
  name: string;
  monsters: { monster: string; name?: string; x: number; y: number; from?: number; shown?: boolean }[];
}

/** Someone met on a map rather than fought: placed shown (unless hidden), on the neutral side (or the party's, for an ally). */
export interface PackageNpc {
  monster: string;
  name: string;
  x: number;
  y: number;
  side?: 'neutral' | 'party';
  hidden?: boolean;
}

export interface PackageScene {
  name: string;
  library: string;
  encounters?: PackageEncounter[];
  npcs?: PackageNpc[];
}

/** A built-in campaign: its lore (players' and GM's) and the maps of its scenes. */
export interface CampaignPackage {
  id: string;
  title: string;
  levels: string;
  summary: string;
  /** Scenes to open, in order: a library map each, with the fights prepared on it. */
  scenes: PackageScene[];
  /** The lore, in order: the players' first, then the GM's. */
  lore: { ref: string; title: string; gmOnly: boolean; file: string; kind: 'text' | 'image' }[];
  /** Its GM's guide (engine CampaignGuide): places, events, people, puzzles. */
  guide?: unknown;
}

/* The packages live in the repository's content/campaigns; one folder each, with a campaign.json. */
const CONTENT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'content', 'campaigns');
const TEXT = new Set(['.md', '.txt']);
const PICTURE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);

let packages: CampaignPackage[] | null = null;

/** The built-in campaign packages, read once. */
export function campaignPackages(root = CONTENT): CampaignPackage[] {
  if (packages && root === CONTENT) return packages;
  const found: CampaignPackage[] = [];
  let dirs: string[] = [];
  try {
    dirs = readdirSync(root).sort();
  } catch {
    return [];
  }
  for (const dir of dirs) {
    const at = join(root, dir);
    let manifest: Omit<CampaignPackage, 'id' | 'lore'> & { titles?: Record<string, string> };
    try {
      if (!statSync(at).isDirectory()) continue;
      manifest = JSON.parse(readFileSync(join(at, 'campaign.json'), 'utf8'));
    } catch {
      continue;
    }
    const id = dir.replace(/^\d+-/, '');
    const lore: CampaignPackage['lore'] = [];
    for (const [sub, gmOnly] of [
      ['players', false],
      ['gm', true],
    ] as const) {
      let files: string[] = [];
      try {
        files = readdirSync(join(at, sub)).sort();
      } catch {
        continue;
      }
      for (const f of files) {
        const ext = extname(f).toLowerCase();
        const file = join(at, sub, f);
        if (TEXT.has(ext)) lore.push({ ref: `${id}/${sub}/${f}`, title: loreTitle(f, readFileSync(file, 'utf8')), gmOnly, file, kind: 'text' });
        else if (PICTURE.has(ext)) lore.push({ ref: `${id}/${sub}/${f}`, title: manifest.titles?.[f] ?? loreTitle(f), gmOnly, file, kind: 'image' });
      }
    }
    found.push({ id, title: manifest.title, levels: manifest.levels, summary: manifest.summary, scenes: manifest.scenes ?? [], lore, guide: manifest.guide });
  }
  if (root === CONTENT) packages = found;
  return found;
}
