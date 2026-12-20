/*
 * Dice rolling on the map: each throw the server just made, its dice
 * tumbling in together and landing scattered on the faces they rolled;
 * the log says what they were for and came to. A d6 is a cube; the others are
 * their shapes, spinning, their numbers flickering until they land. A
 * click on a throw puts it away.
 */

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import type { ShownDie, Throw } from './dice';

/** How long dice tumble, and how long a throw stays once landed. */
export const ROLL_MS = 900;
export const LINGER_MS = 3600;
/** A player's natural 20: its rise to the middle of the view (400 ms in all). */
export const HERO_MS = 500;
/** How long a throw stays once landed: one with a natural 20 risen goes a little sooner, the die hanging there about 2.5 s. */
export const stayMs = (hero: boolean) => (hero ? 3100 : LINGER_MS);

/** The natural 20 the viewer rolled in a throw, if any (a d20 kept, not dropped): the die that rises, on their screen alone. */
export function heroOf(t: Throw & { mine?: boolean }): number {
  return t.by === null || !t.mine ? -1 : t.dice.slice(0, MAX_DICE).findIndex((d) => d.sides === 20 && !d.dropped && d.value === 20);
}

export interface Shown extends Throw {
  /** Ms after it appears that its dice start to roll. */
  delay: number;
  /** Where it lands, in percent of the visible board's width and height: halfway in from its thrower's seat to the middle. */
  x: number;
  y: number;
  /** The way out to the thrower's seat (a unit vector): the dice fly in from there. */
  nx: number;
  ny: number;
  /** Who threw, as the table knows them (a player's name, "You", "GM"): shown at the seat for a moment. */
  who?: string;
  /** Thrown by the viewer: a natural 20 in it rises (for them alone). */
  mine?: boolean;
  /** The seat itself, on the visible board's edge, in percent. */
  sx: number;
  sy: number;
}

/** Where on the visible board's edge a thrower sits, in percent, and the way out (a unit vector) and along the edge. */
export interface Seat {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/*
 * Seats round the table, like people standing round it: the viewer at the
 * foot (bottom), the GM at the head (top), and everyone else, however many,
 * taking turns left side and right side, spaced evenly from foot to head
 * (so two face each other across it). The other players come first, then the
 * characters a bot or the GM plays for no one at the table, each in a fixed
 * order. A seat is where its ray from the middle meets the visible board's
 * edge.
 */
function seatAt(angle: number): Seat {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: 50 + (50 * dx) / m, y: 50 + (50 * dy) / m, nx: dx, ny: dy };
}
const FOOT = Math.PI / 2;

/**
 * Where each sits round the table, as an angle from its middle (down is
 * the viewer's own seat, the foot; up the GM's, the head): players by
 * account, then the characters no player at the table plays, by creature,
 * taking the sides in turn, spaced evenly along each.
 */
export function seatAngles(players: string[], me: string, unplayed: string[] = []): { id: string; angle: number }[] {
  const byId = (a: string, b: string) => Number(a) - Number(b) || a.localeCompare(b);
  const others = [...players.filter((p) => p !== me).sort(byId), ...[...unplayed].sort(byId)];
  const n = others.length;
  return [
    { id: me, angle: FOOT },
    ...others.map((id, i) => {
      const left = i % 2 === 0;
      const k = left ? Math.ceil(n / 2) : Math.floor(n / 2);
      const turn = ((Math.floor(i / 2) + 1) / (k + 1)) * Math.PI;
      return { id, angle: left ? FOOT + turn : FOOT - turn };
    }),
  ];
}
export const HEAD = -FOOT;

/** Seats at the table for the viewer (`me`): players by account, and the characters no player at the table plays (`unplayed`), by creature. */
export function seatsFor(players: string[], me: string, unplayed: string[] = []): (t: { by: string | null; from: string | null }) => Seat {
  const angle = new Map(seatAngles(players, me, unplayed).map((s) => [s.id, s.angle]));
  return (t) => {
    /* The GM's: monsters and the GM's own rolls. */
    if (t.by === null) return seatAt(HEAD);
    const a = angle.get(t.by) ?? (t.from ? angle.get(t.from) : undefined);
    return seatAt(a ?? HEAD);
  };
}

/** Where on the board a throw lies, in board pixels, and how much its dice are scaled so they look the same size at any zoom. */
export interface Lying {
  x: number;
  y: number;
  scale: number;
  /** The thrower's seat, just in from the edge (board pixels): where the caption shows. */
  edge: { x: number; y: number };
  /** The middle of the view as the throw came (board pixels): where a natural 20 rises to. */
  mid: { x: number; y: number };
}

/** The throws of one batch, all rolled at once, each landing halfway in from its thrower's seat; several from one seat side by side. */
export function placeThrows(throws: Throw[], seatOf: (t: Throw) => Seat): Shown[] {
  const seats = throws.map(seatOf);
  const key = (s: Seat) => `${s.x},${s.y}`;
  const count = new Map<string, number>();
  for (const s of seats) count.set(key(s), (count.get(key(s)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return throws.map((t, n) => {
    const seat = seats[n]!;
    const i = seen.get(key(seat)) ?? 0;
    seen.set(key(seat), i + 1);
    /* Side by side across the seat's ray, about the point halfway in from the seat to the middle (a little nearer or further). */
    const along = (i - ((count.get(key(seat)) ?? 1) - 1) / 2) * 16 + rnd(-3, 3);
    const inward = 0.5 + rnd(-0.06, 0.06);
    const cx = seat.x + (50 - seat.x) * inward;
    const cy = seat.y + (50 - seat.y) * inward;
    const clamp = (v: number) => Math.min(100, Math.max(0, v));
    return { ...t, delay: 0, x: clamp(cx - seat.ny * along), y: clamp(cy + seat.nx * along), nx: seat.nx, ny: seat.ny, sx: seat.x, sy: seat.y };
  });
}

/* Where each face of a d6 sits, and the turn that brings it face up (to the viewer). */
const FACES: { v: number; place: string; turn: [number, number] }[] = [
  { v: 1, place: '', turn: [0, 0] },
  { v: 6, place: 'rotateY(180deg)', turn: [0, 180] },
  { v: 3, place: 'rotateY(90deg)', turn: [0, -90] },
  { v: 4, place: 'rotateY(-90deg)', turn: [0, 90] },
  { v: 5, place: 'rotateX(90deg)', turn: [-90, 0] },
  { v: 2, place: 'rotateX(-90deg)', turn: [90, 0] },
];
const PIPS: Record<number, number[]> = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

/* Outlines on a 40x40 box, with a facet or two drawn inside. */
const SHAPES: Record<number, { outline: string; facets?: string; ty: number }> = {
  4: { outline: '20,3 37,34 3,34', ty: 27 },
  8: { outline: '20,2 37,20 20,38 3,20', facets: 'M3,20 L37,20', ty: 25 },
  10: { outline: '20,2 37,16 34,27 20,38 6,27 3,16', facets: 'M3,16 L20,23 L37,16 M20,23 L20,38', ty: 19 },
  12: { outline: '20,2 37,14 31,36 9,36 3,14', facets: 'M20,9 L31,17 L27,29 L13,29 L9,17 Z', ty: 25 },
  20: { outline: '20,2 36,11 36,29 20,38 4,29 4,11', facets: 'M20,9 L32,30 L8,30 Z M20,2 L20,9 M4,11 L8,30 M36,11 L32,30', ty: 25 },
};
const shapeFor = (sides: number) => SHAPES[sides] ?? SHAPES[sides === 100 ? 10 : 20]!;

/* A still die of its kind, marked with its name (d6, d8, …): a d6 a square, the others their outlines as thrown. */
export function DieGlyph({ sides }: { sides: number }) {
  const s = sides === 6 ? { outline: '5,5 35,5 35,35 5,35', ty: 24 } : shapeFor(sides);
  return (
    <svg className={`die-glyph d${sides}`} viewBox="0 0 40 40" aria-hidden="true">
      <polygon points={s.outline} className="poly-body" />
      <text x="20" y={s.ty}>
        d{sides}
      </text>
    </svg>
  );
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const spin = () => 360 * Math.round(rnd(1, 3)) * (Math.random() < 0.5 ? -1 : 1);

/* The die's flight: in from the thrower's side, two bounces, a short slide (the same for every kind). */
function throwIn(el: HTMLElement, delay: number, from: { nx: number; ny: number }) {
  const out = rnd(80, 110);
  const across = rnd(-30, 30);
  const dx = from.nx * out - from.ny * across;
  const dy = from.ny * out + from.nx * across;
  return el.animate(
    [
      { offset: 0, transform: `translate(${dx}px, ${dy - 14}px) scale(1.35)`, opacity: 0 },
      { offset: 0.12, opacity: 1 },
      { offset: 0.45, transform: `translate(${dx * 0.25}px, ${dy * 0.25}px) scale(1)` },
      { offset: 0.62, transform: `translate(${dx * 0.12}px, ${dy * 0.12 - 6}px) scale(1.12)` },
      { offset: 0.8, transform: `translate(${dx * 0.04}px, ${dy * 0.04}px) scale(1)` },
      { offset: 1, transform: 'translate(0, 0) scale(1)', opacity: 1 },
    ],
    { duration: ROLL_MS, delay, fill: 'both', easing: 'linear' },
  );
}

function Cube({ value, delay, from }: { value: number; delay: number; from: Shown }) {
  const fly = useRef<HTMLDivElement>(null);
  const cube = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = FACES.find((x) => x.v === value) ?? FACES[0]!;
    const z = rnd(-20, 20);
    const end = `rotateZ(${z}deg) rotateX(${f.turn[0]}deg) rotateY(${f.turn[1]}deg)`;
    const start = `rotateZ(${z + rnd(-180, 180)}deg) rotateX(${f.turn[0] + spin()}deg) rotateY(${f.turn[1] + spin()}deg)`;
    const a = throwIn(fly.current!, delay, from);
    const b = cube.current!.animate([{ transform: start }, { transform: end }], {
      duration: ROLL_MS,
      delay,
      fill: 'both',
      easing: 'cubic-bezier(0.15, 0.6, 0.25, 1)',
    });
    return () => {
      a.cancel();
      b.cancel();
    };
  }, [value, delay]); /* eslint-disable-line react-hooks/exhaustive-deps */
  return (
    <div className="die-fly" ref={fly}>
      <div className="d6-cube" ref={cube}>
        {FACES.map((f) => (
          <div key={f.v} className={`d6-face${f.v === 1 ? ' one' : ''}`} style={{ transform: `${f.place} translateZ(var(--half))` }}>
            {Array.from({ length: 9 }, (_, i) => (
              <i key={i} className={PIPS[f.v]!.includes(i) ? 'on' : undefined} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Poly({ sides, value, delay, from, hero }: { sides: number; value: number; delay: number; from: Shown; hero?: boolean }) {
  const fly = useRef<HTMLDivElement>(null);
  const body = useRef<SVGSVGElement>(null);
  const num = useRef<SVGTextElement>(null);
  useEffect(() => {
    const a = throwIn(fly.current!, delay, from);
    const rest = rnd(-12, 12);
    const b = body.current!.animate([{ transform: `rotate(${spin() + rnd(-40, 40)}deg)` }, { transform: `rotate(${rest}deg)` }], {
      duration: ROLL_MS,
      delay,
      fill: 'both',
      easing: 'cubic-bezier(0.15, 0.6, 0.25, 1)',
    });
    /* Risen (a natural 20): it turns level as it lifts, the 20 square to the eye. */
    const c = hero
      ? body.current!.animate([{ transform: `rotate(${rest}deg)` }, { transform: 'rotate(0deg)' }], {
          duration: 400,
          delay: delay + ROLL_MS + 150,
          fill: 'forwards',
          easing: 'ease-out',
        })
      : null;
    /* The number flickers while it tumbles, slower as it slows, then shows the roll. */
    const show = (v: number) => num.current && (num.current.textContent = String(v));
    const timers: number[] = [];
    const land = delay + ROLL_MS * 0.8;
    for (let gap = 45, t = delay + gap; t < land; gap *= 1.18, t += gap) timers.push(window.setTimeout(() => show(1 + Math.floor(Math.random() * sides)), t));
    timers.push(window.setTimeout(() => show(value), land));
    return () => {
      a.cancel();
      b.cancel();
      c?.cancel();
      timers.forEach(clearTimeout);
    };
  }, [sides, value, delay, hero]); /* eslint-disable-line react-hooks/exhaustive-deps */
  const s = shapeFor(sides);
  return (
    <div className="die-fly" ref={fly}>
      <svg className="poly" viewBox="0 0 40 40" ref={body}>
        <polygon points={s.outline} className="poly-body" />
        {s.facets && <path d={s.facets} className="poly-facet" />}
        <text x="20" y={s.ty} ref={num} className={value >= 10 || sides >= 10 ? 'two' : undefined}>
          {value}
        </text>
      </svg>
    </div>
  );
}

/*
 * A player's natural 20, once landed: it lifts off the table and glides to
 * the middle of the view, twice its size, raised on its shadow, and holds
 * there till the throw goes.
 */
function useHero(el: RefObject<HTMLSpanElement | null>, hero: { dx: number; dy: number } | undefined, landAt: number) {
  useEffect(() => {
    if (!hero || !el.current) return;
    const up = `translate(${hero.dx}px, ${hero.dy}px) scale(2)`;
    const raised = 'drop-shadow(0 22px 12px rgba(0, 0, 0, 0.5)) drop-shadow(0 0 14px rgba(255, 207, 106, 0.9))';
    const a = el.current.animate(
      [
        { offset: 0, transform: 'none', filter: 'drop-shadow(0 5px 4px rgba(0, 0, 0, 0.45))' },
        { offset: 150 / HERO_MS, transform: `translate(0, -10px) scale(1.25)` },
        { offset: 400 / HERO_MS, transform: up, filter: raised },
        { offset: 1, transform: up, filter: raised },
      ],
      { duration: HERO_MS, delay: landAt + 150, fill: 'forwards', easing: 'ease-out' },
    );
    return () => a.cancel();
  }, [hero?.dx, hero?.dy, landAt]); /* eslint-disable-line react-hooks/exhaustive-deps */
}

function Die({ die, delay, at, from, hero }: { die: ShownDie; delay: number; at: { x: number; y: number }; from: Shown; hero?: { dx: number; dy: number } }) {
  const mark = die.sides === 20 && !die.dropped ? (die.value === 20 ? ' nat20' : die.value === 1 ? ' nat1' : '') : '';
  const el = useRef<HTMLSpanElement>(null);
  useHero(el, hero, delay + ROLL_MS);
  return (
    <span
      ref={el}
      className={`die d${die.sides}${die.dropped ? ' dropped' : ''}${mark}${hero ? ' hero' : ''}`}
      title={`d${die.sides}: ${die.value}`}
      style={{ left: `${at.x}px`, top: `${at.y}px` }}
    >
      {/* Risen, it shines: a still sunburst behind it, kindled as it lifts. */}
      {hero && <i className="hero-fire" aria-hidden="true" style={{ animationDelay: `${delay + ROLL_MS + 250}ms` }} />}
      {die.sides === 6 ? (
        <Cube value={die.value} delay={delay} from={from} />
      ) : (
        <Poly sides={die.sides} value={die.value} delay={delay} from={from} hero={!!hero} />
      )}
    </span>
  );
}

/** At most this many dice in one throw are drawn; the log has them all. */
const MAX_DICE = 12;

/* Where each die of a throw comes to rest round its spot: a loose spiral, a little off true. */
function scatter(n: number): { x: number; y: number }[] {
  const turn = 2.4;
  const start = rnd(0, 2 * Math.PI);
  return Array.from({ length: n }, (_, i) => {
    const r = n === 1 ? 0 : 20 + 15 * Math.sqrt(i) + rnd(-5, 5);
    const a = start + i * turn + rnd(-0.3, 0.3);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.75 };
  });
}

/* The dice of a throw as an expression: "1d20", "2d6 + 1d8". */
function exprOf(dice: ShownDie[]): string {
  const n = new Map<number, number>();
  for (const d of dice) n.set(d.sides, (n.get(d.sides) ?? 0) + 1);
  return [...n].map(([sides, k]) => `${k}d${sides === 100 ? '%' : sides}`).join(' + ');
}

function Throwing({ t, at, dismiss }: { t: Shown; at: Lying; dismiss: (id: number) => void }) {
  const dice = t.dice.slice(0, MAX_DICE);
  const spots = useMemo(() => scatter(dice.length), [t.id]); /* eslint-disable-line react-hooks/exhaustive-deps */
  const jitter = useMemo(() => dice.map(() => rnd(0, 120)), [t.id]); /* eslint-disable-line react-hooks/exhaustive-deps */
  /* A player's natural 20: from its spot to the middle of the view, in the throw's own (scaled) units. */
  const heroAt = heroOf(t);
  const hero = heroAt >= 0 ? { dx: (at.mid.x - at.x) / at.scale - spots[heroAt]!.x, dy: (at.mid.y - at.y) / at.scale - spots[heroAt]!.y } : undefined;
  return (
    <>
      {/* Who threw, and what for, at their seat on the edge: a moment, then gone. */}
      <div
        className="dice-caption"
        style={{
          left: `${at.edge.x}px`,
          top: `${at.edge.y}px`,
          /* Held against its own edge: on a side, it reaches in from that side. */
          transform: `translate(${t.nx > 0.5 ? '-100%' : t.nx < -0.5 ? '0' : '-50%'}, -50%) scale(${at.scale})`,
          transformOrigin: t.nx > 0.5 ? 'right center' : t.nx < -0.5 ? 'left center' : 'center',
          animationDelay: `${t.delay}ms`,
        }}
      >
        {t.who && <b>{t.who}</b>}
        {!t.plain && <span>{t.who && t.label.startsWith(t.who) ? t.label.slice(t.who.length).replace(/^:?\s+/, '') : t.label}</span>}
        {!t.plain && dice.length > 0 && <i>{exprOf(t.dice)}</i>}
      </div>
      <div
        className={`dice-throw ${t.tone}`}
        style={{
          left: `${at.x}px`,
          top: `${at.y}px`,
          transform: `scale(${at.scale})`,
          ['--land' as string]: `${t.delay + ROLL_MS}ms`,
          ['--life' as string]: `${t.delay + ROLL_MS + stayMs(heroAt >= 0)}ms`,
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          dismiss(t.id);
        }}
        title="Click to put away"
      >
        {dice.map((d, i) => (
          <Die key={i} die={d} delay={t.delay + jitter[i]!} at={spots[i]!} from={t} {...(i === heroAt && hero ? { hero } : {})} />
        ))}
      </div>
    </>
  );
}

/** The throws lying on the board (drawn by it, under the spell effects). */
export function DiceTray({ shown, place, dismiss }: { shown: Shown[]; place: (t: Shown) => Lying; dismiss: (id: number) => void }) {
  if (!shown.length) return null;
  return (
    <div className="dice-tray" aria-live="polite">
      {shown.map((t) => (
        <Throwing key={t.id} t={t} at={place(t)} dismiss={dismiss} />
      ))}
    </div>
  );
}
