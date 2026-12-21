/*
 * Uploaded SVG pictures, kept as SVG (sharp at any zoom) once cleaned.
 *
 * A picture on a map is drawn by the browser as an image, where no script
 * runs and nothing is fetched; but its address can be opened on its own,
 * so the server keeps only what draws: shapes, text, paint, gradients,
 * patterns, masks and filters. Scripts, event handlers, foreign content,
 * links and anything fetched from elsewhere (an outside href, url() other
 * than to the picture's own parts, @import) are taken out. Embedded
 * bitmaps (data: PNG, JPEG, WebP or GIF) may stay. The picture is also
 * served with a policy that forbids scripts, should anything slip by.
 */

export class SvgError extends Error {}

/** The most elements kept, and of them <use>, so a picture cannot slow the map down. */
export const SVG_LIMITS = { elements: 5000, uses: 500 } as const;

const KEEP = new Set(
  (
    'svg g defs symbol use path rect circle ellipse line polyline polygon text tspan textPath title desc linearGradient radialGradient stop ' +
    'pattern clipPath mask marker filter image style switch feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix ' +
    'feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge ' +
    'feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence'
  ).split(' '),
);
/* Dropped, but what they hold is kept. */
const UNWRAP = new Set(['a']);
/* Text inside these is kept; elsewhere it is only white space. */
const TEXT = new Set(['text', 'tspan', 'textPath', 'title', 'desc']);

const ENTITY = /&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});)/;
const DATA_IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/;

/** CSS that fetches nothing and runs nothing: url() only to the picture's own parts. */
function safeCss(css: string): boolean {
  if (/@import|expression\s*\(|javascript:|behaviou?r\s*:|-moz-binding|\\|</i.test(css)) return false;
  for (const m of css.matchAll(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) if (!m[2]!.trim().startsWith('#')) return false;
  /* A url( that the pattern above could not read. */
  return (css.match(/url\s*\(/gi) ?? []).length === [...css.matchAll(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)].length;
}

function safeValue(name: string, value: string, element: string): boolean {
  if (/javascript:|vbscript:/i.test(value.replace(/\s+/g, ''))) return false;
  if (name === 'href' || name === 'xlink:href') {
    const v = value.trim();
    if (/^#[\w.:-]+$/.test(v)) return true;
    return element === 'image' && DATA_IMAGE.test(v);
  }
  if (/url\s*\(/i.test(value) || name === 'style') return safeCss(value);
  return true;
}

const escapeAttr = (v: string) => v.replace(/"/g, '&quot;').replace(/</g, '&lt;');

type Open = { name: string; keep: 'yes' | 'unwrap' | 'no' };

/** Reads the attributes of a start tag (the text between its name and its end). */
function attributesOf(text: string): [string, string][] {
  const out: [string, string][] = [];
  const re = /([^\s=/>]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  for (const m of text.matchAll(re)) out.push([m[1]!, m[2] ?? m[3] ?? m[4] ?? '']);
  return out;
}

/** True if the bytes look like an SVG picture (and not some other kind). */
export function isSvg(bytes: Buffer): boolean {
  const head = bytes
    .subarray(0, 4096)
    .toString('utf8')
    .replace(/^\uFEFF/, '');
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>\s*)*<svg[\s>]/i.test(head);
}

/** Cleans an SVG picture as above; throws SvgError when it is not one that can be kept. */
export function cleanSvg(source: string): string {
  const s = source.replace(/^\uFEFF/, '');
  const out: string[] = [];
  const stack: Open[] = [];
  let elements = 0;
  let uses = 0;
  let root = false;
  let i = 0;
  const dropping = () => stack.some((o) => o.keep === 'no');
  const inside = () => [...stack].reverse().find((o) => o.keep === 'yes')?.name ?? '';
  const text = (t: string) => {
    if (!stack.length) {
      if (t.trim()) throw new SvgError('that is not an SVG picture');
      return;
    }
    if (dropping() || !t) return;
    if (ENTITY.test(t)) throw new SvgError('the SVG uses an entity it does not define here');
    const where = inside();
    if (where === 'style') {
      if (!safeCss(t)) throw new SvgError('the SVG has a style that fetches or runs something');
      if (t.includes(']]>')) throw new SvgError('the SVG has a style that cannot be kept');
      out.push(`<![CDATA[${t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')}]]>`);
    } else if (TEXT.has(where)) out.push(t.replace(/]]>/g, ']]&gt;'));
    else if (t.trim()) out.push(' ');
  };
  while (i < s.length) {
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      if (end < 0) throw new SvgError('the SVG ends inside a comment');
      i = end + 3;
    } else if (s.startsWith('<?', i)) {
      const end = s.indexOf('?>', i + 2);
      if (end < 0) throw new SvgError('the SVG is not complete');
      i = end + 2;
    } else if (s.startsWith('<![CDATA[', i)) {
      const end = s.indexOf(']]>', i + 9);
      if (end < 0) throw new SvgError('the SVG is not complete');
      const raw = s.slice(i + 9, end);
      if (!dropping()) {
        if (inside() === 'style') text(raw.replace(/&/g, '&amp;'));
        else if (TEXT.has(inside())) out.push(raw.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
      }
      i = end + 3;
    } else if (/^<!DOCTYPE/i.test(s.slice(i, i + 9))) {
      /* Left out, with any entities it declares: a picture using them is refused (above). */
      let j = i + 9;
      let depth = 0;
      for (; j < s.length; j++) {
        if (s[j] === '[') depth++;
        else if (s[j] === ']') depth--;
        else if (s[j] === '>' && depth <= 0) break;
      }
      i = j + 1;
    } else if (s.startsWith('</', i)) {
      const end = s.indexOf('>', i);
      if (end < 0) throw new SvgError('the SVG is not complete');
      const name = s.slice(i + 2, end).trim();
      const open = stack.pop();
      if (!open || open.name !== name) throw new SvgError(`the SVG's <${open?.name ?? name}> is not closed properly`);
      if (open.keep === 'yes' && !dropping()) out.push(`</${name}>`);
      i = end + 1;
    } else if (s[i] === '<') {
      /* A start tag; its end is the first > outside quotes. */
      let j = i + 1;
      let quote = '';
      for (; j < s.length; j++) {
        const ch = s[j];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '>') break;
      }
      if (j >= s.length) throw new SvgError('the SVG is not complete');
      let body = s.slice(i + 1, j);
      const closed = body.endsWith('/');
      if (closed) body = body.slice(0, -1);
      const name = /^[^\s/>]+/.exec(body)?.[0] ?? '';
      if (!/^[A-Za-z_][\w.:-]*$/.test(name)) throw new SvgError('the SVG is not well formed');
      if (!root) {
        if (name !== 'svg') throw new SvgError('that is not an SVG picture');
        root = true;
      }
      const keep: Open['keep'] = dropping() ? 'no' : KEEP.has(name) ? 'yes' : UNWRAP.has(name) ? 'unwrap' : 'no';
      if (keep === 'yes') {
        if (++elements > SVG_LIMITS.elements) throw new SvgError(`the SVG has more than ${SVG_LIMITS.elements} parts: too detailed to draw on a map`);
        if (name === 'use' && ++uses > SVG_LIMITS.uses) throw new SvgError(`the SVG repeats parts more than ${SVG_LIMITS.uses} times`);
        const attrs: string[] = [];
        const isRoot = stack.length === 0;
        for (const [a, raw] of attributesOf(body.slice(name.length))) {
          if (/^on/i.test(a) || a === 'xmlns' || a.startsWith('xmlns:')) continue;
          if (a.includes(':') && a !== 'xlink:href' && a !== 'xml:space') continue;
          if (ENTITY.test(raw)) throw new SvgError('the SVG uses an entity it does not define here');
          if (!safeValue(a, raw, name)) continue;
          attrs.push(` ${a}="${escapeAttr(raw)}"`);
        }
        if (isRoot) attrs.unshift(' xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"');
        out.push(`<${name}${attrs.join('')}${closed ? '/>' : '>'}`);
      }
      if (!closed) stack.push({ name, keep });
      i = j + 1;
    } else {
      const end = s.indexOf('<', i);
      text(s.slice(i, end < 0 ? s.length : end));
      i = end < 0 ? s.length : end;
    }
    if (root && !stack.length) break;
  }
  if (!root) throw new SvgError('that is not an SVG picture');
  if (!/^(\s|<!--[\s\S]*?-->|<\?[\s\S]*?\?>)*$/.test(s.slice(i))) throw new SvgError('the SVG has more than one picture in it');
  if (stack.length) throw new SvgError('the SVG is not complete');
  return sized(out.join(''));
}

/**
 * Gives the picture a width and height in pixels when it has only a viewBox
 * (or a size in percent), so it is drawn at its own shape.
 */
function sized(svg: string): string {
  const tag = /^<svg\b[^>]*>/.exec(svg)![0];
  const attr = (n: string) => new RegExp(`\\s${n}="([^"]*)"`).exec(tag)?.[1];
  const box = attr('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const plain = (v: string | undefined) => v !== undefined && /^\s*[\d.]+\s*(px)?\s*$/.test(v) && Number.parseFloat(v) > 0;
  if (plain(attr('width')) && plain(attr('height'))) return svg;
  if (!box || box.length !== 4 || !box.every(Number.isFinite) || box[2]! <= 0 || box[3]! <= 0) {
    if (attr('width') && attr('height') && !attr('width')!.includes('%') && !attr('height')!.includes('%')) return svg;
    throw new SvgError('the SVG has no size: give it a width and height or a viewBox');
  }
  const clean = tag.replace(/\s(width|height)="[^"]*"/g, '');
  return clean.replace(/>$/, ` width="${box[2]}" height="${box[3]}">`) + svg.slice(tag.length);
}
