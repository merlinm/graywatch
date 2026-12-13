/*
 * Lore on screen: text as a book (two pages side by side on a wide screen,
 * one on a narrow one; ◀ ▶ and the arrow keys turn the pages), a picture
 * full screen. Escape or a click outside closes it.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, lorePictureUrl, type Lore } from '../api';
import { LoreBlocks, parseLore } from './LoreText';

/** What the viewer needs of a piece of lore: the rest (its text) it reads itself. */
export interface LoreRef {
  id: number;
  title: string;
  kind: 'text' | 'image';
  updated?: string;
}

export function LoreViewer({ campaignId, lore, onClose }: { campaignId: number; lore: LoreRef; onClose(): void }) {
  const [body, setBody] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (lore.kind !== 'text') return;
    let live = true;
    api<Lore>('GET', `/campaigns/${campaignId}/lore/${lore.id}`)
      .then((l) => live && setBody(l.body ?? ''))
      .catch((err) => live && setError((err as Error).message));
    return () => {
      live = false;
    };
  }, [campaignId, lore.id, lore.kind, lore.updated]);
  /* Escape closes it, before anything else on the page hears the key. */
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  return (
    <div className="lore-overlay" role="dialog" aria-modal="true" aria-label={lore.title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <button className="lore-close" aria-label="Close" onClick={onClose}>
        ✕
      </button>
      {lore.kind === 'image' ? (
        <figure className="lore-picture" onClick={(e) => e.target === e.currentTarget && onClose()}>
          <img src={lorePictureUrl(campaignId, lore.id, lore.updated)} alt={lore.title} />
          <figcaption>{lore.title}</figcaption>
        </figure>
      ) : error ? (
        <p className="lore-error">{error}</p>
      ) : body === null ? (
        <p className="lore-loading">Opening…</p>
      ) : (
        <Book body={body} />
      )}
    </div>
  );
}

const GAP = 64;

/** Text laid out in pages by the browser's own columns: one column a page, a spread of two on a wide screen. */
function Book({ body }: { body: string }) {
  const blocks = useMemo(() => parseLore(body), [body]);
  const view = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [pages, setPages] = useState(1);
  const [first, setFirst] = useState(0);
  /* Two pages side by side when the window is wide enough for them. */
  const [two, setTwo] = useState(() => window.innerWidth >= 1000);
  useEffect(() => {
    const fit = () => setTwo(window.innerWidth >= 1000);
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  const step = two ? 2 : 1;
  const pageW = two ? (size.w - GAP) / 2 : size.w;

  useLayoutEffect(() => {
    const el = view.current;
    if (!el) return;
    const fit = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  /* How many pages the text took: where its end landed. */
  useLayoutEffect(() => {
    if (!flow.current || !end.current || !pageW) return;
    const x = end.current.getBoundingClientRect().left - flow.current.getBoundingClientRect().left;
    const n = Math.max(1, Math.floor(x / (pageW + GAP)) + 1);
    setPages(n);
    setFirst((f) => Math.min(f - (f % step), Math.max(0, n - 1 - ((n - 1) % step))));
  }, [blocks, pageW, size.h, step]);

  const turn = useCallback(
    (d: number) =>
      setFirst((f) => {
        const next = f + d * step;
        return next < 0 || next >= pages ? f : next;
      }),
    [pages, step],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [turn]);

  const last = Math.min(pages, first + step);
  return (
    <div className={`lore-book ${two ? 'spread' : 'single'}`}>
      <div className="lore-pages" ref={view}>
        <div
          ref={flow}
          className="lore-flow"
          style={{ columnWidth: pageW || undefined, columnGap: GAP, height: size.h || undefined, transform: `translateX(${-first * (pageW + GAP)}px)` }}
        >
          <LoreBlocks blocks={blocks} />
          <span ref={end} className="lore-end" />
        </div>
        {two && <div className="lore-gutter" aria-hidden />}
      </div>
      <div className="lore-turn">
        <button aria-label="Previous page" disabled={first === 0} onClick={() => turn(-1)}>
          ◀
        </button>
        <span className="muted">
          {first + 1 === last ? `page ${last}` : `pages ${first + 1}–${last}`} of {pages}
        </span>
        <button aria-label="Next page" disabled={first + step >= pages} onClick={() => turn(1)}>
          ▶
        </button>
      </div>
    </div>
  );
}
