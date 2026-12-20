/*
 * Prompts that stop play and need this person: saving throws to roll and
 * reactions to answer. The only window over the map; drag it by its title.
 */

import { DieGlyph } from './DiceTray';
import {
  attackContext,
  d20Count,
  modeName,
  ownDice,
  parseDice,
  REACTION_TIMEOUT_SEC,
  RuleError,
  type RollKind,
  type AttackWait,
  type Board,
  type CastWait,
  type SceneState,
  vigilOver,
} from '@graywatch/engine';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Each die of a roll like 2d6+1d8, by its sides. */
const sidesOf = (dice: string) => parseDice(dice).flatMap((t) => ('sides' in t ? Array<number>(t.count).fill(t.sides) : []));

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
  /* Dice a player gives for a roll, box by box: `key#0`, `key#1`, … one a die, and `key#t` a total where one is offered. */
  const [typedIn, setTypedIn] = useState<Record<string, string>>({});
  /* A die's box and the total's: typing in one clears the other, so the two never disagree. */
  const field = (k: string) => ({
    value: typedIn[k] ?? '',
    onChange: (e: { target: { value: string } }) =>
      setTypedIn((t) => {
        const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 3);
        const base = k.slice(0, k.lastIndexOf('#'));
        const other = (x: string) => x.startsWith(base + '#') && (k.endsWith('#t') ? !x.endsWith('#t') : x.endsWith('#t'));
        return { ...Object.fromEntries(Object.entries(t).filter(([x]) => !other(x))), [k]: v };
      }),
  });
  /* What the player gave: the total, each die, nothing (Roll), or some dice but not all (not yet to be sent). */
  const given = (key: string, sides: number[], total: boolean): number | number[] | null | 'partial' => {
    if (!sides.length) return [];
    if (total && typedIn[key + '#t']) return Number(typedIn[key + '#t']);
    const each = sides.map((_, i) => typedIn[`${key}#${i}`] ?? '');
    const n = each.filter(Boolean).length;
    return n === 0 ? null : n < each.length ? 'partial' : each.map(Number);
  };
  const clear = (key: string) => setTypedIn((t) => Object.fromEntries(Object.entries(t).filter(([k]) => !k.startsWith(key + '#'))));
  /* Each die: the die itself, its box beneath. */
  const dieBoxes = (key: string, sides: number[]) =>
    sides.map((n, i) => (
      <label key={i} className="die-slot">
        <DieGlyph sides={n} />
        <input className="die-box" inputMode="numeric" aria-label={`d${n}`} {...field(`${key}#${i}`)} />
      </label>
    ));
  /* The boxes: one a die; for damage of more than one die, the dice in a row with their sum added up, and above the sum a box for the total alone. */
  const boxes = (key: string, sides: number[], total: boolean) => {
    if (!total || sides.length < 2) return <span className="dice-boxes">{dieBoxes(key, sides)}</span>;
    const sum = sides.reduce((a, _, i) => a + Number(typedIn[`${key}#${i}`] || 0), 0);
    return (
      <span className="dice-grid" style={{ gridTemplateColumns: `repeat(${sides.length + 2}, auto)` }}>
        {sides.map((n, i) => (
          <DieGlyph key={i} sides={n} />
        ))}
        <span className="muted small dice-or">or</span>
        <input className="die-box die-total" inputMode="numeric" aria-label="Total" placeholder="total" {...field(`${key}#t`)} />
        {sides.map((n, i) => (
          <input key={i} className="die-box" inputMode="numeric" aria-label={`d${n}`} {...field(`${key}#${i}`)} />
        ))}
        <span className="dice-eq">=</span>
        <input className="die-box die-total die-sum" readOnly tabIndex={-1} aria-label="Sum of the dice" value={sum || ''} />
      </span>
    );
  };
  /* The buttons under the dice: with dice of their own to give, Use my dice (once they are all in) or Use game dice; else just the roll. */
  const rollButtons = (mine: boolean, g: unknown, label: string, roll: (own: boolean) => void, extra?: ReactNode) => {
    const ready = g !== null && g !== 'partial';
    return (
      <div className="buttons roll-buttons">
        {mine && (
          <button
            className={ready ? 'primary' : undefined}
            disabled={!ready}
            title={ready ? undefined : 'Enter every die, or the total'}
            onClick={() => roll(true)}
          >
            Use my dice
          </button>
        )}
        <button className={ready ? undefined : 'primary'} onClick={() => roll(false)}>
          {mine ? 'Use game dice' : label}
        </button>
        {extra}
      </div>
    );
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
  /* The GM never gives dice; a player may, where the campaign and the GM allow it (or presses Roll). */
  const own = (creatureId: string, kind: RollKind) => !gm && ownDice(scene.settings, board.creatures[creatureId]?.controller ?? null, kind);
  const hint = (total: boolean) => (
    <p className="muted small dice-hint">Use the game dice, or enter the dice you rolled{total ? ': each die, or the total' : ''}.</p>
  );
  /* A d20 roll's row: the boxes (two or three with advantage or disadvantage) and the button, Roll until dice are given. */
  const d20Row = (key: string, n: number, mine: boolean, label: string, send: (natural?: number[]) => unknown, extra?: ReactNode) => {
    const g = mine ? given(key, Array(n).fill(20), false) : null;
    return (
      <>
        {mine && <div className="buttons">{boxes(key, Array(n).fill(20), false)}</div>}
        {rollButtons(
          mine,
          g,
          label,
          (own) => {
            clear(key);
            send(own && Array.isArray(g) ? g : undefined);
          },
          extra,
        )}
      </>
    );
  };
  /* The player's own attack: to hit (two d20s with advantage or disadvantage), then each part of its damage. */
  const attackPrompt = (w: AttackWait) => {
    const typedA = own(w.attackerId, 'attacks');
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
          {typedA && hint(false)}
          {d20Row(
            key,
            n,
            typedA,
            'Roll to hit',
            (natural) => submit({ type: 'attack.hit', ...(natural ? { natural } : {}) }),
            <button onClick={() => void submit({ type: 'attack.cancel' })}>Cancel</button>,
          )}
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
        {typedA && hint(parts.some((p) => sidesOf(p.dice).length > 1))}
        {damageRows(parts, key, typedA)}
        {damageButton(parts, key, typedA, (dice) => submit({ type: 'attack.damage', ...(dice ? { dice } : {}) }))}
      </div>
    );
  };
  type Part = { dice: string; count: number; type: string; bonus: number; targetId?: string; from?: string };
  /* The dice of a damage roll, part by part, with boxes for each part's dice (or its total) where the player may give their own. */
  const damageRows = (parts: Part[], key: string, typed: boolean) =>
    parts.map((p, k) => {
      const flat = !sidesOf(p.dice).length;
      return (
        <div key={k} className="buttons damage-part">
          <span>
            {k > 0 && <span className="part-plus">+ </span>}
            {p.from && <b>{p.from}: </b>}
            {flat ? `${p.bonus} ${p.type}` : `${p.dice} ${p.type}${p.bonus ? ` ${p.bonus < 0 ? '−' : '+'} ${Math.abs(p.bonus)}` : ''}`}
            {p.targetId ? ` at ${name(p.targetId)}` : ''}
          </span>
          {typed && !flat && boxes(`${key}-${k}`, sidesOf(p.dice), true)}
        </div>
      );
    });
  /* Use my dice once every part has its dice (or its total), or the game's dice. */
  const damageButton = (parts: Part[], key: string, typed: boolean, send: (dice?: (number | number[])[]) => unknown, extra?: ReactNode) => {
    const each = typed ? parts.map((p, k) => given(`${key}-${k}`, sidesOf(p.dice), true)) : [];
    const ready = typed && each.every((g) => g !== null && g !== 'partial');
    /* What the player's dice come to, every part and its bonus together (before resistances and the like). */
    const sum = ready
      ? parts.reduce((n, p, k) => {
          const g = each[k] as number | number[];
          return n + p.bonus + (typeof g === 'number' ? g : g.reduce((a, b) => a + b, 0));
        }, 0)
      : null;
    return (
      <>
        {sum !== null && parts.length > 1 && (
          <p className="damage-sum">
            Damage, all together: <b>{sum}</b>
          </p>
        )}
        {rollButtons(
          typed,
          ready ? each : null,
          'Roll damage',
          (own) => {
            parts.forEach((_, k) => clear(`${key}-${k}`));
            send(own && ready ? (each as (number | number[])[]) : undefined);
          },
          extra,
        )}
      </>
    );
  };
  /* The caster's own spell damage, rolled before the cast goes ahead. */
  const castPrompt = (w: CastWait) => {
    const typedC = own(w.casterId, 'spellDamage');
    const key = 'cast';
    return (
      <div className="prompt">
        <p>
          <b>{name(w.casterId)}</b> casts <b>{w.name}</b>: roll its damage.
        </p>
        {typedC && hint(w.parts.some((p) => sidesOf(p.dice).length > 1))}
        {damageRows(w.parts, key, typedC)}
        {damageButton(
          w.parts,
          key,
          typedC,
          (dice) => submit({ type: 'cast.roll', ...(dice ? { dice } : {}) }),
          <button onClick={() => void submit({ type: 'cast.cancel' })}>Cancel</button>,
        )}
      </div>
    );
  };
  /* An Aura of Vigil gives the dying advantage: two dice to type. */
  const vigil = (creatureId: string) => {
    const who = board.creatures[creatureId];
    return !!who && vigilOver(board, who);
  };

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
          {own(p.creatureId, 'saves') && hint(false)}
          {d20Row(p.id, 1, own(p.creatureId, 'saves'), 'Roll the save', (natural) =>
            submit({ type: 'save.roll', promptId: p.id, ...(natural ? { natural } : {}) }),
          )}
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
            {own(id, 'initiative') && hint(false)}
            {d20Row('init-' + id, adv ? 2 : 1, own(id, 'initiative'), 'Roll initiative', (natural) =>
              submit({ type: 'initiative.roll', creatureId: id, ...(natural ? { natural } : {}) }),
            )}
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
          {own(deathMine, 'checks') && hint(false)}
          {d20Row('death-' + deathMine, vigil(deathMine) ? 2 : 1, own(deathMine, 'checks'), 'Roll the death save', (natural) =>
            submit({ type: 'death.roll', creatureId: deathMine, ...(natural ? { natural } : {}) }),
          )}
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
