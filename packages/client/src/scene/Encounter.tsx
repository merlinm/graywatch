/*
 * The GM's encounter panel. A pulldown at its top picks what it shows:
 * "Entire map" (every token on the map; it is never started or stopped) or
 * one of the scene's encounters (its roster, Start or End, and in combat
 * the initiative order). One encounter is fought at a time. The scene's
 * controls (undo, movement lock, time) are in the top bar.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { statusOf, type Board, type Encounter as EncounterRoster, type SceneState } from '@graywatch/engine';
import { StatusBadges } from '../status';

/* Small line icons for the roster's buttons (24-unit boxes, drawn in the text colour). */
const ICON: Record<string, ReactNode> = {
  foe: <path d="M5 4l9 9M4 9l5 5M19 4l-9 9M20 9l-5 5M7 17l-3 3M17 17l3 3" />,
  neutral: (
    <>
      <circle cx="12" cy="12" r="7" />
      <path d="M8.5 12h7" />
    </>
  ),
  party: <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" />,
  player: (
    <>
      <circle cx="16.5" cy="7.5" r="3.5" />
      <path d="M10.5 21c.8-3.6 3-5.5 6-5.5s5.2 1.9 6 5.5M2 12.5h7M6 9.5l3 3-3 3" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  hidden: (
    <>
      <path d="M2 12s4-7 10-7c2 0 4 .8 5.5 1.8M22 12s-4 7-10 7c-2 0-4-.8-5.5-1.8" />
      <path d="M4 20L20 4" />
    </>
  ),
  turn: <path d="M7 4l12 8-12 8z" />,
  out: (
    <>
      <path d="M10 4H5v16h5" />
      <path d="M14 8l4 4-4 4M18 12H9" />
    </>
  ),
  in: (
    <>
      <path d="M14 4h5v16h-5" />
      <path d="M8 8l4 4-4 4M12 12H3" />
    </>
  ),
  up: <path d="M6 15l6-6 6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  roster: <path d="M4 6h10M4 12h10M4 18h6M17 13l3 3-5 5h-3v-3z" />,
};

function Icon({ name }: { name: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON[name]}
    </svg>
  );
}

/** One of the roster's icon buttons: its words in a tooltip and for screen readers. */
function Tool({ icon, label, on, cls, onClick }: { icon: string; label: string; on?: boolean; cls?: string; onClick(): void }) {
  return (
    <button type="button" className={`enc-tool ${cls ?? ''} ${on ? 'on' : ''}`} aria-label={label} title={label} aria-pressed={on} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

const ATTITUDES = [
  { side: 'foe', label: 'Enemy: hostile to the party' },
  { side: 'neutral', label: "Neutral: hostile to no one (no opportunity attacks either way, doesn't block)" },
  { side: 'party', label: "Friendly: on the party's side" },
] as const;

/** What the panel shows: the entire map, or an encounter's id. */
export const ENTIRE_MAP = 'map';

/** Who an encounter takes in: its monsters, and the characters (all of them unless the GM left some out). */
export function inEncounter(e: EncounterRoster, id: string, kind: 'monster' | 'character'): boolean {
  return kind === 'monster' ? e.monsters.includes(id) : e.allCharacters !== e.characters.includes(id);
}

export function Encounter({
  scene,
  board,
  activeId,
  onOpen,
  submit,
  playedBy,
  players,
}: {
  scene: SceneState;
  board: Board;
  activeId: string | null;
  onOpen(id: string): void;
  submit(intent: object): Promise<boolean>;
  /** The player's name for a monster a player runs (a summons, a hireling). */
  playedBy(userId: string): string;
  /** The campaign's players, who may be handed a monster to run. */
  players: { id: string; name: string }[];
}) {
  const combat = scene.combat;
  const encounters = scene.encounters ?? [];
  const running = combat?.encounterId ? encounters.find((e) => e.id === combat.encounterId) : undefined;
  /*
   * What the panel shows: the GM's pick, else the encounter being fought,
   * else the first one not finished, else the entire map. The panel is
   * drawn afresh each time its tab opens, so it opens on that default.
   */
  const [picked, setPicked] = useState<string | null>(null);
  const fightId = combat?.encounterId ?? null;
  useEffect(() => {
    if (fightId) setPicked(null);
  }, [fightId]);
  const auto = running ?? encounters.find((e) => !e.finished);
  const view = picked === ENTIRE_MAP ? ENTIRE_MAP : (encounters.find((e) => e.id === picked)?.id ?? auto?.id ?? ENTIRE_MAP);
  const shown = encounters.find((e) => e.id === view);
  /* A fight started without an encounter (older scenes) shows on the entire map. */
  const looseFight = !!combat && !running;
  const fightHere = shown ? running?.id === shown.id : looseFight;
  const rosterOf = (id: string) => encounters.find((e) => e.monsters.includes(id));
  /* The monster whose player is being picked, in a small dialog. */
  const [pickFor, setPickFor] = useState<string | null>(null);
  const picking = pickFor ? board.creatures[pickFor] : undefined;
  const [editing, setEditing] = useState(false);

  const row = (id: string) => {
    const c = board.creatures[id];
    if (!c) return null;
    const idx = combat && fightHere ? combat.order.indexOf(id) : -1;
    const fighting = idx >= 0;
    const roster = c.kind === 'monster' ? rosterOf(id) : undefined;
    return (
      <li key={id} className={`enc-row ${id === activeId ? 'active' : ''}`}>
        <button className="row" onClick={() => onOpen(id)}>
          <span className="row-name">
            <i className={`dot ${c.side}`} />
            {c.name}
            {c.hidden && <small className="muted"> hidden</small>}
            {c.kind === 'monster' && c.controller && <small className="played-tag"> {playedBy(c.controller)}'s</small>}
          </span>
          <span className="row-num">{!fighting && fightHere && (combat?.initiative[id] ?? '')}</span>
          <span className="row-sub">
            {c.hp}/{c.maxHp} HP{' '}
            <span className="ac-badge" title={`Armor Class ${c.ac}`}>
              AC {c.ac}
            </span>
            <StatusBadges entries={statusOf(c, scene.clock, c.inCombat)} size={15} />
            {!shown && roster ? ` · ${roster.name}` : ''}
            {!shown && combat?.order.includes(id) ? ' · fighting' : ''}
          </span>
        </button>
        {combat && fighting && (
          <input
            key={`${id}:${combat.initiative[id]}`}
            className="init-num"
            type="number"
            aria-label={`${c.name}'s initiative`}
            title="Initiative: change it to move the creature to its place"
            defaultValue={combat.initiative[id]}
            onBlur={(ev) => {
              const n = Number(ev.currentTarget.value);
              if (ev.currentTarget.value !== '' && Number.isInteger(n) && n !== combat.initiative[id])
                void submit({ type: 'gm.set', targetId: id, set: { initiative: n } });
            }}
            onKeyDown={(ev) => ev.key === 'Enter' && ev.currentTarget.blur()}
          />
        )}
        <div className="enc-tools">
          {c.kind === 'monster' && (
            <span className="enc-seg" role="group" aria-label={`${c.name}'s attitude`}>
              {ATTITUDES.map((a) => (
                <Tool
                  key={a.side}
                  icon={a.side}
                  cls={a.side}
                  label={a.label}
                  on={!c.controller && c.side === a.side}
                  onClick={() => submit({ type: 'gm.set', targetId: id, set: { side: a.side, ...(c.controller ? { controller: null } : {}) } })}
                />
              ))}
            </span>
          )}
          {c.kind === 'monster' && players.length > 0 && (
            <Tool
              icon="player"
              cls="player"
              label={c.controller ? `Played by ${playedBy(c.controller)}: change who plays it` : 'Hand it to a player to run (a summons, a hireling)'}
              on={!!c.controller}
              onClick={() => setPickFor(id)}
            />
          )}
          <Tool
            icon={c.hidden ? 'hidden' : 'eye'}
            label={c.hidden ? 'Hidden from the players: reveal it' : 'Seen by the players: hide it'}
            on={c.hidden}
            onClick={() => submit({ type: 'gm.set', targetId: id, set: { hidden: !c.hidden } })}
          />
          {combat && fighting && (
            <>
              <Tool
                icon="up"
                label="Earlier in the initiative order"
                onClick={() => idx > 0 && submit({ type: 'combat.reorder', creatureId: id, index: idx - 1 })}
              />
              <Tool
                icon="down"
                label="Later in the initiative order"
                onClick={() => idx < combat.order.length - 1 && submit({ type: 'combat.reorder', creatureId: id, index: idx + 1 })}
              />
            </>
          )}
          {combat && fightHere && fighting && id !== activeId && (
            <Tool icon="turn" label="Give it the turn" onClick={() => submit({ type: 'gm.turn', creatureId: id })} />
          )}
          {combat && looseFight && !shown && fighting && combat.order.length > 1 && (
            <Tool icon="out" label="Take it out of the fight (it stays on the map)" onClick={() => submit({ type: 'combat.leave', creatureId: id })} />
          )}
          {combat && looseFight && !shown && !fighting && (
            <Tool icon="in" label="Bring it into the fight (rolls its initiative)" onClick={() => submit({ type: 'combat.join', creatureId: id })} />
          )}
        </div>
      </li>
    );
  };

  const others = combat && looseFight ? scene.tokenOrder.filter((id) => !combat.order.includes(id)) : [];

  const members = shown ? scene.tokenOrder.filter((id) => board.creatures[id] && inEncounter(shown, id, board.creatures[id]!.kind)) : [];
  const count = (kind: 'monster' | 'character') => members.filter((id) => board.creatures[id]!.kind === kind).length;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const open = encounters.filter((e) => !e.finished);
  const done = encounters.filter((e) => e.finished);
  const label = (e: EncounterRoster) => `${e.name}${running?.id === e.id ? ' · fighting' : ''}`;

  return (
    <div className="encounter">
      <div className="enc-pick">
        <select
          aria-label="Encounter"
          value={view}
          onChange={(ev) => {
            const v = ev.currentTarget.value;
            if (v === '+') {
              setPicked(`e${(scene.encounterSeq ?? 0) + 1}`);
              void submit({ type: 'encounter.create' });
            } else setPicked(v);
          }}
        >
          {open.map((e) => (
            <option key={e.id} value={e.id}>
              {label(e)}
            </option>
          ))}
          {done.length > 0 && (
            <optgroup label="Finished">
              {done.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Other">
            <option value={ENTIRE_MAP}>Entire map{looseFight ? ' · fighting' : ''}</option>
            <option value="+">New encounter…</option>
          </optgroup>
        </select>
      </div>

      {shown ? (
        <>
          <div className={`enc-card ${fightHere ? 'running' : ''} ${shown.finished ? 'finished' : ''}`}>
            <div className="enc-head">
              <h3 className="enc-title">{shown.name}</h3>
              <Tool icon="roster" label="Edit roster: name, who is in it, delete" onClick={() => setEditing(true)} />
            </div>
            <div className="muted small">
              {plural(count('monster'), 'monster')} · {plural(count('character'), 'character')}
              {fightHere && combat ? ` · round ${combat.round}` : ''}
              {shown.finished ? ' · finished' : ''}
            </div>
            <div className="buttons">
              {fightHere ? (
                <button className="primary" onClick={() => submit({ type: 'combat.end' })}>
                  End combat
                </button>
              ) : shown.finished ? (
                <button onClick={() => submit({ type: 'encounter.finish', encounterId: shown.id, finished: false })}>Reopen</button>
              ) : (
                <>
                  <button
                    className="primary"
                    disabled={!!combat}
                    title={combat ? 'Another fight is on' : 'Roll initiative for this roster'}
                    onClick={() => submit({ type: 'combat.start', encounterId: shown.id })}
                  >
                    Start combat
                  </button>
                  <button
                    title="It is over: the panel opens on the next encounter from now on"
                    onClick={() => {
                      setPicked(null);
                      void submit({ type: 'encounter.finish', encounterId: shown.id, finished: true });
                    }}
                  >
                    Finish encounter
                  </button>
                </>
              )}
            </div>
          </div>
          {fightHere && combat ? (
            <ul className="rows">{combat.order.map(row)}</ul>
          ) : members.length > 0 ? (
            <ul className="rows">{members.map(row)}</ul>
          ) : (
            <p className="muted small">No one in it yet: open Edit roster to add monsters.</p>
          )}
          {editing && (
            <RosterDialog
              scene={scene}
              board={board}
              e={shown}
              running={fightHere}
              submit={submit}
              onClose={() => setEditing(false)}
              onDeleted={() => (setEditing(false), setPicked(null))}
            />
          )}
        </>
      ) : (
        <>
          {looseFight && combat && (
            <>
              <div className="buttons">
                <button onClick={() => submit({ type: 'combat.end' })}>End combat</button>
              </div>
              <h3>Round {combat.round}</h3>
              <ul className="rows">{combat.order.map(row)}</ul>
            </>
          )}
          {looseFight ? (
            others.length > 0 && (
              <>
                <h3>Not fighting</h3>
                <ul className="rows">{others.map(row)}</ul>
              </>
            )
          ) : (
            <>
              <h3>Entire map</h3>
              {scene.tokenOrder.length === 0 ? <p className="muted">No tokens on the map.</p> : <ul className="rows">{scene.tokenOrder.map(row)}</ul>}
              {encounters.length === 0 && <p className="muted small">To fight, make an encounter: pick “New encounter…” above.</p>}
            </>
          )}
        </>
      )}

      {picking && (
        <div className="enc-modal-back" onClick={() => setPickFor(null)}>
          <div className="enc-modal" role="dialog" aria-label={`Who plays ${picking.name}`} onClick={(ev) => ev.stopPropagation()}>
            <h3>Who plays {picking.name}?</h3>
            <p className="muted small">A player moves it and takes its turns: a summons, a hireling. It joins the party's side.</p>
            <div className="enc-modal-list">
              <button
                className={!picking.controller ? 'on' : ''}
                onClick={() => (setPickFor(null), void submit({ type: 'gm.set', targetId: picking.id, set: { controller: null } }))}
              >
                You (the GM)
              </button>
              {players.map((p) => (
                <button
                  key={p.id}
                  className={picking.controller === p.id ? 'on' : ''}
                  onClick={() => (setPickFor(null), void submit({ type: 'gm.set', targetId: picking.id, set: { controller: p.id, side: 'party' } }))}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <div className="buttons">
              <button onClick={() => setPickFor(null)}>Cancel</button>
            </div>
          </div>
        </div>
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

/* The roster of one encounter, in a dialog: its name, who is in it, and Delete. */
function RosterDialog({
  scene,
  board,
  e,
  running,
  submit,
  onClose,
  onDeleted,
}: {
  scene: SceneState;
  board: Board;
  e: EncounterRoster;
  running: boolean;
  submit(intent: object): Promise<boolean>;
  onClose(): void;
  onDeleted(): void;
}) {
  const encounters = scene.encounters ?? [];
  const on = scene.tokenOrder.map((id) => board.creatures[id]).filter((c) => !!c);
  const monsters = on.filter((c) => c.kind === 'monster');
  const characters = on.filter((c) => c.kind === 'character');
  const order = running ? (scene.combat?.order ?? []) : [];
  const rename = (name: string) => {
    if (name.trim() && name.trim() !== e.name) void submit({ type: 'encounter.rename', encounterId: e.id, name });
  };
  const tick = (id: string, kind: 'monster' | 'character') => {
    const inIt = inEncounter(e, id, kind);
    const other = kind === 'monster' && !inIt ? encounters.find((x) => x.monsters.includes(id)) : undefined;
    const name = board.creatures[id]?.name ?? id;
    return (
      <li key={id} className="enc-tick">
        <label>
          <input
            type="checkbox"
            checked={inIt}
            onChange={() => submit({ type: inIt ? 'encounter.remove' : 'encounter.add', encounterId: e.id, creatureId: id })}
          />
          <i className={`dot ${board.creatures[id]?.side ?? ''}`} />
          {name}
        </label>
        {other ? (
          <small className="muted">in {other.name}</small>
        ) : running && inIt && !order.includes(id) ? (
          <button className="link" onClick={() => submit({ type: 'combat.join', creatureId: id })}>
            bring into the fight
          </button>
        ) : null}
      </li>
    );
  };
  return (
    <div className="enc-modal-back" onClick={onClose}>
      <div className="enc-modal enc-roster" role="dialog" aria-label={`Edit roster: ${e.name}`} onClick={(ev) => ev.stopPropagation()}>
        <div className="enc-head">
          <h3 className="enc-title">Edit roster</h3>
          <button className="link" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <label className="enc-label" htmlFor="enc-name">
          Name
        </label>
        <input
          id="enc-name"
          key={e.name}
          className="enc-name"
          defaultValue={e.name}
          maxLength={60}
          onBlur={(ev) => rename(ev.currentTarget.value)}
          onKeyDown={(ev) => ev.key === 'Enter' && ev.currentTarget.blur()}
        />
        <div className="enc-label">Monsters on the map</div>
        {monsters.length === 0 ? (
          <p className="muted small">No monsters on the map.</p>
        ) : (
          <ul className="enc-ticks">{monsters.map((c) => tick(c.id, 'monster'))}</ul>
        )}
        <div className="enc-label">
          Characters
          <label className="enc-all">
            <input
              type="checkbox"
              checked={e.allCharacters}
              onChange={(ev) => submit({ type: 'encounter.characters', encounterId: e.id, all: ev.currentTarget.checked })}
            />
            all players
          </label>
        </div>
        {characters.length === 0 ? (
          <p className="muted small">No characters on the map.</p>
        ) : (
          <ul className="enc-ticks">{characters.map((c) => tick(c.id, 'character'))}</ul>
        )}
        {running && <p className="muted small">Unticking takes it out of the turn order; ticking brings it in.</p>}
        <div className="buttons enc-roster-foot">
          {!running && (
            <button
              className="danger"
              onClick={() => {
                if (confirm(`Delete the encounter “${e.name}”? Its tokens stay on the map.`)) {
                  onDeleted();
                  void submit({ type: 'encounter.delete', encounterId: e.id });
                }
              }}
            >
              Delete encounter
            </button>
          )}
          <button className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
