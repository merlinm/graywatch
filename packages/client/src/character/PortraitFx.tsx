/*
 * Effects around a character's portrait: fires, icy shimmers, nature
 * wreaths and rippling rings of light, kept subtle. Each is a wrapper around the picture. Its glow is
 * drawn in CSS (styles.css, .pfx): flames that lick and flicker behind the
 * picture, or a frosted ring with a glint turning over it. Its fine work is
 * an SVG laid over the rim: rising sparks, twinkling glints, or a wreath of
 * leaves and flowers that sways, with petals drifting down. The character
 * keeps the effect's id in its details.
 */

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { artUrl } from '../art';

export interface PortraitFxDef {
  id: string;
  name: string;
  kind: 'fire' | 'ice' | 'nature' | 'ring';
  /* The main colour and its bright edge (fire and ice). */
  a: string;
  b: string;
  /* A wreath: its leaves' colours, its flowers' petal and heart colours, and what drifts down. */
  leaves?: string[];
  flowers?: { petal: string; heart: string }[];
  /* Every how many leaves a flower sits (1: flowers only). */
  flowerEvery?: number;
  drift?: 'petal' | 'leaf';
  /* A ring: how fine its ripples are (noise frequency), how far they push the ring out of round, and how fast its two layers turn (1: the usual). */
  freq?: number;
  warp?: number;
  pace?: number;
}

export const PORTRAIT_FX: PortraitFxDef[] = [
  { id: 'ember', name: 'Ember', kind: 'fire', a: '#ff7a1f', b: '#ffd36b' },
  { id: 'crimson', name: 'Crimson blaze', kind: 'fire', a: '#d3202c', b: '#ff8a3c' },
  { id: 'blue-flame', name: 'Blue flame', kind: 'fire', a: '#2f6bff', b: '#a6dcff' },
  { id: 'witchfire', name: 'Witchfire', kind: 'fire', a: '#27b24c', b: '#c3ff7c' },
  { id: 'violet-flame', name: 'Violet flame', kind: 'fire', a: '#7b35ff', b: '#e79bff' },
  { id: 'sunfire', name: 'Sunfire', kind: 'fire', a: '#f2b51e', b: '#fff6cc' },
  { id: 'frost', name: 'Frost', kind: 'ice', a: '#7fd0ff', b: '#ffffff' },
  { id: 'glacier', name: 'Glacier', kind: 'ice', a: '#35c2c0', b: '#d4fff9' },
  { id: 'moonsilver', name: 'Moonsilver', kind: 'ice', a: '#b9c6d8', b: '#ffffff' },
  { id: 'amethyst-rime', name: 'Amethyst rime', kind: 'ice', a: '#a57dff', b: '#f1e6ff' },
  { id: 'rose-frost', name: 'Rose frost', kind: 'ice', a: '#ff8fc6', b: '#fff1f8' },
  { id: 'deep-ice', name: 'Deep ice', kind: 'ice', a: '#2f4fc4', b: '#a9bcff' },
  { id: 'ivy', name: 'Ivy', kind: 'nature', a: '#2f6b2a', b: '#9fd07a', leaves: ['#2f6b2a', '#3f7f33', '#558f3e'] },
  {
    id: 'spring',
    name: 'Spring leaves',
    kind: 'nature',
    a: '#6fbf3f',
    b: '#e9ffd0',
    leaves: ['#6fbf3f', '#8fd453', '#5aa832'],
    flowers: [{ petal: '#ffffff', heart: '#f2c53d' }],
    flowerEvery: 5,
  },
  { id: 'autumn', name: 'Autumn', kind: 'nature', a: '#c8501d', b: '#ffd27a', leaves: ['#c8501d', '#e0a12a', '#9e2f1a', '#d9762a'], drift: 'leaf' },
  {
    id: 'cherry',
    name: 'Cherry blossom',
    kind: 'nature',
    a: '#ff9fc4',
    b: '#fff0f6',
    leaves: ['#5f9a45'],
    flowers: [
      { petal: '#ffc6dc', heart: '#e0557f' },
      { petal: '#ffe3ee', heart: '#d94c76' },
    ],
    flowerEvery: 2,
    drift: 'petal',
  },
  {
    id: 'wildflowers',
    name: 'Wildflowers',
    kind: 'nature',
    a: '#5aa832',
    b: '#fff7c2',
    leaves: ['#4f8f3a', '#6aa845'],
    flowers: [
      { petal: '#ffd84a', heart: '#b8650f' },
      { petal: '#ff7a9c', heart: '#ffe27a' },
      { petal: '#9fb8ff', heart: '#fff6c0' },
      { petal: '#ffffff', heart: '#f2c53d' },
    ],
    flowerEvery: 3,
  },
  {
    id: 'lavender',
    name: 'Lavender',
    kind: 'nature',
    a: '#9a7ad6',
    b: '#efe6ff',
    leaves: ['#8aa889', '#9cb89a'],
    flowers: [
      { petal: '#9a7ad6', heart: '#6c4cb0' },
      { petal: '#b89ae8', heart: '#7d5cc4' },
    ],
    flowerEvery: 2,
    drift: 'petal',
  },
  { id: 'ring-fel', name: 'Fel ring', kind: 'ring', a: '#1fe03a', b: '#f2fff2' },
  { id: 'ring-fire', name: 'Fire ring', kind: 'ring', a: '#ff8a1c', b: '#fff1c2' },
  { id: 'ring-frost', name: 'Frost ring', kind: 'ring', a: '#4cc3ff', b: '#ffffff', freq: 0.05, warp: 6 },
  { id: 'ring-arcane', name: 'Arcane ring', kind: 'ring', a: '#9a55ff', b: '#f4e8ff' },
  { id: 'ring-blood', name: 'Blood ring', kind: 'ring', a: '#d3112b', b: '#ffd0d0', freq: 0.055, warp: 8, pace: 0.7 },
  { id: 'ring-storm', name: 'Storm ring', kind: 'ring', a: '#3a78ff', b: '#eaf4ff', freq: 0.11, warp: 9, pace: 1.8 },
  { id: 'ring-radiant', name: 'Radiant ring', kind: 'ring', a: '#ffc93a', b: '#fffbe8', freq: 0.04, warp: 5, pace: 0.6 },
  { id: 'ring-shadow', name: 'Shadow ring', kind: 'ring', a: '#6a2bb0', b: '#dcc8ff', freq: 0.07, warp: 10, pace: 0.8 },
];

export const portraitFx = (id: string | null | undefined) => PORTRAIT_FX.find((f) => f.id === id) ?? null;

/* A steady scatter from an index: the same wreath every time it is drawn. */
const jitter = (i: number, k: number) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/* The art is drawn in a box 1.44 times the picture's width: the picture's rim is the circle of radius 50. */
const LEAF = 'M0,0 C3.4,-3.6 3.6,-9.4 0,-13.5 C-3.6,-9.4 -3.4,-3.6 0,0 Z';
const VEIN = 'M0,-1 L0,-11.5 M0,-4.5 L1.8,-6.6 M0,-4.5 L-1.8,-6.6 M0,-8 L1.4,-9.6 M0,-8 L-1.4,-9.6';
const PETAL = 'M0,0 C2.2,-1.2 2.6,-4.2 0,-6 C-2.6,-4.2 -2.2,-1.2 0,0 Z';

function Flower({ petal, heart, scale }: { petal: string; heart: string; scale: number }) {
  return (
    <g transform={`scale(${scale})`}>
      {[0, 72, 144, 216, 288].map((r) => (
        <path key={r} d={PETAL} transform={`rotate(${r})`} fill={petal} stroke="#0003" strokeWidth={0.3} />
      ))}
      <circle r={1.5} fill={heart} />
      <circle r={0.6} cx={-0.4} cy={-0.4} fill="#fff8" />
    </g>
  );
}

function Wreath({ f }: { f: PortraitFxDef }) {
  const leaves = f.leaves ?? [f.a];
  const flowers = f.flowers ?? [];
  const every = f.flowerEvery ?? 0;
  /* An arc from the top left round the bottom to the top right, leaving the top of the picture clear. */
  const n = 26;
  const from = -50;
  const to = 230;
  const items = Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    /* Thinner towards the arc's two ends. */
    const taper = 0.62 + 0.38 * Math.sin(Math.PI * t);
    const deg = from + (to - from) * t + (jitter(i, 1) - 0.5) * 4;
    const rad = (deg * Math.PI) / 180;
    const r = 50 + (i % 2 ? 3.2 : -1.2) + (jitter(i, 2) - 0.5) * 2;
    const flower = flowers.length > 0 && every > 0 && i % every === Math.floor(every / 2);
    return { i, deg, x: Math.cos(rad) * r, y: Math.sin(rad) * r, taper, flower };
  });
  return (
    <g className="pfx-sway">
      {/* The stem the leaves grow from. */}
      <path
        d={`M${Math.cos((from * Math.PI) / 180) * 51},${Math.sin((from * Math.PI) / 180) * 51} A51,51 0 1,1 ${Math.cos((to * Math.PI) / 180) * 51},${Math.sin((to * Math.PI) / 180) * 51}`}
        fill="none"
        stroke={leaves[0]}
        strokeWidth={0.9}
        strokeLinecap="round"
        opacity={0.8}
      />
      {items.map((it) =>
        it.flower ? null : (
          <g
            key={`l${it.i}`}
            transform={`translate(${it.x.toFixed(2)},${it.y.toFixed(2)}) rotate(${(it.deg + 90 + (it.i % 2 ? 38 : -38) + (jitter(it.i, 3) - 0.5) * 16).toFixed(1)}) scale(${(it.taper * (0.78 + jitter(it.i, 4) * 0.3)).toFixed(2)})`}
          >
            <path d={LEAF} fill={leaves[it.i % leaves.length]} stroke="#0004" strokeWidth={0.35} />
            <path d={VEIN} fill="none" stroke="#fff5" strokeWidth={0.35} strokeLinecap="round" />
          </g>
        ),
      )}
      {items
        .filter((it) => it.flower)
        .map((it, k) => {
          const c = flowers[k % flowers.length]!;
          return (
            <g key={`f${it.i}`} transform={`translate(${it.x.toFixed(2)},${it.y.toFixed(2)}) rotate(${(jitter(it.i, 5) * 72).toFixed(1)})`}>
              <Flower petal={c.petal} heart={c.heart} scale={0.8 + it.taper * 0.35} />
            </g>
          );
        })}
    </g>
  );
}

/* What drifts down past the picture: a few petals or leaves, each on its own path and time. */
function Drift({ f }: { f: PortraitFxDef }) {
  const leaf = f.drift === 'leaf';
  return (
    <>
      {[0, 1, 2].map((k) => (
        <g key={k} className="pfx-fall" style={{ animationDelay: `${k * 2.3 + jitter(k, 6) * 1.2}s`, ['--fx-x' as string]: `${-30 + k * 28}px` }}>
          <g className="pfx-tumble" style={{ animationDelay: `${k * 0.7}s` }}>
            {leaf ? (
              <path d={LEAF} transform="scale(0.7)" fill={f.leaves![(k + 1) % f.leaves!.length]} stroke="#0004" strokeWidth={0.35} />
            ) : (
              <path d={PETAL} transform="scale(0.9)" fill={f.flowers![k % f.flowers!.length]!.petal} stroke="#0003" strokeWidth={0.3} />
            )}
          </g>
        </g>
      ))}
    </>
  );
}

/* Fire: sparks rising from the rim. Ice: glints twinkling on it. */
/**
 * Fire: tongues of flame all round the rim, tallest at the top, each wavering from its base at a pace of its own,
 * so the ring ripples rather than pulses; and a few sparks drifting up.
 */
function Flames({ f }: { f: PortraitFxDef }) {
  const grad = `pfx-flame-${f.id}`;
  const N = 24;
  return (
    <>
      <defs>
        <linearGradient id={grad} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={f.a} stopOpacity="0.9" />
          <stop offset="0.55" stopColor={f.b} stopOpacity="0.75" />
          <stop offset="1" stopColor={f.b} stopOpacity="0" />
        </linearGradient>
      </defs>
      <g className="pfx-flames">
        {Array.from({ length: N }, (_, i) => {
          const deg = (i / N) * 360 + (jitter(i, 20) - 0.5) * 8;
          /* 1 at the top of the ring, 0 at the bottom. */
          const up = (Math.cos((deg * Math.PI) / 180) + 1) / 2;
          const h = 3 + up * up * 11 + jitter(i, 21) * 4;
          const w = 3.2 + jitter(i, 22) * 1.6;
          const d = `M${-w},0 C${-w},${(-h * 0.45).toFixed(2)} ${(-w * 0.25).toFixed(2)},${(-h * 0.62).toFixed(2)} 0,${(-h).toFixed(2)} C${(w * 0.25).toFixed(2)},${(-h * 0.62).toFixed(2)} ${w},${(-h * 0.45).toFixed(2)} ${w},0 Z`;
          return (
            <g key={i} transform={`rotate(${deg.toFixed(1)}) translate(0,-48.5)`}>
              <path
                className="pfx-tongue"
                d={d}
                fill={`url(#${grad})`}
                style={{ animationDuration: `${(2 + jitter(i, 23) * 1.4).toFixed(2)}s`, animationDelay: `${(-jitter(i, 24) * 3).toFixed(2)}s` }}
              />
            </g>
          );
        })}
      </g>
      {/* Sparks thrown outward from the rim, all round it, each on its own drifting path. */}
      {Array.from({ length: 9 }, (_, k) => {
        const deg = (k / 9) * 360 + jitter(k, 7) * 30;
        return (
          <g key={k} transform={`rotate(${deg.toFixed(1)})`}>
            <circle
              className="pfx-spark"
              cx={((jitter(k, 25) - 0.5) * 3).toFixed(2)}
              cy="-50"
              r={(0.8 + jitter(k, 8) * 0.6).toFixed(2)}
              fill={k % 2 ? f.b : f.a}
              style={{ animationDuration: `${(3.6 + jitter(k, 26) * 1.8).toFixed(2)}s`, animationDelay: `${(-jitter(k, 9) * 5).toFixed(2)}s` }}
            />
          </g>
        );
      })}
    </>
  );
}

function Glints({ f }: { f: PortraitFxDef }) {
  return (
    <>
      {[0, 1, 2, 3, 4].map((k) => {
        const deg = k * 72 + 20 + jitter(k, 10) * 20;
        const rad = (deg * Math.PI) / 180;
        const s = 0.8 + jitter(k, 11) * 0.6;
        return (
          <g key={k} transform={`translate(${(Math.cos(rad) * 51).toFixed(2)},${(Math.sin(rad) * 51).toFixed(2)})`}>
            <path
              className="pfx-glint"
              d={`M0,${-4 * s} L${0.7 * s},${-0.7 * s} L${4 * s},0 L${0.7 * s},${0.7 * s} L0,${4 * s} L${-0.7 * s},${0.7 * s} L${-4 * s},0 L${-0.7 * s},${-0.7 * s} Z`}
              fill={f.b}
              style={{ animationDelay: `${k * 0.9 + jitter(k, 12) * 0.8}s` }}
            />
          </g>
        );
      })}
    </>
  );
}

/**
 * A ring of rippling light that does not turn but undulates: four still
 * rings, each a glow and a bright core pushed out of round by noise of its
 * own, each swelling and fading smoothly at a pace of its own (none ever
 * quite gone), so the outline drifts from one shape to the next and never
 * repeats in step. Each is drawn once; only their opacity moves, which the
 * browser does without drawing again.
 */
function Ring({ f }: { f: PortraitFxDef }) {
  const uid = useId().replace(/:/g, '');
  const freq = f.freq ?? 0.075;
  const warp = f.warp ?? 7;
  const pace = f.pace ?? 1;
  /* Each ring's full swell-and-fade, in seconds: no two in step, the quickest half the old 7.5 s cycle and more. */
  const cycles = [7.5, 9.4, 11.7, 5.6];
  return (
    <>
      {cycles.map((c, k) => (
        <svg
          key={k}
          className="pfx-halo"
          viewBox="-72 -72 144 144"
          aria-hidden="true"
          style={{ animationDuration: `${(c / 2 / pace).toFixed(2)}s`, animationDelay: `${(-(c * (0.13 + 0.29 * k)) / pace).toFixed(2)}s` }}
        >
          <defs>
            <filter id={`${uid}-w${k}`} filterUnits="userSpaceOnUse" x="-72" y="-72" width="144" height="144">
              <feTurbulence type="turbulence" baseFrequency={freq} numOctaves={3} seed={[2, 7, 13, 21][k]} result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale={warp} xChannelSelector="R" yChannelSelector="G" />
            </filter>
            <filter id={`${uid}-g${k}`} filterUnits="userSpaceOnUse" x="-72" y="-72" width="144" height="144">
              <feGaussianBlur stdDeviation="3" />
            </filter>
          </defs>
          <g filter={`url(#${uid}-w${k})`}>
            <circle r="50" fill="none" stroke={f.a} strokeWidth="7" opacity="0.8" filter={`url(#${uid}-g${k})`} />
            <circle r="50" fill="none" stroke={f.b} strokeWidth="1.8" opacity="0.95" />
          </g>
        </svg>
      ))}
    </>
  );
}

export function PortraitFx({ fx, children }: { fx: string | null | undefined; children: ReactNode }) {
  const f = portraitFx(fx);
  if (!f) return <>{children}</>;
  return (
    <span className={`pfx pfx-${f.kind}`} style={{ '--fx-a': f.a, '--fx-b': f.b } as CSSProperties}>
      {children}
      {f.kind === 'ring' ? (
        <Ring f={f} />
      ) : (
        <svg className="pfx-art" viewBox="-72 -72 144 144" aria-hidden="true">
          {f.kind === 'fire' && <Flames f={f} />}
          {f.kind === 'ice' && <Glints f={f} />}
          {f.kind === 'nature' && <Wreath f={f} />}
          {f.kind === 'nature' && f.drift && <Drift f={f} />}
        </svg>
      )}
    </span>
  );
}

const THEMES: { kind: PortraitFxDef['kind']; name: string }[] = [
  { kind: 'fire', name: 'Fire' },
  { kind: 'ice', name: 'Ice' },
  { kind: 'nature', name: 'Nature' },
  { kind: 'ring', name: 'Rings' },
];

/**
 * The effect, picked in a callout: a side scroller of the effects by theme, each on the character's own token,
 * opened from a button under the portrait. A pick shows at once and the callout stays open to compare; outside or Esc closes it.
 */
export function PortraitFxPicker({
  value,
  onChange,
  art,
  characterId,
}: {
  value: string | null | undefined;
  onChange(id: string | null): void;
  art: string | null | undefined;
  characterId: number;
}) {
  const on = portraitFx(value);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    /* Open on the effect in use. */
    strip.current?.querySelector('.pfx-item.picked')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const to = (kind: string) => {
    const el = strip.current?.querySelector<HTMLElement>(`[data-theme="${kind}"]`);
    if (el && strip.current) strip.current.scrollTo({ left: el.offsetLeft - strip.current.offsetLeft, behavior: 'smooth' });
  };
  const page = (dir: number) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth * 0.8, behavior: 'smooth' });

  const face = (fx: string | null) => (
    <PortraitFx fx={fx}>
      <span className="pfx-face">{art ? <img src={artUrl(art, null, characterId)} alt="" draggable={false} /> : null}</span>
    </PortraitFx>
  );
  const item = (id: string | null, name: string) => (
    <button
      key={id ?? 'none'}
      type="button"
      role="radio"
      aria-checked={(on?.id ?? null) === id}
      className={`pfx-item${(on?.id ?? null) === id ? ' picked' : ''}`}
      onClick={() => onChange(id)}
    >
      {face(id)}
      <span className="pfx-item-name">{name}</span>
    </button>
  );

  return (
    <div className="pfx-picker" ref={box}>
      <button type="button" className={`pfx-open${open ? ' active' : ''}`} aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <span className="pfx-open-label">Portrait effect</span>
        <b>{on ? on.name : 'None'}</b>
        <span className="pfx-open-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div className="pfx-callout" role="dialog" aria-label="Portrait effect">
          <div className="pfx-callout-head">
            <b>Portrait effect</b>
            <nav className="pfx-themes">
              {THEMES.map((t) => (
                <button key={t.kind} type="button" className={`pfx-theme-tab pfx-${t.kind}-tab`} onClick={() => to(t.kind)}>
                  {t.name}
                </button>
              ))}
            </nav>
            <button type="button" className="pfx-close" aria-label="Close" onClick={() => setOpen(false)}>
              ×
            </button>
          </div>
          <div className="pfx-scroller">
            <button type="button" className="pfx-page prev" aria-label="Scroll left" onClick={() => page(-1)}>
              ‹
            </button>
            <div className="pfx-strip" ref={strip} role="radiogroup" aria-label="Portrait effect">
              <section className="pfx-theme pfx-theme-none" data-theme="none">
                <h4>Plain</h4>
                <div className="pfx-row">{item(null, 'None')}</div>
              </section>
              {THEMES.map((t) => (
                <section key={t.kind} className={`pfx-theme pfx-theme-${t.kind}`} data-theme={t.kind}>
                  <h4>{t.name}</h4>
                  <div className="pfx-row">{PORTRAIT_FX.filter((f) => f.kind === t.kind).map((f) => item(f.id, f.name))}</div>
                </section>
              ))}
            </div>
            <button type="button" className="pfx-page next" aria-label="Scroll right" onClick={() => page(1)}>
              ›
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
