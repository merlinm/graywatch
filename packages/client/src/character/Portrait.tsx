/*
 * A character's picture: the same one on its sheet, its edit page and as
 * its token on every map. Clicking it (for those who may) picks a new one;
 * without one it shows the character's initial.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { CharacterIntent } from '@graywatch/engine';
import { artUrl, pickImage, upload } from '../art';
import { PortraitFx } from './PortraitFx';

interface Props {
  characterId: number;
  art: string | null | undefined;
  name: string;
  /** Diameter in px. */
  size: number;
  /** Sends the intent; resolves to an error message, or null when done. Left out: the picture cannot be changed here. */
  submit?: (intent: CharacterIntent) => Promise<string | null>;
  /** The effect around it (PortraitFx), if any. */
  fx?: string | null | undefined;
}

/**
 * Picking, framing, uploading and setting (or removing) the picture, shared
 * by the round portrait and the token card. A picture picked (or the one
 * there, to adjust) opens the cropper first; what is uploaded is its square.
 */
function usePicture(characterId: number, art: string | null | undefined, submit: Props['submit']) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [framing, setFraming] = useState<{ src: string; local: boolean } | null>(null);
  const close = () => {
    if (framing?.local) URL.revokeObjectURL(framing.src);
    setFraming(null);
  };
  const send = async (file: File | null) => {
    if (!submit) return;
    setBusy(true);
    setError(null);
    try {
      const next = file ? (await upload<{ art: string }>(`/characters/${characterId}/pictures`, file)).art : null;
      if (next !== (art ?? null)) setError(await submit({ type: 'character.portrait', art: next }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const pick = async () => {
    const file = await pickImage();
    if (!file) return;
    if (framing?.local) URL.revokeObjectURL(framing.src);
    setFraming({ src: URL.createObjectURL(file), local: true });
  };
  const change = async (remove: boolean) => {
    if (!submit) return;
    if (remove) return send(null);
    await pick();
  };
  /* The picture there, framed anew. */
  const adjust = () => art && setFraming({ src: artUrl(art, null, characterId), local: false });
  const cropper = framing && (
    <PortraitCropper
      src={framing.src}
      onPickOther={() => void pick()}
      onCancel={close}
      onDone={(file) => {
        close();
        void send(file);
      }}
    />
  );
  return { busy, error, change, adjust, cropper };
}

/** The square kept, at this many pixels a side. */
const CROP_OUT = 512;
/** The round window it is framed in, in px. */
const CROP_VIEW = 260;

/** Frames a picture in a circle: drag to move it, the slider or the wheel to zoom; Use keeps the square under the circle. */
function PortraitCropper({ src, onCancel, onDone, onPickOther }: { src: string; onCancel: () => void; onDone: (f: File) => void; onPickOther: () => void }) {
  const img = useRef<HTMLImageElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  useEffect(() => {
    setSize(null);
    setZoom(1);
    setOff({ x: 0, y: 0 });
    setFailed(false);
  }, [src]);
  /* The picture covers the circle at zoom 1; it may not be moved off it. */
  const scale = size ? (CROP_VIEW / Math.min(size.w, size.h)) * zoom : 1;
  const clamp = (o: { x: number; y: number }, sc = scale) => {
    if (!size) return o;
    const mx = Math.max(0, (size.w * sc - CROP_VIEW) / 2);
    const my = Math.max(0, (size.h * sc - CROP_VIEW) / 2);
    return { x: Math.min(mx, Math.max(-mx, o.x)), y: Math.min(my, Math.max(-my, o.y)) };
  };
  const setZoomTo = (z: number) => {
    const nz = Math.min(4, Math.max(1, z));
    if (!size) return setZoom(nz);
    const sc = (CROP_VIEW / Math.min(size.w, size.h)) * nz;
    setZoom(nz);
    setOff((o) => clamp({ x: (o.x * nz) / zoom, y: (o.y * nz) / zoom }, sc));
  };
  const down = (e: ReactPointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (d) setOff(clamp({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y }));
  };
  const use = () => {
    if (!size || !img.current) return;
    const k = CROP_OUT / CROP_VIEW;
    const c = document.createElement('canvas');
    c.width = c.height = CROP_OUT;
    const g = c.getContext('2d')!;
    g.drawImage(
      img.current,
      (CROP_VIEW / 2 - (size.w * scale) / 2 + off.x) * k,
      (CROP_VIEW / 2 - (size.h * scale) / 2 + off.y) * k,
      size.w * scale * k,
      size.h * scale * k,
    );
    c.toBlob((b) => b && onDone(new File([b], 'portrait.webp', { type: b.type || 'image/webp' })), 'image/webp', 0.9);
  };
  return (
    <div className="hp-backdrop centered" onClick={onCancel}>
      <div className="hp-modal crop-modal" role="dialog" aria-label="Frame the portrait" onClick={(e) => e.stopPropagation()}>
        <h2>Frame the portrait</h2>
        <p className="muted small">Drag to centre it; zoom with the slider or the wheel. The circle is what shows on the sheet and on the map.</p>
        <div
          className="crop-view"
          style={{ width: CROP_VIEW, height: CROP_VIEW }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={() => (drag.current = null)}
          onWheel={(e) => setZoomTo(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))}
        >
          <img
            ref={img}
            src={src}
            alt=""
            draggable={false}
            onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth || CROP_VIEW, h: e.currentTarget.naturalHeight || CROP_VIEW })}
            onError={() => setFailed(true)}
            style={
              size
                ? {
                    width: size.w * scale,
                    height: size.h * scale,
                    left: CROP_VIEW / 2 - (size.w * scale) / 2 + off.x,
                    top: CROP_VIEW / 2 - (size.h * scale) / 2 + off.y,
                  }
                : { visibility: 'hidden' }
            }
          />
        </div>
        {failed && <p className="error small">That picture could not be opened.</p>}
        <label className="crop-zoom">
          <span>Zoom</span>
          <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoomTo(Number(e.target.value))} />
        </label>
        <div className="row-actions crop-actions">
          <button type="button" onClick={onPickOther}>
            Another picture…
          </button>
          <span className="crop-gap" />
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="primary" disabled={!size || failed} onClick={use}>
            Use
          </button>
        </div>
      </div>
    </div>
  );
}

export function Portrait({ characterId, art, name, size, submit, fx }: Props) {
  const { busy, error, change, cropper } = usePicture(characterId, art, submit);
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  const face = art ? <img src={artUrl(art, null, characterId)} alt="" draggable={false} /> : <span aria-hidden="true">{initial}</span>;
  return (
    <div className="portrait-wrap">
      <PortraitFx fx={fx}>
        {submit ? (
          <button
            type="button"
            className={`portrait${busy ? ' busy' : ''}`}
            style={{ width: size, height: size, fontSize: size * 0.45 }}
            onClick={() => void change(false)}
            disabled={busy}
            title={art ? 'Change picture (also its token on the map)' : 'Add a picture (also its token on the map)'}
            aria-label={art ? `Change ${name}'s picture` : `Add a picture of ${name}`}
          >
            {face}
            <span className="portrait-edit">{art ? 'change' : 'add'}</span>
          </button>
        ) : (
          <div className="portrait" style={{ width: size, height: size, fontSize: size * 0.45 }}>
            {face}
          </div>
        )}
      </PortraitFx>
      {submit && art && (
        <button
          type="button"
          className="portrait-remove"
          onClick={() => void change(true)}
          disabled={busy}
          title="Remove picture"
          aria-label={`Remove ${name}'s picture`}
        >
          ×
        </button>
      )}
      {error && (
        <span className="error portrait-error" role="alert">
          {error}
        </span>
      )}
      {cropper}
    </div>
  );
}

/**
 * The picture as a card, as the home page's "Click to create" ones: a grey
 * token with a plus until a picture is added, then the picture itself.
 */
export function TokenCard({ characterId, art, name, submit, fx }: Omit<Props, 'size'> & { submit: NonNullable<Props['submit']> }) {
  const { busy, error, change, adjust, cropper } = usePicture(characterId, art, submit);
  return (
    <div className="token-card-wrap">
      <button
        type="button"
        className={`token-card${art ? ' has-art' : ''}`}
        disabled={busy}
        onClick={() => void change(false)}
        aria-label={art ? `Change ${name}'s portrait` : `Add a portrait of ${name}`}
      >
        <PortraitFx fx={fx}>
          <span className="token-card-face">{art ? <img src={artUrl(art, null, characterId)} alt="" draggable={false} /> : '+'}</span>
        </PortraitFx>
        <b>{busy ? 'Uploading…' : art ? 'Change portrait' : 'Add a portrait'}</b>
        <span className="token-card-sub">on the sheet, and its token on every map</span>
      </button>
      {art && (
        <span className="token-card-links">
          <button type="button" className="link" disabled={busy} onClick={adjust}>
            Adjust framing
          </button>
          <button type="button" className="link" disabled={busy} onClick={() => void change(true)}>
            Remove
          </button>
        </span>
      )}
      {error && (
        <span className="error small" role="alert">
          {error}
        </span>
      )}
      {cropper}
    </div>
  );
}
