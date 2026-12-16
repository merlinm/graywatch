/*
 * A character's picture: the same one on its sheet, its edit page and as
 * its token on every map. Clicking it (for those who may) picks a new one;
 * without one it shows the character's initial.
 */

import { useState } from 'react';
import type { CharacterIntent } from '@graywatch/engine';
import { artUrl, pickImage, upload } from '../art';

interface Props {
  characterId: number;
  art: string | null | undefined;
  name: string;
  /** Diameter in px. */
  size: number;
  /** Sends the intent; resolves to an error message, or null when done. Left out: the picture cannot be changed here. */
  submit?: (intent: CharacterIntent) => Promise<string | null>;
}

/** Picking, uploading and setting (or removing) the picture, shared by the round portrait and the token card. */
function usePicture(characterId: number, art: string | null | undefined, submit: Props['submit']) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = async (remove: boolean) => {
    if (!submit) return;
    const file = remove ? null : await pickImage();
    if (!remove && !file) return;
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
  return { busy, error, change };
}

export function Portrait({ characterId, art, name, size, submit }: Props) {
  const { busy, error, change } = usePicture(characterId, art, submit);
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  const face = art ? <img src={artUrl(art, null, characterId)} alt="" draggable={false} /> : <span aria-hidden="true">{initial}</span>;
  return (
    <div className="portrait-wrap">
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
    </div>
  );
}

/**
 * The picture as a card, as the home page's "Click to create" ones: a grey
 * token with a plus until a picture is added, then the picture itself.
 */
export function TokenCard({ characterId, art, name, submit }: Omit<Props, 'size'> & { submit: NonNullable<Props['submit']> }) {
  const { busy, error, change } = usePicture(characterId, art, submit);
  return (
    <div className="token-card-wrap">
      <button
        type="button"
        className={`token-card${art ? ' has-art' : ''}`}
        disabled={busy}
        onClick={() => void change(false)}
        aria-label={art ? `Change ${name}'s portrait` : `Add a portrait of ${name}`}
      >
        <span className="token-card-face">{art ? <img src={artUrl(art, null, characterId)} alt="" draggable={false} /> : '+'}</span>
        <b>{busy ? 'Uploading…' : art ? 'Change portrait' : 'Add a portrait'}</b>
        <span className="token-card-sub">on the sheet, and its token on every map</span>
      </button>
      {art && (
        <button type="button" className="link token-card-remove" disabled={busy} onClick={() => void change(true)}>
          Remove picture
        </button>
      )}
      {error && (
        <span className="error small" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
