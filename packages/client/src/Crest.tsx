/*
 * The Graywatch crest: a gray wolf's head, front on, on a gilt heater
 * shield. `Crest` is the shield alone (64 × 64); `CrestBadge` sets the
 * name on an iron scroll across the shield's foot, for the sign-in page.
 * public/favicon.svg is the same drawing.
 */

import { useId } from 'react';

/** Gradient ids made unique per drawing, so two crests on a page never share one. */
function useIds() {
  const base = 'gw' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return { gilt: base + 'g', field: base + 'f', fur: base + 'u', furDark: base + 'd', ribbon: base + 'r', arc: base + 'a' };
}

function Defs({ ids }: { ids: ReturnType<typeof useIds> }) {
  return (
    <defs>
      <linearGradient id={ids.gilt} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f6dc8e" />
        <stop offset=".5" stopColor="#c9a24a" />
        <stop offset="1" stopColor="#7a5a22" />
      </linearGradient>
      <radialGradient id={ids.field} cx=".5" cy=".35" r=".75">
        <stop offset="0" stopColor="#3c4552" />
        <stop offset="1" stopColor="#11151b" />
      </radialGradient>
      <linearGradient id={ids.fur} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#d9dee6" />
        <stop offset="1" stopColor="#8a94a3" />
      </linearGradient>
      <linearGradient id={ids.furDark} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#9aa4b2" />
        <stop offset="1" stopColor="#5a6472" />
      </linearGradient>
      <linearGradient id={ids.ribbon} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3c4552" />
        <stop offset="1" stopColor="#151a21" />
      </linearGradient>
    </defs>
  );
}

/** The shield and the wolf, drawn in a 64 × 64 box. */
function Shield({ ids }: { ids: ReturnType<typeof useIds> }) {
  const u = (id: string) => `url(#${id})`;
  return (
    <g>
      <path d="M8 6 H56 V30 C56 46 44 56 32 61 C20 56 8 46 8 30 Z" fill={u(ids.gilt)} />
      <path d="M11 9 H53 V30 C53 44 43 52.5 32 57.5 C21 52.5 11 44 11 30 Z" fill={u(ids.field)} />
      {/* ears */}
      <path d="M17 14 L26 25 L21 29 Z M47 14 L38 25 L43 29 Z" fill={u(ids.fur)} />
      <path d="M18.5 17 L24 24.5 L21.3 26.6 Z M45.5 17 L40 24.5 L42.7 26.6 Z" fill="#4a3a2e" />
      {/* brow, cheeks, muzzle */}
      <path d="M21 29 L26 25 L38 25 L43 29 L46 37 L40 44 L36 52 L28 52 L24 44 L18 37 Z" fill={u(ids.fur)} />
      <path d="M26 25 L32 30 L38 25 Z" fill="#eef1f5" />
      <path d="M18 37 L24 44 L26 38 Z M46 37 L40 44 L38 38 Z" fill={u(ids.furDark)} />
      <path d="M28 41 L32 39 L36 41 L34 50 L30 50 Z" fill="#f2f4f7" />
      {/* amber eyes, watchful */}
      <path d="M24.5 34 L29.5 35.5 L26 37 Z M39.5 34 L34.5 35.5 L38 37 Z" fill="#f2b632" />
      <path d="M26.3 35.2 l1.3 .6 l-1.3 .6 Z M37.7 35.2 l-1.3 .6 l1.3 .6 Z M30 48 L34 48 L32 51 Z" fill="#1a1006" />
    </g>
  );
}

export function Crest({ className }: { className?: string }) {
  const ids = useIds();
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <Defs ids={ids} />
      <Shield ids={ids} />
    </svg>
  );
}

/** The crest with the name on a scroll across its foot. */
export function CrestBadge({ className }: { className?: string }) {
  const ids = useIds();
  return (
    <svg className={className} viewBox="0 0 160 112" role="img" aria-label="Graywatch">
      <Defs ids={ids} />
      <path id={ids.arc} d="M24 86 Q80 98 136 86" fill="none" />
      <g transform="translate(34 0) scale(1.4375)">
        <Shield ids={ids} />
      </g>
      {/* the scroll's folded tails, behind its face */}
      <path d="M8 82 L26 78 L28 96 L10 99 L16 90 Z M152 82 L134 78 L132 96 L150 99 L144 90 Z" fill="#7a5a22" />
      <path d="M26 78 L32 82 L28 96 Z M134 78 L128 82 L132 96 Z" fill="#3d2c12" />
      <path d="M22 76 Q80 90 138 76 L138 94 Q80 108 22 94 Z" fill={`url(#${ids.gilt})`} />
      <path d="M24 78.5 Q80 92.5 136 78.5 L136 91.5 Q80 105.5 24 91.5 Z" fill={`url(#${ids.ribbon})`} />
      <text className="crest-name" fontSize="12.5" fontWeight="600" letterSpacing="2.6" fill="#f1d38a" textAnchor="middle" dy="4">
        <textPath href={`#${ids.arc}`} startOffset="50%">
          GRAYWATCH
        </textPath>
      </text>
    </svg>
  );
}
