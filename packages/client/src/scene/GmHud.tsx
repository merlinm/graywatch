/*
 * The GM HUD: the GM's extra layer over the map, opened with C or the HUD
 * button. On the left, god effects (sweeping changes to hit points, an
 * encounter scaled a step), game effects (a named timer) and the campaign's
 * guide for this map (places, events, people, puzzles); on the right, an
 * info card for everyone on the map. The map stays live in the middle.
 */

import { useEffect, useMemo, useState } from 'react';
import { statusOf, type CampaignGuide, type Creature, type GuideNpc, type SceneIntent, type SceneState, type SceneTimer } from '@graywatch/engine';
import { isDead } from './Board';
import { ask } from '../dialog';
import { StatusBadges, statusLine } from '../status';
import { LoreBlocks, parseLore } from '../lore/LoreText';

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

/** Text the guide holds, as the lore viewer shows it; nothing for none. */
function Md({ text, empty }: { text: string; empty?: string }) {
  if (!text.trim()) return empty ? <p className="muted small">{empty}</p> : null;
  return (
    <div className="hud-md">
      <LoreBlocks blocks={parseLore(text)} />
    </div>
  );
}

/** A panel of the HUD that folds to its title. */
function Panel({ title, children, className, defaultOpen = true }: { title: string; children: React.ReactNode; className?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`hud-panel ${className ?? ''}${open ? '' : ' folded'}`}>
      <button className="hud-panel-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{title}</span>
        <i aria-hidden="true">{open ? '▾' : '▸'}</i>
      </button>
      {open && <div className="hud-panel-body">{children}</div>}
    </section>
  );
}

const sameScene = (a: string, b: string) => !a.trim() || a.trim().toLowerCase() === b.trim().toLowerCase();

export interface GmHudProps {
  creatures: Creature[];
  scene: SceneState;
  sceneName: string;
  campaignId: number;
  guide: CampaignGuide | null;
  /** Keeps the changed guide (the server's answer, or an error). */
  onGuide(g: CampaignGuide): Promise<string | null>;
  submit(intent: SceneIntent): Promise<unknown>;
  onCenter(id: string): void;
  onCenterAt(pos: { x: number; y: number }, radiusFt: number): void;
  showAreas: boolean;
  setShowAreas(on: boolean): void;
  pickedArea: string | null;
  setPickedArea(id: string | null): void;
  onClose(): void;
}

export function GmHud(p: GmHudProps) {
  return (
    <div className="gm-hud" aria-label="GM HUD">
      <div className="hud-col hud-left">
        <div className="hud-title">
          <b>GM HUD</b>
          <span className="muted small">C to close</span>
          <button className="link" aria-label="Close the GM HUD" onClick={p.onClose}>
            ×
          </button>
        </div>
        <GodEffects {...p} />
        <GameEffects {...p} />
        <CampaignPanel {...p} />
      </div>
      <div className="hud-col hud-right">
        <InfoPanel {...p} />
      </div>
    </div>
  );
}

/* ---------------- god effects ---------------- */

function GodEffects({ creatures, scene, submit }: GmHudProps) {
  const combat = scene.combat;
  const fighting = (c: Creature) => (combat ? c.inCombat : !c.hidden);
  const enemies = creatures.filter((c) => c.side === 'foe' && !isDead(c) && fighting(c));
  const players = creatures.filter((c) => c.kind === 'character' && !c.death.dead);
  const encounters = scene.encounters ?? [];
  const [enc, setEnc] = useState<string>(combat?.encounterId ?? encounters.find((e) => !e.finished)?.id ?? 'map');
  const scaleIds = useMemo(() => {
    const foes = creatures.filter((c) => c.kind === 'monster' && c.side === 'foe' && !isDead(c));
    if (enc === 'fight') return foes.filter((c) => c.inCombat).map((c) => c.id);
    const e = encounters.find((x) => x.id === enc);
    return e ? foes.filter((c) => e.monsters.includes(c.id)).map((c) => c.id) : foes.map((c) => c.id);
  }, [creatures, enc, encounters]);
  const steps = [...new Set(scaleIds.map((id) => scene.monsters[id]?.scaled?.steps ?? 0))];
  const stepText = !scaleIds.length ? 'no monsters' : steps.length > 1 ? 'mixed' : steps[0] ? `${steps[0] > 0 ? '+' : ''}${steps[0]} CR` : 'as made';
  const mass = (op: 'heal' | 'damage' | 'one' | 'down', ids: string[], label: string, amount?: number) =>
    void submit({ type: 'gm.mass', op, creatureIds: ids, label, ...(amount ? { amount } : {}) });
  return (
    <Panel title="God effects" className="hud-god">
      <div className="hud-row">
        <span className="hud-label">
          Enemies <b>{enemies.length}</b>
        </span>
        <button
          disabled={!enemies.length}
          title="Every enemy heals 8 hit points, up to its maximum"
          onClick={() =>
            mass(
              'heal',
              enemies.map((c) => c.id),
              'every enemy',
              8,
            )
          }
        >
          +8 HP
        </button>
        <button
          disabled={!enemies.length}
          title="Every enemy takes 8 damage: it can drop them"
          onClick={() =>
            mass(
              'damage',
              enemies.map((c) => c.id),
              'every enemy',
              8,
            )
          }
        >
          −8 HP
        </button>
      </div>
      <div className="hud-row">
        <span className="hud-label">
          Players <b>{players.length}</b>
        </span>
        <button
          disabled={!players.length}
          title="Every player's character drops to 1 hit point (one at 0 gets up at 1)"
          onClick={async () => {
            if (
              await ask({
                title: 'Every character to 1 HP?',
                body: 'Every player character on this map drops to 1 hit point.',
                ok: 'Set to 1 HP',
                danger: true,
              })
            )
              mass(
                'one',
                players.map((c) => c.id),
                'every character',
              );
          }}
        >
          Set to 1 HP
        </button>
        <button
          disabled={!players.some((c) => c.hp > 0)}
          title="Every player's character drops to 0 hit points, dying"
          onClick={async () => {
            if (
              await ask({
                title: 'Down every character?',
                body: 'Every player character on this map drops to 0 hit points and starts dying.',
                ok: 'Down them',
                danger: true,
              })
            )
              mass(
                'down',
                players.filter((c) => c.hp > 0).map((c) => c.id),
                'every character',
              );
          }}
        >
          Down all
        </button>
      </div>
      <div className="hud-row">
        <span className="hud-label">Encounter</span>
        <select aria-label="Which monsters to scale" value={enc} onChange={(e) => setEnc(e.currentTarget.value)}>
          {combat && <option value="fight">The fight</option>}
          {encounters.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
              {e.finished ? ' (over)' : ''}
            </option>
          ))}
          <option value="map">Every enemy on the map</option>
        </select>
      </div>
      <div className="hud-row">
        <span className="hud-label">
          {scaleIds.length} · <i>{stepText}</i>
        </span>
        <button
          disabled={!scaleIds.length}
          title="One step weaker: AC, attack bonus and save DCs −1, damage −2, hit points ÷1.25"
          onClick={() => void submit({ type: 'gm.scale', creatureIds: scaleIds, step: -1 })}
        >
          −1 CR
        </button>
        <button
          disabled={!scaleIds.length}
          title="One step tougher: AC, attack bonus and save DCs +1, damage +2, hit points ×1.25"
          onClick={() => void submit({ type: 'gm.scale', creatureIds: scaleIds, step: 1 })}
        >
          +1 CR
        </button>
      </div>
    </Panel>
  );
}

/* ---------------- game effects ---------------- */

const TIMES = [
  [30, '30 s'],
  [60, '1 min'],
  [120, '2 min'],
  [300, '5 min'],
  [600, '10 min'],
  [1800, '30 min'],
] as const;

function GameEffects({ scene, submit }: GmHudProps) {
  const [name, setName] = useState('');
  const [seconds, setSeconds] = useState(60);
  const [shown, setShown] = useState(true);
  const t = scene.timer;
  return (
    <Panel title="Game effects" className="hud-game">
      {t ? (
        <div className="hud-row">
          <span className="hud-label">
            Timer: <b>{t.name}</b> {t.shown ? '' : <i className="muted">(yours alone)</i>}
          </span>
          <Countdown timer={t} />
          <button onClick={() => void submit({ type: 'timer.clear' })}>Stop</button>
        </div>
      ) : (
        <form
          className="hud-row hud-timer-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void submit({ type: 'timer.set', name: name.trim(), seconds, shown });
          }}
        >
          <input
            aria-label="Timer name"
            placeholder="Timer name: the ritual ends…"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <select aria-label="How long" value={seconds} onChange={(e) => setSeconds(Number(e.currentTarget.value))}>
            {TIMES.map(([s, label]) => (
              <option key={s} value={s}>
                {label}
              </option>
            ))}
          </select>
          <label className="hud-check" title="The players see the timer too">
            <input type="checkbox" checked={shown} onChange={(e) => setShown(e.currentTarget.checked)} /> Players see it
          </label>
          <button type="submit" className="primary" disabled={!name.trim()}>
            Start
          </button>
        </form>
      )}
    </Panel>
  );
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Time left on a timer, ticking each second. */
export function Countdown({ timer }: { timer: SceneTimer }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const left = timer.endsAt - now;
  return <span className={left <= 0 ? 'countdown up' : left < 10_000 ? 'countdown soon' : 'countdown'}>{left <= 0 ? "Time's up" : clock(left)}</span>;
}

/** The timer over the map, for whoever may see it; the GM stops it. */
export function TimerBanner({ timer, onStop }: { timer: SceneTimer; onStop?: () => void }) {
  return (
    <div className="timer-banner" role="timer" aria-label={`Timer: ${timer.name}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 2h6M12 2v3M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9v4l2.5 2" />
      </svg>
      <span className="timer-name">{timer.name}</span>
      <Countdown timer={timer} />
      {onStop && (
        <button className="link" aria-label="Stop the timer" title="Stop the timer" onClick={onStop}>
          ×
        </button>
      )}
    </div>
  );
}

/* ---------------- info cards ---------------- */

function InfoCard({ c, scene, onCenter }: { c: Creature; scene: SceneState; onCenter(id: string): void }) {
  const frac = c.maxHp ? Math.max(0, Math.min(1, c.hp / c.maxHp)) : 0;
  const status = statusOf(c, scene.clock, c.inCombat);
  const slots = (c.spellcasting?.slots ?? []).map((n, l) => ({ l, n, left: n - (c.slotsUsed[l] ?? 0) })).filter((x) => x.l > 0 && x.n > 0);
  const steps = c.kind === 'monster' ? scene.monsters[c.id]?.scaled?.steps : 0;
  return (
    <button className={`hud-card side-${c.side}${isDead(c) ? ' dead' : ''}`} title="Show on the map" onClick={() => onCenter(c.id)}>
      <span className="hud-card-head">
        <b>{c.name}</b>
        {c.hidden && <i className="hud-tag">hidden</i>}
        {steps ? <i className="hud-tag">{`${steps > 0 ? '+' : ''}${steps} CR`}</i> : null}
        <StatusBadges entries={status} max={5} size={15} />
      </span>
      <span className="hud-hp">
        <span className="hud-hp-bar">
          <i style={{ width: `${frac * 100}%`, background: frac > 0.5 ? '#2f8a3a' : frac > 0.25 ? '#d79b1d' : '#c23b3b' }} />
        </span>
        <span>
          {c.hp}/{c.maxHp}
          {c.tempHp ? ` +${c.tempHp}` : ''} HP
        </span>
      </span>
      <span className="hud-stats">
        AC {c.ac} · {c.speedFt} ft
        {c.inCombat && scene.combat ? ` · init ${scene.combat.initiative[c.id] ?? '—'}` : ''}
        {c.hp === 0 && c.kind === 'character' && !c.death.dead ? ` · death saves ${c.death.successes}✓ ${c.death.failures}✗` : ''}
        {c.death.dead ? ' · dead' : ''}
      </span>
      {status.length > 0 && <span className="hud-status">{status.map(statusLine).join(' · ')}</span>}
      {slots.length > 0 && (
        <span className="hud-slots">
          {slots.map((x) => (
            <span key={x.l} className={x.left ? '' : 'spent'}>
              {ORDINAL[x.l]} {x.left}/{x.n}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

function InfoPanel({ creatures, scene, onCenter }: GmHudProps) {
  const [tab, setTab] = useState<'party' | 'npcs'>('party');
  const party = creatures.filter((c) => c.kind === 'character');
  const npcs = creatures
    .filter((c) => c.kind === 'monster')
    .sort((a, b) => Number(b.inCombat) - Number(a.inCombat) || Number(a.hidden) - Number(b.hidden) || a.name.localeCompare(b.name));
  const list = tab === 'party' ? party : npcs;
  return (
    <Panel title="Info" className="hud-info">
      <div className="tabs hud-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'party'} className={tab === 'party' ? 'on' : ''} onClick={() => setTab('party')}>
          Players ({party.length})
        </button>
        <button role="tab" aria-selected={tab === 'npcs'} className={tab === 'npcs' ? 'on' : ''} onClick={() => setTab('npcs')}>
          NPCs ({npcs.length})
        </button>
      </div>
      <div className="hud-cards">
        {list.length ? list.map((c) => <InfoCard key={c.id} c={c} scene={scene} onCenter={onCenter} />) : <p className="muted small">No one here.</p>}
      </div>
    </Panel>
  );
}

/* ---------------- the campaign's guide ---------------- */

type GuideTab = 'areas' | 'events' | 'npcs' | 'puzzles';

function CampaignPanel(p: GmHudProps) {
  const { guide, sceneName, campaignId } = p;
  const [tab, setTab] = useState<GuideTab>('areas');
  if (!guide) return <Panel title="Campaign">{<p className="muted small">Loading the campaign's guide…</p>}</Panel>;
  const empty = !guide.areas.length && !guide.events.length && !guide.npcs.length && !guide.puzzles.length;
  const here = (s: string) => sameScene(s, sceneName);
  const counts: Record<GuideTab, number> = {
    areas: guide.areas.filter((a) => here(a.scene)).length,
    events: guide.events.filter((e) => !e.done).length,
    npcs: guide.npcs.length,
    puzzles: guide.puzzles.filter((x) => here(x.scene)).length,
  };
  return (
    <Panel title="Campaign" className="hud-campaign">
      {empty ? (
        <p className="muted small">
          This campaign has no guide yet. Set out its places, events, people and puzzles on the <a href={`#/campaign/${campaignId}`}>campaign page</a> (Guide),
          or add a built-in campaign there.
        </p>
      ) : (
        <>
          <div className="tabs hud-tabs" role="tablist">
            {(
              [
                ['areas', 'Places'],
                ['events', 'Events'],
                ['npcs', 'People'],
                ['puzzles', 'Puzzles'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {label} <span className="muted">{counts[k]}</span>
              </button>
            ))}
          </div>
          <div className="hud-guide">
            {tab === 'areas' && <Areas {...p} guide={guide} />}
            {tab === 'events' && <Events {...p} guide={guide} />}
            {tab === 'npcs' && <People {...p} guide={guide} />}
            {tab === 'puzzles' && <Puzzles {...p} guide={guide} />}
          </div>
        </>
      )}
    </Panel>
  );
}

function Areas({ guide, sceneName, showAreas, setShowAreas, pickedArea, setPickedArea, onCenterAt }: GmHudProps & { guide: CampaignGuide }) {
  const areas = guide.areas.filter((a) => sameScene(a.scene, sceneName));
  const elsewhere = guide.areas.length - areas.length;
  const picked = areas.find((a) => a.id === pickedArea);
  return (
    <>
      <label className="hud-check">
        <input type="checkbox" checked={showAreas} onChange={(e) => setShowAreas(e.currentTarget.checked)} /> Highlight them on the map
      </label>
      {!areas.length && <p className="muted small">No places marked on this map{elsewhere ? ` (${elsewhere} on other maps)` : ''}.</p>}
      <ul className="hud-list">
        {areas.map((a) => (
          <li key={a.id}>
            <button
              className={a.id === pickedArea ? 'on' : ''}
              onClick={() => {
                setPickedArea(a.id === pickedArea ? null : a.id);
                if (a.id !== pickedArea) onCenterAt({ x: a.x + a.w / 2, y: a.y + a.h / 2 }, Math.max(a.w, a.h) / 2 + 15);
              }}
            >
              {a.name}
            </button>
          </li>
        ))}
      </ul>
      {picked && (
        <div className="hud-detail">
          <h4>{picked.name}</h4>
          <Md text={picked.todo} empty="Nothing noted to do here." />
        </div>
      )}
    </>
  );
}

function Events({ guide, onGuide }: GmHudProps & { guide: CampaignGuide }) {
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const list = [...guide.events].sort((a, b) => Number(a.done) - Number(b.done));
  if (!list.length) return <p className="muted small">No events set out.</p>;
  return (
    <>
      {err && <p className="error small">{err}</p>}
      <ul className="hud-list events">
        {list.map((e) => (
          <li key={e.id} className={e.done ? 'done' : ''}>
            <span className="hud-event-row">
              <input
                type="checkbox"
                aria-label={`${e.title}: done`}
                checked={e.done}
                onChange={async (x) => {
                  const done = x.currentTarget.checked;
                  setErr(await onGuide({ ...guide, events: guide.events.map((y) => (y.id === e.id ? { ...y, done } : y)) }));
                }}
              />
              <button className={open === e.id ? 'on' : ''} onClick={() => setOpen(open === e.id ? null : e.id)}>
                {e.title}
                {e.when && <span className="muted"> · {e.when}</span>}
              </button>
            </span>
            {open === e.id && <Md text={e.details} empty="No details." />}
          </li>
        ))}
      </ul>
    </>
  );
}

function People({ guide, sceneName, creatures, onGuide, onCenter }: GmHudProps & { guide: CampaignGuide }) {
  const [all, setAll] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const onMap = (n: GuideNpc) => creatures.find((c) => c.name.trim().toLowerCase() === n.name.trim().toLowerCase());
  const list = guide.npcs.filter((n) => all || sameScene(n.scene, sceneName) || !!onMap(n));
  const npc = guide.npcs.find((n) => n.id === pick);
  const token = npc ? onMap(npc) : undefined;
  return (
    <>
      <label className="hud-check">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} /> Everyone in the campaign ({guide.npcs.length})
      </label>
      {!list.length && <p className="muted small">No one set out for this map.</p>}
      <ul className="hud-list">
        {list.map((n) => (
          <li key={n.id}>
            <button
              className={n.id === pick ? 'on' : ''}
              onClick={() => {
                setPick(n.id === pick ? null : n.id);
                setEditing(null);
              }}
            >
              {n.name}
              {n.role && <span className="muted"> · {n.role}</span>}
            </button>
          </li>
        ))}
      </ul>
      {npc && (
        <div className="hud-detail">
          <h4>
            {npc.name}
            {token && (
              <button className="link small" onClick={() => onCenter(token.id)}>
                Show on the map
              </button>
            )}
          </h4>
          {npc.scene && <p className="muted small">Met at: {npc.scene}</p>}
          <h5>
            What you know
            {editing === null && (
              <button className="link small" onClick={() => setEditing(npc.info)}>
                Update
              </button>
            )}
          </h5>
          {editing !== null ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const e2 = await onGuide({ ...guide, npcs: guide.npcs.map((x) => (x.id === npc.id ? { ...x, info: editing } : x)) });
                setErr(e2);
                if (!e2) setEditing(null);
              }}
            >
              <textarea aria-label={`What you know of ${npc.name}`} rows={6} value={editing} onChange={(e) => setEditing(e.currentTarget.value)} />
              {err && <p className="error small">{err}</p>}
              <span className="hud-row">
                <button type="submit" className="primary">
                  Save
                </button>
                <button type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </span>
            </form>
          ) : (
            <Md text={npc.info} empty="Nothing yet." />
          )}
          <h5>Dialog guide</h5>
          <Md text={npc.dialog} empty="No dialog guide." />
        </div>
      )}
    </>
  );
}

function Puzzles({ guide, sceneName }: GmHudProps & { guide: CampaignGuide }) {
  const [all, setAll] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [solution, setSolution] = useState(false);
  const list = guide.puzzles.filter((x) => all || sameScene(x.scene, sceneName));
  const pz = guide.puzzles.find((x) => x.id === pick);
  return (
    <>
      <label className="hud-check">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} /> Every puzzle in the campaign ({guide.puzzles.length})
      </label>
      {!list.length && <p className="muted small">No puzzles on this map.</p>}
      <ul className="hud-list">
        {list.map((x) => (
          <li key={x.id}>
            <button
              className={x.id === pick ? 'on' : ''}
              onClick={() => {
                setPick(x.id === pick ? null : x.id);
                setSolution(false);
              }}
            >
              {x.name}
              {all && x.scene && <span className="muted"> · {x.scene}</span>}
            </button>
          </li>
        ))}
      </ul>
      {pz && (
        <div className="hud-detail">
          <h4>{pz.name}</h4>
          <Md text={pz.details} />
          {pz.hints.trim() && (
            <>
              <h5>Hints</h5>
              <Md text={pz.hints} />
            </>
          )}
          <h5>
            Solution
            <button className="link small" onClick={() => setSolution(!solution)}>
              {solution ? 'Hide' : 'Show'}
            </button>
          </h5>
          {solution && <Md text={pz.solution} empty="No solution written." />}
        </div>
      )}
    </>
  );
}
