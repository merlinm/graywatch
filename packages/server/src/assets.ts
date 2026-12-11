/*
 * Token pictures and the GM's token library. Uploads are decoded and
 * re-encoded as a 256 x 256 WebP (cropped to fill), so what is stored and
 * served is always a small, plain image whatever was sent. Kept in Postgres
 * for now; these functions are the only way in, so another store can take
 * their place.
 */

import { createHash } from 'node:crypto';
import type pg from 'pg';
import sharp from 'sharp';

type Db = pg.Pool | pg.PoolClient;

export const MAX_UPLOAD = 8 << 20;
const SIZE = 256;
const FORMATS = new Set(['png', 'jpeg', 'webp', 'gif']);

export class ImageError extends Error {}

export interface Image {
  mime: string;
  bytes: Buffer;
  sha256: string;
}

/** Turns an upload into a token picture, or throws ImageError. */
export async function tokenImage(upload: Buffer): Promise<Image> {
  let bytes: Buffer;
  try {
    const img = sharp(upload, { limitInputPixels: 50_000_000, animated: false });
    const meta = await img.metadata();
    if (!meta.format || !FORMATS.has(meta.format)) throw new ImageError('send a PNG, JPEG, WebP or GIF picture');
    bytes = await img.rotate().resize(SIZE, SIZE, { fit: 'cover' }).webp({ quality: 85 }).toBuffer();
  } catch (err) {
    if (err instanceof ImageError) throw err;
    throw new ImageError('that is not a picture this server can read');
  }
  return { mime: 'image/webp', bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

export async function putLibraryAsset(db: Db, accountId: number, img: Image): Promise<number> {
  const r = await db.query<{ asset_id: number }>('SELECT asset_id FROM gw.asset_put($1, $2, $3, $4)', [accountId, img.mime, img.bytes, img.sha256]);
  return r.rows[0]!.asset_id;
}

export async function putCampaignAsset(db: Db, campaignId: number, img: Image): Promise<number> {
  const r = await db.query<{ asset_id: number }>('SELECT asset_id FROM gw.campaign_asset_put($1, $2, $3, $4)', [campaignId, img.mime, img.bytes, img.sha256]);
  return r.rows[0]!.asset_id;
}

/** Library image to campaign image; null if the GM has no such image. */
export async function importToCampaign(db: Db, campaignId: number, accountId: number, assetId: number): Promise<number | null> {
  const r = await db.query<{ asset_id: number | null }>('SELECT asset_id FROM gw.campaign_asset_import($1, $2, $3)', [campaignId, accountId, assetId]);
  return r.rows[0]?.asset_id ?? null;
}

/** Campaign image to library image; null if the campaign has no such image. */
export async function importToLibrary(db: Db, accountId: number, campaignId: number, assetId: number): Promise<number | null> {
  const r = await db.query<{ asset_id: number | null }>('SELECT asset_id FROM gw.asset_import($1, $2, $3)', [accountId, campaignId, assetId]);
  return r.rows[0]?.asset_id ?? null;
}

export async function libraryAsset(db: Db, accountId: number, assetId: number): Promise<Image | null> {
  const r = await db.query<Image>('SELECT mime, bytes, sha256 FROM gw.asset WHERE account_id = $1 AND asset_id = $2', [accountId, assetId]);
  return r.rows[0] ?? null;
}

export async function campaignAsset(db: Db, campaignId: number, assetId: number): Promise<Image | null> {
  const r = await db.query<Image>('SELECT mime, bytes, sha256 FROM gw.campaign_asset WHERE campaign_id = $1 AND asset_id = $2', [campaignId, assetId]);
  return r.rows[0] ?? null;
}

/* ---------------- the token library ---------------- */

export interface LibraryToken {
  tokenId: number;
  name: string;
  /** The engine's MonsterInit, without id or vitals. */
  stats: Record<string, unknown>;
  artAssetId: number | null;
}

export async function libraryTokens(db: Db, accountId: number): Promise<LibraryToken[]> {
  const r = await db.query<{ token_id: number; name: string; stats: Record<string, unknown>; art_asset_id: number | null }>(
    'SELECT token_id, name, stats, art_asset_id FROM gw.library_token WHERE account_id = $1 ORDER BY lower(name), token_id',
    [accountId],
  );
  return r.rows.map((x) => ({ tokenId: x.token_id, name: x.name, stats: x.stats, artAssetId: x.art_asset_id }));
}

/* Vitals and identity are the scene's business, not the stat block's. */
const NOT_STATS = ['id', 'hp', 'tempHp', 'conditions', 'slotsUsed', 'effects', 'concentration', 'controller', 'sourceRef'];

export function cleanStats(stats: unknown): Record<string, unknown> | null {
  if (!stats || typeof stats !== 'object' || Array.isArray(stats)) return null;
  const out = Object.fromEntries(Object.entries(stats).filter(([k]) => !NOT_STATS.includes(k)));
  return JSON.stringify(out).length <= 64 * 1024 ? out : null;
}

export async function saveLibraryToken(
  db: Db,
  accountId: number,
  tokenId: number | null,
  name: string,
  stats: Record<string, unknown>,
  artAssetId: number | null,
): Promise<number | null> {
  const r = await db.query<{ token_id: number | null }>('SELECT token_id FROM gw.library_token_save($1, $2, $3, $4, $5)', [
    accountId,
    tokenId,
    name,
    { ...stats, name },
    artAssetId,
  ]);
  return r.rows[0]?.token_id ?? null;
}

export async function deleteLibraryToken(db: Db, accountId: number, tokenId: number): Promise<boolean> {
  return (await db.query<{ ok: boolean }>('SELECT gw.library_token_delete($1, $2) AS ok', [accountId, tokenId])).rows[0]!.ok;
}
