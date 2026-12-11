/*
 * A scene: the board, what the selected creature can do, the GM's tools,
 * prompts waiting for an answer, and the log. The rules engine runs here too,
 * for previews (paths, areas); the server decides what actually happens.
 */

import { boardOf, findPath, movementBudget, spell, spellArea, type Cell, type Creature, type SceneIntent, type SpellDef } from '@graywatch/engine';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, session, type Me, type SceneView, type StoredEvent } from './api';
import { Board } from './Board';
import { describe } from './log';
import { watchScene } from './socket';

type Mode = { kind: 'move' } | { kind: 'attack'; attackId: string } | { kind: 'cast'; spell: SpellDef; slot: number; targets: string[] };

export function ScenePage({ me, campaignId, sceneId }: { me: Me; campaignId: number; sceneId: number }) {
  const [view, setView] = useState<SceneView | null>(null);
  const [log, setLog] = useState<StoredEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'move' });
  const [hover, setHover] = useState<Cell | null>(null);
  const [entered, setEntered] = useState('');
  const seen = useRef(new Set<number>());

  const addLog = useCallback((events: StoredEvent[]) => {
    const fresh = events.filter((e) => !seen.current.has(e.gpos));
    for (const e of fresh) seen.current.add(e.gpos);
    if (fresh.length) setLog((l) => [...l, ...fresh].sort((a, b) => a.gpos - b.gpos).slice(-300));
  }, []);

  const reload = useCallback(async () => {
    try {
      setView(await api<SceneView>('GET', `/scenes/${campaignId}/${sceneId}`));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [campaignId, sceneId]);

  useEffect(() => {
    reload();
    api<StoredEvent[]>('GET', `/scenes/${campaignId}/${sceneId}/events`).then(addLog, () => undefined);
    let timer: ReturnType<typeof setTimeout> | null = null;
    /* Events come in bursts: reload the view once per burst. */
    const later = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(reload, 50);
    };
    const feed = watchScene(
      campaignId,
      sceneId,
      (events) => {
        addLog(events);
        later();
      },
      later,
    );
    return () => feed.close();
  }, [campaignId, sceneId, reload, addLog]);

  const board = useMemo(() => (view?.map ? boardOf({ scene: view.scene, characters: view.characters, map: view.map }) : null), [view]);
  const gm = view?.role === 'gm';
  const mine = useCallback((c: Creature) => gm || c.controller === String(me.accountId), [gm, me.accountId]);
  const name = useCallback((id: string) => board?.creatures[id]?.name ?? view?.characters[id]?.sheet?.name ?? 'someone', [board, view]);

  const scene = view?.scene;
  const combat = scene?.combat ?? null;
  const activeId = combat && combat.turnIndex >= 0 ? (combat.order[combat.turnIndex] ?? null) : null;

  /* When a turn starts, select its creature if it is mine. */
  const ok = (id: string | null): id is string => !!id && !!board?.creatures[id] && mine(board.creatures[id]!);
  useEffect(() => {
    if (ok(activeId)) setSelected(activeId);
  }, [activeId, board !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  /* Otherwise keep a creature of mine selected. */
  useEffect(() => {
    if (board && !ok(selected)) setSelected(Object.values(board.creatures).find((c) => mine(c) && c.kind === 'character')?.id ?? null);
  }, [board]); // eslint-disable-line react-hooks/exhaustive-deps

  const me_ = selected && board ? (board.creatures[selected] ?? null) : null;
  const canAct = !!me_ && mine(me_);

  const submit = async (intent: SceneIntent) => {
    setError(null);
    try {
      const r = await session.submit(me.accountId, { campaignId, sceneId }, intent);
      if (!r.ok) setError(r.message);
      else {
        addLog(r.events);
        await reload();
      }
      return r.ok;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  };

  /* Previews */
  const preview = useMemo(() => {
    if (!board || !me_ || !hover || !canAct) return { path: null, area: null };
    if (mode.kind === 'move') {
      const budget = combat && me_.inCombat ? movementBudget(me_) : Infinity;
      return { path: findPath(board, me_.id, hover, budget)?.path ?? null, area: null };
    }
    if (mode.kind === 'cast' && (mode.spell.target.kind === 'sphere' || mode.spell.target.kind === 'cone')) {
      try {
        const sphere = mode.spell.target.kind === 'sphere';
        return { path: null, area: spellArea(board, mode.spell, me_, sphere ? hover : null, sphere ? null : hover).cells };
      } catch {
        return { path: null, area: null };
      }
    }
    return { path: null, area: null };
  }, [board, me_, hover, mode, combat, canAct]);

  if (error && !view) return <p className="error">{error}</p>;
  if (!view || !board || !view.map || !scene) return <p>Loading…</p>;

  const targetCount = (m: Extract<Mode, { kind: 'cast' }>) => {
    const t = m.spell.target;
    if (t.kind !== 'creatures' && t.kind !== 'darts') return 0;
    return t.count + (t.perSlot ?? 0) * Math.max(0, m.slot - m.spell.level);
  };

  const onPoint = async (p: Cell) => {
    if (!me_ || !canAct) return;
    if (mode.kind === 'move') {
      const budget = combat && me_.inCombat ? movementBudget(me_) : Infinity;
      const found = findPath(board, me_.id, p, budget);
      if (!found) return setError('No way there within reach');
      await submit({ type: 'move', creatureId: me_.id, path: found.path });
    } else if (mode.kind === 'cast' && mode.spell.target.kind === 'sphere') {
      if (await submit({ type: 'cast', casterId: me_.id, spellId: mode.spell.id, slot: mode.slot, point: p })) setMode({ kind: 'move' });
    } else if (mode.kind === 'cast' && mode.spell.target.kind === 'cone') {
      if (await submit({ type: 'cast', casterId: me_.id, spellId: mode.spell.id, slot: mode.slot, toward: p })) setMode({ kind: 'move' });
    }
  };

  const onToken = async (id: string) => {
    const c = board.creatures[id]!;
    if (mode.kind === 'attack' && me_ && id !== me_.id) {
      await submit({ type: 'attack', attackerId: me_.id, targetId: id, attackId: mode.attackId });
      return;
    }
    if (mode.kind === 'cast' && (mode.spell.target.kind === 'creatures' || mode.spell.target.kind === 'darts')) {
      const max = targetCount(mode);
      const darts = mode.spell.target.kind === 'darts';
      const has = mode.targets.includes(id);
      const targets = darts
        ? mode.targets.length < max
          ? [...mode.targets, id]
          : mode.targets
        : has
          ? mode.targets.filter((t) => t !== id)
          : mode.targets.length < max
            ? [...mode.targets, id]
            : mode.targets;
      setMode({ ...mode, targets });
      return;
    }
    if (mine(c)) setSelected(id);
  };

  const slotsLeft = (lvl: number) => (me_?.spellcasting?.slots[lvl] ?? 0) - (me_?.slotsUsed[lvl] ?? 0);
  const spells = (me_?.spellcasting?.spells ?? []).map((id) => spell(id)).filter((s): s is SpellDef => !!s);
  const prompts = scene.prompts.filter((p) => board.creatures[p.creatureId] && mine(board.creatures[p.creatureId]!));
  const pending = scene.pending;
  const myReactors = pending ? pending.reactors.filter((id) => board.creatures[id] && mine(board.creatures[id]!) && !pending.asked.includes(id)) : [];
  const t = me_?.turn;

  return (
    <div className="scene">
      <div className="main">
        <header className="bar">
          <a href="#/">← Campaigns</a>
          <strong>{scene.name}</strong>
          <span>{combat ? `Combat, round ${combat.round}` : 'Exploring'}</span>
          <span>Clock {Math.floor(scene.clock / 60)} min</span>
          {scene.locked && <span className="tag">locked</span>}
          <span className="tag">{gm ? 'GM' : 'player'}</span>
        </header>
        {error && (
          <p className="error" role="alert" onClick={() => setError(null)}>
            {error}
          </p>
        )}
        <Board
          map={view.map}
          board={board}
          selectedId={selected}
          activeId={activeId}
          targets={mode.kind === 'cast' ? mode.targets : []}
          path={preview.path}
          area={preview.area}
          onPoint={onPoint}
          onHover={setHover}
          onToken={onToken}
        />
        <div className="hint">
          {mode.kind === 'move' && canAct && 'Click the map to move. Click one of your tokens to select it.'}
          {mode.kind === 'attack' && 'Click a creature to attack it.'}
          {mode.kind === 'cast' &&
            (mode.spell.target.kind === 'sphere'
              ? 'Click where the spell lands.'
              : mode.spell.target.kind === 'cone'
                ? 'Click the way the cone points.'
                : `Pick up to ${targetCount(mode)} target(s), then Cast.`)}
          {mode.kind !== 'move' && (
            <button className="link" onClick={() => setMode({ kind: 'move' })}>
              cancel
            </button>
          )}
        </div>
      </div>

      <aside className="side">
        {me_ && (
          <section>
            <h3>
              {me_.name} <small>{canAct ? '' : '(not yours)'}</small>
            </h3>
            <p>
              HP {me_.hp}/{me_.maxHp}
              {me_.tempHp ? ` +${me_.tempHp}` : ''} · AC {me_.ac} · Speed {me_.speedFt} ft{me_.conditions.length ? ` · ${me_.conditions.join(', ')}` : ''}
            </p>
            {combat && activeId === me_.id && t && (
              <p className="small">
                Action {t.actionUsed ? 'used' : 'ready'} · Bonus {t.bonusUsed ? 'used' : 'ready'} · Reaction {t.reactionUsed ? 'used' : 'ready'} · Move left{' '}
                {movementBudget(me_)} ft
              </p>
            )}
            {canAct && (
              <>
                <div className="buttons">
                  {me_.attacks.map((a) => (
                    <button
                      key={a.id}
                      className={mode.kind === 'attack' && mode.attackId === a.id ? 'on' : ''}
                      onClick={() => setMode({ kind: 'attack', attackId: a.id })}
                    >
                      {a.name} (+{a.toHit})
                    </button>
                  ))}
                </div>
                {spells.length > 0 && (
                  <div className="buttons">
                    {spells.map((s) => (
                      <button
                        key={s.id}
                        disabled={s.level > 0 && !me_.spellcasting!.slots.some((_, l) => l >= s.level && slotsLeft(l) > 0)}
                        className={mode.kind === 'cast' && mode.spell.id === s.id ? 'on' : ''}
                        title={s.summary}
                        onClick={() => setMode({ kind: 'cast', spell: s, slot: s.level, targets: [] })}
                      >
                        {s.name}
                        {s.level ? ` (${s.level})` : ''}
                      </button>
                    ))}
                  </div>
                )}
                {mode.kind === 'cast' && mode.spell.level > 0 && (
                  <label>
                    Slot{' '}
                    <select value={mode.slot} onChange={(e) => setMode({ ...mode, slot: Number(e.target.value) })}>
                      {(me_.spellcasting?.slots ?? []).map((_, l) =>
                        l >= mode.spell.level && slotsLeft(l) > 0 ? (
                          <option key={l} value={l}>
                            level {l} ({slotsLeft(l)} left)
                          </option>
                        ) : null,
                      )}
                    </select>
                  </label>
                )}
                {mode.kind === 'cast' && (mode.spell.target.kind === 'creatures' || mode.spell.target.kind === 'darts') && (
                  <button
                    disabled={!mode.targets.length}
                    onClick={async () => {
                      if (await submit({ type: 'cast', casterId: me_.id, spellId: mode.spell.id, slot: mode.slot, targets: mode.targets }))
                        setMode({ kind: 'move' });
                    }}
                  >
                    Cast at {mode.targets.map(name).join(', ') || '…'}
                  </button>
                )}
                <div className="buttons">
                  {(['dash', 'dodge', 'disengage'] as const).map((a) => (
                    <button key={a} onClick={() => submit({ type: 'action', creatureId: me_.id, action: a })}>
                      {a[0]!.toUpperCase() + a.slice(1)}
                    </button>
                  ))}
                  {me_.conditions.includes('prone') && <button onClick={() => submit({ type: 'stand', creatureId: me_.id })}>Stand up</button>}
                  {combat && activeId === me_.id && <button onClick={() => submit({ type: 'turn.end', creatureId: me_.id })}>End turn</button>}
                </div>
              </>
            )}
          </section>
        )}

        {(prompts.length > 0 || myReactors.length > 0) && (
          <section className="prompts">
            <h3>Waiting for you</h3>
            {prompts.map((p) => (
              <div key={p.id} className="prompt">
                {name(p.creatureId)}: {p.ability.toUpperCase()} save, DC {p.dc} ({p.label}){' '}
                {scene.settings.saveRolls === 'entered' && !gm && (
                  <input aria-label="your d20" size={3} value={entered} placeholder="d20" onChange={(e) => setEntered(e.target.value)} />
                )}
                <button
                  onClick={() => {
                    const natural = entered
                      .split(/[ ,/]+/)
                      .filter(Boolean)
                      .map(Number);
                    setEntered('');
                    return submit({
                      type: 'save.roll',
                      promptId: p.id,
                      ...(scene.settings.saveRolls === 'entered' && !gm && natural.length ? { natural } : {}),
                    });
                  }}
                >
                  Roll
                </button>
                {gm && <button onClick={() => submit({ type: 'save.expire', promptId: p.id })}>Time out</button>}
              </div>
            ))}
            {pending &&
              myReactors.map((id) => (
                <div key={id} className="prompt">
                  {name(pending.moverId)} is leaving {name(id)}'s reach. Opportunity attack?{' '}
                  <button
                    onClick={() =>
                      submit({
                        type: 'reaction.respond',
                        reactionId: pending.id,
                        creatureId: id,
                        take: true,
                        attackId: board.creatures[id]!.attacks.find((a) => a.kind === 'melee')?.id ?? board.creatures[id]!.attacks[0]?.id,
                      })
                    }
                  >
                    Attack
                  </button>
                  <button onClick={() => submit({ type: 'reaction.respond', reactionId: pending.id, creatureId: id, take: false })}>Let it go</button>
                </div>
              ))}
          </section>
        )}

        {gm && (
          <section>
            <h3>GM</h3>
            <div className="buttons">
              {combat ? (
                <button onClick={() => submit({ type: 'combat.end' })}>End combat</button>
              ) : (
                <button onClick={() => submit({ type: 'combat.start' })}>Start combat</button>
              )}
              <button disabled={!scene.undo.length} onClick={() => submit({ type: 'action.undo' })}>
                Undo{scene.undo.length ? `: ${scene.undo[scene.undo.length - 1]!.label}` : ''}
              </button>
              <button onClick={() => submit({ type: 'scene.lock', locked: !scene.locked })}>{scene.locked ? 'Unlock' : 'Lock'}</button>
              {!combat && <button onClick={() => submit({ type: 'time.advance', seconds: 60 })}>+1 minute</button>}
              {!combat && <button onClick={() => submit({ type: 'time.advance', seconds: 600 })}>+10 minutes</button>}
              {pending && <button onClick={() => submit({ type: 'reaction.expire', reactionId: pending.id })}>Close reaction</button>}
            </div>
            {me_ && (
              <div className="buttons">
                <button onClick={() => submit({ type: 'gm.set', targetId: me_.id, set: { hidden: !me_.hidden } })}>
                  {me_.hidden ? `Reveal ${me_.name}` : `Hide ${me_.name}`}
                </button>
                {combat && !me_.inCombat && <button onClick={() => submit({ type: 'combat.join', creatureId: me_.id })}>Join combat</button>}
                {combat && activeId !== me_.id && me_.inCombat && (
                  <button onClick={() => submit({ type: 'gm.turn', creatureId: me_.id })}>Give the turn</button>
                )}
              </div>
            )}
          </section>
        )}

        {combat && (
          <section>
            <h3>Initiative</h3>
            <ol className="order">
              {combat.order.map((id) => (
                <li key={id} className={id === activeId ? 'active' : ''}>
                  {name(id)} <small>{combat.initiative[id]}</small>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section className="log">
          <h3>Log</h3>
          <ul>
            {log
              .map((e) => [e, describe(e, name)] as const)
              .filter(([, line]) => line)
              .slice(-80)
              .reverse()
              .map(([e, line]) => (
                <li key={e.gpos}>{line}</li>
              ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}
