import { describe, expect, it } from 'vitest';
import { cleanSvg, isSvg, SVG_LIMITS } from '../src/svg';

describe('cleaning an uploaded SVG', () => {
  it('knows an SVG from other pictures', () => {
    expect(isSvg(Buffer.from('\uFEFF<?xml version="1.0"?>\n<!-- made by hand -->\n<svg width="1" height="1"/>'))).toBe(true);
    expect(isSvg(Buffer.from('<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x"><svg>'))).toBe(true);
    expect(isSvg(Buffer.from('<html><svg></svg></html>'))).toBe(false);
    expect(isSvg(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });

  it('keeps what draws, styles that fetch nothing, embedded bitmaps and text', () => {
    const out = cleanSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="x" width="10" height="20" inkscape:version="1">' +
        '<style><![CDATA[.a{fill:#f00}.b>.c{fill:url(#g)}]]></style>' +
        '<sodipodi:namedview id="n"><x/></sodipodi:namedview>' +
        '<text x="1">A &amp; B</text><image xlink:href="data:image/png;base64,AAAA" width="1" height="1"/></svg>',
    );
    expect(out).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="10" height="20">' +
        '<style><![CDATA[.a{fill:#f00}.b>.c{fill:url(#g)}]]></style>' +
        '<text x="1">A &amp; B</text><image xlink:href="data:image/png;base64,AAAA" width="1" height="1"/></svg>',
    );
  });

  it('takes out styles that fetch, links to elsewhere, and refuses entities and the badly formed', () => {
    expect(() => cleanSvg('<svg width="1" height="1"><style>@import url(http://x/y.css);</style></svg>')).toThrow('fetches or runs');
    expect(cleanSvg('<svg width="1" height="1"><use href="http://x/y.svg#a"/><use href="#a"/></svg>')).toContain('<use/><use href="#a"/>');
    expect(() => cleanSvg('<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg width="1" height="1"><text>&a;</text></svg>')).toThrow('entity');
    expect(() => cleanSvg('<svg width="1" height="1"><g></svg>')).toThrow('not closed');
    expect(() => cleanSvg('<svg width="1" height="1"></svg><svg/>')).toThrow('more than one');
    expect(() => cleanSvg('<html/>')).toThrow('not an SVG');
    expect(() => cleanSvg('<svg><rect/></svg>')).toThrow('no size');
  });

  it('gives a picture with only a viewBox its size, and refuses one too detailed to draw quickly', () => {
    expect(cleanSvg('<svg viewBox="0 0 64 32" width="100%"><rect/></svg>')).toMatch(/^<svg [^>]*viewBox="0 0 64 32" width="64" height="32">/);
    expect(() => cleanSvg(`<svg width="1" height="1">${'<use href="#a"/>'.repeat(SVG_LIMITS.uses + 1)}</svg>`)).toThrow('repeats parts');
    expect(() => cleanSvg(`<svg width="1" height="1">${'<rect/>'.repeat(SVG_LIMITS.elements)}</svg>`)).toThrow('too detailed');
  });
});
