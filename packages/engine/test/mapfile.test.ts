import { describe, expect, it } from 'vitest';
import { heightRects, labelSteps, imagesIn, MAP_LIMITS, MapFileError, readMapFile, rleDecode, rleEncode } from '../src';

describe('map files', () => {
  it('run-length encodes terrain and reads it back, refusing what is not one', () => {
    const t = '####....,,~+/o^' + '.'.repeat(300);
    expect(rleEncode('###..#')).toBe('3#2.#');
    expect(rleDecode(rleEncode(t), 10_000)).toBe(t);
    expect(rleDecode('3#2.', 4)).toBeNull();
    expect(rleDecode('3#2', 100)).toBeNull();
    expect(rleDecode('0#', 100)).toBeNull();
    expect(rleDecode(42, 100)).toBeNull();
  });

  it('paints heights back with few rectangles, exactly', () => {
    const w = 12,
      h = 8;
    const grid = Array.from({ length: h }, (_, y) =>
      Array.from({ length: w }, (_, x) => (x >= 2 && x < 7 && y >= 1 && y < 6 ? 'L' : x === 9 ? 'R' : x === 11 ? 'H' : 'M')).join(''),
    ).join('');
    const rects = heightRects(grid, w, h);
    expect(rects).toHaveLength(3);
    const letter = { low: 'L', ramp: 'R', middle: 'M', high: 'H' } as const;
    const back = new Array(w * h).fill('M');
    for (const r of rects) for (let y = r.from.y; y <= r.to.y; y++) for (let x = r.from.x; x <= r.to.x; x++) back[y * w + x] = letter[r.level];
    expect(back.join('')).toBe(grid);
    expect(heightRects('MMMM', 2, 2)).toEqual([{ from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, level: 'middle' }]);
    /* A file from before three levels: H was the ground (today's middle), M a ramp. */
    expect(heightRects('HMLH', 4, 1, 1)).toEqual([
      { from: { x: 1, y: 0 }, to: { x: 1, y: 0 }, level: 'ramp' },
      { from: { x: 2, y: 0 }, to: { x: 2, y: 0 }, level: 'low' },
    ]);
  });

  it('reads a file into a map and the steps that restore it', () => {
    const terrain = '#####' + '#...#' + '#.+.#' + '#...#' + '#####';
    const r = readMapFile({
      format: 'graywatch-map',
      version: 1,
      name: ' Tiny ',
      widthFt: 5,
      heightFt: 5,
      terrain: rleEncode(terrain),
      heights: rleEncode('H'.repeat(6) + 'LLL' + 'H'.repeat(16)),
      doors: {},
      light: 'dark',
      lights: [{ pos: { x: 2, y: 2 }, name: 'Torch', brightFt: 20, dimFt: 20, lit: false }],
    });
    expect(r.name).toBe('Tiny');
    expect(r.map).toEqual({ width: 5, height: 5, terrain });
    expect(r.steps.map((s) => s.type)).toEqual(['scene.height', 'scene.light', 'object.add', 'object.set']);
    expect(() => readMapFile({ format: 'graywatch-map', version: 1, widthFt: 5, heightFt: 5, terrain: '25Z' })).toThrow(MapFileError);
    expect(() => readMapFile({ format: 'graywatch-map', version: 1, widthFt: 5, heightFt: 5, terrain: '24.' })).toThrow(/terrain/);
    expect(() => readMapFile({ format: 'graywatch-map', version: 3 })).toThrow(/newer/);
    expect(() => readMapFile({ format: 'other' })).toThrow(/not a Graywatch map/);
  });

  it('carries labels and signs, leaving out any it cannot read or that stand off the map', () => {
    const r = readMapFile({
      format: 'graywatch-map',
      version: 2,
      widthFt: 10,
      heightFt: 10,
      terrain: '100.',
      labels: [
        { kind: 'label', pos: { x: 5, y: 5 }, text: 'Hall', size: 'l' },
        { kind: 'sign', pos: { x: 1, y: 1 }, text: 'Beware', more: 'of the dog', hidden: true },
        { kind: 'sign', pos: { x: 10, y: 1 }, text: 'Off the map' },
        { kind: 'banner', pos: { x: 1, y: 1 }, text: 'No such kind' },
        { kind: 'label', pos: { x: 1, y: 1 }, text: '  ' },
      ],
    });
    expect(r.steps).toEqual([
      { type: 'label.add', kind: 'label', pos: { x: 5, y: 5 }, text: 'Hall', size: 'l' },
      { type: 'label.add', kind: 'sign', pos: { x: 1, y: 1 }, text: 'Beware', more: 'of the dog', hidden: true },
    ]);
    expect(labelSteps(null, { width: 10, height: 10 })).toEqual([]);
  });

  it('carries pictures whose art is a campaign picture and whose middle is on the map, sizes kept in bounds', () => {
    const r = readMapFile({
      format: 'graywatch-map',
      version: 2,
      widthFt: 10,
      heightFt: 10,
      terrain: '100.',
      images: [
        { art: 'c3', x: 5, y: 5, w: 10, h: 0.01, rot: 450, layer: 'over', name: 'Roof', hidden: true },
        { art: 'c4', x: 0, y: 10, w: 2.25, h: 3 },
        { art: { mime: 'image/webp', data: 'AAAA' }, x: 1, y: 1, w: 1, h: 1 },
        { art: 'i2', x: 1, y: 1, w: 1, h: 1 },
        { art: 'c5', x: 11, y: 1, w: 1, h: 1 },
        { art: 'c6', x: 1, y: 1, w: 'big', h: 1 },
        { art: 'builtin/props/crate.svg', x: 2, y: 2, w: 5, h: 5, scenery: true },
        { art: 'builtin/props/crate.svg/../../x', x: 2, y: 2, w: 5, h: 5 },
      ],
    });
    expect(r.steps).toEqual([
      { type: 'image.add', art: 'c3', x: 5, y: 5, w: 10, h: 0.5, rot: 90, layer: 'over', name: 'Roof', hidden: true },
      { type: 'image.add', art: 'c4', x: 0, y: 10, w: 2.3, h: 3 },
      { type: 'image.add', art: 'builtin/props/crate.svg', x: 2, y: 2, w: 5, h: 5, scenery: true },
    ]);
    expect(imagesIn([{ art: 'i2', x: 1, y: 1, w: 1, h: 1 }], { width: 10, height: 10 }, /^i\d+$/)).toEqual([{ art: 'i2', x: 1, y: 1, w: 1, h: 1 }]);
  });

  it('reads the authoring form: a character per 5 ft square, with heights, and says where a mistake is', () => {
    const r = readMapFile({ format: 'graywatch-map', version: 1, name: 'Hut', rows: ['###', '#+#', '#.#'], heightRows: ['HHH', 'HLH', 'HLH'], light: 'dim' });
    expect([r.name, r.map.width, r.map.height]).toEqual(['Hut', 15, 15]);
    expect(r.map.terrain.slice(0, 15)).toBe('#'.repeat(15));
    expect(r.map.terrain[5 * 15 + 5]).toBe('+');
    expect(r.steps).toEqual([
      { type: 'scene.height', from: { x: 5, y: 5 }, to: { x: 9, y: 14 }, level: 'low' },
      { type: 'scene.light', level: 'dim' },
    ]);
    const base = { format: 'graywatch-map', version: 1 };
    expect(() => readMapFile({ ...base, rows: ['###', '##', '###'] })).toThrow('rows row 2 has 2 squares, expected 3 like row 1');
    expect(() => readMapFile({ ...base, rows: ['#X#'] })).toThrow(/row 1, square 2: "X"/);
    const most = MAP_LIMITS.maxFt / 5;
    expect(() => readMapFile({ ...base, rows: ['#'.repeat(most + 1)] })).toThrow(new RegExp(`at most ${most}|1 to ${most}`));
    expect(() => readMapFile({ ...base, rows: ['##'], heightRows: ['L'] })).toThrow(/must be 2 × 1/);
    expect(() => readMapFile({ ...base, rows: [] })).toThrow(/list of text rows/);
  });
});
