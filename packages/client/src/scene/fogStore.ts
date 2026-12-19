/*
 * The fog's revealed cells as this page holds them: the bits in 40 ft
 * blocks (as the engine keeps them), the GM's reset count they belong to,
 * and the scene version they are whole up to. The page asks the server only
 * for blocks written after that version; events bring the blocks their
 * intent changed (each whole, so one applied twice does no harm), and move
 * the version on while they come without a gap.
 */

import { fogFromBlocks, fogLayout, fogPatchBlocks, fromBase64, type FogLayout, type SceneState } from '@graywatch/engine';
import type { StoredEvent } from '../api';

/** The fog as a scene's page reads it: its blocks ([block, base64 bits]), all of them (full) or those since the version asked. */
export interface FogWire {
  epoch: number;
  full: boolean;
  blocks: [number, string][];
}

export interface FogStore {
  /** The scene's stream ('3.2'). */
  streamId: string;
  layout: FogLayout | null;
  bits: Uint32Array | null;
  epoch: number;
  /** Whole up to this scene version (-1: nothing held yet). */
  version: number;
}

export const emptyFogStore = (streamId: string): FogStore => ({ streamId, layout: null, bits: null, epoch: 0, version: -1 });

/** The query asking only for what the store lacks ('' when it holds nothing). */
export const fogQuery = (f: FogStore): string => (f.bits && f.version >= 0 ? `fogSince=${f.version}&fogEpoch=${f.epoch}` : '');

/** A scene as read (its fog's blocks with it) put into the store. */
export function fogFromView(f: FogStore, scene: SceneState, wire: FogWire | null | undefined): void {
  if (!scene.fog || !wire) {
    Object.assign(f, { layout: null, bits: null, epoch: 0, version: scene.version });
    return;
  }
  const layout = fogLayout(scene.map);
  const fits = f.bits && f.layout && f.layout.w === layout.w && f.layout.h === layout.h;
  if (wire.full || !fits || f.epoch !== wire.epoch) {
    f.bits = new Uint32Array(layout.blocks * layout.words);
    f.layout = layout;
    f.epoch = wire.epoch;
    f.version = -1;
  }
  fogFromBlocks(
    wire.blocks.map(([block, b]) => ({ block, bytes: fromBase64(b) })),
    scene.map,
    f.bits!,
  );
  f.version = Math.max(f.version, scene.version);
}

/** Events (the live feed's, or an intent's own) put into the store: their fog blocks and resets; the version moves on while they come without a gap. */
export function fogFromEvents(f: FogStore, events: StoredEvent[]): void {
  const mine = events.filter((e) => e.stream === 'scene' && e.streamId === f.streamId).sort((a, b) => a.seq - b.seq);
  for (const e of mine) {
    const p = e.payload as { type: string; z?: string };
    if (p.type === 'fog.reset' && f.bits) {
      f.bits.fill(0);
      f.epoch += 1;
    } else if (p.type === 'fog.revealed' && p.z && f.bits && f.layout) {
      for (const b of fogPatchBlocks(p.z)) if (b.block < f.layout.blocks) f.bits.set(b.words, b.block * f.layout.words);
    }
    if (e.seq === f.version + 1) f.version = e.seq;
  }
}

/** What the page draws from: a copy, so blocks arriving later do not show before the scene they belong to. */
export function fogSnapshot(f: FogStore): { bits: Uint32Array; layout: FogLayout } | null {
  return f.bits && f.layout ? { bits: f.bits.slice(), layout: f.layout } : null;
}
