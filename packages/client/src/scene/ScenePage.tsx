/*
 * A scene: the map between two collapsible panels. Left, the sheet you act
 * from (the GM also gets the encounter); right, the log, chat and dice.
 * Prompts that stop play open in a window over the map. The rules engine
 * runs here too, for previews (paths, areas); the server decides.
 */

import { boardOf, findPath, movementBudget, spell, spellArea, type Cell, type Creature, type SceneIntent } from '@graywatch/engine';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, session, type Me, type SceneView, type StoredEvent } from '../api';
import type { LogContext } from '../log';
import { watchScene, type Feed, type Mark } from '../socket';
import type { Action } from './actions';
import { Board, hpBand, type Tool } from './Board';
import { Encounter } from './Encounter';
import { PromptModal } from './PromptModal';
import { RightPanel } from './RightPanel';
import { Sheet } from './Sheet';

const MARK_COLORS = ['#e8590c', '#7048e8', '#0ca678', '#d6336c', '#1c7ed6', '#f59f00'];
const TOOLS: { tool: Tool; label: string; key: string; icon: string }[] = [
  { tool: 'inspect', label: 'Inspect', key: 'i', icon: 'M5 3l14 9-6 1-3 6z' },
  { tool: 'ping', label: 'Ping', key: 'p', icon: 'M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7zm0 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z' },
  { tool: 'ruler', label: 'Ruler', key: 'r', icon: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2' },
  { tool: 'pan', label: 'Drag the map', key: 'h', icon: 'M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3' },
];

const usePanel = (key: string) => {
  const [open, setOpen] = useState(() => localStorage.getItem(key) !== 'closed');
  return [open, (v: boolean) => (localStorage.setItem(key, v ? 'open' : 'closed'), setOpen(v))] as const;
};

export function ScenePage({ me, campaignId, sceneId }: { me: Me; campaignId: number; sceneId: number }) {
  const [view, setView] = useState<SceneView | null>(null);
  const [log, setLog] = useState<StoredEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('inspect');
  const [action, setAction] = useState<Action | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const [hover, setHover] = useState<Cell | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [gmTab, setGmTab] = useState<'encounter' | 'sheet'>('encounter');
  const [leftOpen, setLeftOpen] = usePanel('graywatch.left');
  const [rightOpen, setRightOpen] = usePanel('graywatch.right');
  const seen = useRef(new Set<number>());
  const feed = useRef<Feed | null>(null);

  const addLog = useCallback((events: StoredEvent[]) => {
    const fresh = events.filter((e) => !seen.current.has(e.gpos));
    for (const e of fresh) seen.current.add(e.gpos);
    if (fresh.length) setLog((l) => [...l, ...fresh].sort((a, b) => a.gpos - b.gpos).slice(-400));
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
    const later = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(reload, 50);
    };
    feed.current = watchScene(campaignId, sceneId, {
      events(events) {
        addLog(events);
        later();
      },
      reconnect: later,
      mark: (m) => setMarks((ms) => [...ms.filter((x) => Date.now() - x.at < 3000), m]),
    });
    return () => feed.current?.close();
  }, [campaignId, sceneId, reload, addLog]);

  /* Fading pings need a redraw after they expire. */
  useEffect(() => {
    if (!marks.length) return;
    const t = setTimeout(() => setMarks((ms) => ms.filter((x) => Date.now() - x.at < 3000)), 3100);
    return () => clearTimeout(t);
  }, [marks]);

  const board = useMemo(() => (view?.map ? boardOf({ scene: view.scene, characters: view.characters, map: view.map }) : null), [view]);
  const gm = view?.role === 'gm';
  const mineC = useCallback((c: Creature) => gm || c.controller === String(me.accountId), [gm, me.accountId]);
  const mine = useCallback((id: string) => !!board?.creatures[id] && mineC(board.creatures[id]!), [board, mineC]);
  const scene = view?.scene;
  const combat = scene?.combat ?? null;
  const activeId = combat && combat.turnIndex >= 0 ? (combat.order[combat.turnIndex] ?? null) : null;
  const own = useMemo(() => (board ? Object.values(board.creatures).filter((c) => c.controller === String(me.accountId)) : []), [board, me.accountId]);

  /* When a turn starts, show its creature if it is mine (the GM: on the sheet tab only if it is already open). */
  useEffect(() => {
    if (activeId && mine(activeId)) setSelected(activeId);
  }, [activeId, board !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!board) return;
    if (!selected || !board.creatures[selected]) setSelected(gm ? (activeId ?? null) : (own[0]?.id ?? null));
  }, [board]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Keys: Escape cancels; letters pick tools (not while typing). */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
      if (e.key === 'Escape') {
        setAction(null);
        setInspect(null);
        return;
      }
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (t && !e.ctrlKey && !e.metaKey && !e.altKey) setTool(t.tool);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const submit = useCallback(
    async (intent: object) => {
      setError(null);
      try {
        const r = await session.submit(me.accountId, { campaignId, sceneId }, intent as SceneIntent);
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
    },
    [me.accountId, campaignId, sceneId, addLog, reload],
  );

  const actor = selected && board ? (board.creatures[selected] ?? null) : null;
  const budget = (c: Creature) => (combat && c.inCombat ? movementBudget(c) : Infinity);
  const planPath = useCallback(
    (id: string, to: Cell) => (board?.creatures[id] ? (findPath(board, id, to, budget(board.creatures[id]!))?.path ?? null) : null),
    [board],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const castSpell = action?.kind === 'cast' ? spell(action.spellId) : undefined;

  const preview = useMemo(() => {
    if (!board || !actor || !hover || !action) return { path: null, area: null };
    if (action.kind === 'move') return { path: planPath(actor.id, hover), area: null };
    if (castSpell && (castSpell.target.kind === 'sphere' || castSpell.target.kind === 'cone')) {
      try {
        const sphere = castSpell.target.kind === 'sphere';
        return { path: null, area: spellArea(board, castSpell, actor, sphere ? hover : null, sphere ? null : hover).cells };
      } catch {
        return { path: null, area: null };
      }
    }
    return { path: null, area: null };
  }, [board, actor, hover, action, castSpell, planPath]);

  const logCtx: LogContext = useMemo(
    () => ({
      name: (id) => board?.creatures[id]?.name ?? view?.characters[id]?.sheet?.name ?? 'someone',
      who: (userId) => view?.members.find((m) => String(m.accountId) === userId)?.displayName ?? 'someone',
      exactHp: (id) => gm || board?.creatures[id]?.kind !== 'monster',
    }),
    [board, view, gm],
  );

  if (error && !view) return <p className="error">{error}</p>;
  if (!view || !board || !view.map || !scene) return <p className="loading">Loading…</p>;

  const targetCount = () => {
    const t = castSpell?.target;
    if (!t || (t.kind !== 'creatures' && t.kind !== 'darts') || action?.kind !== 'cast') return 0;
    return t.count + (t.perSlot ?? 0) * Math.max(0, action.slot - castSpell!.level);
  };

  const onToken = async (id: string) => {
    if (action?.kind === 'attack' && actor && id !== actor.id) {
      const ok = await submit({ type: 'attack', attackerId: actor.id, targetId: id, attackId: action.attackId });
      if (ok && actor.attacksPerAction <= 1) setAction(null);
      return;
    }
    if (action?.kind === 'cast' && castSpell && (castSpell.target.kind === 'creatures' || castSpell.target.kind === 'darts')) {
      const max = targetCount();
      const has = action.targets.includes(id);
      const targets =
        castSpell.target.kind === 'darts'
          ? action.targets.length < max
            ? [...action.targets, id]
            : action.targets
          : has
            ? action.targets.filter((t) => t !== id)
            : action.targets.length < max
              ? [...action.targets, id]
              : action.targets;
      setAction({ ...action, targets });
      return;
    }
    if (action) return;
    if (mine(id)) {
      setSelected(id);
      setInspect(null);
      if (gm) {
        setGmTab('sheet');
        setLeftOpen(true);
      }
    } else setInspect(id);
  };

  const onPoint = async (p: Cell) => {
    if (!actor || !action) return setInspect(null);
    if (action.kind === 'move') {
      const path = planPath(actor.id, p);
      if (!path) return setError('No way there within reach');
      if (await submit({ type: 'move', creatureId: actor.id, path })) setAction(null);
    } else if (action.kind === 'cast' && castSpell?.target.kind === 'sphere') {
      if (await submit({ type: 'cast', casterId: actor.id, spellId: action.spellId, slot: action.slot, point: p })) setAction(null);
    } else if (action.kind === 'cast' && castSpell?.target.kind === 'cone') {
      if (await submit({ type: 'cast', casterId: actor.id, spellId: action.spellId, slot: action.slot, toward: p })) setAction(null);
    }
  };

  const hint = (() => {
    if (!action) return null;
    if (action.kind === 'move') return `Click where ${actor?.name ?? 'it'} should go (or drag the token).`;
    if (action.kind === 'attack') return `Click the creature to attack with ${actor?.attacks.find((a) => a.id === action.attackId)?.name ?? 'it'}.`;
    if (!castSpell) return null;
    if (castSpell.target.kind === 'sphere') return `${castSpell.name}: click where it lands.`;
    if (castSpell.target.kind === 'cone') return `${castSpell.name}: click the way it points.`;
    return `${castSpell.name}: pick up to ${targetCount()} target${targetCount() > 1 ? 's' : ''}.`;
  })();
  const slotsLeft = (l: number) => (actor?.spellcasting?.slots[l] ?? 0) - (actor?.slotsUsed[l] ?? 0);
  const inspected = inspect ? board.creatures[inspect] : null;
  const memberIndex = (accountId: number) =>
    Math.max(
      0,
      view.members.findIndex((m) => m.accountId === accountId),
    );
  const sheetFor = actor && (
    <Sheet
      creature={actor}
      character={view.characters[actor.id] ?? null}
      canAct={mineC(actor)}
      inCombat={!!combat && actor.inCombat}
      isTurn={activeId === actor.id}
      action={action}
      gm={gm}
      onAction={setAction}
      submit={submit}
    />
  );

  return (
    <div className="scene-layout">
      <header className="topbar">
        <button
          className="icon"
          aria-label={leftOpen ? 'Hide the sheet panel' : 'Show the sheet panel'}
          aria-pressed={leftOpen}
          onClick={() => setLeftOpen(!leftOpen)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 4h18v16H3zM9 4v16" />
          </svg>
        </button>
        <a href="#/">Campaigns</a>
        <strong>{scene.name}</strong>
        <span className="muted">{combat ? `Combat · round ${combat.round}` : 'Exploring'}</span>
        <span className="muted">Clock {Math.floor(scene.clock / 60)} min</span>
        {scene.locked && <span className="chip">movement locked</span>}
        <span className="spacer" />
        <span className="muted">
          {me.displayName}
          {gm ? ' · GM' : ''}
        </span>
        <button
          className="icon"
          aria-label={rightOpen ? 'Hide the log panel' : 'Show the log panel'}
          aria-pressed={rightOpen}
          onClick={() => setRightOpen(!rightOpen)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 4h18v16H3zM15 4v16" />
          </svg>
        </button>
      </header>

      <div className="scene-body">
        {leftOpen && (
          <aside className="panel left" aria-label="Sheet">
            {gm ? (
              <div className="panel-body">
                <div className="tabs" role="tablist">
                  <button role="tab" aria-selected={gmTab === 'encounter'} className={gmTab === 'encounter' ? 'on' : ''} onClick={() => setGmTab('encounter')}>
                    Encounter
                  </button>
                  <button role="tab" aria-selected={gmTab === 'sheet'} className={gmTab === 'sheet' ? 'on' : ''} onClick={() => setGmTab('sheet')}>
                    {actor ? actor.name : 'Sheet'}
                  </button>
                </div>
                <div className="panel-scroll">
                  {gmTab === 'encounter' ? (
                    <Encounter
                      scene={scene}
                      board={board}
                      activeId={activeId}
                      submit={submit}
                      onOpen={(id) => {
                        setSelected(id);
                        setGmTab('sheet');
                      }}
                    />
                  ) : actor ? (
                    <>
                      <div className="buttons gm-tools">
                        <button onClick={() => submit({ type: 'gm.set', targetId: actor.id, set: { hidden: !actor.hidden } })}>
                          {actor.hidden ? 'Reveal' : 'Hide'}
                        </button>
                        {combat && !actor.inCombat && <button onClick={() => submit({ type: 'combat.join', creatureId: actor.id })}>Join combat</button>}
                        {combat && actor.inCombat && activeId !== actor.id && (
                          <button onClick={() => submit({ type: 'gm.turn', creatureId: actor.id })}>Give the turn</button>
                        )}
                      </div>
                      {sheetFor}
                    </>
                  ) : (
                    <p className="muted">Click a creature on the map, or pick one in the encounter.</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="panel-body">
                {own.length > 1 && (
                  <div className="tabs switcher" role="tablist" aria-label="Your creatures">
                    {own.map((c) => (
                      <button
                        key={c.id}
                        role="tab"
                        aria-selected={selected === c.id}
                        className={selected === c.id ? 'on' : ''}
                        onClick={() => setSelected(c.id)}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="panel-scroll">{actor ? sheetFor : <p className="muted">You have no character on this scene.</p>}</div>
              </div>
            )}
          </aside>
        )}

        <main className="map-area">
          <Board
            map={view.map}
            board={board}
            tool={tool}
            aiming={!!action}
            selectedId={selected}
            activeId={activeId}
            inspectId={inspect}
            targets={action?.kind === 'cast' ? action.targets : []}
            path={preview.path}
            area={preview.area}
            marks={marks.map((m) => ({ ...m, color: MARK_COLORS[memberIndex(m.accountId) % MARK_COLORS.length]! }))}
            exactHp={(c) => gm || c.kind !== 'monster'}
            canDrag={(id) => mine(id) && !action}
            planPath={planPath}
            onHover={setHover}
            onPoint={onPoint}
            onToken={onToken}
            onDrop={(id, path) => submit({ type: 'move', creatureId: id, path })}
            onMark={(p) => feed.current?.mark(p)}
          />

          <div className="toolbar" role="toolbar" aria-label="Map tools">
            {TOOLS.map((t) => (
              <button
                key={t.tool}
                className={tool === t.tool ? 'on' : ''}
                aria-pressed={tool === t.tool}
                title={`${t.label} (${t.key.toUpperCase()})`}
                aria-label={t.label}
                onClick={() => setTool(t.tool)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={t.icon} />
                </svg>
              </button>
            ))}
          </div>

          {combat && (
            <div className="initiative" aria-label="Initiative order">
              {combat.turnIndex < 0 && <span className="init-chip active">unseen</span>}
              {combat.order.map((id) => {
                const c = board.creatures[id];
                if (!c) return null;
                return (
                  <button key={id} className={`init-chip ${id === activeId ? 'active' : ''} ${c.hp <= 0 ? 'down' : ''}`} onClick={() => onToken(id)}>
                    <i className={`dot ${c.side}`} />
                    {c.name}
                    <small>{combat.initiative[id]}</small>
                  </button>
                );
              })}
            </div>
          )}

          {inspected && (
            <div className="inspect card" role="status">
              <button className="close" aria-label="Close" onClick={() => setInspect(null)}>
                ×
              </button>
              <b>{inspected.name}</b>
              <div className="muted">
                {gm || inspected.kind !== 'monster' ? `${inspected.hp}/${inspected.maxHp} HP · AC ${inspected.ac}` : hpBand(inspected).label}
                {inspected.conditions.length ? ` · ${inspected.conditions.join(', ')}` : ''}
              </div>
              {actor && actor.id !== inspected.id && (
                <div className="muted">
                  {Math.round(Math.hypot(actor.pos.x - inspected.pos.x, actor.pos.y - inspected.pos.y))} ft from {actor.name}
                </div>
              )}
            </div>
          )}

          {(hint || error) && (
            <div className={`hintbar ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}>
              {error ?? hint}
              {action?.kind === 'cast' && castSpell && castSpell.level > 0 && (
                <select aria-label="Spell slot" value={action.slot} onChange={(e) => setAction({ ...action, slot: Number(e.target.value) })}>
                  {(actor?.spellcasting?.slots ?? []).map((_, l) =>
                    l >= castSpell.level && slotsLeft(l) > 0 ? (
                      <option key={l} value={l}>
                        level {l} slot ({slotsLeft(l)} left)
                      </option>
                    ) : null,
                  )}
                </select>
              )}
              {action?.kind === 'cast' && actor && (castSpell?.target.kind === 'creatures' || castSpell?.target.kind === 'darts') && (
                <button
                  className="primary"
                  disabled={!action.targets.length}
                  onClick={async () => {
                    if (await submit({ type: 'cast', casterId: actor.id, spellId: action.spellId, slot: action.slot, targets: action.targets }))
                      setAction(null);
                  }}
                >
                  Cast{action.targets.length ? ` at ${action.targets.map((t) => board.creatures[t]?.name).join(', ')}` : ''}
                </button>
              )}
              {error ? (
                <button className="link" onClick={() => setError(null)}>
                  dismiss
                </button>
              ) : (
                <button className="link" onClick={() => setAction(null)}>
                  cancel (Esc)
                </button>
              )}
            </div>
          )}

          <PromptModal scene={scene} board={board} mine={mine} gm={gm} submit={submit} />
        </main>

        {rightOpen && (
          <aside className="panel right" aria-label="Log and dice">
            <RightPanel log={log} ctx={logCtx} gm={gm} secretIds={new Set((scene.secretRolls ?? []).map((r) => r.rollId))} submit={submit} />
          </aside>
        )}
      </div>
    </div>
  );
}
