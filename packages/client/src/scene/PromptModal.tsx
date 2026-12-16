/*
 * Prompts that stop play and need this person: saving throws to roll and
 * reactions to answer. The only window over the map; drag it by its title.
 */

import { attackContext, REACTION_TIMEOUT_SEC, rollBy, RuleError, type Board, type SceneState } from '@graywatch/engine';
import { useEffect, useRef, useState } from 'react';

/** The melee attacks a reactor could make against the mover right now. */
function usable(board: Board, reactorId: string, moverId: string) {
  return (board.creatures[reactorId]?.attacks ?? []).filter((a) => {
    if (a.kind !== 'melee') return false;
    try {
      attackContext(board, reactorId, moverId, a.id);
      return true;
    } catch (err) {
      if (err instanceof RuleError) return false;
      throw err;
    }
  });
}

export function PromptModal({
  scene,
  board,
  mine,
  answers,
  gm,
  submit,
}: {
  scene: SceneState;
  board: Board;
  mine(id: string): boolean;
  /** The reactors this person answers for: their own creatures, and for the GM those no player controls. */
  answers(id: string): boolean;
  gm: boolean;
  submit(intent: object): Promise<boolean>;
}) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [entered, setEntered] = useState('');
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const prompts = scene.prompts.filter((p) => mine(p.creatureId));
  const pending = scene.pending;
  const reactors = pending ? pending.reactors.filter((id) => answers(id) && !pending.answers[id]) : [];
  /* A clock for the countdown. */
  const [now, setNow] = useState(Date.now());
  const ticking = reactors.length > 0 && pending?.deadline != null;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [ticking]);
  if (!prompts.length && !reactors.length) return null;
  const left = pending?.deadline != null ? Math.max(0, Math.ceil((pending.deadline - now) / 1000)) : null;
  const name = (id: string) => board.creatures[id]?.name ?? 'someone';
  /* The GM never types dice in; a player does where their save is theirs to roll by hand. */
  const typed = (creatureId: string) => !gm && rollBy(scene.settings, board.creatures[creatureId]?.controller ?? null, 'saves') === 'manual';

  return (
    <div
      ref={box}
      className="modal"
      role="dialog"
      aria-label="Waiting for you"
      style={pos ? { left: pos.x, top: pos.y, transform: 'none' } : undefined}
      onPointerMove={(e) => {
        if (!drag.current || !box.current) return;
        /* Positioned inside the map area: keep it there. */
        const area = (box.current.offsetParent as HTMLElement).getBoundingClientRect();
        const r = box.current.getBoundingClientRect();
        setPos({
          x: Math.min(area.width - r.width, Math.max(0, e.clientX - area.left - drag.current.dx)),
          y: Math.min(area.height - r.height, Math.max(0, e.clientY - area.top - drag.current.dy)),
        });
      }}
      onPointerUp={() => (drag.current = null)}
    >
      <div
        className="modal-title"
        onPointerDown={(e) => {
          const r = box.current!.getBoundingClientRect();
          drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
          (e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId);
        }}
      >
        Waiting for you <span className="muted">· drag to move</span>
      </div>
      {prompts.map((p) => (
        <div key={p.id} className="prompt">
          <p>
            <b>{name(p.creatureId)}</b> must make a <b>{p.ability.toUpperCase()} save</b>, DC {p.dc}: {p.label}
          </p>
          <div className="buttons">
            {typed(p.creatureId) && <input aria-label="Your d20" size={4} value={entered} placeholder="d20" onChange={(e) => setEntered(e.target.value)} />}
            <button
              className="primary"
              onClick={() => {
                const natural = entered
                  .split(/[ ,/]+/)
                  .filter(Boolean)
                  .map(Number);
                setEntered('');
                submit({ type: 'save.roll', promptId: p.id, ...(typed(p.creatureId) && natural.length ? { natural } : {}) });
              }}
            >
              {typed(p.creatureId) ? 'Enter the save' : 'Roll the save'}
            </button>
          </div>
        </div>
      ))}
      {pending &&
        reactors.map((id) => {
          const options = usable(board, id, pending.moverId);
          const say = (take: boolean, attackId?: string) =>
            submit({ type: 'reaction.respond', reactionId: pending.id, creatureId: id, take, ...(attackId ? { attackId } : {}) });
          return (
            <div key={id} className="prompt reaction-prompt">
              <p>
                <b>{name(pending.moverId)}</b> is leaving <b>{name(id)}</b>'s reach. Use {name(id)}'s reaction for an opportunity attack?
              </p>
              <div className="buttons">
                {options.map((a) => (
                  <button key={a.id} className="primary" onClick={() => void say(true, a.id)}>
                    Attack with {a.name}
                  </button>
                ))}
                <button onClick={() => void say(false)}>No</button>
              </div>
              {left !== null && (
                <p className="muted small reaction-clock">
                  {left > 0 ? `${left} s to answer; no answer is a no.` : 'Out of time: letting it go…'}
                  <span className="reaction-bar" style={{ width: `${Math.min(100, (left / REACTION_TIMEOUT_SEC) * 100)}%` }} />
                </p>
              )}
            </div>
          );
        })}
    </div>
  );
}
