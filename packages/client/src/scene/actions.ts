/* An action chosen on the sheet, waiting for its target on the map. */

export type Action = { kind: 'move' } | { kind: 'attack'; attackId: string } | { kind: 'cast'; spellId: string; slot: number; targets: string[] };
