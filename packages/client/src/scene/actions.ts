/* An action chosen on the sheet, waiting for its target on the map. */

export type Action =
  | { kind: 'move' }
  | { kind: 'attack'; attackId: string }
  | { kind: 'cast'; spellId: string; slot: number; targets: string[] }
  /** A spell left on the map (Moonbeam, Call Lightning): where to move it, or where its bolt falls. */
  | { kind: 'zone'; zoneId: string };
