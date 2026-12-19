/*
 * A scene as stored, and back.
 *
 * Its heights hold one character per 1 ft cell: on a big map, a long string
 * written with each intent. It is long runs, so it is stored deflated
 * ({z: base64}) and comes back as it was.
 *
 * The fog's revealed cells live in their own table, a row per 40 ft block
 * (gw.scene_fog): the snapshot is stored without them. The blocks an
 * intent changed go beside it, in its head (sceneHead), with what else
 * gw.scene_save needs from the state: the state itself is stored as json,
 * never looked into. Read back, the blocks come in their own column, put
 * together into the bits the engine holds. Older snapshots held the fog as
 * one character per cell (maybe deflated): see convertOldFog.
 */

import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { fogBits, fogBlockBytes, fogFromBlocks, fogLayout, fogPatchBlocks, fogText, type SceneEvent, type SceneState } from '@graywatch/engine';
import type pg from 'pg';

type Packed = { z: string };
/* Shorter than this, a string is stored as it is. */
const PACK_FROM = 2048;

const isPacked = (v: unknown): v is Packed => typeof v === 'object' && v !== null && typeof (v as Packed).z === 'string';
const pack = (s: string): string | Packed => (s.length < PACK_FROM ? s : { z: deflateRawSync(Buffer.from(s, 'utf8'), { level: 6 }).toString('base64') });
const unpack = (v: unknown): unknown => (isPacked(v) ? inflateRawSync(Buffer.from(v.z, 'base64')).toString('utf8') : v);

/** A stored block, as read: [block, version, base64 of its bits]. */
export type FogBlockRow = [number, number, string];

/** What an intent's events did to the fog: whether it was reset, and the blocks to write (each as it ends up). */
export function fogWrites(events: { event: SceneEvent | { type: string } }[]): { reset: boolean; blocks: [number, string][] } | null {
  let reset = false;
  const blocks = new Map<number, string>();
  for (const r of events) {
    const e = r.event as SceneEvent;
    if (e.type === 'fog.reset') {
      reset = true;
      blocks.clear();
    } else if (e.type === 'fog.revealed' && e.z)
      for (const b of fogPatchBlocks(e.z)) blocks.set(b.block, Buffer.from(fogBlockBytes(b.words)).toString('base64'));
  }
  return reset || blocks.size ? { reset, blocks: [...blocks] } : null;
}

/** The scene as stored: its heights deflated, its fog without its cells. */
export function packScene(s: SceneState): unknown {
  const heights = typeof s.heights === 'string' ? { heights: pack(s.heights) } : {};
  return s.fog ? { ...s, ...heights, fog: { ...s.fog, revealed: null } } : { ...s, ...heights };
}

/** What gw.scene_save takes from a scene beside its state: its columns, and the fog blocks these events changed. */
export function sceneHead(s: SceneState, events: { event: SceneEvent | { type: string } }[] = []) {
  const fog = s.fog ? fogWrites(events) : null;
  return {
    version: s.version,
    status: s.status,
    mode: s.mode,
    locked: s.locked,
    round: s.combat?.round ?? 0,
    clock: s.clock,
    name: s.name,
    ...(fog ? { fog } : {}),
  };
}

/** The fog's blocks as read beside a snapshot (none: an empty list). */
export function fogBlocksOf(read: unknown): FogBlockRow[] {
  return Array.isArray(read) ? (read as FogBlockRow[]) : [];
}

/** The scene as stored, as the engine has it: heights unpacked, the fog's blocks (read beside it) put together. */
export function unpackScene<T extends SceneState | null | undefined>(s: T, blocks: unknown = []): T {
  if (!s) return s;
  const heights = { ...('heights' in s ? { heights: unpack(s.heights) as SceneState['heights'] } : {}) };
  if (!s.fog) return { ...s, ...heights };
  const { blocks: _, ...fog } = s.fog as SceneState['fog'] & { blocks?: unknown };
  const rows = fogBlocksOf(blocks);
  /* An older snapshot's cells (a character each, maybe deflated) stand until convertOldFog moves them to blocks. */
  const old = fog.revealed !== null && fog.revealed !== undefined ? (unpack(fog.revealed) as string) : null;
  const revealed = rows.length
    ? fogText(
        fogFromBlocks(
          rows.map(([block, , b]) => ({ block, bytes: Buffer.from(b, 'base64') })),
          s.map,
        ),
      )
    : old;
  return { ...s, ...heights, fog: { ...fog, revealed } };
}

/**
 * Moves older snapshots' fog (a character per cell, maybe deflated) into
 * blocks, once, at start: each such scene's revealed blocks written, its
 * snapshot's cells taken out. The scenes moved.
 */
export async function convertOldFog(pool: pg.Pool): Promise<number> {
  const rows = (
    await pool.query<{ campaign_id: string; scene_id: number; state: SceneState }>(
      `SELECT s.campaign_id, s.scene_id, s.state
         FROM gw.scene s
        WHERE json_typeof(s.state->'fog'->'revealed') IN ('string', 'object')`,
    )
  ).rows;
  for (const row of rows) {
    const cells = unpack(row.state.fog!.revealed) as string;
    const bits = fogBits(cells, row.state.map);
    const L = fogLayout(row.state.map);
    const blocks: { block: number; bits: string }[] = [];
    for (let b = 0; b < L.blocks; b++) {
      const words = bits.subarray(b * L.words, (b + 1) * L.words);
      if (words.some((w) => w !== 0)) blocks.push({ block: b, bits: Buffer.from(fogBlockBytes(words)).toString('base64') });
    }
    /* One statement: the blocks in, the cells out (only if the snapshot still holds the same cells). */
    await pool.query(
      `WITH b AS (
         INSERT INTO gw.scene_fog (campaign_id, scene_id, block, version, bits)
         SELECT s.campaign_id, s.scene_id, x.block, s.last_seq, decode(x.bits, 'base64')
           FROM gw.scene s, jsonb_to_recordset($3) AS x (block INT, bits TEXT)
          WHERE s.campaign_id = $1 AND s.scene_id = $2
         ON CONFLICT (campaign_id, scene_id, block) DO UPDATE SET bits = excluded.bits, version = excluded.version)
       UPDATE gw.scene SET state = jsonb_set(state::JSONB, '{fog,revealed}', 'null')::JSON
        WHERE campaign_id = $1 AND scene_id = $2 AND (state->'fog'->'revealed')::JSONB = $4::JSONB`,
      [row.campaign_id, row.scene_id, JSON.stringify(blocks), JSON.stringify(row.state.fog!.revealed)],
    );
  }
  return rows.length;
}
