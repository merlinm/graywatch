/*
 * Dark and windy (a GM effect, for the players): the map dims under a cold
 * grey-blue wash, darker at the edges, and dead leaves drift across it on a
 * slow wind, now and then a handful together on a gentle gust. The wash is
 * still; the leaves only move and turn (the compositor's work), and none of
 * it takes the pointer, so the map is used as ever underneath.
 */
import { useEffect, useRef, type CSSProperties } from 'react';

/** A leaf: a pointed oval with a midrib, 0..1 across, pointing right. */
const LEAF = 'M0 0.5 C0.25 0.05 0.7 0.05 1 0.5 C0.7 0.95 0.25 0.95 0 0.5 Z';
const BROWNS = ['#5b3f26', '#6e5532', '#4a3a2b', '#7a6238', '#575047', '#3f3326'];

/* A fixed scatter (the same each time), 0..1, from a leaf's number and a salt. */
const jitter = (n: number, salt: number) => {
  const x = Math.sin(n * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Leaves that drift on the steady wind, and those that come by together on a gust. */
const DRIFT = 18;
const GUST = 7;
/** A gust comes this often (seconds); its leaves cross in the first part of it. */
const GUST_S = 17;

export function Gloom() {
  const box = useRef<HTMLDivElement>(null);
  /* The leaves' path is as long as the map's frame is wide. */
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const size = () => {
      el.style.setProperty('--gw', `${el.clientWidth}px`);
      el.style.setProperty('--gh', `${el.clientHeight}px`);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const leaf = (k: number, gust: boolean) => {
    const size = 9 + jitter(k, 1) * 9;
    const s: Record<string, string | number> = {
      top: `${(4 + jitter(k, 2) * 88).toFixed(1)}%`,
      width: `${size.toFixed(1)}px`,
      height: `${(size * 0.55).toFixed(1)}px`,
      animationDuration: gust ? `${GUST_S}s` : `${(22 + jitter(k, 3) * 16).toFixed(1)}s`,
      animationDelay: gust ? `${(-jitter(k, 4) * 1.4).toFixed(2)}s` : `${(-jitter(k, 4) * 38).toFixed(1)}s`,
      '--lift': `${(-20 + jitter(k, 5) * 40).toFixed(0)}px`,
      '--sway': `${(8 + jitter(k, 6) * 18).toFixed(0)}px`,
      '--spin': `${jitter(k, 7) > 0.5 ? '' : '-'}${(360 + jitter(k, 8) * 540).toFixed(0)}deg`,
    };
    return (
      <span key={`${gust ? 'g' : 'd'}${k}`} className={gust ? 'gloom-leaf gust' : 'gloom-leaf'} style={s as CSSProperties}>
        <svg viewBox="0 0 1 1" preserveAspectRatio="none">
          <path d={LEAF} fill={BROWNS[k % BROWNS.length]} />
          <path d="M0.05 0.5 L0.95 0.5" stroke="#0004" strokeWidth="0.06" />
        </svg>
      </span>
    );
  };
  return (
    <div ref={box} className="gloom" aria-hidden="true">
      <div className="gloom-wash" />
      {[0, 1, 2].map((k) => (
        <span
          key={`m${k}`}
          className="gloom-mist"
          style={{ top: `${20 + k * 27}%`, animationDuration: `${46 + k * 13}s`, animationDelay: `${-k * 17}s` } as CSSProperties}
        />
      ))}
      {Array.from({ length: DRIFT }, (_, k) => leaf(k, false))}
      {Array.from({ length: GUST }, (_, k) => leaf(k + 100, true))}
    </div>
  );
}
