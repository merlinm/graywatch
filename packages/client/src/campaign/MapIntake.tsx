/*
 * Intake for a map picture: set its scale against the grid drawn on it (or
 * by pixels per square, or squares across), crop it to at most MAP_LIMITS.maxFt each
 * way, name it. Only the squares kept are uploaded, cut on the server, so
 * the picture lines up with the map's grid exactly.
 */

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { MAP_LIMITS } from '@graywatch/engine';

const MAX_SQ = MAP_LIMITS.maxFt / 5;
const STAGE_H = 480;
/** Pixels a square in the finished map picture (20 a foot), where the server has room for them. */
const OUT_PX = 100;

type Method = 'measure' | 'px' | 'across';
type Drag = { kind: 'measure'; x0: number; y0: number; x1: number; y1: number } | { kind: 'crop'; x0: number; y0: number; c0: number; r0: number };

/** What the intake settled: the map's name and size, and the part of the picture kept (?crop=x,y,w,h&of=W,H, for the upload). */
export interface IntakeResult {
  name: string;
  widthFt: number;
  heightFt: number;
  crop: string;
}

export function MapIntake({ file, save, onCancel }: { file: File; save: (r: IntakeResult) => Promise<void>; onCancel: () => void }) {
  const [url] = useState(() => URL.createObjectURL(file));
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [step, setStep] = useState<2 | 3 | 4>(2);
  const [method, setMethod] = useState<Method>('measure');
  const [px, setPx] = useState(70);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [keep, setKeep] = useState<{ c: number | null; r: number | null }>({ c: null, r: null });
  const [crop, setCrop] = useState({ c: 0, r: 0 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [name, setName] = useState(() =>
    file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .slice(0, 80),
  );
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const [stageW, setStageW] = useState(720);

  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      setSize({ w, h });
      /* A first guess: 20 squares on the long side. */
      setPx(Math.max(w, h) / 20);
    };
    img.onerror = () => setFailed('That file is not a picture this browser can read.');
    img.src = url;
  }, [url]);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageW(Math.min(720, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [size]);

  if (failed)
    return (
      <div className="map-intake">
        <p className="error">{failed}</p>
        <button onClick={onCancel}>Back</button>
      </div>
    );
  /* Arrow keys nudge the grid and + and − size it, on the scale step (Shift: ten steps). */
  const keys = useRef<{ nudge: (dx: number, dy: number, big: boolean) => void; resize: (d: number, big: boolean) => void } | null>(null);
  useEffect(() => {
    if (step !== 2) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element | null)?.closest?.('input, textarea, select')) return;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const a = arrows[e.key];
      if (a) keys.current?.nudge(a[0], a[1], e.shiftKey);
      else if (e.key === '+' || e.key === '=') keys.current?.resize(1, e.shiftKey);
      else if (e.key === '-' || e.key === '_') keys.current?.resize(-1, e.shiftKey);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [step]);
  if (!size) return <p className="muted">Reading the picture…</p>;

  /* The grid, in the picture's own pixels. */
  const W = size.w;
  const H = size.h;
  const sq = Math.max(4, px);
  const ox = ((off.x % sq) + sq) % sq;
  const oy = ((off.y % sq) + sq) % sq;
  const cols = Math.max(1, Math.floor((W - ox) / sq + 1e-6));
  const rows = Math.max(1, Math.floor((H - oy) / sq + 1e-6));
  const maxKeepC = Math.min(cols, MAX_SQ);
  const maxKeepR = Math.min(rows, MAX_SQ);
  const keepC = Math.max(1, Math.min(keep.c ?? maxKeepC, maxKeepC));
  const keepR = Math.max(1, Math.min(keep.r ?? maxKeepR, maxKeepR));
  const cropC = Math.max(0, Math.min(crop.c, cols - keepC));
  const cropR = Math.max(0, Math.min(crop.r, rows - keepR));
  const needCrop = cols > MAX_SQ || rows > MAX_SQ;
  const ft = (n: number) => `${n * 5} ft`;

  /* What the stage shows: the whole picture, or (last step) the part kept. */
  const view = step === 4 ? { x: ox + cropC * sq, y: oy + cropR * sq, w: keepC * sq, h: keepR * sq } : { x: 0, y: 0, w: W, h: H };
  const s = Math.min(stageW / view.w, STAGE_H / view.h);
  const map =
    step === 2
      ? { x: ox, y: oy, c: cols, r: rows }
      : step === 3
        ? { x: ox + cropC * sq, y: oy + cropR * sq, c: keepC, r: keepR }
        : { x: view.x, y: view.y, c: keepC, r: keepR };
  const vx = (x: number) => (x - view.x) * s;
  const vy = (y: number) => (y - view.y) * s;
  const every = sq * s < 5 ? Math.ceil(5 / (sq * s)) : 1;

  /* The pointer, in picture pixels. */
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) / s + view.x, y: (e.clientY - r.top) / s + view.y };
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (step === 2 && method === 'measure') {
      const p = at(e);
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: 'measure', x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    } else if (step === 3) {
      const p = at(e);
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: 'crop', x0: p.x, y0: p.y, c0: cropC, r0: cropR });
    }
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const p = at(e);
    if (drag.kind === 'measure') setDrag({ ...drag, x1: p.x, y1: p.y });
    else setCrop({ c: Math.round(drag.c0 + (p.x - drag.x0) / sq), r: Math.round(drag.r0 + (p.y - drag.y0) / sq) });
  };
  const up = () => {
    if (drag?.kind === 'measure') {
      const w = Math.abs(drag.x1 - drag.x0);
      const h = Math.abs(drag.y1 - drag.y0);
      /* Squares are square: the box's two sides, averaged. */
      if (w > 6 && h > 6) {
        setPx(Math.round(w + h) / 2);
        setOff({ x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1) });
        setKeep({ c: null, r: null });
      }
    } else if (drag?.kind === 'crop') setCrop({ c: cropC, r: cropR });
    setDrag(null);
  };
  const scale = (v: number) => {
    if (Number.isFinite(v) && v >= 4) {
      setPx(v);
      setKeep({ c: null, r: null });
    }
  };

  /* Fine steps, in the finished map's pixels (OUT_PX a square): the grid moves a hundredth of a square, its size a five-hundredth. */
  const nudge = (dx: number, dy: number, big: boolean) => {
    const k = (sq / OUT_PX) * (big ? 10 : 1);
    setOff((o) => ({ x: o.x + dx * k, y: o.y + dy * k }));
  };
  const resize = (d: number, big: boolean) => scale(sq + d * (sq / (5 * OUT_PX)) * (big ? 10 : 1));
  keys.current = { nudge, resize };

  const add = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const part = [ox + cropC * sq, oy + cropR * sq, keepC * sq, keepR * sq].map((v) => Math.round(v * 1000) / 1000).join(',');
      await save({ name: name.trim(), widthFt: keepC * 5, heightFt: keepR * 5, crop: `?crop=${part}&of=${W},${H}&ft=${keepC * 5},${keepR * 5}` });
    } catch (err) {
      setFailed((err as Error).message);
      setBusy(false);
    }
  };

  const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (let c = 0; c <= map.c; c += every) lines.push({ x1: vx(map.x + c * sq), y1: vy(map.y), x2: vx(map.x + c * sq), y2: vy(map.y + map.r * sq) });
  for (let r = 0; r <= map.r; r += every) lines.push({ x1: vx(map.x), y1: vy(map.y + r * sq), x2: vx(map.x + map.c * sq), y2: vy(map.y + r * sq) });
  const inner = { x: vx(map.x), y: vy(map.y), w: map.c * sq * s, h: map.r * sq * s };
  const stage = { w: view.w * s, h: view.h * s };

  return (
    <div className="map-intake">
      <ol className="intake-steps" aria-label="Steps">
        {(['Picture', 'Scale', needCrop ? 'Crop (needed)' : 'Crop (optional)', 'Name'] as const).map((label, i) => (
          <li key={label} aria-current={i + 1 === step ? 'step' : undefined} className={i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}>
            {i + 1} {label}
          </li>
        ))}
      </ol>
      <div className="intake-body">
        <div className="intake-stage-wrap" ref={wrap}>
          <div
            className={`intake-stage ${step === 2 && method === 'measure' ? 'measure' : step === 3 ? 'crop' : ''}`}
            style={{ width: stage.w, height: stage.h }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            <img src={url} alt="" draggable={false} style={{ left: -view.x * s, top: -view.y * s, width: W * s, height: H * s }} />
            <svg width={stage.w} height={stage.h} aria-hidden="true">
              {step !== 4 && (
                <path
                  className={step === 3 ? 'shade dark' : 'shade'}
                  fillRule="evenodd"
                  d={`M0 0H${stage.w}V${stage.h}H0Z M${inner.x} ${inner.y}h${inner.w}v${inner.h}h${-inner.w}Z`}
                />
              )}
              {lines.map((l, i) => (
                <line key={i} className={step === 2 ? 'grid scale' : 'grid'} {...l} />
              ))}
              {step === 3 && <rect className="crop-frame" x={inner.x} y={inner.y} width={inner.w} height={inner.h} />}
              {step === 4 &&
                [
                  [1, 1],
                  [2, 2],
                  [Math.max(0, Math.min(keepC - 2, 5)), Math.max(0, Math.min(keepR - 2, 2))],
                ].map(([c, r], i) => <circle key={i} className="scale-token" cx={(c! + 0.5) * sq * s} cy={(r! + 0.5) * sq * s} r={sq * s * 0.42} />)}
              {drag?.kind === 'measure' && (
                <rect
                  className="measure-box"
                  x={vx(Math.min(drag.x0, drag.x1))}
                  y={vy(Math.min(drag.y0, drag.y1))}
                  width={Math.abs(drag.x1 - drag.x0) * s}
                  height={Math.abs(drag.y1 - drag.y0) * s}
                />
              )}
            </svg>
          </div>
          <p className="muted small">
            {step === 2 &&
              `${W} × ${H} px · ${Math.round(sq * 10) / 10} px a square · ${cols} × ${rows} squares (${ft(cols)} × ${ft(rows)}). Shaded edges are part squares, left off.`}
            {step === 3 && `Keeping ${keepC} × ${keepR} squares (${ft(keepC)} × ${ft(keepR)}) of ${cols} × ${rows}.`}
            {step === 4 && `${keepC} × ${keepR} squares, ${ft(keepC)} × ${ft(keepR)}. The circles are a Medium creature (5 ft), for scale.`}
          </p>
        </div>

        <div className="intake-panel">
          {step === 2 && (
            <>
              <h4>Set the scale</h4>
              <div className="intake-methods" role="radiogroup" aria-label="How to set the scale">
                {(
                  [
                    ['measure', 'Measure a square', 'Drag over one square drawn on the picture'],
                    ['px', 'Pixels per square', 'When the map maker says, e.g. "140 px grid"'],
                    ['across', 'Squares across', 'For pictures with no grid drawn'],
                  ] as const
                ).map(([id, label, hint]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={method === id}
                    onClick={() => {
                      setMethod(id);
                      if (id === 'across') setOff({ x: 0, y: 0 });
                    }}
                  >
                    <b>{label}</b>
                    <span className="muted small">{hint}</span>
                  </button>
                ))}
              </div>
              {method === 'measure' && (
                <p className="intake-hint">Drag a box over one square drawn on the picture, then nudge the grid below until it lines up.</p>
              )}
              {method === 'px' && (
                <label className="inline">
                  Pixels per square
                  <input type="number" min={4} step={0.01} value={Math.round(sq * 100) / 100} onChange={(e) => scale(Number(e.currentTarget.value))} />
                </label>
              )}
              {method === 'across' && (
                <label className="inline">
                  Squares across
                  <input
                    type="number"
                    min={1}
                    max={400}
                    step={1}
                    value={Math.round(W / sq)}
                    onChange={(e) => scale(W / Math.max(1, Math.round(Number(e.currentTarget.value))))}
                  />
                </label>
              )}
              <div>
                <div className="muted small">Line it up with the art: each step is a hundredth of a square, a pixel of the finished map</div>
                <div className="row-actions nudges">
                  <button type="button" title="Grid left (Shift: ten steps; or the arrow keys)" onClick={(e) => nudge(-1, 0, e.shiftKey)}>
                    ←
                  </button>
                  <button type="button" title="Grid right (Shift: ten steps)" onClick={(e) => nudge(1, 0, e.shiftKey)}>
                    →
                  </button>
                  <button type="button" title="Grid up (Shift: ten steps)" onClick={(e) => nudge(0, -1, e.shiftKey)}>
                    ↑
                  </button>
                  <button type="button" title="Grid down (Shift: ten steps)" onClick={(e) => nudge(0, 1, e.shiftKey)}>
                    ↓
                  </button>
                  <button type="button" title="Squares a little smaller (Shift: ten steps; or the − key)" onClick={(e) => resize(-1, e.shiftKey)}>
                    − size
                  </button>
                  <button type="button" title="Squares a little bigger (Shift: ten steps; or the + key)" onClick={(e) => resize(1, e.shiftKey)}>
                    + size
                  </button>
                </div>
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <h4>Crop</h4>
              <p className="intake-hint">
                {needCrop
                  ? `At this scale the picture is ${ft(cols)} × ${ft(rows)}, over the ${MAP_LIMITS.maxFt} ft limit. Drag the frame to the part to keep: at most ${MAX_SQ} squares each way.`
                  : `The whole picture fits (${ft(cols)} × ${ft(rows)}). Crop only to cut off edges you don't want, such as a title or a legend.`}
              </p>
              <div className="row-actions">
                <label>
                  Squares across
                  <input
                    type="number"
                    min={1}
                    max={maxKeepC}
                    value={keepC}
                    onChange={(e) => setKeep({ ...keep, c: Math.round(Number(e.currentTarget.value)) || 1 })}
                  />
                </label>
                <label>
                  down
                  <input
                    type="number"
                    min={1}
                    max={maxKeepR}
                    value={keepR}
                    onChange={(e) => setKeep({ ...keep, r: Math.round(Number(e.currentTarget.value)) || 1 })}
                  />
                </label>
              </div>
              <p className="muted small">Only the part in the frame is kept.</p>
            </>
          )}
          {step === 4 && (
            <>
              <h4>Name it</h4>
              <label>
                Name
                <input value={name} maxLength={80} onChange={(e) => setName(e.currentTarget.value)} />
              </label>
              <p className="muted small">The map starts as open floor, with the picture lined up under its grid.</p>
            </>
          )}
          {failed && <p className="error">{failed}</p>}
          <div className="row-actions">
            {step < 4 ? (
              <button type="button" className="primary" onClick={() => setStep((step + 1) as 3 | 4)}>
                {step === 3 && !needCrop && keepC === cols && keepR === rows ? 'Next (keep it all)' : 'Next'}
              </button>
            ) : (
              <button type="button" className="primary" disabled={busy || !name.trim()} onClick={() => void add()}>
                {busy ? 'Adding…' : 'Add map'}
              </button>
            )}
            <button type="button" className="link" disabled={busy} onClick={() => (step === 2 ? onCancel() : setStep((step - 1) as 2 | 3))}>
              Back
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
