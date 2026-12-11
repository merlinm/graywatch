/*
 * A row of marks for a resource with a few uses: spell slots, Second Wind,
 * hit dice. Filled marks are left, hollow ones spent. With onSet, each mark
 * is a button: clicking a filled mark spends down to it, clicking a hollow
 * one gives back up to it.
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
  return (
    <span className={`pip-row ${className}`} role="group" aria-label={`${label}: ${left} of ${max} left`} title={`${label}: ${left} of ${max} left`}>
      {Array.from({ length: max }, (_, i) =>
        onSet ? (
          <button
            key={i}
            type="button"
            className={i < left ? 'full' : ''}
            aria-label={i < left ? `Spend ${label} (${i + 1} of ${max})` : `Give back ${label} (${i + 1} of ${max})`}
            onClick={() => onSet(max - (i < left ? i : i + 1))}
          />
        ) : (
          <i key={i} className={i < left ? 'full' : ''} />
        ),
      )}
    </span>
  );
}
