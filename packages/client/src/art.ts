/* Token and map pictures: where each kind lives, and uploading one. */

/** builtin/<file> ships with the client (public/art); c<n> is one of the campaign's images. */
export function artUrl(art: string, campaignId: number): string {
  return art.startsWith('builtin/') ? `/art/${art.slice(8)}` : `/api/campaigns/${campaignId}/assets/${art.slice(1)}`;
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
