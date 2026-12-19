/*
 * What the fog of war has revealed, kept as bits in blocks: the map is cut
 * into 40 ft squares, and each block's 1,600 cells are its own run of 50
 * 32-bit words (row by row within the block). A reveal ORs what is seen
 * into the words and knows, word by word, which blocks gained a cell; only
 * those go into the event, each whole, so applying one twice does no harm.
 *
 * In the scene's state (JSON) the bits are base64; in the event, the
 * changed blocks ([block, its 50 words] each) are deflated, then base64.
 * Older scenes kept one character per cell ('1' revealed) and older events
 * runs of cells: both are still read.
 */

import { deflateSync, inflateSync } from 'fflate';

/** A block's side, in feet (cells). */
export const FOG_BLOCK_FT = 40;
const WORDS = (FOG_BLOCK_FT * FOG_BLOCK_FT) / 32;

export interface FogLayout {
  w: number;
  h: number;
  /** Blocks across and down. */
  bw: number;
  bh: number;
  blocks: number;
  /** Words in each block. */
  words: number;
}

export function fogLayout(map: { width: number; height: number }): FogLayout {
  const bw = Math.ceil(map.width / FOG_BLOCK_FT);
  const bh = Math.ceil(map.height / FOG_BLOCK_FT);
  return { w: map.width, h: map.height, bw, bh, blocks: bw * bh, words: WORDS };
}

/* ---------------- base64 (bytes, both ways; the browser has no Buffer) ---------------- */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_AT = new Uint8Array(128);
for (let i = 0; i < 64; i++) B64_AT[B64.charCodeAt(i)] = i;

export function toBase64(b: Uint8Array): string {
  const out: string[] = [];
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[n >> 18]! + B64[(n >> 12) & 63]! + (i + 1 < b.length ? B64[(n >> 6) & 63]! : '=') + (i + 2 < b.length ? B64[n & 63]! : '=');
    if (s.length >= 8192) {
      out.push(s);
      s = '';
    }
  }
  out.push(s);
  return out.join('');
}

export function fromBase64(s: string): Uint8Array {
  let pad = 0;
  if (s.endsWith('==')) pad = 2;
  else if (s.endsWith('=')) pad = 1;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  for (let i = 0, o = 0; i < s.length; i += 4) {
    const n = (B64_AT[s.charCodeAt(i)]! << 18) | (B64_AT[s.charCodeAt(i + 1)]! << 12) | (B64_AT[s.charCodeAt(i + 2)]! << 6) | B64_AT[s.charCodeAt(i + 3)]!;
    out[o++] = n >> 16;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/* Words as little-endian bytes and back (the same on every machine we run on, said out loud). */
function wordsToBytes(words: Uint32Array): Uint8Array {
  const b = new Uint8Array(words.length * 4);
  const v = new DataView(b.buffer);
  for (let i = 0; i < words.length; i++) v.setUint32(i * 4, words[i]!, true);
  return b;
}
function bytesToWords(b: Uint8Array, into?: Uint32Array): Uint32Array {
  const out = into ?? new Uint32Array(b.length >> 2);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < b.length >> 2; i++) out[i] = v.getUint32(i * 4, true);
  return out;
}

/* ---------------- the revealed bits ---------------- */

/* The last few decoded: drawing and judging read the same fog many times between reveals. Never changed in place. */
const decoded = new Map<string, Uint32Array>();

/** An old scene's fog: one character per cell. */
const isCellString = (s: string, L: FogLayout) => s.length === L.w * L.h && /^[01]*$/.test(s.slice(0, 64));

/** What the fog has revealed, as bits (all clear when nothing yet). Shared: copy before changing. */
export function fogBits(revealed: string | null | undefined, map: { width: number; height: number }): Uint32Array {
  const L = fogLayout(map);
  if (!revealed) return new Uint32Array(L.blocks * L.words);
  const hit = decoded.get(revealed);
  if (hit && hit.length === L.blocks * L.words) return hit;
  let bits: Uint32Array;
  if (isCellString(revealed, L)) {
    bits = new Uint32Array(L.blocks * L.words);
    for (let i = 0; i < revealed.length; i++) if (revealed.charCodeAt(i) === 49) setBit(bits, L, i % L.w, (i / L.w) | 0);
  } else {
    bits = bytesToWords(fromBase64(revealed));
    if (bits.length !== L.blocks * L.words) throw new Error(`fog of ${bits.length} words for ${L.blocks} blocks`);
  }
  if (decoded.size >= 4) decoded.delete(decoded.keys().next().value!);
  decoded.set(revealed, bits);
  return bits;
}

/** The bits as the scene's state keeps them. */
export function fogText(bits: Uint32Array): string {
  const s = toBase64(wordsToBytes(bits));
  if (decoded.size >= 4) decoded.delete(decoded.keys().next().value!);
  decoded.set(s, bits);
  return s;
}

/** Where cell (x, y)'s bit is: [word, mask]. */
function bitOf(L: FogLayout, x: number, y: number): [number, number] {
  const bx = (x / FOG_BLOCK_FT) | 0;
  const by = (y / FOG_BLOCK_FT) | 0;
  const k = (y - by * FOG_BLOCK_FT) * FOG_BLOCK_FT + (x - bx * FOG_BLOCK_FT);
  return [(by * L.bw + bx) * L.words + (k >>> 5), 1 << (k & 31)];
}
function setBit(bits: Uint32Array, L: FogLayout, x: number, y: number) {
  const [i, m] = bitOf(L, x, y);
  bits[i]! |= m;
}

/** Is cell (x, y) revealed? */
export function fogAt(bits: Uint32Array, L: FogLayout, x: number, y: number): boolean {
  const [i, m] = bitOf(L, x, y);
  return (bits[i]! & m) !== 0;
}

/** Is the cell at row-major index i revealed? */
export const fogAtIndex = (bits: Uint32Array, L: FogLayout, i: number): boolean => fogAt(bits, L, i % L.w, (i / L.w) | 0);

/** The bits as one byte per cell, row-major (1 revealed), for drawing. */
export function fogCells(bits: Uint32Array, L: FogLayout): Uint8Array {
  const out = new Uint8Array(L.w * L.h);
  for (let y = 0; y < L.h; y++) {
    const by = (y / FOG_BLOCK_FT) | 0;
    const ky = (y - by * FOG_BLOCK_FT) * FOG_BLOCK_FT;
    for (let bx = 0; bx < L.bw; bx++) {
      const base = (by * L.bw + bx) * L.words;
      const x0 = bx * FOG_BLOCK_FT;
      const x1 = Math.min(L.w, x0 + FOG_BLOCK_FT);
      for (let x = x0, k = ky; x < x1; x++, k++) if (bits[base + (k >>> 5)]! & (1 << (k & 31))) out[y * L.w + x] = 1;
    }
  }
  return out;
}

/** Bits from one byte per cell (set: revealed). */
export function cellsToBits(cells: Uint8Array, L: FogLayout): Uint32Array {
  const out = new Uint32Array(L.blocks * L.words);
  for (let y = 0; y < L.h; y++) {
    const by = (y / FOG_BLOCK_FT) | 0;
    const ky = (y - by * FOG_BLOCK_FT) * FOG_BLOCK_FT;
    const row = y * L.w;
    for (let x = 0; x < L.w; x++) {
      if (!cells[row + x]) continue;
      const bx = (x / FOG_BLOCK_FT) | 0;
      const k = ky + (x - bx * FOG_BLOCK_FT);
      out[(by * L.bw + bx) * L.words + (k >>> 5)]! |= 1 << (k & 31);
    }
  }
  return out;
}

/* ---------------- revealing: the changed blocks ---------------- */

/** Adds what is seen (a byte per cell) to the revealed bits: the new bits and the blocks that gained a cell (none: null). */
export function revealSeen(
  seen: Uint8Array,
  revealed: string | null | undefined,
  map: { width: number; height: number },
): { bits: Uint32Array; blocks: number[] } | null {
  const L = fogLayout(map);
  const add = cellsToBits(seen, L);
  const bits = fogBits(revealed, map).slice();
  const blocks: number[] = [];
  for (let b = 0, o = 0; b < L.blocks; b++) {
    let any = 0;
    for (let k = 0; k < L.words; k++, o++) {
      const fresh = add[o]! & ~bits[o]!;
      if (fresh) {
        bits[o]! |= fresh;
        any = 1;
      }
    }
    if (any) blocks.push(b);
  }
  return blocks.length ? { bits, blocks } : null;
}

/** The changed blocks, each whole, as an event carries them: [block (u32), its words] each, deflated, base64. */
export function fogPatch(bits: Uint32Array, blocks: number[]): string {
  const words = new Uint32Array(blocks.length * (1 + WORDS));
  blocks.forEach((b, n) => {
    words[n * (1 + WORDS)] = b;
    words.set(bits.subarray(b * WORDS, (b + 1) * WORDS), n * (1 + WORDS) + 1);
  });
  return toBase64(deflateSync(wordsToBytes(words), { level: 6 }));
}

/** An event's blocks: each block's number and its words (as stored). */
export function fogPatchBlocks(z: string): { block: number; words: Uint32Array }[] {
  const all = bytesToWords(inflateSync(fromBase64(z)));
  const out: { block: number; words: Uint32Array }[] = [];
  for (let o = 0; o < all.length; o += 1 + WORDS) out.push({ block: all[o]!, words: all.subarray(o + 1, o + 1 + WORDS) });
  return out;
}

/** The revealed bits with an event's blocks put in. */
export function applyFogPatch(revealed: string | null | undefined, map: { width: number; height: number }, z: string): string {
  const L = fogLayout(map);
  const bits = fogBits(revealed, map).slice();
  for (const p of fogPatchBlocks(z)) if (p.block < L.blocks) bits.set(p.words, p.block * L.words);
  return fogText(bits);
}

/** The revealed bits with an older event's runs of cells (start, length, …; row-major) put in. */
export function applyFogRuns(revealed: string | null | undefined, map: { width: number; height: number }, runs: number[]): string {
  const L = fogLayout(map);
  const bits = fogBits(revealed, map).slice();
  for (let k = 0; k < runs.length; k += 2) for (let i = runs[k]!; i < runs[k]! + runs[k + 1]!; i++) setBit(bits, L, i % L.w, (i / L.w) | 0);
  return fogText(bits);
}

/** Block words as bytes (how the server stores a block), and back. */
export const fogBlockBytes = (words: Uint32Array): Uint8Array => wordsToBytes(words);

/** Bits from stored blocks: each block's number and its bytes. */
export function fogFromBlocks(blocks: { block: number; bytes: Uint8Array }[], map: { width: number; height: number }, into?: Uint32Array): Uint32Array {
  const L = fogLayout(map);
  const bits = into ?? new Uint32Array(L.blocks * L.words);
  for (const b of blocks) if (b.block < L.blocks && b.bytes.length === L.words * 4) bits.set(bytesToWords(b.bytes), b.block * L.words);
  return bits;
}
