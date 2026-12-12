import type { Cell } from '@graywatch/engine';

/* An action chosen on the sheet, waiting for its target on the map. */

export type Action =
  | { kind: 'move' }
  | { kind: 'attack'; attackId: string }
  /** `aim`: where an area spell was clicked; it is cast only from the Cast button. */
  | { kind: 'cast'; spellId: string; slot: number; targets: string[]; aim?: Cell }
  /** A spell left on the map (Moonbeam, Call Lightning): where to move it, or where its bolt falls. */
  | { kind: 'zone'; zoneId: string };
