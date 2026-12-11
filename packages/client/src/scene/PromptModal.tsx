/*
 * Prompts that stop play and need this person: saving throws to roll and
 * reactions to answer. The only window over the map; drag it by its title.
 */

import type { Board, SceneState } from '@graywatch/engine';
import { useRef, useState } from 'react';

export function PromptModal({
  scene,
  board,
  mine,
  gm,
  submit,
}: {
  scene: SceneState;
  board: Board;
  mine(id: string): boolean;
  gm: boolean;
  submit(intent: object): Promise<boolean>;
}) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [entered, setEntered] = useState('');
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const prompts = scene.prompts.filter((p) => mine(p.creatureId));
  const pending = scene.pending;
  const reactors = pending ? pending.reactors.filter((id) => mine(id) && !pending.asked.includes(id)) : [];
  if (!prompts.length && !reactors.length) return null;
  const name = (id: string) => board.creatures[id]?.name ?? 'someone';
  const typed = scene.settings.saveRolls === 'entered' && !gm;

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
            {typed && <input aria-label="Your d20" size={4} value={entered} placeholder="d20" onChange={(e) => setEntered(e.target.value)} />}
            <button
              className="primary"
              onClick={() => {
                const natural = entered
                  .split(/[ ,/]+/)
                  .filter(Boolean)
                  .map(Number);
                setEntered('');
                submit({ type: 'save.roll', promptId: p.id, ...(typed && natural.length ? { natural } : {}) });
              }}
            >
              Roll the save
            </button>
          </div>
        </div>
      ))}
      {pending &&
        reactors.map((id) => {
          const melee = board.creatures[id]?.attacks.find((a) => a.kind === 'melee') ?? board.creatures[id]?.attacks[0];
          return (
            <div key={id} className="prompt">
              <p>
                <b>{name(pending.moverId)}</b> is leaving <b>{name(id)}</b>'s reach. Make an opportunity attack?
              </p>
              <div className="buttons">
                <button
                  className="primary"
                  onClick={() => submit({ type: 'reaction.respond', reactionId: pending.id, creatureId: id, take: true, attackId: melee?.id })}
                >
                  Attack{melee ? ` with ${melee.name}` : ''}
                </button>
                <button onClick={() => submit({ type: 'reaction.respond', reactionId: pending.id, creatureId: id, take: false })}>Let it go</button>
              </div>
            </div>
          );
        })}
    </div>
  );
}
