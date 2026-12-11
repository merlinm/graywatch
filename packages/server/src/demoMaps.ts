/*
 * The demo campaign's maps, one row of terrain codes per 5 ft square (see
 * TERRAIN in the engine). Their pictures in client/public/art are painted
 * from these rows by scripts/paint-maps.ts: repaint after changing a map.
 */

export interface DemoMap {
  name: string;
  /** The picture, as client/public/art/<file>. */
  picture: string;
  rows: string[];
}

/* 16 x 10 squares, 80 x 50 ft. */
export const CRYPT: DemoMap = {
  name: 'The crypt hall',
  picture: 'map-crypt-hall.webp',
  rows: [
    '################',
    '#......#.......#',
    '#......#..,,...#',
    '#..o...+..,,...#',
    '#......#.......#',
    '###/####...o...#',
    '#..............#',
    '#..~~~.........#',
    '#..~~~......o..#',
    '################',
  ],
};

/* 20 x 14 squares, 100 x 70 ft: two side chapels, a pit among rubble, flooded corners. */
export const OSSUARY: DemoMap = {
  name: 'The flooded ossuary',
  picture: 'map-flooded-ossuary.webp',
  rows: [
    '####################',
    '#....#........#....#',
    '#.o..#..~~~~..#..o.#',
    '#....+..~~~~..+....#',
    '#....#..~~~~..#....#',
    '##/###........###/##',
    '#..................#',
    '#..o....,,,,....o..#',
    '#.......,^^,.......#',
    '#..o....,,,,....o..#',
    '#..................#',
    '#~~~..........~~~~.#',
    '#~~~~...o..o..~~~~.#',
    '####################',
  ],
};
