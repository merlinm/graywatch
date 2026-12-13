/*
 * Maps in the library (gw.map): what a new scene starts from. Each belongs
 * to the GM who added it; its owner edits it on the map page, and it is
 * shared (any GM may open scenes on it) or private. A scene opened on one
 * takes a copy of its picture, heights, light and lights, and the map's
 * terrain as it stands; what the scene does with them stays in the scene.
 */

import {
  ENGINE_VERSION,
  doorsOf,
  HEIGHT_CODE,
  MAP_FILE_FORMAT,
  MAP_LIMITS,
  MapFileError,
  readMapFile,
  rleEncode,
  type LightLevel,
  type MapFile,
  type SceneState,
} from '@graywatch/engine';
import type { Db } from './store';
import { campaignAsset, type Image } from './assets';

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
  /** How many campaigns have a scene on it: while any do, it cannot be deleted. */
  campaigns: number;
}

/** A campaign with a scene on a map: named when the viewer is in it. */
export interface MapUse {
  campaignId: number | null;
  name: string | null;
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
  campaigns: number;
}

const SELECT = `SELECT m.account_id, m.map_id, m.name, m.width, m.height, m.terrain, m.background_asset, m.shared, m.details, m.updated, a.display_name AS owner,
    (SELECT count(DISTINCT s.campaign_id)::INT FROM gw.scene s WHERE s.map_account_id = m.account_id AND s.map_id = m.map_id) AS campaigns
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
  campaigns: r.campaigns,
});

/** The viewer's own maps and those others share, each newest first. */
export async function storedMaps(db: Db, accountId: number): Promise<{ mine: LibraryEntry[]; shared: LibraryEntry[] }> {
  const rows = (
    await db.query<MapRow>(
      `${SELECT} WHERE m.library_id IS NULL AND m.removed IS NULL AND (m.account_id = $1 OR m.shared) ORDER BY m.updated DESC, m.map_id DESC`,
      [accountId],
    )
  ).rows;
  return {
    mine: rows.filter((r) => r.account_id === accountId).map((r) => entryOf(r, accountId)),
    shared: rows.filter((r) => r.account_id !== accountId).map((r) => entryOf(r, accountId)),
  };
}

/** A map the viewer may see (their own, or shared), or null. */
async function mapRow(db: Db, accountId: number, owner: number, mapId: number): Promise<MapRow | null> {
  const r = (await db.query<MapRow>(`${SELECT} WHERE m.account_id = $1 AND m.map_id = $2 AND m.library_id IS NULL AND m.removed IS NULL`, [owner, mapId]))
    .rows[0];
  return r && (r.shared || r.account_id === accountId) ? r : null;
}

const TO_LETTER: Record<string, string> = { [HEIGHT_CODE.low]: 'L', [HEIGHT_CODE.medium]: 'M', [HEIGHT_CODE.high]: 'H' };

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
  return r && { ...entryOf(r, accountId), file: fileOf(r), usedIn: await mapUses(db, accountId, owner, mapId) };
}

/** The campaigns with a scene on a map; those the viewer is not in are left unnamed. */
async function mapUses(db: Db, accountId: number, owner: number, mapId: number): Promise<MapUse[]> {
  const rows = (
    await db.query<{ campaign_id: number; name: string; member: boolean }>(
      `SELECT u.campaign_id, u.name, EXISTS (SELECT 1 FROM gw.campaign_member cm WHERE cm.campaign_id = u.campaign_id AND cm.account_id = $1) AS member
       FROM gw.map_campaigns($2, $3) u`,
      [accountId, owner, mapId],
    )
  ).rows;
  return rows.map((r) => (r.member ? { campaignId: Number(r.campaign_id), name: r.name } : { campaignId: null, name: null }));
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

/** A map's picture for a member of a campaign with a scene on it (scene art m<account>.<map>); null otherwise. */
export async function scenePicture(db: Db, campaignId: number, owner: number, mapId: number): Promise<Image | null> {
  const r = await db.query<{ ok: boolean }>('SELECT gw.campaign_uses_map($1, $2, $3) AS ok', [campaignId, owner, mapId]);
  return r.rows[0]!.ok ? ownPicture(db, owner, mapId) : null;
}

/** A map's picture as gw.map_picture_read gives it: no bytes when its sha256 was among those known. */
export interface PictureRead {
  mime: string;
  sha256: string;
  bytes: Buffer | null;
}

/**
 * A map's picture and its door in one query: with a campaign, for a member
 * of it (checked by the caller) when a scene there is on the map; without,
 * for its owner or one it is shared with. Null when there is none to see.
 */
export async function mapPictureRead(
  db: Db,
  viewer: number,
  campaignId: number | null,
  owner: number,
  mapId: number,
  known: string[],
): Promise<PictureRead | null> {
  const r = await db.query<PictureRead>('SELECT mime, sha256, bytes FROM gw.map_picture_read($1, $2, $3, $4, $5)', [viewer, campaignId, owner, mapId, known]);
  return r.rows[0] ?? null;
}

export class MapSaveError extends Error {}

/**
 * A map file as a library map holds it: its size and terrain (doors drawn
 * as the file leaves them), and its heights, light and lights. Throws
 * MapSaveError when it is not one that can be played.
 */
function readStored(f: unknown): { name: string; width: number; height: number; terrain: string; details: MapDetails } {
  let read: ReturnType<typeof readMapFile>;
  try {
    read = readMapFile(f);
  } catch (err) {
    if (err instanceof MapFileError) throw new MapSaveError(err.message);
    throw err;
  }
  const { width, height } = read.map;
  const t = read.map.terrain.split('');
  const drawn = doorsOf({ id: '', ...read.map });
  let heights: string | null = null;
  const lights: MapFile['lights'] = [];
  let light: LightLevel = 'bright';
  for (const step of read.steps) {
    if (step.type === 'scene.door') for (const j of drawn.find((d) => d.key === step.door)?.cells ?? []) t[j] = step.open ? '/' : '+';
    else if (step.type === 'scene.light') light = step.level;
    else if (step.type === 'object.add') lights.push({ pos: step.pos, name: step.name, brightFt: step.brightFt, dimFt: step.dimFt, lit: true });
    else if (step.type === 'object.set' && step.lit === false) {
      const l = lights[Number(step.id.slice(2)) - 1];
      if (l) l.lit = false;
    } else if (step.type === 'scene.height') {
      const cells: string[] = ((heights as string | null) ?? HEIGHT_CODE.high.repeat(width * height)).split('');
      const [x0, x1] = [Math.min(step.from.x, step.to.x), Math.max(step.from.x, step.to.x)];
      const [y0, y1] = [Math.min(step.from.y, step.to.y), Math.max(step.from.y, step.to.y)];
      for (let y = y0; y <= Math.min(height - 1, y1); y++) for (let x = x0; x <= Math.min(width - 1, x1); x++) cells[y * width + x] = HEIGHT_CODE[step.level];
      heights = cells.join('');
    }
  }
  return { name: read.name, width, height, terrain: t.join(''), details: { heights, light, lights } };
}

/**
 * The owner saves their map from the map page: its name, whether it is
 * shared, and its terrain, heights, light and lights as a map file holds
 * them (the same size as before). False: no such map of theirs.
 */
export async function saveStoredMap(db: Db, accountId: number, mapId: number, body: unknown): Promise<boolean> {
  const b = (body ?? {}) as { name?: unknown; shared?: unknown; file?: unknown };
  const r = await ownRow(db, accountId, mapId);
  if (!r) return false;
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '';
  if (!name) throw new MapSaveError('a map needs a name');
  if (typeof b.shared !== 'boolean') throw new MapSaveError('shared is true or false');
  const f = (b.file ?? {}) as Partial<MapFile>;
  if (f.widthFt !== r.width || f.heightFt !== r.height) throw new MapSaveError(`the map stays ${r.width} × ${r.height} ft`);
  const read = readStored({ ...f, format: MAP_FILE_FORMAT, version: 1, doors: {} });
  await db.query('SELECT gw.map_save($1, $2, $3, $4, $5, $6, $7)', [
    accountId,
    mapId,
    name,
    read.terrain,
    JSON.stringify(read.details),
    r.background_asset,
    b.shared,
  ]);
  return true;
}

/** One of the viewer's own maps, or null. */
async function ownRow(db: Db, accountId: number, mapId: number): Promise<MapRow | null> {
  return (
    (await db.query<MapRow>(`${SELECT} WHERE m.account_id = $1 AND m.map_id = $2 AND m.library_id IS NULL AND m.removed IS NULL`, [accountId, mapId]))
      .rows[0] ?? null
  );
}

/**
 * A new map in the viewer's library, made on the maps page: open floor of
 * a size (its picture given next), or a map file (a built-in picture it
 * names comes with it; one of its own is given next). Private to begin with.
 */
export async function createStoredMap(db: Db, accountId: number, body: unknown): Promise<{ accountId: number; mapId: number }> {
  const b = (body ?? {}) as { name?: unknown; widthFt?: unknown; heightFt?: unknown; mapFile?: unknown };
  let made: ReturnType<typeof readStored>;
  let picture: string | null = null;
  if (b.mapFile !== undefined) {
    made = readStored(b.mapFile);
    const pic = (b.mapFile as { picture?: { builtin?: unknown } }).picture;
    if (typeof pic?.builtin === 'string' && /^builtin\/[a-z0-9][\w.-]{0,80}$/.test(pic.builtin)) picture = pic.builtin;
  } else {
    const ft = (v: unknown, what: string) => {
      if (!Number.isInteger(v) || (v as number) < 5 || (v as number) > MAP_LIMITS.maxFt || (v as number) % 5)
        throw new MapSaveError(`${what} is 5 to ${MAP_LIMITS.maxFt} ft, in whole squares`);
      return v as number;
    };
    const width = ft(b.widthFt, 'width');
    const height = ft(b.heightFt, 'height');
    made = { name: '', width, height, terrain: '.'.repeat(width * height), details: {} };
  }
  const name = (typeof b.name === 'string' && b.name.trim() ? b.name : made.name).trim().slice(0, 80);
  if (!name) throw new MapSaveError('a map needs a name');
  const mapId = (
    await db.query<{ map_id: number }>('SELECT map_id FROM gw.map_create($1, $2, $3, $4, $5)', [accountId, name, made.width, made.height, made.terrain])
  ).rows[0]!.map_id;
  await db.query('SELECT gw.map_remember($1, $2, $3, $4, NULL)', [accountId, mapId, picture, JSON.stringify(made.details)]);
  return { accountId, mapId };
}

/** The owner gives their map a picture of its own, in place of any it had. False: no such map of theirs. */
export async function setStoredMapPicture(db: Db, accountId: number, mapId: number, img: Image): Promise<boolean> {
  if (!(await ownRow(db, accountId, mapId))) return false;
  await db.query('SELECT gw.map_picture_set($1, $2, $3, $4, $5)', [accountId, mapId, img.mime, img.bytes, img.sha256]);
  return true;
}

/** The owner takes a map out of the library: no new scene opens on it; those open keep their copy. False: no such map of theirs. */
/** The owner deletes a map for good: 'in use' while a campaign has a scene on it; false if it is not theirs. */
export async function deleteStoredMap(db: Db, accountId: number, mapId: number): Promise<boolean | 'in use'> {
  if ((await db.query<{ ok: boolean }>('SELECT gw.map_delete($1, $2) AS ok', [accountId, mapId])).rows[0]!.ok) return true;
  const used = await db.query('SELECT 1 FROM gw.map_campaigns($1, $2)', [accountId, mapId]);
  return used.rowCount ? 'in use' : false;
}

/**
 * What a scene on a library map opens with: the map (owner and id), its
 * name, its picture copied into the campaign, and the intents that put
 * its heights, light and lights on the scene. Null: no such map to see.
 */
export async function openingOf(db: Db, accountId: number, owner: number, mapId: number) {
  const r = await mapRow(db, accountId, owner, mapId);
  if (!r) return null;
  let background: string | null = null;
  const pic = r.background_asset;
  /* The map's own picture is shared by every scene on it, not copied: replacing it changes them all. */
  if (pic?.startsWith('builtin/')) background = pic;
  else if (pic && (await ownPicture(db, r.account_id, r.map_id))) background = `m${r.account_id}.${r.map_id}`;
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
