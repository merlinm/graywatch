/*
 * Lore text: the little Markdown the book viewer shows. Headings (#, ##, ###),
 * paragraphs, *italic* and **bold**, set-apart text (>), lists (- and 1.) and
 * scene breaks (---). An italic paragraph right under the title is its
 * epigraph. Lines inside set-apart text keep their breaks (letters, verse),
 * except a long line, which was only wrapped and runs on into the next;
 * lines of a paragraph run together.
 */

import { Fragment, type ReactNode } from 'react';

/* A line this long inside set-apart text was wrapped by its writer, not broken on purpose. */
const WRAPPED = 90;

export type LoreBlock =
  | { kind: 'h'; level: 1 | 2 | 3; text: string }
  | { kind: 'p'; text: string; epigraph?: boolean }
  | { kind: 'quote'; paras: string[][] }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'hr' };

/** Splits lore text into blocks. */
export function parseLore(src: string): LoreBlock[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: LoreBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const t = line.trim();
    if (!t) {
      i++;
      continue;
    }
    const h = /^(#{1,3})\s+(.*?)\s*#*$/.exec(t);
    if (h) {
      out.push({ kind: 'h', level: h[1]!.length as 1 | 2 | 3, text: h[2]! });
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      out.push({ kind: 'hr' });
      i++;
      continue;
    }
    if (t.startsWith('>')) {
      /* Set-apart text: paragraphs split by blank > lines; each keeps its line breaks. */
      const paras: string[][] = [[]];
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        const inner = lines[i]!.trim().replace(/^>\s?/, '');
        const para = paras.at(-1)!;
        if (!inner.trim()) {
          if (para.length) paras.push([]);
        } else if (para.length && para.at(-1)!.length >= WRAPPED) para[para.length - 1] += ` ${inner.trim()}`;
        else para.push(inner);
        i++;
      }
      out.push({ kind: 'quote', paras: paras.filter((p) => p.length) });
      continue;
    }
    const li = /^([-*+]|\d+[.)])\s+/;
    if (li.test(t)) {
      const ordered = /^\d/.test(t);
      const items: string[] = [];
      while (i < lines.length) {
        const l = lines[i]!;
        const lt = l.trim();
        if (li.test(lt) && /^\d/.test(lt) === ordered) items.push(lt.replace(li, ''));
        else if (lt && /^\s{2,}/.test(l) && items.length) items[items.length - 1] += ` ${lt}`;
        else break;
        i++;
      }
      out.push({ kind: 'list', ordered, items });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length) {
      const lt = lines[i]!.trim();
      if (!lt || /^(#{1,3}\s|>|[-*+]\s|\d+[.)]\s|-{3,}$)/.test(lt)) break;
      para.push(lt);
      i++;
    }
    const text = para.join(' ');
    const epigraph = out.length === 1 && out[0]!.kind === 'h' && out[0]!.level === 1 && /^\*[^*].*\*$|^_[^_].*_$/.test(text);
    out.push({ kind: 'p', text: epigraph ? text.slice(1, -1) : text, ...(epigraph ? { epigraph } : {}) });
  }
  return out;
}

/** *italic*, _italic_ and **bold**, nested once. */
export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])/g;
  let last = 0;
  let k = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<b key={k++}>{inline(m[1])}</b>);
    else out.push(<i key={k++}>{inline(m[2] ?? m[3]!)}</i>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function LoreBlocks({ blocks }: { blocks: LoreBlock[] }) {
  return (
    <>
      {blocks.map((b, n) => {
        switch (b.kind) {
          case 'h':
            return b.level === 1 ? <h1 key={n}>{inline(b.text)}</h1> : b.level === 2 ? <h2 key={n}>{inline(b.text)}</h2> : <h3 key={n}>{inline(b.text)}</h3>;
          case 'p':
            return (
              <p key={n} className={b.epigraph ? 'epigraph' : undefined}>
                {inline(b.text)}
              </p>
            );
          case 'quote':
            return (
              <blockquote key={n}>
                {b.paras.map((p, j) => (
                  <p key={j}>
                    {p.map((l, x) => (
                      <Fragment key={x}>
                        {x > 0 && <br />}
                        {inline(l)}
                      </Fragment>
                    ))}
                  </p>
                ))}
              </blockquote>
            );
          case 'list': {
            const items = b.items.map((it, j) => <li key={j}>{inline(it)}</li>);
            return b.ordered ? <ol key={n}>{items}</ol> : <ul key={n}>{items}</ul>;
          }
          case 'hr':
            return (
              <div key={n} className="scene-break" aria-hidden>
                ❦
              </div>
            );
        }
      })}
    </>
  );
}
