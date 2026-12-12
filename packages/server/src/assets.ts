/*
 * Token pictures, which belong to a campaign. Uploads are decoded and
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
/** Map pictures are bigger: up to 20 MB in, at most 4096 px on the long side out. */
export const MAX_MAP_UPLOAD = 20 << 20;
const MAP_SIDE = 4096;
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

/** Turns an upload into a map picture: its own shape, shrunk to fit 4096 px if larger. Throws ImageError. */
export async function mapImage(upload: Buffer): Promise<Image> {
  let bytes: Buffer;
  try {
    const img = sharp(upload, { limitInputPixels: 200_000_000, animated: false });
    const meta = await img.metadata();
    if (!meta.format || !FORMATS.has(meta.format)) throw new ImageError('send a PNG, JPEG, WebP or GIF picture');
    bytes = await img.rotate().resize(MAP_SIDE, MAP_SIDE, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  } catch (err) {
    if (err instanceof ImageError) throw err;
    throw new ImageError('that is not a picture this server can read');
  }
  return { mime: 'image/webp', bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

export async function putCampaignAsset(db: Db, campaignId: number, img: Image): Promise<number> {
  const r = await db.query<{ asset_id: number }>('SELECT asset_id FROM gw.campaign_asset_put($1, $2, $3, $4)', [campaignId, img.mime, img.bytes, img.sha256]);
  return r.rows[0]!.asset_id;
}

export async function campaignAsset(db: Db, campaignId: number, assetId: number): Promise<Image | null> {
  const r = await db.query<Image>('SELECT mime, bytes, sha256 FROM gw.campaign_asset WHERE campaign_id = $1 AND asset_id = $2', [campaignId, assetId]);
  return r.rows[0] ?? null;
}

/* A character's own pictures (its portrait), which go with it from campaign to campaign. */
export async function putCharacterAsset(db: Db, characterId: number, img: Image): Promise<number> {
  const r = await db.query<{ asset_id: number }>('SELECT asset_id FROM gw.character_asset_put($1, $2, $3, $4)', [characterId, img.mime, img.bytes, img.sha256]);
  return r.rows[0]!.asset_id;
}

export async function characterAsset(db: Db, characterId: number, assetId: number): Promise<Image | null> {
  const r = await db.query<Image>('SELECT mime, bytes, sha256 FROM gw.character_asset WHERE character_id = $1 AND asset_id = $2', [characterId, assetId]);
  return r.rows[0] ?? null;
}

/** 'owner', 'gm' or 'player' (a member of a campaign the character is in), or null: may not see its pictures. */
export async function characterPictureRole(db: Db, characterId: number, accountId: number): Promise<'owner' | 'gm' | 'player' | null> {
  const r = await db.query<{ role: 'owner' | 'gm' | 'player' | null }>('SELECT gw.character_picture_role($1, $2) AS role', [characterId, accountId]);
  return r.rows[0]?.role ?? null;
}
