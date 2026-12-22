/*
 * Pictures placed on the map (SceneState.images): drawn on the floor under
 * the creatures, or overhead above them; and, for the GM arranging them,
 * the frame and handles of the one picked, and the arithmetic of dragging
 * them: moving, sizing from a corner or a side, and turning.
 */

import { carries, inShape, rideTo, tokenAt, tokenSide, turnBy, type GridMap, type MapImage, type Pose } from '@graywatch/engine';
import { AreaClip, areaOutline, CloudPatch, DriftingCloud, drifts, isCloud, isSleety, Sleet } from './GroundArt';

/** Board pixels a foot (Board's PX). */
const PX = 10;

export type ImageHandle = 'move' | 'rot' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';
export type ImageShape = Pick<MapImage, 'x' | 'y' | 'w' | 'h' | 'rot' | 'look' | 'tile' | 'area'>;

/** The step a repeating picture snaps to as it is drawn, sized or moved: a whole foot, whatever its tiles; with `free` (Shift), a tenth. */
export const tileStep = (free: boolean) => (free ? 0.1 : 1);

/**
 * Where a picture clicked onto the map goes: its left and top edges on whole feet, about the spot clicked; a
 * repeating one, one tile's worth with its top left corner on the foot clicked.
 */
export function clickedBox(w: number, h: number, tile: number | undefined, p: { x: number; y: number }) {
  if (tile) {
    return { x: Math.floor(p.x) + tile / 2, y: Math.floor(p.y) + tile / 2, w: tile, h: tile };
  }
  return { x: Math.round(p.x + 0.5 - w / 2) + w / 2, y: Math.round(p.y + 0.5 - h / 2) + h / 2, w, h };
}

/** Whether it is drawn as a round token (a crate, a statue) rather than as a picture. */
export const isToken = (m: Pick<MapImage, 'look'>) => m.look === 'token';

const rad = (deg: number) => (deg * Math.PI) / 180;
/** A point turned by `deg` degrees clockwise (the board's y runs down). */
const turn = (p: { x: number; y: number }, deg: number) => {
  const a = rad(deg);
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
};

/** A creature's spot (its middle at the cell's middle) turned round a point (feet) by degrees clockwise. */
export const turnedCell = (p: { x: number; y: number }, cx: number, cy: number, deg: number): { x: number; y: number } => {
  const a = (deg * Math.PI) / 180;
  const [ox, oy] = [p.x + 0.5 - cx, p.y + 0.5 - cy];
  return { x: Math.round(cx + ox * Math.cos(a) - oy * Math.sin(a) - 0.5), y: Math.round(cy + ox * Math.sin(a) + oy * Math.cos(a) - 0.5) };
};

/** A piece that can carry what stands on it: one the GM moves about (not scenery), and not itself a token. */
export const carrier = (m: MapImage) => carries(m);

/**
 * A piece carried, as the table watches it: at each waypoint it turns where
 * it stands to face the next, then goes on to it, its riders with it.
 */
export interface Carry {
  id: number;
  pieceId: string;
  from: Pose;
  path: Pose[];
  creatures: { id: string; from: { x: number; y: number } }[];
  pieces: { id: string; from: { x: number; y: number } }[];
  start: number;
  /** Each leg's turn and run (ms). */
  legs: { turnMs: number; runMs: number }[];
}

/** How each leg of a carry takes its time: a quarter turn in 0.4 s; the run at the pace given (ms a foot, at least 0.2 s). */
export const carryLegs = (from: Pose, path: Pose[], msPerFt: number) =>
  path.map((p, i) => {
    const was = i ? path[i - 1]! : from;
    return { turnMs: Math.round((Math.abs(turnBy(was.rot, p.rot)) / 90) * 400), runMs: Math.max(200, Math.hypot(p.x - was.x, p.y - was.y) * msPerFt) };
  });

/** How long a carry takes, all told (ms). */
export const carryMs = (k: Pick<Carry, 'legs'>) => k.legs.reduce((t, l) => t + l.turnMs + l.runMs, 0);

/**
 * Where a carried piece is at a time, and where a point that rides it is:
 * leg by leg, a turn round its middle, then straight on, easing in and out.
 * Null once it is over.
 */
export function carryAt(k: Carry, now: number): { x: number; y: number; rot: number; ride: (p: { x: number; y: number }) => { x: number; y: number } } | null {
  let t = now - k.start;
  if (t >= carryMs(k)) return null;
  const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
  let was = k.from;
  let pose = k.from;
  for (let i = 0; i < k.path.length; i++) {
    const to = k.path[i]!;
    const { turnMs, runMs } = k.legs[i]!;
    if (t < turnMs + runMs) {
      const rot = was.rot + turnBy(was.rot, to.rot) * ease(turnMs ? t / turnMs : 1);
      const g = ease((t - turnMs) / runMs);
      pose = { x: was.x + (to.x - was.x) * g, y: was.y + (to.y - was.y) * g, rot };
      break;
    }
    t -= turnMs + runMs;
    was = to;
    pose = to;
  }
  const now_ = pose;
  return { ...now_, ride: (p) => rideTo(p, k.from, now_) };
}

/** A point (feet) in the picture's own frame: from its middle, before it is turned. */
export function localOf(m: ImageShape, p: { x: number; y: number }) {
  return turn({ x: p.x - m.x, y: p.y - m.y }, -(m.rot ?? 0));
}

/** How a repeating picture is drawn out by a drag: corner to corner, out from the middle, or from one end to the other. */
export type AreaDraw = 'rect' | 'circle' | 'cone' | 'line';
/** How wide a line is drawn out, in feet. */
const LINE_FT = 5;

/** The area a drag from `from` to `to` covers, on whole feet (Shift, `free`: tenths) and, for a cone or a line, every 5 degrees. */
export function drawnArea(
  shape: AreaDraw,
  from: { x: number; y: number },
  to: { x: number; y: number },
  opt: { free: boolean; maxX: number; maxY: number },
): { x: number; y: number; w: number; h: number; rot?: number; area?: 'circle' | 'cone' } | null {
  const st = tileStep(opt.free);
  if (shape === 'rect') {
    const span = (u: number, v: number, n: number) => {
      const lo = Math.max(0, Math.floor(Math.min(u, v) / st) * st);
      const hi = Math.min(n, Math.max(lo + st, Math.ceil(Math.max(u, v) / st) * st));
      return [tenth(lo), tenth(hi - lo)] as const;
    };
    const [x, w] = span(from.x, to.x, opt.maxX);
    const [y, h] = span(from.y, to.y, opt.maxY);
    return w > 0 && h > 0 ? { x: x + w / 2, y: y + h / 2, w, h } : null;
  }
  const o = { x: tenth(Math.round(from.x / st) * st), y: tenth(Math.round(from.y / st) * st) };
  const long = Math.min(shape === 'circle' ? 200 : 400, Math.max(1, tenth(Math.round(Math.hypot(to.x - o.x, to.y - o.y) / st) * st)));
  if (shape === 'circle') return { ...o, w: 2 * long, h: 2 * long, area: 'circle' };
  /* Up is 0, clockwise; it lies from where the drag began. */
  let rot = (Math.atan2(to.x - o.x, -(to.y - o.y)) * 180) / Math.PI;
  if (!opt.free) rot = Math.round(rot / 5) * 5;
  rot = tenth(((rot % 360) + 360) % 360) % 360;
  const mid = { x: tenth(o.x + (Math.sin(rad(rot)) * long) / 2), y: tenth(o.y - (Math.cos(rad(rot)) * long) / 2) };
  if (mid.x < 0 || mid.y < 0 || mid.x > opt.maxX || mid.y > opt.maxY) return null;
  return { ...mid, w: shape === 'cone' ? long : LINE_FT, h: long, ...(rot ? { rot } : {}), ...(shape === 'cone' ? { area: 'cone' as const } : {}) };
}

/** Whether a point (feet) falls on the picture. */
export function onImage(m: ImageShape, p: { x: number; y: number }, slack = 0) {
  if (m.tile && m.area) return inShape(m, p.x, p.y);
  const q = localOf(m, p);
  return Math.abs(q.x) <= m.w / 2 + slack && Math.abs(q.y) <= m.h / 2 + slack;
}

/** A piece as the engine leaves it once it is a token: square in 5-ft steps, on the squares, never turned, on the floor (for the map editor's own copy). */
export function asToken<T extends Omit<MapImage, 'id'>>(m: T, maxX: number, maxY: number, sized?: boolean): T {
  if (!isToken(m)) return m;
  const side = tokenSide(sized ? m.w : Math.max(m.w, m.h));
  const out = { ...m, w: side, h: side, x: tokenAt(m.x, side, maxX), y: tokenAt(m.y, side, maxY) };
  delete out.rot;
  delete out.layer;
  return out;
}

/** Whether a point (feet) falls on it: a token piece is round. */
const onPiece = (m: MapImage, p: { x: number; y: number }) => (isToken(m) ? Math.hypot(p.x - m.x, p.y - m.y) <= m.w / 2 : onImage(m, p));

/** The picture under a point: overhead ones first, then token pieces, then the floor's, the last drawn first. */
export function imageAt(images: MapImage[], p: { x: number; y: number }): MapImage | null {
  const over = images.filter((m) => m.layer === 'over' && !isToken(m)).reverse();
  const tokens = images.filter(isToken).reverse();
  const floor = images.filter((m) => m.layer !== 'over' && !isToken(m)).reverse();
  return [...over, ...tokens, ...floor].find((m) => onPiece(m, p)) ?? null;
}

/** A side or corner handle: which way it pulls, in the picture's own frame (-1, 0, 1). */
const PULL: Record<Exclude<ImageHandle, 'move' | 'rot'>, [number, number]> = {
  n: [0, -1],
  s: [0, 1],
  e: [1, 0],
  w: [-1, 0],
  nw: [-1, -1],
  ne: [1, -1],
  sw: [-1, 1],
  se: [1, 1],
};

const tenth = (v: number) => Math.round(v * 10) / 10;

/**
 * The picture as a drag leaves it. `from` and `to` are the pointer (feet)
 * where the drag began and where it is. Unless `free` (Shift), the picture
 * snaps: its edges to whole feet as it moves, its sides to whole feet as it
 * is sized, and it turns in steps of 5 degrees. A picture is never
 * stretched: it keeps its shape as it is sized. A repeating one is sized
 * by any side or corner, its art not stretched but laid in more tiles or
 * fewer, its edges snapping to whole feet (tileStep).
 */
export function dragImage(
  m: ImageShape,
  handle: ImageHandle,
  from: { x: number; y: number },
  to: { x: number; y: number },
  opt: { free: boolean; maxX: number; maxY: number },
): ImageShape {
  const rot = m.rot ?? 0;
  const clampC = (x: number, y: number) => ({ x: Math.min(opt.maxX, Math.max(0, x)), y: Math.min(opt.maxY, Math.max(0, y)) });
  if (handle === 'move' && isToken(m)) {
    /* A token piece stands on the squares, like a creature. */
    return { ...m, x: tokenAt(m.x + to.x - from.x, m.w, opt.maxX), y: tokenAt(m.y + to.y - from.y, m.h, opt.maxY) };
  }
  if (isToken(m) && handle !== 'rot') {
    /* A grip on its rim: the size is twice the pointer's distance from the middle, in the token sizes; it stays on the squares. */
    const side = tokenSide(2 * Math.max(Math.abs(to.x - m.x), Math.abs(to.y - m.y)));
    return { ...m, w: side, h: side, x: tokenAt(m.x, side, opt.maxX), y: tokenAt(m.y, side, opt.maxY) };
  }
  if (handle === 'move') {
    let x = m.x + to.x - from.x;
    let y = m.y + to.y - from.y;
    /* Its left and top edges (as if unturned) on whole feet, or a repeating one's on its step. */
    const st = m.tile ? tileStep(opt.free) : opt.free ? 0 : 1;
    if (st) {
      x = Math.round((x - m.w / 2) / st) * st + m.w / 2;
      y = Math.round((y - m.h / 2) / st) * st + m.h / 2;
    }
    const c = clampC(x, y);
    return { ...m, x: tenth(c.x), y: tenth(c.y) };
  }
  if (handle === 'rot') {
    /* The angle from the middle to the pointer; 0 is straight up. */
    let deg = (Math.atan2(to.x - m.x, -(to.y - m.y)) * 180) / Math.PI;
    if (!opt.free) deg = Math.round(deg / 5) * 5;
    deg = ((deg % 360) + 360) % 360;
    return { ...m, rot: tenth(deg) % 360 };
  }
  const [px, py] = PULL[handle];
  const q = localOf(m, to);
  /* The side or corner across from the handle stays where it is. */
  const ax = -px * (m.w / 2);
  const ay = -py * (m.h / 2);
  let w = m.w;
  let h = m.h;
  if (m.tile) {
    /* A repeating one: each side pulled on its own, the moving edge on the map's squares (as if unturned, its length on them). */
    const st = tileStep(opt.free);
    const snap = (v: number) => Math.round(v / st) * st;
    const len = (anchor: number, at: number, pull: number, centre: number) =>
      Math.min(400, Math.max(st, tenth(rot ? snap((at - anchor) * pull) : (snap(centre + at) - (centre + anchor)) * pull)));
    if (px) w = len(ax, q.x, px, m.x);
    if (py) h = len(ay, q.y, py, m.y);
    /* A circle or a cone keeps its shape by its corners; its sides stretch it. */
    if (m.area && px && py) {
      const k = Math.max(w / m.w, h / m.h);
      w = Math.min(400, Math.max(st, tenth(snap(m.w * k))));
      h = Math.min(400, Math.max(st, tenth((w * m.h) / m.w)));
    }
  } else {
    /* Any other keeps its shape: the larger pull sets the size. */
    const pulls = [px ? ((q.x - ax) * px) / m.w : 0, py ? ((q.y - ay) * py) / m.h : 0];
    const s = Math.max(0.5 / Math.min(m.w, m.h), ...pulls);
    w = opt.free ? tenth(m.w * s) : Math.max(1, Math.round(m.w * s));
    h = opt.free ? tenth(m.h * s) : Math.max(1, Math.round(m.h * s));
    if (!opt.free && Math.abs(w / h - m.w / m.h) > 0.02) h = Math.max(0.5, tenth((w * m.h) / m.w));
    w = Math.min(400, w);
    h = Math.min(400, h);
  }
  /* Its new middle, from the side that stays. */
  const mid = turn({ x: px ? ax + (px * w) / 2 : 0, y: py ? ay + (py * h) / 2 : 0 }, rot);
  const c = clampC(m.x + mid.x, m.y + mid.y);
  return { ...m, x: tenth(c.x), y: tenth(c.y), w, h };
}

/**
 * A repeating picture's box filled with its art in tiles `tile` ft a side, lined up with the map's top left corner
 * (an unturned one; a turned one's tiles turn with it): one pattern, however many tiles.
 */
export function TileFill({
  m,
  map,
  src,
  opacity,
  className,
  growing,
}: {
  m: ImageShape & Pick<MapImage, 'spreads' | 'ragged' | 'source' | 'effect'> & { id: string; tile: number };
  /** The map, for one that stops at walls. */
  map?: GridMap;
  src: string;
  opacity?: number;
  className?: string;
  /** A spell just laid it: it spreads out from its middle. */
  growing?: boolean;
}) {
  const t = m.tile * PX;
  const id = `tile-${m.id.replace(/[^\w-]/g, '_')}`;
  const tiles = <path d={areaOutline(m, m.id)} fill={`url(#${id})`} transform={`translate(${m.x * PX} ${m.y * PX})${m.rot ? ` rotate(${m.rot})` : ''}`} />;
  const at = `translate(${m.x * PX} ${m.y * PX})`;
  const fill = (
    <>
      {growing ? (
        <g transform={at}>
          <g className="growth-spread">
            <g transform={`translate(${-m.x * PX} ${-m.y * PX})`}>{tiles}</g>
          </g>
        </g>
      ) : (
        tiles
      )}
      {isSleety(m) && !growing && (
        <g transform={at}>
          <Sleet id={m.id} r={(Math.min(m.w, m.h) * PX) / 2} />
        </g>
      )}
    </>
  );
  return (
    <g opacity={opacity} className={className} pointerEvents="none">
      <defs>
        {/* About the picture's middle, so shifted back to lie with the map's corner. */}
        <pattern id={id} patternUnits="userSpaceOnUse" x={-m.x * PX} y={-m.y * PX} width={t} height={t}>
          <image href={src} width={t} height={t} preserveAspectRatio="none" />
        </pattern>
      </defs>
      {m.spreads && map ? (
        <AreaClip map={map} m={m}>
          {fill}
        </AreaClip>
      ) : (
        fill
      )}
    </g>
  );
}

/** The picture drawn, turned about its middle; a token piece as a round token with its name under it; a repeating one in tiles. */
export function Picture({
  m,
  map,
  src,
  opacity,
  ghost,
  named,
  growing,
}: {
  m: MapImage;
  map?: GridMap;
  src: string;
  opacity?: number;
  ghost?: boolean;
  named?: boolean;
  growing?: boolean;
}) {
  if (isToken(m)) return <TokenPiece m={m} src={src} opacity={opacity ?? (ghost ? 0.55 : 1)} named={named} />;
  if (isCloud(m))
    return (
      <g opacity={opacity} className={m.hidden ? 'map-image hidden' : 'map-image'}>
        <CloudPatch m={m} map={map} growing={!!growing} />
      </g>
    );
  if (m.tile)
    return (
      <TileFill
        growing={growing}
        m={{ ...m, tile: m.tile }}
        map={map}
        src={src}
        opacity={opacity ?? (ghost ? 0.55 : 1)}
        className={m.hidden ? 'map-image hidden' : 'map-image'}
      />
    );
  return (
    <image
      href={src}
      x={(m.x - m.w / 2) * PX}
      y={(m.y - m.h / 2) * PX}
      width={m.w * PX}
      height={m.h * PX}
      preserveAspectRatio="none"
      transform={m.rot ? `rotate(${m.rot} ${m.x * PX} ${m.y * PX})` : undefined}
      opacity={opacity ?? (ghost ? 0.55 : 1)}
      className={m.hidden ? 'map-image hidden' : 'map-image'}
      pointerEvents="none"
    />
  );
}

/** A token piece: its art fitted in a disc with a rim, cut to the circle, and its name under it like a creature's (a small one's only when picked, but a sign's always); a lit one glows. */
function TokenPiece({ m, src, opacity, named }: { m: MapImage; src: string; opacity: number; named?: boolean }) {
  const cx = m.x * PX;
  const cy = m.y * PX;
  const r = (m.w / 2) * PX - 2;
  const clip = `piece-${m.id.replace(/[^\w-]/g, '_')}`;
  return (
    <g opacity={opacity} className={m.hidden ? 'map-piece hidden' : 'map-piece'} pointerEvents="none">
      <clipPath id={clip}>
        <circle cx={cx} cy={cy} r={r} />
      </clipPath>
      {m.light?.lit && <circle cx={cx} cy={cy} r={Math.max(r * 2.2, 18)} className="piece-glow" />}
      <circle cx={cx} cy={cy} r={r} className="piece-disc" />
      <image href={src} x={cx - r} y={cy - r} width={2 * r} height={2 * r} clipPath={`url(#${clip})`} preserveAspectRatio="xMidYMid meet" />
      <circle cx={cx} cy={cy} r={r} className="piece-rim" />
      {m.name && (m.w >= 5 || named || m.sign) && (
        <text className="token-name" x={cx} y={cy + r + 10}>
          {m.name}
        </text>
      )}
    </g>
  );
}

/** One layer of pictures as a sheet over the whole map. `faded`: overhead pictures a creature stands under, seen through. */
export function ImageLayer({
  images,
  map,
  spreading,
  src,
  w,
  h,
  className,
  faded,
  outlined,
  picked,
}: {
  images: MapImage[];
  /** The map, for ground that stops at walls. */
  map?: GridMap;
  /** Whether ground a spell laid is spreading out, just cast. */
  spreading?(id: string): boolean;
  src(art: string): string;
  w: number;
  h: number;
  className: string;
  faded?: Set<string>;
  /** Ids of those gathered in a group with tokens: a dashed frame round each. */
  outlined?: readonly string[];
  /** The one the GM picked: a small piece shows its name then. */
  picked?: string | null;
}) {
  if (!images.length) return null;
  const opacityOf = (m: MapImage) => (faded?.has(m.id) ? 0.3 : m.hidden ? 0.6 : 1);
  /* In their order: drifting clouds on sheets of their own, the runs of pictures between them on one sheet each. */
  const runs: { key: string; cloud?: MapImage; pictures: MapImage[] }[] = [{ key: 'sheet', pictures: [] }];
  for (const m of images)
    if (drifts(m) && !spreading?.(m.id)) runs.push({ key: m.id, cloud: m, pictures: [] });
    else if (runs[runs.length - 1]!.cloud) runs.push({ key: `after-${runs[runs.length - 1]!.key}`, pictures: [m] });
    else runs[runs.length - 1]!.pictures.push(m);
  const sheet = (pictures: MapImage[]) =>
    pictures.map((m) => (
      <Picture
        key={m.id}
        m={m}
        map={map}
        growing={spreading?.(m.id)}
        src={src(m.art)}
        opacity={opacityOf(m)}
        named={m.id === picked || !!outlined?.includes(m.id)}
      />
    ));
  const rings = (
    <>
      {outlined?.length
        ? images
            .filter((m) => outlined.includes(m.id))
            .map((m) =>
              isToken(m) ? (
                <circle
                  key={`ring-${m.id}`}
                  className="group-ring"
                  cx={m.x * PX}
                  cy={m.y * PX}
                  r={(m.w / 2) * PX + 1}
                  fill="none"
                  stroke="#7fd3ff"
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                  pointerEvents="none"
                />
              ) : (
                <rect
                  key={`ring-${m.id}`}
                  className="group-ring"
                  x={(m.x - m.w / 2) * PX}
                  y={(m.y - m.h / 2) * PX}
                  width={m.w * PX}
                  height={m.h * PX}
                  transform={m.rot ? `rotate(${m.rot} ${m.x * PX} ${m.y * PX})` : undefined}
                  fill="none"
                  stroke="#7fd3ff"
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                  pointerEvents="none"
                />
              ),
            )
        : null}
    </>
  );
  return (
    <>
      {runs.map((r) =>
        r.cloud ? (
          <DriftingCloud key={r.key} m={r.cloud} map={map} opacity={opacityOf(r.cloud)} />
        ) : r.pictures.length ? (
          <svg key={r.key} className={className} width={w} height={h} aria-hidden="true">
            {sheet(r.pictures)}
          </svg>
        ) : null,
      )}
      {!!outlined?.length && (
        <svg className={className} width={w} height={h} aria-hidden="true">
          {rings}
        </svg>
      )}
    </>
  );
}

/**
 * The picked picture's frame and handles, for the GM: corners size it (a repeating one's sides too), the knob above turns it, and (with
 * `props`) a ⚙ by its top right corner opens its properties. `scale`: screen pixels a board pixel.
 */
export function ImageHandles({ m, w, h, scale, props }: { m: MapImage; w: number; h: number; scale: number; props?: boolean }) {
  const k = 1 / Math.max(0.05, scale);
  const r = 5 * k;
  const cx = m.x * PX;
  const cy = m.y * PX;
  const hw = (m.w * PX) / 2;
  const hh = (m.h * PX) / 2;
  const knob = 22 * k;
  /* The ⚙, just off a corner: it stays upright as the picture turns. */
  const gear = (gx: number, gy: number) =>
    props && (
      <g className="image-props" data-handle="props" transform={`translate(${gx} ${gy})`} style={{ cursor: 'pointer' }}>
        <title>Properties (or double-click the picture, or press Enter)</title>
        <circle r={9 * k} strokeWidth={1.2 * k} />
        <text fontSize={12 * k} dy={4.2 * k}>
          ⚙
        </text>
      </g>
    );
  if (isToken(m))
    /* A token piece is moved, or sized from a grip on its rim; it never turns. */
    return (
      <svg className="image-handles" width={w} height={h}>
        <circle cx={cx} cy={cy} r={hw + 2 * k} className="image-frame" strokeWidth={1.5 * k} strokeDasharray={`${6 * k} ${4 * k}`} data-handle="move" />
        {(
          [
            ['n', 0, -1],
            ['e', 1, 0],
            ['s', 0, 1],
            ['w', -1, 0],
          ] as const
        ).map(([hd, dx, dy]) => (
          <rect
            key={hd}
            x={cx + dx * (hw + 2 * k) - r}
            y={cy + dy * (hw + 2 * k) - r}
            width={2 * r}
            height={2 * r}
            className={`image-grip grip-${hd}`}
            strokeWidth={1.2 * k}
            data-handle={hd}
            style={{ cursor: dx ? 'ew-resize' : 'ns-resize' }}
          >
            <title>Drag to size it: a quarter square up to six squares</title>
          </rect>
        ))}
        {gear(cx + (hw + 2 * k) * 0.8 + 12 * k, cy - (hw + 2 * k) * 0.8 - 12 * k)}
      </svg>
    );
  const all: [Exclude<ImageHandle, 'move' | 'rot'>, number, number][] = [
    ['nw', -hw, -hh],
    ['n', 0, -hh],
    ['ne', hw, -hh],
    ['e', hw, 0],
    ['se', hw, hh],
    ['s', 0, hh],
    ['sw', -hw, hh],
    ['w', -hw, 0],
  ];
  /* Only a repeating one has sides to pull: any other is never stretched. */
  const pts = m.tile ? all : all.filter(([hd]) => hd.length === 2);
  return (
    <svg className="image-handles" width={w} height={h}>
      <g transform={`rotate(${m.rot ?? 0} ${cx} ${cy})`}>
        <rect
          x={cx - hw}
          y={cy - hh}
          width={2 * hw}
          height={2 * hh}
          className="image-frame"
          strokeWidth={1.5 * k}
          strokeDasharray={`${6 * k} ${4 * k}`}
          data-handle="move"
        />
        <line x1={cx} y1={cy - hh} x2={cx} y2={cy - hh - knob} className="image-stalk" strokeWidth={1.5 * k} />
        <circle cx={cx} cy={cy - hh - knob} r={r * 1.2} className="image-knob" strokeWidth={1.5 * k} data-handle="rot">
          <title>Drag to turn (Shift: freely)</title>
        </circle>
        {pts.map(([hd, dx, dy]) => (
          <rect
            key={hd}
            x={cx + dx - r}
            y={cy + dy - r}
            width={2 * r}
            height={2 * r}
            className={`image-grip grip-${hd}`}
            strokeWidth={1.2 * k}
            data-handle={hd}
            style={{ cursor: gripCursor(hd, m.rot ?? 0) }}
          >
            <title>{m.tile ? 'Drag to cover more or less (Shift: by the foot)' : 'Drag to size it (Shift: freely)'}</title>
          </rect>
        ))}
      </g>
      {(() => {
        /* Off the top right corner of the box round it as it is turned, so it is always up and to the right. */
        const t = ((m.rot ?? 0) * Math.PI) / 180;
        const [ex, ey] = [hw * Math.abs(Math.cos(t)) + hh * Math.abs(Math.sin(t)), hw * Math.abs(Math.sin(t)) + hh * Math.abs(Math.cos(t))];
        return gear(cx + ex + 12 * k, cy - ey - 12 * k);
      })()}
    </svg>
  );
}

/** The resize cursor nearest the handle's direction once the picture is turned. */
function gripCursor(hd: Exclude<ImageHandle, 'move' | 'rot'>, rot: number) {
  const [px, py] = PULL[hd];
  const deg = ((((Math.atan2(py, px) * 180) / Math.PI + rot) % 180) + 180) % 180;
  const step = Math.round(deg / 45) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][step];
}

/** Overhead pictures a creature stands under: the creature is seen through them. */
export function underCover(images: MapImage[], spots: { x: number; y: number }[]): Set<string> {
  const out = new Set<string>();
  for (const m of images) if (m.layer === 'over' && !isToken(m) && !isCloud(m) && spots.some((p) => onImage(m, p))) out.add(m.id);
  return out;
}

/** A picture's starting size for an image of w × h pixels: its long side 10 ft, whole feet. */
export function startSize(pw: number, ph: number): { w: number; h: number } {
  if (!(pw > 0 && ph > 0)) return { w: 5, h: 5 };
  const k = 10 / Math.max(pw, ph);
  return { w: Math.max(1, Math.round(pw * k)), h: Math.max(1, Math.round(ph * k)) };
}
