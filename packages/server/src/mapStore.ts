/*
 * Maps in the library (gw.map): what a new scene starts from. Each belongs
 * to the GM who added it; its owner edits it on the map page, and it is
 * shared (any GM may open scenes on it) or private. A scene opened on one
 * takes a copy of its picture, heights, light and lights, and the map's
 * terrain as it stands; what the scene does with them stays in the scene.
 */

import {
  ENGINE_VERSION,
  HEIGHT_CODE,
  MAP_FILE_FORMAT,
  MapFileError,
  readMapFile,
  rleDecode,
  rleEncode,
  type LightLevel,
  type MapFile,
  type SceneIntent,
  type SceneState,
} from '@graywatch/engine';
import type { Db } from './store';
import { campaignAsset, putCampaignAsset, type Image } from './assets';

/** A map in the library as the map page and "Add a map" see it. */
export interface LibraryEntry {
  accountId: number;
  mapId: number;
  name: string;
  widthFt: number;
  heightFt: number;
  shared: boolean;
  owner: string;
  mine: boolean;
  /** builtin/<file>, or 'own' (served at /api/maps/<account>/<map>/picture); null: none. */
  picture: string | null;
  updated: string;
}

/** What a map holds besides its terrain. */
export interface MapDetails {
  /** A code per foot as a scene keeps them (SceneState.heights); null: flat. */
  heights?: string | null;
  light?: LightLevel;
  lights?: MapFile['lights'];
}

interface MapRow {
  account_id: number;
  map_id: number;
  name: string;
  width: number;
  height: number;
  terrain: string;
  background_asset: string | null;
  shared: boolean;
  details: MapDetails;
  updated: Date;
  owner: string;
}

const SELECT = `SELECT m.account_id, m.map_id, m.name, m.width, m.height, m.terrain, m.background_asset, m.shared, m.details, m.updated, a.display_name AS owner
  FROM gw.map m JOIN gw.account a USING (account_id)`;

const entryOf = (r: MapRow, viewer: number): LibraryEntry => ({
  accountId: r.account_id,
  mapId: r.map_id,
  name: r.name,
  widthFt: r.width,
  heightFt: r.height,
  shared: r.shared,
  owner: r.owner,
  mine: r.account_id === viewer,
  picture: r.background_asset,
  updated: r.updated.toISOString(),
});

/** The viewer's own maps and those others share, each newest first. */
export async function storedMaps(db: Db, accountId: number): Promise<{ mine: LibraryEntry[]; shared: LibraryEntry[] }> {
  const rows = (
    await db.query<MapRow>(`${SELECT} WHERE m.library_id IS NULL AND (m.account_id = $1 OR m.shared) ORDER BY m.updated DESC, m.map_id DESC`, [accountId])
  ).rows;
  return {
    mine: rows.filter((r) => r.account_id === accountId).map((r) => entryOf(r, accountId)),
    shared: rows.filter((r) => r.account_id !== accountId).map((r) => entryOf(r, accountId)),
  };
}

/** A map the viewer may see (their own, or shared), or null. */
async function mapRow(db: Db, accountId: number, owner: number, mapId: number): Promise<MapRow | null> {
  const r = (await db.query<MapRow>(`${SELECT} WHERE m.account_id = $1 AND m.map_id = $2 AND m.library_id IS NULL`, [owner, mapId])).rows[0];
  return r && (r.shared || r.account_id === accountId) ? r : null;
}

const TO_LETTER: Record<string, string> = { [HEIGHT_CODE.low]: 'L', [HEIGHT_CODE.medium]: 'M', [HEIGHT_CODE.high]: 'H' };
const FROM_LETTER: Record<string, string> = { L: HEIGHT_CODE.low, M: HEIGHT_CODE.medium, H: HEIGHT_CODE.high };

/** A map as a map file (without its picture): what the map page edits and a download carries. */
function fileOf(r: MapRow): MapFile {
  const h = r.details.heights;
  return {
    format: MAP_FILE_FORMAT,
    version: 1,
    exported: new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
    name: r.name,
    widthFt: r.width,
    heightFt: r.height,
    terrain: rleEncode(r.terrain),
    heights:
      h && h.length === r.width * r.height
        ? rleEncode(
            h
              .split('')
              .map((c) => TO_LETTER[c] ?? 'H')
              .join(''),
          )
        : null,
    doors: {},
    light: r.details.light ?? 'bright',
    lights: r.details.lights ?? [],
  };
}

/** A map for the map page: the map file, its picture, and whether the viewer may change it. */
export async function storedMap(db: Db, accountId: number, owner: number, mapId: number) {
  const r = await mapRow(db, accountId, owner, mapId);
  return r && { ...entryOf(r, accountId), file: fileOf(r) };
}

/** A map as a file to download, its picture inside. */
export async function storedMapFile(db: Db, accountId: number, owner: number, mapId: number): Promise<MapFile | null> {
  const r = await mapRow(db, accountId, owner, mapId);
  if (!r) return null;
  const file = fileOf(r);
  const pic = r.background_asset;
  if (pic?.startsWith('builtin/')) file.picture = { builtin: pic };
  else if (pic) {
    const img = await ownPicture(db, r.account_id, r.map_id);
    if (img) file.picture = { mime: img.mime, data: Buffer.from(img.bytes).toString('base64') };
  }
  return file;
}

async function ownPicture(db: Db, accountId: number, mapId: number): Promise<Image | null> {
  const r = await db.query<Image>('SELECT mime, bytes, sha256 FROM gw.map_picture WHERE account_id = $1 AND map_id = $2', [accountId, mapId]);
  return r.rows[0] ?? null;
}

/** A map's picture, for whoever may see the map. */
export async function storedMapPicture(db: Db, accountId: number, owner: number, mapId: number): Promise<Image | null> {
  const r = await mapRow(db, accountId, owner, mapId);
  return r?.background_asset === 'own' ? ownPicture(db, r.account_id, r.map_id) : null;
}

export class MapSaveError extends Error {}

/**
 * The owner saves their map from the map page: its name, whether it is
 * shared, and its terrain, heights, light and lights as a map file holds
 * them (the same size as before). False: no such map of theirs.
 */
export async function saveStoredMap(db: Db, accountId: number, mapId: number, body: unknown): Promise<boolean> {
  const b = (body ?? {}) as { name?: unknown; shared?: unknown; file?: unknown };
  const r = (await db.query<MapRow>(`${SELECT} WHERE m.account_id = $1 AND m.map_id = $2 AND m.library_id IS NULL`, [accountId, mapId])).rows[0];
  if (!r) return false;
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '';
  if (!name) throw new MapSaveError('a map needs a name');
  if (typeof b.shared !== 'boolean') throw new MapSaveError('shared is true or false');
  const f = (b.file ?? {}) as Partial<MapFile>;
  if (f.widthFt !== r.width || f.heightFt !== r.height) throw new MapSaveError(`the map stays ${r.width} × ${r.height} ft`);
  let read: ReturnType<typeof readMapFile>;
  try {
    read = readMapFile({ ...f, format: MAP_FILE_FORMAT, version: 1, doors: {} });
  } catch (err) {
    if (err instanceof MapFileError) throw new MapSaveError(err.message);
    throw err;
  }
  const letters = f.heights == null ? null : rleDecode(f.heights, r.width * r.height);
  const heights = letters && /[LM]/.test(letters) ? letters.replace(/[LMH]/g, (c) => FROM_LETTER[c]!) : null;
  const lights = read.steps
    .filter((s): s is Extract<SceneIntent, { type: 'object.add' }> => s.type === 'object.add')
    .map((s, i) => ({
      pos: s.pos,
      name: s.name,
      brightFt: s.brightFt,
      dimFt: s.dimFt,
      lit: !read.steps.some((x) => x.type === 'object.set' && x.id === `ob${i + 1}` && x.lit === false),
    }));
  const light = read.steps.find((s): s is Extract<SceneIntent, { type: 'scene.light' }> => s.type === 'scene.light')?.level ?? 'bright';
  const details: MapDetails = { heights, light, lights };
  await db.query('SELECT gw.map_save($1, $2, $3, $4, $5, $6, $7)', [
    accountId,
    mapId,
    name,
    read.map.terrain,
    JSON.stringify(details),
    r.background_asset,
    b.shared,
  ]);
  return true;
}

/**
 * What a scene on a library map opens with: the map (owner and id), its
 * name, its picture copied into the campaign, and the intents that put
 * its heights, light and lights on the scene. Null: no such map to see.
 */
export async function openingOf(db: Db, accountId: number, campaignId: number, owner: number, mapId: number) {
  const r = await mapRow(db, accountId, owner, mapId);
  if (!r) return null;
  let background: string | null = null;
  const pic = r.background_asset;
  if (pic?.startsWith('builtin/')) background = pic;
  else if (pic) {
    const img = await ownPicture(db, r.account_id, r.map_id);
    if (img) background = `c${await putCampaignAsset(db, campaignId, img, 'map')}`;
  }
  const { steps } = readMapFile(fileOf(r));
  return { fromMap: { accountId: r.account_id, mapId: r.map_id }, name: r.name, background, steps };
}

/**
 * A scene opened on new material (a picture, a map file, a blank floor)
 * made a map in its GM's library: it keeps what the scene opened with, its
 * picture kept with the map. A built-in map is marked so,
 * and never listed: the built-in library lists it.
 */
export async function rememberMap(db: Db, accountId: number, campaignId: number, scene: SceneState, libraryId?: string): Promise<void> {
  const m = /^(\d+)\.(\d+)\.\d+$/.exec(scene.map.id);
  if (!m || Number(m[1]) !== accountId) return;
  let picture = scene.background ?? null;
  if (picture && /^c\d+$/.test(picture)) {
    const img = await campaignAsset(db, campaignId, Number(picture.slice(1)));
    if (img) await db.query('SELECT gw.map_picture_put($1, $2, $3, $4, $5)', [accountId, Number(m[2]), img.mime, img.bytes, img.sha256]);
    picture = img ? 'own' : null;
  } else if (picture && !picture.startsWith('builtin/')) picture = null;
  const details: MapDetails = {
    heights: scene.heights ?? null,
    light: scene.light ?? 'bright',
    lights: (scene.objects ?? []).filter((o) => o.kind === 'light').map(({ pos, name, brightFt, dimFt, lit }) => ({ pos, name, brightFt, dimFt, lit })),
  };
  await db.query('SELECT gw.map_remember($1, $2, $3, $4, $5)', [accountId, Number(m[2]), picture, JSON.stringify(details), libraryId ?? null]);
}
