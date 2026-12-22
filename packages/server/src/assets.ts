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
import type { PictureCategory, PicturePlace } from '@graywatch/engine';
import { cleanSvg, isSvg, SvgError } from './svg';

type Db = pg.Pool | pg.PoolClient;

/**
 * How big an upload may be, and how big the picture kept may be (re-encoded
 * smaller until it fits), for map pictures (and lore) and for token pictures
 * (and portraits); for pictures placed on maps, how big one kept may be
 * (an SVG, kept as it is, may be up to `svgStored`), and how many an
 * account may keep. Set from the environment (GRAYWATCH_MAP_UPLOAD_MB,
 * GRAYWATCH_MAP_STORED_MB, GRAYWATCH_TOKEN_UPLOAD_MB,
 * GRAYWATCH_TOKEN_STORED_MB, GRAYWATCH_PICTURE_STORED_KB,
 * GRAYWATCH_PICTURES_PER_ACCOUNT); these are the defaults.
 */
export interface PictureLimits {
  mapUpload: number;
  mapStored: number;
  tokenUpload: number;
  tokenStored: number;
  pictureStored: number;
  svgStored: number;
  perAccount: number;
}
export const PICTURE_LIMITS: PictureLimits = {
  mapUpload: 10 << 20,
  mapStored: 1 << 20,
  tokenUpload: 2 << 20,
  tokenStored: 256 << 10,
  pictureStored: 256 << 10,
  svgStored: 512 << 10,
  perAccount: 500,
};
const MAP_SIDE = 4096;
const SIZE = 256;
const FORMATS = new Set(['png', 'jpeg', 'webp', 'gif', 'svg']);
const ASK = 'send a PNG, JPEG, WebP, GIF or SVG picture';

/*
 * An SVG is drawn once, here, into a WebP like any other picture: what is
 * stored and served is never the SVG itself, so no script in it can run.
 * It is drawn at a density that gives at least `side` px on its long side.
 */
async function open(upload: Buffer, limitInputPixels: number, side: number) {
  const img = sharp(upload, { limitInputPixels, animated: false });
  const meta = await img.metadata();
  if (!meta.format || !FORMATS.has(meta.format)) throw new ImageError(ASK);
  if (meta.format !== 'svg') return img;
  const long = Math.max(meta.width ?? 0, meta.height ?? 0) || side;
  const density = Math.min(2400, Math.max(72, Math.ceil((72 * side) / long)));
  return sharp(upload, { limitInputPixels, animated: false, density });
}

export class ImageError extends Error {}

export interface Image {
  mime: string;
  bytes: Buffer;
  sha256: string;
}

/*
 * Thumbnails for lists (the map pickers): 320 px across at most, made once
 * per picture and kept in memory by the picture's sha256, the last 512.
 */
const THUMB_SIDE = 320;
const thumbs = new Map<string, Image>();

/** The thumbnail kept for a picture, if any. */
export function keptThumb(sha256: string): Image | null {
  const t = thumbs.get(sha256);
  if (!t) return null;
  thumbs.delete(sha256);
  thumbs.set(sha256, t);
  return t;
}

/** A picture's thumbnail (its etag the picture's, marked .t), made if not kept. */
export async function thumbOf(img: Image): Promise<Image> {
  const kept = keptThumb(img.sha256);
  if (kept) return kept;
  let made: Image;
  try {
    const bytes = await sharp(img.bytes, { limitInputPixels: 200_000_000 })
      .resize(THUMB_SIDE, THUMB_SIDE, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();
    made = { mime: 'image/webp', bytes, sha256: img.sha256 + '.t' };
  } catch {
    return img;
  }
  thumbs.set(img.sha256, made);
  if (thumbs.size > 512) thumbs.delete(thumbs.keys().next().value!);
  return made;
}

/** Turns an upload into a token picture, within `maxStored` bytes, or throws ImageError. */
export async function tokenImage(upload: Buffer, maxStored = PICTURE_LIMITS.tokenStored): Promise<Image> {
  let bytes: Buffer;
  try {
    const img = await open(upload, 50_000_000, SIZE);
    bytes = await fitWebp(img.rotate().resize(SIZE, SIZE, { fit: 'cover' }), maxStored, [85, 70, 55, 40], SIZE);
  } catch (err) {
    if (err instanceof ImageError) throw err;
    throw new ImageError('that is not a picture this server can read');
  }
  return { mime: 'image/webp', bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/**
 * A part of a picture to keep: x, y, w, h in the pixels of the picture as
 * the browser showed it, `of` px wide and high (an SVG may be drawn here at
 * another size, so the part is scaled to the picture as drawn).
 */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
  of: { w: number; h: number };
  /** The map's size in feet: the part kept comes out at FT_PX pixels a foot where it fits. */
  ft?: { w: number; h: number };
}

/** Pixels a foot in a map picture made to a map's size (100 a 5 ft square), within MAP_SIDE. */
export const FT_PX = 20;

/*
 * A picture encoded to fit `max` bytes: at each quality in turn, then at the
 * last one smaller (a picture's bytes go roughly with its area), never under
 * `minSide` on its long side. The last try is kept even if over.
 */
async function fitWebp(img: sharp.Sharp, max: number, qualities: number[], minSide: number, lossless = false): Promise<Buffer> {
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const raw = { width: info.width, height: info.height, channels: info.channels };
  let bytes: Buffer = Buffer.alloc(0);
  /* Lossless first, where it is worth trying (drawn art, pixel art): kept if it fits. */
  if (lossless && info.width * info.height <= LOSSLESS_PIXELS) {
    bytes = await sharp(data, { raw }).webp({ lossless: true, effort: 4 }).toBuffer();
    if (bytes.length <= max) return bytes;
  }
  for (const quality of qualities) {
    bytes = await sharp(data, { raw }).webp({ quality }).toBuffer();
    if (bytes.length <= max) return bytes;
  }
  const quality = qualities[qualities.length - 1];
  let side = Math.max(info.width, info.height);
  for (let tries = 0; bytes.length > max && side > minSide && tries < 4; tries++) {
    side = Math.max(minSide, Math.floor(side * Math.min(0.9, Math.sqrt(max / bytes.length) * 0.95)));
    bytes = await sharp(data, { raw }).resize(side, side, { fit: 'inside' }).webp({ quality }).toBuffer();
  }
  return bytes;
}

/**
 * Turns an upload into a map picture: its own shape (or the part cropped),
 * shrunk to fit 4096 px if larger, and then to fit `maxStored` bytes. A crop may fall between pixels (the GM
 * lines the grid up finely): the picture is scaled to its finished size
 * first and cut there, so the part kept is exact to a pixel of the result.
 * Throws ImageError.
 */
export function mapImage(upload: Buffer, crop?: Crop, maxStored = PICTURE_LIMITS.mapStored): Promise<Image> {
  const run = mapWork.then(() => makeMapImage(upload, crop, maxStored));
  mapWork = run.catch(() => undefined);
  return run;
}

/*
 * Map pictures are made one at a time: a large one takes a few seconds and
 * a couple of hundred MB while it is decoded and fitted, and several at once
 * (by accident or on purpose) could run the server out of memory.
 */
let mapWork: Promise<unknown> = Promise.resolve();

async function makeMapImage(upload: Buffer, crop: Crop | undefined, maxStored: number): Promise<Image> {
  let bytes: Buffer;
  try {
    let img = await open(upload, 200_000_000, MAP_SIDE);
    if (crop) {
      const meta = await img.metadata();
      /* EXIF orientations 5 to 8 turn the picture a quarter: the browser shows it turned. */
      const turned = (meta.orientation ?? 1) >= 5;
      const W = (turned ? meta.height : meta.width) ?? 0;
      const H = (turned ? meta.width : meta.height) ?? 0;
      /* The part kept, in the picture's own pixels (fractions allowed). */
      const x = crop.x * (W / crop.of.w);
      const y = crop.y * (H / crop.of.h);
      const w = Math.min(crop.w * (W / crop.of.w), W - x);
      const h = Math.min(crop.h * (H / crop.of.h), H - y);
      if (x >= W || y >= H || w < 1 || h < 1) throw new ImageError('the part to keep is outside the picture');
      /* The scale of the finished picture: FT_PX a foot for a map of known size, never past MAP_SIDE; else the picture's own, shrunk to fit. */
      let k = Math.min(MAP_SIDE / w, MAP_SIDE / h, crop.ft ? (crop.ft.w * FT_PX) / w : 1);
      /* Scaled whole first, the picture must stay a size sharp can hold. */
      if (W * k * H * k > 150_000_000) k = Math.sqrt(150_000_000 / (W * H));
      const RW = Math.max(1, Math.round(W * k));
      const RH = Math.max(1, Math.round(H * k));
      const left = Math.min(RW - 1, Math.round(x * k));
      const top = Math.min(RH - 1, Math.round(y * k));
      const width = Math.max(1, Math.min(RW - left, Math.round(w * k)));
      const height = Math.max(1, Math.min(RH - top, Math.round(h * k)));
      const scaled = await img.rotate().resize(RW, RH, { fit: 'fill' }).toBuffer();
      img = sharp(scaled, { limitInputPixels: 200_000_000 }).extract({ left, top, width, height });
    } else img = img.rotate();
    bytes = await fitWebp(img.resize(MAP_SIDE, MAP_SIDE, { fit: 'inside', withoutEnlargement: true }), maxStored, [82, 70], 1024);
  } catch (err) {
    if (err instanceof ImageError) throw err;
    throw new ImageError('that is not a picture this server can read');
  }
  return { mime: 'image/webp', bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** The longest side a picture placed on a map keeps (a 60 ft cart at 30 px a foot). */
const STAMP_SIDE = 2048;
/** Pictures up to this many pixels are tried lossless first (a 1024 px square). */
const LOSSLESS_PIXELS = 1 << 20;

/**
 * Turns an upload into a picture to place on a map. An SVG is kept as SVG,
 * cleaned (see svg.ts), if it is at most `svgStored` bytes. Any other keeps
 * its own shape and its transparency as a WebP: shrunk to fit 2048 px, then
 * to `maxStored` bytes, lossless if that fits, else less and less fine, and
 * then smaller, though not under 512 px. Throws ImageError.
 */
export async function stampImage(upload: Buffer, maxStored = PICTURE_LIMITS.pictureStored, svgStored = PICTURE_LIMITS.svgStored): Promise<Image> {
  let bytes: Buffer;
  if (isSvg(upload)) {
    try {
      bytes = Buffer.from(cleanSvg(upload.toString('utf8')), 'utf8');
    } catch (err) {
      if (err instanceof SvgError) throw new ImageError(err.message);
      throw err;
    }
    if (bytes.length > svgStored) throw new ImageError(`an SVG picture can be at most ${Math.round(svgStored / 1024)} KB`);
    /* It must also draw: a picture the browser could not show is refused now, not on the map. */
    try {
      await sharp(bytes, { limitInputPixels: 100_000_000 }).metadata();
    } catch {
      throw new ImageError('that SVG picture cannot be drawn');
    }
    return { mime: 'image/svg+xml', bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  try {
    const img = await open(upload, 100_000_000, STAMP_SIDE);
    bytes = await fitWebp(img.rotate().resize(STAMP_SIDE, STAMP_SIDE, { fit: 'inside', withoutEnlargement: true }), maxStored, [85, 75, 65], 512, true);
  } catch (err) {
    if (err instanceof ImageError) throw err;
    throw new ImageError('that is not a picture this server can read');
  }
  return { mime: 'image/webp', bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** Raised when an account's library holds as many pictures as it may. */
export class PictureLimitError extends Error {}

/**
 * Keeps one of an account's own pictures (a<account>.<n>), or finds the same one kept. With `listed`
 * it is in the account's library (at most `max` there), under that name and category; without, it is
 * kept only for a map that shows it. Throws PictureLimitError.
 */
export async function putAccountImage(
  db: Db,
  accountId: number,
  img: Image,
  listed?: { max: number | null; name: string; category: PictureCategory; place?: PicturePlace },
): Promise<number> {
  try {
    const r = await db.query<{ image_id: number }>('SELECT image_id FROM gw.account_image_put($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
      accountId,
      img.mime,
      img.bytes,
      img.sha256,
      !!listed,
      listed?.max ?? null,
      listed?.name ?? '',
      listed?.category ?? 'other',
      JSON.stringify(listed?.place ?? {}),
    ]);
    return r.rows[0]!.image_id;
  } catch (err) {
    if ((err as { code?: string }).code === '54000') throw new PictureLimitError((err as Error).message);
    throw err;
  }
}

/** One picture in an account's library. */
export interface LibraryPicture {
  art: string;
  name: string;
  category: PictureCategory;
  svg: boolean;
  /** How it is first placed on a map. */
  place: PicturePlace;
}

/** An account's library of pictures, newest first. */
export async function accountPictures(db: Db, accountId: number): Promise<LibraryPicture[]> {
  const r = await db.query<{ image_id: number; name: string; category: PictureCategory; mime: string; place: PicturePlace }>(
    'SELECT image_id, name, category, mime, place FROM gw.account_image WHERE account_id = $1 AND listed ORDER BY created DESC, image_id DESC',
    [accountId],
  );
  return r.rows.map((p) => ({ art: `a${accountId}.${p.image_id}`, name: p.name, category: p.category, svg: p.mime === 'image/svg+xml', place: p.place }));
}

/** Renames or refiles one of an account's library pictures, and sets how it is placed (none: kept); false: no such picture there. */
export async function setAccountPicture(
  db: Db,
  accountId: number,
  imageId: number,
  name: string,
  category: PictureCategory,
  place?: PicturePlace,
): Promise<boolean> {
  const r = await db.query(
    'UPDATE gw.account_image SET name = $3, category = $4, place = coalesce($5::jsonb, place) WHERE account_id = $1 AND image_id = $2 AND listed',
    [accountId, imageId, name, category, place ? JSON.stringify(place) : null],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Takes a picture out of an account's library: deleted, or kept (unlisted) while one of the account's maps
 * shows it; null: no such picture there.
 */
export async function removeAccountPicture(db: Db, accountId: number, imageId: number): Promise<'kept' | 'deleted' | null> {
  const r = await db.query<{ outcome: 'kept' | 'deleted' }>('SELECT outcome FROM gw.account_image_remove($1, $2)', [accountId, imageId]);
  return r.rows[0]?.outcome ?? null;
}

/** Puts a copy of one of an account's pictures in a campaign, to place on its maps: the campaign picture (c<n>); null: no such picture. */
export async function accountPictureToCampaign(db: Db, campaignId: number, accountId: number, imageId: number): Promise<string | null> {
  const r = await db.query<{ asset_id: number }>('SELECT asset_id FROM gw.account_images_to_campaign($1, $2, $3)', [campaignId, accountId, [imageId]]);
  return r.rows[0] ? `c${r.rows[0].asset_id}` : null;
}

/** The account's own library picture a campaign picture was copied from (the same picture, listed): its art, or null. */
export async function campaignPictureSource(db: Db, campaignId: number, assetId: number, accountId: number): Promise<string | null> {
  const r = await db.query<{ image_id: number }>(
    `SELECT i.image_id
     FROM gw.campaign_asset a
     JOIN gw.account_image i ON i.account_id = $3 AND i.sha256 = a.sha256 AND i.listed
     WHERE a.campaign_id = $1 AND a.asset_id = $2`,
    [campaignId, assetId, accountId],
  );
  return r.rows[0] ? `a${accountId}.${r.rows[0].image_id}` : null;
}

/** One of an account's map pictures: anyone signed in may see them, as anyone may see the library maps they are on. */
export async function accountImage(db: Db, accountId: number, imageId: number): Promise<Image | null> {
  const r = await db.query<Image>('SELECT mime, bytes, sha256 FROM gw.account_image WHERE account_id = $1 AND image_id = $2', [accountId, imageId]);
  return r.rows[0] ?? null;
}

export async function putCampaignAsset(db: Db, campaignId: number, img: Image, kind: 'token' | 'map' | 'lore' | 'stamp' = 'token'): Promise<number> {
  const r = await db.query<{ asset_id: number }>('SELECT asset_id FROM gw.campaign_asset_put($1, $2, $3, $4, $5)', [
    campaignId,
    kind,
    img.mime,
    img.bytes,
    img.sha256,
  ]);
  return r.rows[0]!.asset_id;
}

/** A campaign's token and map pictures, newest first: c<n>, what each is for, when it came. */
export async function campaignAssets(db: Db, campaignId: number): Promise<{ art: string; kind: 'token' | 'map'; created: string }[]> {
  const r = await db.query<{ asset_id: number; kind: 'token' | 'map'; created: Date }>(
    "SELECT asset_id, kind, created FROM gw.campaign_asset WHERE campaign_id = $1 AND kind IN ('token', 'map') ORDER BY asset_id DESC",
    [campaignId],
  );
  return r.rows.map((a) => ({ art: `c${a.asset_id}`, kind: a.kind, created: a.created.toISOString() }));
}

/** Several of a campaign's pictures at once, by number; those not found are left out. */
export async function campaignAssetsById(db: Db, campaignId: number, assetIds: number[]): Promise<Map<number, Image>> {
  if (!assetIds.length) return new Map();
  const r = await db.query<Image & { asset_id: number }>(
    'SELECT asset_id, mime, bytes, sha256 FROM gw.campaign_asset WHERE campaign_id = $1 AND asset_id = ANY ($2::INT[])',
    [campaignId, assetIds],
  );
  return new Map(r.rows.map(({ asset_id, ...img }) => [asset_id, img]));
}

/** Several of an account's map pictures at once, by number; those not found are left out. */
export async function accountImagesById(db: Db, accountId: number, imageIds: number[]): Promise<Map<number, Image>> {
  if (!imageIds.length) return new Map();
  const r = await db.query<Image & { image_id: number }>(
    'SELECT image_id, mime, bytes, sha256 FROM gw.account_image WHERE account_id = $1 AND image_id = ANY ($2::INT[])',
    [accountId, imageIds],
  );
  return new Map(r.rows.map(({ image_id, ...img }) => [image_id, img]));
}

/** A placed picture as a map file carries it: the image itself. */
export const embedded = (img: Image) => ({ mime: img.mime, data: Buffer.from(img.bytes).toString('base64') });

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
