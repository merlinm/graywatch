/*
 * Ground drawn on the map: a repeating picture's own shape and uneven edge,
 * stopping at walls as it does in play; what moves on ground a spell laid
 * (sleet), and gas, smoke and fog; and the ice, growth and gas of spell
 * zones cast before spells laid pictures.
 */

import { areaMask, groundCells, masked, type AreaPlace, type Cell, type GridMap, type MapImage, type SpellZone } from '@graywatch/engine';
import { useId, useMemo } from 'react';

/** Board pixels a foot (Board's PX). */
const PX = 10;
const cpx = (v: number) => (v + 0.5) * PX;

/** A small seeded random source, so a bolt keeps its shape while it is on screen. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seed from a zone's id, so its ragged edge and tufts are the same on every screen and every load. */
export const seedOf = (id: string) => [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

/** Cells as one path: merged into runs along each row. `at(x, y)` says whether a cell is in it, within the box given. */
function cellsPath(x0: number, y0: number, w: number, h: number, at: (x: number, y: number) => boolean): string {
  let out = '';
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      if (!at(x, y)) continue;
      const from = x;
      while (x + 1 < x0 + w && at(x + 1, y)) x++;
      out += `M${from * PX} ${y * PX}h${(x - from + 1) * PX}v${PX}h${-(x - from + 1) * PX}Z`;
    }
  return out;
}

function Clipped({ d, children }: { d: string; children: React.ReactNode }) {
  const id = useId().replace(/:/g, '');
  return (
    <g clipPath={`url(#${id})`}>
      <clipPath id={id}>
        <path d={d} />
      </clipPath>
      {children}
    </g>
  );
}

/**
 * Draws its children only on the ground a zone spread over (`groundCells`):
 * ice, overgrowth and gas stop at walls and closed doors, as they do in play.
 */
export function GroundClip({ map, at, radiusFt, children }: { map: GridMap; at: Cell; radiusFt: number; children: React.ReactNode }) {
  const d = useMemo(() => {
    const cells = groundCells(map, at, radiusFt);
    return cellsPath(at.x - radiusFt, at.y - radiusFt, 2 * radiusFt + 1, 2 * radiusFt + 1, (x, y) => x >= 0 && x < map.width && cells.has(y * map.width + x));
  }, [map, at.x, at.y, radiusFt]);
  return <Clipped d={d}>{children}</Clipped>;
}

/** Draws its children only where an area that stops at walls lies (areaMask). */
export function AreaClip({ map, m, children }: { map: GridMap; m: AreaPlace; children: React.ReactNode }) {
  return <Clipped d={useAreaPath(map, m)}>{children}</Clipped>;
}

/** The ground an area covers, as an SVG path on the board. */
function useAreaPath(map: GridMap | undefined, m: AreaPlace): string {
  return useMemo(() => {
    if (!map || !m.spreads) return '';
    /* A foot more all round than it covers, on open ground, so its own edge shows whole. */
    const k = areaMask(map, { ...m, w: m.w + 2, h: m.h + 2 });
    return cellsPath(k.x0, k.y0, k.w, k.h, (x, y) => masked(k, { x, y }));
  }, [map, m.x, m.y, m.w, m.h, m.rot, m.area, m.spreads]);
}

/**
 * The outline of a repeating picture, about its middle and unturned, in
 * board pixels: its box, the round or cone in it; `ragged`, its edge wanders
 * in and out a little (the same for one `seed` everywhere).
 */
export function areaOutline(m: Pick<MapImage, 'w' | 'h' | 'area' | 'ragged'>, seed: string): string {
  const [hw, hh] = [(m.w * PX) / 2, (m.h * PX) / 2];
  const corners: [number, number][] =
    m.area === 'cone'
      ? [
          [0, hh],
          [-hw, -hh],
          [hw, -hh],
        ]
      : [
          [-hw, -hh],
          [hw, -hh],
          [hw, hh],
          [-hw, hh],
        ];
  if (!m.ragged && m.area !== 'circle') return `M${corners.map((p) => p.join(' ')).join('L')}Z`;
  const step = 1.6 * PX;
  const pts: [number, number][] = [];
  if (m.area === 'circle') {
    const n = Math.min(360, Math.max(24, Math.round((Math.PI * (hw + hh)) / (m.ragged ? step : 6))));
    for (let k = 0; k < n; k++) pts.push([Math.cos((k / n) * 2 * Math.PI) * hw, Math.sin((k / n) * 2 * Math.PI) * hh]);
  } else
    corners.forEach(([ax, ay], k) => {
      const [bx, by] = corners[(k + 1) % corners.length]!;
      const n = Math.min(250, Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / step)));
      for (let j = 0; j < n; j++) pts.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
    });
  const rand = seeded(seedOf(seed));
  const deep = Math.min(0.9 * PX, Math.min(hw, hh) * 0.25);
  const out = m.ragged
    ? pts.map(([x, y]) => {
        const r = Math.hypot(x, y) || 1;
        const k = 1 + ((rand() - 0.75) * deep) / r;
        return [x * k, y * k] as [number, number];
      })
    : pts;
  return `M${out.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
}

/** What a mark needs of the spell zone, or the round patch, it draws. */
export type PatchZone = Pick<SpellZone, 'id' | 'name' | 'radiusFt' | 'everyFt'>;

/** Gas, smoke and fog hang in the air: each is drawn as a drifting cloud filling its shape and never as tiles, whoever laid it. */
interface CloudColour {
  /** Lowest value and how far above it a puff's may be. */
  hue: [number, number];
  sat: number;
  light: [number, number];
  alpha: number;
  haze: string;
}
const GAS: CloudColour = { hue: [48, 26], sat: 55, light: [38, 22], alpha: 0.26, haze: 'rgba(130, 128, 40, 0.12)' };
const CLOUDS: Record<string, CloudColour> = {
  'builtin/props/tile-poison-gas.svg': GAS,
  'builtin/props/tile-smoke.svg': { hue: [20, 20], sat: 5, light: [20, 24], alpha: 0.22, haze: 'rgba(50, 48, 46, 0.12)' },
  'builtin/props/tile-fog.svg': { hue: [195, 20], sat: 18, light: [82, 14], alpha: 0.18, haze: 'rgba(226, 234, 238, 0.12)' },
};
export const isCloudArt = (art: string) => art in CLOUDS;
export const isCloud = (m: Pick<MapImage, 'tile' | 'look' | 'art'>) => !!m.tile && m.look !== 'token' && isCloudArt(m.art);

type CloudShape = Pick<MapImage, 'id' | 'art' | 'x' | 'y' | 'w' | 'h' | 'rot' | 'area' | 'spreads' | 'name' | 'effect'>;

/** How far a point about the middle, unturned, lies inside the shape's nearest edge, in board pixels; negative outside. */
function depthIn(area: MapImage['area'], hw: number, hh: number, x: number, y: number): number {
  if (area === 'circle') return (1 - Math.hypot(x / hw, y / hh)) * Math.min(hw, hh);
  if (area === 'cone') {
    /* Its point is the middle of the lower side; its slanting sides, and its far end. */
    const side = ((((hh - y) / (2 * hh)) * hw - Math.abs(x)) * 2 * hh) / Math.hypot(hw, 2 * hh);
    return Math.min(side, y + hh);
  }
  return Math.min(hw - Math.abs(x), hh - Math.abs(y));
}

/** Beyond this many square feet a cloud lies still: moving that much blurred mist would slow the map down. */
const DRIFT_FT2 = 3600;

/** Puffs filling a shape that is not round, each kept about within its edge. */
function ShapedCloud({ m, half }: { m: CloudShape; half?: number }) {
  const colour = CLOUDS[m.art] ?? GAS;
  const puffs = useMemo(() => {
    const [hw, hh] = [(m.w * PX) / 2, (m.h * PX) / 2];
    const rand = seeded(seedOf(m.id));
    const most = Math.min(hw, hh) * 0.5;
    const n = Math.min(90, Math.max(10, Math.round((3.2 * hw * hh) / (most * most))));
    const out = [];
    for (let tries = 0; out.length < n && tries < n * 12; tries++) {
      const [x, y] = [(rand() * 2 - 1) * hw, (rand() * 2 - 1) * hh];
      const deep = depthIn(m.area, hw, hh, x, y);
      if (deep < 2) continue;
      out.push({
        x,
        y,
        s: Math.min(most * (0.7 + rand() * 0.4), deep * 1.25 + 3),
        hue: rand(),
        light: rand(),
      });
    }
    return out;
  }, [m.id, m.w, m.h, m.area]);
  return (
    <g className="zone zone-cloud" pointerEvents="none" transform={`translate(${m.x * PX} ${m.y * PX}) rotate(${m.rot ?? 0})`}>
      <path d={areaOutline({ w: m.w, h: m.h, area: m.area, ragged: true }, m.id)} fill={half ? 'none' : colour.haze} />
      <Puffs puffs={puffs} blur={Math.min(m.w, m.h) * PX * 0.02} half={half} colour={colour} />
    </g>
  );
}

/** The cloud (isCloud), lying still: DriftingCloud moves it. `growing`: just cast, it billows out from its middle. */
export function CloudPatch({ m, map, growing, half }: { m: CloudShape; map?: GridMap; growing: boolean; half?: number }) {
  /* Marks are drawn about the middle of a cell. */
  const mark =
    m.area === 'circle' && m.w === m.h ? (
      <CloudMark
        zone={{ id: m.id, name: m.name ?? m.effect?.name ?? '', radiusFt: m.w / 2 }}
        at={{ x: m.x - 0.5, y: m.y - 0.5 }}
        billowing={growing}
        art={m.art}
      />
    ) : (
      <ShapedCloud m={m} half={half} />
    );
  return m.spreads && map ? (
    <AreaClip map={map} m={m}>
      {mark}
    </AreaClip>
  ) : (
    mark
  );
}

/** Whether it drifts: a very large one lies still, for the map's speed. */
export const drifts = (m: MapImage) => isCloud(m) && m.w * m.h <= DRIFT_FT2;

/**
 * A cloud adrift: its puffs in two halves, each a sheet of its own sliding
 * past the other. The graphics card moves the sheets, so nothing on the map
 * is drawn again; puffs moving inside the map's own drawing would repaint
 * it every frame.
 */
export function DriftingCloud({ m, map, opacity }: { m: MapImage; map?: GridMap; opacity: number }) {
  const clip = useAreaPath(map, m);
  const [hw, hh] = [(m.w * PX) / 2, (m.h * PX) / 2];
  const slide = Math.min(12, Math.min(hw, hh) * 0.12);
  const t = ((m.rot ?? 0) * Math.PI) / 180;
  const [c, s] = [Math.abs(Math.cos(t)), Math.abs(Math.sin(t))];
  /* Room for the puffs that reach over the edge. */
  const over = Math.min(hw, hh) * 0.3 + 12;
  const [bw, bh] = [Math.ceil(hw * c + hh * s + over), Math.ceil(hw * s + hh * c + over)];
  const [x0, y0] = [Math.floor(m.x * PX - bw), Math.floor(m.y * PX - bh)];
  const lag = seedOf(m.id) % 9000;
  return (
    <div
      className={`cloud-sheet ${m.hidden ? 'map-image hidden' : ''}`}
      style={{ opacity, ...(clip ? { clipPath: `path('${clip}')` } : {}) }}
      aria-hidden="true"
    >
      {[0, 1].map((half) => (
        <svg
          key={half}
          className="cloud-drift"
          width={2 * bw}
          height={2 * bh}
          viewBox={`${x0} ${y0} ${2 * bw} ${2 * bh}`}
          style={{ left: x0, top: y0, '--slide': `${(half ? slide : -slide).toFixed(1)}px`, animationDelay: `${-lag - half * 2500}ms` } as React.CSSProperties}
        >
          <CloudPatch m={{ ...m, spreads: undefined }} growing={false} half={half} />
        </svg>
      ))}
    </div>
  );
}

interface Puff {
  x: number;
  y: number;
  s: number;
  /** How far up its cloud's range of colour, 0 to 1. */
  hue: number;
  light: number;
}

/** A cloud's puffs, or every other one (`half`). */
function Puffs({ puffs, blur, half, colour: c }: { puffs: Puff[]; blur: number; half?: number; colour: CloudColour }) {
  return (
    <g className="cloud-puffs" style={{ filter: `blur(${Math.max(2.5, blur).toFixed(1)}px)` }}>
      {puffs.map((p, i) =>
        half !== undefined && i % 2 !== half ? null : (
          <circle
            key={i}
            cx={p.x.toFixed(1)}
            cy={p.y.toFixed(1)}
            r={p.s.toFixed(1)}
            fill={`hsla(${Math.round(c.hue[0] + p.hue * c.hue[1])}, ${c.sat}%, ${Math.round(c.light[0] + p.light * c.light[1])}%, ${c.alpha})`}
          />
        ),
      )}
    </g>
  );
}

/** Whether sleet falls on it: ice a spell laid, for as long as the spell lasts. */
export const isSleety = (m: Pick<MapImage, 'source' | 'effect'>) => !!m.source && !!m.effect?.slipDc;

/** Sleet slanting down over a round patch, in board pixels about its middle. */
export function Sleet({ id, r }: { id: string; r: number }) {
  const drops = useMemo(() => {
    const rand = seeded(seedOf(id));
    return Array.from({ length: Math.min(70, Math.round(r / 5)) }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand()) * 0.95;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, lag: -Math.round(rand() * 1400), dur: Math.round(900 + rand() * 600) };
    });
  }, [id, r]);
  return (
    <g pointerEvents="none">
      {drops.map((s, i) => (
        <path
          key={i}
          d={`M${s.x.toFixed(1)} ${s.y.toFixed(1)} l-4 9`}
          className="ice-sleet on-tile"
          style={{ animationDelay: `${s.lag}ms`, animationDuration: `${s.dur}ms` }}
        />
      ))}
    </g>
  );
}

/**
 * Ground glazed with ice (Sleet Storm): a pale sheet with a ragged rim,
 * cracks across it, glints that come and go, and sleet slanting down over
 * it. `spreading`: just cast, the glaze runs out from the point.
 */
export function IceMark({ zone, at, spreading }: { zone: PatchZone; at: Cell; spreading: boolean }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const r = zone.radiusFt * PX;
  const { edge, cracks, glints, sleet } = useMemo(() => {
    const rand = seeded(seedOf(zone.id));
    const n = 64;
    const pts = Array.from({ length: n }, (_, k) => {
      const a = (k / n) * Math.PI * 2;
      const d = r * (0.95 + rand() * 0.06);
      return [Math.cos(a) * d, Math.sin(a) * d] as [number, number];
    });
    const edge = `M${pts.map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join(' L')}Z`;
    /* Cracks: short jagged runs, each forking once. */
    const cracks = Array.from({ length: Math.min(40, Math.round(r / 9)) }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand()) * 0.85;
      let [cx, cy] = [Math.cos(a) * d, Math.sin(a) * d];
      let dir = rand() * Math.PI * 2;
      let path = `M${cx.toFixed(1)} ${cy.toFixed(1)}`;
      let fork = '';
      for (let k = 0; k < 4; k++) {
        dir += (rand() - 0.5) * 1.2;
        const len = 6 + rand() * 12;
        cx += Math.cos(dir) * len;
        cy += Math.sin(dir) * len;
        path += ` L${cx.toFixed(1)} ${cy.toFixed(1)}`;
        if (k === 1) fork = ` M${cx.toFixed(1)} ${cy.toFixed(1)} l${(Math.cos(dir + 1.1) * 9).toFixed(1)} ${(Math.sin(dir + 1.1) * 9).toFixed(1)}`;
      }
      return path + fork;
    });
    const glints = Array.from({ length: Math.min(36, Math.round(r / 10)) }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand()) * 0.9;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, lag: -Math.round(rand() * 4000), dur: Math.round(2600 + rand() * 2400) };
    });
    const sleet = Array.from({ length: Math.min(90, Math.round(r / 4)) }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand());
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, lag: -Math.round(rand() * 1400), dur: Math.round(900 + rand() * 600) };
    });
    return { edge, cracks, glints, sleet };
  }, [zone.id, r]);
  return (
    <g className="zone zone-ice" pointerEvents="none" transform={`translate(${x} ${y})`}>
      <title>{zone.name}</title>
      <g className={spreading ? 'ice-spread' : undefined}>
        <path d={edge} className="ice-sheet" />
        <path d={cracks.join(' ')} className="ice-cracks" />
        {glints.map((g, i) => (
          <path
            key={i}
            d={`M${(g.x - 4).toFixed(1)} ${g.y.toFixed(1)} L${(g.x + 4).toFixed(1)} ${g.y.toFixed(1)} M${g.x.toFixed(1)} ${(g.y - 4).toFixed(1)} L${g.x.toFixed(1)} ${(g.y + 4).toFixed(1)}`}
            className="ice-glint"
            style={{ animationDelay: `${g.lag}ms`, animationDuration: `${g.dur}ms` }}
          />
        ))}
        {sleet.map((s, i) => (
          <path
            key={i}
            d={`M${s.x.toFixed(1)} ${s.y.toFixed(1)} l-4 9`}
            className="ice-sleet"
            style={{ animationDelay: `${s.lag}ms`, animationDuration: `${s.dur}ms` }}
          />
        ))}
      </g>
    </g>
  );
}

export function GrownMark({ zone, at, growing }: { zone: PatchZone; at: Cell; growing: boolean }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const r = zone.radiusFt * PX;
  const thorny = !!zone.everyFt;
  const { edge, tufts } = useMemo(() => {
    const rand = seeded(seedOf(zone.id));
    const n = 56;
    const radii = Array.from({ length: n }, () => r * (0.96 + rand() * 0.07));
    const pts = radii.map((d, k) => {
      const a = (k / n) * Math.PI * 2;
      return [Math.cos(a) * d, Math.sin(a) * d] as [number, number];
    });
    const edge = `M${pts.map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join(' L')}Z`;
    const count = Math.min(140, Math.round((2 * Math.PI * r) / (2.2 * PX)));
    const tufts = Array.from({ length: count }, (_, k) => {
      const a = (k / count) * Math.PI * 2 + rand() * 0.05;
      const d = r * (0.93 + rand() * 0.08);
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, rot: Math.round(rand() * 360), s: 0.7 + rand() * 0.6 };
    });
    return { edge, tufts };
  }, [zone.id, r]);
  return (
    <g className={`zone zone-growth ${thorny ? 'zone-spike' : 'zone-plant'}`} pointerEvents="none" transform={`translate(${x} ${y})`}>
      <title>{zone.name}</title>
      <g className={growing ? 'growth-spread' : undefined}>
        <path d={edge} className="growth-ground" />
        <path d={edge} fill={`url(#${thorny ? 'growth-spike' : 'growth-plant'})`} className="growth-cover" />
        {tufts.map((t, i) => (
          <g key={i} transform={`translate(${t.x.toFixed(1)} ${t.y.toFixed(1)}) rotate(${t.rot}) scale(${t.s.toFixed(2)})`}>
            {thorny ? (
              <path d="M-6 2 Q0 -4 6 1 M-3 -1 L-2 -5 M2 -1 L3 -5 M0 0 L-1 4" className="growth-tuft-spike" />
            ) : (
              <path d="M0 0 Q4 -7 9 -3 Q4 -1 0 0Z M0 0 Q-6 -6 -9 0 Q-4 0 0 0Z M0 0 Q2 6 -2 9 Q-1 4 0 0Z" className="growth-tuft-plant" />
            )}
          </g>
        ))}
      </g>
    </g>
  );
}

/**
 * A foul cloud where it was cast (Stinking Cloud): a heap of yellow-green
 * puffs, blurred together, each slowly swelling and drifting, over a sickly
 * haze. `billowing`: just cast, it swells out from the point.
 */
export function CloudMark({ zone, at, billowing, art, half }: { zone: PatchZone; at: Cell; billowing: boolean; art?: string; half?: number }) {
  const colour = CLOUDS[art ?? ''] ?? GAS;
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const r = zone.radiusFt * PX;
  const puffs = useMemo(() => {
    const rand = seeded(seedOf(zone.id));
    const n = Math.min(60, Math.round(14 + r / 8));
    return Array.from({ length: n }, (_, k) => {
      /* The first ring hugs the edge, so the cloud keeps its round shape; the rest fill it. */
      const rim = k < n * 0.45;
      const a = rand() * Math.PI * 2;
      const d = rim ? r * (0.78 + rand() * 0.12) : r * Math.sqrt(rand()) * 0.75;
      return {
        x: Math.cos(a) * d,
        y: Math.sin(a) * d,
        s: r * (rim ? 0.16 + rand() * 0.1 : 0.2 + rand() * 0.16),
        hue: rand(),
        light: rand(),
      };
    });
  }, [zone.id, r]);
  return (
    <g className="zone zone-cloud" pointerEvents="none" transform={`translate(${x} ${y})`}>
      <title>{zone.name}</title>
      <g className={billowing ? 'cloud-billow' : undefined}>
        <circle r={r} fill={half ? 'none' : colour.haze} />
        <Puffs puffs={puffs} blur={r * 0.03} half={half} colour={colour} />
      </g>
    </g>
  );
}
