/*
 * A scene: the map between two collapsible panels. Left, the sheet you act
 * from (the GM also gets the encounter); right, the log, chat and dice.
 * Prompts that stop play open in a window over the map. The rules engine
 * runs here too, for previews (paths, areas); the server decides.
 */

import {
  aimsAtPoint,
  deriveSheet,
  type Attack,
  gearStatus,
  statusOf,
  rangeOf,
  aimsToward,
  isAlive,
  isHostile,
  crowds,
  withinFt,
  decideScene,
  seededRng,
  isArea,
  lightCells,
  viewCells,
  fogCells,
  CONDITIONS,
  LIGHTS,
  PLACED_LIGHTS,
  LANTERN_ART,
  tokenAt,
  type LightKind,
  type MapImage,
  inSight,
  partyMember,
  partySight,
  seenBoard,
  boardOf,
  distanceFt,
  findPath,
  walkCosts,
  fits,
  occupantsAt,
  effectiveSpeed,
  movementBudget,
  numbered,
  defaultSlot,
  sorceryLeft,
  bloodPoints,
  BLOOD_PER_POINT,
  reflectionOf,
  petsOf,
  FAMILIAR,
  riteSlots,
  weaveCharge,
  WEAVE_GATHER,
  FONT_COST,
  spell,
  SHAPE_COLORS,
  spellArea,
  targetCount as spellTargets,
  zoneCells,
  groundCells,
  hazardOn,
  inArea,
  onGround,
  samples,
  terrainAt,
  type Actor,
  type Board as RulesBoard,
  type Cell,
  type Creature,
  type CreatureRef,
  type Height,
  type MonsterInit,
  type ResourceKey,
  type Wield,
  type ReactionKind,
  type RollMode,
  type StandingOrder,
  type SceneIntent,
  type SpellDef,
  type World,
  deepEqual,
  planCarry,
  ridersOf,
  ownDice,
  SHOT_NAME,
  SIGIL_NAME,
  weaponEffect,
  usesStealth,
} from '@graywatch/engine';
import { GmRollSwitches, PlayerRollPick } from '../rolls';
import { ConcentrationBar, StatusStrip } from '../status';
import { CentreRow } from './CentreRow';

/** The scene's light, as the GM's top bar draws it: a sun, a half moon, a crescent. */
const LIGHT_ICON: Record<'bright' | 'dim' | 'dark', string> = {
  bright: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  dim: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18',
  dark: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
};
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { droppedPicture, laidAs, type Placeable } from '../pictures/pictures';
import { api, ApiError, session, type CampaignView, type Me, type SceneView, type StoredEvent } from '../api';
import type { CampaignGuide, LogContext, ScreenFx, Sigil } from '@graywatch/engine';
import { watchScene, type Feed, type Mark } from '../socket';
import { emptyFogStore, fogFromEvents, fogFromView, fogQuery, fogSnapshot, type FogWire } from './fogStore';
import { targetIntent, type Action } from './actions';
import {
  Board,
  hpBand,
  isDead,
  shapeAt,
  shapeSize,
  SIDE_COLORS,
  SIGIL_GLYPH,
  walkAt,
  walkEnd,
  walkRest,
  type MovePlan,
  type StrikePlan,
  type Tool,
  type Walk,
} from './Board';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { FLOAT_MS, effectsFor, lifetime, type Fx } from './effects';
import { throwsFor } from './dice';
import { DEFAULT_MOTION, PACE, motionOf, type Motion } from '../motion';
import { HEAD, ROLL_MS, heroOf, placeThrows, seatAngles, seatsFor, stayMs, type Seat, type Shown } from './DiceTray';
import { Brand, NameMenu } from '../nav';
import { helpHref } from '../help/guides';
import { MapHelp, type AreaKey } from './MapHelp';
import { PortraitFx } from '../character/PortraitFx';
import { FLASH_MS, GmHud, PaceBanner, SHAKE_MS, TimerBanner } from './GmHud';
import { specialActs, STEALTH_ICON } from './specials';
import { DemoEnd, DemoHint, demoOutcome, useDemo } from './DemoPanel';
import { Encounter, inEncounter } from './Encounter';
import { effectiveMode, loadMapView, normYaw, showDoors, MapView, saveMapView, type MapViewPrefs } from './MapView';
import type { RaisedLimit } from './raised';
import { Tokens, TOKEN_DRAG } from './Tokens';
import { artFor, libraryEntry, type LibraryEntry } from '../library';
import { artUrl, pickImage, tokenFile, upload } from '../art';
import { HpModal } from '../character/HpModal';
import { PromptModal } from './PromptModal';
import { EffectModal } from './EffectModal';
import { LabelModal, type LabelOpen } from './LabelModal';
import { carrier, carryLegs, carryMs, clickedBox, imageAt, turnedCell, type Carry } from './MapImages';
import { PictureDialog } from '../pictures/PictureDialog';
import { drawHint } from '../pictures/AreaFields';
import { isCloudArt } from './GroundArt';
import { shapeOfArt } from './pieceShape';
import { RightPanel } from './RightPanel';
import { LoreTab, type LorePlayer } from '../lore/LoreTab';
import { LoreViewer, type LoreRef } from '../lore/LoreViewer';
import { useLore } from '../lore/useLore';
import { START_OPEN, StartMenu } from './StartMenu';
import { Upcast } from './Upcast';
import { MetaChips, castStart, metaFor } from './MetaChips';
import { FloatChat } from './FloatChat';
import { ATK_ICONS, AtkIcon, Sheet, WieldBar } from './Sheet';
import { attackOptions, attackTargets, castMenu, dryRun, edgeOf, followThroughNow, provocation, spellOptions, type Edge, type Option } from './targeting';
import { ask } from '../dialog';

const MARK_COLORS = ['#e8590c', '#7048e8', '#0ca678', '#d6336c', '#1c7ed6', '#f59f00'];
const TOOLS: { tool: Tool; label: string; key: string; icon: string; gmOnly?: boolean }[] = [
  { tool: 'inspect', label: 'Inspect', key: 'i', icon: 'M5 3l14 9-6 1-3 6z' },
  { tool: 'ping', label: 'Ping', key: 'p', icon: 'M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7zm0 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z' },
  { tool: 'ruler', label: 'Ruler', key: 'r', icon: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2' },
  { tool: 'pan', label: 'Drag the map', key: 'h', icon: 'M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3' },
  { tool: 'shape', label: 'Draw shapes', key: 'b', icon: 'M3 3h10v10H3zM13 17a4 4 0 1 0 8 0a4 4 0 1 0-8 0z' },
  { tool: 'height', label: 'Paint heights', key: 'g', icon: 'M2 20h6v-5h5v-5h5V5h4M2 20h20', gmOnly: true },
];
const LEVELS: { level: Height; label: string; note: string }[] = [
  { level: 'high', label: 'High', note: 'above the middle ground; ranged weapons gain +2 to hit a level down' },
  { level: 'middle', label: 'Middle', note: 'the ground: unpainted ground is middle' },
  { level: 'low', label: 'Low', note: 'below the middle ground' },
  { level: 'ramp', label: 'Ramp', note: 'the way between levels, entered at its ends; 5 ft or less from top to bottom: a ladder' },
];

const usePanel = (key: string) => {
  const [open, setOpen] = useState(() => localStorage.getItem(key) !== 'closed');
  return [open, (v: boolean) => (localStorage.setItem(key, v ? 'open' : 'closed'), setOpen(v))] as const;
};

/** A copied token: enough to place another like it. */
interface Clip {
  name: string;
  stats: MonsterInit;
  art: string | null;
  side: string;
  hidden: boolean;
  campaignId: number;
}

const CLIP_KEY = 'gw.clip';
/* A walk's pace: 30 ft in 1.35 s, however far it goes (a short step still takes 0.4 s). */
const WALK_MS_PER_FT = 45;

function readClip(): Clip | null {
  try {
    return JSON.parse(sessionStorage.getItem(CLIP_KEY) ?? 'null') as Clip | null;
  } catch {
    return null;
  }
}

/**
 * A reloaded view that keeps the last one's map and heights when they are
 * the same: the engine's memos are keyed on them (by reference, or by a
 * compare that is quick only for the same string), so a fresh copy of each
 * after every intent would rebuild the ground and ramp tables from scratch.
 */
/** An event's place in its stream, the same from the intent's answer and from the live feed. */
const eventKey = (e: StoredEvent) => `${e.stream}:${e.streamId}:${e.seq}`;

/** Spots near a point, nearest first: the point itself, then within 5 ft, a foot at a time. */
const NEAR_OFFSETS: Cell[] = (() => {
  const out: Cell[] = [];
  for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 25) out.push({ x, y });
  return out.sort((a, b) => a.x * a.x + a.y * a.y - (b.x * b.x + b.y * b.y));
})();

/** How far along the way the group goes a move ends: the foremost first. */
const along = (m: { path: Cell[] }, dx: number, dy: number) => {
  const e = m.path[m.path.length - 1]!;
  return e.x * dx + e.y * dy;
};

function steady(prev: SceneView | null, next: SceneView): SceneView {
  if (!prev) return next;
  /* Views can arrive out of order (an intent's answer, a reload the live feed asked for): the newer stands. */
  if (prev.scene.id === next.scene.id && next.scene.version < prev.scene.version) return prev;
  const map = prev.map && next.map && prev.map.id === next.map.id ? prev.map : next.map;
  const ph = prev.scene.heights;
  const scene = ph && ph === next.scene.heights ? { ...next.scene, heights: ph } : next.scene;
  return map === next.map && scene === next.scene ? next : { ...next, map, scene };
}

/** Up to two letters for a token without a picture: the first of its first two words. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

export function ScenePage({
  me,
  campaignId,
  sceneId,
  onSignOut,
  admin,
}: {
  me: Me;
  campaignId: number;
  sceneId: number;
  onSignOut(): void;
  admin?: ((close: () => void) => ReactNode) | null;
}) {
  const [view, setView] = useState<SceneView | null>(null);
  const viewRef = useRef<SceneView | null>(null);
  viewRef.current = view;
  const [log, setLog] = useState<StoredEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  /* The character whose hit points are being changed by hand, if any. */
  const [hpFor, setHpFor] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('inspect');
  const [paintLevel, setPaintLevel] = useState<Height>('low');
  const [paintFt, setPaintFt] = useState<1 | 5>(5);
  /* The shape tool: what it draws, in which colour, and the shape picked. */
  const [shapeKind, setShapeKind] = useState<'rect' | 'circle'>('rect');
  const [shapeColor, setShapeColor] = useState<string>(SHAPE_COLORS[0]);
  const [pickedShape, setPickedShape] = useState<string | null>(null);
  /* The GM moving a placed object: the next click on the map puts it there. */
  const [movingObj, setMovingObj] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /* The initiative strip: the token pointed at there (ringed on the map too), and a token to bring to the middle of the map. */
  const [initHover, setInitHover] = useState<string | null>(null);
  const [centerOn, setCenterOn] = useState<{ id: string; n: number; radiusFt?: number; inOnly?: boolean; ifHidden?: boolean } | null>(null);
  /* When the user last moved the map by hand (a drag, the wheel, the pan keys): the camera leaves it be for a while after. */
  const handMoved = useRef(0);
  useEffect(() => {
    const mark = (e: Event) => {
      if (e.type === 'keydown' && !['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes((e as KeyboardEvent).key.toLowerCase()))
        return;
      if (e.type !== 'keydown' && !(e.target as HTMLElement | null)?.closest?.('.viewport')) return;
      handMoved.current = Date.now();
    };
    window.addEventListener('wheel', mark, { capture: true, passive: true });
    window.addEventListener('pointerdown', mark, { capture: true });
    window.addEventListener('keydown', mark, { capture: true });
    return () => {
      window.removeEventListener('wheel', mark, { capture: true });
      window.removeEventListener('pointerdown', mark, { capture: true });
      window.removeEventListener('keydown', mark, { capture: true });
    };
  }, []);
  const initStrip = useRef<HTMLDivElement>(null);
  const initBox = useRef<HTMLDivElement>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  /* The creature the GM is putting an effect on (Add effect…). */
  const [effectFor, setEffectFor] = useState<string | null>(null);
  const [hover, setHover] = useState<Cell | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number; p: Cell; tokenId: string | null } | null>(null);
  /* Font of Magic's menu, opened from the turn bar's sorcery gem: where, and for whom. */
  const [fontMenu, setFontMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [menuArea, setMenuArea] = useState<Set<number> | null>(null);
  const [timeMenu, setTimeMenu] = useState(false);
  /* The GM's help over the map screen, open. */
  const [mapHelp, setMapHelp] = useState(false);
  /* Help's area opened (the Quick action menu held open while it is told of), and its rules-engine switch (null: as the scene has it). */
  const [helpArea, setHelpArea] = useState<AreaKey | null>(null);
  const [helpEngineOff, setHelpEngineOff] = useState<boolean | null>(null);
  /* The GM HUD (C): open or not; the campaign's guide it reads; the places highlighted on the map, and the one picked. */
  const [hud, setHud] = useState(false);
  const [guide, setGuide] = useState<CampaignGuide | null>(null);
  const [showAreas, setShowAreas] = useState(true);
  /* Labels and signs: the one picked in the HUD's list, and the one opened (to read, add or change). */
  const [pickedLabel, setPickedLabel] = useState<string | null>(null);
  const [labelOpen, setLabelOpen] = useState<LabelOpen | null>(null);
  /* Pictures placed on the map: the one the GM has picked; one waiting for a click to be placed (its art and starting size); whether the HUD's Map tab is open (then the GM arranges them). */
  const [pickedImage, setPickedImage] = useState<string | null>(null);
  /* The picture whose properties are open (GM). */
  const [imageOpen, setImageOpen] = useState<string | null>(null);
  /* The picture waiting for a click on the map: its art in the campaign (from: in the library it came from). */
  const [placingImage, setPlacingImage] = useState<(Placeable & { from: string }) | null>(null);
  const [mapTab, setMapTab] = useState(false);
  const [pickedArea, setPickedArea] = useState<string | null>(null);
  const [lightMenu, setLightMenu] = useState(false);
  const [gmTab, setGmTab] = useState<'encounter' | 'tokens' | 'sheet'>('encounter');
  /* The GM's token placement: a library token being dragged in, whether drops are hidden, and the copied token. */
  const [dragging, setDragging] = useState<LibraryEntry | null>(null);
  const [placeHidden, setPlaceHidden] = useState(false);
  /* How this viewer shows the map: picture, terrain or both. */
  const [mapView, setMapView] = useState<MapViewPrefs>(() => loadMapView());
  const [raisedLimit, setRaisedLimit] = useState<RaisedLimit>(null);
  const on3dRef = useRef(mapView.on3d);
  on3dRef.current = mapView.on3d;
  const changeMapView = (p: MapViewPrefs) => {
    setMapView(p);
    saveMapView(p);
  };
  /* The campaign's maps, for the switcher. */
  const [maps, setMaps] = useState<CampaignView['scenes']>([]);
  const [campaignName, setCampaignName] = useState('Campaign');
  /* The campaign's characters, for the GM's Players list. */
  const [players, setPlayers] = useState<CampaignView['characters']>([]);
  /* The campaign's own pictures for library monsters, used when the GM places one. */
  const [monsterArt, setMonsterArt] = useState<Record<string, string>>({});
  const loadPlayers = useCallback(
    () =>
      api<CampaignView>('GET', `/campaigns/${campaignId}`).then(
        (c) => {
          setPlayers(c.characters);
          setMonsterArt(c.monsterArt ?? {});
        },
        () => undefined,
      ),
    [campaignId],
  );
  /* The map the players are on: the GM picks it, and players see only that one. */
  const [playersAt, setPlayersAt] = useState<number | null>(null);
  /* Open to the players, or closed (then they see no map); null until known. */
  const [campaignOpen, setCampaignOpen] = useState<boolean | null>(null);
  /* A player's page while the campaign is closed: no map, only a notice. */
  const [shut, setShut] = useState(false);
  const gmRef = useRef(false);
  /* The campaign's lore: the list, the piece open in the viewer, and the players the GM can show it to. */
  const lore = useLore(campaignId, me.accountId);
  const [reading, setReading] = useState<LoreRef | null>(null);
  const [lorePlayers, setLorePlayers] = useState<LorePlayer[]>([]);
  const openLore = useCallback(
    (l: LoreRef) => {
      setReading(l);
      lore.markSeen(l.id);
    },
    [lore.markSeen],
  );
  useEffect(() => {
    api<CampaignView>('GET', `/campaigns/${campaignId}`).then(
      (c) => {
        setLorePlayers(c.members.filter((m) => m.role === 'player'));
        setMaps(c.scenes);
        setCampaignName(c.name);
        setPlayers(c.characters);
        setMonsterArt(c.monsterArt ?? {});
        setPlayersAt(c.currentSceneId);
        setCampaignOpen(c.open);
        motion.current = motionOf(c.settings);
      },
      () => undefined,
    );
  }, [campaignId]);
  const [clip, setClip] = useState<Clip | null>(() => readClip());
  const keys = useRef<{ remove: (() => void) | null; copy: (() => void) | null; paste: (() => void) | null; open: (() => void) | null }>({
    remove: null,
    copy: null,
    paste: null,
    open: null,
  });
  const [leftOpen, setLeftOpen] = usePanel('graywatch.left');
  /* The sheet panel opening shuts the start menu (it stays shut till its button opens it again). */
  useEffect(() => {
    if (leftOpen) localStorage.setItem(START_OPEN, '0');
  }, [leftOpen]);
  const [rightOpen, setRightOpen] = usePanel('graywatch.right');
  /* Help over the map folds both side panels away (it opens one to tell of it); closing it puts them back as they were. */
  const helpPanels = useRef<{ left: boolean; right: boolean } | null>(null);
  const openHelp = () => {
    helpPanels.current = { left: leftOpen, right: rightOpen };
    setLeftOpen(false);
    setRightOpen(false);
    setMapHelp(true);
  };
  const closeHelp = () => {
    setMapHelp(false);
    setHelpArea(null);
    setHelpEngineOff(null);
    if (helpPanels.current) {
      setLeftOpen(helpPanels.current.left);
      setRightOpen(helpPanels.current.right);
    }
    helpPanels.current = null;
  };
  /* The GM HUD folds the side panels away while it is open, for room on the map, and brings them back after. */
  const hudPanels = useRef<{ left: boolean; right: boolean } | null>(null);
  useEffect(() => {
    if (hud) {
      hudPanels.current = { left: leftOpen, right: rightOpen };
      setLeftOpen(false);
      setRightOpen(false);
    } else if (hudPanels.current) {
      setLeftOpen(hudPanels.current.left);
      setRightOpen(hudPanels.current.right);
      hudPanels.current = null;
    }
  }, [hud]); /* eslint-disable-line react-hooks/exhaustive-deps */
  const seen = useRef(new Set<number>());
  const feed = useRef<Feed | null>(null);

  const [fx, setFx] = useState<Fx[]>([]);
  /* The GM's passing screen effect (a shake, a flash), played as it happens and not on replay. */
  const [jolt, setJolt] = useState<{ kind: ScreenFx; n: number } | null>(null);
  /* The world falling away (a GM effect): the event's place in the log while it lasts. */
  const [fall, setFall] = useState<number | null>(null);
  const boardRef = useRef<RulesBoard | null>(null);
  /** The GM has locked movement, and this viewer is a player: no move of theirs goes. */
  const lockRef = useRef(false);
  /* The edges the cursor shows, by creature, for one world and one action (see edgeAt). */
  const edges = useRef<{ world: unknown; action: unknown; by: Map<string, Edge | null> }>({ world: null, action: null, by: new Map() });
  const targetLists = useRef<{
    key: unknown[];
    attackList: { target: Creature; option: Option }[];
    spellList: Creature[];
    helpList: Creature[];
    targetList: Creature[];
  } | null>(null);
  /* The board whole, fog or no: a creature still out of sight as its move comes is on it (so it walks into view, not pops up). */
  const fullRef = useRef<RulesBoard | null>(null);
  /*
   * Dice rolling on the map, as the account chose (none, its own, everyone's).
   * Live events of one action can come in more than one batch (the scene's
   * stream and the characters'), so they are gathered for a moment first.
   */
  const [rolling, setRolling] = useState<Shown[]>([]);
  const showsDice = useRef<((creatureId: string | null, by: string | null) => boolean) | null>(null);
  /* Where each thrower sits round the table (kept up to date below). */
  const seatOf = useRef<(t: { by: string | null; from: string | null }) => Seat>(seatsFor([], String(me.accountId)));
  /* Who threw, by account, as the table knows them (kept up to date below). */
  const whoThrew = useRef<(by: string | null, from: string | null) => string>(() => 'GM');
  const diceHeld = useRef<StoredEvent[]>([]);
  const diceTimer = useRef<number | null>(null);
  const rollDice = useCallback((events: StoredEvent[]) => {
    if (!showsDice.current) return;
    diceHeld.current.push(...events);
    if (diceTimer.current !== null) return;
    diceTimer.current = window.setTimeout(() => {
      diceTimer.current = null;
      const held = diceHeld.current.sort((a, b) => a.gpos - b.gpos);
      diceHeld.current = [];
      if (!boardRef.current || !showsDice.current) return;
      const made: Shown[] = placeThrows(throwsFor(held, boardRef.current, showsDice.current), seatOf.current).map((m) => ({
        ...m,
        who: whoThrew.current(m.by, m.from),
        /* A natural 20 rises only for the one who rolled it. */
        mine: m.by === String(me.accountId),
      }));
      if (!made.length) return;
      setRolling((r) => [...r, ...made].slice(-5));
      for (const m of made) setTimeout(() => setRolling((r) => r.filter((x) => x.id !== m.id)), m.delay + ROLL_MS + stayMs(heroOf(m) >= 0) + 500);
    }, 90);
  }, []);
  /* The rules engine off (kept up to date below): spell attacks are drawn from their cast. */
  const engineOffRef = useRef(false);
  /*
   * The stage: live events play out in the order and at the pace they
   * happened, the same for everyone. A walk (a move along its path, in an
   * encounter, with pathfinding on) takes its time, and what came after it
   * waits for it: its effects, dice and log lines, and the scene's new
   * state. Anything the viewer does on the map hurries it all to the end.
   */
  const stage = useRef<{ steps: { run: () => void; at: number }[]; timer: number | null; busy: number }>({ steps: [], timer: null, busy: 0 });
  const [walks, setWalks] = useState<Walk[]>([]);
  /* Tokens this viewer has just dragged, their moves not yet answered: no walk of theirs plays here. */
  const ownDrag = useRef(new Set<string>());
  /* Pieces being carried, with what rides them (see Carry). */
  const [carries, setCarries] = useState<Carry[]>([]);
  const walksRef = useRef<Walk[]>([]);
  walksRef.current = walks;
  const walking = useRef({ pathfinding: true });
  /* Each step waits for its time (the end of the walks before it), then runs, in order. */
  const pump = useCallback(() => {
    const s = stage.current;
    if (s.timer !== null) clearTimeout(s.timer);
    s.timer = null;
    while (s.steps.length) {
      const wait = s.steps[0]!.at - Date.now();
      if (wait > 0) {
        s.timer = window.setTimeout(pump, wait);
        return;
      }
      s.steps.shift()!.run();
    }
  }, []);
  /* A change to what is shown waits its turn on the stage. */
  const present = useCallback(
    (run: () => void) => {
      const s = stage.current;
      if (!s.steps.length && Date.now() >= s.busy) return run();
      s.steps.push({ run, at: s.busy });
      pump();
    },
    [pump],
  );
  /* The board as it stands on the stage: a creature that has walked stands where it got to. */
  const staged = () => {
    const b = boardRef.current;
    const done = walksRef.current.filter((w) => Date.now() >= w.start + w.duration);
    if (!b || !done.length) return b;
    const creatures = { ...b.creatures };
    for (const w of done) if (creatures[w.creatureId]) creatures[w.creatureId] = { ...creatures[w.creatureId]!, pos: walkEnd(w) };
    return { ...b, creatures };
  };
  /* How the GM has moves show, in an encounter and out of one (from the campaign's settings). */
  const motion = useRef<Motion>(DEFAULT_MOTION);
  /* The HUD's walking speed for walks out of combat (percent; the scene's pace). */
  const paceRef = useRef(100);
  /* How a creature's moves show now: by whether it is in the fight. */
  const motionFor = (cr: Creature) => (cr.inCombat ? motion.current.combat : motion.current.explore);
  /* Whether a creature's moves play as walks now: the GM's choice for in or out of an encounter, along a path (pathfinding on, the rules engine on or off). */
  const walks_ = (id: string) => {
    if (!walking.current.pathfinding || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    const cr = staged()?.creatures[id] ?? fullRef.current?.creatures[id];
    return !!cr && motionFor(cr).walk && !cr.ethereal;
  };
  /* A move the table watches: along its path, at the GM's pace. */
  const walkOf = (e: StoredEvent): Walk | null => {
    if (e.type !== 'moved' || !walks_(e.payload.creatureId) || !e.payload.path?.length) return null;
    /* The GM's drag is put there for everyone; the viewer's own drag is where they dropped it already. */
    if (e.payload.instant || ownDrag.current.has(e.payload.creatureId)) return null;
    const cr = (staged()?.creatures[e.payload.creatureId] ?? fullRef.current?.creatures[e.payload.creatureId])!;
    const cells = [e.payload.from, ...e.payload.path];
    /* Its cost, or (the engine off, a free move: costed 0) its length, so every walk goes at the same pace. */
    const ft = Number(e.payload.costFt) || cells.slice(1).reduce((n, c, i) => n + Math.hypot(c.x - cells[i]!.x, c.y - cells[i]!.y), 0);
    return { id: e.gpos, creatureId: cr.id, cells, start: 0, duration: walkMs(cr, ft) };
  };
  /* How long a walk of so many feet takes, at the GM's pace; out of combat, at the HUD's walking speed too. */
  const walkMs = (cr: Creature, ft: number) => {
    const ms = PACE[motionFor(cr).speed] * Math.max(400, ft * WALK_MS_PER_FT);
    /* Slowed, never past 15 s for one walk (or as long as it took already). */
    return Math.min(ms * slowing(cr.inCombat), Math.max(ms, 15000));
  };
  /* How many times as long a walk out of combat takes under the HUD's walking speed (percent; 1 in combat). */
  const slowing = (fighting: boolean) => (fighting ? 1 : 100 / paceRef.current);
  /*
   * A new move of a token still walking. Out of combat it cuts the corner:
   * from where it has got to, it heads for the new end by its own way there
   * (the rules took both moves whole; only the drawing is shorter). In combat
   * (where a walking token is not given another move) it walks out the rest first.
   */
  const walkOn = (was: Walk, w: Walk, now: number): Walk => {
    const b = staged();
    const cr = b?.creatures[w.creatureId];
    const at = walkAt(was, now);
    if (b && cr && !cr.inCombat) {
      const here = { x: Math.round(at.x), y: Math.round(at.y) };
      const end = walkEnd(w);
      const from = { ...b, creatures: { ...b.creatures, [cr.id]: { ...cr, pos: here } } };
      const found = here.x === end.x && here.y === end.y ? { path: [], costFt: 0 } : findPath(from, cr.id, end);
      if (found) {
        /* The old move is settled as the token turns: what waited on its walk (damage, the log) shows now. */
        const s = stage.current;
        const due = was.start + was.duration;
        for (const step of s.steps) if (step.at === due) step.at = now;
        s.busy = Math.max(now, ...walksRef.current.filter((x) => x.creatureId !== cr.id).map((x) => x.start + x.duration));
        return { ...w, cells: [at, ...found.path], start: now, duration: walkMs(cr, found.costFt + Math.hypot(at.x - here.x, at.y - here.y)) };
      }
    }
    const rest = walkRest(was, now);
    return { ...w, cells: [...rest.cells, ...w.cells.slice(1)], start: now, duration: rest.ms + w.duration };
  };
  /* Players' tokens still walking, and the next square of each one's path: the lock stops them there. */
  const walkingPlayers = () => {
    const now = Date.now();
    return walksRef.current
      .filter((w) => now < w.start + w.duration && boardRef.current?.creatures[w.creatureId]?.controller != null)
      .map((w) => ({ creatureId: w.creatureId, pos: walkRest(w, now).cells[1] ?? walkEnd(w) }));
  };
  /*
   * A walk cut short by the lock: on along its own path to the square it stops on, at the pace it had (or straight there,
   * where this viewer's token has already gone past it), then no further.
   */
  const stopWalk = (w: Walk, to: Cell, now: number): Walk => {
    const rest = walkRest(w, now);
    const k = rest.cells.findIndex((c, i) => i > 0 && c.x === to.x && c.y === to.y);
    const cells = k > 0 ? rest.cells.slice(0, k + 1) : [rest.cells[0]!, to];
    const len = (cs: Cell[]) => cs.slice(1).reduce((n, c, i) => n + Math.hypot(c.x - cs[i]!.x, c.y - cs[i]!.y), 0);
    const pace = rest.ms / Math.max(0.01, len(rest.cells));
    return { ...w, cells, start: now, duration: Math.max(200, Math.min(rest.ms, len(cells) * pace)) };
  };
  /* A token of an encounter still on its walk: it is given no other move until the walk is over. */
  const lockedWalking = (id: string) => {
    const now = Date.now();
    /* The GM's lock stops every player's move at once. */
    if (lockRef.current) return true;
    return !!boardRef.current?.creatures[id]?.inCombat && walksRef.current.some((w) => w.creatureId === id && now < w.start + w.duration);
  };
  /*
   * An effect's time on the map runs only while the map stands still: its
   * animations pause while the map pans or zooms (html.map-moving), so it is
   * taken off only once it has had its whole lifetime in view.
   */
  const expireFx = (id: number, ms: number) => {
    let left = ms;
    let last = Date.now();
    const tick = () => {
      const now = Date.now();
      if (!document.documentElement.classList.contains('map-moving')) left -= now - last;
      last = now;
      if (left <= 0) setFx((f) => f.filter((x) => x.id !== id));
      else setTimeout(tick, Math.min(100, left));
    };
    setTimeout(tick, Math.min(100, ms));
  };
  const myId = useRef(String(me.accountId));
  myId.current = String(me.accountId);
  const show = useCallback(
    (events: StoredEvent[]) => {
      setLog((l) => [...l, ...events].sort((a, b) => a.gpos - b.gpos).slice(-400));
      const b = staged();
      if (!b) return;
      rollDice(events);
      const sfx = [...events].reverse().find((e) => e.type === 'screen.fx');
      if (sfx) {
        const kind = (sfx.payload as { kind: ScreenFx }).kind;
        const n = sfx.gpos;
        if (kind === 'fall') setFall(n);
        else if (kind === 'return') setFall(null);
        else {
          setJolt({ kind, n });
          setTimeout(() => setJolt((j) => (j?.n === n ? null : j)), kind === 'shake' ? SHAKE_MS : FLASH_MS);
        }
      }
      const made = effectsFor(events, b, { engineOff: engineOffRef.current });
      if (made.length) {
        setFx((f) => [...f, ...made]);
        for (const m of made) expireFx(m.id, lifetime(m));
      }
      /* A spell cast by a creature someone else plays, off screen: the map goes to it, unless the user has just moved the map. */
      const cast = events.find((e) => e.type === 'spell.cast');
      const casterId = cast ? (cast.payload as { casterId?: string }).casterId : undefined;
      const caster = casterId ? b.creatures[casterId] : undefined;
      const own = caster && (caster.controller === myId.current || (gmRef.current && caster.controller === null));
      if (caster && !own && Date.now() - handMoved.current > 4000) setCenterOn((o) => ({ id: caster.id, n: (o?.n ?? 0) + 1, ifHidden: true }));
    },
    [rollDice] /* eslint-disable-line react-hooks/exhaustive-deps */,
  );
  /* live: the events just happened (not history), so they get effects on the map. */
  const addLog = useCallback(
    (events: StoredEvent[], live = false) => {
      const fresh = events.filter((e) => !seen.current.has(e.gpos)).sort((a, b) => a.gpos - b.gpos);
      for (const e of fresh) seen.current.add(e.gpos);
      if (!fresh.length) return;
      if (!live) return void setLog((l) => [...l, ...fresh].sort((a, b) => a.gpos - b.gpos).slice(-400));
      const s = stage.current;
      let batch: StoredEvent[] = [];
      const shown = () => {
        if (!batch.length) return;
        const b = batch;
        batch = [];
        s.steps.push({ run: () => show(b), at: s.busy });
      };
      for (const e of fresh) {
        /*
         * The GM's lock: a player's token still walking goes on to the next square of its path, where the lock stops it,
         * and stands there. What waited on the end of the walk as it was (the scene's state, the log) comes as it stops.
         */
        const stops = e.type === 'scene.locked' ? (e.payload.stops as { creatureId: string; pos: Cell }[] | undefined) : undefined;
        if (stops?.length) {
          const now = Date.now();
          walksRef.current = walksRef.current.map((x) => {
            const stop = stops.find((y) => y.creatureId === x.creatureId);
            const due = x.start + x.duration;
            if (!stop || now >= due) return x;
            const walk = stopWalk(x, stop.pos, now);
            for (const step of s.steps) if (step.at === due) step.at = walk.start + walk.duration;
            return walk;
          });
          setWalks(walksRef.current);
          s.busy = Math.max(now, ...walksRef.current.map((x) => x.start + x.duration));
        }
        if (e.type === 'piece.carried') {
          const k = e.payload as Omit<Carry, 'id' | 'pieceId' | 'start' | 'legs'> & { id: string };
          const fighting = k.creatures.some((r) => staged()?.creatures[r.id]?.inCombat);
          /* A carry slowed by the walking speed too, at most ten times. */
          const pace = PACE[(fighting ? motion.current.combat : motion.current.explore).speed] * WALK_MS_PER_FT * Math.min(10, slowing(fighting));
          const made: Carry = { ...k, id: e.gpos, pieceId: k.id, start: Date.now(), legs: carryLegs(k.from, k.path, pace) };
          setCarries((cs) => [...cs.filter((x) => x.pieceId !== made.pieceId), made]);
          setTimeout(() => setCarries((cs) => cs.filter((x) => x !== made)), carryMs(made) + 50);
        }
        const w = walkOf(e);
        if (!w) {
          batch.push(e);
          continue;
        }
        /* A move is never kept waiting: it walks at once, on from where the token has got to if it is still walking. */
        shown();
        const now = Date.now();
        const was = walksRef.current.find((x) => x.creatureId === w.creatureId && now < x.start + x.duration);
        const walk: Walk = was ? walkOn(was, w, now) : { ...w, start: now };
        walksRef.current = [...walksRef.current.filter((x) => x.creatureId !== w.creatureId), walk];
        setWalks(walksRef.current);
        s.busy = Math.max(s.busy, walk.start + walk.duration);
        show([e]);
      }
      shown();
      pump();
    },
    [show, pump] /* eslint-disable-line react-hooks/exhaustive-deps */,
  );

  /* Events of our own intents that a reload already covers: the live feed brings them too (stream, id, seq). */
  const covered = useRef(new Set<string>());
  /* Intents of ours awaiting an answer: their events may be on the feed first. */
  const submitting = useRef(0);
  /* The fog's blocks this page holds (see fogStore), and what it draws: those as they stood with the scene last shown. */
  const fogStore = useRef(emptyFogStore(`${campaignId}.${sceneId}`));
  if (fogStore.current.streamId !== `${campaignId}.${sceneId}`) fogStore.current = emptyFogStore(`${campaignId}.${sceneId}`);
  const [fogShown, setFogShown] = useState<ReturnType<typeof fogSnapshot>>(null);
  const reload = useCallback(async () => {
    try {
      /* The map this page holds: the server leaves it out when it is still the scene's. The fog: only blocks it lacks. */
      const held = viewRef.current?.map?.id;
      const query = (map: boolean) => {
        const q = [map && held ? `map=${encodeURIComponent(held)}` : '', fogQuery(fogStore.current)].filter(Boolean).join('&');
        return `/scenes/${campaignId}/${sceneId}${q ? `?${q}` : ''}`;
      };
      let next = await api<SceneView>('GET', query(true));
      if (next.map === undefined) {
        const have = viewRef.current?.map;
        next = have && have.id === held ? { ...next, map: have } : await api<SceneView>('GET', query(false));
      }
      fogFromView(fogStore.current, next.scene, next.fog);
      const shown = fogSnapshot(fogStore.current);
      present(() => {
        setView((prev) => steady(prev, next));
        setFogShown(shown);
      });
      setShut(false);
    } catch (err) {
      /* The GM has closed the campaign: wait, and come back when it opens. */
      if (err instanceof ApiError && err.code === 'closed') {
        setShut(true);
        return;
      }
      /* A player on a map that is not theirs (an old link, or the GM moved them): go to the one that is. */
      if (err instanceof ApiError && err.code === 'forbidden') {
        const c = await api<CampaignView>('GET', `/campaigns/${campaignId}`).catch(() => null);
        if (c?.currentSceneId && c.currentSceneId !== sceneId) {
          location.replace(`#/scene/${campaignId}/${c.currentSceneId}`);
          return;
        }
      }
      /* Opened to a campaign or map that is gone, or not theirs (an old link): home, rather than a dead end. */
      if (!viewRef.current && err instanceof ApiError && (err.status === 404 || err.code === 'forbidden')) {
        location.replace('#/');
        return;
      }
      setError((err as Error).message);
    }
  }, [campaignId, sceneId, present]);

  useEffect(() => {
    reload();
    api<StoredEvent[]>('GET', `/scenes/${campaignId}/${sceneId}/events`).then(addLog, () => undefined);
    let timer: ReturnType<typeof setTimeout> | null = null;
    /* Events the next reload is for; '*' for anything else that changed. */
    let pending: string[] = [];
    const later = (keys: string[] = ['*']) => {
      pending.push(...keys);
      if (timer) clearTimeout(timer);
      const fire = () => {
        /* An intent of ours unanswered: its answer may yet cover these events. */
        if (submitting.current > 0) return void (timer = setTimeout(fire, 50));
        /* Our own intent's events: the reload after it (which may have started since) shows them. */
        const left = pending.filter((k) => k === '*' || !covered.current.delete(k));
        pending = [];
        if (left.length) reload();
      };
      timer = setTimeout(fire, 50);
    };
    feed.current = watchScene(campaignId, sceneId, {
      events(events) {
        fogFromEvents(fogStore.current, events);
        addLog(events, true);
        later(events.map(eventKey));
      },
      reconnect: () => later(),
      mark: (m) => setMarks((ms) => [...ms.filter((x) => Date.now() - x.at < 3000), m]),
      /* Lore changed: read the list again; a player just shown a piece sees it pop up. */
      lore: (loreId, shown) => {
        void lore.reload().then((list) => {
          const l = shown && !gmRef.current ? list.find((x) => x.id === loreId) : undefined;
          if (l) openLore(l);
        });
      },
      /* The GM changed how moves show: walks from now on follow it. */
      motion: (m) => {
        motion.current = motionOf({ motion: m });
      },
      current: (to, open) => {
        setPlayersAt(to);
        setCampaignOpen(open);
        if (gmRef.current) return;
        if (!open) {
          setShut(true);
          setView(null);
        } else if (to !== null && to !== sceneId) location.hash = `#/scene/${campaignId}/${to}`;
        else later();
      },
    });
    return () => {
      if (timer) clearTimeout(timer);
      feed.current?.close();
    };
  }, [campaignId, sceneId, reload, addLog, lore.reload, openLore]);

  /* Fading pings need a redraw after they expire. */
  useEffect(() => {
    if (!marks.length) return;
    const t = setTimeout(() => setMarks((ms) => ms.filter((x) => Date.now() - x.at < 3000)), 3100);
    return () => clearTimeout(t);
  }, [marks]);

  const rawBoard = useMemo(() => (view?.map ? boardOf({ scene: view.scene, characters: view.characters, map: view.map }) : null), [view]);
  /* The board; a walker stands where its walk ends (it is drawn on its way there), so what is planned from it starts from there. */
  const fullBoard = useMemo(() => {
    if (!rawBoard || !walks.length) return rawBoard;
    const creatures = { ...rawBoard.creatures };
    for (const w of walks) if (creatures[w.creatureId]) creatures[w.creatureId] = { ...creatures[w.creatureId]!, pos: walkEnd(w) };
    return { ...rawBoard, creatures };
  }, [rawBoard, walks]);
  const gm = view?.role === 'gm';
  /* Fog: what the party sees now, and the board as players see it (others only where in sight). The GM may look as they do. */
  const [asPlayers, setAsPlayers] = useState(false);
  const fogOn = !!view?.scene.fog?.on;
  const light = view?.scene.light ?? 'bright';
  /*
   * Where the walkers are now, to the cell: the fog rolls back as the party
   * walks, and the lights they carry go with them. Looked at each frame,
   * changed only when a walker reaches another cell, and no more than four
   * times a second (the party's sight is worked out again each time), and
   * once more as the walk ends.
   */
  const [walkHere, setWalkHere] = useState<Record<string, Cell>>({});
  useEffect(() => {
    if (!walks.length) return void setWalkHere((h) => (Object.keys(h).length ? {} : h));
    let raf = 0;
    let shown = '';
    let last = 0;
    const tick = () => {
      const now = Date.now();
      const here: Record<string, Cell> = {};
      for (const w of walks) {
        const p = walkAt(w, now);
        here[w.creatureId] = { x: Math.round(p.x), y: Math.round(p.y) };
      }
      const key = JSON.stringify(here);
      const over = walks.every((w) => now >= w.start + w.duration);
      if (key !== shown && (over || now - last >= 250)) {
        shown = key;
        last = now;
        setWalkHere(here);
      }
      if (!over || key !== shown) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [walks]);
  /*
   * The board as the party's eyes have it: walkers where they have got to. A walk just begun, not yet looked at by the frame above, is where
   * it is now, never where it ends (seen from there for even a frame, the end would stay remembered all the walk).
   */
  const eyesBoard = useMemo(() => {
    if (!fullBoard) return fullBoard;
    const here: Record<string, Cell> = { ...walkHere };
    const now = Date.now();
    for (const w of walks)
      if (!here[w.creatureId]) {
        const p = walkAt(w, now);
        here[w.creatureId] = { x: Math.round(p.x), y: Math.round(p.y) };
      }
    const ids = Object.keys(here).filter((id) => fullBoard.creatures[id]);
    if (!ids.length) return fullBoard;
    const creatures = { ...fullBoard.creatures };
    for (const id of ids) creatures[id] = { ...creatures[id]!, pos: here[id]! };
    return { ...fullBoard, creatures };
  }, [fullBoard, walkHere, walks]);
  /* Lights carried, where the map is not in full light. */
  const lit = useMemo(() => (light !== 'bright' && eyesBoard ? lightCells(eyesBoard) : null), [light, eyesBoard]);
  const fogView = !gm || asPlayers;
  /*
   * A player sees now through their own tokens (the explored map is the party's). The GM looking as players, or a player with no token here, sees
   * through the whole party.
   */
  const sight = useMemo(() => {
    if (!fogOn || !eyesBoard) return null;
    const me_ = String(me.accountId);
    const own = !gm && Object.values(eyesBoard.creatures).some((c) => c.side === 'party' && c.controller === me_);
    return partySight(eyesBoard, light, [], lit ?? undefined, own ? (c) => c.controller === me_ : undefined);
  }, [fogOn, eyesBoard, light, lit, gm, me.accountId]);
  /*
   * What the party has seen on its walks, until the scene's state has it
   * explored (it reaches the page when the walks are over): ground passed
   * stays remembered, not fogged again. Not while the GM has revealing paused.
   */
  const trail = useRef<Uint8Array | null>(null);
  if (!walks.length || !sight || view?.scene.fog?.paused) trail.current = null;
  else {
    if (!trail.current || trail.current.length !== sight.length) trail.current = new Uint8Array(sight.length);
    for (let i = 0; i < sight.length; i++) if (sight[i]) trail.current[i] = 1;
  }
  const board = useMemo(() => (sight && fullBoard && fogView ? seenBoard(fullBoard, sight) : fullBoard), [sight, fullBoard, fogView]);
  /*
   * The creatures this viewer has ever had in sight here (kept in this
   * browser): one never seen stays off the turn order; once seen, out of
   * sight again, it shows there as a "?".
   */
  const seenKey = `gw.seen.${campaignId}.${sceneId}`;
  const seenEver = useRef<Set<string> | null>(null);
  if (!seenEver.current) {
    try {
      seenEver.current = new Set(JSON.parse(localStorage.getItem(seenKey) ?? '[]') as string[]);
    } catch {
      seenEver.current = new Set();
    }
  }
  useEffect(() => {
    if (!board) return;
    const had = seenEver.current!.size;
    for (const id of Object.keys(board.creatures)) seenEver.current!.add(id);
    if (seenEver.current!.size !== had) localStorage.setItem(seenKey, JSON.stringify([...seenEver.current!]));
  }, [board, seenKey]);
  /* What the party has revealed, a byte per cell, as last shown. */
  const revealedCells = useMemo(() => (fogShown ? fogCells(fogShown.bits, fogShown.layout) : null), [fogShown]);
  /* What to shade: fog (unexplored, remembered) and the light (dim, dark). */
  const fog = useMemo(
    () => {
      if (!view || !(sight || lit)) return null;
      const cells = viewCells(sight, revealedCells, lit, light);
      const t = trail.current;
      if (t) for (let i = 0; i < cells.length; i++) if (!cells[i] && t[i]) cells[i] = 1;
      return { cells, tint: !fogView };
    },
    [sight, lit, view, light, fogView, revealedCells] /* eslint-disable-line react-hooks/exhaustive-deps */,
  );
  boardRef.current = board;
  lockRef.current = !!view?.scene.locked && !gm;
  fullRef.current = fullBoard;
  /* Walks over by the time the scene's state next changes: it has them where they got to, and the board draws them there itself. */
  useEffect(() => {
    const now = Date.now();
    const left = walksRef.current.filter((w) => now < w.start + w.duration);
    if (left.length !== walksRef.current.length) {
      walksRef.current = left;
      setWalks(left);
    }
  }, [rawBoard]);
  gmRef.current = gm;
  const mineC = useCallback((c: Creature) => gm || c.controller === String(me.accountId), [gm, me.accountId]);
  /* How hurt it is, not its hit points: a monster, and by the Graywatch ruleset, whose foes are characters, a foe that is not one's own. */
  const foeHp = (c: Creature) => c.kind === 'monster' || (!!c.talents && c.side === 'foe' && !mineC(c));
  const mine = useCallback((id: string) => !!board?.creatures[id] && mineC(board.creatures[id]!), [board, mineC]);
  /* A reaction is answered by the creature's player; the GM answers for creatures no player controls. */
  const answersFor = useCallback(
    (id: string) => {
      const c = board?.creatures[id];
      return !!c && (c.controller === String(me.accountId) || (gm && !view?.members.some((m) => String(m.accountId) === c.controller && m.role !== 'gm')));
    },
    [board, gm, me.accountId, view],
  );
  const scene = view?.scene;
  paceRef.current = scene?.pace ?? 100;
  const combat = scene?.combat ?? null;
  const activeId = combat && combat.turnIndex >= 0 ? (combat.order[combat.turnIndex] ?? null) : null;
  /* The account's demo battle: a hint at their first move, and the end of the fight. */
  const demo = useDemo(campaignId, sceneId);
  const demoOver = demo ? demoOutcome(fullBoard) : null;
  const [demoEndShut, setDemoEndShut] = useState(false);
  const demoActive = demo && activeId ? fullBoard?.creatures[activeId] : undefined;
  const demoMyMove = !!demoActive && (demo!.demo!.side === 'gm' ? demoActive.side === 'foe' : demoActive.controller === String(me.accountId));
  /* The account's choice: in a fight, a creature's damage and healing numbers rise under its tile in the turn order, not on the map. */
  const numbersOnStrip = me.numbersAt === 'initiative' && !!combat;
  const onStrip = (f: Fx) => f.kind === 'float' && !!combat?.order.includes(f.creatureId) && !!board?.creatures[f.creatureId];
  /*
   * Whose dice roll on the map: a creature's are its player's (a GM's for
   * the monsters); a plain roll is whoever rolled it. Players adds every
   * player character's rolls and the dice any player (not a GM) rolls.
   */
  const diceMode = me.diceRolls ?? 'players';
  const playerRolled = (by: string | null) => !!by && !!view?.members.some((m) => String(m.accountId) === by && m.role !== 'gm');
  showsDice.current =
    diceMode === 'none'
      ? null
      : diceMode === 'everything'
        ? () => true
        : diceMode === 'players'
          ? (cid, by) => (cid ? answersFor(cid) || board?.creatures[cid]?.kind === 'character' : by === String(me.accountId) || playerRolled(by))
          : (cid, by) => (cid ? answersFor(cid) : by === String(me.accountId));
  const playerIds = (view?.members ?? [])
    .filter((m) => m.role !== 'gm')
    .map((m) => String(m.accountId))
    .join(',');
  /* Characters no player at the table plays (a bot's, the GM's): each has a seat of its own for its dice. */
  const unplayed = board
    ? Object.values(board.creatures)
        .filter((c) => c.kind === 'character' && c.controller !== null && !playerIds.split(',').includes(c.controller))
        .map((c) => c.id)
        .sort()
        .join(',')
    : '';
  /* You; a player at the table by name; a character a bot or the GM plays, by the character's; else the GM. */
  whoThrew.current = (by, from) => {
    if (by === String(me.accountId)) return 'You';
    const player = by !== null ? view?.members.find((m) => String(m.accountId) === by && m.role !== 'gm') : undefined;
    if (player) return player.displayName;
    const ch = from ? board?.creatures[from] : undefined;
    return by !== null && ch?.kind === 'character' ? ch.name : 'GM';
  };
  /* The chairs round the table, where each one's dice come in from: you at the foot, the GM at the head. */
  const chairs = useMemo(
    () => [
      ...seatAngles(playerIds ? playerIds.split(',') : [], String(me.accountId), unplayed ? unplayed.split(',') : []).map((s) => ({
        key: s.id,
        angle: s.angle,
        name:
          s.id === String(me.accountId) ? 'You' : (view?.members.find((m) => String(m.accountId) === s.id)?.displayName ?? board?.creatures[s.id]?.name ?? '?'),
        mine: s.id === String(me.accountId),
      })),
      { key: 'gm', angle: HEAD, name: gm ? 'Monsters' : 'GM', mine: false },
    ],
    [playerIds, unplayed, me.accountId, view?.members, board?.creatures, gm],
  );
  useEffect(() => {
    seatOf.current = seatsFor(playerIds ? playerIds.split(',') : [], String(me.accountId), unplayed ? unplayed.split(',') : []);
  }, [playerIds, me.accountId, unplayed]);
  const own = useMemo(() => (board ? Object.values(board.creatures).filter((c) => c.controller === String(me.accountId)) : []), [board, me.accountId]);
  /* The player's character for the bar's portrait: the one selected if it is theirs, else their first. */
  const barChar = (() => {
    if (gm || !view) return null;
    const pickId = selected && own.some((c) => c.id === selected) ? selected : null;
    const id = pickId && view.characters[pickId] ? pickId : own.find((c) => view.characters[c.id])?.id;
    return id ? (view.characters[id] ?? null) : null;
  })();

  /* A new turn: the strip scrolls back to show whose it is, in the middle where it can be. */
  useEffect(() => {
    const strip = initStrip.current;
    const tok = activeId ? strip?.querySelector<HTMLElement>(`[data-init="${CSS.escape(activeId)}"]`) : null;
    if (strip && tok) strip.scrollTo({ left: tok.offsetLeft - (strip.clientWidth - tok.offsetWidth) / 2, behavior: 'smooth' });
  }, [activeId]);
  /* When a turn starts, show its creature if it is mine (the GM: on the sheet tab only if it is already open). */
  /* The map centres on it too, closing in as a double click on its initiative token does, if it is further out (never drawing back). */
  useEffect(() => {
    if (!activeId || !mine(activeId)) return;
    setSelected(activeId);
    /* For whoever plays it: the GM only for an NPC (none of the players' own tokens). */
    const ctl = board?.creatures[activeId]?.controller;
    if (gm && ctl && ctl !== String(me.accountId)) return;
    setCenterOn((o) => ({ id: activeId, n: (o?.n ?? 0) + 1, radiusFt: 40, inOnly: true }));
  }, [activeId, board !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!board) return;
    if (!selected || !board.creatures[selected]) setSelected(gm ? (activeId ?? null) : (own[0]?.id ?? null));
  }, [board]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Keys: Escape cancels; letters pick tools (not while typing); W A S D pan the map (the board does it). */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
      if (e.key === 'Escape') {
        setAction(null);
        setInspect(null);
        setMovingObj(null);
        setPlacingImage(null);
        setPickedImage(null);
        setGroup([]);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'v')) {
        const f = e.key === 'c' ? keys.current.copy : keys.current.paste;
        if (f) {
          e.preventDefault();
          f();
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        keys.current.remove?.();
        return;
      }
      /* Enter: the picked picture's properties. */
      if (e.key === 'Enter' && keys.current.open && !(e.target as HTMLElement)?.closest?.('button, [role=dialog]')) {
        e.preventDefault();
        keys.current.open();
        return;
      }
      /* C: the GM HUD. */
      if (e.key.toLowerCase() === 'c' && gmRef.current && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setHud((h) => !h);
        return;
      }
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase() && (!x.gmOnly || gmRef.current));
      if (t && !e.ctrlKey && !e.metaKey && !e.altKey) setTool(t.tool);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  /* The campaign's guide, fetched as the GM HUD opens (the GM may have changed it on the campaign page meanwhile). */
  useEffect(() => {
    if (!hud || !gmRef.current) return;
    let live = true;
    void api<{ guide: CampaignGuide }>('GET', `/campaigns/${campaignId}/guide`).then(
      (r) => live && setGuide(r.guide),
      (err) => live && setError((err as Error).message),
    );
    return () => {
      live = false;
    };
  }, [hud, campaignId]);
  const saveGuide = useCallback(
    async (g: CampaignGuide): Promise<string | null> => {
      try {
        setGuide((await api<{ guide: CampaignGuide }>('PUT', `/campaigns/${campaignId}/guide`, { guide: g })).guide);
        return null;
      } catch (err) {
        return (err as Error).message;
      }
    },
    [campaignId],
  );

  const submit = useCallback(
    /* quiet: a refusal is not shown (a timeout someone else already closed). */
    async (intent: object, quiet = false) => {
      if (!quiet) setError(null);
      try {
        submitting.current++;
        const r = await session.submit(me.accountId, { campaignId, sceneId }, intent as SceneIntent).finally(() => submitting.current--);
        if (!r.ok) {
          if (!quiet) setError(r.message);
        } else {
          fogFromEvents(fogStore.current, r.events);
          addLog(r.events, true);
          /* The view these events leave (or a reload) shows them: the live feed, bringing them too, needn't fetch the scene again. */
          for (const e of r.events) covered.current.add(eventKey(e));
          const after = r.view;
          const shown = fogSnapshot(fogStore.current);
          if (after)
            present(() => {
              setView((prev) => (prev ? steady(prev, { ...prev, scene: after.scene, characters: after.characters }) : prev));
              setFogShown(shown);
            });
          else await reload();
        }
        return r.ok;
      } catch (err) {
        if (!quiet) setError((err as Error).message);
        return false;
      }
    },
    [me.accountId, campaignId, sceneId, addLog, reload],
  );

  /*
   * A player's roll choices, as their account has them, go to the scene once
   * on opening it, where it has others (they joined after it was made).
   * Later changes reach it from the server.
   */
  const rollsSent = useRef(false);
  useEffect(() => {
    if (!view || view.role !== 'player' || rollsSent.current) return;
    rollsSent.current = true;
    if (!deepEqual(view.scene.settings.players?.[String(me.accountId)] ?? null, me.rollPrefs)) void submit({ type: 'rolls.mine', rolls: me.rollPrefs }, true);
  }, [view, me.accountId, me.rollPrefs, submit]);

  /*
   * Timeouts: once a reaction or a save prompt is past its deadline, the
   * people it concerns (the GM, whoever answers it, whoever is waiting on it)
   * close it; the first to arrive wins and the rest are quietly refused.
   */
  const expiring = useRef(new Map<string, number>());
  useEffect(() => {
    if (!scene || !board) return;
    const due: { key: string; at: number; intent: object }[] = [];
    const p = scene.pending;
    if (p?.deadline != null && (gm || p.reactors.some(answersFor) || mine(p.moverId)))
      due.push({ key: p.id, at: p.deadline, intent: { type: 'reaction.expire', reactionId: p.id } });
    for (const q of scene.prompts)
      if (q.deadline != null && (gm || mine(q.creatureId) || (activeId !== null && mine(activeId))))
        due.push({ key: q.id, at: q.deadline, intent: { type: 'save.expire', promptId: q.id } });
    const w = scene.initiative;
    if (w?.deadline != null && (gm || w.waiting.some(mine)))
      due.push({ key: 'initiative-' + w.deadline, at: w.deadline, intent: { type: 'initiative.expire' } });
    const cw = scene.castWait;
    if (cw?.deadline != null && (gm || mine(cw.casterId))) due.push({ key: `cast-${cw.deadline}`, at: cw.deadline, intent: { type: 'cast.expire' } });
    const aw = scene.attackWait;
    if (aw?.deadline != null && (gm || mine(aw.attackerId)))
      due.push({ key: `attack-${aw.stage}-${aw.deadline}`, at: aw.deadline, intent: { type: 'attack.expire' } });
    const d = scene.deathSave;
    if (d?.deadline != null && (gm || mine(d.creatureId))) due.push({ key: 'death-' + d.deadline, at: d.deadline, intent: { type: 'death.expire' } });
    if (!due.length) return;
    const tick = () => {
      const now = Date.now();
      for (const d of due) {
        const last = expiring.current.get(d.key) ?? 0;
        if (now < d.at + 500 || now - last < 3000) continue;
        expiring.current.set(d.key, now);
        void submit(d.intent, true);
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [scene, board, gm, answersFor, mine, activeId, submit]);

  const actor = selected && board ? (board.creatures[selected] ?? null) : null;
  /*
   * The start menu's creature: the player's selected one, else their own (the
   * one whose turn it is first). The GM's: the one selected, else whoever's turn it is.
   */
  const menuC = (() => {
    if (!board) return null;
    if (gm) return actor ?? (activeId ? (board.creatures[activeId] ?? null) : null);
    if (actor && actor.controller === String(me.accountId)) return actor;
    const own = Object.values(board.creatures).filter((c) => c.controller === String(me.accountId) && isAlive(c));
    return own.find((c) => c.id === activeId) ?? own[0] ?? null;
  })();
  /* The GM has the rules engine off: moves go anywhere, any distance, any time; nothing else is the engine's. */
  const engineOff = scene?.engine === false;
  /* What the sheet, the Quick action menu and the turn bar show: the scene's engine, or help's switch while help is open. */
  const shownOff = mapHelp && helpEngineOff !== null ? helpEngineOff : engineOff;
  /* Help's sample turn bar: the turn in hand, if it is one's own (the GM: anyone's); else the GM's selected creature, or a player's own. */
  const helpTurn = !board
    ? null
    : activeId && board.creatures[activeId] && (gm || mine(activeId))
      ? board.creatures[activeId]!
      : gm
        ? (board.creatures[selected ?? ''] ?? Object.values(board.creatures)[0] ?? null)
        : menuC;
  engineOffRef.current = engineOff;
  walking.current.pathfinding = scene?.pathfinding !== false;
  const budget = (c: Creature) => (combat && c.inCombat && !engineOff ? movementBudget(c) : Infinity);
  /*
   * The world the dry runs and previews play in. The fog's revealed cells never come with the view (the fog store keeps them), so
   * revealing here is paused: else every preview of a move would reveal the whole sight anew against an empty fog. The server reveals.
   */
  const world: World | null = useMemo(
    () =>
      view?.map
        ? { scene: view.scene.fog?.on ? { ...view.scene, fog: { ...view.scene.fog, paused: true } } : view.scene, characters: view.characters, map: view.map }
        : null,
    [view],
  );
  /*
   * A strike dragged onto a foe waits for its move: the attack goes once
   * nothing is pending (a reaction the move provoked, a save), within a minute.
   */
  const strikeNext = useRef<{ intent: SceneIntent; until: number; after?: World } | null>(null);
  const strikeWhenFree = useRef<() => void>(() => {});
  strikeWhenFree.current = () => {
    const s = strikeNext.current;
    if (!s || !world) return;
    if (Date.now() > s.until) {
      strikeNext.current = null;
      return;
    }
    if (world.scene.pending || world.scene.prompts.length || world.scene.attackWait || world.scene.castWait) return;
    /* An off-hand strike waits for the world the attack before it leaves, and goes only if the rules allow it then. */
    if (s.after) {
      if (world === s.after) return;
      strikeNext.current = null;
      const a = s.intent.type === 'attack' ? boardOf(world).creatures[s.intent.attackerId] : undefined;
      /* Only once the Attack action's attacks are all made (Extra Attack's too). */
      if (a && a.turn.attacksMade >= a.attacksPerAction && !dryRun(world, me_, s.intent)) void submit(s.intent, true);
      return;
    }
    strikeNext.current = null;
    const before = world;
    const intent = s.intent;
    void submit(intent).then((ok) => ok && intent.type === 'attack' && offHandAfter(intent.attackerId, intent.targetId, before));
  };
  /*
   * Two light weapons in hand, both to be swung (the toggle by the In hand row):
   * once the Attack action's attacks are made, the off hand strikes the last
   * foe struck with the bonus action, if it still stands and the bonus is free.
   */
  const offHandAfter = (attackerId: string, targetId: string, before: World) => {
    const a = boardOf(before).creatures[attackerId];
    if (!a?.traits?.offHand || before.characters[attackerId]?.sheet?.wield?.dual === false) return;
    strikeNext.current = {
      intent: { type: 'attack', attackerId, targetId, attackId: a.traits.offHand.attackId, offHand: true },
      /* Long enough for a player rolling their own dice to finish the attack before it. */
      until: Date.now() + 120_000,
      after: before,
    };
    strikeWhenFree.current();
  };
  useEffect(() => strikeWhenFree.current(), [world]);
  const me_: Actor = useMemo(() => ({ userId: String(me.accountId), role: gm ? 'gm' : 'player' }), [me.accountId, gm]);
  /** A path to a point within reach this turn, and where it would provoke an opportunity attack. */
  /* Pathfinding is the table's, the rules engine on or off; the GM's free hand is the GM's own way past it. */
  const freeMoves = scene?.pathfinding === false;
  /* The GM's free hand: their drags put any token anywhere, any time, outside the rules (gm.set); remembered in this browser. */
  const [freeHandOn, setFreeHand] = useState(() => localStorage.getItem('graywatch.freeHand') === 'on');
  const freeHand = gm && freeHandOn;
  const toggleFreeHand = () => {
    localStorage.setItem('graywatch.freeHand', freeHandOn ? 'off' : 'on');
    setFreeHand(!freeHandOn);
  };
  /** A route to a point: found round walls, or (pathfinding off) straight there, paying the straight-line distance. */
  const route = (id: string, to: Cell): { path: Cell[]; costFt: number } | null => {
    const c = board?.creatures[id];
    if (!c) return null;
    if (!freeMoves) return findPath(board!, id, to, budget(c));
    const { width, height } = board!.map;
    if (to.x < 0 || to.y < 0 || to.x >= width || to.y >= height || (to.x === c.pos.x && to.y === c.pos.y)) return null;
    const costFt = Math.ceil(Math.hypot(to.x - c.pos.x, to.y - c.pos.y) - 1e-9);
    return costFt <= budget(c) ? { path: [to], costFt } : null;
  };
  /* Ground the viewer has never seen (under the fog, as they look at it). */
  const unseen = (to: Cell) => {
    if (!board || !fogView || !fog) return false;
    const { width: w, height: h } = board.map;
    return to.x >= 0 && to.y >= 0 && to.x < w && to.y < h && fog.cells[to.y * w + to.x] === 0;
  };
  /*
   * A move that cannot be made as asked (a wall, something in the way, or,
   * in the fog, what the viewer cannot know of) goes as near as it can, and
   * stops there. What each point costs to walk to is worked out once per
   * board and token.
   */
  const nearCosts = useRef<{ board: RulesBoard; id: string; budgetFt: number; costFt: Float64Array } | null>(null);
  const toward = (c: Creature, to: Cell, beside?: Creature): { path: Cell[]; costFt: number } | null => {
    if (!board || freeMoves) return null;
    const { width: w, height: h } = board.map;
    if (to.x < 0 || to.y < 0 || to.x >= w || to.y >= h) return null;
    const budgetFt = budget(c);
    let f = nearCosts.current;
    if (!f || f.board !== board || f.id !== c.id || f.budgetFt !== budgetFt) {
      const walk = walkCosts(board, c.id, budgetFt);
      if (!walk) return null;
      f = nearCosts.current = { board, id: c.id, budgetFt, costFt: walk.costFt };
    }
    /* Ring by ring out from the target: the nearest point it can get to (no ring past the best found can hold a nearer one). */
    let best: Cell | null = null;
    let bestD = Infinity;
    for (let r = 1; r < Math.max(w, h) && r < bestD; r++)
      for (let y = Math.max(0, to.y - r); y <= Math.min(h - 1, to.y + r); y++) {
        const edge = y === to.y - r || y === to.y + r;
        const xs = edge ? Array.from({ length: 2 * r + 1 }, (_, k) => to.x - r + k) : [to.x - r, to.x + r];
        for (const x of xs) {
          if (x < 0 || x >= w || (x === c.pos.x && y === c.pos.y) || !Number.isFinite(f.costFt[y * w + x]!)) continue;
          if (beside && crowds({ pos: { x, y }, sizeFt: c.sizeFt }, beside)) continue;
          const d = Math.hypot(x - to.x, y - to.y);
          if (d < bestD) ((bestD = d), (best = { x, y }));
        }
      }
    /* Already as near as it gets: no move. */
    return best && bestD < Math.hypot(c.pos.x - to.x, c.pos.y - to.y) ? route(c.id, best) : null;
  };
  const planPath = useCallback(
    (id: string, to: Cell, beside?: string) => {
      const c = board?.creatures[id];
      /* The GM's free hand, or an ethereal creature (a dryad): straight there, through anything. */
      if (c && (freeHand || c.ethereal)) {
        const { width, height } = board!.map;
        const off = to.x < 0 || to.y < 0 || to.x >= width || to.y >= height || (to.x === c.pos.x && to.y === c.pos.y);
        return off
          ? null
          : { path: [to], warn: null, hazard: null, ...(freeHand ? {} : { costFt: Math.ceil(Math.hypot(to.x - c.pos.x, to.y - c.pos.y) - 1e-9) }) };
      }
      if (!c) return null;
      /*
       * Into ground never seen: unclear, whether or not it can be reached (the cursor mustn't tell). In sight and out of the way (walled,
       * taken, hemmed in by foes): obstructed. Ground in sight it could reach, only not with this turn's movement: short. Each goes as
       * near as it can.
       */
      /* Up to another creature: a plain move to the nearest spot beside it. */
      const by = beside ? board!.creatures[beside] : undefined;
      if (by && !freeMoves) {
        const found = toward(c, to, by);
        if (!found) return null;
        /*
         * Not beside it at the end: short, if a spot beside it could be walked to with more movement (a Dash); obstructed, if none
         * can be reached at all.
         */
        const end = found.path[found.path.length - 1]!;
        let aim: MovePlan['aim'];
        if (distanceFt({ pos: end, sizeFt: c.sizeFt }, by) > 5) {
          const all = walkCosts(board!, id, Infinity);
          const { width: w, height: h } = board!.map;
          const r = Math.ceil((c.sizeFt + by.sizeFt) / 2 + 5);
          let near = false;
          for (let y = Math.max(0, by.pos.y - r); !near && y <= Math.min(h - 1, by.pos.y + r); y++)
            for (let x = Math.max(0, by.pos.x - r); !near && x <= Math.min(w - 1, by.pos.x + r); x++) {
              const here = { pos: { x, y }, sizeFt: c.sizeFt };
              near = !!all && Number.isFinite(all.costFt[y * w + x]!) && !crowds(here, by) && distanceFt(here, by) <= 5;
            }
          aim = near && Number.isFinite(budget(c)) ? 'short' : 'obstructed';
        }
        return {
          path: found.path,
          warn: provocation(board!, c, found.path, !!combat && c.inCombat)?.at ?? null,
          hazard: hazardOn(board!.map, board!.areas ?? [], c.pos, found.path),
          costFt: found.costFt,
          ...(aim ? { aim } : {}),
        };
      }
      const fogged = unseen(to);
      let found = route(id, to);
      let aim: MovePlan['aim'] = fogged ? 'unclear' : undefined;
      if (!found && !freeMoves) {
        /* Never seen, walled or taken, or only too far for this turn's movement: as near as it can get. */
        /* No way at all, but there would be on flat ground: a height in the way, with no ramp or ladder to it. */
        aim ??=
          Number.isFinite(budget(c)) && findPath(board!, id, to)
            ? 'short'
            : board!.heights && findPath({ ...board!, heights: null }, id, to)
              ? 'ledge'
              : 'obstructed';
        found = toward(c, to);
        /*
         * Open ground right beside a foe, a rock or a wall, where only the token's base does not fit: it stands as near as it can,
         * over the very point asked for. That is the move meant, so no warning.
         */
        const end = found?.path[found.path.length - 1];
        if (
          aim === 'obstructed' &&
          end &&
          Math.hypot(end.x - to.x, end.y - to.y) <= c.sizeFt / 2 &&
          [to, ...samples(end, to)].every((p) => terrainAt(board!.map, p.x, p.y)?.walkable)
        )
          aim = undefined;
      }
      if (!found) return null;
      const hazard = hazardOn(board!.map, board!.areas ?? [], c.pos, found.path);
      if (freeMoves) return { path: found.path, warn: null, hazard, costFt: found.costFt };
      return {
        path: found.path,
        warn: provocation(board!, c, found.path, !!combat && c.inCombat)?.at ?? null,
        hazard,
        costFt: found.costFt,
        ...(aim ? { aim } : {}),
      };
    },
    [board, combat, freeMoves, freeHand, fog, fogView],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  /*
   * How far a dragged token may go this turn: its feet of movement left, and
   * what each point of the map costs to walk to (none where moves go straight,
   * pathfinding off). Null out of combat, or for the GM's free hand.
   */
  const moveRange = useCallback(
    (id: string) => {
      const c = board?.creatures[id];
      if (!c || freeHand) return null;
      const budgetFt = budget(c);
      if (!Number.isFinite(budgetFt)) return null;
      return { budgetFt, walk: freeMoves || c.ethereal ? null : walkCosts(board!, id, budgetFt) };
    },
    [board, combat, freeMoves, freeHand, engineOff],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  /*
   * A group to move together, outside combat: tokens the viewer may move
   * (the GM: any). Combat, or a token leaving the map, thins or ends it.
   */
  const [groupIds, setGroup] = useState<string[]>([]);
  /* Those still on the map: tokens, and pictures (gathered only by the GM). */
  const sceneImages = scene?.images;
  const group = useMemo(() => {
    if ((combat && !engineOff) || !board) return [];
    const ids = groupIds.filter((id) => board.creatures[id] || sceneImages?.some((m) => m.id === id));
    /* A piece picked brings what rides it: the creatures and token pieces standing on it go where it goes. */
    const riders = (sceneImages ?? [])
      .filter((m) => ids.includes(m.id) && carrier(m))
      .flatMap((m) => {
        const r = ridersOf(m, Object.values(board.creatures), sceneImages ?? []);
        return [...r.creatures, ...r.pieces];
      });
    return [...new Set([...ids, ...riders])];
  }, [groupIds, combat, engineOff, board, sceneImages]);
  const groupable = useCallback((id: string) => !!board?.creatures[id] && (gm || mine(id)), [board, gm, mine]);
  /*
   * Group members sent where they are wanted, as best they can: one whose
   * spot is walled or taken goes to the nearest free spot within 5 ft that it
   * can reach; failing that, it stays. A spot another member has just taken
   * counts as taken; one a member is leaving does not. `first` orders them.
   */
  const placeGroup = (
    wants: { id: string; to: Cell }[],
    first: (a: { path: Cell[] }, b: { path: Cell[] }) => number,
    pics?: { ids: string[]; dx: number; dy: number } | { ids: string[]; cx: number; cy: number; deg: number; dx?: number; dy?: number },
  ) => {
    /* Riders (a group gathered on a piece), and the GM's free hand, are set down where they go; other moves are made by the rules. */
    const put = freeHand || (gm && !!pics?.ids.some((id) => images.some((m) => m.id === id && carrier(m))));
    if (!board || (!wants.length && !pics)) return;
    const members = new Set(wants.map((w) => w.id));
    const taken: { pos: Cell; sizeFt: number }[] = [];
    const moves: { creatureId: string; path: Cell[] }[] = [];
    for (const { id, to: want } of wants) {
      const c = board.creatures[id]!;
      let tries = 0;
      for (const o of NEAR_OFFSETS) {
        const p = { x: want.x + o.x, y: want.y + o.y };
        if (!fits(board.map, p, c.sizeFt)) continue;
        if (occupantsAt(board, p, c.sizeFt, c.id, c.side).some((x) => !members.has(x.id))) continue;
        if (taken.some((t) => Math.abs(t.pos.x - p.x) * 2 < t.sizeFt + c.sizeFt && Math.abs(t.pos.y - p.y) * 2 < t.sizeFt + c.sizeFt)) continue;
        if (p.x === c.pos.x && p.y === c.pos.y) {
          taken.push({ pos: p, sizeFt: c.sizeFt });
          break;
        }
        /* A spot it fits: can it get there? (A route searched in vain is dear on a big map: a few at most.) */
        const plan = put ? { path: [c.pos, p] } : planPath(id, p);
        if (plan) {
          moves.push({ creatureId: id, path: plan.path });
          taken.push({ pos: p, sizeFt: c.sizeFt });
          break;
        }
        if (++tries >= 3) break;
      }
    }
    moves.sort(first);
    if (!moves.length && !pics) return void setError('There is no room for the group there.');
    /* All in one: the tokens, set down by the GM or walking (a drag of the GM's: put there), and the pictures with them. */
    const ids = moves.map((m) => m.creatureId);
    for (const id of ids) ownDrag.current.add(id);
    return submit({
      type: 'moves',
      moves,
      ...(put ? { place: true } : gm ? { instant: true } : {}),
      ...(pics ? { images: pics } : {}),
    }).finally(() => {
      for (const id of ids) ownDrag.current.delete(id);
    });
  };
  /* The group dropped: each keeps its place round the one dragged; the foremost move first. */
  const dropGroup = (_lead: string, _to: Cell, { dx, dy }: { dx: number; dy: number }) => {
    if (!board) return;
    /* Its pictures go along, all at once. */
    const pics = gm ? group.filter((id) => images.some((m) => m.id === id)) : [];
    const wants = group
      .filter((id) => board.creatures[id])
      .map((id) => ({ id, to: { x: board.creatures[id]!.pos.x + dx, y: board.creatures[id]!.pos.y + dy } }));
    return placeGroup(wants, (a, b) => along(b, dx, dy) - along(a, dx, dy), pics.length ? { ids: pics, dx, dy } : undefined);
  };
  /* The group turned round a point (feet) by degrees clockwise: its pictures turn with it, its tokens go round as best they can. */
  const turnGroup = (cx: number, cy: number, deg: number) => {
    if (!board) return;
    const pics = gm ? group.filter((id) => images.some((m) => m.id === id)) : [];
    const wants = group
      .filter((id) => board.creatures[id])
      .map((id) => {
        const p = board.creatures[id]!.pos;
        return { id, to: turnedCell(p, cx, cy, deg) };
      });
    /* Those going furthest first, so the rest find their spots free. */
    const far = (m: { path: Cell[] }) => {
      const [a, b] = [m.path[0]!, m.path[m.path.length - 1]!];
      return Math.hypot(b.x - a.x, b.y - a.y);
    };
    return placeGroup(wants, (a, b) => far(b) - far(a), pics.length ? { ids: pics, cx, cy, deg } : undefined);
  };
  /*
   * The GM's right click with a piece picked: it goes there the way the
   * preview shows, as a token's move does (round what is in the way, its
   * front, the top of its picture, the way it goes), carrying what stands
   * on it. No way there: nothing.
   */
  const carryWay = useCallback(
    (pieceId: string, p: { x: number; y: number }) => {
      if (!fullBoard) return null;
      const to = { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 };
      const piece = sceneImages?.find((m) => m.id === pieceId);
      if (!piece) return null;
      /* Its middle goes in whole feet from where it is: to the nearest such point to the one asked. */
      const at = { x: piece.x + Math.round(to.x - piece.x), y: piece.y + Math.round(to.y - piece.y) };
      /* With pathfinding off, or the rules, straight there. */
      if (freeMoves || engineOff) return { path: [at], ft: Math.round(Math.hypot(at.x - piece.x, at.y - piece.y)) };
      /* The GM's eye: the whole map, as the server checks it, not what the party has seen. */
      return planCarry(fullBoard, sceneImages ?? [], pieceId, at);
    },
    [fullBoard, sceneImages, freeMoves, engineOff],
  );
  /* A right click with no way there: a red cross where it was asked, for a second. */
  const [carryMiss, setCarryMiss] = useState<{ pieceId: string; to: Cell; path: null; at: number } | null>(null);
  useEffect(() => {
    if (!carryMiss) return;
    const t = setTimeout(() => setCarryMiss((m) => (m === carryMiss ? null : m)), 1000);
    return () => clearTimeout(t);
  }, [carryMiss]);
  const carryTo = (pieceId: string, p: { x: number; y: number }) => {
    const way = carryWay(pieceId, p);
    if (!way) {
      setCarryMiss({ pieceId, to: { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 }, path: null, at: Date.now() });
      return void setError('The piece has no way there.');
    }
    return submit({ type: 'piece.carry', id: pieceId, path: way.path });
  };
  /* The picked piece's way to where the pointer is, for the GM's eye (none: a cross), while Shift is held, as a token's is. */
  const carryId = (() => {
    if (!gm || action || (combat && !engineOff)) return null;
    const ps = group.filter((id) => sceneImages?.some((m) => m.id === id && carrier(m)));
    return ps.length === 1 ? ps[0]! : null;
  })();
  const [shiftDown, setShiftDown] = useState(false);
  useEffect(() => {
    if (!carryId) return;
    const key = (e: KeyboardEvent) => e.key === 'Shift' && setShiftDown(e.type === 'keydown');
    const off = () => setShiftDown(false);
    addEventListener('keydown', key);
    addEventListener('keyup', key);
    addEventListener('blur', off);
    return () => {
      removeEventListener('keydown', key);
      removeEventListener('keyup', key);
      removeEventListener('blur', off);
      setShiftDown(false);
    };
  }, [carryId]);
  /* Worked out once the pointer rests (a search for a long piece can take a moment): the map never waits on it. */
  const [carryPreview, setCarryPreview] = useState<{ pieceId: string; to: Cell; path: Cell[] | null } | null>(null);
  useEffect(() => {
    if (!carryId || !hover || !shiftDown) return void setCarryPreview(null);
    const to = { x: Math.floor(hover.x) + 0.5, y: Math.floor(hover.y) + 0.5 };
    const t = setTimeout(() => setCarryPreview({ pieceId: carryId, to, path: carryWay(carryId, to)?.path ?? null }), 40);
    return () => clearTimeout(t);
  }, [carryId, hover, shiftDown, carryWay]);
  const castSpell = action?.kind === 'cast' ? spell(action.spellId) : undefined;
  /* While a spell is aimed, the map beyond its reach (from the caster's edge) is greyed out. */
  const rangeShade =
    castSpell && actor && rangeOf(castSpell) > 0
      ? { at: actor.pos, ft: rangeOf(castSpell) + actor.sizeFt / 2 }
      : action?.kind === 'dryad' && actor
        ? { at: actor.pos, ft: (action.swarm ? 30 : 60) + actor.sizeFt / 2 }
        : action?.kind === 'pet' && actor
          ? { at: actor.pos, ft: 30 + actor.sizeFt / 2 }
          : action?.kind === 'spot' && actor
            ? { at: action.from ?? actor.pos, ft: action.rangeFt + actor.sizeFt / 2 }
            : null;

  const preview = useMemo(() => {
    /* An area spell already clicked stays where it was put until clicked again. */
    const at = action?.kind === 'cast' && action.aim ? action.aim : hover;
    if (!board || !actor || !at || !action) return { path: null, area: null, warn: null, hazard: null };
    if (action.kind === 'move') {
      const plan = planPath(actor.id, at);
      return { path: plan?.path ?? null, area: null, warn: plan?.warn ?? null, hazard: plan?.hazard };
    }
    if (action.kind === 'zone') {
      const z = board.zones?.find((x) => x.id === action.zoneId);
      return { path: null, area: z ? zoneCells(board.map, at, z.radiusFt) : null, warn: null };
    }
    if (castSpell && castSpell.target.kind === 'point') {
      const z = castSpell.steps.find((st) => st.op === 'zone');
      return {
        path: null,
        area: z?.op === 'zone' ? (z.zone === 'growth' || z.zone === 'cloud' ? groundCells : zoneCells)(board.map, at, z.radiusFt) : null,
        warn: null,
      };
    }
    if (castSpell && isArea(castSpell.target)) {
      try {
        const atPoint = aimsAtPoint(castSpell.target);
        /* Mirror Spells: the area reaches out from the reflection's space. */
        const glass = action?.kind === 'cast' && action.glass && world ? reflectionOf(world, actor) : null;
        const from = glass ? { ...actor, pos: glass.pos } : actor;
        return { path: null, area: spellArea(board, castSpell, from, atPoint ? at : null, atPoint ? null : at).cells, warn: null };
      } catch {
        return { path: null, area: null, warn: null };
      }
    }
    return { path: null, area: null, warn: null };
  }, [board, world, actor, hover, action, castSpell, planPath]);

  const logCtx: LogContext = useMemo(
    () => ({
      name: (id) => board?.creatures[id]?.name ?? (fullBoard?.creatures[id] ? 'something' : (view?.characters[id]?.sheet?.name ?? 'someone')),
      who: (userId) => view?.members.find((m) => String(m.accountId) === userId)?.displayName ?? 'someone',
      exactHp: (id) => gm || (!!board?.creatures[id] && !foeHp(board.creatures[id])),
    }),
    [board, fullBoard, view, gm],
  );

  if (shut)
    return (
      <section className="card closed-campaign">
        <h2>{campaignName || 'The campaign'} is offline</h2>
        <p>The GM is not playing just now. This page shows the map as soon as they start.</p>
        <a href="#/">Back to your characters and campaigns</a>
      </section>
    );
  /*
   * The map's foot, as the window narrows: the turn bar stays centred while
   * it fits, then the chat pushes it left; once it would run into the start
   * menu, the chat goes (the bar centred again as far as it can be). No
   * further give past that.
   */
  const mapArea = useRef<HTMLElement>(null);
  const [foot, setFoot] = useState({ shift: 0, dump: false });
  const fitFoot = useCallback(() => {
    const area = mapArea.current;
    if (!area) return;
    const end = area.querySelector<HTMLElement>('.map-endturn');
    const W = area.clientWidth;
    const E = end?.offsetWidth ?? 0;
    const GAP = 10;
    const leftLimit = (area.querySelector<HTMLElement>('.start-menu')?.offsetWidth ?? 0) + 10 + GAP;
    const button = area.querySelector<HTMLElement>('.float-chat-button');
    const beside = button ? W - 10 - button.offsetWidth - GAP : W;
    /* Its box counts whether or not it is shown now (gone for want of room, it must not come straight back). */
    const chat = !!button && !button.classList.contains('off');
    const chatLeft = chat ? W - 64 - 340 - GAP : beside;
    const l = W / 2 - E / 2;
    const r = W / 2 + E / 2;
    let next = { shift: 0, dump: false };
    if (end && r > chatLeft) {
      if (l - (r - chatLeft) >= leftLimit) next = { shift: chatLeft - r, dump: false };
      else next = { shift: Math.max(leftLimit - l, Math.min(0, beside - r)), dump: chat };
    }
    setFoot((f) => (f.shift === next.shift && f.dump === next.dump ? f : next));
  }, []);
  useLayoutEffect(() => {
    const area = mapArea.current;
    if (!area) return;
    const ro = new ResizeObserver(fitFoot);
    ro.observe(area);
    const end = area.querySelector('.map-endturn');
    if (end) ro.observe(end);
    fitFoot();
    return () => ro.disconnect();
  }, [fitFoot, activeId, leftOpen, rightOpen, actor?.id, !!(view && board && scene)]);

  /* Loose pictures without a shape (put down before pieces had them, or scenery made loose): the GM's view works theirs out from their art, once. */
  const shaping = useRef(new Set<string>());
  useEffect(() => {
    if (!gm || !scene?.images) return;
    const key = (m: { id: string; art: string }) => `${campaignId}/${sceneId}/${m.id}/${m.art}`;
    const want = scene.images.filter((m) => carrier(m) && !m.shape && !shaping.current.has(key(m)));
    if (!want.length) return;
    for (const m of want) shaping.current.add(key(m));
    void Promise.all(want.map(async (m) => [m.id, await shapeOfArt(artUrl(m.art, campaignId), m.w, m.h)] as const)).then((got) => {
      const shapes = Object.fromEntries(got.filter((x): x is readonly [string, string] => !!x[1]));
      if (Object.keys(shapes).length) void submit({ type: 'pieces.shape', shapes });
    });
  }, [gm, scene?.images, campaignId, sceneId, submit]);

  /* Signs and lights of old on this scene: the GM's view makes them pieces, once (the engine keeps every word, whether hidden or lit). */
  const oldPieces = gm && !!scene && ((scene.objects ?? []).length > 0 || (scene.labels ?? []).some((l) => l.kind === 'sign'));
  const adopting = useRef('');
  useEffect(() => {
    const key = `${campaignId}/${sceneId}`;
    if (!oldPieces || adopting.current === key) return;
    adopting.current = key;
    void submit({ type: 'pieces.adopt' });
  }, [oldPieces, campaignId, sceneId, submit]);

  if (error && !view) return <p className="error">{error}</p>;
  if (!view || !board || !view.map || !scene) return <p className="loading">Loading…</p>;
  const viewMode = effectiveMode(mapView, !!scene.background);

  const targetCount = () => {
    const t = castSpell?.target;
    if (!t || (t.kind !== 'creatures' && t.kind !== 'darts') || action?.kind !== 'cast') return 0;
    return t.count + (t.perSlot ?? 0) * Math.max(0, action.slot - castSpell!.level) + (action.meta?.includes('twinned') ? 1 : 0);
  };

  const summons = (sp: SpellDef) => sp.steps.some((st) => st.op === 'summon');
  /** Strike a creature with a spell's weapon: where it is if it reaches, else from the nearest open square beside the creature it can fly to. */
  const strikeWith = (summonId: string, targetId: string): SceneIntent | null => {
    const w = board.creatures[summonId];
    const t = board.creatures[targetId];
    if (!world || !w || !t || targetId === summonId) return null;
    const here: SceneIntent = { type: 'summon.act', summonId, targetId };
    if (!dryRun(world, me_, here)) return here;
    const r = (t.sizeFt + w.sizeFt) / 2 + 5;
    const spots: Cell[] = [];
    for (let dx = -r; dx <= r; dx += 5) for (let dy = -r; dy <= r; dy += 5) spots.push(snap({ x: t.pos.x + dx, y: t.pos.y + dy }, w.sizeFt));
    spots.sort((a, b) => Math.hypot(a.x - w.pos.x, a.y - w.pos.y) - Math.hypot(b.x - w.pos.x, b.y - w.pos.y));
    for (const p of spots) {
      const intent: SceneIntent = { type: 'summon.act', summonId, point: p, targetId };
      if (!dryRun(world, me_, intent)) return intent;
    }
    return null;
  };

  /* Its spells left on the map that it moves or calls on (Moonbeam, Flaming Sphere, Call Lightning). */
  const movableZones = (id: string) => (board.zones ?? []).filter((z) => z.casterId === id && z.kind !== 'aura' && z.kind !== 'growth' && z.kind !== 'cloud');

  /* A talent sent for those picked; refused, the picking starts over. */
  const useTalentOn = async (a: Extract<Action, { kind: 'talent' }>, targetIds: string[]) => {
    if (!actor) return;
    const ok = await submit({ type: 'talent.use', creatureId: actor.id, talentId: a.talentId, targetIds });
    setAction(ok ? null : { ...a, targets: [] });
  };

  const onToken = async (id: string) => {
    /* A waymark under a creature (a staked one): its square counts as the click. */
    if (action?.kind === 'link' && board.creatures[id]) return onPoint(board.creatures[id]!.pos);
    /* Placing or moving a label or sign (or moving a light): a token in the way counts as its square. */
    if ((movingObj || placingImage) && board.creatures[id]) return onPoint(board.creatures[id]!.pos);
    if (action?.kind === 'target' && actor && id !== actor.id) {
      /* The ally already guarded, clicked again: guarded no more. */
      const stop = action.intent === 'guard.set' && actor.guarding?.id === id;
      if (await submit(stop ? { type: 'guard.set', creatureId: actor.id, allyId: null } : targetIntent(action, actor.id, id))) setAction(null);
      return;
    }
    if (action?.kind === 'talent' && actor) {
      /* Clicked again: taken back. All picked: used. */
      const picks = action.targets.includes(id) ? action.targets.filter((x) => x !== id) : [...action.targets, id];
      if (picks.length < action.foes + action.friends) return setAction({ ...action, targets: picks });
      await useTalentOn(action, picks);
      return;
    }
    if (action?.kind === 'help' && actor && id !== actor.id) {
      if (await submit({ type: 'help', creatureId: actor.id, targetId: id })) setAction(null);
      return;
    }
    if (action?.kind === 'attack' && actor && id !== actor.id) {
      /*
       * A melee attack picked on the sheet, the creature out of reach: as a drag to it would, it walks into reach
       * (on its own side of the creature) and strikes with that attack.
       */
      const t = board.creatures[id];
      const picked = actor.attacks.find((x) => x.id === action.attackId);
      /* Cleave: two creatures side by side, clicked one after the other; no walking in for it. */
      const twin = !!action.effect && !!weaponEffect(action.effect)?.second;
      const first = action.targets?.[0];
      if (twin && first === undefined) {
        if (t && picked && !withinFt(actor, t, picked.reachFt ?? 5)) return setError(`${t.name} is out of reach`);
        setAction({ ...action, targets: [id] });
        return;
      }
      if (twin && first === id) return setAction({ ...action, targets: [] });
      if (!twin && t && picked?.kind === 'melee' && !withinFt(actor, t, picked.reachFt ?? 5)) {
        const plan = strikeAt(actor.id, id, { x: actor.pos.x + 0.5, y: actor.pos.y + 0.5 });
        if (!plan) return setError(`${actor.name} cannot reach ${t.name} this turn`);
        setAction(null);
        return strike(actor.id, id, plan, false, action.mode);
      }
      const follow = followThroughNow(actor);
      /* Within reach, with a gap between them: it closes in first, as a right click on the foe does. */
      if (!twin && !follow && t && picked?.kind === 'melee') {
        const plan = strikeAt(actor.id, id, { x: actor.pos.x + 0.5, y: actor.pos.y + 0.5 });
        if (plan?.canAttack && plan.path.length && !plan.draw && plan.attackId === picked.id) {
          /* More attacks to come: the attack stays picked. */
          if (actor.attacksPerAction <= 1 && !actor.traits?.kengo?.followThrough) setAction(null);
          return strike(actor.id, id, plan, false, action.mode);
        }
      }
      const before = world;
      const ok = await submit({
        type: 'attack',
        attackerId: actor.id,
        targetId: twin && first !== undefined ? first : id,
        attackId: action.attackId,
        ...(follow ? { followThrough: true } : {}),
        ...(action.mode ? { mode: action.mode } : {}),
        ...(action.effect ? { effect: action.effect } : {}),
        ...(twin && first !== undefined ? { alsoId: id } : {}),
      });
      if (ok && before && !follow) offHandAfter(actor.id, id, before);
      /* A Kengo Disciple may follow through next: keep the attack picked. */
      if (ok && (follow || (actor.attacksPerAction <= 1 && !actor.traits?.kengo?.followThrough))) setAction(null);
      /* A weapon effect is spent: the attacks after it are the weapon's own. */ else if (ok && action.effect)
        setAction({ kind: 'attack', attackId: action.attackId });
      return;
    }
    if (action?.kind === 'summon' && actor && world) {
      const intent = strikeWith(action.summonId, id);
      if (!intent) return setError(`${board.creatures[action.summonId]?.name ?? 'The weapon'} cannot reach ${board.creatures[id]?.name ?? 'that'} this turn`);
      if (await submit(intent)) setAction(null);
      return;
    }
    /* A weapon that appears (Spiritual Weapon): once placed, a creature beside it may be struck as it appears. */
    if (action?.kind === 'cast' && castSpell && summons(castSpell) && action.aim && id !== actor?.id) {
      setAction({ ...action, targets: action.targets.includes(id) ? [] : [id] });
      return;
    }
    if (action?.kind === 'cast' && castSpell && (castSpell.target.kind === 'creatures' || castSpell.target.kind === 'darts')) {
      if (!spellList.some((t) => t.id === id)) return setError(`${board.creatures[id]?.name ?? 'That'} can't be a target of ${castSpell.name}`);
      void addTarget(action, castSpell, id);
      return;
    }
    /* An area aimed with the pointer over a token: it lands (or points) where the pointer is. */
    if (action?.kind === 'cast' && castSpell) return onPoint(hover ?? board.creatures[id]!.pos);
    if (action) return;
    pick(id);
  };
  /* Show a creature: mine on the side sheet (the panel opened), another in the inspect card. */
  const pick = (id: string, open = false) => {
    if (mine(id)) {
      setSelected(id);
      setInspect(null);
      if (gm) setGmTab('sheet');
      if (gm || open) setLeftOpen(true);
    } else setInspect(id);
  };

  /*
   * One more target for a spell aimed at creatures: darts may hit the same
   * one again; others toggle. Not cast by the last pick, but by the Cast
   * button or, with every target picked, a click on any target.
   */
  const addTarget = async (a: Extract<Action, { kind: 'cast' }>, sp: SpellDef, id: string) => {
    const max = spellTargets(sp, a.slot) + (a.meta?.includes('twinned') ? 1 : 0);
    if (max > 0 && a.targets.length >= max) {
      const intent = castIntent(a);
      if (intent && (await submit(intent))) setAction(null);
      return;
    }
    const targets =
      sp.target.kind === 'darts'
        ? a.targets.length < max
          ? [...a.targets, id]
          : a.targets
        : a.targets.includes(id)
          ? a.targets.filter((t) => t !== id)
          : a.targets.length < max
            ? [...a.targets, id]
            : a.targets;
    setAction({ ...a, targets });
  };
  /** Could this creature be one of the spell's targets? (Counting is for later: only the target itself.) */
  const targetOk = (who: Creature, sp: SpellDef, slot: number, id: string) => {
    if (!world) return false;
    /* Every dart at it, so the engine looks at the target itself (yourself, for one) rather than stopping at the count. */
    const targets = sp.target.kind === 'darts' ? Array(spellTargets(sp, slot)).fill(id) : [id];
    const reason = dryRun(world, me_, { type: 'cast', casterId: who.id, spellId: sp.id, slot, targets });
    return !reason || /takes( up to)? \d+ target/.test(reason);
  };

  /* A spell on oneself (Spirit Guardians), or on every enemy in sight (Falling Stars), has nothing to aim: picking it casts it. */
  /** A character's standing orders: which of its reactions happen by themselves. */
  const setOrders = (id: string, orders: Partial<Record<ReactionKind, StandingOrder>>) =>
    void session.submit(me.accountId, { characterId: Number(id) }, { type: 'character.setReactionOrders', orders }).then((r) => {
      if (!r.ok) setError(r.message);
      else void reload();
    });

  const chooseAction = (a: Action | null, who: Creature | null = actor) => {
    const sp = a?.kind === 'cast' ? spell(a.spellId) : undefined;
    if (
      a?.kind === 'cast' &&
      sp &&
      (sp.target.kind === 'self' || sp.target.kind === 'foes') &&
      who &&
      (engineOff || !metaFor(who, sp, a.slot, !!world && !!reflectionOf(world, who)))
    ) {
      setAction(null);
      void submit({
        type: 'cast',
        casterId: who.id,
        spellId: sp.id,
        slot: a.slot,
        ...(a.variant ? { variant: a.variant } : {}),
        ...(a.ritual ? { ritual: true } : {}),
        ...(a.swift ? { swift: true } : {}),
      });
      return;
    }
    setAction(a);
  };

  /** One of the GM's own pictures goes into the campaign first, as a copy its players can see; Graywatch's own go as they are. */
  const inCampaign = async (art: string) =>
    art.startsWith('a') ? (await api<{ art: string }>('POST', `/campaigns/${campaignId}/assets/from-library`, { art })).art : art;
  const addPicture = async (pic: Placeable, p: Cell, area?: { x: number; y: number; w: number; h: number; rot?: number }) => {
    const { art, layer, name, scenery, look, tile } = pic;
    let { w, h } = pic;
    let x: number, y: number;
    ({ x, y, w, h } = area ?? clickedBox(w, h, tile, p));
    const id = `im${(scene?.imageSeq ?? 0) + 1}`;
    /* A loose one gets its shape, for carrying it about; a repeating one covers all its box. */
    const shape = scenery || tile ? null : await shapeOfArt(artUrl(art, campaignId), w, h);
    if (
      await submit({
        type: 'image.add',
        art,
        x,
        y,
        w,
        h,
        ...(layer ? { layer } : {}),
        ...(name ? { name } : {}),
        ...(scenery ? { scenery } : {}),
        ...(look ? { look } : {}),
        ...(shape ? { shape } : {}),
        ...(area?.rot ? { rot: area.rot } : {}),
        ...laidAs(pic),
      })
    )
      setPickedImage(id);
  };
  const dropPicture = async (at: Cell) => {
    const got = droppedPicture();
    if (!got) return;
    setPlacingImage(null);
    try {
      const p = await got;
      await addPicture({ ...p, art: await inCampaign(p.art) }, at);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const onPoint = async (p: Cell) => {
    if (placingImage) {
      /* Placed once: another is picked from the picker again. */
      setPlacingImage(null);
      await addPicture(placingImage, p);
      return;
    }
    if (movingObj?.startsWith('new:')) {
      setMovingObj(null);
      setLabelOpen({ add: movingObj === 'new:label' ? 'label' : 'sign', pos: p });
      return;
    }
    if (movingObj) {
      const id = movingObj;
      setMovingObj(null);
      void submit(id.startsWith('lb') ? { type: 'label.set', id, pos: p } : { type: 'object.set', id, pos: p });
      return;
    }
    if (!actor || !action) return setInspect(null);
    if (action.kind === 'move') {
      const plan = planPath(actor.id, p);
      if (!plan) return setError('No way there within reach');
      if (await submit({ type: 'move', creatureId: actor.id, path: plan.path })) setAction(null);
    } else if (action.kind === 'zone') {
      if (await submit({ type: 'zone.act', id: action.zoneId, point: p })) setAction(null);
    } else if (action.kind === 'summon') {
      if (await submit({ type: 'summon.act', summonId: action.summonId, point: snap(p, 5) })) setAction(null);
    } else if (action.kind === 'spot') {
      if (await submit({ ...action.send, point: snap(p, 5) } as SceneIntent)) setAction(null);
    } else if (action.kind === 'pet') {
      const intent = { type: 'pet.call' as const, creatureId: actor.id, key: action.key, point: snap(p, 5), ...(action.mode ? { mode: action.mode } : {}) };
      if (await submit(intent)) setAction(null);
    } else if (action.kind === 'link') {
      /* The first waymark, then the second, which links them. */
      if (!action.from) return setAction({ ...action, from: p });
      if (await submit({ type: 'waymark.link', creatureId: actor.id, from: action.from, to: p, as: action.as })) setAction(null);
      else setAction({ ...action, from: null });
    } else if (action.kind === 'dryad') {
      /* One click a dryad; the last sends them all. */
      const points = [...action.points, snap(p, 5)];
      if (points.length < action.count) return setAction({ ...action, points });
      if (await submit(action.swarm ? { type: 'swarm.call', creatureId: actor.id, points } : { type: 'dryad.summon', creatureId: actor.id, points }))
        setAction(null);
      else setAction({ ...action, points: [] });
    } else if (action.kind === 'cast' && castSpell && (aimsAtPoint(castSpell.target) || aimsToward(castSpell.target))) {
      /* Put it there (or turn it that way); the Cast button casts it. */
      /* A weapon that appears stands on a square; a creature picked to strike is dropped when it moves. */
      const at = summons(castSpell) ? snap(p, 5) : p;
      const next = { ...action, aim: at, targets: summons(castSpell) ? [] : action.targets };
      const reason = world && dryRun(world, me_, castIntent(next)!);
      if (reason) return setError(reason);
      setError(null);
      setAction(next);
    }
  };

  /** The cast the action stands for, once it is aimed; null while it is not. */
  const castIntent = (a: Extract<Action, { kind: 'cast' }>): SceneIntent | null => {
    const sp = spell(a.spellId);
    if (!actor || !sp) return null;
    const base = {
      type: 'cast' as const,
      casterId: actor.id,
      spellId: sp.id,
      slot: a.slot,
      ...(a.variant ? { variant: a.variant } : {}),
      ...(a.meta?.length ? { meta: a.meta } : {}),
      ...(a.ward ? { ward: true } : {}),
      ...(a.rite ? { rite: true } : {}),
      ...(a.ritual ? { ritual: true } : {}),
      ...(a.swift ? { swift: true } : {}),
      ...(a.glass ? { glass: true } : {}),
      ...(a.familiar ? { familiar: true } : {}),
    };
    /* Nothing to aim (held back only for its Metamagic). */
    if (sp.target.kind === 'self' || sp.target.kind === 'foes') return base;
    if (sp.target.kind === 'creatures' || sp.target.kind === 'darts') {
      if (!a.targets.length) return null;
      /* Darts cast before all are aimed: the rest go to the last one picked. */
      const all = sp.target.kind === 'darts' ? sp.target.count + (sp.target.perSlot ?? 0) * Math.max(0, a.slot - sp.level) : 0;
      const targets = [...a.targets, ...Array<string>(Math.max(0, all - a.targets.length)).fill(a.targets[a.targets.length - 1]!)];
      return { ...base, targets };
    }
    if (!a.aim) return null;
    if (summons(sp)) return { ...base, point: a.aim, ...(a.targets.length ? { targets: a.targets } : {}) };
    return aimsAtPoint(sp.target) ? { ...base, point: a.aim } : { ...base, toward: a.aim };
  };

  /*
   * The edge the action picked would have against a creature (a spell's attack, a weapon attack): a dry run, kept
   * per creature until the world or the action changes (the cursor asks on every draw).
   */
  const edgeAt = (id: string): Edge | null => {
    if (!world || !actor || !action || id === actor.id) return null;
    const t = board.creatures[id];
    if (!t || !isHostile(actor, t) || !isAlive(t) || t.death.dead) return null;
    const e = edges.current;
    if (e.world !== world || e.action !== action) edges.current = { world, action, by: new Map() };
    const by = edges.current.by;
    if (!by.has(id)) {
      let intent: SceneIntent | null = null;
      if (action.kind === 'attack')
        intent = { type: 'attack', attackerId: actor.id, targetId: id, attackId: action.attackId, ...(action.effect ? { effect: action.effect } : {}) };
      else if (action.kind === 'cast' && spell(action.spellId)?.steps.some((st) => st.op === 'attack')) intent = castIntent({ ...action, targets: [id] });
      by.set(id, intent ? edgeOf(world, intent) : null);
    }
    return by.get(id) ?? null;
  };

  /* Odd sizes (5, 15 ft) stand in the middle of a square, even ones on a corner. */
  const snap = (p: Cell, sizeFt: number): Cell =>
    (sizeFt / 5) % 2 === 1 ? { x: Math.floor(p.x / 5) * 5 + 2, y: Math.floor(p.y / 5) * 5 + 2 } : { x: Math.round(p.x / 5) * 5, y: Math.round(p.y / 5) * 5 };
  /*
   * A token dragged onto a foe: a melee strike. Its weapon is the melee attack
   * picked on the sheet, else its first melee weapon (the weapons in hand come
   * before the unarmed strike), else whatever melee attack it has. It goes to
   * the square within reach that lies nearest the way it came in from (where
   * it already stands, if that is within reach) and that it can get to this
   * turn; the move and the attack are both tried on the engine first. No
   * action left: the swords are crossed out and the drop only moves it.
   */
  const meleeOf = (a: Creature) => {
    const picked = action?.kind === 'attack' && actor?.id === a.id ? a.attacks.find((x) => x.id === action.attackId && x.kind === 'melee') : undefined;
    /* By default the weapon, not an attack that takes the bonus action (a bite): that one is picked on purpose. */
    return (
      picked ??
      a.attacks.find((x) => x.kind === 'melee' && x.id !== 'unarmed' && !x.bonusAction) ??
      a.attacks.find((x) => x.kind === 'melee' && !x.bonusAction) ??
      null
    );
  };
  /* A character with its ranged weapon in hand, as it would be with the melee one drawn (or none): the world and attacks then. */
  const drawn = (a: Creature): { world: World; attacks: Attack[]; draw: 'melee' | 'unarmed' } | null => {
    const ch = world?.characters[a.id];
    const w = ch?.sheet?.wield;
    if (!world || !ch?.sheet || !w || (w.hand !== 'ranged' && w.hand !== 'thrown')) return null;
    const draw = w.melee.length ? ('melee' as const) : ('unarmed' as const);
    const r = deriveSheet({ ...ch.build, equipped: { ...ch.build.equipped, hand: draw } }, { rolled: ch.rolled, levels: ch.levels });
    if (r.errors.length) return null;
    return { draw, world: { ...world, characters: { ...world.characters, [a.id]: { ...ch, sheet: r.sheet } } }, attacks: r.sheet.attacks };
  };
  const strikeAt = (attackerId: string, targetId: string, approach: Cell, shoot = false): StrikePlan | null => {
    const a = board.creatures[attackerId];
    const t = board.creatures[targetId];
    if (!world || freeHand || !a || !t || a.id === t.id || !isHostile(a, t) || !isAlive(t) || t.death.dead) return null;
    /* A bow in hand: the strike draws the readied melee weapon first (else fists), and is tried as if drawn. */
    const d = drawn(a);
    /* A shot from where it stands: the ranged weapon in hand, or a ranged attack picked on the sheet (a monster's javelin). */
    const pickedRanged = action?.kind === 'attack' && actor?.id === a.id && a.attacks.some((x) => x.id === action.attackId && x.kind === 'ranged');
    if (shoot && (d || pickedRanged)) return shotAt(a, t);
    const base = d?.world ?? world;
    /* A melee attack picked on the sheet (with its weapon effect, Measured Strike): that one, not the weapon's plain swing. */
    const pickedMelee =
      !d && action?.kind === 'attack' && actor?.id === a.id ? a.attacks.find((x) => x.id === action.attackId && x.kind === 'melee') : undefined;
    const effect = pickedMelee && action?.kind === 'attack' ? action.effect : undefined;
    const atk =
      pickedMelee ??
      (d
        ? (d.attacks.find((x) => x.kind === 'melee' && x.id !== 'unarmed' && !x.bonusAction) ?? d.attacks.find((x) => x.kind === 'melee' && !x.bonusAction))
        : meleeOf(a));
    if (!atk) return null;
    const ctx = { actor: me_, rng: seededRng(1), now: Date.now() };
    const attack: SceneIntent = { type: 'attack', attackerId: a.id, targetId: t.id, attackId: atk.id, ...(effect ? { effect } : {}) };
    /* Not now at all (out of combat, not its turn, the engine off, something waiting): no strike offered. */
    const first = decideScene(base, attack, ctx);
    const NOW_NOT = [
      'wrong_mode',
      'not_your_turn',
      'engine_off',
      'forbidden',
      'incapacitated',
      'reaction_pending',
      'save_pending',
      'initiative_pending',
      'death_pending',
      'attack_pending',
      'cast_pending',
    ];
    if (!first.ok && NOW_NOT.includes(first.error.code)) return null;
    const reach = atk.reachFt ?? 5;
    /*
     * Where to strike from: on the very line it came in along, not the nearest
     * square. Base to base for an ordinary reach; at the edge of a longer reach.
     * Where that spot cannot be had (a wall, another creature, too far this
     * turn), the nearest angle either side that can. Already within reach and
     * coming in from about where it stands: it closes in till the bases touch,
     * or stays where that can't be done; with a longer reach it stays.
     */
    /* The approach is the exact point on the board (not a whole foot); a token's middle is half a foot into its position. */
    const want = Math.atan2(approach.y - (t.pos.y + 0.5), approach.x - (t.pos.x + 0.5));
    const touch = (a.sizeFt + t.sizeFt) / 2;
    const far = (2 * reach - 5 + a.sizeFt + t.sizeFt) / 2;
    const dist = reach > 5 ? far - 0.5 : touch;
    const spots: Cell[] = [];
    const seen = new Set<string>();
    const turn = (x: number) => Math.abs(Math.atan2(Math.sin(x), Math.cos(x)));
    const own = Math.atan2(a.pos.y - t.pos.y, a.pos.x - t.pos.x);
    const stays = withinFt(a, t, reach) && turn(own - want) <= Math.PI / 9;
    for (let k = 0; k <= 72; k++) {
      const ang = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 36);
      /* Whole feet: the nearest point on the line that neither overlaps the foe nor falls out of reach. */
      for (const d of [dist, dist + 0.5, dist - 0.5, dist + 1]) {
        const p = { x: Math.round(t.pos.x + Math.cos(ang) * d), y: Math.round(t.pos.y + Math.sin(ang) * d) };
        const k2 = `${p.x},${p.y}`;
        if (seen.has(k2)) continue;
        if (Math.hypot(p.x - t.pos.x, p.y - t.pos.y) < touch - 0.01 || !withinFt({ pos: p, sizeFt: a.sizeFt }, t, reach)) continue;
        seen.add(k2);
        spots.push(p.x === a.pos.x && p.y === a.pos.y ? a.pos : p);
        break;
      }
    }
    /* Within reach already, and no way round to that side: from where it stands. */
    if (withinFt(a, t, reach) && !spots.includes(a.pos)) spots.push(a.pos);
    if (stays) {
      const gapAt = (p: Cell) => Math.hypot(p.x - t.pos.x, p.y - t.pos.y) - touch;
      /*
       * Straight in, the nearest first: no way round something, no step that lets another foe strike, and none while it may not move.
       * A gap of a foot or so is as near as whole feet get at some angles: no shuffling for that between one attack and the next.
       */
      const near =
        reach > 5 || gapAt(a.pos) <= 1.1 || lockedWalking(a.id)
          ? []
          : spots
              .filter((p) => p !== a.pos && gapAt(p) < gapAt(a.pos) && turn(Math.atan2(p.y - t.pos.y, p.x - t.pos.x) - own) <= Math.PI / 9)
              .sort((p, q) => gapAt(p) - gapAt(q))
              .filter((p) => {
                const plan = planPath(a.id, p);
                const end = plan?.path[plan.path.length - 1];
                const straight = Math.ceil(Math.hypot(p.x - a.pos.x, p.y - a.pos.y));
                return !!plan && !plan.warn && end?.x === p.x && end.y === p.y && (plan.costFt ?? 0) <= 2 * straight + 1;
              });
      spots.splice(0, spots.length, ...near, a.pos, ...spots.filter((p) => p !== a.pos && !near.includes(p)));
    }
    for (const p of spots) {
      let path: Cell[] = [];
      let costFt = 0;
      let after = base;
      if (p !== a.pos) {
        const plan = planPath(a.id, p);
        if (!plan) continue;
        path = plan.path;
        costFt = plan.costFt ?? 0;
        const moved = decideScene(base, { type: 'move', creatureId: a.id, path }, ctx);
        if (!moved.ok) continue;
        after = moved.world;
      }
      const tried = decideScene(after, attack, ctx);
      const code = tried.ok ? null : tried.error.code;
      /* A reaction or a save the move sets off: the attack follows once it is answered. */
      if (code === null || code === 'reaction_pending' || code === 'save_pending')
        return {
          to: p,
          path,
          costFt,
          attackId: atk.id,
          attackName: atk.name,
          ...(effect ? { effect } : {}),
          canAttack: true,
          reason: null,
          edge: edgeOf(after, attack),
          ...(d ? { draw: d.draw } : {}),
        };
      if (code === 'no_action' || code === 'no_attacks_left')
        return {
          to: p,
          path,
          costFt,
          attackId: atk.id,
          attackName: atk.name,
          ...(effect ? { effect } : {}),
          canAttack: false,
          reason: tried.ok ? null : tried.error.message,
          ...(d ? { draw: d.draw } : {}),
        };
    }
    return null;
  };
  /*
   * A right click on a foe with the ranged weapon in hand: a shot from where it stands (the weapon picked for the attack, else the
   * first ranged one), never a step. Out of range or sight: refused, and nothing moves. Its action spent: the swords crossed out.
   */
  const shotAt = (a: Creature, t: Creature): StrikePlan | null => {
    const picked = action?.kind === 'attack' && actor?.id === a.id ? a.attacks.find((x) => x.id === action.attackId && x.kind === 'ranged') : undefined;
    const atk = picked ?? a.attacks.find((x) => x.kind === 'ranged' && !x.bonusAction);
    if (!atk || !world) return null;
    const ctx = { actor: me_, rng: seededRng(1), now: Date.now() };
    const effect = picked && action?.kind === 'attack' ? action.effect : undefined;
    const shot: SceneIntent = { type: 'attack', attackerId: a.id, targetId: t.id, attackId: atk.id, ...(effect ? { effect } : {}) };
    const tried = decideScene(world, shot, ctx);
    const code = tried.ok ? null : tried.error.code;
    const base = { to: a.pos, path: [], costFt: 0, attackId: atk.id, attackName: atk.name, shot: true, ...(effect ? { effect } : {}) };
    if (code === null || code === 'reaction_pending' || code === 'save_pending') return { ...base, canAttack: true, reason: null, edge: edgeOf(world, shot) };
    if (code === 'no_action' || code === 'no_attacks_left') return { ...base, canAttack: false, reason: tried.ok ? null : tried.error.message };
    if (['wrong_mode', 'not_your_turn', 'engine_off', 'forbidden', 'incapacitated'].includes(code)) return null;
    return { ...base, canAttack: false, reason: tried.ok ? null : tried.error.message, refused: true };
  };
  const strike = async (attackerId: string, targetId: string, plan: StrikePlan, dragged = false, mode?: RollMode) => {
    /* Drawing is free: the wield changes first, then the move and the attack. */
    if (plan.draw) {
      const r = await session.submit(me.accountId, { characterId: Number(attackerId) }, { type: 'character.inventory', op: 'wield', hand: plan.draw });
      if (!r.ok) return setError(r.message);
    }
    if (dragged) ownDrag.current.add(attackerId);
    const moved =
      !plan.path.length || (await submit({ type: 'move', creatureId: attackerId, path: plan.path }).finally(() => ownDrag.current.delete(attackerId)));
    if (!moved) return;
    if (!plan.canAttack) return;
    strikeNext.current = {
      intent: { type: 'attack', attackerId, targetId, attackId: plan.attackId, ...(mode ? { mode } : {}), ...(plan.effect ? { effect: plan.effect } : {}) },
      until: Date.now() + 60_000,
    };
    if (plan.effect) setAction({ kind: 'attack', attackId: plan.attackId });
    strikeWhenFree.current();
  };

  const place = (stats: MonsterInit, art: string | null, p: Cell, hidden: boolean, side?: string) =>
    submit({ type: 'token.place', monster: stats, pos: snap(p, stats.sizeFt), hidden, art, ...(side ? { side } : {}) });
  const dropToken = (key: string, p: Cell) => {
    setDragging(null);
    /* A campaign character from the Players list: placed as itself, then the list learns where it is. */
    if (key.startsWith('character:')) {
      void submit({ type: 'token.place', characterId: key.slice(10), pos: snap(p, 5), hidden: placeHidden }).then(() => loadPlayers());
      return;
    }
    const e = libraryEntry(key);
    if (e) void place(e.stats, artFor(e, monsterArt), p, placeHidden);
  };
  /* Picture for a token on the map: uploaded into the campaign, then set on it (or on all like it). */
  const setArt = async (id: string, alike: boolean) => {
    const file = await pickImage();
    if (!file) return;
    try {
      const { art } = await upload<{ art: string }>(`/campaigns/${campaignId}/assets`, await tokenFile(file));
      await submit({ type: 'token.art', tokenId: id, art, alike });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  /* A character's picture is the character's own: changed here, it changes on its sheet and on every map. */
  const setPortrait = async (id: string, remove: boolean) => {
    const file = remove ? null : await pickImage();
    if (!remove && !file) return;
    setError(null);
    try {
      const art = file ? (await upload<{ art: string }>(`/characters/${id}/pictures`, await tokenFile(file))).art : null;
      const r = await session.submit(me.accountId, { characterId: Number(id) }, { type: 'character.portrait', art });
      if (!r.ok) setError(r.message);
      else await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  /* Copy and paste (GM): a monster's stat block and look, kept for this browser tab; pasted as a fresh creature, numbered. */
  const copyToken = (id: string) => {
    const m = world?.scene.monsters[id];
    const t = world?.scene.tokens[id];
    if (!m || !t) return;
    const {
      id: _id,
      hp: _hp,
      tempHp: _t,
      conditions: _c,
      death: _d,
      slotsUsed: _s,
      effects: _e,
      concentration: _k,
      controller: _o,
      ...stats
    } = structuredClone(m);
    const c: Clip = {
      name: numbered(m.name).base,
      stats: { ...stats, name: numbered(m.name).base },
      art: t.art ?? null,
      side: t.side,
      hidden: t.hidden,
      campaignId,
    };
    setClip(c);
    sessionStorage.setItem(CLIP_KEY, JSON.stringify(c));
  };
  const paste = (p: Cell) => {
    /* Pictures belong to their campaign: a copy taken elsewhere comes without its picture. */
    if (clip) void place(clip.stats, clip.campaignId === campaignId || clip.art?.startsWith('builtin/') ? clip.art : null, p, clip.hidden, clip.side);
  };
  const removeToken = async (id: string) => {
    const t = board?.creatures[id];
    if (
      t &&
      (await ask({
        title: 'Remove from the map',
        body: `Remove ${t.name} from the map?${t.kind === 'monster' ? ' Its stats and hit points go with it.' : ''}`,
        ok: 'Remove',
        danger: true,
      }))
    )
      void submit({ type: 'token.remove', tokenId: id });
  };
  const picked = gm && selected ? board?.creatures[selected] : undefined;
  const shapes = scene.shapes ?? [];
  /* The guide's places on this map, outlined while the GM HUD is open: all of them, or just the one picked. */
  const hudAreas =
    gm && hud && guide
      ? guide.areas
          .filter((a) => (!a.scene.trim() || a.scene.trim().toLowerCase() === scene.name.trim().toLowerCase()) && (showAreas || a.id === pickedArea))
          .map((a) => ({ id: a.id, name: a.name, x: a.x, y: a.y, w: a.w, h: a.h, picked: a.id === pickedArea }))
      : undefined;
  /* The labels and signs this viewer sees (players are never sent hidden ones): a label once its spot is explored, a sign while in sight. The GM sees hidden ones with the HUD open. */
  const labels = scene.labels ?? [];
  const shownLabels = labels.filter((l) => {
    if (gm) return hud || !l.hidden;
    if (l.hidden) return false;
    if (!fog || fog.tint) return true;
    const v = fog.cells[l.pos.y * board.map.width + l.pos.x] ?? 0;
    return l.kind === 'label' ? v !== 0 : v >= 2;
  });
  const labelAt = (p: Cell) =>
    shownLabels
      .filter((l) => Math.hypot(l.pos.x - p.x, l.pos.y - p.y) <= 4)
      .sort((a, b) => Math.hypot(a.pos.x - p.x, a.pos.y - p.y) - Math.hypot(b.pos.x - p.x, b.pos.y - p.y))[0];
  /* Placed objects players can see: any where they have looked (all, with no fog). */
  const objects = (scene.objects ?? []).filter((o) => !fog || fog.tint || fog.cells[o.pos.y * board.map.width + o.pos.x] !== 0);
  const objectAt = (p: Cell) =>
    objects
      .filter((o) => Math.hypot(o.pos.x - p.x, o.pos.y - p.y) <= 3)
      .sort((a, b) => Math.hypot(a.pos.x - p.x, a.pos.y - p.y) - Math.hypot(b.pos.x - p.x, b.pos.y - p.y))[0];
  /* Whoever drew a shape, and the GM, may take it away. */
  const canRemoveShape = (id: string) => gm || shapes.find((x) => x.id === id)?.by === me_.userId;
  const removeShape = (id: string) => {
    if (pickedShape === id) setPickedShape(null);
    void submit({ type: 'shape.remove', id });
  };
  const shapePicked = (tool === 'shape' || tool === 'inspect') && pickedShape && shapes.some((x) => x.id === pickedShape) ? pickedShape : null;
  /* A shape drawn: back to selecting, with the new one picked, to move or delete. */
  const addShape = async (sh: { kind: 'rect' | 'circle'; x: number; y: number; w: number; h: number }) => {
    const id = `sh${(scene.shapeSeq ?? 0) + 1}`;
    if (!(await submit({ type: 'shape.add', ...sh, color: shapeColor }))) return;
    setTool('inspect');
    setPickedShape(id);
  };
  /* Pictures placed on the map: the GM sees hidden ones with the HUD open; players are never sent them, and fog covers the rest. */
  const images = scene.images ?? [];
  /* A sign piece, like a sign: players see it only while one of them can see it. */
  const signInSight = (m: MapImage) =>
    !fog ||
    fog.tint ||
    (fog.cells[Math.min(board.map.height - 1, Math.floor(m.y)) * board.map.width + Math.min(board.map.width - 1, Math.floor(m.x))] ?? 0) >= 2;
  const shownImages = gm ? (hud ? images : images.filter((m) => !m.hidden)) : images.filter((m) => !m.sign || signInSight(m));
  /* The sign or light piece at a point (feet from the cell's corner): one this viewer sees. */
  const pieceAt = (p: Cell) =>
    shownImages
      .filter((m) => (m.sign || m.light) && Math.hypot(m.x - (p.x + 0.5), m.y - (p.y + 0.5)) <= Math.max(2.5, m.w / 2 + 1))
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
  const arranging = gm && hud && mapTab && !action;
  const imagePicked = arranging && pickedImage ? images.find((m) => m.id === pickedImage) : undefined;
  keys.current.remove = imagePicked
    ? () => {
        void submit({ type: 'image.remove', id: imagePicked.id });
        setPickedImage(null);
      }
    : shapePicked && canRemoveShape(shapePicked)
      ? () => removeShape(shapePicked)
      : picked
        ? () => removeToken(picked.id)
        : null;
  keys.current.copy = picked?.kind === 'monster' ? () => copyToken(picked.id) : null;
  keys.current.open = imagePicked && !imageOpen ? () => setImageOpen(imagePicked.id) : null;
  keys.current.paste = gm && clip && hover ? () => paste(hover) : null;
  const ghost = gm && dragging && hover ? { pos: snap(hover, dragging.stats.sizeFt), sizeFt: dragging.stats.sizeFt, art: artFor(dragging, monsterArt) } : null;

  /*
   * Who an attack or a single-creature spell can be aimed at now: dry runs, one a creature, so kept until the world, the board or the action
   * changes (the page draws again at every move of the pointer).
   */
  const lk = [world, board, actor, action, castSpell, me_];
  if (!targetLists.current || lk.some((v, i) => v !== targetLists.current!.key[i])) {
    const attackList = action?.kind === 'attack' && actor && world ? attackTargets(world, me_, board, actor, action.attackId) : [];
    const spellList =
      action?.kind === 'cast' && castSpell && actor && world && (castSpell.target.kind === 'creatures' || castSpell.target.kind === 'darts')
        ? Object.values(board.creatures).filter(
            (t) => isAlive(t) && !spellOptions(world, me_, actor, { creature: t }).find((o) => o.label === castSpell.name)?.reason,
          )
        : [];
    const helpList =
      action?.kind === 'help' && actor && world
        ? Object.values(board.creatures).filter((t) => t.id !== actor.id && !dryRun(world, me_, { type: 'help', creatureId: actor.id, targetId: t.id }))
        : [];
    const targetList =
      action?.kind === 'target' && actor && world
        ? Object.values(board.creatures).filter((t) => t.id !== actor.id && !dryRun(world, me_, targetIntent(action, actor.id, t.id)))
        : action?.kind === 'talent' && actor && world
          ? Object.values(board.creatures).filter(
              (t) =>
                !action.targets.includes(t.id) &&
                !dryRun(world, me_, { type: 'talent.use', creatureId: actor.id, talentId: action.talentId, targetIds: [...action.targets, t.id] }),
            )
          : [];
    targetLists.current = { key: lk, attackList, spellList, helpList, targetList };
  }
  const { attackList, spellList, helpList, targetList } = targetLists.current;
  const candidates =
    action?.kind === 'attack'
      ? attackList.map((x) => x.target.id)
      : action?.kind === 'help'
        ? helpList.map((t) => t.id)
        : action?.kind === 'target' || action?.kind === 'talent'
          ? targetList.map((t) => t.id)
          : spellList.map((t) => t.id);

  const menuFor = (): { title: string; subtitle?: string; items: MenuItem[] } | null => {
    if (!menu || !world) return null;
    const who = actor;
    const t = menu.tokenId ? board.creatures[menu.tokenId] : null;
    const run = (intent: SceneIntent) => () => void submit(intent);
    /* A spell picked from the cast menu: aim it, with the creature right-clicked as its first target if it can be one. */
    const castPick = (o: Option) => {
      const i = o.intent as Extract<SceneIntent, { type: 'cast' }> | undefined;
      const sp = i && spell(i.spellId);
      if (!i || !sp) return;
      const a = { kind: 'cast' as const, spellId: sp.id, slot: i.slot ?? 0, targets: [] as string[], ...(i.variant ? { variant: i.variant } : {}) };
      chooseAction(a);
      if (sp.target.kind === 'self' || sp.target.kind === 'foes') return;
      if (t && who && (sp.target.kind === 'creatures' || sp.target.kind === 'darts') && targetOk(who, sp, a.slot, t.id)) void addTarget(a, sp, t.id);
    }; /* The Cast menu holds only what can be cast now; with nothing, it is left out. */
    const pushCast = (items: MenuItem[], who: Creature) => {
      const sub = castMenu(world, me_, who);
      if (sub.length) items.push({ label: 'Cast', sub, pick: castPick });
    };

    /* The GM's roster controls: which encounter it is in, and in or out of the fight. */
    const encounterItems = (t: Creature): MenuItem[] => {
      const encs = world.scene.encounters ?? [];
      const opts: Option[] = encs.map((e) => {
        const inIt = inEncounter(e, t.id, t.kind);
        const intent = { type: inIt ? 'encounter.remove' : 'encounter.add', encounterId: e.id, creatureId: t.id } as SceneIntent;
        const from = t.kind === 'monster' && !inIt ? encs.find((x) => x.monsters.includes(t.id)) : undefined;
        const fight = combat?.encounterId === e.id ? (inIt ? 'takes it out of the fight' : 'brings it into the fight') : '';
        return {
          label: `${inIt ? 'Remove from' : 'Add to'} ${e.name}`,
          note: [from && `moves it from ${from.name}`, fight].filter(Boolean).join('; '),
          reason: dryRun(world, me_, intent),
          intent,
        };
      });
      if (t.kind === 'monster') {
        const intent: SceneIntent = { type: 'encounter.create', monsters: [t.id] };
        opts.push({ label: 'New encounter with it', note: '', reason: dryRun(world, me_, intent), intent });
      }
      const out: MenuItem[] = [];
      if (opts.length) out.push({ label: 'Encounters', sub: opts, pick: (o) => o.intent && submit(o.intent) });
      if (combat) {
        const intent: SceneIntent = { type: t.inCombat ? 'combat.leave' : 'combat.join', creatureId: t.id };
        out.push({ label: t.inCombat ? 'Take out of the fight' : 'Bring into the fight', reason: dryRun(world, me_, intent), run: run(intent) });
      }
      return out;
    };
    /* The GM's token controls: hide, picture, library, remove. */
    const tokenItems = (t: Creature): MenuItem[] => {
      const out: MenuItem[] = [
        { label: t.hidden ? 'Reveal to players' : 'Hide from players', run: run({ type: 'gm.set', targetId: t.id, set: { hidden: !t.hidden } }) },
      ];
      out.push({
        label: t.art ? 'Change picture…' : 'Add picture…',
        note: t.kind === 'character' ? 'the character’s own' : undefined,
        run: () => void (t.kind === 'character' ? setPortrait(t.id, false) : setArt(t.id, false)),
      });
      if (t.kind === 'monster')
        out.push({
          label: 'Picture for all like it…',
          note: `every ${world.scene.monsters[t.id]?.sourceRef ? 'one from the same stat block' : 'one'}`,
          run: () => void setArt(t.id, true),
        });
      if (t.art)
        out.push({
          label: 'Remove picture',
          run: t.kind === 'character' ? () => void setPortrait(t.id, true) : run({ type: 'token.art', tokenId: t.id, art: null }),
        });
      if (t.kind === 'monster') out.push({ label: 'Copy', note: 'Ctrl+C', run: () => copyToken(t.id) });
      out.push({ label: 'Remove from map', run: () => removeToken(t.id) });
      return out;
    };
    const noActor = who ? null : gm ? 'Open a creature first (click it)' : 'You have no character here';
    if (t) {
      const items: MenuItem[] = [];
      const self = who?.id === t.id;
      if (!self) {
        items.push({
          label: 'Attack',
          sub: who ? attackOptions(world, me_, board, who, t) : [],
          reason: noActor ?? (who && !who.attacks.length ? 'No attacks' : null),
          pick: (o) => o.intent && submit(o.intent),
        });
        if (who?.spellcasting?.spells.length) pushCast(items, who);
        const helpIntent: SceneIntent | null = who ? { type: 'help', creatureId: who.id, targetId: t.id } : null;
        const against = who ? isHostile(who, t) : false;
        items.push({
          label: against ? 'Help attack it' : 'Help with a check',
          note: against ? `an ally's next attack on ${t.name} has advantage` : `advantage on ${t.name}'s next check`,
          reason: noActor ?? dryRun(world, me_, helpIntent!),
          run: helpIntent ? run(helpIntent) : undefined,
        });
        /* A mark held in concentration (Hunter's Mark): once its creature drops, it moves here. */
        const conc = who?.concentration;
        if (who && conc && spell(conc.spellId)?.steps.some((st) => st.op === 'apply' && st.mods?.mark) && !conc.targets.some((r) => r.id === t.id)) {
          const markIntent: SceneIntent = { type: 'mark.move', casterId: who.id, targetId: t.id };
          items.push({ label: `Move ${conc.name} here`, note: 'a bonus action', reason: dryRun(world, me_, markIntent), run: run(markIntent) });
        }
        /* A touch held in concentration (Vampiric Touch): made again, an action each turn. */
        if (who && conc && who.effects.some((fx) => fx.id === conc.effectId && fx.mods.touch)) {
          const touchIntent: SceneIntent = { type: 'spell.repeat', casterId: who.id, targetId: t.id };
          items.push({
            label: `${conc.name}: touch it`,
            note: 'an action: melee spell attack',
            reason: dryRun(world, me_, touchIntent),
            run: run(touchIntent),
          });
        }
        /* A spell's weapon on the map (Spiritual Weapon): it flies to the creature and strikes. */
        for (const fx of who?.effects ?? []) {
          const wid = fx.mods.summon;
          if (!wid || wid === t.id || !board.creatures[wid]?.summon) continue;
          const strike = strikeWith(wid, t.id);
          items.push({
            label: `${fx.name}: strike it`,
            note: 'a bonus action: melee spell attack',
            reason: strike ? null : (dryRun(world, me_, { type: 'summon.act', summonId: wid, targetId: t.id }) ?? `${fx.name} cannot reach ${t.name}`),
            run: strike ? run(strike) : undefined,
          });
        }
        const adj = who && moveNextTo(who, t);
        items.push({
          label: 'Move next to it',
          reason: noActor ?? (adj ? null : 'No way there within reach'),
          run: adj ? run({ type: 'move', creatureId: who!.id, path: adj }) : undefined,
        });
      } else if (who?.spellcasting?.spells.length) pushCast(items, who);
      if (mine(t.id) && !self) items.push({ label: gm ? 'Open its sheet' : 'Switch to it', run: () => onToken(t.id) });
      else if (!self) items.push({ label: 'Inspect', run: () => setInspect(t.id) });
      if (mine(t.id)) {
        const lightOpts: Option[] = [null, ...(Object.keys(LIGHTS) as LightKind[]).filter((k) => k !== 'inner-lantern')].map((k) => {
          const intent: SceneIntent = { type: 'token.light', tokenId: t.id, light: k };
          const l = k ? LIGHTS[k] : null;
          return {
            label: l ? l.name : 'No light',
            note: l ? `bright ${l.brightFt} ft, dim ${l.dimFt} ft more${t.light === k ? ' · carried now' : ''}` : t.light ? 'put it out' : 'carries none',
            reason: t.light === k ? (k ? 'Already carried' : 'Carries none') : dryRun(world, me_, intent),
            intent,
          };
        });
        items.push({
          label: 'Light',
          note: t.light ? LIGHTS[t.light].name.toLowerCase() : undefined,
          sub: lightOpts,
          pick: (o) => o.intent && submit(o.intent),
        });
      }
      if (gm) {
        /* Conditions on and off with a click; anything more (a name, a time, a note) through Add effect…. */
        const conds: Option[] = CONDITIONS.map((k) => {
          const on = t.conditions.includes(k);
          const intent: SceneIntent = on
            ? { type: 'condition.remove', creatureId: t.id, condition: k }
            : { type: 'effect.add', creatureId: t.id, conditions: [k] };
          return { label: `${on ? '✓ ' : ''}${k[0]!.toUpperCase()}${k.slice(1)}`, note: on ? 'remove' : '', reason: dryRun(world, me_, intent), intent };
        });
        items.push({ label: 'Conditions', sub: conds, pick: (o) => o.intent && submit(o.intent) });
        items.push({ label: 'Add effect…', run: () => setEffectFor(t.id) });
        items.push(...encounterItems(t), ...tokenItems(t));
      } else if (t.kind === 'character' && mine(t.id))
        items.push({ label: t.art ? 'Change picture…' : 'Add picture…', run: () => void setPortrait(t.id, false) });
      items.push({ label: 'Ping it', run: () => feed.current?.mark(t.pos) });
      const dist = who && !self ? `${distanceFt(who, t)} ft from ${who.name}` : undefined;
      return { title: t.name, subtitle: [gm || !foeHp(t) ? null : hpBand(t).label, dist].filter(Boolean).join(' · ') || undefined, items };
    }
    const plan = who ? planPath(who.id, menu.p) : null;
    const items: MenuItem[] = [
      {
        label: 'Move here',
        note:
          [plan?.warn && 'provokes an opportunity attack', plan?.hazard && `through ${plan.hazard.name.toLowerCase()}`].filter(Boolean).join('; ') || undefined,
        reason: noActor ?? (plan ? null : 'No way there within reach'),
        run: plan ? run({ type: 'move', creatureId: who!.id, path: plan.path }) : undefined,
      },
    ];
    if (who?.spellcasting?.spells.length) pushCast(items, who);
    if (gm && clip) items.push({ label: `Paste ${clip.name}`, note: clip.hidden ? 'hidden · Ctrl+V' : 'Ctrl+V', run: () => paste(menu.p) });
    items.push({ label: 'Ping here', run: () => feed.current?.mark(menu.p) });
    /* A piece here that gives light or is a sign: light or douse it, read it; the GM changes, hides or removes it (and moves it by dragging, from the Map tab). */
    const pc = pieceAt(menu.p);
    if (pc) {
      const what = (pc.name ?? (pc.sign ? 'sign' : 'light')).toLowerCase();
      if (pc.light) {
        const flip: SceneIntent = { type: 'image.lit', id: pc.id, lit: !pc.light.lit };
        items.push({ label: pc.light.lit ? `Douse the ${what}` : `Light the ${what}`, reason: dryRun(world, me_, flip), run: run(flip) });
      }
      if (pc.sign && !gm && pc.sign.more) items.push({ label: `Read “${pc.name}”`, run: () => setLabelOpen({ piece: pc }) });
      if (gm) {
        if (pc.sign) items.push({ label: 'Change the sign…', note: pc.name, run: () => setLabelOpen({ piece: pc }) });
        items.push({
          label: pc.hidden ? `Show the ${what} to players` : `Hide the ${what} from players`,
          run: run({ type: 'image.set', id: pc.id, hidden: !pc.hidden }),
        });
        items.push({ label: `Remove the ${what}`, run: run({ type: 'image.remove', id: pc.id }) });
      }
    }
    /* Any picture here: the GM opens its properties. */
    const under = gm ? imageAt(shownImages, { x: menu.p.x + 0.5, y: menu.p.y + 0.5 }) : null;
    if (under) items.push({ label: 'Picture properties…', note: under.name, run: () => setImageOpen(under.id) });
    /* Ground a spell laid here: the GM keeps it for when the spell ends, or ends the spell. */
    if (gm)
      for (const m of shownImages)
        if (m.source && inArea(board.map, m, menu.p)) {
          items.push({
            label: m.source.kept ? `Let the ${m.source.name} go with its spell` : `Keep the ${m.source.name}`,
            note: m.source.kept ? undefined : 'it stays when the spell ends',
            run: run({ type: 'image.keep', id: m.id, keep: !m.source.kept }),
          });
          items.push({
            label: `Clear the ${m.source.name}`,
            note: m.source.effectId ? 'ends the spell' : undefined,
            run: run({ type: 'image.remove', id: m.id }),
          });
        }
    /* A placed light of old here (one the viewer has seen): light or douse it; the GM moves or removes it. */
    const obj = objectAt(menu.p);
    if (obj) {
      const what = obj.name.toLowerCase();
      const flip: SceneIntent = { type: 'object.set', id: obj.id, lit: !obj.lit };
      items.push({ label: obj.lit ? `Douse the ${what}` : `Light the ${what}`, reason: dryRun(world, me_, flip), run: run(flip) });
      if (gm) {
        items.push({ label: `Move the ${what}…`, note: 'then click where', run: () => setMovingObj(obj.id) });
        items.push({ label: `Remove the ${what}`, run: run({ type: 'object.remove', id: obj.id }) });
      }
    }
    if (gm) {
      const lights: Option[] = PLACED_LIGHTS.map((l) => {
        const intent: SceneIntent = {
          type: 'image.add',
          art: LANTERN_ART,
          x: tokenAt(menu.p.x + 0.5, 2.5, board.map.width),
          y: tokenAt(menu.p.y + 0.5, 2.5, board.map.height),
          w: 2.5,
          h: 2.5,
          look: 'token',
          scenery: true,
          name: l.name,
          light: { brightFt: l.brightFt, dimFt: l.dimFt },
        };
        return {
          label: l.name,
          note: l.brightFt ? `bright ${l.brightFt} ft, dim ${l.dimFt} ft more` : `dim ${l.dimFt} ft`,
          reason: dryRun(world, me_, intent),
          intent,
        };
      });
      items.push({ label: 'Place a light', sub: lights, pick: (o) => o.intent && submit(o.intent) });
    }
    /* Labels and signs: a sign here opens to read; the GM adds one here, or changes, moves or removes the one here. */
    const lb = labelAt(menu.p);
    if (lb && !gm && lb.more) items.push({ label: `Read “${lb.text}”`, run: () => setLabelOpen({ label: lb }) });
    if (gm) {
      if (lb) {
        const what = lb.kind === 'label' ? 'label' : 'sign';
        items.push({ label: `Change the ${what}…`, note: lb.text, run: () => setLabelOpen({ label: lb }) });
        items.push({
          label: lb.hidden ? `Show the ${what} to players` : `Hide the ${what} from players`,
          run: run({ type: 'label.set', id: lb.id, hidden: !lb.hidden }),
        });
        items.push({ label: `Move the ${what}…`, note: 'then click where', run: () => setMovingObj(lb.id) });
        items.push({ label: `Remove the ${what}`, run: run({ type: 'label.remove', id: lb.id }) });
      }
      items.push({ label: 'Add a label…', note: 'a place’s name', run: () => setLabelOpen({ add: 'label', pos: menu.p }) });
      items.push({ label: 'Add a sign…', note: 'a marker to read', run: () => setLabelOpen({ add: 'sign', pos: menu.p }) });
    }
    /* Overgrown ground here: the GM clears it (one held by concentration ends with it, too). */
    if (gm)
      for (const z of board.zones ?? [])
        if (z.kind === 'growth' && z.at && onGround(board.map, z.at, z.radiusFt, menu.p))
          items.push({ label: `Clear the ${z.name}`, run: run({ type: 'zone.clear', id: z.id }) });
    const sh = shapeAt(shapes, { x: menu.p.x + 0.5, y: menu.p.y + 0.5 });
    if (sh)
      items.push({
        label: `Delete ${sh.kind === 'circle' ? 'circle' : 'rectangle'}`,
        note: shapeSize(sh),
        reason: canRemoveShape(sh.id) ? null : 'Only whoever drew it, or the GM',
        run: () => removeShape(sh.id),
      });
    return { title: 'Here', subtitle: who ? `${Math.round(Math.hypot(who.pos.x - menu.p.x, who.pos.y - menu.p.y))} ft from ${who.name}` : undefined, items };
  };

  /** The shortest path to stand beside a creature, if any. */
  function moveNextTo(who: Creature, t: Creature): Cell[] | null {
    const d = (who.sizeFt + t.sizeFt) / 2;
    let best: { path: Cell[]; costFt: number } | null = null;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const p = { x: Math.round(t.pos.x + Math.cos(a) * d), y: Math.round(t.pos.y + Math.sin(a) * d) };
      const f = route(who.id, p);
      if (f && (!best || f.costFt < best.costFt)) best = f;
    }
    return best?.path ?? null;
  }

  const hint = (() => {
    if (placingImage?.tile) return drawHint(placingImage.draw ?? 'rect', isCloudArt(placingImage.art));
    if (placingImage) return 'Click where the picture goes (Esc: stop).';
    if (movingObj?.startsWith('new:')) return `Click where the new ${movingObj.slice(4)} goes (Esc: stop).`;
    if (movingObj?.startsWith('lb')) return `Click where “${(scene?.labels ?? []).find((l) => l.id === movingObj)?.text ?? 'it'}” goes (Esc: leave it).`;
    if (movingObj) return `Click where the ${(scene?.objects ?? []).find((o) => o.id === movingObj)?.name.toLowerCase() ?? 'light'} goes (Esc: leave it).`;
    if (!action) return null;
    if (action.kind === 'move') return `Click where ${actor?.name ?? 'it'} should go (or drag the token).`;
    if (action.kind === 'help')
      return helpList.length
        ? `Help: click an enemy within 5 ft (an ally's next attack on it has advantage) or an ally (advantage on its next check).`
        : 'Help: no one to help now.';
    if (action.kind === 'attack') {
      const a = actor?.attacks.find((x) => x.id === action.attackId);
      const range = a?.kind === 'ranged' && a.rangeFt ? a.rangeFt[1] : (a?.reachFt ?? 5);
      if (actor && followThroughNow(actor))
        return attackList.length
          ? `${a?.name}: Follow-Through (1 ki) — attack someone new?`
          : `${a?.name}: no one new to follow through on within ${range} ft.`;
      /* Picked on the sheet, the attack is settled on the map (a click or right click on the foe), with no list to choose from. */
      return null;
    }
    if (action.kind === 'dryad' && action.swarm)
      return `Call the Swarm: click where ${action.count === 1 ? 'the swarm comes' : action.points.length ? 'the second swarm comes' : 'the first swarm comes'} (within 30 ft).`;
    if (action.kind === 'dryad')
      return `Song of the Dryad: click where ${action.count === 1 ? 'the dryad appears' : action.points.length ? 'the second dryad appears' : 'the first dryad appears'} (within 60 ft).`;
    if (action.kind === 'pet') return `${action.name}: click where it comes (within 30 ft).`;
    if (action.kind === 'link') return `${action.name}: click ${action.from ? 'the second waymark (within 30 ft of the first)' : 'the first waymark'}.`;
    if (action.kind === 'spot') return `${action.name}: click where you land (within ${action.rangeFt} ft).`;
    if (action.kind === 'target' && action.intent === 'guard.set')
      return `${action.name}: click the ally to guard${actor?.guarding ? `, or ${actor.guarding.name} again to stop` : ''}.`;
    if (action.kind === 'talent') {
      const n = action.targets.length;
      if (!n && !targetList.length) return `${action.name}: no creature in reach of it now.`;
      const friend = n >= action.foes;
      const left = friend ? action.foes + action.friends - n : action.foes - n;
      return `${action.name}: click ${left === 1 ? (friend ? 'a friend' : 'a foe') : `up to ${left} ${friend ? 'friends' : 'foes'}`}.`;
    }
    if (action.kind === 'target') return targetList.length ? `${action.name}: click a creature.` : `${action.name}: no creature to pick now.`;
    if (action.kind === 'summon') {
      const w = board.creatures[action.summonId];
      return `${w?.name ?? 'The weapon'}: click a creature to strike (it flies up to ${w?.summon?.moveFt ?? 20} ft to reach it), or a place to move it.`;
    }
    if (action.kind === 'zone') {
      const z = board.zones?.find((x) => x.id === action.zoneId);
      if (!z) return null;
      if (z.kind === 'orb') return `${z.name}: click where it rolls (up to ${z.reachFt} ft; it stops at a creature in the way).`;
      return z.kind === 'beam'
        ? `${z.name}: click where it moves (up to ${z.reachFt} ft).`
        : `${z.name}: click where the bolt falls (within ${z.reachFt} ft of the cloud).`;
    }
    if (!castSpell) return null;
    if (summons(castSpell))
      return action?.kind === 'cast' && action.aim
        ? `${castSpell.name}: ${action.targets.length ? `strikes ${board.creatures[action.targets[0]!]?.name ?? 'it'} as it appears` : 'click a creature beside it to strike as it appears (optional)'}, then Cast.`
        : `${castSpell.name}: click where it appears, then Cast.`;
    if (castSpell.target.kind === 'point') return `${castSpell.name}: click where it goes, then Cast.`;
    if (castSpell.target.kind === 'sphere') return `${castSpell.name}: click where it lands, then Cast.`;
    if (castSpell.target.kind === 'cone') return `${castSpell.name}: click the way it points, then Cast.`;
    if (castSpell.target.kind === 'cube') return `${castSpell.name}: click the way it faces (it turns to any angle), then Cast.`;
    if (castSpell.target.kind === 'square') return `${castSpell.name}: click where its centre goes, then Cast.`;
    if (castSpell.target.kind === 'line') return `${castSpell.name}: click the way it runs, then Cast.`;
    if (!spellList.length) return `${castSpell.name}: nobody in range.`;
    /* Its name; the targets picked so far stand beside it as pips. */
    return castSpell.name;
  })();
  /* Beside the pointer while a spell is aimed: how many targets are still to pick. */
  const follower = (() => {
    /* Cleave: its two creatures, one after the other. */
    const twin = action?.kind === 'attack' && action.effect ? weaponEffect(action.effect) : undefined;
    if (action?.kind === 'attack' && twin?.second)
      return `${twin.name}: ${action.targets?.length ? 'now a creature next to the first' : 'click the first of two creatures side by side'}`;
    if (action?.kind !== 'cast' || !castSpell) return null;
    const t = castSpell.target;
    if (t.kind !== 'darts' && t.kind !== 'creatures') return `${castSpell.name}: ${action.aim ? 'click to move it, or Cast' : 'click to place it'}`;
    const left = targetCount() - action.targets.length;
    if (!left) return `${castSpell.name}: click a target to cast`;
    const word = t.kind !== 'darts' ? 'target' : castSpell.steps.some((st) => st.op === 'attack') ? 'ray' : 'dart';
    return `${castSpell.name}: ${left} ${word}${left === 1 ? '' : 's'} left`;
  })();
  const slotsLeft = (l: number) => (actor?.spellcasting?.slots[l] ?? 0) - (actor?.slotsUsed[l] ?? 0);
  const inspected = inspect ? board.creatures[inspect] : null;
  const memberIndex = (accountId: number) =>
    Math.max(
      0,
      view.members.findIndex((m) => m.accountId === accountId),
    );
  /* Who caused an effect, or whom concentration holds: on this map, else a character known elsewhere. */
  const nameOf = (ref: CreatureRef) =>
    (ref.sceneId === null || ref.sceneId === scene.id ? board.creatures[ref.id]?.name : null) ??
    (ref.sceneId ? null : view.characters[ref.id]?.sheet?.name) ??
    'someone unseen';
  /* A character's hands: which weapons are in them, and whether the off hand strikes too (from its sheet, or the turn bar). */
  const wieldHand = (id: string, hand: Wield) =>
    void session.submit(me.accountId, { characterId: Number(id) }, { type: 'character.inventory', op: 'wield', hand }).then((r) => {
      if (!r.ok) setError(r.message);
    });
  const dualHands = (id: string, on: boolean) =>
    void session.submit(me.accountId, { characterId: Number(id) }, { type: 'character.inventory', op: 'dual', on }).then((r) => {
      if (!r.ok) setError(r.message);
    });
  const sheetFor = actor && (
    <Sheet
      creature={actor}
      clock={scene.clock}
      nameOf={nameOf}
      character={view.characters[actor.id] ?? null}
      canAct={mineC(actor)}
      inCombat={!!combat && actor.inCombat}
      spentLoads={combat?.singleLoaded?.[actor.id] ?? []}
      isTurn={activeId === actor.id}
      engineOff={shownOff}
      typed={(kind) => !gm && ownDice(scene.settings, actor.controller, kind, engineOff)}
      action={action}
      gm={gm}
      editable={gm}
      onAction={chooseAction}
      zones={movableZones(actor.id)}
      creatures={board.creatures}
      submit={submit}
      {...(actor.kind === 'character' && mineC(actor) && view.characters[actor.id]?.live
        ? {
            onHp: () => setHpFor(actor.id),
            onWield: (hand: Wield) => wieldHand(actor.id, hand),
            onOrders: (orders: Partial<Record<ReactionKind, StandingOrder>>) => setOrders(actor.id, orders),
            onDual: (on: boolean) => dualHands(actor.id, on),
            onResource: (resource: ResourceKey, used: number) => {
              void session.submit(me.accountId, { characterId: Number(actor.id) }, { type: 'character.resource', resource, used }).then((r) => {
                if (!r.ok) setError(r.message);
              });
            },
          }
        : {})}
    />
  );
  const hpChar = hpFor ? view.characters[hpFor] : null;
  const hpModal = hpChar?.sheet && hpChar.live && (
    <HpModal
      me={me}
      characterId={Number(hpChar.id)}
      name={hpChar.sheet.name}
      now={{ hp: hpChar.live.hp, tempHp: hpChar.live.tempHp, baseMaxHp: hpChar.sheet.maxHp, maxHpBonus: hpChar.live.maxHpBonus ?? 0 }}
      onClose={() => setHpFor(null)}
      onDone={() => undefined}
    />
  );

  /* A fight on: a red badge with the round in it. */
  const sceneState = combat ? (
    <span className="combat-round" role="img" aria-label={`Combat, round ${combat.round}`} title={`Combat · round ${combat.round}`}>
      {combat.round}
    </span>
  ) : null;
  return (
    <div className={`scene-layout${jolt?.kind === 'shake' ? ' shaking' : ''}`}>
      {mapHelp && (
        <MapHelp
          gm={gm}
          onClose={closeHelp}
          onArea={setHelpArea}
          engineOff={shownOff}
          onEngine={setHelpEngineOff}
          onPanel={(side) => {
            setLeftOpen(side === 'left');
            setRightOpen(side === 'right');
          }}
        />
      )}
      {demo?.demo && demoMyMove && !demoOver && !mapHelp && (
        <DemoHint demo={demo.demo} name={demoActive!.kind === 'character' ? demoActive!.name : null} onHelp={openHelp} />
      )}
      {demo && demoOver && !demoEndShut && (
        <DemoEnd
          info={demo}
          outcome={demoOver}
          onClose={() => setDemoEndShut(true)}
          onExplore={() => {
            setDemoEndShut(true);
            /* The fight is over: out of it, to walk the field freely. The GM ends it; with the bot as the GM, the server has it do so. */
            if (combat) void (gm ? submit({ type: 'combat.end' }) : api('POST', '/demo/explore', {}).catch((e: Error) => setError(e.message)));
          }}
        />
      )}
      {demo && demoOver && demoEndShut && (
        <button className="demo-again" onClick={() => setDemoEndShut(false)}>
          {demoOver === 'won' ? 'The raiders are beaten' : 'The party has fallen'}: what next?
        </button>
      )}
      {hpModal}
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
        <Brand />
        {/* A player's own character, small, while the sheet panel is folded away: the way to its whole sheet without opening the panel. */}
        {!gm &&
          !leftOpen &&
          barChar &&
          (() => {
            const ch = barChar;
            const c = board.creatures[ch.id];
            return (
              <a
                className="bar-portrait"
                href={`#/character/${ch.id}/sheet`}
                target="_blank"
                rel="noreferrer"
                title={`${c?.name ?? 'Your character'}: the whole sheet, in a new tab`}
              >
                <PortraitFx fx={ch.build.details.portraitFx}>
                  <span className="sheet-face">
                    {ch.portrait ? <img src={artUrl(ch.portrait, null, ch.id)} alt="" draggable={false} /> : <b>{initials(c?.name ?? '?')}</b>}
                  </span>
                </PortraitFx>
              </a>
            );
          })()}
        <nav className="crumbs" aria-label="You are here">
          <a href={`#/campaign/${campaignId}`}>{campaignName}</a>
          <i aria-hidden="true">›</i>
        </nav>
        {/* Only the GM switches maps; players are on the one the GM puts them on. */}
        {gm ? (
          <>
            <label className="map-switch" data-help="maps" title={`Map: ${scene.name}. Click for the campaign's other maps.`}>
              <span className="map-switch-face" aria-hidden="true">
                Map ▾
              </span>
              <select
                aria-label="Switch map"
                value={sceneId}
                onChange={(e) => {
                  const v = e.currentTarget.value;
                  location.hash = v === 'all' ? `#/campaign/${campaignId}` : `#/scene/${campaignId}/${v}`;
                }}
              >
                {(maps.some((m) => m.sceneId === sceneId) ? maps : [{ sceneId, name: scene.name, mode: '' }]).map((m) => (
                  <option key={m.sceneId} value={m.sceneId}>
                    {/* The bar no longer names the map: the list marks the one on screen. */}
                    {m.sceneId === sceneId ? '▸ ' : '\u2003'}
                    {m.name}
                    {m.mode === 'combat' ? ' (in combat)' : ''}
                    {m.sceneId === playersAt ? ' · players here' : ''}
                    {m.sceneId === sceneId ? ' · viewing' : ''}
                  </option>
                ))}
                <option value="all">Add or manage maps…</option>
              </select>
            </label>
            {/* The GM can look at (and set up) another map while the players stay where they are; opening and closing the campaign is on its page. */}
            {/* Shown while help is open too, so that it can be told of; inert then if the players are already here. */}
            {playersAt !== null && (playersAt !== sceneId || mapHelp) && (
              <button
                className="players-here"
                data-help="show"
                disabled={playersAt === sceneId}
                title="Players see only the map they are on: move them to this one"
                aria-label="Show this map to the players"
                onClick={() =>
                  void api('POST', `/campaigns/${campaignId}/current`, { sceneId }).then(
                    () => setPlayersAt(sceneId),
                    (err) => setError((err as Error).message),
                  )
                }
              >
                Show
              </button>
            )}
          </>
        ) : (
          <span className="map-name">{scene.name}</span>
        )}
        {sceneState}
        {/* The 3D view, each viewer's own choice (also in the map view panel). */}
        <button
          className="view3d"
          data-help="3d"
          aria-pressed={mapView.on3d}
          title={mapView.on3d ? 'Back to the flat map' : 'Tilt the map back and stand the figures up'}
          onClick={() => changeMapView({ ...mapView, on3d: !mapView.on3d })}
        >
          3D
        </button>
        {gm ? (
          /* The GM's controls, the rules engine in the middle of the bar. */
          <CentreRow
            className="scene-controls"
            label="Scene controls"
            left={
              <>
                <button
                  className="icon"
                  data-help="undo"
                  aria-label="Undo"
                  title={scene.undo.length ? `Undo: ${scene.undo.at(-1)!.label}` : 'Nothing to undo'}
                  disabled={!scene.undo.length}
                  onClick={() => void submit({ type: 'action.undo' })}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
                  </svg>
                </button>
                <button
                  className="icon"
                  data-help="lock"
                  aria-label={scene.locked ? 'Unlock movement' : 'Lock movement'}
                  aria-pressed={scene.locked}
                  title={scene.locked ? 'Movement is locked: players cannot move. Click to unlock.' : 'Lock movement: players cannot move'}
                  onClick={() => void submit({ type: 'scene.lock', locked: !scene.locked, ...(scene.locked ? {} : { stops: walkingPlayers() }) })}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d={scene.locked ? 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4' : 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 7.5-2'} />
                  </svg>
                </button>
                <button
                  className="icon"
                  data-help="pathfinding"
                  aria-label={freeMoves ? 'Turn pathfinding on' : 'Turn pathfinding off'}
                  aria-pressed={freeMoves}
                  title={
                    freeMoves
                      ? 'Pathfinding is off: every token goes straight where it is put, through walls. Click to turn it on.'
                      : "Turn pathfinding off: every token, players' too, goes straight where it is put, through walls and creatures"
                  }
                  onClick={() => void submit({ type: 'scene.pathfinding', on: freeMoves })}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 19c3-1 4-4 6-7s4-6 8-7" strokeDasharray={freeMoves ? undefined : '2 2.5'} />
                    <path d="M4 17.5a1.5 1.5 0 1 0 0.01 0M20 3.5a1.5 1.5 0 1 0 0.01 0" />
                    {freeMoves && <path d="M4 4l16 16" />}
                  </svg>
                </button>
                <button
                  className={freeHand ? 'icon free-hand' : 'icon'}
                  data-help="free-hand"
                  aria-label={freeHand ? 'Follow the rules when moving tokens' : 'Move tokens with a free hand'}
                  aria-pressed={freeHand}
                  title={
                    freeHand
                      ? 'Free hand: you move any token anywhere, any time, outside the rules (turns, speed, walls). Only your moves; players still follow the rules. Click to follow the rules again.'
                      : 'Your moves follow the rules: turns, speed and pathfinding. Click for a free hand: move any token anywhere, any time.'
                  }
                  onClick={toggleFreeHand}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V13M17 9.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.8-2.4L4.3 15a1.5 1.5 0 0 1 2.3-1.9L8 14.5" />
                  </svg>
                </button>
              </>
            }
            centre={
              <button
                className={engineOff ? 'icon engine engine-off' : 'icon engine'}
                data-help="engine"
                aria-label={engineOff ? 'Turn the rules engine on' : 'Turn the rules engine off'}
                aria-pressed={engineOff}
                title={
                  engineOff
                    ? "The rules engine is off: nobody's dice are rolled for them, and nothing is resolved. Moves are free; attacks are dice by hand; spells spend a slot and are drawn; the clock stands still. Click to turn it on."
                    : 'Turn the rules engine off: the server rolls nothing for anyone and resolves nothing. Moves go anywhere, any time; attacks and damage are rolled by hand; spells only spend their slot; you rule on the rest.'
                }
                onClick={() => void submit({ type: 'scene.engine', on: engineOff })}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 3.5h6M12 3.5v3M6 10l2-3.5h8V10h2V8.5h3v8.5h-3v-1.5h-2V19H9l-2-2H6v-2.5H3.5V17h-1V9h1v2.5H6z" />
                  <path d="M12.6 9.8l-2.1 3.1h3l-2.1 3.1" />
                  {engineOff && <path d="M4 4l16 16" />}
                </svg>
              </button>
            }
            right={
              <>
                <button
                  className={fogOn ? 'icon fog-on' : 'icon fog-off'}
                  data-help="fog"
                  aria-label={fogOn ? 'Lift the fog of war' : 'Cover the map with fog of war'}
                  aria-pressed={fogOn}
                  title={
                    fogOn
                      ? 'Fog of war is on: players see only what their party has seen. Click to lift it.'
                      : 'Fog of war is off: players see the whole map. Click to cover it.'
                  }
                  onClick={() => void submit({ type: 'fog.set', on: !fogOn })}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M7 18h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6-1.2A4.5 4.5 0 0 0 7 18z" />
                    {!fogOn && <path d="M4 4l16 16" />}
                  </svg>
                </button>
                <span className="time-menu">
                  <button
                    className="icon"
                    data-help="light"
                    aria-label={`Light: ${light}`}
                    aria-haspopup="menu"
                    aria-expanded={lightMenu}
                    title={`The scene's light: ${light === 'bright' ? 'lit' : light}`}
                    onClick={() => setLightMenu(!lightMenu)}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d={LIGHT_ICON[light]} />
                    </svg>
                  </button>
                  {lightMenu && (
                    <>
                      <span className="menu-backdrop" onClick={() => setLightMenu(false)} />
                      <span className="menu" role="menu">
                        {(
                          [
                            ['bright', 'Lit', 'Everything in sight is seen'],
                            ['dim', 'Dim', 'Seen to 60 ft (darkvision, if farther); lit places from afar'],
                            ['dark', 'Dark', 'Only darkvision sees; lit places show from afar'],
                          ] as const
                        ).map(([level, label, hint]) => (
                          <button
                            key={level}
                            role="menuitemradio"
                            aria-checked={light === level}
                            title={hint}
                            onClick={() => {
                              setLightMenu(false);
                              if (light !== level) void submit({ type: 'scene.light', level });
                            }}
                          >
                            <svg viewBox="0 0 24 24" aria-hidden="true" className="menu-icon">
                              <path d={LIGHT_ICON[level]} />
                            </svg>
                            {label}
                            {light === level ? ' ✓' : ''}
                          </button>
                        ))}
                      </span>
                    </>
                  )}
                </span>
                {/* Engine off, no dice to switch: shown while help is open all the same, so that it can be told of. */}
                {(!engineOff || mapHelp) && <GmRollSwitches settings={scene.settings} submit={submit} />}
                <span className="time-menu">
                  <button
                    className="clock"
                    data-help="time"
                    aria-haspopup="menu"
                    aria-expanded={timeMenu}
                    title={engineOff ? 'The clock stands still while the rules engine is off' : combat ? 'Time passes by rounds in combat' : 'Pass time'}
                    disabled={engineOff}
                    onClick={() => setTimeMenu(!timeMenu)}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2" />
                    </svg>
                    {Math.floor(scene.clock / 60)} min ▾
                  </button>
                  {timeMenu && (
                    <>
                      <span className="menu-backdrop" onClick={() => setTimeMenu(false)} />
                      <span className="menu" role="menu">
                        {(
                          [
                            [60, '+1 minute'],
                            [600, '+10 minutes'],
                            [3600, '+1 hour'],
                          ] as const
                        ).map(([seconds, label]) => (
                          <button
                            key={seconds}
                            role="menuitem"
                            disabled={!!combat}
                            onClick={() => {
                              setTimeMenu(false);
                              void submit({ type: 'time.advance', seconds });
                            }}
                          >
                            {label}
                          </button>
                        ))}
                        {combat && <span className="muted small">Time passes by rounds in combat.</span>}
                      </span>
                    </>
                  )}
                </span>
              </>
            }
          />
        ) : (
          <>
            {/* Help open: the dice, and each of the GM's notes, shown whether or not in play, so that each has its card. */}
            {(!engineOff || mapHelp) && (
              <span className="scene-controls" role="toolbar" aria-label="Your dice">
                <PlayerRollPick settings={scene.settings} userId={String(me.accountId)} submit={submit} engineOff={engineOff} sample={mapHelp} />
              </span>
            )}
            <span className="muted">Clock {Math.floor(scene.clock / 60)} min</span>
            {(scene.locked || mapHelp) && (
              <span className="chip" data-help="p-chip-lock">
                movement locked
              </span>
            )}
            {(engineOff || mapHelp) && (
              <a
                data-help="p-chip-engine"
                className="chip"
                href={helpHref('gm', 'engine')}
                target="_blank"
                rel="noopener"
                title="The GM has the rules engine off: moves go any time and any distance, attacks are dice by hand, and the GM rules on the rest. Click for more."
              >
                engine off
              </a>
            )}
            {(freeMoves || mapHelp) && (
              <a
                data-help="p-chip-walls"
                className="chip"
                href={helpHref('gm', 'pathfinding')}
                target="_blank"
                rel="noopener"
                title="Tokens go straight where they are put, through walls. Click for more."
              >
                pathfinding off
              </a>
            )}
          </>
        )}
        <span className="spacer" />
        {gm && (
          <span className="who-gm" title="You are the GM of this map">
            GM
          </span>
        )}
        <button className="help-link" title="What the map's controls are for" aria-label="Help on the map's controls" onClick={openHelp}>
          ?
        </button>
        <NameMenu me={me} gm={gm} newTab onSignOut={onSignOut} admin={admin} />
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

      <div className={`scene-body ${leftOpen ? 'left-open' : ''} ${rightOpen ? 'right-open' : ''}`}>
        {leftOpen && (
          <aside className="panel left" aria-label="Sheet" data-help="encounters">
            {gm ? (
              <div className="panel-body">
                <div className="tabs" role="tablist">
                  <button role="tab" aria-selected={gmTab === 'encounter'} className={gmTab === 'encounter' ? 'on' : ''} onClick={() => setGmTab('encounter')}>
                    Encounter
                  </button>
                  <button
                    role="tab"
                    aria-selected={gmTab === 'tokens'}
                    className={gmTab === 'tokens' ? 'on' : ''}
                    onClick={() => {
                      setGmTab('tokens');
                      void loadPlayers();
                    }}
                  >
                    Tokens
                  </button>
                  <button role="tab" aria-selected={gmTab === 'sheet'} className={gmTab === 'sheet' ? 'on' : ''} onClick={() => setGmTab('sheet')}>
                    {actor ? actor.name : 'Sheet'}
                  </button>
                </div>
                <div className="panel-scroll">
                  {gmTab === 'tokens' ? (
                    <Tokens
                      hidden={placeHidden}
                      onHidden={setPlaceHidden}
                      onDrag={setDragging}
                      monsterArt={monsterArt}
                      campaignId={campaignId}
                      sceneKey={`${campaignId}.${sceneId}`}
                      /* Who is here comes from the map itself; the campaign says where the rest are. */
                      players={players.map((c) => ({
                        ...c,
                        onScene: scene?.tokens[String(c.characterId)]
                          ? `${campaignId}.${sceneId}`
                          : c.onScene === `${campaignId}.${sceneId}`
                            ? null
                            : c.onScene,
                      }))}
                      mapName={(k) => maps.find((m) => `${campaignId}.${m.sceneId}` === k)?.name ?? 'another map'}
                    />
                  ) : gmTab === 'encounter' ? (
                    <Encounter
                      scene={scene}
                      board={board}
                      activeId={activeId}
                      submit={submit}
                      playedBy={logCtx.who}
                      players={(view?.members ?? []).filter((m) => m.role === 'player').map((m) => ({ id: String(m.accountId), name: m.displayName }))}
                      onOpen={(id) => {
                        setSelected(id);
                        setGmTab('sheet');
                      }}
                    />
                  ) : actor ? (
                    <>{sheetFor}</>
                  ) : (
                    <p className="muted">Click a creature on the map, or pick one in the encounter.</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="panel-body">
                <div className="tabs switcher" role="tablist" aria-label="Your creatures">
                  {own.map((c) => (
                    <button key={c.id} role="tab" aria-selected={selected === c.id} className={selected === c.id ? 'on' : ''} onClick={() => setSelected(c.id)}>
                      {c.name}
                    </button>
                  ))}
                </div>
                <div className="panel-scroll">{actor ? sheetFor : <p className="muted">You have no character on this scene.</p>}</div>
              </div>
            )}
          </aside>
        )}

        <main className="map-area" ref={mapArea}>
          <Board
            map={board.map}
            board={board}
            tool={tool}
            aiming={!!action && action.kind !== 'attack'}
            edgeAt={edgeAt}
            selectedId={selected}
            activeId={activeId}
            inspectId={inspect}
            highlightId={initHover}
            centerOn={centerOn}
            keepInView={gm ? undefined : own.map((c) => c.id)}
            fall={fall}
            gloom={!!scene.gloom && !gm}
            highlights={hudAreas}
            images={shownImages}
            imageSrc={(a: string) => artUrl(a, campaignId)}
            drawArea={
              placingImage?.tile && !placingImage.look
                ? {
                    tile: placingImage.tile,
                    src: artUrl(placingImage.art, campaignId),
                    shape: placingImage.draw ?? 'rect',
                    spreads: placingImage.spreads,
                    cloud: isCloudArt(placingImage.art) ? placingImage.art : undefined,
                    onArea: (r) => (setPlacingImage(null), addPicture(placingImage, { x: 0, y: 0 }, r)),
                  }
                : null
            }
            arrange={
              arranging
                ? {
                    picked: pickedImage,
                    onPick: setPickedImage,
                    onChange: (id, to) => submit({ type: 'image.set', id, ...to }),
                    onOpen: setImageOpen,
                  }
                : null
            }
            labels={shownLabels}
            pickedLabel={gm && hud ? pickedLabel : null}
            editLabels={gm}
            onOpenLabel={(id) => {
              const l = labels.find((x) => x.id === id);
              if (l) setLabelOpen({ label: l });
            }}
            onOpenPiece={(id) => {
              const m = shownImages.find((x) => x.id === id);
              if (m?.sign && (gm || m.sign.more)) setLabelOpen({ piece: m });
            }}
            targets={action?.kind === 'cast' || action?.kind === 'attack' || action?.kind === 'talent' ? (action.targets ?? []) : []}
            candidates={candidates}
            path={preview.path}
            warn={preview.warn}
            hazard={preview.hazard}
            area={menuArea ?? preview.area}
            range={rangeShade}
            dice={rolling}
            walks={walks}
            walksFor={(id) => !freeHand && walks_(id)}
            walkSeen={
              sight && fogView
                ? (cr) => partyMember(cr) || inSight(sight, board.map, { ...cr, pos: { x: Math.round(cr.pos.x), y: Math.round(cr.pos.y) } })
                : undefined
            }
            diceAway={(id) => setRolling((r) => r.filter((x) => x.id !== id))}
            fx={numbersOnStrip ? fx.filter((f) => !onStrip(f)) : fx}
            fog={fog}
            marks={marks.map((m) => ({ ...m, color: MARK_COLORS[memberIndex(m.accountId) % MARK_COLORS.length]! }))}
            exactHp={(c) => gm || !foeHp(c)}
            clock={scene.clock}
            canDrag={(id) => (freeHand || mine(id)) && (!action || action.kind === 'attack')}
            moveLocked={lockedWalking}
            gmLocked={!!scene.locked && !gm}
            planPath={planPath}
            moveRange={moveRange}
            onHover={setHover}
            onPoint={onPoint}
            ghost={ghost}
            background={scene.background && viewMode !== 'terrain' ? artUrl(scene.background, campaignId) : null}
            terrainOpacity={viewMode === 'picture' ? 0 : viewMode === 'terrain' ? 1 : mapView.opacity}
            heights={scene.heights ?? null}
            showHeights={tool === 'height' || viewMode !== 'picture'}
            paintLevel={paintLevel}
            paintFt={paintFt}
            shapes={shapes}
            objects={objects}
            onMoveObject={gm ? (id, to) => void submit({ type: 'object.set', id, pos: to }) : undefined}
            shapeKind={shapeKind}
            shapeColor={shapeColor}
            selectedShape={shapePicked}
            onShape={(sh) => void addShape(sh)}
            onPickShape={setPickedShape}
            onMoveShape={(id, x, y) => void submit({ type: 'shape.move', id, x, y })}
            canEditShape={canRemoveShape}
            showDoors={showDoors(mapView, !!scene.background)}
            onDoor={gm ? (door, open) => void submit({ type: 'scene.door', door, open }) : undefined}
            onPaintHeight={gm ? (from, to) => void submit({ type: 'scene.height', from, to, level: paintLevel }) : undefined}
            onDropToken={gm ? dropToken : undefined}
            onDropPicture={gm ? (at) => void dropPicture(at) : undefined}
            dropType={TOKEN_DRAG}
            artUrl={(a: string, id?: string) => artUrl(a, campaignId, id)}
            onToken={onToken}
            group={group}
            groupable={groupable}
            onGroup={
              combat && !engineOff
                ? undefined
                : (ids) => {
                    setGroup(ids);
                    /* Pictures alone picked out: the token picked before is let go. */
                    if (ids.length && !action && ids.every((id) => !board.creatures[id])) {
                      setInspect(null);
                      if (gm) setSelected(null);
                    }
                  }
            }
            onGroupDrop={dropGroup}
            onGroupTurn={turnGroup}
            onShiftImages={gm && !action ? (ids, dx, dy) => submit({ type: 'images.shift', ids, dx, dy }) : undefined}
            strikeAt={strikeAt}
            onStrike={strike}
            onDrop={(id, path, dragged) => {
              if (freeHand) return submit({ type: 'gm.set', targetId: id, set: { pos: path[path.length - 1] }, reason: 'moved by the GM' });
              if (!dragged) return submit({ type: 'move', creatureId: id, path });
              /* A drag: already where it was dropped here, so no walk of it plays here; the GM's is put there for everyone. */
              ownDrag.current.add(id);
              return submit({ type: 'move', creatureId: id, path, ...(gm ? { instant: true } : {}) }).finally(() => ownDrag.current.delete(id));
            }}
            onCarry={gm && !action ? carryTo : undefined}
            carryPreview={carryPreview ?? carryMiss}
            carries={carries}
            onMark={(p) => feed.current?.mark(p)}
            onMenu={(p, tokenId, at) => {
              /* Right click while aiming cancels the action; otherwise it opens the menu. */
              if (action) return setAction(null);
              setMenu({ ...at, p, tokenId });
            }}
            follower={follower}
            view3d={mapView.on3d ? { tilt: mapView.tilt, yaw: mapView.yaw, raised: mapView.raised, chips: mapView.figures === 'chips' } : null}
            onRaisedLimit={setRaisedLimit}
            onTurn={(yaw) => changeMapView({ ...mapView, yaw: normYaw(yaw) })}
            turn2d={normYaw(Math.round(mapView.yaw / 90) * 90)}
            sceneLight={light}
            noLight={viewMode === 'terrain'}
            lightMarks={gm && (viewMode === 'terrain' || !!movingObj?.startsWith('ob'))}
            chairs={chairs}
            railEnd={
              <MapView
                map={board.map}
                heights={scene.heights ?? null}
                prefs={mapView}
                raisedLimit={raisedLimit}
                hasPicture={!!scene.background}
                gm={gm}
                onPrefs={changeMapView}
                fog={
                  gm
                    ? {
                        on: fogOn,
                        paused: !!scene.fog?.paused,
                        revealed: !!fogShown?.bits.some((w) => w !== 0),
                        light,
                        asPlayers,
                        onFog: (on) => void submit({ type: 'fog.set', on }),
                        onPause: (paused) => void submit({ type: 'fog.pause', paused }),
                        onReset: () => void submit({ type: 'fog.reset' }),
                        onLight: (level) => light !== level && void submit({ type: 'scene.light', level }),
                        onAsPlayers: setAsPlayers,
                      }
                    : undefined
                }
              />
            }
          />

          <div className="toolbar" role="toolbar" aria-label="Map tools">
            {TOOLS.filter((t) => gm || !t.gmOnly).map((t) => (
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

          {/* The height tool's choices: what a drag paints, and making the map flat again. */}
          {gm && tool === 'height' && (
            <div className="height-palette" role="group" aria-label="Height to paint">
              {LEVELS.map((l) => (
                <button
                  key={l.level}
                  className={paintLevel === l.level ? 'on' : ''}
                  aria-pressed={paintLevel === l.level}
                  title={l.note}
                  onClick={() => setPaintLevel(l.level)}
                >
                  <span className={`height-swatch ${l.level}`} aria-hidden="true" />
                  {l.label}
                </button>
              ))}
              <span className="seg height-brush" role="radiogroup" aria-label="Brush">
                {([5, 1] as const).map((ft) => (
                  <button
                    key={ft}
                    role="radio"
                    aria-checked={paintFt === ft}
                    className={paintFt === ft ? 'on' : ''}
                    title={ft === 5 ? 'Paint whole 5 ft squares' : 'Paint foot by foot, for edges off the grid'}
                    onClick={() => setPaintFt(ft)}
                  >
                    {ft} ft
                  </button>
                ))}
              </span>
              <button
                className="link"
                disabled={!scene.heights}
                title="Take every height away"
                onClick={async () => {
                  if (await ask({ title: 'Flat map', body: 'Make the whole map flat again? Every height is taken away.', ok: 'Make it flat', danger: true }))
                    void submit({ type: 'scene.flatten' });
                }}
              >
                Flat map
              </button>
              <span className="muted">{paintFt === 5 ? 'Drag over squares to paint them.' : 'Drag to paint, a foot at a time.'}</span>
            </div>
          )}

          {/* A shape picked while selecting: drag it to move it, or delete it. */}
          {tool === 'inspect' && shapePicked && (
            <div className="height-palette shape-palette" role="group" aria-label="Picked shape">
              <span>Shape, {shapeSize(shapes.find((x) => x.id === shapePicked)!)}</span>
              {canRemoveShape(shapePicked) && (
                <button className="link" title="Delete (Del)" onClick={() => removeShape(shapePicked)}>
                  Delete it
                </button>
              )}
              <span className="muted">{canRemoveShape(shapePicked) ? 'Drag it to move it.' : 'Only whoever drew it, or the GM, can move it.'}</span>
              <button className="link" onClick={() => setPickedShape(null)}>
                Done
              </button>
            </div>
          )}

          {/* The shape tool's choices: what a drag draws, its colour, and taking the picked one away. */}
          {tool === 'shape' && (
            <div className="height-palette shape-palette" role="group" aria-label="Shapes">
              <span className="seg" role="radiogroup" aria-label="Shape">
                {(
                  [
                    ['rect', 'Rectangle', 'Drag corner to corner; hold Shift for a square'],
                    ['circle', 'Circle', 'Drag out from the centre'],
                  ] as const
                ).map(([k, label, note]) => (
                  <button
                    key={k}
                    role="radio"
                    aria-checked={shapeKind === k}
                    className={shapeKind === k ? 'on' : ''}
                    title={note}
                    onClick={() => setShapeKind(k)}
                  >
                    {label}
                  </button>
                ))}
              </span>
              <span className="shape-colors" role="radiogroup" aria-label="Colour">
                {SHAPE_COLORS.map((col) => (
                  <button
                    key={col}
                    role="radio"
                    aria-checked={shapeColor === col}
                    aria-label={col}
                    className={`shape-swatch ${shapeColor === col ? 'on' : ''}`}
                    style={{ background: col }}
                    onClick={() => setShapeColor(col)}
                  />
                ))}
              </span>
              {shapePicked && (
                <button
                  className="link"
                  disabled={!canRemoveShape(shapePicked)}
                  title={canRemoveShape(shapePicked) ? 'Delete (Del)' : 'Only whoever drew it, or the GM'}
                  onClick={() => removeShape(shapePicked)}
                >
                  Delete it
                </button>
              )}
              <span className="muted">
                {shapeKind === 'circle' ? 'Drag from the centre.' : 'Drag corner to corner, Shift for a square.'} Sizes go by 5 ft, Alt by 1 ft. Click one to
                pick it, then drag it to move it.
              </span>
            </div>
          )}

          {/* The timer, for whoever may see it (the server keeps the GM's own from the players). */}
          {jolt?.kind === 'flash' && <div key={jolt.n} className="screen-flash" aria-hidden="true" />}
          {scene.dark && (
            <div className={gm ? 'screen-dark gm' : 'screen-dark'} role="status" aria-label="The screen is dark">
              {gm && (
                <button className="primary" onClick={() => void submit({ type: 'screen.dark', on: false })}>
                  Lift the dark
                </button>
              )}
            </div>
          )}
          {(scene.timer || (scene.pace ?? 100) !== 100) && (
            <div className="map-banners">
              {scene.timer && <TimerBanner timer={scene.timer} onStop={gm ? () => void submit({ type: 'timer.clear' }) : undefined} />}
              {(scene.pace ?? 100) !== 100 && <PaceBanner pace={scene.pace!} onStop={gm ? () => void submit({ type: 'scene.pace', pct: 100 }) : undefined} />}
            </div>
          )}

          {gm && hud && (
            <GmHud
              creatures={Object.values(board.creatures)}
              scene={scene}
              sceneName={scene.name}
              campaignId={campaignId}
              guide={guide}
              onGuide={saveGuide}
              submit={submit}
              onCenter={(id) => {
                setSelected(id);
                setCenterOn((o) => ({ id, n: (o?.n ?? 0) + 1 }));
              }}
              onCenterAt={(pos, radiusFt) => setCenterOn((o) => ({ id: '', n: (o?.n ?? 0) + 1, pos, radiusFt }))}
              showAreas={showAreas}
              setShowAreas={setShowAreas}
              labels={labels}
              onOpenLabel={(l) => setLabelOpen({ label: l })}
              placing={movingObj?.startsWith('new:') ? (movingObj.slice(4) as 'label' | 'sign') : null}
              onPlace={(kind) => setMovingObj((m) => (m === `new:${kind}` ? null : kind && `new:${kind}`))}
              pickedLabel={pickedLabel}
              setPickedLabel={setPickedLabel}
              images={images}
              pickedImage={pickedImage}
              setPickedImage={setPickedImage}
              placingImage={placingImage?.from ?? null}
              placingArea={placingImage?.tile && !placingImage.look ? { draw: placingImage.draw ?? 'rect', spreads: !!placingImage.spreads } : null}
              onPlacingArea={(to) => setPlacingImage((p) => p && { ...p, ...to })}
              onPlaceImage={(p) => {
                if (!p || placingImage?.from === p.art) return setPlacingImage(null);
                setMovingObj(null);
                inCampaign(p.art).then(
                  (art) => setPlacingImage({ ...p, art, from: p.art }),
                  (e) => setError((e as Error).message),
                );
              }}
              onOpenImage={setImageOpen}
              onMapTab={setMapTab}
              pickedArea={pickedArea}
              setPickedArea={setPickedArea}
              onClose={() => setHud(false)}
            />
          )}

          {/* A player's own creature (the one selected, or theirs the start menu shows): what is on it, prone, blessed and the rest, in the map's top left corner. */}
          {!gm &&
            (() => {
              const own = actor && mine(actor.id) ? actor : menuC;
              const entries = own ? [...statusOf(own, scene.clock, own.inCombat).filter((e) => e.kind !== 'concentration'), ...gearStatus(own.traits)] : [];
              return entries.length ? (
                <div className="map-status" aria-label={`${own!.name}: effects`}>
                  <StatusStrip key={own!.id} entries={entries} nameOf={nameOf} canEnd={() => false} onEnd={() => undefined} />
                </div>
              ) : null;
            })()}

          {/* The selected character's spell held by concentration, to drop from the map: only that character's, so a player with several drops the right one. */}
          {!gm && (
            <ConcentrationBar
              items={Object.values(board.creatures)
                .filter((c) => c.id === actor?.id && c.controller === String(me.accountId) && c.concentration)
                .map((c) => ({ who: c.name, entry: statusOf(c, scene.clock, c.inCombat).find((e) => e.kind === 'concentration')! }))}
              onDrop={(effectId) => void submit({ type: 'effect.end', effectId })}
              beside={!leftOpen && !!menuC}
            />
          )}

          {/* The GM HUD's button, in the map's top right corner (over the HUD, so that it closes it too). */}
          {gm && (
            <button
              className={hud ? 'hud-toggle on' : 'hud-toggle'}
              data-help="hud"
              aria-pressed={hud}
              aria-label={hud ? 'Close the GM HUD' : 'Open the GM HUD'}
              title={hud ? 'Close the GM HUD (C)' : 'The GM HUD (C): god effects, info cards, a timer, and the campaign guide for this map'}
              onClick={() => setHud(!hud)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" />
              </svg>
            </button>
          )}

          {/* The log and chat over the map, with the right panel folded away. */}
          {!rightOpen && (
            <FloatChat
              log={log}
              ctx={logCtx}
              gm={gm}
              secretIds={new Set((scene.secretRolls ?? []).map((r) => r.rollId))}
              submit={submit}
              discordChat={!!view.discordChat}
              dumped={foot.dump}
              onSize={fitFoot}
              openLore={(id) => {
                const l = lore.list.find((x) => x.id === id);
                if (l) openLore(l);
              }}
            />
          )}

          {/*
           * The start menu: with the sheet folded away, what the player's selected creature can do, a click away; with
           * none of theirs selected, their own (the one whose turn it is first); the GM's, the selected creature or whoever's
           * turn it is. With the engine off, a dice roller.
           */}
          {!leftOpen && menuC && (
            <StartMenu
              creature={menuC}
              character={view.characters[menuC.id] ?? null}
              inCombat={!!combat && menuC.inCombat}
              isTurn={activeId === menuC.id || mapHelp}
              forceOpen={mapHelp && helpArea === 'quick'}
              action={menuC.id === actor?.id ? action : null}
              onAction={(a) => {
                /* Picked for one not selected: selected now, so its aim and its cast are its own. */
                if (menuC.id !== selected) setSelected(menuC.id);
                chooseAction(a, menuC);
              }}
              submit={submit}
              {...(mine(menuC.id) && view.characters[menuC.id]?.live
                ? { onOrders: (o: Partial<Record<ReactionKind, StandingOrder>>) => setOrders(menuC.id, o) }
                : {})}
              engineOff={shownOff}
              specials={specialActs(menuC, {
                inCombat: !!combat && menuC.inCombat,
                isTurn: activeId === menuC.id || mapHelp,
                turnId: activeId,
                engineOff: shownOff,
                zones: movableZones(menuC.id),
                creatures: board.creatures,
                companions: view.characters[menuC.id]?.sheet?.companions,
              })}
              footer={
                mine(menuC.id) && view.characters[menuC.id]?.sheet?.wield && view.characters[menuC.id]?.live ? (
                  <WieldBar
                    className="start-wield"
                    wield={view.characters[menuC.id]!.sheet!.wield!}
                    items={view.characters[menuC.id]!.sheet!.items}
                    onWield={(hand) => wieldHand(menuC.id, hand)}
                    onDual={(on) => dualHands(menuC.id, on)}
                  />
                ) : null
              }
            />
          )}

          {/*
           * Help open: the turn bar as a sample (inert, the overlay over it), so that each of its buttons can be told of, with
           * the engine as help's switch shows it: the turn in hand, else the GM's selected creature or a player's own.
           */}
          {mapHelp &&
            helpTurn &&
            (() => {
              const noop = () => {};
              return (
                <div className="map-endturn" data-help="turn" style={foot.shift ? { marginLeft: foot.shift } : undefined}>
                  <TurnPips c={helpTurn} onAct={shownOff ? undefined : noop} onHelp={shownOff || helpTurn.singer ? undefined : noop} onStealth={noop} />
                  <button className="primary" disabled>
                    End turn
                  </button>
                </div>
              );
            })()}

          {/* Ends the turn of whoever's turn it is: its player, or the GM for anyone. */}
          {!mapHelp && activeId && board.creatures[activeId] && (gm || mine(activeId)) && (
            <div className="map-endturn" data-help="turn" style={foot.shift ? { marginLeft: foot.shift } : undefined}>
              <TurnPips
                c={board.creatures[activeId]!}
                spentLoads={scene.combat?.singleLoaded?.[activeId] ?? []}
                onAct={engineOff ? undefined : (action, bonus) => void submit({ type: 'action', creatureId: activeId, action, ...(bonus ? { bonus } : {}) })}
                onSurge={engineOff ? undefined : () => void submit({ type: 'action.surge', creatureId: activeId })}
                onFastHands={engineOff ? undefined : () => void submit({ type: 'fast.hands', creatureId: activeId })}
                onStealth={(on) => void submit({ type: 'stealth.set', creatureId: activeId, on })}
                helping={action?.kind === 'help' && selected === activeId}
                inspiring={action?.kind === 'target' && action.intent === 'inspire' && selected === activeId}
                onFont={
                  engineOff
                    ? undefined
                    : (at) => {
                        const r = mapArea.current?.getBoundingClientRect();
                        if (r) setFontMenu(fontMenu ? null : { x: at.left - r.left, y: at.top - r.top, id: activeId });
                      }
                }
                onInspire={
                  engineOff
                    ? undefined
                    : () => {
                        const again = action?.kind === 'target' && action.intent === 'inspire' && selected === activeId;
                        setSelected(activeId);
                        setAction(again ? null : { kind: 'target', intent: 'inspire', name: 'Bardic Inspiration' });
                      }
                }
                onHelp={
                  engineOff || board.creatures[activeId]!.singer
                    ? undefined
                    : () => {
                        const again = action?.kind === 'help' && selected === activeId;
                        setSelected(activeId);
                        setAction(again ? null : { kind: 'help' });
                      }
                }
              />
              <button
                className="primary"
                disabled={!!scene.pending || scene.prompts.length > 0}
                title={scene.pending ? 'Waiting for a reaction' : scene.prompts.length ? 'Waiting for a saving throw' : undefined}
                onClick={() => void submit({ type: 'turn.end', creatureId: activeId })}
              >
                {gm && board.creatures[activeId]!.controller !== String(me.accountId) ? `End ${board.creatures[activeId]!.name}'s turn` : 'End turn'}
              </button>
            </div>
          )}

          {combat && (
            <div className="initiative" ref={initBox}>
              {numbersOnStrip && <StripFloats fx={fx.filter(onStrip)} strip={initStrip} box={initBox} />}
              <div className="init-strip" ref={initStrip} aria-label="Initiative order" onMouseLeave={() => setInitHover(null)}>
                {combat.turnIndex < 0 && <span className="init-tok active unseen">unseen</span>}
                {combat.order.map((id) => {
                  const c = board.creatures[id];
                  /* A dead monster has no more turns: it leaves the order (a dead character stays, in case of a revival). */
                  if (c?.kind === 'monster' && isDead(c) && id !== activeId) return null;
                  const here = id === activeId;
                  if (!c)
                    return fullBoard?.creatures[id] && seenEver.current?.has(id) ? (
                      <span key={id} className={`init-tok hidden-tok ${here ? 'active' : ''}`} data-init={id} title="Out of sight">
                        <span className="face">?</span>
                      </span>
                    ) : null;
                  return (
                    <button
                      key={id}
                      className={`init-tok ${here ? 'active' : ''} ${c.hp <= 0 ? 'down' : ''} ${initHover === id ? 'hover' : ''}`}
                      data-init={id}
                      title={`${c.name} · initiative ${combat.initiative[id]}`}
                      aria-label={c.name}
                      onMouseEnter={() => setInitHover(id)}
                      onClick={() => {
                        /* Never a target pick (an attack or spell picked): the bar shows whose sheet, and where. */
                        pick(id, true);
                        setCenterOn((o) => ({ id, n: (o?.n ?? 0) + 1 }));
                      }}
                      onDoubleClick={() => {
                        /* Double: (selected by its clicks) and closed in on, about 40 ft round it. */
                        setCenterOn((o) => ({ id, n: (o?.n ?? 0) + 1, radiusFt: 40 }));
                      }}
                    >
                      <span className="face" style={{ borderColor: SIDE_COLORS[c.side], background: c.hp <= 0 ? '#555' : SIDE_COLORS[c.side] }}>
                        {c.art ? <img src={artUrl(c.art, campaignId, c.id)} alt="" draggable={false} /> : <b>{initials(c.name)}</b>}
                      </span>
                      <small>{combat.initiative[id]}</small>
                    </button>
                  );
                })}
              </div>
              {activeId && board.creatures[activeId] && <span className="init-name">{board.creatures[activeId]!.name}</span>}
            </div>
          )}

          {inspected && (
            <div className="inspect card" role="status">
              <button className="close" aria-label="Close" onClick={() => setInspect(null)}>
                ×
              </button>
              <b>{inspected.name}</b>
              <div className="muted">
                {gm || !foeHp(inspected) ? `${inspected.hp}/${inspected.maxHp} HP · AC ${inspected.ac}` : hpBand(inspected).label}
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
              {!error && action?.kind === 'talent' && action.targets.length > 0 && (
                <button className="primary" title="With those picked so far" onClick={() => void useTalentOn(action, action.targets)}>
                  Use on {action.targets.length}
                </button>
              )}
              {!error && action?.kind === 'cast' && castSpell && targetCount() > 0 && spellList.length > 0 && (
                <span
                  className="cast-targets"
                  title={`${action.targets.length} of ${targetCount()} picked on the map${castSpell.target.kind === 'darts' ? '; Cast now and the rest go to the last one picked' : ''}`}
                >
                  <small>Targets</small>
                  <span className="cast-pips">
                    {Array.from({ length: targetCount() }, (_, i) => (
                      <i key={i} className={i < action.targets.length ? 'on' : ''} />
                    ))}
                  </span>
                </span>
              )}
              {action?.kind === 'cast' &&
                castSpell &&
                castSpell.level > 0 &&
                !action.ritual &&
                !action.swift &&
                !actor?.spellcasting?.grants?.[castSpell.id]?.free && (
                  <Upcast
                    base={castSpell.level}
                    slot={action.slot}
                    levels={
                      action.rite
                        ? riteSlots(actor!)
                            .filter((l) => l >= castSpell.level)
                            .map((l) => ({ level: l, left: slotsLeft(l), note: `♥${5 * l}` }))
                        : (actor?.spellcasting?.slots ?? []).flatMap((_, l) =>
                            l >= castSpell.level && slotsLeft(l) > 0 ? [{ level: l, left: slotsLeft(l) }] : [],
                          )
                    }
                    onPick={(slot) => setAction({ ...action, slot })}
                  />
                )}
              {action?.kind === 'cast' && actor && castSpell && !engineOff && (
                <MetaChips
                  caster={actor}
                  spell={castSpell}
                  slot={action.slot}
                  pick={{
                    meta: action.meta ?? [],
                    ward: !!action.ward,
                    rite: !!action.rite,
                    glass: !!action.glass,
                    familiar: !!action.familiar,
                    ritual: !!action.ritual,
                    swift: !!action.swift,
                  }}
                  reflection={!!world && !!reflectionOf(world, actor)}
                  familiar={!!world && petsOf(world, actor.id, FAMILIAR).length > 0}
                  onChange={({ meta, ward, rite, glass, familiar, ritual, swift }) => {
                    /* Twinned no more: the second target goes. */
                    const twin = meta.includes('twinned');
                    const keep = twin ? action.targets : action.targets.slice(0, Math.max(1, targetCount() - (action.meta?.includes('twinned') ? 1 : 0)));
                    /* Crimson Rite takes a level the caster has slots of; without it, one with a slot left. */
                    const rites = riteSlots(actor).filter((l) => l >= castSpell.level);
                    const slot =
                      ritual || swift
                        ? castSpell.level
                        : rite
                          ? rites.includes(action.slot)
                            ? action.slot
                            : (rites[0] ?? action.slot)
                          : slotsLeft(action.slot) > 0
                            ? action.slot
                            : castStart(actor, castSpell.level, castSpell.id).slot;
                    setAction({ ...action, meta, ward, rite, glass, familiar, ritual, swift, slot, targets: keep });
                  }}
                />
              )}
              {action?.kind === 'cast' &&
                actor &&
                castSpell &&
                (castSpell.target.kind !== 'self' || metaFor(actor, castSpell, action.slot, !!world && !!reflectionOf(world, actor))) &&
                /* Aimed at creatures with none picked yet: it backs out of the spell instead. */
                (targetCount() > 0 && !action.targets.length ? (
                  <button className="cast-go cancel" onClick={() => setAction(null)}>
                    Cancel
                  </button>
                ) : (
                  <button
                    className={`primary cast-go ${castIntent(action) && (targetCount() === 0 || action.targets.length >= targetCount()) ? 'ready' : ''}`}
                    disabled={!castIntent(action)}
                    title={action.targets.length ? `At ${action.targets.map((t) => board.creatures[t]?.name).join(', ')}` : undefined}
                    onClick={async () => {
                      const intent = castIntent(action);
                      if (intent && (await submit(intent))) setAction(null);
                    }}
                  >
                    Cast
                  </button>
                ))}
              {error ? (
                <button className="link" onClick={() => setError(null)}>
                  dismiss
                </button>
              ) : (
                /* Not beside a Cancel button that says as much already. */
                !(action?.kind === 'cast' && castSpell && castSpell.target.kind !== 'self' && targetCount() > 0 && !action.targets.length) && (
                  <button className="link" onClick={() => setAction(null)}>
                    cancel (Esc or right-click)
                  </button>
                )
              )}
            </div>
          )}

          {menu &&
            (() => {
              const m = menuFor();
              return m ? (
                <ContextMenu
                  x={menu.x}
                  y={menu.y}
                  title={m.title}
                  subtitle={m.subtitle}
                  items={m.items}
                  onClose={() => {
                    setMenu(null);
                    setMenuArea(null);
                  }}
                />
              ) : null;
            })()}

          {fontMenu && board.creatures[fontMenu.id] && (
            <ContextMenu
              x={fontMenu.x}
              y={fontMenu.y}
              title="Font of Magic"
              subtitle={`${sorceryLeft(board.creatures[fontMenu.id]!)} of ${board.creatures[fontMenu.id]!.sorceryMax} sorcery points${combat ? ', for the bonus action' : ''}`}
              items={fontItems(board.creatures[fontMenu.id]!, (i) => void submit(i))}
              onClose={() => setFontMenu(null)}
            />
          )}

          {labelOpen && <LabelModal open={labelOpen} gm={gm} submit={submit} onClose={() => setLabelOpen(null)} map={board.map} />}
          {gm &&
            imageOpen &&
            (() => {
              const m = images.find((x) => x.id === imageOpen);
              return m ? (
                <PictureDialog
                  key={imageOpen}
                  open={{ kind: 'piece', m, src: artUrl(m.art, campaignId), campaignId }}
                  submit={submit}
                  onClose={() => setImageOpen(null)}
                />
              ) : null;
            })()}
          <PromptModal scene={scene} board={board} mine={mine} answers={answersFor} gm={gm} submit={submit} />
          {gm && effectFor && board?.creatures[effectFor] && (
            <EffectModal
              name={board.creatures[effectFor]!.name}
              creatureId={effectFor}
              has={board.creatures[effectFor]!.conditions}
              fighting={!!combat && board.creatures[effectFor]!.inCombat}
              others={Object.values(board.creatures)
                .filter((x) => x.id !== effectFor)
                .map((x) => ({ id: x.id, name: x.name }))
                .sort((a, b) => a.name.localeCompare(b.name))}
              submit={submit}
              onClose={() => setEffectFor(null)}
            />
          )}
        </main>

        {rightOpen && (
          <aside className="panel right" aria-label="Log and dice">
            <RightPanel
              log={log}
              ctx={logCtx}
              gm={gm}
              secretIds={new Set((scene.secretRolls ?? []).map((r) => r.rollId))}
              submit={submit}
              discordChat={view.discordChat}
              loreDot={!gm && lore.list.some((l) => !lore.seen.has(l.id))}
              openLore={(id) => {
                const l = lore.list.find((x) => x.id === id);
                if (l) openLore(l);
              }}
              lore={
                <LoreTab
                  campaignId={campaignId}
                  gm={gm}
                  list={lore.list}
                  seen={lore.seen}
                  players={lorePlayers}
                  onOpen={openLore}
                  onChanged={() => void lore.reload()}
                  onSharedAll={(l) => void submit({ type: 'lore.share', loreId: String(l.id), title: l.title })}
                />
              }
            />
          </aside>
        )}
      </div>
      {reading && <LoreViewer campaignId={campaignId} lore={reading} onClose={() => setReading(null)} />}
    </div>
  );
}

/* The actions with no target, as buttons beside the turn's gems. */
const TURN_ACTS = [
  { id: 'dash', name: 'Dash', title: 'Dash: your movement again this turn', path: 'M4 6l6 6-6 6M12 6l6 6-6 6' },
  {
    id: 'dodge',
    name: 'Dodge',
    title: 'Dodge: attacks on you have disadvantage, and your Dexterity saves advantage, until your next turn',
    path: 'M5 20c6 0 2-16 8-16 3 0 4 3 6 3M16 4l3 3-3 3',
  },
  {
    id: 'disengage',
    name: 'Disengage',
    title: 'Disengage: your movement provokes no opportunity attacks this turn',
    path: 'M19 12H6M10 7l-5 5 5 5M21 5v14',
  },
] as const;

/* Help: the action, then the creature it helps (or the enemy an ally's next attack has advantage on). */
const HELP = {
  id: 'help' as const,
  name: 'Help',
  title: "Help: then click an enemy within 5 ft (an ally's next attack on it has advantage) or an ally (advantage on its next check)",
  path: 'M3 14l4-4 3 2 4-4M14 8h3l4 4-5 5-3-1M3 14l5 5 3-1 2 2',
};

const RELOAD = {
  id: 'reload' as const,
  name: 'Reload',
  title: 'Reload: two bolts into each crossbow again (Crossbow Mechanic)',
  path: 'M4 12h12M4 8h9M4 16h9M15 5l5 7-5 7',
};

/* What the creature whose turn it is has left: gems that dim and tick off as the action, bonus action and reaction are spent. */
/**
 * Damage and healing numbers under the turn order's tiles: each drops out
 * below its creature's tile (clear of the name of whose turn it is) (kept within the strip when the tile is scrolled
 * out of sight), the same numbers and colours as on the map.
 */
function StripFloats({ fx, strip, box }: { fx: Fx[]; strip: RefObject<HTMLDivElement | null>; box: RefObject<HTMLDivElement | null> }) {
  const s = strip.current?.getBoundingClientRect();
  const b = box.current?.getBoundingClientRect();
  if (!s || !b) return null;
  return (
    <>
      {fx.map((f) => {
        if (f.kind !== 'float') return null;
        const tile = strip.current!.querySelector(`[data-init="${CSS.escape(f.creatureId)}"]`)?.getBoundingClientRect();
        if (!tile) return null;
        const x = Math.min(s.right - 12, Math.max(s.left + 12, tile.left + tile.width / 2)) - b.left;
        return (
          <span
            key={f.id}
            className={`strip-float fx-${f.tone}`}
            style={{ left: x, top: s.bottom - b.top + 20 + f.rise, animationDelay: `${f.delay}ms`, animationDuration: `${FLOAT_MS}ms` }}
          >
            {f.text}
            {f.tone === 'crit' && <AtkIcon d={ATK_ICONS.crit} />}
          </span>
        );
      })}
    </>
  );
}

function TurnPips({
  c,
  spentLoads = [],
  onAct,
  helping = false,
  onHelp,
  onSurge,
  onFastHands,
  inspiring = false,
  onInspire,
  onFont,
  onStealth,
}: {
  c: Creature;
  /** Stealth (house rule): on or off, free and any time, with the engine off too. */
  onStealth?(on: boolean): void;
  /** Sorcery points: the sorcerer's gem, clicked, opens Font of Magic's menu by it. */
  onFont?(at: DOMRect): void;
  /** Bardic Inspiration: the bard's dice left, clicked, pick whom to give one (a bonus action). */
  onInspire?(): void;
  inspiring?: boolean;
  /** Action Surge: the spent action pip, clicked, brings the action back. */
  onSurge?(): void;
  onFastHands?(): void;
  /** Crossbow Mechanic: the crossbows that have fired their two bolts this fight. */
  spentLoads?: string[];
  onAct?(action: 'dash' | 'dodge' | 'disengage' | 'reload', bonus?: boolean): void;
  /** Help picked, waiting for the creature it helps. */
  helping?: boolean;
  onHelp?(): void;
}) {
  /* Each action, then its bonus-action twin where a feature allows one (Cunning Action, Control Time). */
  const acts: { id: 'dash' | 'dodge' | 'disengage' | 'reload'; name: string; title: string; path: string; bonus: boolean; spent: boolean }[] =
    TURN_ACTS.flatMap((a) => {
      /* Cunning Action (house rule): a Dash or Disengage that costs nothing, once a turn each. */
      const free = !!c.traits?.cunning && (a.id === 'dash' || a.id === 'disengage');
      const twin = free || (a.id === 'dash' ? c.traits?.bonusDash : a.id === 'disengage' ? c.traits?.bonusDisengage : false);
      const what = a.title.split(': ')[1];
      return [
        { ...a, bonus: false, spent: c.turn.actionUsed },
        ...(twin
          ? [
              free
                ? { ...a, bonus: true, title: `${a.name}, free (Cunning Action): ${what}`, spent: !!(a.id === 'dash' ? c.turn.bonusDashed : c.turn.disengaged) }
                : { ...a, bonus: true, title: `${a.name} as a bonus action: ${what}`, spent: c.turn.bonusUsed },
            ]
          : []),
      ];
    });
  /* Crossbow Mechanic: two bolts into each crossbow again, for the action. */
  if (c.attacks.some((a) => a.doubleLoad))
    acts.push({
      ...RELOAD,
      bonus: false,
      title: spentLoads.length ? RELOAD.title : 'Your crossbows hold two bolts each',
      spent: c.turn.actionUsed || !spentLoads.length,
    });
  const pips: { key: string; glyph: string; label: string; spent: boolean }[] = [
    { key: 'action', glyph: '⚔', label: 'Action', spent: c.turn.actionUsed },
    { key: 'bonus', glyph: '✦', label: 'Bonus action', spent: c.turn.bonusUsed },
    { key: 'reaction', glyph: '⛨', label: 'Reaction', spent: c.turn.reactionUsed },
  ];
  /* Action Surge: offered on the action pip once the action is spent, once a turn, while a use is left. */
  const surge = c.traits?.actionSurge;
  /* Fast Hands: a second bonus action, offered on the bonus pip once it is spent, once a turn. */
  const fastHands = !!onFastHands && !!c.traits?.fastHands && c.turn.bonusUsed && !c.turn.fastHanded;
  const surgeLeft = onSurge && surge && c.turn.actionUsed && !c.turn.surged ? surge.uses - (c.usesSpent?.[surge.featureId] ?? 0) : 0;
  if (c.hasted) pips.push({ key: 'haste', glyph: 'ϟ', label: 'Hasted action', spent: !!c.turn.hasteUsed });
  /* Bardic Inspiration: a resource, its dice left; giving one takes the bonus action. Other bard features draw on them too. */
  const die = c.traits?.inspiration?.die;
  const diceLeft = Math.max(0, (c.inspirationMax ?? 0) - (c.usesSpent?.['bardic-inspiration'] ?? 0));
  const inspireWhy = !diceLeft ? 'none left until a rest' : c.turn.bonusUsed ? 'bonus action used' : null;
  const inspiration = die ? (
    <button
      type="button"
      className={`turn-pip inspire ${inspiring ? 'on' : ''} ${diceLeft ? '' : 'spent'}`}
      disabled={!onInspire || !!inspireWhy}
      title={`Bardic Inspiration: ${diceLeft} ${die} left${inspireWhy ? ` (${inspireWhy})` : '. Click, then a creature within 60 ft, to give one (bonus action)'}`}
      aria-label={`Bardic Inspiration, ${diceLeft} left`}
      aria-pressed={inspiring}
      onClick={onInspire}
    >
      ♪<span className="turn-pip-count">{diceLeft}</span>
    </button>
  ) : null;
  /* Sorcery points: a resource, made into spell slots and back again (Font of Magic); Metamagic draws on them too. */
  const points = c.sorceryMax ? sorceryLeft(c) : null;
  const sorcery =
    points === null ? null : (
      <button
        type="button"
        className={`turn-pip sorcery ${points ? '' : 'spent'}`}
        disabled={!onFont}
        title={`Sorcery points: ${points} of ${c.sorceryMax}. Click for Font of Magic: make a spell slot from points, or a slot into points (bonus action)`}
        aria-label={`Sorcery points, ${points} left`}
        onClick={(e) => onFont?.(e.currentTarget.getBoundingClientRect())}
      >
        ✷<span className="turn-pip-count">{points}</span>
      </button>
    );
  /* Channel Weaver: the Charge its staff holds while it gathers the weave. */
  const charge = c.traits?.weaver && c.concentration?.spellId === WEAVE_GATHER ? weaveCharge(c) : null;
  const staff =
    charge === null ? null : (
      <span
        className="turn-pip weave"
        title={`Staff Charge: ${charge} of ${c.traits!.weaver!.level}. Each turn it gathers more, and a d20 at or under the Charge overflows it; Discharge or Siphon to use it`}
        aria-label={`Staff Charge, ${charge}`}
      >
        ϟ<span className="turn-pip-count">{charge}</span>
      </span>
    );
  /* Channel Divinity, and a paladin's Lay on Hands pool: what is left until a rest. */
  const divinity = c.divinityMax ? c.divinityMax - (c.usesSpent?.['channel-divinity'] ?? 0) : null;
  const channel =
    divinity === null ? null : (
      <span
        className={`turn-pip divinity ${divinity > 0 ? '' : 'spent'}`}
        title={`Channel Divinity: ${divinity} of ${c.divinityMax} left until a short rest`}
        aria-label={`Channel Divinity, ${divinity} left`}
      >
        ☉<span className="turn-pip-count">{divinity}</span>
      </span>
    );
  const pool = c.traits?.layOnHands ? Math.max(0, c.traits.layOnHands.uses - (c.usesSpent?.['lay-on-hands'] ?? 0)) : null;
  const hands =
    pool === null ? null : (
      <span
        className={`turn-pip hands ${pool > 0 ? '' : 'spent'}`}
        title={`Lay on Hands: ${pool} of ${c.traits!.layOnHands!.uses} uses left until a long rest, each healing up to ${c.traits!.layOnHands!.heal}`}
        aria-label={`Lay on Hands, ${pool} left`}
      >
        ✚<span className="turn-pip-count">{pool}</span>
      </span>
    );
  const rages = c.traits?.rage ? c.traits.rage.uses - (c.usesSpent?.rage ?? 0) : null;
  const fury =
    rages === null ? null : (
      <span
        className={`turn-pip rage ${rages > 0 ? '' : 'spent'} ${c.raging !== undefined ? 'raging' : ''}`}
        title={`Rage: ${rages} of ${c.traits!.rage!.uses} left until a long rest${c.raging !== undefined ? ' (raging now)' : ''}`}
        aria-label={`Rage, ${rages} left`}
      >
        ✊<span className="turn-pip-count">{rages}</span>
      </span>
    );
  /* A monk's ki points (a stunning strike or a venom fang readied glows). */
  const kiLeft = c.kiMax ? c.kiMax - (c.usesSpent?.ki ?? 0) : null;
  const stunReady = c.effects.some((fx) => fx.mods.stunningStrike || fx.mods.venomReady);
  const ki =
    kiLeft === null ? null : (
      <span
        className={`turn-pip ki ${kiLeft > 0 ? '' : 'spent'} ${stunReady ? 'stun' : ''}`}
        title={`Ki: ${kiLeft} of ${c.kiMax} left until a short rest${stunReady ? ` (${c.effects.some((fx) => fx.mods.stunningStrike) ? 'Stunning Strike' : 'Venom Fang'} readied)` : ''}${c.turn.flurry ? ` · ${c.turn.flurry} flurry strike${c.turn.flurry === 1 ? '' : 's'} left` : ''}`}
        aria-label={`Ki, ${kiLeft} left`}
      >
        ☯<span className="turn-pip-count">{kiLeft}</span>
      </span>
    );
  /* A Sigil Knight's lit sigils: a gem each, in its element's colour. */
  const sigilGems = c.traits?.sigilKnight
    ? (c.sigils?.length ? c.sigils : [null]).map((g) => (
        <span
          key={g ?? 'none'}
          className={`turn-pip sigil ${g ? `sigil-${g}` : 'spent'}`}
          title={g ? `${SIGIL_NAME[g]} sigil lit` : 'No sigil lit: kindle one (bonus action)'}
          aria-label={g ? `${SIGIL_NAME[g]} sigil lit` : 'No sigil lit'}
        >
          {g ? SIGIL_GLYPH[g] : '◇'}
        </span>
      ))
    : null;
  /* A Fletchwarden's marked shafts: how many are left, and the one on the string. */
  const fw = c.traits?.fletchwarden;
  const shaftsLeft = fw ? fw.uses - (c.usesSpent?.['marked-shafts'] ?? 0) : 0;
  const nockedShots = c.turn.nocked ? c.turn.nocked.shots.map((s) => SHOT_NAME[s]).join(' and ') : '';
  const shaftText = fw
    ? `Marked shafts: ${shaftsLeft} of ${fw.uses} left${c.turn.nocked ? `; nocked: ${c.turn.nocked.fated ? 'the Fated Shaft' : 'a marked shaft'}${nockedShots ? ` (${nockedShots})` : ''}` : ''}`
    : '';
  const shaftGem = fw ? (
    <span className={`turn-pip shaft ${c.turn.nocked ? 'nocked' : shaftsLeft ? '' : 'spent'}`} title={shaftText} aria-label={shaftText}>
      ➶{shaftsLeft}
    </span>
  ) : null;
  /* An inspiration die this creature holds: spent on its own. */
  const held = c.effects.find((fx) => fx.mods.inspired);
  const hidden = c.effects.some((fx) => fx.mods.stealth);
  /* Movement: what is left of this turn's, its whole (speed, again for each Dash) the bar's length. */
  const left = movementBudget(c);
  const whole = c.turn.braced ? 0 : effectiveSpeed(c) * (1 + (c.turn.dashed ? 1 : 0) + (c.turn.hasteDashed ? 1 : 0) + (c.turn.bonusDashed ? 1 : 0));
  const stride = `Movement: ${left} of ${whole} ft left${c.turn.dashed || c.turn.hasteDashed || c.turn.bonusDashed ? ' (dashed)' : ''}`;
  return (
    <span className="turn-pips" aria-label={`${c.name}: what is left this turn`}>
      <span className={`turn-stride ${left ? '' : 'spent'}`} title={stride} aria-label={stride}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7.5 3c1.6 0 2.5 1.7 2.5 4s-.6 4.5-2.5 4.5S5 9.3 5 7s.9-4 2.5-4zM5.6 12.6h3.8l-.3 2.2a1.6 1.6 0 0 1-3.2 0zM16.5 8c1.6 0 2.5 1.7 2.5 4s-.6 4.5-2.5 4.5S14 14.3 14 12s.9-4 2.5-4zM14.6 17.6h3.8l-.3 2.2a1.6 1.6 0 0 1-3.2 0z" />
        </svg>
        <span className="turn-stride-ft">
          <b>{left}</b>
          <small> ft</small>
        </span>
        <span className="turn-stride-bar" aria-hidden="true">
          <span style={{ width: `${whole ? Math.min(100, (100 * left) / whole) : 0}%` }} />
        </span>
      </span>
      {onHelp && (
        <button
          type="button"
          className={`turn-act ${helping ? 'on' : ''} ${c.turn.actionUsed ? 'spent' : ''}`}
          title={HELP.title}
          aria-label={HELP.name}
          aria-pressed={helping}
          onClick={onHelp}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={HELP.path} />
          </svg>
        </button>
      )}
      {onAct &&
        acts.map((a) => (
          <button
            key={`${a.id}${a.bonus ? '-bonus' : ''}`}
            type="button"
            className={`turn-act ${a.bonus ? 'bonus' : ''} ${a.spent ? 'spent' : ''}`}
            title={a.title}
            aria-label={a.bonus ? `${a.name} (${c.traits?.cunning && a.id !== 'dodge' ? 'free' : 'bonus action'})` : a.name}
            onClick={() => onAct(a.id, a.bonus)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={a.path} />
            </svg>
          </button>
        ))}
      {onStealth && usesStealth(c) && (
        <button
          type="button"
          className={`turn-act ${hidden ? 'on' : ''}`}
          title={
            hidden
              ? 'In stealth: the next effect that calls for it uses it (the next attack has advantage and earns Sneak Attack), then it ends. Click to drop it'
              : "Stealth (free): use stealth in the next effect that calls for it: the next attack has advantage and earns Sneak Attack (a Nightshade's substance is saved against with disadvantage). That attack ends it"
          }
          aria-label={hidden ? 'Stealth (on): drop it' : 'Stealth (free)'}
          aria-pressed={hidden}
          onClick={() => onStealth(!hidden)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={STEALTH_ICON} />
          </svg>
        </button>
      )}
      {pips.map((p) =>
        p.key === 'action' && surgeLeft > 0 ? (
          <button
            key={p.key}
            type="button"
            className="turn-pip action spent surge-ready"
            title={`${surge!.name}: take another action${surge!.debt ? ', then half speed until the end of your next turn' : ''} (${surgeLeft} left until a rest)`}
            aria-label={`${surge!.name}: take another action, ${surgeLeft} left`}
            onClick={onSurge}
          >
            {p.glyph}
          </button>
        ) : p.key === 'bonus' && fastHands ? (
          <button
            key={p.key}
            type="button"
            className="turn-pip bonus spent surge-ready"
            title="Fast Hands: take a second bonus action this turn"
            aria-label="Fast Hands: take a second bonus action"
            onClick={onFastHands}
          >
            {p.glyph}
          </button>
        ) : (
          <span
            key={p.key}
            className={`turn-pip ${p.key} ${p.spent ? 'spent' : ''}`}
            title={`${p.label}: ${p.spent ? 'used' : 'ready'}`}
            aria-label={`${p.label} ${p.spent ? 'used' : 'ready'}`}
          >
            {p.glyph}
          </span>
        ),
      )}
      {inspiration}
      {sorcery}
      {staff}
      {channel}
      {hands}
      {fury}
      {ki}
      {sigilGems}
      {shaftGem}
      {held && (
        <span
          className="turn-pip inspired"
          title={`${held.name}: added on its own to a missed attack roll or failed save it can turn round`}
          aria-label={held.name}
        >
          {held.mods.inspired}
        </span>
      )}
    </span>
  );
}

/** Font of Magic's menu: a slot made from sorcery points (1st-5th), or a slot left burned into points. */
function fontItems(c: Creature, send: (i: SceneIntent) => void): MenuItem[] {
  const left = sorceryLeft(c);
  const room = (c.sorceryMax ?? 0) - left;
  const bonus = c.inCombat && c.turn.bonusUsed ? 'bonus action used' : null;
  const slots = c.spellcasting?.slots ?? [];
  /* A Bloodbound pays the points it lacks in hit points. */
  const blood = bloodPoints(c);
  const make = Object.entries(FONT_COST).map(([lv, cost]) => ({
    label: `Make a level ${lv} slot`,
    note: left < cost && left + blood >= cost ? `${cost} points (♥${(cost - left) * BLOOD_PER_POINT})` : `${cost} points`,
    reason: bonus ?? (left + blood < cost ? `needs ${cost} points` : null),
    run: () => send({ type: 'font', creatureId: c.id, make: Number(lv) }),
  }));
  const burn = slots.flatMap((n, lv) => {
    const have = lv > 0 ? n - (c.slotsUsed[lv] ?? 0) : 0;
    return have > 0
      ? [
          {
            label: `Burn a level ${lv} slot (${have} left)`,
            note: `+${Math.min(lv, room)} points`,
            reason: bonus ?? (room <= 0 ? 'sorcery points full' : null),
            run: () => send({ type: 'font', creatureId: c.id, burn: lv }),
          },
        ]
      : [];
  });
  return [...make, ...burn];
}
