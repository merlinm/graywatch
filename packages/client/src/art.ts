/* Token and map pictures: where each kind lives, and uploading one. */

/**
 * builtin/<file> ships with the client (public/art); c<n> is one of the
 * campaign's images; p<n> is one of a character's own (its portrait), so
 * it needs the character's id.
 */
export function artUrl(art: string, campaignId: number | null, characterId?: string | number): string {
  if (art.startsWith('builtin/')) return `/art/${art.slice(8)}`;
  if (art.startsWith('m')) return `/api/campaigns/${campaignId}/map-pictures/${art.slice(1).replace('.', '/')}`;
  if (art.startsWith('p')) return `/api/characters/${characterId}/pictures/${art.slice(1)}`;
  return `/api/campaigns/${campaignId}/assets/${art.slice(1)}`;
}

/**
 * A small copy for lists: the built-in map pictures come with one
 * (map-<id>.thumb.webp); the server makes one of an uploaded map picture (?thumb).
 */
export const thumbUrl = (url: string) =>
  /^\/art\/map-[\w-]+\.webp$/.test(url)
    ? url.replace(/\.webp$/, '.thumb.webp')
    : /^\/api\/(maps\/\d+\/\d+\/picture|campaigns\/\d+\/(map-pictures\/\d+\/\d+|assets\/\d+))$/.test(url)
      ? url + '?thumb'
      : url;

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
    input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
