/*
 * A row of marks for a resource with a few uses: spell slots, Second Wind,
 * hit dice. Filled marks are left, hollow ones spent. With onSet, each mark
 * is a button: clicking a filled mark spends one use, clicking a hollow one
 * gives one back (whichever mark of the row is clicked). A big pool (Lay on Hands) is a count with − and +
 * instead of a mark per point.
 */

export function Pips({
  max,
  used,
  label,
  onSet,
  className = '',
}: {
  max: number;
  used: number;
  label: string;
  onSet?(used: number): void;
  className?: string;
}) {
  const left = Math.max(0, max - used);
  if (max > 12)
    return (
      <span
        className={`pip-row pip-count ${className}`}
        role="group"
        aria-label={`${label}: ${left} of ${max} left`}
        title={`${label}: ${left} of ${max} left`}
      >
        {onSet && (
          <button type="button" aria-label={`Spend 1 ${label}`} disabled={left === 0} onClick={() => onSet(used + 1)}>
            −
          </button>
        )}
        <b>
          {left}/{max}
        </b>
        {onSet && (
          <button type="button" aria-label={`Give back 1 ${label}`} disabled={used === 0} onClick={() => onSet(used - 1)}>
            +
          </button>
        )}
      </span>
    );
  return (
    <span className={`pip-row ${className}`} role="group" aria-label={`${label}: ${left} of ${max} left`} title={`${label}: ${left} of ${max} left`}>
      {Array.from({ length: max }, (_, i) =>
        onSet ? (
          <button
            key={i}
            type="button"
            className={i < left ? 'full' : ''}
            aria-label={i < left ? `Spend 1 ${label} (${left} of ${max} left)` : `Give back 1 ${label} (${left} of ${max} left)`}
            onClick={() => onSet(i < left ? used + 1 : used - 1)}
          />
        ) : (
          <i key={i} className={i < left ? 'full' : ''} />
        ),
      )}
    </span>
  );
}
