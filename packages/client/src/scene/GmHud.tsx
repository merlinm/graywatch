/*
 * The GM HUD: the GM's extra layer over the map, opened with C or the HUD
 * button. On the left, god effects (sweeping changes to hit points, an
 * encounter scaled a step), game effects (a named timer) and the campaign's
 * guide for this map (places, events, people, puzzles); on the right, an
 * info card for everyone on the map. The map stays live in the middle.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  PACE_STEPS,
  TOKEN_SIDES,
  LABEL_LIMITS,
  statusOf,
  type MapImage,
  type MapLabel,
  type CampaignGuide,
  type Creature,
  type GuideArea,
  type GuideEvent,
  type GuideNpc,
  type SceneIntent,
  type SceneState,
  type SceneTimer,
} from '@graywatch/engine';
import { isDead } from './Board';
import { api } from '../api';
import { artUrl } from '../art';
import { PicturePicker } from '../pictures/PicturePicker';
import type { Placeable } from '../pictures/pictures';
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

/** A section of the HUD: one tab's page. */
function Panel({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`hud-panel ${className ?? ''}`} aria-label={title}>
      <div className="hud-panel-body">{children}</div>
    </section>
  );
}

/** One effect in the HUD's stack: a seal, a name, what it does, and its controls. */
function FxCard({ mark, title, blurb, tone, children }: { mark: string; title: string; blurb: string; tone?: string; children: React.ReactNode }) {
  return (
    <article className={`hud-fx${tone ? ` ${tone}` : ''}`} aria-label={title}>
      <span className="hud-fx-mark" aria-hidden="true">
        {mark}
      </span>
      <div className="hud-fx-body">
        <h5>{title}</h5>
        <p>{blurb}</p>
        <div className="hud-row">{children}</div>
      </div>
    </article>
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
  /** The map's labels and signs (all of them, hidden ones too). */
  labels: MapLabel[];
  /** Opens one to change (the page's label window). */
  onOpenLabel(l: MapLabel): void;
  /** The kind waiting for a click on the map to be placed, if any; onPlace arms one (again: disarms). */
  placing: MapLabel['kind'] | null;
  onPlace(kind: MapLabel['kind']): void;
  pickedLabel: string | null;
  setPickedLabel(id: string | null): void;
  /**
   * Pictures placed on the map (all of them, hidden ones too), the one picked, and the picture waiting to be placed
   * (its art in the library it came from); onPlaceImage arms one (null: disarms).
   */
  images: MapImage[];
  pickedImage: string | null;
  setPickedImage(id: string | null): void;
  placingImage: string | null;
  onPlaceImage(p: Placeable | null): void;
  /** Whether the Map tab is open: the GM arranges pictures on the map meanwhile. */
  onMapTab(open: boolean): void;
  onClose(): void;
}

/* The HUD's sections, one tab each; more come as tabs. */
const SECTIONS = [
  { key: 'god', label: 'God effects', Page: GodEffects },
  { key: 'game', label: 'Game effects', Page: GameEffects },
  { key: 'campaign', label: 'Campaign', Page: CampaignPanel },
  { key: 'info', label: 'Info', Page: InfoPanel },
  { key: 'map', label: 'Map', Page: MapPanel },
] as const;
type Section = (typeof SECTIONS)[number]['key'];

export function GmHud(p: GmHudProps) {
  /* The tab last open stays open the next time, in this browser. */
  const [tab, setTab] = useState<Section>(() => {
    const t = localStorage.getItem('gw.hudTab');
    return SECTIONS.some((x) => x.key === t) ? (t as Section) : 'god';
  });
  const pick = (t: Section) => {
    setTab(t);
    localStorage.setItem('gw.hudTab', t);
  };
  const { Page } = SECTIONS.find((x) => x.key === tab)!;
  const { onMapTab } = p;
  useEffect(() => {
    onMapTab(tab === 'map');
    return () => onMapTab(false);
  }, [tab, onMapTab]);
  return (
    <div className="gm-hud" aria-label="GM HUD">
      <div className="hud-col hud-right">
        <div className="hud-title">
          <b>GM HUD</b>
          <span className="muted small">C to close</span>
          <button className="link" aria-label="Close the GM HUD" onClick={p.onClose}>
            ×
          </button>
        </div>
        <div className="hud-sections" role="tablist">
          {SECTIONS.map((x) => (
            <button key={x.key} role="tab" aria-selected={tab === x.key} className={tab === x.key ? 'on' : ''} onClick={() => pick(x.key)}>
              {x.label}
            </button>
          ))}
        </div>
        <Page {...p} />
      </div>
    </div>
  );
}

/* ---------------- the map's labels and signs ---------------- */

const KIND_ICON = { label: 'Aa', sign: '⚑' } as const;
const FILTERS = [
  ['all', 'All'],
  ['label', 'Labels'],
  ['sign', 'Signs'],
  ['hidden', 'Hidden'],
] as const;

/** Managing the map's pictures and words. Placing, moving, sizing and turning happen on the map itself. */
function MapPanel(p: GmHudProps) {
  return (
    <>
      <PicturesPanel {...p} />
      <LabelsPanel {...p} />
    </>
  );
}

/** A placed picture's name in the list. */
const imageName = (m: MapImage) => m.name ?? `Picture ${m.id.slice(2)}`;

/** The map's pictures: add one (Graywatch's or from the GM's library), and find, name, layer, hide, order and remove those placed. */
function PicturesPanel({ images, pickedImage, setPickedImage, placingImage, onPlaceImage, submit, onCenterAt, campaignId }: GmHudProps) {
  const src = (art: string) => artUrl(art, campaignId);
  const picked = images.find((m) => m.id === pickedImage);
  const ordered = [...images].reverse();
  return (
    <Panel title="Pictures">
      <div className="hud-h">Add a picture</div>
      <PicturePicker armed={placingImage} onPick={onPlaceImage} />
      <div className="hud-h">On this map ({images.length})</div>
      {placingImage && <p className="hud-armed small">Click the map where the picture goes. Esc to stop.</p>}
      {picked && <PickedPicture key={picked.id} m={picked} submit={submit} />}
      <ul className="hud-labels">
        {ordered.map((m) => (
          <li key={m.id} className={`${m.id === pickedImage ? 'on' : ''} ${m.hidden ? 'is-hidden' : ''}`}>
            <button
              className="hud-label-row"
              title="Pick it, and find it on the map"
              onClick={() => {
                setPickedImage(m.id === pickedImage ? null : m.id);
                onCenterAt({ x: m.x, y: m.y }, Math.max(m.w, m.h) / 2 + 10);
              }}
            >
              <img className="hud-thumb" src={`${src(m.art)}?thumb`} alt="" draggable={false} />
              <span className="hud-label-text">{imageName(m)}</span>
            </button>
            {m.look === 'token' ? (
              <span className="hud-icon" title="A token: stands on the squares like a creature">
                ●
              </span>
            ) : (
              <button
                className="hud-icon"
                title={m.layer === 'over' ? 'Overhead, above the creatures: put it on the floor' : 'On the floor, under the creatures: put it overhead'}
                onClick={() => void submit({ type: 'image.set', id: m.id, layer: m.layer === 'over' ? 'floor' : 'over' })}
              >
                {m.layer === 'over' ? '⌂' : '▁'}
              </button>
            )}
            <button
              className="hud-icon"
              title={m.hidden ? 'Hidden from players: show them' : 'Players can see it: hide it'}
              onClick={() => void submit({ type: 'image.set', id: m.id, hidden: !m.hidden })}
            >
              {m.hidden ? '◌' : '◉'}
            </button>
            <button
              className="hud-icon"
              title="Remove"
              onClick={() => {
                void submit({ type: 'image.remove', id: m.id });
                if (m.id === pickedImage) setPickedImage(null);
              }}
            >
              ×
            </button>
          </li>
        ))}
        {!images.length && <li className="muted small">None yet.</li>}
      </ul>
      <p className="muted small">
        While this tab is open, click a picture on the map to pick it and drag it to move it. Its corners size it (Alt: stretch), its sides stretch it, the knob
        above turns it; Shift for no snapping. A token's four grips size it, a quarter square to six squares. Delete removes it. Overhead pictures (a roof, a
        canopy) cover the creatures and turn see-through over one.
      </p>
    </Panel>
  );
}

/** The picked picture's name, size and turn, to set exactly; and to the front or back of its layer. */
export function PickedPicture({ m, submit }: { m: MapImage; submit: GmHudProps['submit'] }) {
  const [name, setName] = useState(m.name ?? '');
  return (
    <div className="hud-picked-image">
      <label className="hud-field">
        Name
        <input
          value={name}
          maxLength={40}
          placeholder={imageName(m)}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() !== (m.name ?? '') && void submit({ type: 'image.set', id: m.id, name })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <div className="hud-field">
        Look
        <span className="seg">
          <button
            className={m.look !== 'token' ? 'on' : ''}
            title="Drawn as it is, any size, turned any way"
            onClick={() => m.look === 'token' && void submit({ type: 'image.set', id: m.id, look: 'picture' })}
          >
            Picture
          </button>
          <button
            className={m.look === 'token' ? 'on' : ''}
            title="A round token with its name under it, standing on the squares like a creature"
            onClick={() => m.look !== 'token' && void submit({ type: 'image.set', id: m.id, look: 'token' })}
          >
            Token
          </button>
        </span>
      </div>
      {m.look === 'token' && (
        <label className="hud-field">
          Size
          <select value={m.w} onChange={(e) => void submit({ type: 'image.set', id: m.id, w: Number(e.target.value), h: Number(e.target.value) })}>
            {TOKEN_SIDES.map((ft) => (
              <option key={ft} value={ft}>
                {ft} ft
              </option>
            ))}
          </select>
        </label>
      )}
      <PieceLightFields m={m} submit={submit} />
      <label
        className="check"
        title="Scenery is handled only here, while arranging the map; a loose picture can be dragged, and gathered with tokens, at any time"
      >
        <input type="checkbox" checked={!!m.scenery} onChange={(e) => void submit({ type: 'image.set', id: m.id, scenery: e.currentTarget.checked })} />
        Scenery: stays put in play (move it from the Map tab)
      </label>
      <div className="buttons">
        <button onClick={() => void submit({ type: 'image.set', id: m.id, to: 'front' })}>To the front</button>
        <button onClick={() => void submit({ type: 'image.set', id: m.id, to: 'back' })}>To the back</button>
      </div>
    </div>
  );
}

/** Whether the picked piece gives light, and how far: any piece can (a lantern, a brazier, a glowing crystal). */
function PieceLightFields({ m, submit }: { m: MapImage; submit: GmHudProps['submit'] }) {
  const [bright, setBright] = useState(String(m.light?.brightFt ?? 20));
  const [dim, setDim] = useState(String(m.light?.dimFt ?? 20));
  const send = () => {
    const [b, d] = [Number(bright), Number(dim)];
    if (Number.isInteger(b) && Number.isInteger(d) && (b !== m.light?.brightFt || d !== m.light?.dimFt))
      void submit({ type: 'image.set', id: m.id, light: { brightFt: b, dimFt: d } });
  };
  return (
    <>
      <label className="check" title="It lights the ground round it; anyone can light it or put it out (right-click it)">
        <input
          type="checkbox"
          checked={!!m.light}
          onChange={(e) => void submit({ type: 'image.set', id: m.id, light: e.currentTarget.checked ? { brightFt: 20, dimFt: 20 } : null })}
        />
        Gives light
      </label>
      {m.light && (
        <div className="hud-field hud-light">
          <label>
            Bright
            <input type="number" min={0} max={120} step={5} value={bright} onChange={(e) => setBright(e.target.value)} onBlur={send} />
          </label>
          <label>
            Dim
            <input type="number" min={0} max={120} step={5} value={dim} onChange={(e) => setDim(e.target.value)} onBlur={send} />
          </label>
          <label className="check">
            <input type="checkbox" checked={m.light.lit} onChange={(e) => void submit({ type: 'image.lit', id: m.id, lit: e.currentTarget.checked })} />
            Lit
          </label>
        </div>
      )}
    </>
  );
}

/** Managing the map's words: find, change, hide and remove them, and put the guide's places on the map. Placing and moving happen on the map itself. */
function LabelsPanel({ labels, submit, pickedLabel, setPickedLabel, onCenterAt, onOpenLabel, placing, onPlace, guide, sceneName }: GmHudProps) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const shown = labels.filter((l) => filter === 'all' || (filter === 'hidden' ? l.hidden : l.kind === filter));
  const named = new Set(labels.map((l) => l.text.trim().toLowerCase()));
  const places = (guide?.areas ?? []).filter((a) => sameScene(a.scene, sceneName) && a.name.trim() && !named.has(a.name.trim().toLowerCase()));
  const placeLabel = (a: (typeof places)[number]): SceneIntent => ({
    type: 'label.add',
    kind: 'label',
    pos: { x: Math.floor(a.x + a.w / 2), y: Math.floor(a.y + a.h / 2) },
    text: a.name.trim().slice(0, LABEL_LIMITS.text),
  });
  return (
    <>
      <Panel title="Labels and signs">
        <div className="hud-h">Labels and signs ({labels.length})</div>
        <div className="hud-place">
          {(['label', 'sign'] as const).map((k) => (
            <button key={k} className={placing === k ? 'on' : ''} onClick={() => onPlace(k)}>
              <span className="hud-place-icon">{KIND_ICON[k]}</span>
              {k === 'label' ? 'Add a label' : 'Add a sign'}
            </button>
          ))}
        </div>
        {placing && <p className="hud-armed small">Click the map where the {placing} goes. Esc to stop.</p>}
        <span className="seg hud-filter">
          {FILTERS.map(([k, name]) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
              {name}
            </button>
          ))}
        </span>
        <ul className="hud-labels">
          {shown.map((l) => (
            <li key={l.id} className={`${l.id === pickedLabel ? 'on' : ''} ${l.hidden ? 'is-hidden' : ''}`}>
              <button
                className="hud-label-row"
                title="Find it on the map"
                onClick={() => {
                  setPickedLabel(l.id === pickedLabel ? null : l.id);
                  onCenterAt(l.pos, 20);
                }}
              >
                <span className="hud-place-icon">{KIND_ICON[l.kind]}</span>
                <span className="hud-label-text">{l.text}</span>
              </button>
              <button className="hud-icon" title="Change it" onClick={() => onOpenLabel(l)}>
                ✎
              </button>
              <button
                className="hud-icon"
                title={l.hidden ? 'Hidden from players: show them' : 'Players can see it: hide it'}
                onClick={() => void submit({ type: 'label.set', id: l.id, hidden: !l.hidden })}
              >
                {l.hidden ? '◌' : '◉'}
              </button>
              <button
                className="hud-icon"
                title="Remove"
                onClick={() => {
                  void submit({ type: 'label.remove', id: l.id });
                  if (l.id === pickedLabel) setPickedLabel(null);
                }}
              >
                ×
              </button>
            </li>
          ))}
          {!shown.length && <li className="muted small">{labels.length ? 'None of these.' : 'None yet.'}</li>}
        </ul>
        <p className="muted small">
          Right-click one on the map to move it. Click a sign to change it. Players see a label once they have explored its spot, and a sign while they can see
          it.
        </p>
      </Panel>
      {places.length > 0 && (
        <Panel title="Guide places">
          <div className="hud-h">Guide places without a label ({places.length})</div>
          <ul className="hud-labels">
            {places.map((a) => (
              <li key={a.id}>
                <button
                  className="hud-label-row"
                  title="Find it on the map"
                  onClick={() => onCenterAt({ x: a.x + a.w / 2, y: a.y + a.h / 2 }, Math.max(a.w, a.h) / 2 + 10)}
                >
                  <span className="hud-place-icon">Aa</span>
                  <span className="hud-label-text">{a.name}</span>
                </button>
                <button className="hud-icon" title="Put its name on the map as a label" onClick={() => void submit(placeLabel(a))}>
                  ＋
                </button>
              </li>
            ))}
          </ul>
          <div className="buttons">
            <button
              onClick={async () => {
                for (const a of places) await submit(placeLabel(a));
              }}
            >
              Label them all
            </button>
          </div>
        </Panel>
      )}
    </>
  );
}

/* ---------------- god effects ---------------- */

function GodEffects({ creatures, scene, submit }: GmHudProps) {
  const combat = scene.combat;
  const fighting = (c: Creature) => (combat ? c.inCombat : !c.hidden);
  const enemies = creatures.filter((c) => c.side === 'foe' && !isDead(c) && fighting(c));
  const players = creatures.filter((c) => c.kind === 'character');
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
      <FxCard mark="⚔" title={`Enemies · ${enemies.length}`} blurb="Every enemy in the fight (or in sight, out of one) heals or takes 8." tone="foe">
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
      </FxCard>
      <FxCard
        mark="☠"
        title={`Players · ${players.length}`}
        blurb="Every player character goes to 1 hit point (the dead and dying come back at 1), or drops to 0 and dying. You are asked first."
        tone="danger"
      >
        <button
          disabled={!players.length}
          title="Every player's character goes to 1 hit point (one at 0, or dead, gets up at 1)"
          onClick={async () => {
            if (
              await ask({
                title: 'Every character to 1 HP?',
                body: 'Every player character on this map goes to 1 hit point; the dead and dying come back at 1.',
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
      </FxCard>
      <FxCard mark="⚖" title="Scale the encounter" blurb="Monsters keep their stat blocks; AC, to-hit, damage, save DCs and HP move one CR step. Reversible.">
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
      </FxCard>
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

/** How long the screen shakes, and how long a flash takes to fade. */
export const SHAKE_MS = 2200;
export const FLASH_MS = 2600;

function GameEffects({ scene, submit }: GmHudProps) {
  const [name, setName] = useState('');
  const [seconds, setSeconds] = useState(60);
  const [shown, setShown] = useState(true);
  const t = scene.timer;
  return (
    <Panel title="Game effects" className="hud-game">
      <FxCard mark="⧗" title="Timer" blurb="A named countdown on the map, for a ritual, a fuse or a flood. You choose whether the players see it.">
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
      </FxCard>
      <FxCard mark="≋" title="Quake" blurb="The ground shakes: everyone's screen trembles for a couple of seconds.">
        <button onClick={() => void submit({ type: 'screen.fx', kind: 'shake' })}>Shake the screen</button>
      </FxCard>
      <FxCard
        mark="◌"
        title="The world falls away"
        blurb="Everyone's view draws back from the map, fast and then slowing, until it is a speck in the dark. It stays so until you bring it back."
      >
        <button onClick={() => void submit({ type: 'screen.fx', kind: 'fall' })}>Fall away</button>
        <button onClick={() => void submit({ type: 'screen.fx', kind: 'return' })}>Bring it back</button>
      </FxCard>
      <FxCard mark="✸" title="Flash" blurb="A blinding white flash that fades out, for a blast or a burst of holy light.">
        <button onClick={() => void submit({ type: 'screen.fx', kind: 'flash' })}>Flash</button>
      </FxCard>
      <PaceCard pace={scene.pace ?? 100} submit={submit} />
      <FxCard
        mark="❦"
        title="Dark and windy"
        blurb="The players' map dims and dead leaves blow across it on a cold wind, until you end it. Bright light falls to dim for as long as it lasts. You see the map as ever."
        tone={scene.gloom ? 'dark on' : 'dark'}
      >
        <button className={scene.gloom ? 'on' : undefined} aria-pressed={!!scene.gloom} onClick={() => void submit({ type: 'screen.gloom', on: !scene.gloom })}>
          {scene.gloom ? 'End it' : 'Dark and windy'}
        </button>
      </FxCard>
      <FxCard
        mark="●"
        title="Fade to black"
        blurb="Every player's screen goes black until you lift it or move them to another map. You see the table dimmed."
        tone={scene.dark ? 'dark on' : 'dark'}
      >
        <button
          className={scene.dark ? 'on' : undefined}
          aria-pressed={!!scene.dark}
          title={scene.dark ? 'Lift the dark' : 'Fade everyone to black until you lift it, or move the players to another map'}
          onClick={() => void submit({ type: 'screen.dark', on: !scene.dark })}
        >
          {scene.dark ? 'Lift the dark' : 'Fade to black'}
        </button>
      </FxCard>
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
/* Every creature's speed here, from 1% to 1000% in 1-2-5 steps: the slider is chosen as it is let go. */
function PaceCard({ pace, submit }: { pace: number; submit(intent: SceneIntent): Promise<unknown> }) {
  const at = Math.max(0, PACE_STEPS.indexOf(pace as (typeof PACE_STEPS)[number]));
  const [held, setHeld] = useState<number | null>(null);
  const shown = PACE_STEPS[held ?? at]!;
  const choose = () => {
    if (held === null) return;
    setHeld(null);
    if (PACE_STEPS[held] !== pace) void submit({ type: 'scene.pace', pct: PACE_STEPS[held]! });
  };
  return (
    <FxCard
      mark="»"
      title="Speed"
      blurb="Every creature's speed here, from a crawl to a blur: walking, flying, swimming and climbing, after Haste and Slow; a Dash doubles it. Never below 1 ft. Teleports, pushes and your own moves are as ever; movement already spent stays spent."
      tone={pace !== 100 ? 'pace on' : 'pace'}
    >
      <input
        type="range"
        className="hud-pace"
        aria-label="Speed, percent"
        min={0}
        max={PACE_STEPS.length - 1}
        step={1}
        value={held ?? at}
        onChange={(e) => setHeld(Number(e.currentTarget.value))}
        onPointerUp={choose}
        onKeyUp={choose}
        onBlur={choose}
      />
      <b className="hud-pace-value">{shown}%</b>
      {pace !== 100 && <button onClick={() => void submit({ type: 'scene.pace', pct: 100 })}>Normal</button>}
    </FxCard>
  );
}

/* The speed effect over the map, for everyone while it is on; the GM's has the × that ends it. */
export function PaceBanner({ pace, onStop }: { pace: number; onStop?: () => void }) {
  return (
    <div className="timer-banner pace-banner" role="status" aria-label={`Speed ${pace}%`} title="The GM has changed every creature's speed here">
      <span aria-hidden="true">{pace < 100 ? '🐌' : '»'}</span>
      <span className="timer-name">Speed {pace}%</span>
      {onStop && (
        <button className="link" aria-label="Speeds back to normal" title="Speeds back to normal" onClick={onStop}>
          ×
        </button>
      )}
    </div>
  );
}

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

function InfoCard({ c, scene, onCenter, on, noted }: { c: Creature; scene: SceneState; onCenter(id: string): void; on?: boolean; noted?: boolean }) {
  const frac = c.maxHp ? Math.max(0, Math.min(1, c.hp / c.maxHp)) : 0;
  const status = statusOf(c, scene.clock, c.inCombat);
  const slots = (c.spellcasting?.slots ?? []).map((n, l) => ({ l, n, left: n - (c.slotsUsed[l] ?? 0) })).filter((x) => x.l > 0 && x.n > 0);
  const steps = c.kind === 'monster' ? scene.monsters[c.id]?.scaled?.steps : 0;
  return (
    <button
      className={`hud-card side-${c.side}${isDead(c) ? ' dead' : ''}${on ? ' on' : ''}`}
      title={noted === undefined ? 'Show on the map' : 'Show on the map, and its notes'}
      aria-pressed={on}
      onClick={() => onCenter(c.id)}
    >
      <span className="hud-card-head">
        <b>{c.name}</b>
        {noted && <i className="hud-tag noted">notes</i>}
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

function InfoPanel(p: GmHudProps) {
  const { creatures, scene, sceneName, guide, onCenter } = p;
  const [tab, setTab] = useState<'party' | 'npcs'>('party');
  /* The NPC whose guide notes open to the left: a token on the map, or a person of the guide not on it. */
  const [pick, setPick] = useState<{ tokenId?: string; guideId?: string } | null>(null);
  const [all, setAll] = useState(false);
  const party = creatures.filter((c) => c.kind === 'character');
  const npcs = creatures
    .filter((c) => c.kind === 'monster')
    .sort((a, b) => Number(b.inCombat) - Number(a.inCombat) || Number(a.hidden) - Number(b.hidden) || a.name.localeCompare(b.name));
  const list = tab === 'party' ? party : npcs;
  const named = (name: string) => name.trim().toLowerCase();
  const entryOf = (c: Creature) => guide?.npcs.find((n) => named(n.name) === named(c.name));
  /* The guide's people not on the map: those met here, or everyone in the campaign. */
  const offMap = (guide?.npcs ?? []).filter(
    (n) => !npcs.some((c) => named(c.name) === named(n.name)) && (all ? true : !!n.scene.trim() && sameScene(n.scene, sceneName)),
  );
  const token = pick?.tokenId ? npcs.find((c) => c.id === pick.tokenId) : undefined;
  const entry = token ? entryOf(token) : guide?.npcs.find((n) => n.id === pick?.guideId);
  const shown = tab === 'npcs' && pick && (token || entry);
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
        {list.length ? (
          list.map((c) => (
            <InfoCard
              key={c.id}
              c={c}
              scene={scene}
              on={tab === 'npcs' && pick?.tokenId === c.id}
              noted={tab === 'npcs' && !!entryOf(c)}
              onCenter={(id) => {
                onCenter(id);
                if (tab === 'npcs') setPick(pick?.tokenId === id ? null : { tokenId: id });
              }}
            />
          ))
        ) : (
          <p className="muted small">No one here.</p>
        )}
        {tab === 'npcs' && guide && guide.npcs.length > 0 && (
          <div className="hud-offmap">
            <h5>In the guide, not on this map</h5>
            <label className="hud-check">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} /> Everyone in the campaign
            </label>
            {offMap.length ? (
              <ul className="hud-list">
                {offMap.map((n) => (
                  <li key={n.id}>
                    <button className={pick?.guideId === n.id ? 'on' : ''} onClick={() => setPick(pick?.guideId === n.id ? null : { guideId: n.id })}>
                      {n.name}
                      {n.role && <span className="muted"> · {n.role}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No one else.</p>
            )}
          </div>
        )}
      </div>
      {shown && (
        <div className="hud-npc-side">
          <NpcNotes key={entry?.id ?? token?.id} {...p} guide={guide} token={token} entry={entry} onClose={() => setPick(null)} />
        </div>
      )}
    </Panel>
  );
}

/* ---------------- the campaign's guide ---------------- */

function CampaignPanel(p: GmHudProps) {
  const { guide, sceneName, campaignId, pickedArea, setPickedArea } = p;
  /* The one entry open beside the HUD: an event or a puzzle here, a place by the map's own pick (lit up on the map). */
  const [side, setSide] = useState<{ kind: 'event' | 'puzzle'; id: string } | null>(null);
  if (!guide) return <Panel title="Campaign">{<p className="muted small">Loading the campaign's guide…</p>}</Panel>;
  const empty = !guide.areas.length && !guide.events.length && !guide.npcs.length && !guide.puzzles.length;
  const openSide = (kind: 'event' | 'puzzle', id: string) => {
    setPickedArea(null);
    setSide(side?.kind === kind && side.id === id ? null : { kind, id });
  };
  const pickArea = (id: string | null) => {
    setSide(null);
    setPickedArea(id);
  };
  return (
    <Panel title="Campaign" className="hud-campaign">
      {empty ? (
        <p className="muted small">
          This campaign has no guide yet. Set out its places, events, people and puzzles on the <a href={`#/campaign/${campaignId}`}>campaign page</a> (Guide),
          or add a built-in campaign there.
        </p>
      ) : (
        <div className="hud-guide stacked">
          <Areas {...p} guide={guide} setPickedArea={pickArea} />
          <Events {...p} guide={guide} picked={side?.kind === 'event' ? side.id : null} onPick={(id) => openSide('event', id)} onClose={() => setSide(null)} />
          <Puzzles
            {...p}
            guide={guide}
            picked={side?.kind === 'puzzle' ? side.id : null}
            onPick={(id) => openSide('puzzle', id)}
            onClose={() => setSide(null)}
          />
        </div>
      )}
    </Panel>
  );
}

/** The first words of a note, plain, for a line of the scroll. */
function gist(md: string, n = 80): string {
  const t = md
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/[#*_`>[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
}

/** A parchment scroll of entries, rolled at both ends; the one picked opens beside the HUD. */
function Scroll<T extends { id: string; name: string }>({
  items,
  picked,
  onPick,
  mark,
  sub,
  markOf,
  classOf,
}: {
  items: T[];
  picked: string | null;
  onPick(item: T): void;
  mark: string;
  sub(item: T): string;
  markOf?(item: T): string;
  classOf?(item: T): string;
}) {
  return (
    <div className="hud-scroll">
      <ul className="hud-scroll-list">
        {items.map((x) => (
          <li key={x.id} className={classOf?.(x) ?? ''}>
            <button className={x.id === picked ? 'on' : ''} aria-pressed={x.id === picked} onClick={() => onPick(x)}>
              <i className="hud-scroll-mark" aria-hidden="true">
                {markOf?.(x) ?? mark}
              </i>
              <span>
                <b>{x.name}</b>
                {sub(x) && <small>{sub(x)}</small>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A guide entry opened beside the HUD, with its close button. */
function Side({ title, onClose, children, extra }: { title: string; onClose(): void; children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div className="hud-side">
      <div className="hud-detail">
        <h4>
          {title}
          {extra}
          <button className="link hud-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </h4>
        {children}
      </div>
    </div>
  );
}

function Areas({ guide, sceneName, showAreas, setShowAreas, pickedArea, setPickedArea, onCenterAt }: GmHudProps & { guide: CampaignGuide }) {
  const areas = guide.areas.filter((a) => sameScene(a.scene, sceneName));
  const elsewhere = guide.areas.length - areas.length;
  const picked = areas.find((a) => a.id === pickedArea);
  const center = (a: GuideArea) => onCenterAt({ x: a.x + a.w / 2, y: a.y + a.h / 2 }, Math.max(a.w, a.h) / 2 + 15);
  return (
    <section className="hud-guide-part">
      <h5 className="hud-scroll-title">
        Places <span>{areas.length}</span>
        <label className="hud-check">
          <input type="checkbox" checked={showAreas} onChange={(e) => setShowAreas(e.currentTarget.checked)} /> Light them on the map
        </label>
      </h5>
      {areas.length ? (
        <Scroll
          items={areas}
          picked={pickedArea}
          mark="⌖"
          sub={(a) => gist(a.todo)}
          onPick={(a) => {
            setPickedArea(a.id === pickedArea ? null : a.id);
            if (a.id !== pickedArea) center(a);
          }}
        />
      ) : (
        <p className="muted small">No places marked on this map{elsewhere ? ` (${elsewhere} on other maps)` : ''}.</p>
      )}
      {picked && (
        <Side
          title={picked.name}
          onClose={() => setPickedArea(null)}
          extra={
            <button className="link small" onClick={() => center(picked)}>
              Show on the map
            </button>
          }
        >
          <Md text={picked.todo} empty="Nothing noted to do here." />
        </Side>
      )}
    </section>
  );
}

function Events({
  guide,
  onGuide,
  picked,
  onPick,
  onClose,
}: GmHudProps & { guide: CampaignGuide; picked: string | null; onPick(id: string): void; onClose(): void }) {
  const [err, setErr] = useState<string | null>(null);
  const events = guide.events;
  const byId = new Map(events.map((e) => [e.id, e]));
  /* Waiting: an event it comes after is not done yet. */
  const waitsOn = (e: GuideEvent) => e.after.map((id) => byId.get(id)).filter((x): x is GuideEvent => !!x && !x.done);
  const stateOf = (e: GuideEvent) => (e.done ? 'done' : waitsOn(e).length ? 'waiting' : 'ready');
  const rank = { ready: 0, waiting: 1, done: 2 } as const;
  /* Ready first, then waiting, then done; within each, as the guide sets them out. */
  const list = events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank[stateOf(a.e)] - rank[stateOf(b.e)] || a.i - b.i)
    .map((x) => x.e);
  const ev = events.find((e) => e.id === picked);
  const setDone = async (e: GuideEvent, done: boolean) =>
    setErr(await onGuide({ ...guide, events: guide.events.map((y) => (y.id === e.id ? { ...y, done } : y)) }));
  const open = events.filter((e) => !e.done).length;
  return (
    <section className="hud-guide-part">
      <h5 className="hud-scroll-title">
        Events <span>{open ? `${open} to come` : 'all done'}</span>
      </h5>
      {err && <p className="error small">{err}</p>}
      {list.length ? (
        <Scroll
          items={list.map((e) => ({ ...e, name: e.title }))}
          picked={picked}
          mark="!"
          markOf={(e) => (e.done ? '✓' : waitsOn(e).length ? '⧗' : '!')}
          classOf={(e) => `ev-${stateOf(e)}`}
          sub={(e) => {
            const w = waitsOn(e);
            return w.length ? `After: ${w.map((x) => x.title).join('; ')}` : e.when;
          }}
          onPick={(e) => onPick(e.id)}
        />
      ) : (
        <p className="muted small">No events set out.</p>
      )}
      {ev && (
        <Side
          title={ev.title}
          onClose={onClose}
          extra={<i className={`hud-ev-state ev-${stateOf(ev)}`}>{stateOf(ev) === 'done' ? 'done' : stateOf(ev) === 'waiting' ? 'waiting' : 'ready'}</i>}
        >
          {ev.when && (
            <p className="small">
              <b>When:</b> {ev.when}
            </p>
          )}
          <Md text={ev.details} empty="No details." />
          {ev.after.length > 0 && (
            <>
              <h5>Comes after</h5>
              <ul className="hud-chain">
                {ev.after
                  .map((id) => byId.get(id))
                  .filter((x): x is GuideEvent => !!x)
                  .map((x) => (
                    <li key={x.id} className={x.done ? 'done' : 'open'}>
                      <button className="link" onClick={() => onPick(x.id)}>
                        {x.done ? '✓' : '⧗'} {x.title}
                      </button>
                      <span className="muted small">{x.done ? 'done' : 'not yet'}</span>
                    </li>
                  ))}
              </ul>
            </>
          )}
          {events.some((x) => x.after.includes(ev.id)) && (
            <>
              <h5>Leads to</h5>
              <ul className="hud-chain">
                {events
                  .filter((x) => x.after.includes(ev.id))
                  .map((x) => (
                    <li key={x.id} className={x.done ? 'done' : 'open'}>
                      <button className="link" onClick={() => onPick(x.id)}>
                        → {x.title}
                      </button>
                      {x.when && <span className="muted small">{x.when}</span>}
                    </li>
                  ))}
              </ul>
            </>
          )}
          <span className="hud-row">
            <button className={ev.done ? '' : 'primary'} onClick={() => void setDone(ev, !ev.done)}>
              {ev.done ? 'Not done after all' : waitsOn(ev).length ? 'Mark done anyway' : 'Mark done'}
            </button>
          </span>
        </Side>
      )}
    </section>
  );
}

/** An NPC's notes from the campaign guide, beside the NPC list: what the GM knows (kept up to date in play) and the dialog guide. */
function NpcNotes({ guide, sceneName, onGuide, onCenter, token, entry, onClose }: GmHudProps & { token?: Creature; entry?: GuideNpc; onClose(): void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const name = entry?.name ?? token?.name ?? '';
  /* Saves what the GM knows; an NPC with no entry yet gets one, named as its token. */
  const save = async (info: string) => {
    if (!guide) return;
    const npcs = entry
      ? guide.npcs.map((x) => (x.id === entry.id ? { ...x, info } : x))
      : [
          ...guide.npcs,
          {
            id: freeId(
              guide.npcs.map((x) => x.id),
              'npc',
            ),
            name,
            scene: sceneName,
            role: '',
            info,
            dialog: '',
          },
        ];
    const e2 = await onGuide({ ...guide, npcs });
    setErr(e2);
    if (!e2) setEditing(null);
  };
  return (
    <div className="hud-detail">
      <h4>
        {name}
        {token && (
          <button className="link small" onClick={() => onCenter(token.id)}>
            Show on the map
          </button>
        )}
        <button className="link hud-x" aria-label="Close the notes" onClick={onClose}>
          ×
        </button>
      </h4>
      {entry?.role && <p className="small">{entry.role}</p>}
      {entry?.scene && <p className="muted small">Met at: {entry.scene}</p>}
      <h5>
        What you know
        {editing === null && guide && (
          <button className="link small" onClick={() => setEditing(entry?.info ?? '')}>
            {entry ? 'Update' : 'Add notes'}
          </button>
        )}
      </h5>
      {editing !== null ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save(editing);
          }}
        >
          <textarea aria-label={`What you know of ${name}`} rows={6} value={editing} onChange={(e) => setEditing(e.currentTarget.value)} />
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
        <Md text={entry?.info ?? ''} empty={entry ? 'Nothing yet.' : 'Nothing in the campaign guide about them.'} />
      )}
      {entry && (
        <>
          <h5>Dialog guide</h5>
          <Md text={entry.dialog} empty="No dialog guide." />
        </>
      )}
    </div>
  );
}

/** A new id for a guide item: the stem and the first number not taken. */
function freeId(taken: string[], stem: string): string {
  let n = 1;
  while (taken.includes(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}

function Puzzles({
  guide,
  sceneName,
  picked: pick,
  onPick,
  onClose,
}: GmHudProps & { guide: CampaignGuide; picked: string | null; onPick(id: string): void; onClose(): void }) {
  const [all, setAll] = useState(false);
  const list = guide.puzzles.filter((x) => all || sameScene(x.scene, sceneName));
  const pz = list.find((x) => x.id === pick);
  return (
    <section className="hud-guide-part">
      <h5 className="hud-scroll-title">
        Puzzles <span>{list.length}</span>
        <label className="hud-check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} /> All {guide.puzzles.length}
        </label>
      </h5>
      {list.length ? (
        <Scroll items={list} picked={pick} mark="✦" sub={(x) => (all && x.scene ? x.scene : gist(x.details))} onPick={(x) => onPick(x.id)} />
      ) : (
        <p className="muted small">No puzzles on this map.</p>
      )}
      {pz && (
        <Side title={pz.name} onClose={onClose}>
          {pz.scene && <p className="muted small">At: {pz.scene}</p>}
          <Md text={pz.details} />
          {pz.hints.trim() && (
            <>
              <h5>Hints</h5>
              <Md text={pz.hints} />
            </>
          )}
          <h5>Solution</h5>
          <Md text={pz.solution} empty="No solution written." />
        </Side>
      )}
    </section>
  );
}
