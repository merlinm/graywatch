/*
 * A stat drawn as a thing, not a box: hit points in a heart, armor class in a
 * shield. The shape is parchment edged in gilt, like the banner's tiles, and
 * sits behind whatever the tile holds (the number and its label).
 */

import { useId } from 'react';

const PATH = {
  /* A heater shield: a flat brow, straight sides, a point at the foot. */
  shield: 'M50 3 C64 9 78 11 92 11 C93 44 88 68 72 83 C64 90 57 94 50 97 C43 94 36 90 28 83 C12 68 7 44 8 11 C22 11 36 9 50 3 Z',
  /* A heart: two lobes and a point, a touch wider than tall. */
  heart: 'M50 95 C38 85 6 64 4 36 C3 18 15 5 30 5 C40 5 46 11 50 19 C54 11 60 5 70 5 C85 5 97 18 96 36 C94 64 62 85 50 95 Z',
} as const;

export type StatShapeKind = keyof typeof PATH;

/** The shape, filling its tile behind the tile's text. */
export function StatShape({ shape }: { shape: StatShapeKind }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={`stat-shape stat-shape-${shape}`} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <radialGradient id={`ss-fill-${id}`} cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#fbf1d6" />
          <stop offset="0.7" stopColor="#e7d3a4" />
          <stop offset="1" stopColor="#d4b980" />
        </radialGradient>
      </defs>
      {/* Dark outline, gilt edge, parchment: the banner tiles' three borders. */}
      <path d={PATH[shape]} fill="none" stroke="#2a1a0e" strokeWidth="7" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={PATH[shape]} fill={`url(#ss-fill-${id})`} stroke="#c9a24a" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={PATH[shape]} fill="none" stroke="#8a6a2a" strokeWidth="1" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
