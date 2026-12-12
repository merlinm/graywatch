/*
 * The door glyphs drawn over a door on the map and in its legend: a shut
 * door (a panel with its handle), an open one (the leaf swung out of its
 * frame). Both in a 24 × 24 box, on a light badge so they read over the
 * door's wood colour and over a picture.
 */

export function DoorGlyph({ open }: { open: boolean }) {
  return (
    <>
      <circle cx={12} cy={12} r={11} fill="#f4efe3" stroke="#28190a" strokeWidth={1.5} />
      {open ? (
        <>
          <rect x={7} y={5} width={10} height={14} fill="#28190a" opacity={0.25} />
          <rect x={7} y={5} width={10} height={14} fill="none" stroke="#28190a" strokeWidth={1.4} />
          <path d="M7 5 L13 7 L13 20.5 L7 19 Z" fill="#8a5a2b" stroke="#28190a" strokeWidth={1.2} strokeLinejoin="round" />
        </>
      ) : (
        <>
          <rect x={7} y={5} width={10} height={14} rx={1} fill="#8a5a2b" stroke="#28190a" strokeWidth={1.4} />
          <circle cx={14.5} cy={12.5} r={1.3} fill="#f4efe3" />
        </>
      )}
    </>
  );
}

/** The glyph on its own, for the legend. */
export function DoorIcon({ open, size = 16 }: { open: boolean; size?: number }) {
  return (
    <svg className="door-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <DoorGlyph open={open} />
    </svg>
  );
}
