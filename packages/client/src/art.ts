/* Token and map pictures: where each kind lives, and uploading one. */

/**
 * builtin/<file> ships with the client (public/art); c<n> is one of the
 * campaign's images; p<n> is one of a character's own (its portrait), so
 * it needs the character's id; a<account>.<n> is a picture placed on one
 * of that account's library maps.
 */
export function artUrl(art: string, campaignId: number | null, characterId?: string | number): string {
  if (art.startsWith('builtin/')) return `/art/${art.slice(8)}`;
  if (/^a\d+\.\d+$/.test(art)) return `/api/images/${art.slice(1).replace('.', '/')}`;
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

/**
 * A token picture made small enough to send: the server keeps a 256 px
 * square, so anything over 512 KB is drawn here at 512 px on its short side
 * (as WebP, or PNG where the browser cannot write WebP; either keeps
 * transparency). A phone photo of several MB goes up as a few hundred KB.
 * An SVG, or a file the browser cannot read, goes as it is.
 */
export async function tokenFile(file: File): Promise<File> {
  if (file.type === 'image/svg+xml' || file.size <= 512 << 10) return file;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return file;
  }
  const k = Math.min(1, 512 / Math.min(bmp.width, bmp.height), 2048 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.9));
  if (!blob || blob.size >= file.size) return file;
  const ext = blob.type === 'image/webp' ? 'webp' : 'png';
  return new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.${ext}`, { type: blob.type });
}
