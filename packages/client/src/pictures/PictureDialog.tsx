/*
 * One dialog for a picture's properties: adding one of the GM's own to the
 * library (how it is placed each time), or a picture already on a map (that
 * one alone, and, for one of the GM's own, its library defaults too). The
 * preview shows the squares it takes up when carried, worked out from what
 * is drawn.
 */

import { readShape, TOKEN_SIDES, tokenSide, IMAGE_LIMITS, type MapImage, type PicturePlace, type SceneIntent } from '@graywatch/engine';
import { useEffect, useMemo, useState } from 'react';
import { startSize } from '../scene/MapImages';
import { shapeOfArt } from '../scene/pieceShape';
import {
  CATEGORY_NAMES,
  librarySource,
  loadOwn,
  nameOfFile,
  naturalSize,
  PICTURE_CATEGORIES,
  sceneryByCategory,
  setOwn,
  uploadOwn,
  type OwnPicture,
  type PictureCategory,
} from './pictures';

export type PictureDialogOpen =
  /** A file to add to the library, filed under `category` to start with. */
  | { kind: 'upload'; file: File; category: PictureCategory }
  /** A picture on a map; `src` shows its art; `campaignId` finds the library picture it came from. */
  | { kind: 'piece'; m: MapImage; src: string; campaignId: number | null };

interface Props {
  open: PictureDialogOpen;
  /** Sends a change to the piece (piece only); false if refused. */
  submit?(i: SceneIntent): Promise<unknown>;
  /** Closed; after an upload, the art the picture became (null if none). */
  onClose(art?: string | null): void;
}

const clampFt = (v: number) => Math.min(IMAGE_LIMITS.maxFt, Math.max(IMAGE_LIMITS.minFt, Math.round(v * 10) / 10));

export function PictureDialog({ open, submit, onClose }: Props) {
  const piece = open.kind === 'piece' ? open.m : null;
  const [url] = useState(() => (open.kind === 'upload' ? URL.createObjectURL(open.file) : open.src));
  useEffect(() => () => void (open.kind === 'upload' && URL.revokeObjectURL(url)), []);

  const [name, setName] = useState(open.kind === 'upload' ? nameOfFile(open.file) : (piece!.name ?? ''));
  const [category, setCategory] = useState<PictureCategory>(open.kind === 'upload' ? open.category : 'other');
  const [w, setW] = useState(piece ? String(piece.w) : '');
  const [h, setH] = useState(piece ? String(piece.h) : '');
  const [look, setLook] = useState<'picture' | 'token'>(piece?.look === 'token' ? 'token' : 'picture');
  const [layer, setLayer] = useState<'floor' | 'over'>(piece?.layer === 'over' ? 'over' : 'floor');
  const [scenery, setScenery] = useState(open.kind === 'upload' ? sceneryByCategory(open.category) : !!piece!.scenery);
  const [hidden, setHidden] = useState(!!piece?.hidden);
  const [lightOn, setLightOn] = useState(!!piece?.light);
  const [bright, setBright] = useState(String(piece?.light?.brightFt ?? 20));
  const [dim, setDim] = useState(String(piece?.light?.dimFt ?? 20));
  const [lit, setLit] = useState(piece?.light?.lit ?? true);
  /* The GM's own library picture behind it, to keep these as its defaults. */
  const [own, setOwnPic] = useState<OwnPicture | null>(null);
  const [asDefault, setAsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sceneryTouched, setSceneryTouched] = useState(false);

  /* An upload starts at the picture's own shape, its long side 10 ft. */
  useEffect(() => {
    if (open.kind !== 'upload') return;
    void naturalSize(url).then((n) => {
      const s = n ? startSize(n.w, n.h) : { w: 5, h: 5 };
      setW(String(s.w));
      setH(String(s.h));
    });
  }, []);
  /* A piece: whether it is one of the GM's own library pictures. */
  useEffect(() => {
    if (open.kind !== 'piece') return;
    let live = true;
    void librarySource(open.m.art, open.campaignId).then(async (art) => {
      if (!art || !live) return;
      const mine = (await loadOwn()).pictures.find((p) => p.art === art);
      if (live && mine) {
        setOwnPic(mine);
        setCategory(mine.category);
      }
    });
    return () => void (live = false);
  }, []);

  const token = look === 'token';
  const [wf, hf] = [Number(w), Number(h)];
  const sizeOk = token || (wf >= IMAGE_LIMITS.minFt && hf >= IMAGE_LIMITS.minFt && wf <= IMAGE_LIMITS.maxFt && hf <= IMAGE_LIMITS.maxFt);
  const side = tokenSide(Math.max(wf || 5, hf || 5));
  const [sw, sh] = token ? [side, side] : sizeOk ? [clampFt(wf), clampFt(hf)] : [1, 1];

  /* The shape it takes up, worked out from its art as it lies (a token: all its disc). */
  const [shape, setShape] = useState<string | null>(null);
  useEffect(() => {
    if (token || !sizeOk) return setShape(null);
    let live = true;
    void shapeOfArt(url, sw, sh).then((s) => live && setShape(s));
    return () => void (live = false);
  }, [url, sw, sh, token, sizeOk]);
  const cells = useMemo(() => readShape(shape ?? undefined), [shape]);

  const place: PicturePlace = { w: sw, h: sh, look, ...(token ? {} : { layer }), scenery };
  const light = lightOn ? { brightFt: Math.round(Number(bright)), dimFt: Math.round(Number(dim)), lit } : null;
  const lightOk = !lightOn || (Number.isInteger(Number(bright)) && Number.isInteger(Number(dim)) && Number(bright) + Number(dim) > 0);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (open.kind === 'upload') {
        const art = await uploadOwn(open.file, { name: name.trim(), category, place });
        onClose(art);
        return;
      }
      const m = open.m;
      const change: SceneIntent & { type: 'image.set' } = { type: 'image.set', id: m.id };
      if (name.trim() !== (m.name ?? '')) change.name = name.trim();
      if (look !== (m.look === 'token' ? 'token' : 'picture')) change.look = look;
      if (sw !== m.w || sh !== m.h) [change.w, change.h] = [sw, sh];
      if (!token && layer !== (m.layer === 'over' ? 'over' : 'floor')) change.layer = layer;
      if (scenery !== !!m.scenery) change.scenery = scenery;
      if (hidden !== !!m.hidden) change.hidden = hidden;
      if (JSON.stringify(light) !== JSON.stringify(m.light ?? null)) change.light = light;
      if (Object.keys(change).length > 2 && submit && !(await submit(change))) {
        setError('Not saved: the reason shows at the top of the map.');
        return;
      }
      if (own && asDefault) await setOwn(own.art, { name: name.trim(), category, place });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /* The preview, the picture's box fitted in a square. */
  const box = 200;
  const k = box / Math.max(sw, sh);
  const [pw, ph] = [Math.max(8, sw * k), Math.max(8, sh * k)];

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal picture-dialog"
        role="dialog"
        aria-label={piece ? 'Picture properties' : 'Upload a picture'}
        onSubmit={(e) => {
          e.preventDefault();
          if (sizeOk && lightOk && !busy) void save();
        }}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <h2>{piece ? 'Picture properties' : 'Upload a picture'}</h2>
        <div className="picture-dialog-body">
          <div className="picture-dialog-side">
            <div className="picture-preview" style={{ width: box, height: box }}>
              <div className={`picture-preview-box ${token ? 'token' : ''}`} style={{ width: pw, height: ph }}>
                <img src={url} alt="" draggable={false} />
                {cells && (
                  <div className="picture-preview-cells" style={{ gridTemplateColumns: `repeat(${cells.cols}, 1fr)` }} aria-hidden="true">
                    {Array.from(cells.bits, (b, i) => (
                      <span key={i} className={b ? 'on' : ''} />
                    ))}
                  </div>
                )}
              </div>
            </div>
            <p className="muted small">
              {token
                ? 'A token stands on the squares like a creature.'
                : scenery
                  ? 'Scenery stays put in play; you move it from the Map tab.'
                  : 'Green: the squares it takes up when carried, worked out from what is drawn.'}
              {open.kind === 'upload' && ' PNG, WebP, JPEG or SVG, up to 256 KB.'}
            </p>
          </div>
          <div className="picture-dialog-fields">
            <label className="effect-field">
              Name
              <input autoFocus value={name} maxLength={IMAGE_LIMITS.name} onChange={(e) => setName(e.currentTarget.value)} />
            </label>
            {(open.kind === 'upload' || own) && (
              <label className="effect-field">
                Kind
                <select
                  value={category}
                  onChange={(e) => {
                    const c = e.currentTarget.value as PictureCategory;
                    setCategory(c);
                    /* A new picture's scenery follows its kind until set by hand. */
                    if (open.kind === 'upload' && !sceneryTouched) setScenery(sceneryByCategory(c));
                  }}
                >
                  {PICTURE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_NAMES[c]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="effect-field">
              Look
              <Seg
                value={look}
                set={(v) => setLook(v as 'picture' | 'token')}
                options={[
                  ['picture', 'Picture', 'Drawn as it is, any size, turned any way'],
                  ['token', 'Token', 'A round token with its name under it, standing on the squares like a creature'],
                ]}
              />
            </div>
            <div className="effect-field">
              Size
              {token ? (
                <select
                  value={side}
                  onChange={(e) => {
                    setW(e.currentTarget.value);
                    setH(e.currentTarget.value);
                  }}
                >
                  {TOKEN_SIDES.map((ft) => (
                    <option key={ft} value={ft}>
                      {ft} ft
                    </option>
                  ))}
                </select>
              ) : (
                <span className="picture-size">
                  <input
                    type="number"
                    min={IMAGE_LIMITS.minFt}
                    max={IMAGE_LIMITS.maxFt}
                    step={0.5}
                    value={w}
                    aria-label="Width in feet"
                    onChange={(e) => setW(e.currentTarget.value)}
                  />
                  ×
                  <input
                    type="number"
                    min={IMAGE_LIMITS.minFt}
                    max={IMAGE_LIMITS.maxFt}
                    step={0.5}
                    value={h}
                    aria-label="Height in feet"
                    onChange={(e) => setH(e.currentTarget.value)}
                  />
                  ft
                </span>
              )}
            </div>
            {!token && (
              <div className="effect-field">
                Lies
                <Seg
                  value={layer}
                  set={(v) => setLayer(v as 'floor' | 'over')}
                  options={[
                    ['floor', 'On the floor', 'Under the creatures: a rug, a table, a cart'],
                    ['over', 'Overhead', 'Above the creatures, see-through over one: a roof, a canopy'],
                  ]}
                />
              </div>
            )}
            <div className="effect-field">
              Moves
              <Seg
                value={scenery ? 'scenery' : 'loose'}
                set={(v) => {
                  setSceneryTouched(true);
                  setScenery(v === 'scenery');
                }}
                options={[
                  ['loose', 'Loose', 'Dragged and carried about in play, and gathered with tokens'],
                  ['scenery', 'Scenery', 'Stays put in play; moved only from the Map tab'],
                ]}
              />
            </div>
            {piece && (
              <>
                <label className="hud-check">
                  <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.currentTarget.checked)} /> Hidden from players
                </label>
                <label className="hud-check" title="It lights the ground round it; anyone can light it or put it out (right-click it)">
                  <input type="checkbox" checked={lightOn} onChange={(e) => setLightOn(e.currentTarget.checked)} /> Gives light
                </label>
                {lightOn && (
                  <div className="hud-field hud-light">
                    <label>
                      Bright
                      <input type="number" min={0} max={120} step={5} value={bright} onChange={(e) => setBright(e.currentTarget.value)} />
                    </label>
                    <label>
                      Dim
                      <input type="number" min={0} max={120} step={5} value={dim} onChange={(e) => setDim(e.currentTarget.value)} />
                    </label>
                    <label className="check">
                      <input type="checkbox" checked={lit} onChange={(e) => setLit(e.currentTarget.checked)} />
                      Lit
                    </label>
                  </div>
                )}
                <div className="effect-field">
                  Order
                  <span className="picture-order">
                    <button type="button" disabled={!submit} onClick={() => void submit?.({ type: 'image.set', id: piece.id, to: 'front' })}>
                      To the front
                    </button>
                    <button type="button" disabled={!submit} onClick={() => void submit?.({ type: 'image.set', id: piece.id, to: 'back' })}>
                      To the back
                    </button>
                  </span>
                </div>
                {own && (
                  <label className="hud-check" title="Each time you place it from now on: its name, kind, size, look, layer and whether it is scenery">
                    <input type="checkbox" checked={asDefault} onChange={(e) => setAsDefault(e.currentTarget.checked)} /> Also make these its defaults
                  </label>
                )}
              </>
            )}
            {open.kind === 'upload' && <p className="muted small">These are its defaults each time you place it; you can change any of them on the map.</p>}
          </div>
        </div>
        {error && <p className="error small">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={() => onClose()}>
            Cancel
          </button>
          <button className="primary" disabled={!sizeOk || !lightOk || busy}>
            {open.kind === 'upload' ? (busy ? 'Sending…' : 'Add to my pictures') : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Seg<T extends string>({ value, set, options }: { value: T; set(v: T): void; options: [T, string, string][] }) {
  return (
    <span className="seg" role="radiogroup">
      {options.map(([v, label, title]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} title={title} className={value === v ? 'on' : ''} onClick={() => set(v)}>
          {label}
        </button>
      ))}
    </span>
  );
}
