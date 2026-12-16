/*
 * A list that scrolls without a bare scrollbar: gilt arrows at its top and
 * bottom, shown only when there is more that way, and the edges fade where
 * it goes on. The wheel, touch and the keyboard scroll it as ever.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

export function Scroller({ className, label, children }: { className?: string; label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ up: false, down: false });
  const measure = useCallback(() => {
    const b = box.current;
    if (!b) return;
    const up = b.scrollTop > 2;
    const down = b.scrollTop + b.clientHeight < b.scrollHeight - 2;
    setMore((m) => (m.up === up && m.down === down ? m : { up, down }));
  }, []);
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    for (const c of Array.from(b.children)) ro.observe(c);
    return () => ro.disconnect();
  }, [measure, children]);
  const step = (dir: 1 | -1) => box.current?.scrollBy({ top: dir * box.current.clientHeight * 0.8, behavior: 'smooth' });
  return (
    <div className={`scroller ${more.up ? 'more-up' : ''} ${more.down ? 'more-down' : ''} ${className ?? ''}`}>
      <button type="button" className="scroller-arrow up" aria-label={`Scroll ${label} up`} tabIndex={-1} hidden={!more.up} onClick={() => step(-1)}>
        <svg viewBox="0 0 24 12" aria-hidden="true">
          <path d="M3 10l9-7 9 7" />
        </svg>
      </button>
      <div ref={box} className="scroller-box" onScroll={measure}>
        {children}
      </div>
      <button type="button" className="scroller-arrow down" aria-label={`Scroll ${label} down`} tabIndex={-1} hidden={!more.down} onClick={() => step(1)}>
        <svg viewBox="0 0 24 12" aria-hidden="true">
          <path d="M3 2l9 7 9-7" />
        </svg>
      </button>
    </div>
  );
}
