/*
 * Dice rolling on the map: each throw the server just made, its dice
 * tumbling in together and landing scattered on the faces they rolled;
 * the log says what they were for and came to. A d6 is a cube; the others are
 * their shapes, spinning, their numbers flickering until they land. A
 * click on a throw puts it away.
 */

import { useEffect, useMemo, useRef } from 'react';
import type { ShownDie, Throw } from './dice';

/** How long dice tumble, and how long a throw stays once landed. */
export const ROLL_MS = 900;
export const LINGER_MS = 2600;

export interface Shown extends Throw {
  /** Ms after it appears that its dice start to roll. */
  delay: number;
  /** Where it lands, in percent of the visible board's width and height: by its thrower's seat, the board keeping it clear of the edge. */
  x: number;
  y: number;
  /** The way out to the thrower's seat (a unit vector): the dice fly in from there. */
  nx: number;
  ny: number;
}

/** Where on the visible board's edge a thrower sits, in percent, and the way out (a unit vector) and along the edge. */
export interface Seat {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/*
 * Seats round the table as the points of an eight-pointed star: the viewer at
 * the foot (bottom), the GM at the head (top), and round the six points
 * between them the other players, spread evenly, and the characters a bot or
 * the GM plays for no one at the table, each at a point of its own, the same
 * one every time. A point is where its ray from the middle meets the visible
 * board's edge.
 */
const POINTS = 8;
const HEAD = POINTS / 2;
function seatAtPoint(k: number): Seat {
  const a = Math.PI / 2 + (k * 2 * Math.PI) / POINTS;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: 50 + (50 * dx) / m, y: 50 + (50 * dy) / m, nx: dx, ny: dy };
}
/* The six points beside the foot and the head, round the table in order. */
const SIDES = [1, 2, 3, 5, 6, 7];
const hashOf = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

/**
 * Seats at the table for the viewer (`me`): players by account, and the
 * characters no player at the table plays (`unplayed`: a bot's, the GM's), by
 * creature, together spread evenly round the sides in a fixed order.
 */
export function seatsFor(players: string[], me: string, unplayed: string[] = []): (t: { by: string | null; from: string | null }) => Seat {
  const byId = (a: string, b: string) => Number(a) - Number(b) || a.localeCompare(b);
  const others = [...players.filter((p) => p !== me).sort(byId), ...[...unplayed].sort(byId)];
  return (t) => {
    if (t.by === me) return seatAtPoint(0);
    /* The GM's: monsters and the GM's own rolls. */
    if (t.by === null) return seatAtPoint(HEAD);
    const i = others.includes(t.by) ? others.indexOf(t.by) : t.from ? others.indexOf(t.from) : -1;
    if (i >= 0) return seatAtPoint(SIDES[Math.floor(((i + 0.5) * SIDES.length) / others.length) % SIDES.length]!);
    return seatAtPoint(SIDES[hashOf(t.from ?? t.by) % SIDES.length]!);
  };
}

/** Where on the board a throw lies, in board pixels, and how much its dice are scaled so they look the same size at any zoom. */
export interface Lying {
  x: number;
  y: number;
  scale: number;
}

/** The throws of one batch, all rolled at once, each landing by its thrower's seat; several from one seat side by side. */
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
    /* Side by side across the seat's ray, about its point. */
    const along = (i - ((count.get(key(seat)) ?? 1) - 1) / 2) * 16 + rnd(-3, 3);
    const clamp = (v: number) => Math.min(100, Math.max(0, v));
    return { ...t, delay: 0, x: clamp(seat.x - seat.ny * along), y: clamp(seat.y + seat.nx * along), nx: seat.nx, ny: seat.ny };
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

function Poly({ sides, value, delay, from }: { sides: number; value: number; delay: number; from: Shown }) {
  const fly = useRef<HTMLDivElement>(null);
  const body = useRef<SVGSVGElement>(null);
  const num = useRef<SVGTextElement>(null);
  useEffect(() => {
    const a = throwIn(fly.current!, delay, from);
    const b = body.current!.animate([{ transform: `rotate(${spin() + rnd(-40, 40)}deg)` }, { transform: `rotate(${rnd(-12, 12)}deg)` }], {
      duration: ROLL_MS,
      delay,
      fill: 'both',
      easing: 'cubic-bezier(0.15, 0.6, 0.25, 1)',
    });
    /* The number flickers while it tumbles, slower as it slows, then shows the roll. */
    const show = (v: number) => num.current && (num.current.textContent = String(v));
    const timers: number[] = [];
    const land = delay + ROLL_MS * 0.8;
    for (let gap = 45, t = delay + gap; t < land; gap *= 1.18, t += gap) timers.push(window.setTimeout(() => show(1 + Math.floor(Math.random() * sides)), t));
    timers.push(window.setTimeout(() => show(value), land));
    return () => {
      a.cancel();
      b.cancel();
      timers.forEach(clearTimeout);
    };
  }, [sides, value, delay]); /* eslint-disable-line react-hooks/exhaustive-deps */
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

function Die({ die, delay, at, from }: { die: ShownDie; delay: number; at: { x: number; y: number }; from: Shown }) {
  const mark = die.sides === 20 && !die.dropped ? (die.value === 20 ? ' nat20' : die.value === 1 ? ' nat1' : '') : '';
  return (
    <span
      className={`die d${die.sides}${die.dropped ? ' dropped' : ''}${mark}`}
      title={`d${die.sides}: ${die.value}`}
      style={{ left: `${at.x}px`, top: `${at.y}px` }}
    >
      {die.sides === 6 ? <Cube value={die.value} delay={delay} from={from} /> : <Poly sides={die.sides} value={die.value} delay={delay} from={from} />}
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

function Throwing({ t, at, dismiss }: { t: Shown; at: Lying; dismiss: (id: number) => void }) {
  const dice = t.dice.slice(0, MAX_DICE);
  const spots = useMemo(() => scatter(dice.length), [t.id]); /* eslint-disable-line react-hooks/exhaustive-deps */
  const jitter = useMemo(() => dice.map(() => rnd(0, 120)), [t.id]); /* eslint-disable-line react-hooks/exhaustive-deps */
  return (
    <div
      className={`dice-throw ${t.tone}`}
      style={{
        left: `${at.x}px`,
        top: `${at.y}px`,
        transform: `scale(${at.scale})`,
        ['--land' as string]: `${t.delay + ROLL_MS}ms`,
        ['--life' as string]: `${t.delay + ROLL_MS + LINGER_MS}ms`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        dismiss(t.id);
      }}
      title="Click to put away"
    >
      {dice.map((d, i) => (
        <Die key={i} die={d} delay={t.delay + jitter[i]!} at={spots[i]!} from={t} />
      ))}
    </div>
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
