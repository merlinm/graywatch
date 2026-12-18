/*
 * How the map is shown, chosen by each viewer (kept in this browser):
 * the picture only, the terrain by colour with its legend, or the picture
 * with the terrain over it at an opacity of the viewer's choice (the
 * legend stays solid). The whole panel folds away to one small button,
 * and starts folded.
 * Map pictures are managed on the campaign page.
 */

import { laddersOf, TERRAIN, type GridMap, type LightLevel } from '@graywatch/engine';
import { useMemo } from 'react';
import { TERRAIN_COLORS } from './Board';
import { DoorIcon } from './DoorIcon';
import type { RaisedLimit } from './raised';
import { ask } from '../dialog';

export type MapMode = 'picture' | 'terrain' | 'overlay';

export interface MapViewPrefs {
  mode: MapMode | null;
  /** Terrain opacity in overlay mode, 0 to 1. */
  opacity: number;
  /** Folded to its button: every map opens folded; the mode and opacity are remembered. */
  collapsed: boolean;
  /** Door icons in picture mode; the other modes always show them. */
  doors: boolean;
  /** The 3D view: the board tilted back, the figures standing up on it. Off to start with. */
  on3d: boolean;
  /** How far the board tilts in the 3D view, in degrees. */
  tilt: number;
  /** How far the board is turned in the 3D view, in degrees clockwise from north up. */
  yaw: number;
  /** Walls and the map's levels standing up in the 3D view. */
  raised: boolean;
  /** How figures stand in the 3D view: picture cards on posts, or chips lying on the board with the picture on top. */
  figures: 'cards' | 'chips';
}

/** Degrees from north, 0 to 359. */
/** Degrees from north, 0 up to 360, to a hundredth (a turn stops where it was let go, not at the nearest degree). */
export const normYaw = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? (Math.round((((v % 360) + 360) % 360) * 100) / 100) % 360 : 0);

export const TILT_MIN = 0;
export const TILT_MAX = 55;
const tiltOf = (v: unknown) => (typeof v === 'number' ? Math.min(TILT_MAX, Math.max(TILT_MIN, v)) : 40);

const KEY = 'gw.mapView';

export function loadMapView(): MapViewPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<MapViewPrefs> | null;
    return {
      mode: v?.mode ?? null,
      opacity: typeof v?.opacity === 'number' ? v.opacity : 0.25,
      collapsed: true,
      doors: v?.doors !== false,
      on3d: v?.on3d === true,
      tilt: tiltOf(v?.tilt),
      yaw: normYaw(v?.yaw),
      raised: v?.raised !== false,
      figures: v?.figures === 'chips' ? 'chips' : 'cards',
    };
  } catch {
    return { mode: null, opacity: 0.25, collapsed: true, doors: true, on3d: false, tilt: 40, yaw: 0, raised: true, figures: 'cards' };
  }
}

export function saveMapView(p: MapViewPrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

/** With no choice made, a map with a picture opens in overlay, one without in terrain. */
export const effectiveMode = (p: MapViewPrefs, hasPicture: boolean): MapMode => p.mode ?? (hasPicture ? 'overlay' : 'terrain');

/** Whether door icons are drawn: always but in picture mode, where the viewer chooses. */
export const showDoors = (p: MapViewPrefs, hasPicture: boolean): boolean => effectiveMode(p, hasPicture) !== 'picture' || p.doors;

/** Legend order: passable ground, then doors (shut, open), then what blocks. */
const order = (k: string) => (k === '+' ? 1 : k === '/' ? 2 : TERRAIN[k]!.walkable ? 0 : 3);

/** How the legend describes a kind of terrain. */
function rule(code: string): string {
  if (code === '+') return 'a wall until the GM opens it';
  if (code === '/') return 'passable until the GM shuts it';
  const t = TERRAIN[code]!;
  if (!t.walkable) return t.blocksSight ? 'impassable, blocks sight' : 'impassable';
  if (t.slippery) return 'passable, icy (double cost; a Dexterity save every 5 ft, or fall prone)';
  if (t.difficult) return 'passable, difficult (double cost)';
  if (t.name === 'hazard') return 'passable, hazard';
  return 'passable';
}

export function MapView({
  map,
  heights,
  prefs,
  raisedLimit,
  hasPicture,
  gm,
  onPrefs,
  fog,
}: {
  map: GridMap;
  /** The scene's heights; null: flat. */
  heights: string | null;
  prefs: MapViewPrefs;
  /** What the 3D view left flat: the map has too many sides to raise it all. */
  raisedLimit?: RaisedLimit;
  hasPicture: boolean;
  gm: boolean;
  onPrefs(p: MapViewPrefs): void;
  /** The GM's fog and light controls; none for players. */
  fog?: FogControls;
}) {
  const mode = effectiveMode(prefs, hasPicture);
  /* Only the kinds this map has, passable first. */
  const present = useMemo(() => {
    /* Doors are two entries, shut and open, whichever the map shows now: the GM opens and shuts them. */
    const seen = new Set(map.terrain);
    if (seen.has('+') || seen.has('/')) (seen.add('+'), seen.add('/'));
    return Object.keys(TERRAIN)
      .filter((k) => seen.has(k))
      .sort((a, b) => order(a) - order(b));
  }, [map]);
  const modes: [MapMode, string][] = [
    ['picture', 'Picture'],
    ['terrain', 'Terrain'],
    ['overlay', 'Overlay'],
  ];
  const label = modes.find(([m]) => m === mode)![1];
  /* Its button, at the foot of the map's right-hand rail: layers, with what the view is now in its title. */
  const fogNote = fog?.on ? ` · fog${fog.paused ? ' (revealing paused)' : ''}` : '';
  const toggle = (
    <button
      className={`mapview-toggle ${prefs.collapsed ? '' : 'on'}`}
      aria-label={prefs.collapsed ? 'Show the map view panel' : 'Fold the map view panel'}
      aria-expanded={!prefs.collapsed}
      title={`Map view: ${label}${prefs.on3d ? ' · 3D' : ''}${fogNote}`}
      onClick={() => onPrefs({ ...prefs, collapsed: !prefs.collapsed })}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3 21 8l-9 5-9-5z" />
        <path d="m3 12 9 5 9-5" />
        <path d="m3 16 9 5 9-5" />
      </svg>
      {fog?.on && <span className="mapview-fog-dot" aria-hidden="true" />}
    </button>
  );
  if (prefs.collapsed) return <div className="mapview-wrap">{toggle}</div>;
  return (
    <div className="mapview-wrap">
      {toggle}
      <div className="mapview" aria-label="Map view">
        <div className="mapview-top">
          <div className="seg" role="radiogroup" aria-label="Map view">
            {modes.map(([m, text]) => (
              <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => onPrefs({ ...prefs, mode: m })}>
                {text}
              </button>
            ))}
          </div>
        </div>
        {mode === 'overlay' && (
          <label className="mapview-opacity">
            Terrain
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(prefs.opacity * 100)}
              aria-label="Terrain overlay opacity"
              onChange={(e) => onPrefs({ ...prefs, opacity: Number(e.currentTarget.value) / 100 })}
            />
            <span>{Math.round(prefs.opacity * 100)}%</span>
          </label>
        )}
        {mode === 'picture' && present.includes('+') && (
          <label className="mapview-doors">
            <input type="checkbox" checked={prefs.doors} onChange={(e) => onPrefs({ ...prefs, doors: e.currentTarget.checked })} />
            <i>
              <DoorIcon open={false} size={14} />
            </i>
            Show doors
          </label>
        )}
        <View3d prefs={prefs} onPrefs={onPrefs} raisedLimit={raisedLimit} />
        {mode !== 'terrain' && !hasPicture && <p className="mapview-note">This map has no picture{gm ? ': add one on the campaign page' : ' yet'}.</p>}
        {fog && <FogPanel {...fog} />}
        {mode !== 'picture' && (
          <div className="legend">
            <ul>
              {present.map((k) => (
                <li key={k}>
                  <i style={{ background: TERRAIN_COLORS[k] }}>{(k === '+' || k === '/') && <DoorIcon open={k === '/'} size={14} />}</i>
                  <span>
                    <b>{k === '+' ? 'shut door' : TERRAIN[k]!.name}</b> {rule(k)}
                  </span>
                </li>
              ))}
            </ul>
            {heights && (
              <ul className="legend-heights">
                <li>
                  <i className="legend-ledge" />
                  <span>
                    <b>Ledge</b> between two of the three levels (high, middle, low), the lower on the hachured side; tokens are smaller a level down. No melee
                    across it but from a ramp; a ranged weapon gains +2 to hit for each level it shoots down
                  </span>
                </li>
                <li>
                  <i className="legend-ramp" />
                  <span>
                    <b>Ramp</b> joins the levels at its dashed ends, where it is entered; its sides are ledges
                  </span>
                </li>
                {laddersOf(map, heights).size > 0 && (
                  <li>
                    <i className="legend-ladder" />
                    <span>
                      <b>Ladder</b> a ramp no more than 5 ft from top to bottom, however wide: 10 ft extra to get onto it; on it, a creature is at either height
                    </span>
                  </li>
                )}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The 3D view's switch, and how far the board tilts while it is on. */
function View3d({ prefs, onPrefs, raisedLimit }: { prefs: MapViewPrefs; onPrefs(p: MapViewPrefs): void; raisedLimit?: RaisedLimit }) {
  return (
    <div className="mapview-3d">
      <label className="switch">
        <input type="checkbox" role="switch" checked={prefs.on3d} onChange={(e) => onPrefs({ ...prefs, on3d: e.currentTarget.checked })} />
        <i aria-hidden="true" />
        3D view
      </label>
      {prefs.on3d && (
        <label className="mapview-tilt">
          Tilt
          <input
            type="range"
            min={TILT_MIN}
            max={TILT_MAX}
            step={1}
            value={prefs.tilt}
            aria-label="How far the board tilts"
            onChange={(e) => onPrefs({ ...prefs, tilt: Number(e.currentTarget.value) })}
          />
          <span>{prefs.tilt}°</span>
        </label>
      )}
      {prefs.on3d && (
        <label className="mapview-doors">
          <input type="checkbox" checked={prefs.raised} onChange={(e) => onPrefs({ ...prefs, raised: e.currentTarget.checked })} />
          Walls and levels stand up
        </label>
      )}
      {prefs.on3d && prefs.raised && raisedLimit && (
        <p className="hint mapview-limit">
          {raisedLimit === 'obstacles'
            ? 'This map has too many obstacles to stand them all up smoothly, so they lie flat; walls and levels still stand.'
            : 'This map has too many walls and obstacles to stand them up smoothly, so they lie flat.'}
        </p>
      )}
      {prefs.on3d && (
        <div className="mapview-figures" role="radiogroup" aria-label="Figures">
          Figures
          {(
            [
              ['cards', 'Cards'],
              ['chips', 'Chips'],
            ] as const
          ).map(([v, label]) => (
            <label key={v}>
              <input type="radio" name="mapview-figures" checked={prefs.figures === v} onChange={() => onPrefs({ ...prefs, figures: v })} />
              {label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export interface FogControls {
  on: boolean;
  paused: boolean;
  /** Anything revealed yet (reset has something to cover). */
  revealed: boolean;
  light: LightLevel;
  asPlayers: boolean;
  onFog(on: boolean): void;
  onPause(paused: boolean): void;
  onReset(): void;
  onLight(level: LightLevel): void;
  onAsPlayers(on: boolean): void;
}

const LIGHTS: [LightLevel, string, string][] = [
  ['bright', 'Bright', 'Everyone sees as far as walls allow'],
  ['dim', 'Dim', 'Sight reaches 60 ft (darkvision, if farther); lit places show from afar'],
  ['dark', 'Dark', 'Only darkvision sees, as far as it reaches; lit places show from afar'],
];

/** The GM's fog of war: on or off, pause revealing, cover it all again; the map's light; look as the players do. */
function FogPanel(f: FogControls) {
  return (
    <div className="fogpanel">
      <div className="fogpanel-row">
        <label className="mapview-doors">
          <input type="checkbox" checked={f.on} onChange={(e) => f.onFog(e.currentTarget.checked)} />
          Fog of war
        </label>
        {f.on && (
          <button
            className={`small ${f.paused ? 'on' : ''}`}
            aria-pressed={f.paused}
            title={f.paused ? 'Party moves reveal nothing until you resume' : 'Stop party moves revealing the map'}
            onClick={() => f.onPause(!f.paused)}
          >
            {f.paused ? '▶ Resume' : '⏸ Pause'}
          </button>
        )}
      </div>
      {f.on && f.paused && <p className="mapview-note">Revealing is paused: resuming reveals only what the party sees from where it stands then.</p>}
      <div className="fogpanel-row">
        <label className="mapview-doors">
          <input type="checkbox" checked={f.asPlayers} disabled={!f.on} onChange={(e) => f.onAsPlayers(e.currentTarget.checked)} />
          See as players
        </label>
        <button
          className="small"
          disabled={!f.revealed}
          title="Forget everything revealed: the party sees only what it sees from where it stands, as on entering the scene"
          onClick={async () => {
            if (
              await ask({
                title: 'Reset the fog',
                body: 'Everything revealed is forgotten; the party sees only what it sees from where it stands now.',
                ok: 'Reset fog',
                danger: true,
              })
            )
              f.onReset();
          }}
        >
          Reset fog
        </button>
      </div>
      <div className="seg" role="radiogroup" aria-label="Light">
        {LIGHTS.map(([l, text, hint]) => (
          <button key={l} role="radio" aria-checked={f.light === l} className={f.light === l ? 'on' : ''} title={hint} onClick={() => f.onLight(l)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
