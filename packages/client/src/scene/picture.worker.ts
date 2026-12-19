/*
 * Pixels made a PNG away from the page: the fog changes while tokens walk,
 * and encoding it on the page's own thread stalled the board for as much as
 * a sixth of a second each time.
 */

export interface PictureJob {
  seq: number;
  width: number;
  height: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

export interface PictureDone {
  seq: number;
  blob: Blob | null;
}

self.onmessage = async (e: MessageEvent<PictureJob>) => {
  const { seq, width, height, pixels } = e.data;
  let blob: Blob | null = null;
  try {
    const cv = new OffscreenCanvas(width, height);
    cv.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0);
    blob = await cv.convertToBlob({ type: 'image/png' });
  } catch {
    /* none: the page keeps the picture it has */
  }
  self.postMessage({ seq, blob } satisfies PictureDone);
};
