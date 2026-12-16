/*
 * The app's own confirm window, in place of the browser's confirm() and
 * prompt(): `await ask({...})` opens it and gives true when the person
 * agrees. With `typeToConfirm`, the agree button waits until that text is
 * typed, for what cannot be undone. One <DialogHost /> at the root shows it.
 */

import { useEffect, useRef, useState } from 'react';

export interface Ask {
  title: string;
  /** The question, in a sentence or two; a blank line starts a new paragraph. */
  body?: string;
  /** The agree button's label. */
  ok?: string;
  /** The back-out button's label. */
  cancel?: string;
  /** Red agree button, for deleting and other things that cannot be undone. */
  danger?: boolean;
  /** The person must type this to agree. */
  typeToConfirm?: string;
}

interface Open extends Ask {
  done(yes: boolean): void;
}

let show: ((a: Open | null) => void) | null = null;
const queue: Open[] = [];

/** Opens the window; true when the person agrees, false when they back out. */
export function ask(a: Ask): Promise<boolean> {
  return new Promise((resolve) => {
    const open: Open = {
      ...a,
      done: (yes) => {
        queue.shift();
        show?.(queue[0] ?? null);
        resolve(yes);
      },
    };
    queue.push(open);
    if (queue.length === 1) show?.(open);
  });
}

export function DialogHost() {
  const [open, setOpen] = useState<Open | null>(queue[0] ?? null);
  useEffect(() => {
    show = setOpen;
    return () => {
      show = null;
    };
  }, []);
  return open ? <Dialog key={queue.length + open.title} a={open} /> : null;
}

function Dialog({ a }: { a: Open }) {
  const [typed, setTyped] = useState('');
  const first = useRef<HTMLInputElement & HTMLButtonElement>(null);
  const ready = a.typeToConfirm == null || typed.trim() === a.typeToConfirm.trim();
  useEffect(() => {
    first.current?.focus();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        a.done(false);
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [a]);
  return (
    <div className="hp-backdrop ask-backdrop" onPointerDown={(e) => e.target === e.currentTarget && a.done(false)}>
      <form
        className="hp-modal ask-modal"
        role="alertdialog"
        aria-label={a.title}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) a.done(true);
        }}
      >
        <h2>{a.title}</h2>
        {a.body?.split(/\n\s*\n/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        {a.typeToConfirm != null && (
          <label className="ask-type">
            <span>
              Type <b>{a.typeToConfirm}</b> to confirm:
            </span>
            <input ref={first} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
        )}
        <div className="hp-buttons">
          <button type="button" onClick={() => a.done(false)}>
            {a.cancel ?? 'Cancel'}
          </button>
          <button ref={a.typeToConfirm == null ? first : undefined} className={a.danger ? 'ask-danger' : 'primary'} disabled={!ready}>
            {a.ok ?? 'OK'}
          </button>
        </div>
      </form>
    </div>
  );
}
