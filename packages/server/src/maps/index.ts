/* The built-in maps laid out with the plan language (plan.ts), each with its picture painted by scripts/paint-library.ts. */

import { GOBLIN_WARREN } from './goblin-warren';
import type { PlannedMap } from './plan';
import { SET_A } from './set-a';
import { SET_B } from './set-b';
import { SET_C } from './set-c';
import { SET_D } from './set-d';
import { SET_E } from './set-e';

export const LIBRARY_PLANS: PlannedMap[] = [GOBLIN_WARREN, ...SET_A, ...SET_B, ...SET_C, ...SET_D, ...SET_E];
