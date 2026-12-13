/*
 * The built-in map library: the demo maps, each with its picture, ready for
 * any GM to add to a campaign from "Add a map". A map from here starts with
 * its walls, doors and terrain (and the village with its heights), not as
 * open floor; monsters and encounters are left to the GM.
 */

import { mapFromRows, type GridMap, type Height } from '@graywatch/engine';
import { CRYPT, OSSUARY, type DemoMap } from './demoMaps';
import { buildVillage, VILLAGE, VILLAGE_SIZE } from './village';

export interface LibraryMap {
  id: string;
  name: string;
  /** Its picture, builtin/<file>. */
  picture: string;
  widthFt: number;
  heightFt: number;
  about: string;
}

export interface LibraryMapBuild {
  map: Omit<GridMap, 'id'>;
  background: string;
  heights: { from: { x: number; y: number }; to: { x: number; y: number }; level: Height }[];
}

const fromRows = (m: DemoMap) => () => ({ map: mapFromRows(m.rows, { scale: 5 }), heights: [] });

const ENTRIES: (LibraryMap & { build: () => Omit<LibraryMapBuild, 'background'> })[] = [
  {
    id: 'crypt-hall',
    name: CRYPT.name,
    picture: `builtin/${CRYPT.picture}`,
    widthFt: CRYPT.rows[0]!.length * 5,
    heightFt: CRYPT.rows.length * 5,
    about: 'A stone hall with a side chamber behind a door, pillars, rubble and a pool.',
    build: fromRows(CRYPT),
  },
  {
    id: 'flooded-ossuary',
    name: OSSUARY.name,
    picture: `builtin/${OSSUARY.picture}`,
    widthFt: OSSUARY.rows[0]!.length * 5,
    heightFt: OSSUARY.rows.length * 5,
    about: 'Two side chapels off a pillared vault, a pit among rubble, and flooded corners.',
    build: fromRows(OSSUARY),
  },
  {
    id: 'millbrook-village',
    name: VILLAGE.name,
    picture: `builtin/${VILLAGE.picture}`,
    widthFt: VILLAGE_SIZE,
    heightFt: VILLAGE_SIZE,
    about: 'A village square, inn, forge and chapel, with a brook in a gully to the south.',
    build: buildVillage,
  },
];

/** The library as the client lists it. */
export const MAP_LIBRARY: LibraryMap[] = ENTRIES.map(({ build: _build, ...m }) => m);

/** A library map built for a new scene, or undefined for an unknown id. */
export function libraryMap(id: string): (LibraryMapBuild & { name: string }) | undefined {
  const e = ENTRIES.find((m) => m.id === id);
  return e && { ...e.build(), name: e.name, background: e.picture };
}
