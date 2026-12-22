/*
 * Pictures placed on the map (SceneState.images): drawn on the floor under
 * the creatures, or overhead above them; and, for the GM arranging them,
 * the frame and handles of the one picked, and the arithmetic of dragging
 * them: moving, sizing from a corner or a side, and turning.
 */

import { carries, rideTo, tokenAt, tokenSide, turnBy, type MapImage, type Pose } from '@graywatch/engine';

/** Board pixels a foot (Board's PX). */
const PX = 10;

export type ImageHandle = 'move' | 'rot' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';
export type ImageShape = Pick<MapImage, 'x' | 'y' | 'w' | 'h' | 'rot' | 'look'>;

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

/** Whether a point (feet) falls on the picture. */
export function onImage(m: ImageShape, p: { x: number; y: number }, slack = 0) {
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
 * is sized, and it turns in steps of 5 degrees. A corner keeps the
 * picture's shape unless `stretch` (Alt).
 */
export function dragImage(
  m: ImageShape,
  handle: ImageHandle,
  from: { x: number; y: number },
  to: { x: number; y: number },
  opt: { free: boolean; stretch: boolean; maxX: number; maxY: number },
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
    if (!opt.free) {
      /* Its left and top edges (as if unturned) on whole feet. */
      x = Math.round(x - m.w / 2) + m.w / 2;
      y = Math.round(y - m.h / 2) + m.h / 2;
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
  const side = (v: number) => {
    const s = Math.max(0.5, opt.free ? tenth(v) : Math.round(v));
    return Math.min(400, s);
  };
  let w = px ? side((q.x - ax) * px) : m.w;
  let h = py ? side((q.y - ay) * py) : m.h;
  if (px && py && !opt.stretch) {
    /* A corner keeps the shape: the larger pull of the two sets the size. */
    const k = Math.max(((q.x - ax) * px) / m.w, ((q.y - ay) * py) / m.h);
    const s = Math.max(0.5 / Math.min(m.w, m.h), k);
    w = opt.free ? tenth(m.w * s) : Math.max(1, Math.round(m.w * s));
    h = opt.free ? tenth(m.h * s) : Math.max(1, Math.round(m.h * s));
    if (!opt.free && Math.abs(w / h - m.w / m.h) > 0.02) h = Math.max(0.5, tenth((w * m.h) / m.w));
  }
  /* Its new middle, from the side that stays. */
  const mid = turn({ x: px ? ax + (px * w) / 2 : 0, y: py ? ay + (py * h) / 2 : 0 }, rot);
  const c = clampC(m.x + mid.x, m.y + mid.y);
  return { ...m, x: tenth(c.x), y: tenth(c.y), w, h };
}

/** The picture drawn, turned about its middle; a token piece as a round token with its name under it. */
function Picture({ m, src, opacity, ghost, named }: { m: MapImage; src: string; opacity?: number; ghost?: boolean; named?: boolean }) {
  if (isToken(m)) return <TokenPiece m={m} src={src} opacity={opacity ?? (ghost ? 0.55 : 1)} named={named} />;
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
  src,
  w,
  h,
  className,
  faded,
  outlined,
  picked,
}: {
  images: MapImage[];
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
  return (
    <svg className={className} width={w} height={h} aria-hidden="true">
      {images.map((m) => (
        <Picture
          key={m.id}
          m={m}
          src={src(m.art)}
          opacity={faded?.has(m.id) ? 0.3 : m.hidden ? 0.6 : 1}
          named={m.id === picked || !!outlined?.includes(m.id)}
        />
      ))}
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
    </svg>
  );
}

/**
 * The picked picture's frame and handles, for the GM: corners and sides size it, the knob above turns it, and (with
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
  const pts: [Exclude<ImageHandle, 'move' | 'rot'>, number, number][] = [
    ['nw', -hw, -hh],
    ['n', 0, -hh],
    ['ne', hw, -hh],
    ['e', hw, 0],
    ['se', hw, hh],
    ['s', 0, hh],
    ['sw', -hw, hh],
    ['w', -hw, 0],
  ];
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
            <title>{hd.length === 2 ? 'Drag to size it (Alt: stretch it)' : 'Drag to stretch it'}</title>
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
  for (const m of images) if (m.layer === 'over' && !isToken(m) && spots.some((p) => onImage(m, p))) out.add(m.id);
  return out;
}

/** A picture's starting size for an image of w × h pixels: its long side 10 ft, whole feet. */
export function startSize(pw: number, ph: number): { w: number; h: number } {
  if (!(pw > 0 && ph > 0)) return { w: 5, h: 5 };
  const k = 10 / Math.max(pw, ph);
  return { w: Math.max(1, Math.round(pw * k)), h: Math.max(1, Math.round(ph * k)) };
}
