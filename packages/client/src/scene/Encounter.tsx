/*
 * The GM's encounter panel. A pulldown at its top picks what it shows:
 * "Entire map" (every token on the map; it is never started or stopped) or
 * one of the scene's encounters (its roster, Start or End, and in combat
 * the initiative order). One encounter is fought at a time. The scene's
 * controls (undo, movement lock, time) are in the top bar.
 */

import { statusOf, type Board, type Encounter as EncounterRoster, type SceneState } from '@graywatch/engine';
import { StatusBadges } from '../status';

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
  view,
  onView,
  onOpen,
  submit,
  playedBy,
  players,
}: {
  scene: SceneState;
  board: Board;
  activeId: string | null;
  /** ENTIRE_MAP or an encounter id. */
  view: string;
  onView(view: string): void;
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
  const shown = encounters.find((e) => e.id === view);
  /* A fight started without an encounter (older scenes) shows on the entire map. */
  const looseFight = !!combat && !running;
  const fightHere = shown ? running?.id === shown.id : looseFight;
  const rosterOf = (id: string) => encounters.find((e) => e.monsters.includes(id));

  const row = (id: string) => {
    const c = board.creatures[id];
    if (!c) return null;
    const idx = combat && fightHere ? combat.order.indexOf(id) : -1;
    const fighting = idx >= 0;
    const roster = c.kind === 'monster' ? rosterOf(id) : undefined;
    return (
      <li key={id} className={id === activeId ? 'active' : ''}>
        {combat && fighting && (
          <span className="init-move">
            <button
              aria-label={`Move ${c.name} up`}
              title="Earlier in the order"
              disabled={idx === 0}
              onClick={() => submit({ type: 'combat.reorder', creatureId: id, index: idx - 1 })}
            >
              ▲
            </button>
            <button
              aria-label={`Move ${c.name} down`}
              title="Later in the order"
              disabled={idx === combat.order.length - 1}
              onClick={() => submit({ type: 'combat.reorder', creatureId: id, index: idx + 1 })}
            >
              ▼
            </button>
          </span>
        )}
        <button className="row" onClick={() => onOpen(id)}>
          <span className="row-name">
            <i className={`dot ${c.side}`} />
            {c.name}
            {c.hidden && <small className="muted"> hidden</small>}
            {c.kind === 'monster' && c.controller && <small className="played-tag"> {playedBy(c.controller)}'s</small>}
          </span>
          <span className="row-num">{!fighting && fightHere && (combat?.initiative[id] ?? '')}</span>
          <span className="row-sub">
            {c.hp}/{c.maxHp} HP · AC {c.ac}
            <StatusBadges entries={statusOf(c, scene.clock, c.inCombat)} size={15} />
            {!shown && roster ? ` · ${roster.name}` : ''}
            {!shown && combat?.order.includes(id) ? ' · fighting' : ''}
          </span>
        </button>
        {c.kind === 'monster' && (
          <select
            className={`attitude ${c.side}`}
            aria-label={`${c.name}'s attitude`}
            title="Enemy: hostile to the party. Neutral: hostile to no one (no opportunity attacks either way, doesn't block). Friendly: on the party's side. Played by: a player moves it and takes its turns (a summons, a hireling)."
            value={c.controller ? `p:${c.controller}` : c.side}
            onChange={(ev) => {
              const v = ev.currentTarget.value;
              void submit({
                type: 'gm.set',
                targetId: id,
                set: v.startsWith('p:') ? { controller: v.slice(2), side: 'party' } : { side: v, ...(c.controller ? { controller: null } : {}) },
              });
            }}
          >
            <option value="foe">Enemy</option>
            <option value="neutral">Neutral</option>
            <option value="party">Friendly</option>
            {players.map((p) => (
              <option key={p.id} value={`p:${p.id}`}>
                Played by {p.name}
              </option>
            ))}
          </select>
        )}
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
        <span className="row-links">
          <button
            className="link"
            title={c.hidden ? 'Let the players see it' : 'Hide it from the players'}
            onClick={() => submit({ type: 'gm.set', targetId: id, set: { hidden: !c.hidden } })}
          >
            {c.hidden ? 'reveal' : 'hide'}
          </button>
          {combat && fightHere && (
            <>
              {fighting && id !== activeId && (
                <button className="link" onClick={() => submit({ type: 'gm.turn', creatureId: id })}>
                  give turn
                </button>
              )}
              {fighting && combat.order.length > 1 && (
                <button className="link" title="Take it out of the fight; it stays on the map" onClick={() => submit({ type: 'combat.leave', creatureId: id })}>
                  take out
                </button>
              )}
              {!fighting && (
                <button
                  className="link"
                  title="Roll its initiative and bring it into the fight"
                  onClick={() => submit({ type: 'combat.join', creatureId: id })}
                >
                  bring in
                </button>
              )}
            </>
          )}
        </span>
      </li>
    );
  };

  const fightRows = combat && fightHere && (
    <>
      <h3>Round {combat.round}</h3>
      <ul className="rows">{combat.order.map(row)}</ul>
    </>
  );
  const others = combat && fightHere ? scene.tokenOrder.filter((id) => !combat.order.includes(id)) : [];

  return (
    <div className="encounter">
      <div className="enc-pick">
        <select
          aria-label="Encounter"
          value={shown ? shown.id : ENTIRE_MAP}
          onChange={(ev) => {
            const v = ev.currentTarget.value;
            if (v === '+') {
              onView(`e${(scene.encounterSeq ?? 0) + 1}`);
              void submit({ type: 'encounter.create' });
            } else onView(v);
          }}
        >
          <option value={ENTIRE_MAP}>Entire map{looseFight ? ' (fighting)' : ''}</option>
          {encounters.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
              {running?.id === e.id ? ' (fighting)' : ''}
            </option>
          ))}
          <option value="+">New encounter…</option>
        </select>
      </div>

      {shown ? (
        <>
          <Roster scene={scene} board={board} e={shown} running={running?.id === shown.id} submit={submit} onDeleted={() => onView(ENTIRE_MAP)} />
          {fightRows}
          {others.length > 0 && (
            <>
              <h3>On the map, not fighting</h3>
              <ul className="rows">{others.map(row)}</ul>
            </>
          )}
        </>
      ) : (
        <>
          {looseFight && (
            <div className="buttons">
              <button onClick={() => submit({ type: 'combat.end' })}>End combat</button>
            </div>
          )}
          {fightRows}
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

/* One prepared encounter: its name, its monsters and its characters. */
function Roster({
  scene,
  board,
  e,
  running,
  submit,
  onDeleted,
}: {
  scene: SceneState;
  board: Board;
  e: EncounterRoster;
  running: boolean;
  submit(intent: object): Promise<boolean>;
  onDeleted(): void;
}) {
  const encounters = scene.encounters ?? [];
  const on = scene.tokenOrder.map((id) => board.creatures[id]).filter((c) => !!c);
  const monsters = on.filter((c) => c.kind === 'monster');
  const characters = on.filter((c) => c.kind === 'character');
  const addable = monsters.filter((c) => !e.monsters.includes(c.id));
  const rename = (name: string) => {
    if (name.trim() && name.trim() !== e.name) void submit({ type: 'encounter.rename', encounterId: e.id, name });
  };
  return (
    <div className={`enc-card ${running ? 'running' : ''}`}>
      <div className="enc-head">
        <input
          key={e.name}
          className="enc-name"
          aria-label="Encounter name"
          defaultValue={e.name}
          maxLength={60}
          onBlur={(ev) => rename(ev.currentTarget.value)}
          onKeyDown={(ev) => ev.key === 'Enter' && ev.currentTarget.blur()}
        />
        {running ? (
          <button onClick={() => submit({ type: 'combat.end' })}>End combat</button>
        ) : (
          <>
            <button
              className="primary"
              disabled={!!scene.combat}
              title={scene.combat ? 'Another fight is on' : 'Roll initiative for this roster'}
              onClick={() => submit({ type: 'combat.start', encounterId: e.id })}
            >
              Start
            </button>
            <button
              className="link"
              onClick={() => {
                if (confirm(`Delete the encounter “${e.name}”? Its tokens stay on the map.`)) {
                  onDeleted();
                  void submit({ type: 'encounter.delete', encounterId: e.id });
                }
              }}
            >
              delete
            </button>
          </>
        )}
      </div>
      <div className="enc-label">Monsters</div>
      <div className="chips">
        {e.monsters.length === 0 && <span className="muted">none yet</span>}
        {e.monsters.map((id) => (
          <span key={id} className="chip">
            {board.creatures[id]?.name ?? id}
            <button
              className="chip-x"
              aria-label={`Remove ${board.creatures[id]?.name ?? id}`}
              onClick={() => submit({ type: 'encounter.remove', encounterId: e.id, creatureId: id })}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      {addable.length > 0 && (
        <select
          className="enc-add"
          aria-label={`Add a monster to ${e.name}`}
          value=""
          onChange={(ev) => ev.currentTarget.value && submit({ type: 'encounter.add', encounterId: e.id, creatureId: ev.currentTarget.value })}
        >
          <option value="">Add a monster…</option>
          {addable.map((c) => {
            const other = encounters.find((x) => x.monsters.includes(c.id));
            return (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.hidden ? ' (hidden)' : ''}
                {other ? ` (from ${other.name})` : ''}
              </option>
            );
          })}
        </select>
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
      <div className="chips">
        {characters.length === 0 && <span className="muted">no characters on the map</span>}
        {characters.map((c) => {
          const inIt = inEncounter(e, c.id, 'character');
          return (
            <button
              key={c.id}
              className={`chip toggle ${inIt ? '' : 'out'}`}
              aria-pressed={inIt}
              title={inIt ? 'Leave out of this encounter' : 'Take into this encounter'}
              onClick={() => submit({ type: inIt ? 'encounter.remove' : 'encounter.add', encounterId: e.id, creatureId: c.id })}
            >
              {c.name} {inIt ? '×' : '+'}
            </button>
          );
        })}
      </div>
    </div>
  );
}
