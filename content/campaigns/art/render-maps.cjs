/*
 * Renders the region map SVGs to WebP pictures with the browser's fonts, so the
 * server never draws text. Usage: node render-maps.cjs SVGDIR
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const TARGET = {
  1: '1-the-tithe-cart/players/08-map-of-the-vale.webp',
  2: '2-the-unlit-lanterns/players/07-map-of-the-vale.webp',
  3: '3-the-gray-watch/players/07-map-of-the-vale.webp',
};

(async () => {
  const dir = process.argv[2];
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1120 } });
  for (const [n, out] of Object.entries(TARGET)) {
    const svg = fs.readFileSync(path.join(dir, `vale-${n}.svg`), 'utf8');
    await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
    const png = await page.screenshot({ type: 'png' });
    const tmp = path.join(dir, `vale-${n}.png`);
    fs.writeFileSync(tmp, png);
    const webp = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', 0.86).split(',')[1];
    }, png.toString('base64'));
    fs.writeFileSync(path.join(__dirname, '..', out), Buffer.from(webp, 'base64'));
    console.log(out, Buffer.from(webp, 'base64').length);
  }
  await browser.close();
})();
