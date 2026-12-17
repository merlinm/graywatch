import { BROKEN_LOOKOUT } from './broken-lookout';
import { GRAY_WATCH } from './gray-watch';
import { ICE_WYRM_NEST } from './ice-wyrm-nest';
import { LANTERN_SHRINE } from './lantern-shrine';
import { MILLRACE_MILL } from './millrace-mill';
import type { PlannedMap } from './plan';
import { SNOWBOUND_WAYSTATION } from './snowbound-waystation';
import { WAGON_TUNNEL } from './wagon-tunnel';

/* Maps of set d, for the campaigns (Millrace, the lanterns, the Gray Watch) and the demo battle: see index.ts. */
export const SET_D: PlannedMap[] = [MILLRACE_MILL, LANTERN_SHRINE, GRAY_WATCH, WAGON_TUNNEL, ICE_WYRM_NEST, SNOWBOUND_WAYSTATION, BROKEN_LOOKOUT];
