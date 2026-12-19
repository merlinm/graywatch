import { CATACOMBS } from './catacombs';
import { FOREST_RUINS } from './forest-ruins';
import { GREAT_CAVERN } from './great-cavern';
import type { PlannedMap } from './plan';
import { SUNKEN_FORTRESS } from './sunken-fortress';
import { WALLED_CITY } from './walled-city';
import { WILDLANDS } from './wildlands';

/* Maps of set e, the big ones, 200 squares a side: two dungeons, a cave, two outdoor maps and a city. See index.ts. */
export const SET_E: PlannedMap[] = [SUNKEN_FORTRESS, CATACOMBS, GREAT_CAVERN, WILDLANDS, FOREST_RUINS, WALLED_CITY];
