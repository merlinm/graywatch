/*
 * A scene's per-cell strings, its heights and what the fog has revealed,
 * hold one character per 1 ft cell: on a big map, 80,000 each, every one
 * written with each intent. They are long runs, so they are stored deflated
 * ({z: base64}) and come back as they were: a move writes a few kB, not
 * 160, which matters when the database is a network away. Snapshots stored
 * before this, plain, read as they are.
 */

import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { SceneState } from '@graywatch/engine';

type Packed = { z: string };
/* Shorter than this, a string is stored as it is. */
const PACK_FROM = 2048;

const isPacked = (v: unknown): v is Packed => typeof v === 'object' && v !== null && typeof (v as Packed).z === 'string';
const pack = (s: string): string | Packed => (s.length < PACK_FROM ? s : { z: deflateRawSync(Buffer.from(s, 'utf8'), { level: 6 }).toString('base64') });
const unpack = (v: unknown): unknown => (isPacked(v) ? inflateRawSync(Buffer.from(v.z, 'base64')).toString('utf8') : v);

/** The scene as stored: its per-cell strings deflated. */
export function packScene(s: SceneState): unknown {
  const heights = typeof s.heights === 'string' ? pack(s.heights) : s.heights;
  const revealed = typeof s.fog?.revealed === 'string' ? pack(s.fog.revealed) : s.fog?.revealed;
  return { ...s, heights, ...(s.fog ? { fog: { ...s.fog, revealed } } : {}) };
}

/** The scene as stored, as the engine has it. */
export function unpackScene<T extends SceneState | null | undefined>(s: T): T {
  if (!s || (!isPacked(s.heights) && !isPacked(s.fog?.revealed))) return s;
  const heights = unpack(s.heights) as SceneState['heights'];
  return { ...s, heights, ...(s.fog ? { fog: { ...s.fog, revealed: unpack(s.fog.revealed) as string | null } } : {}) };
}
