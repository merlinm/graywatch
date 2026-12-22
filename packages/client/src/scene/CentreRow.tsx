/* A toolbar whose middle item stands in the exact middle of its bar (the GM's rules engine on the map). */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Three parts: `left`, `centre` and `right`. While there is room it is lifted out of the bar's flow and placed
 * so that `centre` is in the very middle of the bar; where it would run into what is
 * beside it in the bar (a long campaign name, a narrow window), it stays in line after them as before.
 */
export function CentreRow({
  className,
  label,
  left,
  centre,
  right,
}: {
  className: string;
  label: string;
  left: ReactNode;
  centre: ReactNode;
  right: ReactNode;
}) {
  const row = useRef<HTMLSpanElement>(null);
  /* Where its left edge goes in the bar while centred; null: in line. */
  const [at, setAt] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = row.current;
    const bar = el?.parentElement;
    if (!el || !bar) return;
    const fit = () => {
      const [l, c, r] = [...el.children].map((k) => (k as HTMLElement).getBoundingClientRect().width);
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      const b = bar.getBoundingClientRect();
      const from = b.left + b.width / 2 - (c ?? 0) / 2 - gap - (l ?? 0);
      const to = from + (l ?? 0) + (c ?? 0) + (r ?? 0) + 2 * gap;
      let before = b.left;
      let after = b.right;
      let past = false;
      for (const k of bar.children) {
        if (k === el) past = true;
        else if (!k.classList.contains('spacer')) {
          const q = k.getBoundingClientRect();
          if (q.width === 0) continue;
          if (past) after = Math.min(after, q.left);
          else before = Math.max(before, q.right);
        }
      }
      const left = from >= before + 12 && to <= after - 12 ? Math.round((from - b.left) * 10) / 10 : null;
      setAt((was) => (was === left ? was : left));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(bar);
    for (const k of bar.children) watch.observe(k);
    return () => watch.disconnect();
  });
  return (
    <span
      ref={row}
      className={`${className} centre-row${at === null ? '' : ' centred'}`}
      style={at === null ? undefined : { left: at }}
      role="toolbar"
      aria-label={label}
    >
      <span className="centre-side">{left}</span>
      {centre}
      <span className="centre-side">{right}</span>
    </span>
  );
}
