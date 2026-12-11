/**
 * Randomness is injected so the engine stays pure.
 *
 * - The server uses `cryptoRng` and records every die result in the events it
 *   emits, so replaying events never re-rolls anything.
 * - Clients use `seededRng` only for previews; their results are never trusted.
 * - Tests use `scriptedRng` to force exact rolls.
 */
export interface Rng {
  /** Uniform integer in [1, sides]. */
  int(sides: number): number;
}

export const cryptoRng: Rng = {
  int(sides) {
    if (!Number.isInteger(sides) || sides < 1) throw new RangeError(`bad die size ${sides}`);
    /* Rejection sampling avoids modulo bias. */
    const limit = Math.floor(0x1_0000_0000 / sides) * sides;
    const buf = new Uint32Array(1);
    for (;;) {
      globalThis.crypto.getRandomValues(buf);
      const v = buf[0]!;
      if (v < limit) return (v % sides) + 1;
    }
  },
};

/** Deterministic PRNG (mulberry32). For previews and simulations only. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return {
    int(sides) {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      return Math.floor(r * sides) + 1;
    },
  };
}

/** Returns the given values in order; throws if a value does not fit the die or runs out. */
export function scriptedRng(values: number[]): Rng & { remaining(): number } {
  const q = [...values];
  return {
    int(sides) {
      const v = q.shift();
      if (v === undefined) throw new Error(`scriptedRng exhausted (wanted d${sides})`);
      if (v < 1 || v > sides) throw new Error(`scripted value ${v} does not fit d${sides}`);
      return v;
    },
    remaining: () => q.length,
  };
}
