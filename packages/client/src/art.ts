/* Token pictures: where each kind lives, and the short label drawn when there is none. */

import { numbered } from '@graywatch/engine';

/** builtin/<file> ships with the client (public/art); c<n> is one of the campaign's images. */
export function artUrl(art: string, campaignId: number): string {
  return art.startsWith('builtin/') ? `/art/${art.slice(8)}` : `/api/campaigns/${campaignId}/assets/${art.slice(1)}`;
}

export const libraryArtUrl = (assetId: number) => `/api/library/assets/${assetId}`;

/** "Goblin" → "Go"; "Goblin #2" → "G2". */
export function tokenLabel(name: string): string {
  const { base, n } = numbered(name);
  return n > 1 || /#\d+$/.test(name) ? `${base.slice(0, 1)}${n}` : base.slice(0, 2);
}

/** Sends a picture file; the server answers with its new id. */
export async function upload<T>(path: string, file: File): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    body: file,
    headers: { 'content-type': file.type || 'application/octet-stream' },
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? res.statusText);
  return data as T;
}

/** Opens the file picker for one picture; null if cancelled. */
export function pickImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
