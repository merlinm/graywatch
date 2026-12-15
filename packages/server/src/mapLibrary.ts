/*
 * The built-in map library: the demo maps, each with its picture, ready for
 * any GM to add to a campaign from "Add a map". A map from here starts with
 * its walls, doors and terrain (and the village with its heights), not as
 * open floor; monsters and encounters are left to the GM.
 */

import { MAP_FILE_FORMAT, MAP_FILE_VERSION, mapFromRows, rleEncode, type GridMap, type LightLevel, type MapFile, type SceneIntent } from '@graywatch/engine';
import { CRYPT, OSSUARY, type DemoMap } from './demoMaps';
import { LIBRARY_PLANS } from './maps';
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
  /** What the scene does once open: its heights, light and lights. */
  steps: SceneIntent[];
}

const fromRows = (m: DemoMap) => () => ({ map: mapFromRows(m.rows, { scale: 5 }), steps: [] });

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
    build: () => {
      const v = buildVillage();
      return { map: v.map, steps: v.heights.map((h): SceneIntent => ({ type: 'scene.height', ...h })) };
    },
  },
  /* Maps laid out with the plan language (src/maps), pictures painted by scripts/paint-library.ts. */
  ...LIBRARY_PLANS.map((m) => ({
    id: m.id,
    name: m.name,
    picture: `builtin/map-${m.id}.webp`,
    widthFt: m.width,
    heightFt: m.height,
    about: m.about,
    build: () => m.plan().build(),
  })),
];

/** The library as the client lists it. */
export const MAP_LIBRARY: LibraryMap[] = ENTRIES.map(({ build: _build, ...m }) => m);

/** A library map built for a new scene, or undefined for an unknown id. */
export function libraryMap(id: string): (LibraryMapBuild & { name: string }) | undefined {
  const e = ENTRIES.find((m) => m.id === id);
  return e && { ...e.build(), name: e.name, background: e.picture };
}

const LETTER = { low: 'L', middle: 'M', high: 'H', ramp: 'R' } as const;

/**
 * A library map as a map file, the same a scene opened on it would give:
 * its terrain, its heights, light and lights as the scene sets them, and its
 * picture by name. Undefined for an unknown id.
 */
export function libraryMapFile(id: string, engineVersion: string): MapFile | undefined {
  const e = ENTRIES.find((m) => m.id === id);
  if (!e) return undefined;
  const { map, steps } = e.build();
  let heights: string[] | null = null;
  let light: LightLevel = 'bright';
  const lights: MapFile['lights'] = [];
  for (const st of steps)
    if (st.type === 'scene.height') {
      heights ??= Array<string>(map.width * map.height).fill('M');
      const [x0, x1] = [Math.min(st.from.x, st.to.x), Math.max(st.from.x, st.to.x)];
      const [y0, y1] = [Math.min(st.from.y, st.to.y), Math.max(st.from.y, st.to.y)];
      for (let y = Math.max(0, y0); y <= Math.min(map.height - 1, y1); y++)
        for (let x = Math.max(0, x0); x <= Math.min(map.width - 1, x1); x++) heights[y * map.width + x] = LETTER[st.level];
    } else if (st.type === 'scene.light') light = st.level;
    else if (st.type === 'object.add' && st.kind === 'light')
      lights.push({ pos: st.pos, name: st.name ?? 'Light', brightFt: st.brightFt ?? 0, dimFt: st.dimFt ?? 0, lit: true });
    else if (st.type === 'object.set' && st.lit === false) {
      /* Objects are numbered ob1, ob2… as they are added. */
      const l = lights[Number(st.id.slice(2)) - 1];
      if (l) l.lit = false;
    }
  return {
    format: MAP_FILE_FORMAT,
    version: MAP_FILE_VERSION,
    exported: new Date().toISOString(),
    engineVersion,
    name: e.name,
    widthFt: map.width,
    heightFt: map.height,
    terrain: rleEncode(map.terrain),
    heights: heights && rleEncode(heights.join('')),
    doors: {},
    light,
    lights,
    picture: { builtin: e.picture },
  };
}
