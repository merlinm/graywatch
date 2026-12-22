/*
 * One dialog for a picture's properties: adding one of the GM's own to the
 * library (how it is placed each time), or a picture already on a map (that
 * one alone, and, for one of the GM's own, its library defaults too). The
 * preview shows the squares it takes up when carried, worked out from what
 * is drawn; a repeating one, its tiles.
 */

import { presetEffect, readShape, TILE_FT, TOKEN_SIDES, tokenSide, IMAGE_LIMITS, type MapImage, type PicturePlace, type SceneIntent } from '@graywatch/engine';
import { useEffect, useMemo, useState } from 'react';
import { startSize } from '../scene/MapImages';
import { shapeOfArt } from '../scene/pieceShape';
import { isCloudArt } from '../scene/GroundArt';
import { EffectFields, effectDraft, effectOf } from './AreaFields';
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
  /* Repeats in tiles this many feet a side; 0: drawn once. */
  const [tile, setTile] = useState(piece?.tile ?? 0);
  const [tileTouched, setTileTouched] = useState(false);
  /* As ground: its shape, whether walls stop it, its edge, and what it does. */
  const [area, setArea] = useState<'rect' | 'circle' | 'cone'>(piece?.area ?? 'rect');
  const [spreads, setSpreads] = useState(!!piece?.spreads);
  const [ragged, setRagged] = useState(!!piece?.ragged);
  const [acts, setActs] = useState(!!piece?.effect);
  const [draft, setDraft] = useState(() => effectDraft(piece ? (piece.effect ?? presetEffect(piece.art)) : null));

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
  const tiled = !token && tile > 0;
  /* Gas, smoke or fog is a cloud over its area, never tiles. */
  const cloud = tiled && !!piece && isCloudArt(piece.art);
  const [wf, hf] = [Number(w), Number(h)];
  const sizeOk = token || (wf >= IMAGE_LIMITS.minFt && hf >= IMAGE_LIMITS.minFt && wf <= IMAGE_LIMITS.maxFt && hf <= IMAGE_LIMITS.maxFt);
  const side = tokenSide(Math.max(wf || 5, hf || 5));
  const [sw, sh] = token ? [side, side] : sizeOk ? [clampFt(wf), clampFt(hf)] : [1, 1];

  /* The shape it takes up, worked out from its art as it lies (a token: all its disc). */
  const [shape, setShape] = useState<string | null>(null);
  useEffect(() => {
    if (token || tiled || !sizeOk) return setShape(null);
    let live = true;
    void shapeOfArt(url, sw, sh).then((s) => live && setShape(s));
    return () => void (live = false);
  }, [url, sw, sh, token, tiled, sizeOk]);
  const cells = useMemo(() => readShape(shape ?? undefined), [shape]);

  const place: PicturePlace = { w: sw, h: sh, look, ...(token ? {} : { layer }), scenery, ...(tiled ? { tile } : {}) };
  const light = lightOn ? { brightFt: Math.round(Number(bright)), dimFt: Math.round(Number(dim)), lit } : null;
  const effect = tiled && acts ? effectOf(draft, name.trim() || 'Ground') : null;
  const effectOk = !tiled || !acts || !!effect;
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
      if ((tiled ? tile : 0) !== (m.tile ?? 0)) change.tile = tiled ? tile : null;
      if (tiled) {
        if (area !== (m.area ?? 'rect')) change.area = area === 'rect' ? null : area;
        if (spreads !== !!m.spreads) change.spreads = spreads;
        if (ragged !== !!m.ragged) change.ragged = ragged;
        if (JSON.stringify(effect) !== JSON.stringify(m.effect ? effectOf(effectDraft(m.effect), m.effect.name) : null)) change.effect = effect;
      }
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

  /* The preview, the picture's box fitted in a square; a new repeating one, three tiles by three. */
  const box = 200;
  const [vw, vh] = tiled && !piece ? [tile * 3, tile * 3] : [sw, sh];
  const k = box / Math.max(vw, vh);
  const [pw, ph] = [Math.max(8, vw * k), Math.max(8, vh * k)];
  /* A repeating one's tiles lie as on the map: lined up with its top left corner. */
  const tileAt = (c: number, len: number) => -((((piece ? c - len / 2 : 0) % tile) + tile) % tile) * k;

  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal picture-dialog"
        role="dialog"
        aria-label={piece ? 'Picture properties' : 'Upload a picture'}
        onSubmit={(e) => {
          e.preventDefault();
          if (sizeOk && lightOk && effectOk && !busy) void save();
        }}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <h2>{piece ? 'Picture properties' : 'Upload a picture'}</h2>
        {piece?.source && (
          <p className="picture-source small">
            <span>
              Laid by {piece.source.name}.{' '}
              {piece.source.kept
                ? 'Kept: it stays when the spell ends.'
                : piece.source.effectId
                  ? 'It goes when the spell ends; removing it ends the spell.'
                  : 'It stays, but is not saved with the map unless you keep it.'}
            </span>
            <button type="button" disabled={!submit} onClick={() => void submit?.({ type: 'image.keep', id: piece.id, keep: !piece.source!.kept })}>
              {piece.source.kept ? 'Don’t keep' : 'Keep'}
            </button>
          </p>
        )}
        <div className="picture-dialog-body">
          <div className="picture-dialog-side">
            <div className="picture-preview" style={{ width: box, height: box }}>
              <div className={`picture-preview-box ${token ? 'token' : ''}`} style={{ width: pw, height: ph }}>
                {tiled && !cloud ? (
                  <div
                    className="picture-preview-tiles"
                    data-testid="tile-preview"
                    style={{
                      backgroundImage: `url("${url}")`,
                      backgroundSize: `${tile * k}px ${tile * k}px`,
                      backgroundPosition: `${tileAt(piece?.x ?? 0, sw)}px ${tileAt(piece?.y ?? 0, sh)}px`,
                    }}
                  />
                ) : (
                  <img src={url} alt="" draggable={false} />
                )}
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
                : cloud
                  ? 'A cloud drifting over its area, in any shape. A very large one lies still.'
                  : tiled
                    ? `It repeats every ${tile} ft to cover its area, never stretched: drag out an area to place it, and pull any side for more or less.`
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
                    /* A new picture's scenery follows its kind until set by hand, and ground repeats. */
                    if (open.kind === 'upload' && !sceneryTouched) setScenery(sceneryByCategory(c));
                    if (open.kind === 'upload' && !tileTouched) setTile(c === 'ground' ? 5 : 0);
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
                  [
                    'token',
                    'Token',
                    tiled ? 'A repeating picture is never a token' : 'A round token with its name under it, standing on the squares like a creature',
                  ],
                ]}
                disabled={tiled ? ['token'] : []}
              />
            </div>
            {!token && !cloud && (
              <label className="effect-field">
                Repeats
                <select
                  value={tile}
                  onChange={(e) => {
                    const t = Number(e.currentTarget.value);
                    setTileTouched(true);
                    setTile(t);
                    /* A floor or a path is scenery, until set by hand. */
                    if (t && !sceneryTouched) setScenery(true);
                  }}
                  title="Laid in tiles to cover an area, the art never stretched; how big one tile of the art is on the map (5 ft for most)"
                >
                  <option value={0}>No: drawn once</option>
                  {Array.from({ length: TILE_FT.max - TILE_FT.min + 1 }, (_, i) => TILE_FT.min + i).map((ft) => (
                    <option key={ft} value={ft}>
                      Every {ft} ft
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!(tiled && !piece) && (
              <div className="effect-field">
                {tiled ? 'Covers' : 'Size'}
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
            )}
            {piece && tiled && (
              <>
                <div className="effect-field">
                  Shape
                  <Seg
                    value={area}
                    set={(v) => setArea(v as typeof area)}
                    options={[
                      ['rect', 'Rectangle', 'All its box: a narrow one is a line'],
                      ['circle', 'Circle', 'Round, filling its box'],
                      ['cone', 'Cone', 'From the middle of its lower side out to its upper one; turn it to point it'],
                    ]}
                  />
                </div>
                <label className="hud-check" title="It covers only the ground it can spread to from its middle (a cone, from its point), as Sleet Storm does">
                  <input type="checkbox" checked={spreads} onChange={(e) => setSpreads(e.currentTarget.checked)} /> Stops at walls
                </label>
                {!cloud && (
                  <label className="hud-check">
                    <input type="checkbox" checked={ragged} onChange={(e) => setRagged(e.currentTarget.checked)} /> Uneven edge
                  </label>
                )}
              </>
            )}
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
            {piece && tiled && (
              <>
                <label
                  className="hud-check"
                  title="The rules engine applies it to creatures whose middle is on it, in a fight or out of one; with the engine off it is only a picture"
                >
                  <input type="checkbox" checked={acts} onChange={(e) => setActs(e.currentTarget.checked)} /> Affects creatures on it
                </label>
                {acts && <EffectFields value={draft} set={setDraft} />}
                {!effectOk && <p className="error small">It does nothing yet, or a number or dice (such as 2d6) can’t be read.</p>}
                {hidden && acts && <p className="muted small">Hidden, it still harms creatures, but it slows no one: players would not know why.</p>}
              </>
            )}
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
          <button className="primary" disabled={!sizeOk || !lightOk || !effectOk || busy}>
            {open.kind === 'upload' ? (busy ? 'Sending…' : 'Add to my pictures') : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Seg<T extends string>({ value, set, options, disabled = [] }: { value: T; set(v: T): void; options: [T, string, string][]; disabled?: T[] }) {
  return (
    <span className="seg" role="radiogroup">
      {options.map(([v, label, title]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          title={title}
          className={value === v ? 'on' : ''}
          disabled={disabled.includes(v)}
          onClick={() => set(v)}
        >
          {label}
        </button>
      ))}
    </span>
  );
}
