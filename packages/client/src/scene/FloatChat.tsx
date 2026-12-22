/*
 * The log and chat floating over the map, with the right panel folded away:
 * its lines fade out upward. Its button, at the map's foot opposite the start
 * menu, steps through small, medium, large (a quarter, half, three quarters of
 * the map's height), full (up to the top of the map, just under the turn
 * order) and off; off to begin with.
 */

import { useEffect, useState, type ComponentProps } from 'react';
import { LogTab } from './RightPanel';

const SIZES = ['small', 'medium', 'large', 'full', 'off'] as const;
type Size = (typeof SIZES)[number];
const HEIGHT: Record<Size, string> = { small: '25%', medium: '50%', large: '75%', full: 'calc(100% - 86px)', off: '0' };

/** `dumped`: no room for it at the map's foot (the window too narrow): only its button stays. */
export function FloatChat({ dumped = false, onSize, ...props }: ComponentProps<typeof LogTab> & { dumped?: boolean; onSize?: () => void }) {
  const [size, setSize] = useState<Size>(() => {
    /* "top" was once a short box high on the map, in full's place. */
    const s = localStorage.getItem('gw.floatChat')?.replace('top', 'full') as Size | undefined;
    return s && SIZES.includes(s) ? s : 'off';
  });
  /* Its size changes the room left at the map's foot. */
  useEffect(() => onSize?.(), [size, onSize]);
  const next = () => {
    const s = SIZES[(SIZES.indexOf(size) + 1) % SIZES.length]!;
    setSize(s);
    localStorage.setItem('gw.floatChat', s);
  };
  return (
    <>
      {size !== 'off' && !dumped && (
        <div className={`float-chat ${size}`} style={{ height: HEIGHT[size] }} aria-label="Log and chat">
          <LogTab {...props} />
        </div>
      )}
      <button
        className={`float-chat-button ${size}`}
        aria-label={`Chat: ${size}`}
        title={
          dumped
            ? 'No room for the chat over the map: widen the window, or open the log panel'
            : `Chat over the map: ${size} (click for ${SIZES[(SIZES.indexOf(size) + 1) % SIZES.length]})`
        }
        onClick={next}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 5h16v11H9l-5 4z" />
          {size !== 'off' && !dumped && (
            <rect
              className="lvl"
              x="7"
              y={size === 'small' ? 11 : size === 'medium' ? 9 : size === 'large' ? 7 : 6}
              width="10"
              height={size === 'small' ? 2 : size === 'medium' ? 4 : size === 'large' ? 6 : 9}
            />
          )}
        </svg>
      </button>
    </>
  );
}
