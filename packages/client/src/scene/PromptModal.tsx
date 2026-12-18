/*
 * Prompts that stop play and need this person: saving throws to roll and
 * reactions to answer. The only window over the map; drag it by its title.
 */

import {
  attackContext,
  d20Count,
  modeName,
  REACTION_TIMEOUT_SEC,
  rollBy,
  RuleError,
  type AttackWait,
  type Board,
  type CastWait,
  type SceneState,
  vigilOver,
} from '@graywatch/engine';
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
  /* Dice typed in, per prompt. */
  const [typedIn, setTypedIn] = useState<Record<string, string>>({});
  const field = (key: string) => ({
    value: typedIn[key] ?? '',
    onChange: (e: { target: { value: string } }) => setTypedIn((t) => ({ ...t, [key]: e.target.value })),
  });
  const take = (key: string) => {
    const text = typedIn[key] ?? '';
    setTypedIn(({ [key]: _, ...rest }) => rest);
    return text;
  };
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
  const init = scene.initiative ?? null;
  /* Initiative this person rolls: their own creatures; the GM sees who is still out and can roll the rest. */
  const initMine = init ? init.waiting.filter((id) => !gm && mine(id)) : [];
  const initGm = gm && init ? init.waiting : [];
  /* A dying character's death save: their player rolls it; the GM may roll it for them. */
  const death = scene.deathSave ?? null;
  const deathMine = death && !gm && mine(death.creatureId) ? death.creatureId : null;
  const deathGm = death && gm ? death.creatureId : null;
  /* A damaging spell its caster's player rolls: its damage first, then the cast goes ahead. */
  const cw = scene.castWait ?? null;
  const castMine = cw && !gm && mine(cw.casterId) ? cw : null;
  const castGm = cw && gm ? cw : null;
  /* A weapon attack its player rolls: to hit, then damage. The GM sees it waiting and may roll it. */
  const aw = scene.attackWait ?? null;
  const attackMine = aw && !gm && mine(aw.attackerId) ? aw : null;
  const attackGm = aw && gm ? aw : null;
  if (!prompts.length && !reactors.length && !initMine.length && !initGm.length && !deathMine && !deathGm && !attackMine && !attackGm && !castMine && !castGm)
    return null;
  const left = pending?.deadline != null ? Math.max(0, Math.ceil((pending.deadline - now) / 1000)) : null;
  const name = (id: string) => board.creatures[id]?.name ?? 'someone';
  /* The GM never types dice in; a player does where their save is theirs to roll by hand. */
  const typed = (creatureId: string) => !gm && rollBy(scene.settings, board.creatures[creatureId]?.controller ?? null, 'saves') === 'manual';
  const typedDeath = (creatureId: string) => !gm && rollBy(scene.settings, board.creatures[creatureId]?.controller ?? null, 'checks') === 'manual';
  /* The player's own attack: to hit (two d20s with advantage or disadvantage), then each part of its damage. */
  const attackPrompt = (w: AttackWait) => {
    const typedA = rollBy(scene.settings, board.creatures[w.attackerId]?.controller ?? null, 'attacks') === 'manual';
    const key = `attack-${w.stage}`;
    if (w.stage === 'hit') {
      const n = d20Count(w.mode);
      const two = n > 1;
      return (
        <div className="prompt">
          <p>
            <b>{name(w.attackerId)}</b> attacks <b>{name(w.targetId)}</b> with {w.name}
            {two ? ` (${modeName(w.mode)}: roll ${n === 2 ? 'two' : 'three'} d20s)` : ''}.
          </p>
          <div className="buttons">
            {typedA && <input aria-label="Your d20" size={2 + 2 * n} placeholder={Array(n).fill('d20').join(' ')} {...field(key)} />}
            <button
              className="primary"
              onClick={() => {
                const natural = naturals(take(key));
                submit({ type: 'attack.hit', ...(typedA && natural.length ? { natural } : {}) });
              }}
            >
              {typedA ? 'Enter to hit' : 'Roll to hit'}
            </button>
            <button onClick={() => void submit({ type: 'attack.cancel' })}>Hold</button>
          </div>
        </div>
      );
    }
    const parts = w.parts ?? [];
    return (
      <div className="prompt">
        <p>
          <b>{w.carry?.crit ? 'Critical hit!' : 'Hit!'}</b> {name(w.attackerId)}'s {w.name} on <b>{name(w.targetId)}</b>: roll the damage
          {w.carry?.crit ? ' (dice doubled)' : ''}.
        </p>
        {damageRows(parts, key, typedA)}
        <div className="buttons">
          <button
            className="primary"
            onClick={() => {
              const dice = parts.map((_, k) => naturals(take(`${key}-${k}`)));
              submit({ type: 'attack.damage', ...(typedA ? { dice } : {}) });
            }}
          >
            {typedA ? 'Enter damage' : 'Roll damage'}
          </button>
        </div>
      </div>
    );
  };
  /* The dice of a damage roll, part by part, with a field for each part's dice where the player types their own. */
  const damageRows = (parts: { dice: string; count: number; type: string; bonus: number; targetId?: string }[], key: string, typed: boolean) =>
    parts.map((p, k) => (
      <div key={k} className="buttons damage-part">
        <span>
          {p.dice} {p.type}
          {p.bonus ? ` ${p.bonus < 0 ? '−' : '+'} ${Math.abs(p.bonus)}` : ''}
          {p.targetId ? ` at ${name(p.targetId)}` : ''}
        </span>
        {typed && (
          <input
            aria-label={`Your ${p.dice}`}
            size={Math.max(4, p.count * 3)}
            placeholder={p.dice
              .split('+')
              .flatMap((t) => Array.from({ length: Number(t.split('d')[0]) }, () => 'd' + t.split('d')[1]))
              .join(' ')}
            {...field(`${key}-${k}`)}
          />
        )}
      </div>
    ));
  /* The caster's own spell damage, rolled before the cast goes ahead. */
  const castPrompt = (w: CastWait) => {
    const typedC = rollBy(scene.settings, board.creatures[w.casterId]?.controller ?? null, 'spellDamage') === 'manual';
    const key = 'cast';
    return (
      <div className="prompt">
        <p>
          <b>{name(w.casterId)}</b> casts <b>{w.name}</b>: roll its damage.
        </p>
        {damageRows(w.parts, key, typedC)}
        <div className="buttons">
          <button
            className="primary"
            onClick={() => {
              const dice = w.parts.map((_, k) => naturals(take(`${key}-${k}`)));
              submit({ type: 'cast.roll', ...(typedC ? { dice } : {}) });
            }}
          >
            {typedC ? 'Enter damage' : 'Roll damage'}
          </button>
          <button onClick={() => void submit({ type: 'cast.cancel' })}>Hold</button>
        </div>
      </div>
    );
  };
  const typedInit = (creatureId: string) => !gm && rollBy(scene.settings, board.creatures[creatureId]?.controller ?? null, 'initiative') === 'manual';
  /* An Aura of Vigil gives the dying advantage: two dice to type. */
  const vigil = (creatureId: string) => {
    const who = board.creatures[creatureId];
    return !!who && vigilOver(board, who);
  };
  const naturals = (text: string) =>
    text
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);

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
            {typed(p.creatureId) && <input aria-label="Your d20" size={4} placeholder="d20" {...field(p.id)} />}
            <button
              className="primary"
              onClick={() => {
                const natural = naturals(take(p.id));
                submit({ type: 'save.roll', promptId: p.id, ...(typed(p.creatureId) && natural.length ? { natural } : {}) });
              }}
            >
              {typed(p.creatureId) ? 'Enter the save' : 'Roll the save'}
            </button>
          </div>
        </div>
      ))}
      {initMine.map((id) => {
        const adv = board.creatures[id]?.traits?.initiativeAdvantage;
        return (
          <div key={'init-' + id} className="prompt">
            <p>
              Roll for initiative! <b>{name(id)}</b>
              {adv ? ' rolls with advantage' : ''}.
            </p>
            <div className="buttons">
              {typedInit(id) && <input aria-label="Your d20" size={adv ? 6 : 4} {...field('init-' + id)} placeholder={adv ? 'd20 d20' : 'd20'} />}
              <button
                className="primary"
                onClick={() => {
                  const natural = naturals(take('init-' + id));
                  submit({ type: 'initiative.roll', creatureId: id, ...(typedInit(id) && natural.length ? { natural } : {}) });
                }}
              >
                {typedInit(id) ? 'Enter initiative' : 'Roll initiative'}
              </button>
            </div>
          </div>
        );
      })}
      {castMine && castPrompt(castMine)}
      {castGm && (
        <div className="prompt">
          <p>
            Waiting for <b>{name(castGm.casterId)}</b>'s damage roll for {castGm.name}.
          </p>
          <div className="buttons">
            <button onClick={() => void submit({ type: 'cast.expire' })}>Roll it now</button>
          </div>
        </div>
      )}
      {attackMine && attackPrompt(attackMine)}
      {attackGm && (
        <div className="prompt">
          <p>
            Waiting for <b>{name(attackGm.attackerId)}</b>'s {attackGm.stage === 'hit' ? 'roll to hit' : 'damage roll'} on <b>{name(attackGm.targetId)}</b>.
          </p>
          <div className="buttons">
            <button onClick={() => void submit({ type: 'attack.expire' })}>Roll it now</button>
          </div>
        </div>
      )}
      {deathMine && (
        <div className="prompt">
          <p>
            <b>{name(deathMine)}</b> is dying: roll a <b>death save</b> (10 or more succeeds){vigil(deathMine) ? ', with advantage under an Aura of Vigil' : ''}
            .
          </p>
          <div className="buttons">
            {typedDeath(deathMine) && (
              <input
                aria-label={vigil(deathMine) ? 'Your two d20s' : 'Your d20'}
                size={vigil(deathMine) ? 6 : 4}
                placeholder={vigil(deathMine) ? 'd20 d20' : 'd20'}
                {...field('death-' + deathMine)}
              />
            )}
            <button
              className="primary"
              onClick={() => {
                const natural = naturals(take('death-' + deathMine));
                submit({ type: 'death.roll', creatureId: deathMine, ...(typedDeath(deathMine) && natural.length ? { natural } : {}) });
              }}
            >
              {typedDeath(deathMine) ? 'Enter the death save' : 'Roll the death save'}
            </button>
          </div>
        </div>
      )}
      {deathGm && (
        <div className="prompt">
          <p>
            Waiting for <b>{name(deathGm)}</b>'s death save.
          </p>
          <div className="buttons">
            <button onClick={() => void submit({ type: 'death.expire' })}>Roll it now</button>
          </div>
        </div>
      )}
      {initGm.length > 0 && (
        <div className="prompt">
          <p>
            Waiting for initiative from <b>{initGm.map(name).join(', ')}</b>.
          </p>
          <div className="buttons">
            <button onClick={() => void submit({ type: 'initiative.expire' })}>Roll the rest now</button>
          </div>
        </div>
      )}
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
