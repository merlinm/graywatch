/* The GM's view of everyone on the scene: initiative order in combat, and the scene's controls. */

import type { Board, SceneState } from '@graywatch/engine';

export function Encounter({
  scene,
  board,
  activeId,
  onOpen,
  submit,
}: {
  scene: SceneState;
  board: Board;
  activeId: string | null;
  onOpen(id: string): void;
  submit(intent: object): Promise<boolean>;
}) {
  const combat = scene.combat;
  const ids = combat ? combat.order : scene.tokenOrder;
  const outside = combat ? scene.tokenOrder.filter((id) => !combat.order.includes(id)) : [];
  const row = (id: string) => {
    const c = board.creatures[id];
    if (!c) return null;
    return (
      <li key={id} className={id === activeId ? 'active' : ''}>
        <button className="row" onClick={() => onOpen(id)}>
          <span className="row-name">
            <i className={`dot ${c.side}`} />
            {c.name}
            {c.hidden && <small className="muted"> hidden</small>}
          </span>
          <span className="row-num">{combat?.initiative[id] ?? ''}</span>
          <span className="row-sub">
            {c.hp}/{c.maxHp} HP · AC {c.ac}
            {c.conditions.length ? ` · ${c.conditions.join(', ')}` : ''}
          </span>
        </button>
        {combat && c.inCombat && id !== activeId && (
          <button className="link" onClick={() => submit({ type: 'gm.turn', creatureId: id })}>
            give turn
          </button>
        )}
      </li>
    );
  };
  return (
    <div className="encounter">
      <div className="buttons">
        {combat ? (
          <button onClick={() => submit({ type: 'combat.end' })}>End combat</button>
        ) : (
          <button className="primary" onClick={() => submit({ type: 'combat.start' })}>
            Start combat
          </button>
        )}
        <button disabled={!scene.undo.length} onClick={() => submit({ type: 'action.undo' })} title={scene.undo.at(-1)?.label}>
          Undo
        </button>
        <button onClick={() => submit({ type: 'scene.lock', locked: !scene.locked })}>{scene.locked ? 'Unlock' : 'Lock'} movement</button>
        {!combat && <button onClick={() => submit({ type: 'time.advance', seconds: 60 })}>+1 min</button>}
        {!combat && <button onClick={() => submit({ type: 'time.advance', seconds: 600 })}>+10 min</button>}
      </div>
      <h3>{combat ? `Round ${combat.round}` : 'On the scene'}</h3>
      <ul className="rows">{ids.map(row)}</ul>
      {outside.length > 0 && (
        <>
          <h3>Not in combat</h3>
          <ul className="rows">{outside.map(row)}</ul>
        </>
      )}
      {(scene.prompts.length > 0 || scene.pending) && (
        <>
          <h3>Waiting</h3>
          <ul className="rows">
            {scene.prompts.map((p) => (
              <li key={p.id}>
                {board.creatures[p.creatureId]?.name}: {p.ability.toUpperCase()} save DC {p.dc}{' '}
                <button className="link" onClick={() => submit({ type: 'save.expire', promptId: p.id })}>
                  roll it now
                </button>
              </li>
            ))}
            {scene.pending && (
              <li>
                Reaction to {board.creatures[scene.pending.moverId]?.name}{' '}
                <button className="link" onClick={() => submit({ type: 'reaction.expire', reactionId: scene.pending!.id })}>
                  close it
                </button>
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  );
}
