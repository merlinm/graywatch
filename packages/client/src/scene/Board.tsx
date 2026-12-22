/*
 * The map: terrain on a canvas, a 5 ft grid, tokens in SVG, zoom and pan.
 * What a left click does depends on the tool (inspect, ping, ruler, pan) or
 * on the action chosen on the sheet; the parent decides, the board reports.
 * The wheel zooms and the middle button pans whatever the tool.
 */

import { Gloom } from './Gloom';
import {
  carrier,
  carryAt,
  carryMs,
  dragImage,
  imageAt,
  ImageHandles,
  ImageLayer,
  isToken,
  TileFill,
  tileStep,
  turnedCell,
  underCover,
  type Carry,
  type ImageHandle,
} from './MapImages';
import {
  statusOf,
  pieceLights,
  doorOpen,
  doorsOf,
  HEIGHT_CODE,
  standing,
  tokenScale,
  drawnFt,
  heightAt,
  heightGrid,
  laddersList,
  RAMP_EW,
  RAMP_NS,
  rampAxis,
  type Board as RulesBoard,
  type Cell,
  type Song,
  type SpellZone,
  type Creature,
  type GridMap,
  groundCells,
  type Height,
  type MapImage,
  type MapLabel,
  type MapShape,
  type MapObject,
  isHostile,
  isAlive,
  facing,
  LIGHTS,
  type LightLevel,
  type Sigil,
} from '@graywatch/engine';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Mark } from '../socket';
import { DiceTray, type Lying, type Shown } from './DiceTray';
import { DoorGlyph } from './DoorIcon';
import {
  CLASH_HIT_MS,
  CONE_REACH_MS,
  CONE_HALF_DEG,
  FIRE_SWEEP_MS,
  fireSweepAt,
  FLOAT_MS,
  JET_REACH_MS,
  HAIL_FALL_MS,
  HAIL_FIRST_MS,
  PRISM_REACH_MS,
  DRAIN_GRASP_MS,
  DRAIN_BACK_MS,
  STRIKE_MS,
  TIDE_MS_PER_FT,
  WHIRL_REACH_MS,
  WAVE_TRAVEL_MS,
  type Fx,
} from './effects';
import { statusIconUrl, statusLine } from '../status';
import { buildRaised, FACE_BUDGET, groundZ, rampZ, runsPath, WALL_CODES, type Face, type Raised, type RaisedLimit } from './raised';
import { ATK_ICONS, AtkIcon } from './Sheet';
import type { Edge } from './targeting';
import { PICTURE_DRAG } from '../pictures/pictures';

/** Screen pixels per foot at zoom 1. */
export const PX = 10;
/** Fog canvas pixels to a foot: up to 4, kept under about 2048 pixels a side, so its blurred edges stay fine. */
function fogScale(w: number, h: number): number {
  return Math.max(1, Math.min(4, Math.floor(2048 / Math.max(w, h, 1))));
}
/*
 * The world falling away: the map's size on screen at t seconds, from s0 at the start. Fast at
 * first and slowing, it is 100 px across at 3.75 s and 20 at 7.5 s, where it stays. A map
 * smaller than 500 px at the start cannot pass both on one such curve: it falls to 20 px
 * at 7.5 s, slowing the same way. The curve is worked out on a 5 s clock (the first pace
 * tried) that runs at two thirds of real time.
 */
export const FALL_S = 7.5;
export function fallSize(s0: number, t: number): number {
  const at = (Math.min(t, FALL_S) * 5) / FALL_S;
  const end = 20;
  if (s0 <= end) return s0;
  if (s0 > 500) {
    /* ln S = ln s0 - a (1 - e^(-t/tau)), through 100 at 2.5 and 20 at 5 on that clock: with u = e^(-2.5/tau), 1 + u = ln(s0/20) / ln(s0/100). */
    const u = Math.log(s0 / end) / Math.log(s0 / 100) - 1;
    if (u > 0.01 && u < 0.99) {
      const tau = -2.5 / Math.log(u);
      const a = Math.log(s0 / 100) / (1 - u);
      return s0 * Math.exp(-a * (1 - Math.exp(-at / tau)));
    }
  }
  const b = Math.log(s0 / end) / (1 - Math.exp(-5 / 2));
  return s0 * Math.exp(-b * (1 - Math.exp(-at / 2)));
}
/** Zoomed out past this, the moving board is not made a layer of its own (see markMoving). */
const FAR_ZOOM = 0.3;
/** The 5 ft grid's lines. */
const GRID_LINE = 'rgba(0,0,0,0.18)';

/** 'height' (GM): drag over squares to paint them at the chosen height. 'map' (GM): edit the map's terrain. */
export type Tool = 'inspect' | 'ping' | 'ruler' | 'pan' | 'height' | 'shape' | 'map';

/** The map editor's tools: what a drag or a click does. */
export type EditKind = 'brush' | 'line' | 'room' | 'fill' | 'door' | 'light' | 'label';

/**
 * What the map editor's tool did on the board: a brush stroke from one foot
 * to the next (reported as the pointer moves), a line or room from one grid
 * corner to another, or a click on a foot.
 */
export type EditOp = { kind: 'stroke'; from: Cell; to: Cell } | { kind: 'line' | 'room'; from: Cell; to: Cell } | { kind: 'click'; at: Cell };

/**
 * Terrain colours, shared with the map legend: one hue each, and walls the
 * only grey. A door is a door, shut or open: the GM opens and shuts it.
 */
export const TERRAIN_COLORS: Record<string, string> = {
  '.': '#f4efe3',
  '#': '#34323a',
  ',': '#cdb071',
  '~': '#6fa3c8',
  '+': '#8a5a2b',
  '/': '#8a5a2b',
  o: '#5f8a74',
  '^': '#c4584a',
  '=': '#cfe6f2',
};
/** A colour '#rrggbb' as its red, green and blue. */
const rgbOf = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
export const SIDE_COLORS = { party: '#2f8a3a', foe: '#c23b3b', neutral: '#7fb3e0' };
/** The sides of raised pieces in the 3D view: walls, doors, obstacles; '' the side of higher ground. */
const SIDE_FILL: Record<string, string> = { '#': '#5a5562', '+': '#7a4f26', o: '#4f7563', '': '#8a7a62' };

/** The GM's height brush: how a painted square previews. The map itself shows heights by their edges. */
export const HEIGHT_COLORS: Record<Height, string> = {
  high: 'rgba(255, 248, 225, 0.3)',
  middle: 'rgba(0, 0, 0, 0)',
  ramp: 'rgba(20, 30, 70, 0.16)',
  low: 'rgba(20, 30, 70, 0.36)',
};

/** Players see a monster's health as the table would tell it, not as a number (and no bar). */
export function hpBand(c: Creature): { label: string } {
  if (c.hp <= 0) return { label: 'fallen' };
  if (c.hp >= c.maxHp) return { label: 'not a scratch on it' };
  if (c.hp * 2 > c.maxHp) return { label: 'wounded, but still full of fight' };
  if (c.hp * 4 > c.maxHp) return { label: 'bleeding badly and slowing' };
  return { label: 'barely on its feet' };
}

export interface BoardProps {
  map: GridMap;
  board: RulesBoard;
  tool: Tool;
  /** An action is waiting for a target: clicks go to it, dragging is off. */
  aiming: boolean;
  /** The edge the action picked would have against this creature (a spell attack, a weapon attack): shown on the cursor. */
  edgeAt?: (id: string) => Edge | null;
  selectedId: string | null;
  activeId: string | null;
  inspectId: string | null;
  /** A token pointed at elsewhere (the initiative strip): ringed on the map. */
  highlightId?: string | null;
  /** Bring a token to the middle of the view: each new `n` moves it once; with `radiusFt`, zoomed to show that far round it. */
  /** inOnly: closes in to radiusFt if the map is further out, never draws back from a closer view. */
  centerOn?: {
    id: string;
    n: number;
    radiusFt?: number;
    inOnly?: boolean;
    /** A place (in feet) rather than a token. */ pos?: { x: number; y: number };
    /** Only if it is off screen now (or at its very edge): a token already in view stays where it is. */
    ifHidden?: boolean;
  } | null;
  /** Tokens that must be on screen when the map is first shown (a player's own): if fitting the map leaves any out, the view fits them instead. */
  keepInView?: string[];
  /** The world falling away (a GM effect): while set, the view draws back from the map until it is a speck; a new value starts it again. */
  fall?: number | null;
  /** Dark and windy (a GM effect): the map dims and leaves blow across it. */
  gloom?: boolean;
  targets: string[];
  /** Creatures the chosen action could be aimed at: ringed. */
  candidates: string[];
  path: Cell[] | null;
  /** Where the previewed move provokes an opportunity attack. */
  warn: Cell | null;
  area: Set<number> | null;
  /** While a spell is aimed: its reach, in feet from the middle of `at`; the map beyond it is greyed out. */
  range?: { at: Cell; ft: number } | null;
  marks: (Mark & { color: string })[];
  /** Projectiles and floating numbers, while they play. */
  fx: Fx[];
  /** Dice thrown onto the map, lying under the spell effects; a click puts a throw away. */
  dice?: Shown[];
  diceAway?: (id: number) => void;
  /** Creatures walking their paths, drawn on the way. */
  walks?: Walk[];
  /** Under fog: whether the viewer sees a creature where it is on its walk (not seen, it is not drawn there). */
  walkSeen?: (cr: Creature) => boolean;
  /** A token that may not be moved now (on its walk in an encounter): a right click shows it cannot go, and does nothing. */
  moveLocked?: (id: string) => boolean;
  /** The GM has locked movement and the viewer is a player: a right click that would move shows a red padlock, and does nothing. */
  gmLocked?: boolean;
  /** Whether a move of this creature now plays as a walk: then a dropped token stays where it stood, to walk from there. */
  walksFor?: (id: string) => boolean;
  /** Objects placed on the map that the viewer may see (lights). */
  objects?: MapObject[];
  /** The GM drags a placed object to a new cell. None: objects stay put. */
  onMoveObject?(id: string, to: Cell): void;
  /** Fog of war and light, a value per 1 ft cell (viewCells: 0 never seen, 1 remembered, 2 bright, 3 dim, 4 dark); tint: the GM's light shading, not the players' black. Null: neither. */
  fog?: { cells: Uint8Array; tint: boolean } | null;
  exactHp(c: Creature): boolean;
  /** The game clock, in seconds: for the time a token's effects have left, in its tooltip. */
  clock?: number;
  canDrag(id: string): boolean;
  /** beside: walk up to that creature instead, as near as it gets. */
  planPath(id: string, to: Cell, beside?: string): MovePlan | null;
  /** While a token is dragged in combat: its feet of movement left, and each map point's walking cost (null: moves go straight). */
  moveRange?(id: string): { budgetFt: number; walk: { costFt: Float64Array; foe: Uint8Array } | null } | null;
  onHover(p: Cell | null): void;
  onPoint(p: Cell): void;
  onToken(id: string): void;
  /** A token dropped at the end of a path; while what it returns is pending, the token shows where it was dropped. */
  /** `dragged`: by a drag (not a right click): it stays where it was dropped, not walked there. A refusal (false) sends it gliding back. */
  onDrop(id: string, path: Cell[], dragged: boolean): unknown;
  /** A token dragged onto a foe: the strike it would make, coming in from `approach` (feet); null: none (the drag goes on as a move). */
  /** shoot: a right click, with a ranged weapon in hand: shot from where it stands, never a step (a drag draws the melee weapon instead). */
  strikeAt?(attackerId: string, targetId: string, approach: Cell, shoot?: boolean): StrikePlan | null;
  /** A strike dropped: move (if it must) and attack. */
  onStrike?(attackerId: string, targetId: string, plan: StrikePlan, dragged: boolean): unknown;
  /** The GM's right click with a piece picked: it goes there, carrying the rest of the group. */
  onCarry?(pieceId: string, to: { x: number; y: number }): unknown;
  /** The GM's picked piece's way to where the pointer is (feet: where its middle goes), drawn with the piece as it would end; no path: a cross. */
  carryPreview?: { pieceId: string; to: { x: number; y: number }; path: { x: number; y: number }[] | null } | null;
  /** Pieces carried now, with their riders: drawn on their way. */
  carries?: Carry[];
  /**
   * Tokens grouped to move together (outside combat): a box dragged over
   * empty ground gathers those the viewer may move; shift-click adds or
   * drops one. Dragging one of the group moves them all, keeping their
   * places. None (onGroup missing): no boxes.
   */
  group?: string[];
  groupable?(id: string): boolean;
  onGroup?(ids: string[]): void;
  /** The group dropped: `lead` (a token or a picture) was dragged to `to`, the whole group by `by` feet; the others keep their places round it. */
  onGroupDrop?(lead: string, to: Cell, by: { dx: number; dy: number }): unknown;
  /** The group turned round a point (feet) by degrees clockwise, with the knob above it. Missing: no knob. */
  onGroupTurn?(cx: number, cy: number, deg: number): unknown;
  /**
   * The GM's hands on pictures besides arranging them: a loose one (not scenery) is dragged where it goes, and a box
   * gathers it with the tokens (while arranging, scenery too). Missing: pictures are let be.
   */
  onShiftImages?(ids: string[], dx: number, dy: number): unknown;
  onMark(p: Cell): void;
  /** The GM placing a token: a see-through one where it would go. */
  ghost: { pos: Cell; sizeFt: number; art: string | null } | null;
  /** The picture's address; a character's own pictures need the creature's id. */
  artUrl(art: string, creatureId?: string): string;
  /** The map's picture (a URL), drawn under the terrain. */
  background: string | null;
  /** How much of the terrain colouring shows over the picture, 0 to 1. */
  terrainOpacity: number;
  /** A token dragged in from the token browser (GM), and the drag data type that marks one. */
  onDropToken?(key: string, p: Cell): void;
  dropType?: string;
  /** A picture dragged from a picker let go over the map, at that point (the picture is droppedPicture()). */
  onDropPicture?(p: Cell): void;
  /** The GM opens or shuts a door by clicking its icon. None: the icons only show. */
  onDoor?(door: string, open: boolean): void;
  /** Draw the door icons (the viewer can hide them over the map's picture). */
  showDoors?: boolean;
  /** The scene's heights by 1 ft cell (SceneState.heights); null: a flat map. */
  heights: string | null;
  /** Show where the heights are (shading and edges). */
  showHeights: boolean;
  /** The height the height tool paints. */
  paintLevel: Height;
  /** The height brush: whole 5 ft squares, or single feet. */
  paintFt: 1 | 5;
  /** The height tool let go: paint from one corner to the other. */
  onPaintHeight?(from: Cell, to: Cell): void;
  /** A line beside the pointer while aiming (targets left to pick); null for none. */
  follower?: string | null;
  /** Shapes drawn on the map (SceneState.shapes), oldest first. */
  shapes: MapShape[];
  /** The GM's places of interest (the GM HUD): outlined on the ground with their names; `picked` stands out. */
  highlights?: { id: string; name: string; x: number; y: number; w: number; h: number; picked?: boolean }[];
  /** Words on the map (labels and signs), as this viewer may see them; `picked`: the one the GM has selected. */
  labels?: MapLabel[];
  pickedLabel?: string | null;
  /** A sign's plate clicked: the page opens it (to read, or for the GM to change). Missing: signs cannot be opened. */
  onOpenLabel?(id: string): void;
  /** A click on a piece that is a sign: open it (to read, or for the GM to change). */
  onOpenPiece?(id: string): void;
  /** The GM: every sign opens, to be changed. */
  editLabels?: boolean;
  /** Pictures placed on the map, as this viewer may see them, in drawing order; `imageSrc` gives each one's address. */
  images?: MapImage[];
  imageSrc?(art: string): string;
  /**
   * The GM arranging pictures: a click on one picks it (a token there wins), dragging it moves it, the picked
   * one's handles size and turn it. Null: pictures are only drawn.
   */
  arrange?: {
    picked: string | null;
    onPick(id: string | null): void;
    onChange(id: string, to: { x: number; y: number; w: number; h: number; rot: number }): unknown;
    /** Opens a picture's properties: a double-click on it, or its ⚙. */
    onOpen?(id: string): void;
  } | null;
  /**
   * A repeating picture the GM has armed: a drag on the map covers an area with it, its edges on the map's squares (its
   * whole feet; Shift: tenths); a click still places it (onPoint). Null: none armed.
   */
  drawArea?: { tile: number; src: string; onArea(r: { x: number; y: number; w: number; h: number }): unknown } | null;
  /** What the shape tool draws: a box (Shift: a square) from corner to corner, or a circle out from its centre. */
  shapeKind: 'rect' | 'circle';
  shapeColor: string;
  /** The shape picked (with the shape tool, or by a click in inspect), outlined. */
  selectedShape: string | null;
  /** The shape tool drew one. */
  onShape?(s: { kind: 'rect' | 'circle'; x: number; y: number; w: number; h: number }): void;
  /** Move a shape (dragging the picked one): its new top left corner. None: shapes stay put. */
  onMoveShape?(id: string, x: number, y: number): void;
  /** May the viewer move (and remove) this shape? */
  canEditShape?(id: string): boolean;
  /** A click picked a shape (the shape tool clicking without drawing, or inspect clicking where no token or object is), or none. */
  onPickShape?(id: string | null): void;
  /** The map editor's tool, its grid (whole 5 ft squares or single feet), and what it did. */
  editKind?: EditKind;
  editFt?: 1 | 5;
  onEdit?(op: EditOp): void;
  /** Right click: what is under the pointer, and where on screen. */
  onMenu(p: Cell, tokenId: string | null, at: { x: number; y: number }): void;
  /**
   * The 3D view: how far the board tilts back and how far it is turned
   * (degrees, clockwise), and whether walls and levels stand up; none: the flat map.
   */
  view3d?: { tilt: number; yaw: number; raised: boolean; chips?: boolean } | null;
  /** Told when the map has too many sides for all of it to stand up in 3D. */
  onRaisedLimit?(limit: RaisedLimit): void;
  /** The viewer turns the board: to this many degrees from north, clockwise (in the flat view, in quarter turns). */
  onTurn?(yaw: number): void;
  /** The chairs round the table (seen zoomed out past the map): each an angle from the middle, down the foot. */
  chairs?: { key: string; angle: number; name: string; mine: boolean }[];
  /** Set at the foot of the map's right-hand rail, under the view's own buttons (the map view panel's button). */
  railEnd?: ReactNode;
  /** The flat map turned (no 3D view): a quarter turn, in degrees from north, clockwise. */
  turn2d?: number;
  /** The scene's light: lights cast shadows in the 3D view where it is not bright. */
  sceneLight?: LightLevel;
  /** No light drawn at all (the terrain view): no dim or dark shading, no glows, no shadows cast; fog of war stays. */
  noLight?: boolean;
  /**
   * The placed lights' marks (a flame in a disc) are shown: while the map is
   * edited. Otherwise a light is only its light: the picture shows the torch.
   */
  lightMarks?: boolean;
}

/** A melee strike by dragging onto a foe: where the striker goes (and by what path; empty: it stays), with what, and whether it has the action for it. */
/** A move previewed: its path, where it provokes, and its cost in feet. */
/**
 * aim: where it leads is not plain: 'unclear', into ground never seen (it goes as far as it can); 'obstructed', walled or taken (as near as it
 * can); 'ledge', up or down a height with no ramp or ladder on the way (as near as it can); 'short', too far for this turn.
 */
export type MovePlan = { path: Cell[]; warn: Cell | null; costFt?: number; aim?: 'unclear' | 'obstructed' | 'ledge' | 'short' };

/** A creature walking its path (cells, from where it stood), from start (ms since the epoch) for duration ms. */
export interface Walk {
  id: number;
  creatureId: string;
  cells: Cell[];
  start: number;
  duration: number;
}

export const walkEnd = (w: Walk): Cell => w.cells[w.cells.length - 1]!;

/* How long a walk takes to get up to its pace, and to come to a stop. */
const WALK_EASE_MS = 250;
/** A dropped token going to where the rules put it instead (a move cut short or refused). */
const GLIDE_MS = 250;

/*
 * How much of a walk is done at a time (0 to 1): a steady pace, gathered over its first WALK_EASE_MS and given up over its last,
 * so a long walk goes no faster in its middle than a short one.
 */
function walkDone(w: Walk, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const r = Math.min(0.5, WALK_EASE_MS / Math.max(1, w.duration));
  const v = 1 / (1 - r);
  return t < r ? (v * t * t) / (2 * r) : t > 1 - r ? 1 - (v * (1 - t) * (1 - t)) / (2 * r) : v * (t - r / 2);
}

/** Where a walk has got to at a time: along its path at a steady pace, easing in and out at its ends. */
export function walkAt(w: Walk, now: number): Cell {
  const t = (now - w.start) / w.duration;
  if (t >= 1) return walkEnd(w);
  if (t <= 0) return w.cells[0]!;
  const legs = w.cells.slice(1).map((p, i) => Math.hypot(p.x - w.cells[i]!.x, p.y - w.cells[i]!.y));
  const total = legs.reduce((a, b) => a + b, 0);
  let d = total * walkDone(w, t);
  for (let i = 0; i < legs.length; i++) {
    if (d <= legs[i]! || i === legs.length - 1) {
      const k = legs[i]! ? Math.min(1, d / legs[i]!) : 1;
      const a = w.cells[i]!;
      const b = w.cells[i + 1]!;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
    d -= legs[i]!;
  }
  return walkEnd(w);
}

/** What is left of a walk at a time: from where it has got to, through the cells still ahead, and how long it had to go. */
export function walkRest(w: Walk, now: number): { cells: Cell[]; ms: number } {
  const ms = Math.max(0, w.start + w.duration - now);
  const at = walkAt(w, now);
  if (!ms) return { cells: [walkEnd(w)], ms: 0 };
  /* The leg it is on: the first whose far end is not yet passed, by distance along the path. */
  const t = (now - w.start) / w.duration;
  const legs = w.cells.slice(1).map((p, i) => Math.hypot(p.x - w.cells[i]!.x, p.y - w.cells[i]!.y));
  let d = legs.reduce((a, b) => a + b, 0) * walkDone(w, t);
  let i = 0;
  while (i < legs.length - 1 && d > legs[i]!) d -= legs[i++]!;
  return { cells: [at, ...w.cells.slice(i + 1)], ms };
}

export interface StrikePlan {
  to: Cell;
  path: Cell[];
  costFt?: number;
  attackId: string;
  attackName: string;
  canAttack: boolean;
  reason: string | null;
  /** Taken in hand first: the readied melee weapons, or none, where a ranged one is held. */
  draw?: 'melee' | 'unarmed';
  /** A shot from where it stands, with the ranged weapon in hand; `refused`: one that can't be made (out of range, out of sight): no strike, and no move either. */
  shot?: boolean;
  refused?: boolean;
  /** A weapon effect the shot is made with (Overdraw). */
  effect?: string;
  /** The attack roll's edge from there: advantage or disadvantage, and why. */
  edge?: Edge | null;
}

/*
 * The 3D view. The whole board (picture, terrain, grid, fog, the SVG of
 * marks and effects) tilts back about its middle in one CSS transform, with
 * no lens: the far side is drawn as large as the near, so north stays up and
 * a foot is a foot across the map. Under that transform the board's box on
 * screen is still a plain rectangle, squashed top to bottom, so a point on
 * screen is found on the board just as on the flat map. The figures stand
 * up off it on cards that face the viewer.
 */
const rad = (deg: number) => (deg * Math.PI) / 180;
/** How fast holding Q or E turns the map, and W A S D pans it (Shift for the fast pan). */
const TURN_DEG_PER_S = 90;
const PAN_PX_PER_S = 600;
const PAN_FAST_PX_PER_S = 1500;
/** The camera: the board turned by `yaw` about its middle (clockwise), tilted back by `tilt`, then zoomed and moved; the board is w × h px. */
interface View {
  tilt: number;
  yaw: number;
  zoom: number;
  offset: { x: number; y: number };
  w: number;
  h: number;
}
/** A point of the board (px), turned and tilted about the board's middle, before zoom and offset: across, down the screen, and towards the eye. */
const turned = (p: { x: number; y: number }, z: number, v: View) => {
  const t = rad(v.tilt);
  const a = rad(v.yaw);
  const u = p.x - v.w / 2;
  const q = p.y - v.h / 2;
  const across = u * Math.cos(a) - q * Math.sin(a);
  const down = u * Math.sin(a) + q * Math.cos(a);
  return { x: across + v.w / 2, y: down * Math.cos(t) - z * Math.sin(t) + v.h / 2, depth: down * Math.sin(t) + z * Math.cos(t) };
};
/** Where a point of the board (px, z px above it) is drawn in the viewport. */
const onScreen = (p: { x: number; y: number }, z: number, v: View) => {
  const r = turned(p, z, v);
  return { x: v.offset.x + v.zoom * r.x, y: v.offset.y + v.zoom * r.y };
};
/** The point of the board (px) at height z under a point of the viewport: the camera undone. */
const onFloor = (s: { x: number; y: number }, z: number, v: View) => {
  const t = rad(v.tilt);
  const a = rad(v.yaw);
  const across = (s.x - v.offset.x) / v.zoom - v.w / 2;
  const down = ((s.y - v.offset.y) / v.zoom - v.h / 2 + z * Math.sin(t)) / Math.cos(t);
  return { x: across * Math.cos(a) + down * Math.sin(a) + v.w / 2, y: -across * Math.sin(a) + down * Math.cos(a) + v.h / 2 };
};

/** The shape under a point (in feet), the topmost (newest) first. */
export function shapeAt(shapes: MapShape[], p: { x: number; y: number }): MapShape | null {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i]!;
    const inside =
      s.kind === 'circle'
        ? Math.hypot(p.x - (s.x + s.w / 2), p.y - (s.y + s.h / 2)) <= s.w / 2
        : p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h;
    if (inside) return s;
  }
  return null;
}

/** A shape's size in words: "15 × 20 ft", "20 ft radius". */
export const shapeSize = (s: { kind: 'rect' | 'circle'; w: number; h: number }) => (s.kind === 'circle' ? `${s.w / 2} ft radius` : `${s.w} × ${s.h} ft`);

const LABEL_SIZE = { s: 26, m: 40, l: 60 } as const;

/**
 * Words on the map: a label, a place's name in large lettering that never
 * gets in the way of a click; or a sign, a marker with a plate that opens
 * it when clicked (`onOpen`). A hidden one, which only the GM sees, is dimmed.
 */
function LabelMark({ l, picked, edit, onOpen }: { l: MapLabel; picked: boolean; edit: boolean; onOpen?: (id: string) => void }) {
  const x = (l.pos.x + 0.5) * PX;
  const y = (l.pos.y + 0.5) * PX;
  const cls = `map-label ${l.kind}${l.hidden ? ' hidden' : ''}${picked ? ' picked' : ''}`;
  if (l.kind === 'label')
    return (
      <g className={cls} pointerEvents="none">
        <text x={x} y={y} fontSize={LABEL_SIZE[l.size ?? 'm']} textAnchor="middle" dominantBaseline="middle">
          {l.text}
        </text>
        {l.hidden && (
          <text x={x} y={y + LABEL_SIZE[l.size ?? 'm'] * 0.75} className="label-note" textAnchor="middle">
            hidden from players
          </text>
        )}
      </g>
    );
  const w = Math.max(60, l.text.length * 8.6 + 22);
  const open = onOpen && (l.more || edit);
  return (
    <g className={cls}>
      <g
        className={open ? 'sign-hit' : undefined}
        pointerEvents={open ? 'visiblePainted' : 'none'}
        onPointerDown={open ? (e) => e.stopPropagation() : undefined}
        onClick={open ? () => onOpen(l.id) : undefined}
      >
        <title>{edit ? `${l.text}: click to change` : `${l.text}: click to read`}</title>
        <ellipse cx={x} cy={y} rx={15} ry={11} className="sign-oval" />
        <path d={`M${x - 1.5} ${y + 7}v-12h-6v-5h15v5h-6v12z`} className="sign-post" />
        <rect x={x + 20} y={y - 13} width={w} height={26} rx={5} className="sign-plate" />
        <text x={x + 31} y={y + 1} dominantBaseline="middle" className="sign-text" pointerEvents="none">
          {l.text}
          {l.more ? ' …' : ''}
        </text>
      </g>
    </g>
  );
}

/** A place of interest the GM marked (the GM HUD): a dashed gold frame with its name. */
function HighlightMark({ h: a }: { h: NonNullable<BoardProps['highlights']>[number] }) {
  const x = a.x * PX;
  const y = a.y * PX;
  const w = a.w * PX;
  const h = a.h * PX;
  return (
    <g className={a.picked ? 'map-highlight picked' : 'map-highlight'} pointerEvents="none">
      <rect x={x} y={y} width={w} height={h} rx={6} />
      <text x={x + 6} y={y + 16}>
        {a.name}
      </text>
    </g>
  );
}

/** A shape on the map: a see-through fill and its outline; the picked one outlined again, dashed. `label`: its size beside it (while drawing). */
function ShapeMark({ shape: s, selected, label }: { shape: MapShape; selected: boolean; label?: boolean }) {
  const common = { fill: s.color, fillOpacity: 0.18, stroke: s.color, strokeWidth: 2.5, pointerEvents: 'none' as const };
  const pick = { fill: 'none', stroke: '#fff', strokeWidth: 2, strokeDasharray: '7 5', pointerEvents: 'none' as const };
  const x = s.x * PX;
  const y = s.y * PX;
  const w = s.w * PX;
  const h = s.h * PX;
  return (
    <g className="map-shape">
      {s.kind === 'circle' ? <circle cx={x + w / 2} cy={y + h / 2} r={w / 2} {...common} /> : <rect x={x} y={y} width={w} height={h} {...common} />}
      {selected &&
        (s.kind === 'circle' ? (
          <circle cx={x + w / 2} cy={y + h / 2} r={w / 2 + 3} {...pick} />
        ) : (
          <rect x={x - 3} y={y - 3} width={w + 6} height={h + 6} {...pick} />
        ))}
      {label && (
        <g pointerEvents="none">
          <rect x={x + w + 6} y={y + h - 22} width={shapeSize(s).length * 7.4 + 12} height={22} rx={4} fill="#111" />
          <text x={x + w + 12} y={y + h - 6} fontSize={13} fontWeight={700} fill="#fff">
            {shapeSize(s)}
          </text>
        </g>
      )}
    </g>
  );
}

/** Dead: died, or a monster at 0 hit points (monsters make no death saves). */
export const isDead = (cr: Pick<Creature, 'kind' | 'hp' | 'death'>): boolean => cr.death.dead || (cr.kind === 'monster' && cr.hp <= 0);

/*
 * A token's drawn (SVG) picture made a bitmap once, at the size it shows: drawn as it is, every token's paths, gradients and
 * blurs were drawn again at every frame any token walked, which on a board of a dozen stalled the GPU for frames at a time.
 * A power of two in pixels, so zooming makes few of them; until it is ready (or if it cannot be made), the picture itself.
 */
const bitmaps = new Map<string, string | null>();
const bitmapWaits = new Map<string, Promise<void>>();
const drawnPicture = (href: string) => /\.svg(\?|#|$)/i.test(href) || href.startsWith('data:image/svg');
function useBitmap(href: string, px: number): string {
  const key = `${px} ${href}`;
  const [, redraw] = useState(0);
  const made = bitmaps.get(key);
  useEffect(() => {
    if (!drawnPicture(href) || bitmaps.has(key)) return;
    let live = true;
    let wait = bitmapWaits.get(key);
    if (!wait) {
      wait = (async () => {
        try {
          const img = new Image();
          img.src = href;
          await img.decode();
          const cv = document.createElement('canvas');
          cv.width = cv.height = px;
          const g = cv.getContext('2d')!;
          /* Cover the square, as the token's own slice does. */
          const w = img.naturalWidth || px;
          const h = img.naturalHeight || px;
          const k = px / Math.min(w, h);
          g.drawImage(img, (px - w * k) / 2, (px - h * k) / 2, w * k, h * k);
          const blob = await new Promise<Blob | null>((res) => cv.toBlob(res));
          bitmaps.set(key, blob ? URL.createObjectURL(blob) : null);
        } catch {
          bitmaps.set(key, null);
        }
        bitmapWaits.delete(key);
      })();
      bitmapWaits.set(key, wait);
    }
    void wait.then(() => live && redraw((n) => n + 1));
    return () => {
      live = false;
    };
  }, [href, key, px]);
  return made ?? href;
}

/** A token's picture, cut to its circle; greyed when it is down. `scale` is screen pixels a board pixel. */
function Art({ href, cx, cy, r, id, down, scale }: { href: string; cx: number; cy: number; r: number; id: string; down: boolean; scale: number }) {
  const clip = `art-${id.replace(/[^\w-]/g, '_')}`;
  const px = Math.min(1024, Math.max(32, 2 ** Math.ceil(Math.log2(Math.max(1, 2 * r * scale)))));
  const shown = useBitmap(href, px);
  return (
    <>
      <clipPath id={clip}>
        <circle cx={cx} cy={cy} r={r} />
      </clipPath>
      <image
        href={shown}
        x={cx - r}
        y={cy - r}
        width={2 * r}
        height={2 * r}
        clipPath={`url(#${clip})`}
        preserveAspectRatio="xMidYMid slice"
        pointerEvents="none"
        style={down ? { filter: 'grayscale(1) brightness(0.6)' } : undefined}
      />
    </>
  );
}

/** Crossed swords: a move that provokes an opportunity attack. */
const cpx = (v: number) => (v + 0.5) * PX;

/** A projectile from one point to another; drawn pointing along +x, then turned and slid along its line by CSS. */
function Shot({ fx }: { fx: Extract<Fx, { kind: 'shot' }> }) {
  const x1 = cpx(fx.from.x);
  const y1 = cpx(fx.from.y);
  const dx = cpx(fx.to.x) - x1;
  const dy = cpx(fx.to.y) - y1;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  /* Drawn at 1.5×, so the slide is in those units. */
  const style = { '--len': `${Math.hypot(dx, dy) / 1.5}px`, animationDuration: `${fx.duration}ms`, animationDelay: `${fx.delay}ms` } as React.CSSProperties;
  /* A ray: drawn out from the caster to the target, a bright core in a glow of its colour, crackling as it fades. */
  if (fx.style === 'beam') {
    const len = Math.hypot(dx, dy);
    const at = { animationDuration: `${fx.duration}ms`, animationDelay: `${fx.delay}ms` } as React.CSSProperties;
    const n = Math.max(2, Math.round(len / 18));
    const kinks = Array.from({ length: n }, (_, k) => `${((k + 1) * len) / (n + 1)},${k % 2 ? 3 : -3}`).join(' ');
    return (
      <g transform={`translate(${x1} ${y1}) rotate(${angle})`} pointerEvents="none" className="fx-beam" style={{ ...at, color: fx.color }}>
        <line x1={0} y1={0} x2={len} y2={0} pathLength={1} className="beam-glow" style={at} />
        <polyline points={`0,0 ${kinks} ${len},0`} pathLength={1} className="beam-crackle" style={at} />
        <line x1={0} y1={0} x2={len} y2={0} pathLength={1} className="beam-core" style={at} />
        <circle cx={0} cy={0} r={6} className="beam-hand" style={at} />
      </g>
    );
  }
  return (
    <g transform={`translate(${x1} ${y1}) rotate(${angle}) scale(1.5)`} pointerEvents="none">
      <g className={`fx-fly fx-${fx.style}`} style={style}>
        {fx.style === 'arrow' && (
          <>
            <line x1={-22} y1={0} x2={-2} y2={0} stroke="#5a3d1e" strokeWidth={2} />
            <path d="M0 0 L-7 -4 L-7 4 Z" fill="#444" />
            <path d="M-22 0 L-27 -4 M-22 0 L-27 4 M-18 0 L-23 -4 M-18 0 L-23 4" stroke="#c23b3b" strokeWidth={1.5} />
          </>
        )}
        {fx.style === 'thrown' && <path d="M2 0 L-6 -4 L-12 0 L-6 4 Z" fill="#8a8f98" stroke="#333" strokeWidth={1} className="fx-spin" />}
        {fx.style === 'bolt' && (
          <>
            <circle r={9} fill="#ff9a1f" opacity={0.35} />
            <path d="M6 0 L-14 -4 L-10 0 L-14 4 Z" fill="#ff7a00" opacity={0.7} />
            <circle r={5} fill="#ffd25e" />
          </>
        )}
        {fx.style === 'holy' && (
          <>
            <line x1={-46} y1={0} x2={0} y2={0} stroke="#fff3b0" strokeWidth={9} strokeLinecap="round" opacity={0.3} />
            <line x1={-34} y1={0} x2={2} y2={0} stroke="#ffe680" strokeWidth={4} strokeLinecap="round" opacity={0.85} />
            <path d="M8 0 L-6 -5 L-3 0 L-6 5 Z" fill="#fffbe6" />
            <circle r={4} fill="#fff" />
          </>
        )}
        {fx.style === 'star' && (
          <>
            <line x1={-40} y1={0} x2={0} y2={0} stroke="#cfe0ff" strokeWidth={6} strokeLinecap="round" opacity={0.3} />
            <line x1={-28} y1={0} x2={0} y2={0} stroke="#ffffff" strokeWidth={2} strokeLinecap="round" opacity={0.9} />
            <path d="M0 -6 L1.6 -1.6 L6 0 L1.6 1.6 L0 6 L-1.6 1.6 L-6 0 L-1.6 -1.6 Z" fill="#fffbe6" />
          </>
        )}
        {fx.style === 'mote' && (
          <g style={{ color: fx.color }}>
            <line x1={-26} y1={0} x2={0} y2={0} stroke="currentColor" strokeWidth={8} strokeLinecap="round" opacity={0.3} />
            <line x1={-16} y1={0} x2={0} y2={0} stroke="currentColor" strokeWidth={4} strokeLinecap="round" opacity={0.7} />
            <circle r={8} fill="currentColor" opacity={0.35} />
            <circle r={4.5} fill="currentColor" />
            <circle r={2} fill="#fff" opacity={0.85} />
          </g>
        )}
        {fx.style === 'dart' && (
          <>
            <line x1={-16} y1={0} x2={2} y2={0} stroke="#b48cff" strokeWidth={5} strokeLinecap="round" opacity={0.4} />
            <line x1={-12} y1={0} x2={2} y2={0} stroke="#f3e9ff" strokeWidth={2} strokeLinecap="round" />
          </>
        )}
      </g>
    </g>
  );
}

/** A small seeded random source, so a bolt keeps its shape while it is on screen. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A jagged path from (x1, y1) to (x2, y2) in pixels, kinks every `step` px, each up to `amp` px off the straight line. */
function jagged(rand: () => number, x1: number, y1: number, x2: number, y2: number, step: number, amp: number): [number, number][] {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const n = Math.max(2, Math.round(len / step));
  const [nx, ny] = [-(y2 - y1) / len, (x2 - x1) / len];
  const pts: [number, number][] = [[x1, y1]];
  for (let i = 1; i < n; i++) {
    const f = i / n;
    const off = (rand() * 2 - 1) * amp;
    pts.push([x1 + (x2 - x1) * f + nx * off, y1 + (y2 - y1) * f + ny * off]);
  }
  pts.push([x2, y2]);
  return pts;
}
const pathOf = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

/**
 * Lightning down a line: it strikes from the caster to the far end, then
 * crackles, jumping between three shapes with forks spitting off, while the
 * map flashes white and the struck creatures spark.
 */
/**
 * A rainbow beam (Prism Ray): it snaps from the caster to the target, a
 * white-hot core inside bands of colour that shimmer along it, then thins
 * and fades; on a hit the target bursts with sparks of every colour.
 */
function PrismBeam({ fx }: { fx: Extract<Fx, { kind: 'prism' }> }) {
  const [x0, y0, x1, y1] = [cpx(fx.from.x), cpx(fx.from.y), cpx(fx.to.x), cpx(fx.to.y)];
  const L = Math.max(1, Math.hypot(x1 - x0, y1 - y0));
  const deg = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
  const sparks = useMemo(() => {
    const rand = seeded(fx.seed);
    return Array.from({ length: 16 }, (_, k) => {
      const a = rand() * Math.PI * 2;
      const d = (1.5 + rand() * 2.5) * PX;
      return { ex: Math.cos(a) * d, ey: Math.sin(a) * d, hue: Math.round((k * 360) / 16), r: 1.2 + rand() * 1.6 };
    });
  }, [fx.seed]);
  const grad = `prism-grad-${fx.id}`;
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  return (
    <g pointerEvents="none" className="fx-prism">
      <defs>
        <linearGradient id={grad} gradientUnits="userSpaceOnUse" x1={0} y1={-7} x2={0} y2={7}>
          <stop offset="0" stopColor="#ff3b3b" />
          <stop offset="0.17" stopColor="#ff9a1f" />
          <stop offset="0.33" stopColor="#ffe83a" />
          <stop offset="0.5" stopColor="#4fe36a" />
          <stop offset="0.67" stopColor="#3aa8ff" />
          <stop offset="0.83" stopColor="#5b5bff" />
          <stop offset="1" stopColor="#c04bff" />
        </linearGradient>
      </defs>
      <g transform={`translate(${x0} ${y0}) rotate(${deg})`}>
        <g className="prism-beam" style={at(0, fx.duration)}>
          <rect x={0} y={-11} width={L} height={22} rx={11} fill={`url(#${grad})`} className="prism-glow" />
          <rect x={0} y={-7} width={L} height={14} rx={7} fill={`url(#${grad})`} className="prism-band" />
          <rect x={0} y={-2} width={L} height={4} rx={2} className="prism-core" />
        </g>
        <circle r={8} className="prism-muzzle" style={at(0, 500)} />
      </g>
      {fx.hit && (
        <g transform={`translate(${x1} ${y1})`}>
          <circle r={2.4 * PX} className="prism-flash" style={at(PRISM_REACH_MS)} />
          {sparks.map((s, i) => (
            <circle
              key={i}
              r={s.r}
              fill={`hsl(${s.hue} 100% 65%)`}
              className="prism-spark"
              style={{ '--ex': `${s.ex}px`, '--ey': `${s.ey}px`, ...at(PRISM_REACH_MS) } as React.CSSProperties}
            />
          ))}
        </g>
      )}
    </g>
  );
}

/** A hunter's mark settling on a creature: four sights close in from wide, turn, lock on, then fade to the mark. */
/** Misty Step: a swirl of silver mist; leaving, it bursts out and thins; arriving, it gathers in and parts. */
function MistFx({ fx }: { fx: Extract<Fx, { kind: 'mist' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const r = (fx.sizeFt / 2) * PX;
  const puffs = useMemo(() => {
    const rand = seeded(fx.seed);
    return Array.from({ length: 11 }, (_, k) => {
      const a = (k / 11) * Math.PI * 2 + rand() * 0.5;
      const d = r * (0.9 + rand() * 0.9);
      return { ex: Math.cos(a) * d, ey: Math.sin(a) * d, s: r * (0.35 + rand() * 0.3), lag: Math.round(rand() * 160) };
    });
  }, [fx.seed, r]);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  return (
    <g pointerEvents="none" className={`fx-mist ${fx.arrive ? 'mist-in' : 'mist-out'}`} transform={`translate(${x} ${y})`}>
      <circle r={r * 1.1} className="mist-core" style={at(0, fx.duration * 0.7)} />
      {puffs.map((p, i) => (
        <circle
          key={i}
          r={p.s}
          className="mist-puff"
          style={{ '--ex': `${p.ex.toFixed(1)}px`, '--ey': `${p.ey.toFixed(1)}px`, ...at(p.lag, fx.duration - p.lag) } as React.CSSProperties}
        />
      ))}
      <circle r={r * 1.4} className="mist-ring" style={at(0, fx.duration * 0.6)} />
    </g>
  );
}

/** Vampiric Touch: a dark hand closes on the creature touched; on a hit, red motes of its life drift back to the caster. */
function DrainFx({ fx }: { fx: Extract<Fx, { kind: 'drain' }> }) {
  const [x0, y0, x1, y1] = [cpx(fx.from.x), cpx(fx.from.y), cpx(fx.to.x), cpx(fx.to.y)];
  const r = (fx.sizeFt / 2) * PX;
  const motes = useMemo(() => {
    const rand = seeded(fx.seed);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const L = Math.max(1, Math.hypot(dx, dy));
    return Array.from({ length: 14 }, () => {
      /* Each mote bows out to one side on the way, so the stream twists. */
      const bow = (rand() - 0.5) * Math.min(60, L * 0.6);
      return {
        sx: (rand() - 0.5) * r,
        sy: (rand() - 0.5) * r,
        mx: dx / 2 + (-dy / L) * bow,
        my: dy / 2 + (dx / L) * bow,
        ex: dx,
        ey: dy,
        lag: Math.round(DRAIN_GRASP_MS + rand() * 380),
        s: 1.6 + rand() * 2,
      };
    });
  }, [fx.seed, x0, y0, x1, y1, r]);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  return (
    <g pointerEvents="none" className="fx-drain">
      <g transform={`translate(${x0} ${y0})`}>
        <circle r={r + 6} className={fx.hit ? 'drain-grasp' : 'drain-grasp drain-miss'} style={at(0, 900)} />
        {[0, 72, 144, 216, 288].map((a) => (
          <path key={a} d={`M0 ${-(r + 10)} Q ${r * 0.35} ${-r * 0.5} 0 ${-r * 0.15}`} transform={`rotate(${a})`} className="drain-finger" style={at(0, 900)} />
        ))}
        {fx.hit &&
          motes.map((m, i) => (
            <circle
              key={i}
              cx={m.sx}
              cy={m.sy}
              r={m.s}
              className="drain-mote"
              style={{ '--mx': `${m.mx}px`, '--my': `${m.my}px`, '--ex': `${m.ex}px`, '--ey': `${m.ey}px`, ...at(m.lag, 700) } as React.CSSProperties}
            />
          ))}
      </g>
      {fx.hit && <circle cx={x1} cy={y1} r={(fx.sizeFt / 2) * PX} className="drain-bloom" style={at(DRAIN_BACK_MS - 120, 700)} />}
    </g>
  );
}

/** Branding Smite lands: a flash, rays of radiance and a ring spreading from the creature hit. */
function BrandFx({ fx }: { fx: Extract<Fx, { kind: 'brand' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const r = (fx.sizeFt / 2) * PX;
  const style = { animationDelay: `${fx.delay}ms`, animationDuration: `${fx.duration}ms` };
  return (
    <g pointerEvents="none" className="fx-brand" transform={`translate(${x} ${y})`}>
      <circle r={r + 4} className="brand-flash" style={style} />
      <g className="brand-rays" style={style}>
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} d={`M${r * 0.6} 0 L${r * 2.4 + (i % 2 ? 0 : 10)} 0`} transform={`rotate(${i * 30 + 15})`} className="brand-ray" />
        ))}
      </g>
      <circle r={r + 2} className="brand-ring" style={style} />
    </g>
  );
}

/** A spell landing on a creature: a column of light out of the sky (radiant), or a splash in the colour of its damage. */
function StrikeFx({ fx }: { fx: Extract<Fx, { kind: 'strike' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const r = (fx.sizeFt / 2) * PX;
  const style = { animationDelay: `${fx.delay}ms`, animationDuration: `${fx.duration}ms`, color: fx.color };
  return (
    <g pointerEvents="none" className="fx-strike" transform={`translate(${x} ${y})`} style={{ color: fx.color }}>
      {fx.pillar && <rect x={-r * 0.55} y={-r * 6} width={r * 1.1} height={r * 6.4} rx={r * 0.5} className="strike-pillar" style={style} />}
      <circle r={r} className="strike-flash" style={style} />
      <g className="strike-sparks" style={style}>
        {Array.from({ length: 8 }, (_, i) => (
          <circle key={i} cx={r * 1.3} cy={0} r={2.5} transform={`rotate(${i * 45 + 20})`} className="strike-spark" />
        ))}
      </g>
      <circle r={r + 2} className="strike-ring" style={style} />
    </g>
  );
}

/** An area flaring and fading: a sphere's circle, or the square a cube, square or cone fills. */
function BurstFx({ fx }: { fx: Extract<Fx, { kind: 'burst' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const R = fx.radiusFt * PX;
  const style = { animationDelay: `${fx.delay}ms`, animationDuration: `${fx.duration}ms` };
  return (
    <g pointerEvents="none" className="fx-burst" transform={`translate(${x} ${y})`} style={{ color: fx.color }}>
      {fx.square ? (
        <>
          <rect x={-R} y={-R} width={2 * R} height={2 * R} rx={6} className="burst-fill" style={style} />
          <rect x={-R} y={-R} width={2 * R} height={2 * R} rx={6} className="burst-edge" style={style} />
        </>
      ) : (
        <>
          <circle r={R} className="burst-fill" style={style} />
          <circle r={R} className="burst-edge" style={style} />
        </>
      )}
    </g>
  );
}

/**
 * Thunderwave: a clap at the caster's hand, then fronts of force rolling out
 * through the square it fills (and no further), the air in it shuddering,
 * and the square's edge flashing as the last front reaches it.
 */
function WaveFx({ fx }: { fx: Extract<Fx, { kind: 'wave' }> }) {
  const clip = `wave-clip-${fx.id}`;
  const near = fx.nearFt * PX;
  const side = fx.sideFt * PX;
  /* The far corners: the fronts are circles round the caster, so they must grow that far to fill it. */
  const R = Math.hypot(near + side, side / 2);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  const grow = (ms: number) => ({ '--r0': `${near / R}`, ...at(ms, WAVE_TRAVEL_MS + 160) }) as React.CSSProperties;
  return (
    <g pointerEvents="none" className="fx-wave" style={{ color: fx.color }} transform={`translate(${cpx(fx.from.x)} ${cpx(fx.from.y)}) rotate(${fx.deg})`}>
      <defs>
        <clipPath id={clip}>
          <rect x={near} y={-side / 2} width={side} height={side} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect x={near} y={-side / 2} width={side} height={side} className="wave-air" style={at(0)} />
        {[0, 110, 230].map((lag, i) => (
          <circle key={i} r={R} className={`wave-front${i ? ' wave-front-after' : ''}`} style={grow(lag)} />
        ))}
      </g>
      <rect x={near} y={-side / 2} width={side} height={side} rx={3} className="wave-edge" style={at(WAVE_TRAVEL_MS - 60)} />
      <circle r={near * 1.3} className="wave-clap" style={at(0)} />
    </g>
  );
}

/** Thrown back: streaks of air behind the creature as it slides, and dust where it stops. */
function ShoveFx({ fx }: { fx: Extract<Fx, { kind: 'shove' }> }) {
  const [x0, y0, x1, y1] = [cpx(fx.from.x), cpx(fx.from.y), cpx(fx.to.x), cpx(fx.to.y)];
  const L = Math.hypot(x1 - x0, y1 - y0);
  if (L < 1) return null;
  const deg = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
  const r = (fx.sizeFt / 2) * PX;
  const at = (ms: number) => ({ animationDelay: `${fx.delay + ms}ms` });
  return (
    <g pointerEvents="none" className="fx-shove">
      <g transform={`translate(${x0} ${y0}) rotate(${deg})`}>
        {[-0.6, -0.2, 0.25, 0.65].map((o, i) => (
          <line key={i} x1={-r * 0.6} y1={o * r} x2={L - r * 0.4} y2={o * r} pathLength={1} className="shove-streak" style={at(i * 25)} />
        ))}
      </g>
      <g transform={`translate(${x1} ${y1})`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <circle
            key={i}
            r={r * 0.35}
            cx={Math.cos(i * 1.3 + 2) * r * 0.9}
            cy={Math.sin(i * 1.3 + 2) * r * 0.9}
            className="shove-dust"
            style={at(260 + i * 30)}
          />
        ))}
      </g>
    </g>
  );
}

/** Healing reaching a creature: green motes rising around it. */
function ShimmerFx({ fx }: { fx: Extract<Fx, { kind: 'shimmer' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const r = (fx.sizeFt / 2) * PX;
  const motes = useMemo(() => {
    const rand = seeded(fx.seed);
    return Array.from({ length: 10 }, () => ({ a: rand() * Math.PI * 2, d: r * (0.4 + rand() * 0.7), lag: Math.round(rand() * 400), s: 1.5 + rand() * 2 }));
  }, [fx.seed, r]);
  return (
    <g pointerEvents="none" className={`fx-shimmer shimmer-${fx.tone}`} transform={`translate(${x} ${y})`}>
      <circle r={r + 3} className="shimmer-ring" style={{ animationDelay: `${fx.delay}ms`, animationDuration: `${fx.duration}ms` }} />
      {motes.map((m, i) => (
        <circle
          key={i}
          cx={Math.cos(m.a) * m.d}
          cy={Math.sin(m.a) * m.d}
          r={m.s}
          className="shimmer-mote"
          style={{ animationDelay: `${fx.delay + m.lag}ms`, animationDuration: `${fx.duration - 400}ms` }}
        />
      ))}
    </g>
  );
}

/*
 * The signs a caster's sigil can show, in a square two units across about its
 * centre: holy ones (an ankh, a sun cross, an eye in a triangle) and arcane
 * ones, the old star-gazers' signs (Mercury, Mars, Jupiter, Saturn, the Moon,
 * the Ram, the Sun, the Bull, the Twins, the Lion, the Scales, the Water
 * Bearer).
 */
const HOLY_SIGNS = [
  'M0 -0.1 C-0.46 -0.3 -0.35 -0.66 0 -0.66 C0.35 -0.66 0.46 -0.3 0 -0.1 Z M-0.51 -0.03 L0.51 -0.03 M0 -0.1 L0 0.61',
  'M0 0 m-0.42 0 a0.42 0.42 0 1 0 0.84 0 a0.42 0.42 0 1 0 -0.84 0 M0 -0.95 L0 0.95 M-0.95 0 L0.95 0 M0.5 -0.5 L0.7 -0.7 M-0.5 -0.5 L-0.7 -0.7 M0.5 0.5 L0.7 0.7 M-0.5 0.5 L-0.7 0.7',
  'M0 -0.92 L0.88 0.62 L-0.88 0.62 Z M-0.44 0.14 Q0 -0.24 0.44 0.14 Q0 0.5 -0.44 0.14 Z M0 0.14 m-0.11 0 a0.11 0.11 0 1 0 0.22 0 a0.11 0.11 0 1 0 -0.22 0',
];
const ARCANE_SIGNS = [
  'M-0.34 -0.92 A0.34 0.34 0 0 0 0.34 -0.92 M0 -0.15 m-0.34 0 a0.34 0.34 0 1 0 0.68 0 a0.34 0.34 0 1 0 -0.68 0 M0 0.19 L0 0.92 M-0.28 0.56 L0.28 0.56',
  'M-0.2 0.2 m-0.48 0 a0.48 0.48 0 1 0 0.96 0 a0.48 0.48 0 1 0 -0.96 0 M0.14 -0.14 L0.78 -0.78 M0.34 -0.78 L0.78 -0.78 L0.78 -0.34',
  'M-0.66 -0.52 C-0.62 -0.92 -0.06 -0.96 -0.1 -0.5 C-0.14 -0.15 -0.4 0.05 -0.68 0.32 L0.74 0.32 M0.36 -0.88 L0.36 0.88',
  'M-0.36 -0.9 L-0.36 0.24 M-0.64 -0.6 L-0.08 -0.6 M-0.36 0.02 C-0.24 -0.34 0.5 -0.4 0.44 0.08 C0.4 0.38 0.08 0.5 0.12 0.72 C0.14 0.86 0.3 0.9 0.42 0.82',
  'M0.18 -0.86 A0.86 0.86 0 1 0 0.18 0.86 A0.98 0.98 0 0 1 0.18 -0.86 Z',
  'M0 0.92 L0 -0.12 C0 -0.82 -0.74 -0.94 -0.78 -0.42 C-0.8 -0.16 -0.56 -0.06 -0.44 -0.2 M0 -0.12 C0 -0.82 0.74 -0.94 0.78 -0.42 C0.8 -0.16 0.56 -0.06 0.44 -0.2',
  'M0 0 m-0.8 0 a0.8 0.8 0 1 0 1.6 0 a0.8 0.8 0 1 0 -1.6 0 M0 0 m-0.1 0 a0.1 0.1 0 1 0 0.2 0 a0.1 0.1 0 1 0 -0.2 0',
  'M-0.8 -0.82 C-0.7 -0.25 0.7 -0.25 0.8 -0.82 M0 0.3 m-0.5 0 a0.5 0.5 0 1 0 1 0 a0.5 0.5 0 1 0 -1 0',
  'M-0.7 -0.8 Q0 -0.55 0.7 -0.8 M-0.7 0.8 Q0 0.55 0.7 0.8 M-0.32 -0.66 L-0.32 0.66 M0.32 -0.66 L0.32 0.66',
  'M-0.47 0.38 m-0.25 0 a0.25 0.25 0 1 0 0.5 0 a0.25 0.25 0 1 0 -0.5 0 M-0.22 0.38 C-0.3 -0.3 -0.1 -0.85 0.3 -0.8 C0.75 -0.75 0.7 -0.25 0.45 0.15 C0.25 0.45 0.35 0.85 0.72 0.7',
  'M-0.85 0.6 L0.85 0.6 M-0.85 0.2 L-0.35 0.2 C-0.6 -0.1 -0.45 -0.7 0 -0.7 C0.45 -0.7 0.6 -0.1 0.35 0.2 L0.85 0.2',
  'M-0.8 -0.1 L-0.4 -0.4 L0 -0.1 L0.4 -0.4 L0.8 -0.1 M-0.8 0.4 L-0.4 0.1 L0 0.4 L0.4 0.1 L0.8 0.4',
];

/* A warlock's pentagram: a five-pointed star drawn in one stroke, in a circle (or two). */
const pentagram = (r: number) =>
  [0, 2, 4, 1, 3, 0]
    .map((k, i) => {
      const a = ((-90 + k * 72) * Math.PI) / 180;
      return `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(3)} ${(Math.sin(a) * r).toFixed(3)}`;
    })
    .join(' ');
const circle = (r: number) => `M0 0 m-${r} 0 a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0`;
const PACT_SIGNS = [`${pentagram(0.9)} ${circle(0.97)}`, `${pentagram(0.82)} ${circle(0.88)} ${circle(1)}`, `${pentagram(0.9)} ${circle(0.97)} ${circle(0.2)}`];

/* How big a casting sign shows against the caster's token. */
const SIGIL_SCALE = 0.6;

/**
 * A spell going off: its sign shines over the caster, while smaller signs of
 * the same kind wink in round it and fade, like raindrops on a pond; each
 * stroke a bright core in a coloured glow, like a neon tube.
 */

function SigilFx({ fx }: { fx: Extract<Fx, { kind: 'sigil' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const r = (fx.sizeFt / 2) * PX;
  const family = fx.style === 'holy' ? HOLY_SIGNS : fx.style === 'pact' ? PACT_SIGNS : ARCANE_SIGNS;
  const main = fx.glyph % family.length;
  const s = Math.max(r * 1.4, 24) * SIGIL_SCALE;
  /* The drops: where each winks in (round the caster), how big, which sign, and when. */
  const drops = useMemo(() => {
    const rand = seeded(fx.seed);
    return Array.from({ length: 9 }, (_, i) => {
      const a = rand() * Math.PI * 2;
      const d = s * 1.05 + rand() * r * 1.1 * SIGIL_SCALE;
      return {
        x: Math.cos(a) * d,
        y: Math.sin(a) * d,
        k: Math.max(r, 10) * (0.3 + rand() * 0.18) * SIGIL_SCALE,
        g: (main + 1 + Math.floor(rand() * (family.length - 1))) % family.length,
        lag: 120 + Math.round((i / 9) * (fx.duration - 900) + rand() * 120),
      };
    });
  }, [fx.seed, fx.duration, r, s, family.length, main]);
  const tube = (d: string) => (
    <>
      <path d={d} className="sigil-glow" />
      <path d={d} className="sigil-core" />
    </>
  );
  return (
    <g pointerEvents="none" className={`fx-sigil sigil-${fx.style}`} transform={`translate(${x} ${y})`} style={{ color: fx.color }}>
      {drops.map((p, i) => (
        <g key={i} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}>
          <g className="sigil-drop" style={{ animationDelay: `${fx.delay + p.lag}ms` }}>
            <g transform={`scale(${p.k.toFixed(2)})`}>{tube(family[p.g]!)}</g>
          </g>
        </g>
      ))}
      <g className="sigil-sign" style={{ animationDelay: `${fx.delay}ms`, animationDuration: `${fx.duration}ms` }}>
        <g transform={`scale(${s})`}>{tube(family[main]!)}</g>
      </g>
    </g>
  );
}

function MarkFx({ fx }: { fx: Extract<Fx, { kind: 'mark' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const r = (fx.sizeFt / 2) * PX + 6;
  const style = { animationDelay: `${fx.delay}ms`, animationDuration: `${fx.duration}ms` };
  return (
    <g pointerEvents="none" className="fx-mark" transform={`translate(${x} ${y})`}>
      <g className="mark-sights" style={style}>
        <circle r={r} className="mark-ring" />
        {[0, 90, 180, 270].map((a) => (
          <path key={a} d={`M${r - 5} 0 L${r + 9} 0`} transform={`rotate(${a})`} className="mark-tick" />
        ))}
        <path d="M-4 0 L4 0 M0 -4 L0 4" className="mark-tick" />
      </g>
    </g>
  );
}

/**
 * Draws its children only on the ground a zone spread over (`groundCells`):
 * ice, overgrowth and gas stop at walls and closed doors, as they do in play.
 */
function GroundClip({ map, at, radiusFt, children }: { map: GridMap; at: Cell; radiusFt: number; children: React.ReactNode }) {
  const id = useId().replace(/:/g, '');
  const d = useMemo(() => {
    /* The cells, merged into runs along each row. */
    const rows = new Map<number, number[]>();
    for (const i of groundCells(map, at, radiusFt)) {
      const y = Math.floor(i / map.width);
      (rows.get(y) ?? rows.set(y, []).get(y)!).push(i % map.width);
    }
    let out = '';
    for (const [y, xs] of rows) {
      xs.sort((a, b) => a - b);
      for (let k = 0; k < xs.length;) {
        let e = k;
        while (e + 1 < xs.length && xs[e + 1] === xs[e]! + 1) e++;
        out += `M${xs[k]! * PX} ${y * PX}h${(e - k + 1) * PX}v${PX}h${-(e - k + 1) * PX}Z`;
        k = e + 1;
      }
    }
    return out;
  }, [map, at.x, at.y, radiusFt]);
  return (
    <g clipPath={`url(#${id})`}>
      <clipPath id={id}>
        <path d={d} />
      </clipPath>
      {children}
    </g>
  );
}

/**
 * Ground overgrowing (Plant Growth, Spike Growth): a green flush runs out
 * to the edge as the ground spreads (GrowthMark), and shoots, or thorny
 * canes, spring up across it, the nearer first.
 */
function Sprout({ fx }: { fx: Extract<Fx, { kind: 'sprout' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const R = fx.radiusFt * PX;
  const shoots = useMemo(() => {
    const rand = seeded(fx.seed);
    const n = Math.min(90, Math.round(24 + R / 12));
    return Array.from({ length: n }, () => {
      const a = rand() * Math.PI * 2;
      const d = R * Math.sqrt(rand()) * 0.95;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, rot: Math.round(rand() * 360), s: 0.9 + rand() * 0.9, lag: Math.round((900 * d) / R + rand() * 120) };
    });
  }, [fx.seed, R]);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  return (
    <g pointerEvents="none" className={`fx-sprout ${fx.thorny ? 'sprout-spike' : 'sprout-plant'}`} transform={`translate(${x} ${y})`}>
      <circle r={R} className="sprout-flush" style={at(0, 1000)} />
      {shoots.map((s, i) => (
        <g key={i} transform={`translate(${s.x.toFixed(1)} ${s.y.toFixed(1)}) rotate(${s.rot}) scale(${s.s.toFixed(2)})`}>
          <path
            d={fx.thorny ? 'M0 6 Q-2 -2 1 -9 M0 0 L-4 -3 M1 -5 L4 -8 M-1 3 L3 1' : 'M0 6 Q-1 -1 0 -8 M0 -2 Q5 -7 9 -4 Q4 -2 0 -2Z M0 1 Q-5 -4 -8 0 Q-4 1 0 1Z'}
            className="sprout-shoot"
            style={at(s.lag, 700)}
          />
        </g>
      ))}
    </g>
  );
}

/** A seed from a zone's id, so its ragged edge and tufts are the same on every screen and every load. */
const seedOf = (id: string) => [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

/**
 * The ground of the growth spells, as tiles: Plant Growth's leaves and
 * curling vines, and Spike Growth's brambles with their thorns (drawn dull:
 * the thorns are hard to see).
 */
function GrowthPatterns() {
  const leaf = (x: number, y: number, a: number, l: number, fill: string) => (
    <path d={`M0 0 Q${l / 2} ${-l / 3} ${l} 0 Q${l / 2} ${l / 3} 0 0Z`} transform={`translate(${x} ${y}) rotate(${a})`} fill={fill} />
  );
  const thorn = (x: number, y: number, a: number) => (
    <path d="M-2 0 L0 -5 L2 0Z" transform={`translate(${x} ${y}) rotate(${a})`} fill="#b9a27a" stroke="#4a3320" strokeWidth={0.5} />
  );
  return (
    <>
      <pattern id="growth-plant" width={64} height={64} patternUnits="userSpaceOnUse" patternTransform="rotate(17)">
        <path d="M2 50 Q14 30 30 40 T58 22" fill="none" stroke="#3f6a26" strokeWidth={2} strokeLinecap="round" />
        <path d="M8 8 Q20 18 16 30" fill="none" stroke="#4d7a2c" strokeWidth={1.6} strokeLinecap="round" />
        <circle cx={44} cy={52} r={4} fill="none" stroke="#4d7a2c" strokeWidth={1.4} />
        {leaf(12, 46, -60, 13, '#5c8c33')}
        {leaf(14, 44, 20, 11, '#3d6a22')}
        {leaf(28, 38, -110, 12, '#6f9e3c')}
        {leaf(31, 40, 40, 14, '#4b7a2a')}
        {leaf(46, 28, -40, 12, '#5c8c33')}
        {leaf(48, 26, 150, 11, '#35601e')}
        {leaf(16, 28, 80, 12, '#6f9e3c')}
        {leaf(14, 26, -150, 10, '#3d6a22')}
        {leaf(52, 6, 100, 13, '#4b7a2a')}
        {leaf(40, 58, -20, 11, '#6f9e3c')}
        {leaf(4, 14, 30, 10, '#5c8c33')}
      </pattern>
      <radialGradient id="shaft-flare">
        <stop offset="0" stopColor="rgba(255, 236, 170, 0.34)" />
        <stop offset="0.6" stopColor="rgba(255, 214, 120, 0.14)" />
        <stop offset="1" stopColor="rgba(255, 200, 100, 0)" />
      </radialGradient>
      <pattern id="growth-spike" width={56} height={56} patternUnits="userSpaceOnUse" patternTransform="rotate(-23)">
        <path d="M0 40 Q14 22 28 34 T56 18" fill="none" stroke="#4e3621" strokeWidth={2} strokeLinecap="round" />
        <path d="M10 2 Q4 16 18 22 Q30 26 26 44" fill="none" stroke="#5d4229" strokeWidth={1.6} strokeLinecap="round" />
        <path d="M40 50 Q46 40 54 46" fill="none" stroke="#5d4229" strokeWidth={1.4} strokeLinecap="round" />
        {thorn(7, 33, -40)}
        {thorn(16, 26, 20)}
        {thorn(24, 31, 160)}
        {thorn(36, 30, -20)}
        {thorn(47, 21, 30)}
        {thorn(8, 9, -100)}
        {thorn(14, 21, 110)}
        {thorn(27, 36, 80)}
        {thorn(45, 44, -60)}
        {leaf(30, 8, 30, 7, '#5f6b34')}
        {leaf(50, 32, -130, 6, '#525e2c')}
      </pattern>
    </>
  );
}

/**
 * Ground a growth spell has overgrown, for as long as it lasts: a ragged
 * patch of leaves and vines (Plant Growth) or of thorny brambles (Spike
 * Growth), with tufts along its edge. `growing`: just cast, it spreads out
 * from the point.
 */
function GrowthMark({ map, zone, at, growing }: { map: GridMap; zone: SpellZone; at: Cell; growing: boolean }) {
  return (
    <GroundClip map={map} at={at} radiusFt={zone.radiusFt}>
      {zone.slipFt ? (
        <IceMark zone={zone} at={at} spreading={growing} />
      ) : zone.spellId === 'earthshaker' ? (
        <RubbleMark zone={zone} at={at} breaking={growing} />
      ) : (
        <GrownMark zone={zone} at={at} growing={growing} />
      )}
    </GroundClip>
  );
}

/**
 * Ground broken by a Siegebreaker's slam (Earthshaker): a dusty ring, jagged
 * cracks running out from where the blow fell, and loose stones about.
 * `breaking`: just struck, the cracks spread out.
 */
function RubbleMark({ zone, at, breaking }: { zone: SpellZone; at: Cell; breaking: boolean }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const r = zone.radiusFt * PX;
  const { edge, cracks, stones } = useMemo(() => {
    const rand = seeded(seedOf(zone.id));
    const n = 48;
    const pts = Array.from({ length: n }, (_, k) => {
      const a = (k / n) * Math.PI * 2;
      const d = r * (0.9 + rand() * 0.12);
      return [Math.cos(a) * d, Math.sin(a) * d] as [number, number];
    });
    const edge = `M${pts.map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join(' L')}Z`;
    /* Cracks: from near the centre outward, zigzagging, one fork each. */
    const cracks = Array.from({ length: 9 }, (_, k) => {
      let dir = (k / 9) * Math.PI * 2 + rand() * 0.5;
      let [cx, cy] = [Math.cos(dir) * r * 0.08, Math.sin(dir) * r * 0.08];
      let path = `M${cx.toFixed(1)} ${cy.toFixed(1)}`;
      let fork = '';
      const steps = 5;
      for (let s = 0; s < steps; s++) {
        dir += (rand() - 0.5) * 0.9;
        const len = (r * (0.75 + rand() * 0.15)) / steps;
        cx += Math.cos(dir) * len;
        cy += Math.sin(dir) * len;
        path += ` L${cx.toFixed(1)} ${cy.toFixed(1)}`;
        if (s === 2) fork = ` M${cx.toFixed(1)} ${cy.toFixed(1)} l${(Math.cos(dir + 0.8) * len).toFixed(1)} ${(Math.sin(dir + 0.8) * len).toFixed(1)}`;
      }
      return path + fork;
    });
    const stones = Array.from({ length: Math.min(40, Math.round(r / 5)) }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand()) * 0.9;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, s: 1.5 + rand() * 2.5, rot: Math.round(rand() * 360) };
    });
    return { edge, cracks, stones };
  }, [zone.id, r]);
  return (
    <g className="zone zone-rubble" pointerEvents="none" transform={`translate(${x} ${y})`}>
      <title>{zone.name}</title>
      <g className={breaking ? 'rubble-break' : undefined}>
        <path d={edge} className="rubble-ground" />
        {cracks.map((d, i) => (
          <path key={i} d={d} className="rubble-crack" />
        ))}
        {stones.map((s, i) => (
          <rect
            key={`s${i}`}
            x={-s.s}
            y={-s.s * 0.7}
            width={s.s * 2}
            height={s.s * 1.4}
            rx={s.s * 0.4}
            className="rubble-stone"
            transform={`translate(${s.x.toFixed(1)} ${s.y.toFixed(1)}) rotate(${s.rot})`}
          />
        ))}
      </g>
    </g>
  );
}

/**
 * Ground glazed with ice (Sleet Storm): a pale sheet with a ragged rim,
 * cracks across it, glints that come and go, and sleet slanting down over
 * it. `spreading`: just cast, the glaze runs out from the point.
 */
function IceMark({ zone, at, spreading }: { zone: SpellZone; at: Cell; spreading: boolean }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const r = zone.radiusFt * PX;
  const { edge, cracks, glints, sleet } = useMemo(() => {
    const rand = seeded(seedOf(zone.id));
    const n = 64;
    const pts = Array.from({ length: n }, (_, k) => {
      const a = (k / n) * Math.PI * 2;
      const d = r * (0.95 + rand() * 0.06);
      return [Math.cos(a) * d, Math.sin(a) * d] as [number, number];
    });
    const edge = `M${pts.map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join(' L')}Z`;
    /* Cracks: short jagged runs, each forking once. */
    const cracks = Array.from({ length: Math.min(40, Math.round(r / 9)) }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand()) * 0.85;
      let [cx, cy] = [Math.cos(a) * d, Math.sin(a) * d];
      let dir = rand() * Math.PI * 2;
      let path = `M${cx.toFixed(1)} ${cy.toFixed(1)}`;
      let fork = '';
      for (let k = 0; k < 4; k++) {
        dir += (rand() - 0.5) * 1.2;
        const len = 6 + rand() * 12;
        cx += Math.cos(dir) * len;
        cy += Math.sin(dir) * len;
        path += ` L${cx.toFixed(1)} ${cy.toFixed(1)}`;
        if (k === 1) fork = ` M${cx.toFixed(1)} ${cy.toFixed(1)} l${(Math.cos(dir + 1.1) * 9).toFixed(1)} ${(Math.sin(dir + 1.1) * 9).toFixed(1)}`;
      }
      return path + fork;
    });
    const glints = Array.from({ length: Math.min(36, Math.round(r / 10)) }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand()) * 0.9;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, lag: -Math.round(rand() * 4000), dur: Math.round(2600 + rand() * 2400) };
    });
    const sleet = Array.from({ length: Math.min(90, Math.round(r / 4)) }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand());
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, lag: -Math.round(rand() * 1400), dur: Math.round(900 + rand() * 600) };
    });
    return { edge, cracks, glints, sleet };
  }, [zone.id, r]);
  return (
    <g className="zone zone-ice" pointerEvents="none" transform={`translate(${x} ${y})`}>
      <title>{zone.name}</title>
      <g className={spreading ? 'ice-spread' : undefined}>
        <path d={edge} className="ice-sheet" />
        <path d={cracks.join(' ')} className="ice-cracks" />
        {glints.map((g, i) => (
          <path
            key={i}
            d={`M${(g.x - 4).toFixed(1)} ${g.y.toFixed(1)} L${(g.x + 4).toFixed(1)} ${g.y.toFixed(1)} M${g.x.toFixed(1)} ${(g.y - 4).toFixed(1)} L${g.x.toFixed(1)} ${(g.y + 4).toFixed(1)}`}
            className="ice-glint"
            style={{ animationDelay: `${g.lag}ms`, animationDuration: `${g.dur}ms` }}
          />
        ))}
        {sleet.map((s, i) => (
          <path
            key={i}
            d={`M${s.x.toFixed(1)} ${s.y.toFixed(1)} l-4 9`}
            className="ice-sleet"
            style={{ animationDelay: `${s.lag}ms`, animationDuration: `${s.dur}ms` }}
          />
        ))}
      </g>
    </g>
  );
}

function GrownMark({ zone, at, growing }: { zone: SpellZone; at: Cell; growing: boolean }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const r = zone.radiusFt * PX;
  const thorny = !!zone.everyFt;
  const { edge, tufts } = useMemo(() => {
    const rand = seeded(seedOf(zone.id));
    const n = 56;
    const radii = Array.from({ length: n }, () => r * (0.96 + rand() * 0.07));
    const pts = radii.map((d, k) => {
      const a = (k / n) * Math.PI * 2;
      return [Math.cos(a) * d, Math.sin(a) * d] as [number, number];
    });
    const edge = `M${pts.map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join(' L')}Z`;
    const count = Math.min(140, Math.round((2 * Math.PI * r) / (2.2 * PX)));
    const tufts = Array.from({ length: count }, (_, k) => {
      const a = (k / count) * Math.PI * 2 + rand() * 0.05;
      const d = r * (0.93 + rand() * 0.08);
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, rot: Math.round(rand() * 360), s: 0.7 + rand() * 0.6 };
    });
    return { edge, tufts };
  }, [zone.id, r]);
  return (
    <g className={`zone zone-growth ${thorny ? 'zone-spike' : 'zone-plant'}`} pointerEvents="none" transform={`translate(${x} ${y})`}>
      <title>{zone.name}</title>
      <g className={growing ? 'growth-spread' : undefined}>
        <path d={edge} className="growth-ground" />
        <path d={edge} fill={`url(#${thorny ? 'growth-spike' : 'growth-plant'})`} className="growth-cover" />
        {tufts.map((t, i) => (
          <g key={i} transform={`translate(${t.x.toFixed(1)} ${t.y.toFixed(1)}) rotate(${t.rot}) scale(${t.s.toFixed(2)})`}>
            {thorny ? (
              <path d="M-6 2 Q0 -4 6 1 M-3 -1 L-2 -5 M2 -1 L3 -5 M0 0 L-1 4" className="growth-tuft-spike" />
            ) : (
              <path d="M0 0 Q4 -7 9 -3 Q4 -1 0 0Z M0 0 Q-6 -6 -9 0 Q-4 0 0 0Z M0 0 Q2 6 -2 9 Q-1 4 0 0Z" className="growth-tuft-plant" />
            )}
          </g>
        ))}
      </g>
    </g>
  );
}

/**
 * A foul cloud where it was cast (Stinking Cloud): a heap of yellow-green
 * puffs, blurred together, each slowly swelling and drifting, over a sickly
 * haze. `billowing`: just cast, it swells out from the point.
 */
function CloudMark({ zone, at, billowing }: { zone: SpellZone; at: Cell; billowing: boolean }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const r = zone.radiusFt * PX;
  const puffs = useMemo(() => {
    const rand = seeded(seedOf(zone.id));
    const n = Math.min(60, Math.round(14 + r / 8));
    return Array.from({ length: n }, (_, k) => {
      /* The first ring hugs the edge, so the cloud keeps its round shape; the rest fill it. */
      const rim = k < n * 0.45;
      const a = rand() * Math.PI * 2;
      const d = rim ? r * (0.78 + rand() * 0.12) : r * Math.sqrt(rand()) * 0.75;
      return {
        x: Math.cos(a) * d,
        y: Math.sin(a) * d,
        s: r * (rim ? 0.16 + rand() * 0.1 : 0.2 + rand() * 0.16),
        hue: Math.round(48 + rand() * 26),
        light: Math.round(38 + rand() * 22),
        dur: Math.round(5000 + rand() * 5000),
        lag: -Math.round(rand() * 9000),
        dx: Math.round((rand() - 0.5) * r * 0.16),
        dy: Math.round((rand() - 0.5) * r * 0.16),
      };
    });
  }, [zone.id, r]);
  return (
    <g className="zone zone-cloud" pointerEvents="none" transform={`translate(${x} ${y})`}>
      <title>{zone.name}</title>
      <g className={billowing ? 'cloud-billow' : undefined}>
        <circle r={r} className="cloud-haze" />
        <g className="cloud-puffs" style={{ filter: `blur(${Math.max(2.5, r * 0.03).toFixed(1)}px)` }}>
          {puffs.map((p, i) => (
            <circle
              key={i}
              cx={p.x.toFixed(1)}
              cy={p.y.toFixed(1)}
              r={p.s.toFixed(1)}
              fill={`hsla(${p.hue}, 55%, ${p.light}%, 0.26)`}
              className="cloud-puff"
              style={{ '--dx': `${p.dx}px`, '--dy': `${p.dy}px`, animationDuration: `${p.dur}ms`, animationDelay: `${p.lag}ms` } as React.CSSProperties}
            />
          ))}
        </g>
      </g>
    </g>
  );
}

/**
 * A burning ball (Flaming Sphere): a heat haze to the edge of where it
 * scorches, then a glowing ball with flames licking round it. It glides to
 * where it is rolled.
 */
function OrbMark({ zone, at }: { zone: SpellZone; at: Cell }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const R = zone.radiusFt * PX;
  const r = 2.5 * PX;
  const grad = `orb-grad-${seedOf(zone.id)}`;
  return (
    <g className="zone zone-orb" pointerEvents="none" style={{ transform: `translate(${x}px, ${y}px)` }}>
      <title>{zone.name}</title>
      <defs>
        <radialGradient id={grad}>
          <stop offset="0" stopColor="#fffbe0" />
          <stop offset="0.35" stopColor="#ffd34a" />
          <stop offset="0.75" stopColor="#ff7a1a" />
          <stop offset="1" stopColor="#c8300c" />
        </radialGradient>
      </defs>
      <circle r={R} className="orb-heat" />
      <circle r={r * 1.9} className="orb-glow" />
      <g className="orb-flames">
        {Array.from({ length: 9 }, (_, k) => (
          <path
            key={k}
            d={`M${-r * 0.35} 0 Q 0 ${-r * 1.75} ${r * 0.35} 0 Z`}
            transform={`rotate(${k * 40}) translate(0 ${-r * 0.7})`}
            className="orb-flame"
            style={{ animationDelay: `${-k * 137}ms` }}
          />
        ))}
      </g>
      <circle r={r} fill={`url(#${grad})`} className="orb-ball" />
    </g>
  );
}

const SONG_LOOK: Record<Song, { color: string; name: string }> = {
  wolf: { color: '150, 180, 225', name: 'Song of the Wolf' },
  eagle: { color: '240, 205, 110', name: 'Song of the Eagle' },
  spring: { color: '120, 225, 150', name: 'Song of the Spring' },
};

/** Where a dryad's song carries: a soft ring in the song's colour, notes drifting round it. */
function SongMark({ at, song, radiusFt }: { at: Cell; song: Song; radiusFt: number }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const r = radiusFt * PX;
  const { color, name } = SONG_LOOK[song];
  return (
    <g className={`zone song-ring song-${song}`} pointerEvents="none">
      <title>{name}</title>
      <circle cx={x} cy={y} r={r} fill={`rgba(${color}, 0.08)`} stroke={`rgba(${color}, 0.75)`} strokeWidth={1.5} strokeDasharray="10 6" />
      <g className="song-notes" style={{ transformOrigin: `${x}px ${y}px` }}>
        {Array.from({ length: 6 }, (_, k) => {
          const a = (k / 6) * Math.PI * 2;
          return (
            <text key={k} x={x + Math.cos(a) * (r - 10)} y={y + Math.sin(a) * (r - 10)} fontSize={16} textAnchor="middle" fill={`rgb(${color})`}>
              {k % 2 ? '\u266A' : '\u266B'}
            </text>
          );
        })}
      </g>
    </g>
  );
}

/**
 * A Fletchwarden's arrows on the map. A waymark: an arrow standing where it
 * fell (a stake in the ground, ringed as rough going). A flare: a warm glow
 * over its reach, brightest at the arrow. A tripwire: a taut cord between two
 * arrows. A tether: a cord from the anchoring arrow to the creature it holds,
 * and the reach it holds it within.
 */
function ShaftMark({ zone, at, held }: { zone: SpellZone; at: Cell; held?: Cell }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const kind = zone.shaft!.kind;
  const arrow = (ax: number, ay: number, key?: string) => (
    <g key={key} className="shaft-arrow" transform={`translate(${ax} ${ay}) rotate(-28)`}>
      <ellipse cx={0} cy={2} rx={6} ry={2.2} fill="rgba(30, 20, 10, 0.35)" />
      <line x1={0} y1={2} x2={0} y2={-15} stroke="#7a5a32" strokeWidth={1.6} strokeLinecap="round" />
      <path d="M0 -15 L-3.2 -20 L-3.2 -13 Z M0 -15 L3.2 -20 L3.2 -13 Z" fill="#c9d6c2" stroke="#4d5f48" strokeWidth={0.5} />
    </g>
  );
  if (kind === 'flare') {
    const r = zone.radiusFt * PX;
    return (
      <g className="zone shaft-flare" pointerEvents="none">
        <title>{zone.name}</title>
        <circle cx={x} cy={y} r={r} fill="url(#shaft-flare)" />
        <circle className="shaft-flare-core" cx={x} cy={y} r={7} fill="#fff6d0" />
      </g>
    );
  }
  if (kind === 'tripwire') {
    const to = zone.shaft!.to!;
    const [tx, ty] = [cpx(to.x), cpx(to.y)];
    return (
      <g className="zone shaft-wire" pointerEvents="none">
        <title>{zone.name}</title>
        <line x1={x} y1={y} x2={tx} y2={ty} stroke="rgba(20, 14, 8, 0.45)" strokeWidth={3} />
        <line className="shaft-wire-cord" x1={x} y1={y} x2={tx} y2={ty} stroke="#e8dcc0" strokeWidth={1.2} />
      </g>
    );
  }
  if (kind === 'tether') {
    const end = held ?? zone.shaft!.to!;
    const [hx, hy] = [cpx(end.x), cpx(end.y)];
    return (
      <g className="zone shaft-tether" pointerEvents="none">
        <title>{zone.name}</title>
        <circle
          cx={x}
          cy={y}
          r={zone.radiusFt * PX}
          fill="rgba(200, 170, 110, 0.06)"
          stroke="rgba(200, 170, 110, 0.55)"
          strokeWidth={1.2}
          strokeDasharray="2 5"
        />
        <path d={`M${x} ${y} Q${(x + hx) / 2} ${(y + hy) / 2 + 12} ${hx} ${hy}`} fill="none" stroke="#b89a64" strokeWidth={1.4} strokeDasharray="5 3" />
      </g>
    );
  }
  return (
    <g className="zone shaft-waymark" pointerEvents="none">
      <title>{zone.name}</title>
      {zone.costFt ? (
        <circle cx={x} cy={y} r={zone.radiusFt * PX} fill="rgba(110, 80, 40, 0.18)" stroke="rgba(110, 80, 40, 0.5)" strokeWidth={1} strokeDasharray="2 3" />
      ) : null}
      {arrow(x + 2, y + 3)}
    </g>
  );
}

/*
 * A spell left on the map. Moonbeam: a pale column of light. Spirit
 * Guardians: a slow golden ring of motes around the caster. Call
 * Lightning: the storm cloud over the point its last bolt fell.
 */
function ZoneMark({ zone, at }: { zone: SpellZone; at: Cell }) {
  const [x, y] = [cpx(at.x), cpx(at.y)];
  const r = zone.radiusFt * PX;
  if (zone.kind === 'orb') return <OrbMark zone={zone} at={at} />;
  if (zone.kind === 'beam')
    return (
      <g className="zone zone-beam" pointerEvents="none">
        <title>{zone.name}</title>
        <circle cx={x} cy={y} r={r} fill="url(#zone-moon)" />
        <circle className="zone-beam-rim" cx={x} cy={y} r={r} fill="none" stroke="#dfe8ff" strokeWidth={1.5} />
      </g>
    );
  /* A globe (Globe of Invulnerability): a shimmering sphere, its rim brighter, a soft sheen slowly turning. */
  if (zone.kind === 'aura' && zone.globe !== undefined)
    return (
      <g className="zone zone-globe" pointerEvents="none">
        <title>{zone.name}</title>
        <circle cx={x} cy={y} r={r} fill="url(#zone-globe)" stroke="rgba(190, 225, 255, 0.85)" strokeWidth={2} />
        <g className="zone-aura-spin" style={{ transformOrigin: `${x}px ${y}px` }}>
          <ellipse
            cx={x - r * 0.3}
            cy={y - r * 0.35}
            rx={r * 0.38}
            ry={r * 0.16}
            fill="rgba(255, 255, 255, 0.22)"
            transform={`rotate(-30 ${x - r * 0.3} ${y - r * 0.35})`}
          />
        </g>
      </g>
    );
  if (zone.kind === 'aura') {
    /* A bard's mask has its own colour: the Devil red, the Jester violet; a verse sky blue; a weaver's static indigo; an abjurer's glyph sea green; spirits and the Myrmidon gold. */
    const [rgb, mote] =
      zone.mask === 'devil'
        ? ['220, 70, 50', '#ffb19f']
        : zone.mask === 'jester'
          ? ['190, 110, 230', '#ecc8ff']
          : zone.verse
            ? ['90, 190, 220', '#c6f1ff']
            : zone.stifles
              ? ['150, 110, 240', '#dccfff']
              : zone.glyph
                ? ['120, 220, 200', '#d2fff4']
                : ['240, 200, 90', '#ffe7a3'];
    return (
      <g className="zone zone-aura" pointerEvents="none">
        <title>{zone.name}</title>
        <circle cx={x} cy={y} r={r} fill={`rgba(${rgb}, 0.10)`} stroke={`rgba(${rgb}, 0.7)`} strokeWidth={1.5} strokeDasharray="3 6" />
        <g className="zone-aura-spin" style={{ transformOrigin: `${x}px ${y}px` }}>
          {Array.from({ length: 8 }, (_, k) => {
            const a = (k / 8) * Math.PI * 2;
            return <circle key={k} cx={x + Math.cos(a) * (r - 6)} cy={y + Math.sin(a) * (r - 6)} r={2.5} fill={mote} />;
          })}
        </g>
      </g>
    );
  }
  const puffs: [number, number, number][] = [
    [-1.1, 0.1, 0.75],
    [-0.4, -0.35, 0.9],
    [0.45, -0.2, 0.85],
    [1.1, 0.15, 0.7],
    [0, 0.3, 0.9],
  ];
  const s = Math.max(r, 7 * PX);
  return (
    <g className="zone zone-storm" pointerEvents="none">
      <title>{zone.name}</title>
      <circle cx={x} cy={y} r={r} fill="none" stroke="rgba(160, 190, 255, 0.55)" strokeWidth={1} strokeDasharray="2 4" />
      <g className="zone-storm-drift">
        {puffs.map(([dx, dy, k], i) => (
          <circle key={i} cx={x + dx * s} cy={y + dy * s} r={k * s} fill="rgba(60, 66, 84, 0.38)" />
        ))}
      </g>
    </g>
  );
}

function Lightning({ fx, w, h }: { fx: Extract<Fx, { kind: 'lightning' }>; w: number; h: number }) {
  const shapes = useMemo(() => {
    const rand = seeded(fx.seed);
    const [x1, y1, x2, y2] = [cpx(fx.from.x), cpx(fx.from.y), cpx(fx.to.x), cpx(fx.to.y)];
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ang = Math.atan2(y2 - y1, x2 - x1);
    return [0, 1, 2].map(() => {
      const main = jagged(rand, x1, y1, x2, y2, 7 * PX * 0.9, 1.6 * PX);
      /* Forks: a few short, crooked spurs off the main bolt, angled on along its way. */
      const forks: string[] = [];
      const count = 2 + Math.floor(rand() * Math.min(4, len / (12 * PX)));
      for (let k = 0; k < count; k++) {
        const [fx0, fy0] = main[1 + Math.floor(rand() * Math.max(1, main.length - 2))]!;
        const a = ang + (rand() < 0.5 ? -1 : 1) * (0.35 + rand() * 0.6);
        const l = (4 + rand() * 9) * PX;
        forks.push(pathOf(jagged(rand, fx0, fy0, fx0 + Math.cos(a) * l, fy0 + Math.sin(a) * l, 2.5 * PX, 0.9 * PX)));
      }
      return { main: pathOf(main), forks };
    });
  }, [fx.seed, fx.from.x, fx.from.y, fx.to.x, fx.to.y]);
  const t = { animationDuration: `${fx.duration}ms`, animationDelay: `${fx.delay}ms` };
  return (
    /* Hidden until its moment: a later leap (Chain Lightning) must not show while it waits. */
    <g pointerEvents="none" className="fx-lightning fx-wait" style={{ animationDelay: `${fx.delay}ms` }}>
      {!fx.dim && <rect x={0} y={0} width={w} height={h} className="fx-flash" style={t} />}
      {shapes.map((s, i) => (
        <g key={i} className={`fx-zap fx-zap-${i}`} style={t}>
          <path d={s.main} className="zap-glow" />
          {s.forks.map((f, k) => (
            <path key={k} d={f} className="zap-fork" />
          ))}
          <path
            d={s.main}
            className="zap-body"
            pathLength={1}
            style={i === 0 ? { animationDuration: `${STRIKE_MS}ms`, animationDelay: `${fx.delay}ms` } : undefined}
          />
          <path d={s.main} className="zap-core" />
        </g>
      ))}
      <circle cx={cpx(fx.to.x)} cy={cpx(fx.to.y)} r={1.6 * PX} className="zap-end" style={{ animationDelay: `${fx.delay + STRIKE_MS}ms` }} />
      {fx.hits.map((p, i) => (
        <g key={i} transform={`translate(${cpx(p.x)} ${cpx(p.y)})`}>
          <circle r={2.2 * PX} className="zap-spark" style={{ animationDelay: `${fx.delay + STRIKE_MS}ms` }} />
        </g>
      ))}
    </g>
  );
}

/**
 * True once a time has passed. A filtered group that has faded out is taken
 * away with it: Chromium can leave a dark mark where one faded.
 */
function useLapsed(ms: number) {
  const [lapsed, setLapsed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLapsed(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return lapsed;
}

/**
 * A jet down a line: a geyser of acid (or a gout of flame) shot from the
 * mouth. Gobbets of it appear one after another from the mouth outward, so
 * the stream races to its far end, thickening as it goes and wobbling under
 * a turbulence filter; drops spray off its sides and splash where it lands.
 * It leaves pools that bubble (acid) or scorch (fire), with fumes or smoke
 * rising, and a splash on everyone it drenched.
 */
function Jet({ fx }: { fx: Extract<Fx, { kind: 'jet' }> }) {
  const [x0, y0, x1, y1] = [cpx(fx.from.x), cpx(fx.from.y), cpx(fx.to.x), cpx(fx.to.y)];
  const L = Math.max(PX, Math.hypot(x1 - x0, y1 - y0));
  const [ux, uy] = [(x1 - x0) / L, (y1 - y0) / L];
  const deg = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
  const parts = useMemo(() => {
    const rand = seeded(fx.seed);
    /* Half-width of the stream at a distance along it: narrow at the mouth, spreading out. */
    const half = (d: number) => (0.7 + 1.6 * (d / L)) * PX;
    const step = 0.55 * PX;
    const blobs = Array.from({ length: Math.ceil(L / step) + 1 }, (_, k) => {
      const d = Math.min(L, k * step);
      const hw = half(d);
      return { d, off: (rand() - 0.5) * hw * 0.5, r: hw * (0.75 + rand() * 0.4), lag: Math.round((JET_REACH_MS * d) / L), drift: 4 + rand() * 10 };
    });
    const drops = Array.from({ length: Math.round(10 + L / (2 * PX)) }, () => {
      const d = rand() * L;
      const side = rand() < 0.5 ? -1 : 1;
      return {
        d,
        off: side * half(d) * 0.8,
        ex: (4 + rand() * 18) * 1,
        ey: side * (6 + rand() * 22),
        size: 0.9 + rand() * 1.8,
        lag: Math.round((JET_REACH_MS * d) / L) + Math.round(rand() * 120),
        ms: 450 + Math.round(rand() * 450),
      };
    });
    /* Splash where it lands: thrown forward and wide. */
    const splash = Array.from({ length: 18 }, () => {
      const a = (rand() - 0.5) * Math.PI * 1.3;
      const dist = (1.5 + rand() * 3.5) * PX;
      return { ex: Math.cos(a) * dist, ey: Math.sin(a) * dist, size: 1 + rand() * 2.2, ms: 500 + Math.round(rand() * 500), lag: Math.round(rand() * 80) };
    });
    /* Pools along the far half and at the end, in map coordinates. */
    const poolCount = 3 + Math.floor(L / (8 * PX));
    const pools = Array.from({ length: poolCount }, (_, k) => {
      const d = L * (0.35 + (0.65 * (k + 1)) / poolCount) - rand() * PX;
      const hw = half(d);
      return {
        x: x0 + ux * d - uy * (rand() - 0.5) * hw,
        y: y0 + uy * d + ux * (rand() - 0.5) * hw,
        rx: hw * (0.9 + rand() * 0.6),
        ry: hw * (0.6 + rand() * 0.4),
        lag: Math.round((JET_REACH_MS * d) / L),
      };
    });
    const bubbles = pools.flatMap((p) =>
      Array.from({ length: 3 }, () => ({
        x: p.x + (rand() - 0.5) * p.rx,
        y: p.y + (rand() - 0.5) * p.ry,
        r: 0.5 * PX + rand() * 0.5 * PX,
        lag: p.lag + 200 + Math.round(rand() * 900),
      })),
    );
    const fumes = Array.from({ length: 5 + Math.floor(L / (6 * PX)) }, () => {
      const d = L * (0.2 + rand() * 0.8);
      return {
        x: x0 + ux * d,
        y: y0 + uy * d,
        r: (1.4 + rand() * 1.6) * PX,
        rise: (2 + rand() * 3) * PX,
        lag: Math.round((JET_REACH_MS * d) / L) + 150 + Math.round(rand() * 300),
      };
    });
    return { blobs, drops, splash, pools, bubbles, fumes };
  }, [fx.seed, L, x0, y0, ux, uy]);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  const wobble = `jet-wobble-${fx.id}`;
  const poured = useLapsed(fx.delay + JET_REACH_MS + 1000);
  return (
    <g pointerEvents="none" className={`fx-jet jet-${fx.element}`}>
      <defs>
        <filter id={wobble} x="-20%" y="-60%" width="140%" height="220%">
          <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves={2} seed={fx.seed % 1000} />
          <feDisplacementMap in="SourceGraphic" scale={PX * 1.4} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
      {/* What it leaves: pools and their bubbles, under the stream. */}
      {parts.pools.map((p, i) => (
        <ellipse
          key={i}
          cx={p.x}
          cy={p.y}
          rx={p.rx}
          ry={p.ry}
          transform={`rotate(${deg} ${p.x} ${p.y})`}
          className="jet-pool"
          style={at(p.lag, fx.duration - p.lag)}
        />
      ))}
      {parts.bubbles.map((b, i) => (
        <circle key={i} cx={b.x} cy={b.y} r={b.r} className="jet-bubble" style={at(b.lag)} />
      ))}
      <g transform={`translate(${x0} ${y0}) rotate(${deg})`}>
        {!poured && (
          <g filter={`url(#${wobble})`}>
            {parts.blobs.map((b, i) => (
              <circle
                key={`o${i}`}
                cx={b.d}
                cy={b.off}
                r={b.r}
                className="jet-blob jet-outer"
                style={{ '--drift': `${b.drift}px`, ...at(b.lag) } as React.CSSProperties}
              />
            ))}
            {parts.blobs.map((b, i) => (
              <circle
                key={`m${i}`}
                cx={b.d}
                cy={b.off * 0.6}
                r={b.r * 0.62}
                className="jet-blob jet-mid"
                style={{ '--drift': `${b.drift}px`, ...at(b.lag + 20) } as React.CSSProperties}
              />
            ))}
            {parts.blobs.map((b, i) => (
              <circle
                key={`c${i}`}
                cx={b.d}
                cy={b.off * 0.3}
                r={b.r * 0.28}
                className="jet-blob jet-core"
                style={{ '--drift': `${b.drift}px`, ...at(b.lag + 40) } as React.CSSProperties}
              />
            ))}
          </g>
        )}
        {parts.drops.map((d, i) => (
          <circle
            key={i}
            cx={d.d}
            cy={d.off}
            r={d.size}
            className="jet-drop"
            style={{ '--ex': `${d.ex}px`, '--ey': `${d.ey}px`, ...at(d.lag, d.ms) } as React.CSSProperties}
          />
        ))}
        <g transform={`translate(${L} 0)`}>
          <circle r={2.2 * PX} className="jet-burst" style={at(JET_REACH_MS - 30)} />
          {parts.splash.map((s, i) => (
            <circle
              key={i}
              r={s.size}
              className="jet-drop"
              style={{ '--ex': `${s.ex}px`, '--ey': `${s.ey}px`, ...at(JET_REACH_MS + s.lag, s.ms) } as React.CSSProperties}
            />
          ))}
        </g>
      </g>
      {parts.fumes.map((f, i) => (
        <circle key={i} cx={f.x} cy={f.y} r={f.r} className="jet-fume" style={{ '--rise': `${-f.rise}px`, ...at(f.lag) } as React.CSSProperties} />
      ))}
      {fx.hits.map((p, i) => {
        const d = (cpx(p.x) - x0) * ux + (cpx(p.y) - y0) * uy;
        return (
          <g key={i} transform={`translate(${cpx(p.x)} ${cpx(p.y)})`}>
            <circle r={2.6 * PX} className="jet-drench" style={at(Math.round((JET_REACH_MS * Math.max(0, d)) / L))} />
          </g>
        );
      })}
    </g>
  );
}

/**
 * A blast filling a cone: a wedge of cold (or flame, or poison) sweeps out
 * from the caster to the cone's far edge, wobbling, with streaks racing
 * along it and shards of ice (embers, puffs of gas) flung out to the edge.
 * Behind it, frost (a scorch, a haze) lies over the cone and fades; each
 * creature caught in it bursts with ice (flame, gas).
 */
/**
 * Burning Hands' beams, as fractions of the cone's half angle: the first
 * sweeps edge to edge (what burns is timed by it), a second back the other
 * way, a third slower through the middle.
 */
const FIRE_BEAMS = [
  { from: -1, to: 1, width: 0.11, lag: 0, ms: FIRE_SWEEP_MS + 200 },
  { from: 0.9, to: -0.9, width: 0.09, lag: 120, ms: FIRE_SWEEP_MS + 80 },
  { from: -0.4, to: 0.6, width: 0.14, lag: 60, ms: FIRE_SWEEP_MS + 160 },
];

function ConeBlast({ fx }: { fx: Extract<Fx, { kind: 'cone' }> }) {
  const [x0, y0, x1, y1] = [cpx(fx.from.x), cpx(fx.from.y), cpx(fx.to.x), cpx(fx.to.y)];
  const L = Math.max(PX, Math.hypot(x1 - x0, y1 - y0));
  const deg = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
  /* The 5e cone: as wide as it is long, so half as wide either side. */
  const wedge = `M0 0 L${L} ${-L / 2} Q${L * 1.08} 0 ${L} ${L / 2} Z`;
  const parts = useMemo(() => {
    const rand = seeded(fx.seed);
    const start = fx.startFt * PX;
    const inCone = () => {
      const d = start + rand() * (L - start);
      return { d, off: (rand() - 0.5) * d * 0.95 };
    };
    const streaks = Array.from({ length: 14 }, () => {
      const a = (rand() - 0.5) * 0.9;
      const l = L * (0.55 + rand() * 0.45);
      return { x2: Math.cos(a) * l, y2: Math.sin(a) * l, lag: Math.round(rand() * 120), w: 0.8 + rand() * 1.6 };
    });
    const bits = Array.from({ length: Math.round(24 + L / (1.5 * PX)) }, () => {
      const p = inCone();
      const s0 = start * (0.6 + rand() * 0.4);
      return {
        x: s0,
        y: (rand() - 0.5) * s0 * 0.6,
        ex: p.d - s0,
        ey: p.off,
        size: (fx.element === 'poison' ? 1.2 + rand() * 1.4 : 0.25 + rand() * 0.45) * PX,
        spin: Math.round((rand() - 0.5) * 540),
        /* Fire throws sparks the whole time its beams sweep. */
        lag: Math.round(rand() * (fx.element === 'fire' ? FIRE_SWEEP_MS * 1.3 : 160)),
        ms: Math.round((fx.element === 'poison' ? 900 : 380) + rand() * 400),
      };
    });
    const crystals = Array.from({ length: Math.round(8 + L / (3 * PX)) }, () => {
      const p = inCone();
      return { x: p.d, y: p.off, r: (0.6 + rand() * 1.1) * PX, rot: Math.round(rand() * 60), lag: Math.round((CONE_REACH_MS * p.d) / L) };
    });
    return { streaks, bits, crystals };
  }, [fx.seed, fx.element, fx.startFt, L]);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  const grad = `cone-grad-${fx.id}`;
  const wobble = `cone-wobble-${fx.id}`;
  const swept = useLapsed(fx.delay + 1700);
  /* A six-pointed ice star (frost burst), or a plain round burst. */
  const star = (r: number) =>
    Array.from({ length: 6 }, (_, k) => {
      const a = (k * Math.PI) / 3;
      return `M0 0 L${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
    }).join(' ');
  return (
    <g pointerEvents="none" className={`fx-cone cone-${fx.element}`}>
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" className="cone-stop-core" />
          <stop offset="0.45" className="cone-stop-mid" />
          <stop offset="1" className="cone-stop-edge" />
        </linearGradient>
        {/* A flame's colours from the hand out: white-hot, yellow, orange, a red fringe fading away. */}
        <linearGradient id={`${grad}-flame`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff4b8" stopOpacity="0.95" />
          <stop offset="0.12" stopColor="#ffb02a" stopOpacity="0.95" />
          <stop offset="0.4" stopColor="#ff6410" stopOpacity="0.9" />
          <stop offset="0.75" stopColor="#d02c08" stopOpacity="0.65" />
          <stop offset="1" stopColor="#8a1a05" stopOpacity="0" />
        </linearGradient>
        <filter id={wobble} x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={fx.seed % 1000} />
          <feDisplacementMap in="SourceGraphic" scale={PX * 1.6} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
      <g transform={`translate(${x0} ${y0}) rotate(${deg})`}>
        {/* What lingers: frost, a scorch, or a haze. */}
        <path d={wedge} className="cone-residue" style={at(CONE_REACH_MS - 60, fx.duration - CONE_REACH_MS)} />
        {fx.element === 'cold' &&
          parts.crystals.map((c, i) => (
            <path key={i} d={star(c.r)} transform={`translate(${c.x} ${c.y}) rotate(${c.rot})`} className="cone-crystal" style={at(c.lag + 80)} />
          ))}
        {/* The blast: for fire, beams of flame sweeping slowly across the cone; for the rest, a flash filling it. */}
        {!swept && fx.element === 'fire' && (
          <g filter={`url(#${wobble})`}>
            {FIRE_BEAMS.map((b, i) => {
              const w = L * b.width;
              /* A tongue of flame: widening out, then licking round to a tip at the cone's far edge. */
              const beam = `M0 0 Q${L * 0.5} ${-w * 0.9} ${L * 0.8} ${-w} Q${L * 1.02} ${-w * 0.55} ${L * 1.06} 0 Q${L * 1.02} ${w * 0.55} ${L * 0.8} ${w} Q${L * 0.5} ${w * 0.9} 0 0 Z`;
              return (
                <g
                  key={i}
                  className="fire-beam"
                  style={{ '--a0': `${b.from * CONE_HALF_DEG}deg`, '--a1': `${b.to * CONE_HALF_DEG}deg`, ...at(b.lag, b.ms) } as React.CSSProperties}
                >
                  <path d={beam} fill={`url(#${grad}-flame)`} className="fire-beam-body" style={at(b.lag, b.ms)} />
                  {/* Scaled in a group of its own: the flicker's CSS transform would replace a transform on the path. */}
                  <g transform="scale(0.6 0.28)">
                    <path d={beam} className="fire-beam-core" style={at(b.lag, b.ms)} />
                  </g>
                </g>
              );
            })}
          </g>
        )}
        {!swept && fx.element !== 'fire' && (
          <g filter={`url(#${wobble})`}>
            <path d={wedge} fill={`url(#${grad})`} className="cone-sweep" style={at(0)} />
          </g>
        )}
        {fx.element === 'cold' &&
          parts.streaks.map((s, i) => (
            <line key={i} x1={0} y1={0} x2={s.x2} y2={s.y2} pathLength={1} strokeWidth={s.w} className="cone-streak" style={at(s.lag)} />
          ))}
        {parts.bits.map((b, i) =>
          fx.element === 'cold' ? (
            <g key={i} transform={`translate(${b.x} ${b.y})`}>
              <path
                d={`M0 ${-b.size} L${b.size * 0.45} 0 L0 ${b.size} L${-b.size * 0.45} 0 Z`}
                className="cone-bit"
                style={{ '--ex': `${b.ex}px`, '--ey': `${b.ey}px`, '--spin': `${b.spin}deg`, ...at(b.lag, b.ms) } as React.CSSProperties}
              />
            </g>
          ) : (
            <circle
              key={i}
              cx={b.x}
              cy={b.y}
              r={b.size}
              className="cone-bit"
              style={{ '--ex': `${b.ex}px`, '--ey': `${b.ey}px`, '--spin': '0deg', ...at(b.lag, b.ms) } as React.CSSProperties}
            />
          ),
        )}
      </g>
      {fx.hits.map((p, i) => {
        const d = Math.hypot(cpx(p.x) - x0, cpx(p.y) - y0);
        const off = (((Math.atan2(cpx(p.y) - y0, cpx(p.x) - x0) * 180) / Math.PI - deg + 540) % 360) - 180;
        const lag = fx.element === 'fire' ? fireSweepAt(off) : Math.round(CONE_REACH_MS * Math.min(1, d / L));
        return (
          <g key={i} transform={`translate(${cpx(p.x)} ${cpx(p.y)})`}>
            <circle r={2.4 * PX} className="cone-hit" style={at(lag)} />
            {fx.element === 'cold' && <path d={star(2.8 * PX)} className="cone-hit-star" style={at(lag)} />}
          </g>
        );
      })}
    </g>
  );
}

/**
 * A whirlpool (Maelstrom): dark sea water opens over the sphere, foam arms
 * wind in to the eye and spin faster, flecks of foam are dragged round and
 * down, spray flies off the rim, and each creature caught is pulled in.
 */
function Whirl({ fx }: { fx: Extract<Fx, { kind: 'whirl' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const R = fx.radiusFt * PX;
  const parts = useMemo(() => {
    const rand = seeded(fx.seed);
    /* Arms of foam, each winding in from the rim to the eye. */
    const arms = Array.from({ length: 5 }, (_, k) => {
      const a0 = (k * 2 * Math.PI) / 5 + rand() * 0.4;
      const turns = 1 + rand() * 0.35;
      const pts = Array.from({ length: 37 }, (_, i) => {
        const t = i / 36;
        const r = R * (0.97 - 0.88 * t);
        const a = a0 + t * turns * 2 * Math.PI;
        return `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
      });
      return { d: `M${pts.join(' L')}`, w: 2 + rand() * 3 };
    });
    const foam = Array.from({ length: Math.round(24 + R / 6) }, () => {
      const r = R * (0.3 + rand() * 0.68);
      return { a: Math.round(rand() * 360), r, size: 1 + rand() * 2.4, lag: Math.round(rand() * 700), ms: 1100 + Math.round(rand() * 800) };
    });
    const spray = Array.from({ length: 18 }, () => {
      const a = rand() * 2 * Math.PI;
      const d = (0.6 + rand() * 1.6) * PX;
      return {
        x: Math.cos(a) * R,
        y: Math.sin(a) * R,
        ex: Math.cos(a) * d,
        ey: Math.sin(a) * d - PX,
        size: 1 + rand() * 1.8,
        lag: 150 + Math.round(rand() * 900),
      };
    });
    return { arms, foam, spray };
  }, [fx.seed, R]);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  const water = `whirl-water-${fx.id}`;
  const churn = `whirl-churn-${fx.id}`;
  const stilled = useLapsed(fx.delay + fx.duration - 40);
  return (
    <g pointerEvents="none" className="fx-whirl">
      <defs>
        <radialGradient id={water}>
          <stop offset="0" stopColor="#020f1c" />
          <stop offset="0.3" stopColor="#0a3654" />
          <stop offset="0.72" stopColor="#1c7193" stopOpacity="0.85" />
          <stop offset="1" stopColor="#62c6da" stopOpacity="0.1" />
        </radialGradient>
        <filter id={churn} x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves={2} seed={fx.seed % 1000} />
          <feDisplacementMap in="SourceGraphic" scale={Math.max(6, R * 0.1)} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
      <g transform={`translate(${x} ${y})`}>
        {!stilled && (
          <g className="whirl-pool" style={at(0, fx.duration)}>
            <g filter={`url(#${churn})`}>
              <circle r={R} fill={`url(#${water})`} />
              <g className="whirl-spin" style={at(0, fx.duration)}>
                <circle r={R * 0.93} className="whirl-rim" />
                {parts.arms.map((a, i) => (
                  <path key={i} d={a.d} strokeWidth={a.w} className="whirl-arm" />
                ))}
              </g>
            </g>
            <circle r={R * 0.12} className="whirl-eye" />
          </g>
        )}
        {parts.foam.map((f, i) => (
          <g key={i} className="whirl-orbit" style={{ '--a': `${f.a}deg`, ...at(f.lag, f.ms) } as React.CSSProperties}>
            <circle cx={f.r} r={f.size} className="whirl-foam" style={{ '--r': `${-f.r * 0.85}px`, ...at(f.lag, f.ms) } as React.CSSProperties} />
          </g>
        ))}
        {parts.spray.map((s, i) => (
          <circle
            key={i}
            cx={s.x}
            cy={s.y}
            r={s.size}
            className="whirl-spray"
            style={{ '--ex': `${s.ex}px`, '--ey': `${s.ey}px`, ...at(s.lag) } as React.CSSProperties}
          />
        ))}
      </g>
      {fx.hits.map((p, i) => (
        <g key={i} transform={`translate(${cpx(p.x)} ${cpx(p.y)})`}>
          <circle r={2.6 * PX} className="whirl-hit" style={at(WHIRL_REACH_MS)} />
          <circle r={2.6 * PX} className="whirl-hit" style={at(WHIRL_REACH_MS + 260)} />
        </g>
      ))}
    </g>
  );
}

/**
 * A wave of pearl-light (Pearl Tide): a shimmering ring rolls out from the
 * caster, and as it reaches each creature it heals, pearl-light blooms
 * there, pearls rise and glints twinkle.
 */
function Tide({ fx }: { fx: Extract<Fx, { kind: 'tide' }> }) {
  const [x0, y0] = [cpx(fx.from.x), cpx(fx.from.y)];
  const R = fx.reachFt * PX;
  const rolls = Math.round(fx.reachFt * TIDE_MS_PER_FT);
  const parts = useMemo(() => {
    const rand = seeded(fx.seed);
    return fx.hits.map(() => ({
      pearls: Array.from({ length: 7 }, () => ({
        x: (rand() - 0.5) * 3 * PX,
        y: (rand() - 0.2) * 1.5 * PX,
        rise: (1.5 + rand() * 2.5) * PX,
        size: 1.6 + rand() * 1.8,
        lag: Math.round(rand() * 450),
      })),
      glints: Array.from({ length: 5 }, () => ({
        x: (rand() - 0.5) * 4 * PX,
        y: (rand() - 0.5) * 4 * PX,
        size: 3 + rand() * 4,
        lag: Math.round(rand() * 700),
      })),
    }));
  }, [fx.seed, fx.hits]);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  const wave = `tide-wave-${fx.id}`;
  const glow = `tide-glow-${fx.id}`;
  const glint = (r: number) => `M0 ${-r} Q0 0 ${r} 0 Q0 0 0 ${r} Q0 0 ${-r} 0 Q0 0 0 ${-r} Z`;
  return (
    <g pointerEvents="none" className="fx-tide">
      <defs>
        <radialGradient id={wave}>
          {/* A crest about 3 ft deep, whatever the reach. */}
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset={Math.max(0, 1 - (3 * PX) / R)} stopColor="#cfeef4" stopOpacity="0" />
          <stop offset={Math.max(0, 1 - (1.6 * PX) / R)} stopColor="#f1d9ee" stopOpacity="0.45" />
          <stop offset={Math.max(0, 1 - (0.6 * PX) / R)} stopColor="#fffaf2" stopOpacity="0.85" />
          <stop offset="1" stopColor="#bfeaf2" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={glow}>
          <stop offset="0" stopColor="#fffdf8" stopOpacity="0.95" />
          <stop offset="0.45" stopColor="#f5e6f3" stopOpacity="0.6" />
          <stop offset="0.75" stopColor="#d9f1f5" stopOpacity="0.3" />
          <stop offset="1" stopColor="#d9f1f5" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform={`translate(${x0} ${y0})`}>
        <circle r={R} fill={`url(#${wave})`} className="tide-wave" style={at(0, rolls)} />
        <circle r={R * 0.94} fill={`url(#${wave})`} className="tide-wave tide-wave-after" style={at(140, rolls)} />
        <circle r={R} className="tide-crest" style={at(0, rolls)} />
      </g>
      {fx.hits.map((h, i) => (
        <g key={i} transform={`translate(${cpx(h.at.x)} ${cpx(h.at.y)})`}>
          <circle r={3 * PX} fill={`url(#${glow})`} className="tide-bloom" style={at(h.lag)} />
          <circle r={2.4 * PX} className="tide-ripple" style={at(h.lag + 60)} />
          {parts[i]?.pearls.map((p, k) => (
            <g key={k} transform={`translate(${p.x} ${p.y})`}>
              <g className="tide-pearl" style={{ '--rise': `${-p.rise}px`, ...at(h.lag + 120 + p.lag) } as React.CSSProperties}>
                <circle r={p.size} className="tide-pearl-body" />
                <circle cx={-p.size * 0.35} cy={-p.size * 0.35} r={p.size * 0.35} className="tide-pearl-shine" />
              </g>
            </g>
          ))}
          {parts[i]?.glints.map((g, k) => (
            <path key={k} d={glint(g.size)} transform={`translate(${g.x} ${g.y})`} className="tide-glint" style={at(h.lag + 200 + g.lag)} />
          ))}
        </g>
      ))}
    </g>
  );
}

/**
 * A hailstorm (Ice Storm): the storm's shadow darkens the area and heavy
 * stones hammer down over it, each streaking in, slamming into the ground
 * and shattering, and lying as ice that melts away. Each creature caught is
 * struck by stones of its own, with a heavy thud.
 */
function Hail({ fx }: { fx: Extract<Fx, { kind: 'hail' }> }) {
  const [x, y] = [cpx(fx.at.x), cpx(fx.at.y)];
  const R = fx.radiusFt * PX;
  const stones = useMemo(() => {
    const rand = seeded(fx.seed);
    /* The wind drives every stone the same way, give or take. */
    const wind = -0.35 + rand() * 0.2;
    const stone = (px: number, py: number, lag: number, big: number) => {
      const h = (5 + rand() * 4) * PX;
      return {
        x: px,
        y: py,
        sx: Math.round(wind * h + (rand() - 0.5) * PX),
        sy: Math.round(-h),
        r: big * (3 + rand() * 2.2),
        lag,
        rest: rand() < 0.55,
        shards: Array.from({ length: 4 }, () => {
          const a = rand() * Math.PI * 2;
          const d = (0.8 + rand() * 1.4) * PX;
          return { ex: Math.round(Math.cos(a) * d), ey: Math.round(Math.sin(a) * d) };
        }),
      };
    };
    const n = Math.round(20 + (R * R) / 900);
    const all = Array.from({ length: n }, () => {
      const a = rand() * Math.PI * 2;
      const d = R * Math.sqrt(rand()) * 0.95;
      return stone(Math.cos(a) * d, Math.sin(a) * d, Math.round(80 + rand() * 1150), 1);
    });
    /* Stones meant for the creatures caught, bigger, the first soon after the storm breaks. */
    for (const p of fx.hits)
      for (let k = 0; k < 3; k++)
        all.push(
          stone(
            cpx(p.x) - x + (rand() - 0.5) * 2 * PX,
            cpx(p.y) - y + (rand() - 0.5) * 2 * PX,
            k === 0 ? HAIL_FIRST_MS : HAIL_FIRST_MS + 250 + Math.round(rand() * 700),
            1.4,
          ),
        );
    return all;
  }, [fx.seed, fx.hits, R, x, y]);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${fx.delay + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  const shade = `hail-shade-${fx.id}`;
  return (
    <g pointerEvents="none" className="fx-hail">
      <defs>
        <radialGradient id={shade}>
          <stop offset="0" stopColor="#1d2a3a" stopOpacity="0.5" />
          <stop offset="0.75" stopColor="#24364a" stopOpacity="0.38" />
          <stop offset="1" stopColor="#2c4258" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform={`translate(${x} ${y})`}>
        <circle r={R * 1.08} fill={`url(#${shade})`} className="hail-shade" style={at(0, fx.duration - 300)} />
        <circle r={R} className="hail-frost" style={at(400, fx.duration - 400)} />
        {stones.map((s, i) => (
          <g key={i} transform={`translate(${s.x} ${s.y})`}>
            {s.rest && <ellipse rx={s.r * 1.1} ry={s.r * 0.8} className="hail-rest" style={at(s.lag + HAIL_FALL_MS, fx.duration - s.lag - HAIL_FALL_MS)} />}
            <line x1={s.sx} y1={s.sy} x2={0} y2={0} pathLength={1} className="hail-streak" style={at(s.lag, HAIL_FALL_MS + 60)} />
            <g className="hail-stone" style={{ '--sx': `${s.sx}px`, '--sy': `${s.sy}px`, ...at(s.lag, HAIL_FALL_MS + 80) } as React.CSSProperties}>
              <circle r={s.r} className="hail-stone-body" />
              <circle cx={-s.r * 0.3} cy={-s.r * 0.3} r={s.r * 0.4} className="hail-stone-shine" />
            </g>
            <circle r={s.r * 2.4} className="hail-pop" style={at(s.lag + HAIL_FALL_MS)} />
            {s.shards.map((d, k) => (
              <circle
                key={k}
                r={s.r * 0.35}
                className="hail-shard"
                style={{ '--ex': `${d.ex}px`, '--ey': `${d.ey}px`, ...at(s.lag + HAIL_FALL_MS) } as React.CSSProperties}
              />
            ))}
          </g>
        ))}
      </g>
      {fx.hits.map((p, i) => (
        <g key={i} transform={`translate(${cpx(p.x)} ${cpx(p.y)})`}>
          <circle r={2.8 * PX} className="hail-thud" style={at(HAIL_FIRST_MS + HAIL_FALL_MS)} />
        </g>
      ))}
    </g>
  );
}

/**
 * A fireball: a bead of fire streaks to the point trailing sparks, then
 * bursts. A white-hot core, a churning ball of flame swelling to the
 * sphere's edge, billows rolling out, a shock ring, embers thrown wide,
 * an orange flash over the map, smoke rising after, and a scorch that
 * fades. Flames lick at each creature caught in it.
 */
function Fireball({ fx, w, h }: { fx: Extract<Fx, { kind: 'fireball' }>; w: number; h: number }) {
  const [x0, y0, x, y] = [cpx(fx.from.x), cpx(fx.from.y), cpx(fx.at.x), cpx(fx.at.y)];
  const r = fx.radiusFt * PX;
  const boom = fx.delay + fx.fly;
  const parts = useMemo(() => {
    const rand = seeded(fx.seed);
    const billows = Array.from({ length: 9 }, (_, k) => {
      const a = (k / 9) * Math.PI * 2 + rand() * 0.5;
      const d = r * (0.35 + rand() * 0.3);
      return { cx: Math.cos(a) * d, cy: Math.sin(a) * d, r: r * (0.32 + rand() * 0.18), lag: Math.round(rand() * 160) };
    });
    const embers = Array.from({ length: 26 }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * (0.8 + rand() * 0.8);
      return {
        ex: Math.cos(a) * d,
        ey: Math.sin(a) * d - r * 0.15,
        size: 1.5 + rand() * 2.5,
        ms: 600 + Math.round(rand() * 700),
        lag: Math.round(rand() * 120),
      };
    });
    const smoke = Array.from({ length: 6 }, () => {
      const a = rand() * Math.PI * 2;
      const d = r * rand() * 0.6;
      return { cx: Math.cos(a) * d, cy: Math.sin(a) * d, r: r * (0.35 + rand() * 0.25), lag: 250 + Math.round(rand() * 300) };
    });
    return { billows, embers, smoke };
  }, [fx.seed, r]);
  const at = (ms: number, dur?: number) => ({ animationDelay: `${boom + ms}ms`, ...(dur ? { animationDuration: `${dur}ms` } : {}) });
  const churn = `fb-churn-${fx.id}`;
  const fire = `fb-fire-${fx.id}`;
  return (
    <g pointerEvents="none" className="fx-fireball">
      <defs>
        <radialGradient id={fire}>
          <stop offset="0" stopColor="#fffbe8" />
          <stop offset="0.25" stopColor="#ffe27a" />
          <stop offset="0.55" stopColor="#ff9a1f" />
          <stop offset="0.82" stopColor="#d8380f" stopOpacity="0.9" />
          <stop offset="1" stopColor="#7a1200" stopOpacity="0" />
        </radialGradient>
        <filter id={churn} x="-40%" y="-40%" width="180%" height="180%">
          <feTurbulence type="fractalNoise" baseFrequency={(1.8 / Math.max(r, 20)).toFixed(4)} numOctaves={2} seed={fx.seed % 1000} />
          <feDisplacementMap in="SourceGraphic" scale={Math.round(r * 0.35)} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
      {/* The bead and its trail. */}
      <line
        x1={x0}
        y1={y0}
        x2={x}
        y2={y}
        className="fb-trail"
        pathLength={1}
        style={{ animationDuration: `${fx.fly + 260}ms`, animationDelay: `${fx.delay}ms` }}
      />
      <g transform={`translate(${x0} ${y0})`}>
        <g
          className="fb-bead"
          style={{ '--dx': `${x - x0}px`, '--dy': `${y - y0}px`, animationDuration: `${fx.fly}ms`, animationDelay: `${fx.delay}ms` } as React.CSSProperties}
        >
          <circle r={9} className="fb-bead-glow" />
          <circle r={4.5} className="fb-bead-core" />
        </g>
      </g>
      {/* The burst. */}
      <rect x={0} y={0} width={w} height={h} className="fb-flash" style={at(0)} />
      <g transform={`translate(${x} ${y})`}>
        <circle r={r * 0.85} className="fb-scorch" style={at(150, fx.duration - fx.fly)} />
        <g filter={`url(#${churn})`}>
          <circle r={r} fill={`url(#${fire})`} className="fb-ball" style={at(0)} />
          {parts.billows.map((b, i) => (
            <circle key={i} cx={b.cx} cy={b.cy} r={b.r} fill={`url(#${fire})`} className="fb-billow" style={at(60 + b.lag)} />
          ))}
        </g>
        <circle r={r * 0.4} className="fb-core" style={at(0)} />
        <circle r={r} className="fb-ring" style={at(0)} />
        {parts.smoke.map((m, i) => (
          <circle key={i} cx={m.cx} cy={m.cy} r={m.r} className="fb-smoke" style={at(m.lag)} />
        ))}
        {parts.embers.map((e, i) => (
          <circle
            key={i}
            r={e.size}
            className="fb-ember"
            style={{ '--ex': `${e.ex}px`, '--ey': `${e.ey}px`, ...at(40 + e.lag, e.ms) } as React.CSSProperties}
          />
        ))}
      </g>
      {fx.hits.map((p, i) => (
        <g key={i} transform={`translate(${cpx(p.x)} ${cpx(p.y)})`}>
          <circle r={2.4 * PX} className="fb-lick" style={at(80)} />
        </g>
      ))}
    </g>
  );
}

/** One sword, its blades crossing at the origin: point up, hilt below. */
const SWORD = (
  <>
    <path d="M-2.2 14 L-2.2 -20 L0 -27 L2.2 -20 L2.2 14 Z" className="clash-blade" />
    <path d="M0 -24 L0 12" className="clash-fuller" />
    <rect x={-8} y={14} width={16} height={3.2} rx={1.2} className="clash-guard" />
    <rect x={-1.7} y={17.2} width={3.4} height={8.5} rx={1} className="clash-grip" />
    <circle cx={0} cy={27.5} r={2.6} className="clash-guard" />
  </>
);

/**
 * Swords crossing over the creature a melee attack is aimed at: they swing
 * in from either side, meet with a spark (red and gold on a critical, a
 * dull glance on a miss), and fade, with a ring drawn round the target.
 */
function Clash({ fx }: { fx: Extract<Fx, { kind: 'clash' }> }) {
  const k = Math.max(1, (fx.sizeFt * PX * 1.4) / 52);
  const t = { animationDelay: `${fx.delay}ms`, animationDuration: `${fx.duration}ms` };
  const hit = { animationDelay: `${fx.delay + CLASH_HIT_MS}ms` };
  return (
    <g transform={`translate(${cpx(fx.at.x)} ${cpx(fx.at.y)})`} pointerEvents="none" className={`fx-clash clash-${fx.outcome}`}>
      <circle r={(fx.sizeFt / 2) * PX + 3} className="clash-target" style={t} />
      <g transform={`scale(${k})`}>
        <g className="clash-swords" style={t}>
          <g className="clash-l" style={t}>
            {SWORD}
          </g>
          <g className="clash-r" style={t}>
            {SWORD}
          </g>
        </g>
        <g className="clash-spark" style={hit}>
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2;
            const [l0, l1] = i % 2 ? [5, 12] : [4, 18];
            return <line key={i} x1={Math.cos(a) * l0} y1={Math.sin(a) * l0} x2={Math.cos(a) * l1} y2={Math.sin(a) * l1} />;
          })}
          <circle r={4} />
        </g>
      </g>
    </g>
  );
}

/**
 * A small canvas (a pixel a foot) shown on the floor as a picture, not as
 * the canvas itself: every canvas is a layer of its own that the browser
 * composites at full size, which on a big map in the 3D view is what makes
 * it slow; a picture is painted in with the rest of the floor. The last
 * picture stays up until the new one is ready (no flicker); a stale one is
 * dropped. Returns the effect's cleanup.
 */
function showAsPicture(cv: HTMLCanvasElement, set: (f: (was: string | null) => string | null) => void): () => void {
  let stale = false;
  cv.toBlob((b) => {
    if (!stale) swapPicture(b, set);
  });
  return () => {
    stale = true;
  };
}
function swapPicture(b: Blob | null, set: (f: (was: string | null) => string | null) => void) {
  if (!b) return;
  const url = URL.createObjectURL(b);
  set((was) => {
    if (was) setTimeout(() => URL.revokeObjectURL(was), 2000);
    return url;
  });
}

/** A number rising from a creature: damage, healing or a miss; a critical with its burst after it. */
function Floater({ fx, turn }: { fx: Extract<Fx, { kind: 'float' }>; turn?: string }) {
  /* The rise is a CSS transform on the text (and the burst), so the turn goes on a group round it. */
  const crit = fx.tone === 'crit';
  const x = cpx(fx.at.x);
  const y = cpx(fx.at.y) - 16 - fx.rise;
  const style = { animationDelay: `${fx.delay}ms`, animationDuration: `${FLOAT_MS}ms` };
  return (
    <g transform={turn} pointerEvents="none">
      <text x={crit ? x + 2 : x} y={y} textAnchor={crit ? 'end' : 'middle'} className={`fx-float fx-${fx.tone}`} style={style}>
        {fx.text}
      </text>
      {crit && (
        <g transform={`translate(${x + 3} ${y - 21}) scale(0.95)`}>
          <path d={ATK_ICONS.crit} className="fx-float fx-crit-icon" style={style} />
        </g>
      )}
    </g>
  );
}

function Swords({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x - 11} ${y - 11})`} pointerEvents="none">
      <circle cx={11} cy={11} r={12} fill="#fffdf8" stroke="#c23b3b" strokeWidth={2} />
      <path d="M5 5l12 12M17 5L5 17M4 14l4 4M18 14l-4 4" stroke="#c23b3b" strokeWidth={2.2} strokeLinecap="round" fill="none" />
      <title>Provokes an opportunity attack</title>
    </g>
  );
}

/* Right button: moving this far pans the map; a release this soon that moved less than the flick distance is still a click. */
const RIGHT_PAN_PX = 5;
const RIGHT_CLICK_MS = 200;
const RIGHT_FLICK_PX = 10;

/*
 * Cursors for a right click with a token of the viewer's chosen: the arrow
 * (a left click picks), a slash, and what a right click does: footsteps
 * over open ground (move here), crossed blades over a foe (strike it),
 * struck through with no attack left, or where it cannot get to.
 */
const cursorOf = (w: number, svg: string, hot: [number, number], fallback: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='28' viewBox='0 0 ${w} 28'>${svg}</svg>`)}") ${hot[0]} ${hot[1]}, ${fallback}`;
const FEET_SVG =
  "<g fill='#fff' stroke='#111' stroke-width='1.6'><path d='M8.5 3c2.4 0 3.4 2.8 3.4 5.6S10.9 14 8.5 14 5 11.4 5 8.6 6.1 3 8.5 3z'/><rect x='6' y='15.2' width='5' height='4.2' rx='2.1'/><path d='M19.5 8c2.4 0 3.5 2.8 3.5 5.6S21.9 19 19.5 19 16 16.4 16 13.6 17.1 8 19.5 8z'/><rect x='17' y='20.2' width='5' height='4.2' rx='2.1'/></g>";
const ARROW_SVG = "<path d='M2 1.5v19l4.6-4.4 3 7 3.2-1.4-3-6.8h6.4z' fill='#fff' stroke='#111' stroke-width='1.5' stroke-linejoin='round'/>";
const SLASH_SVG =
  "<path d='M19 25L25 3' stroke='#111' stroke-width='4.4' stroke-linecap='round'/><path d='M19 25L25 3' stroke='#fff' stroke-width='2' stroke-linecap='round'/>";
const BLADES_SVG =
  "<g transform='translate(28 3)' fill='none' stroke-linecap='round'><path d='M5 5l12 12M17 5L5 17M4 14l4 4M18 14l-4 4' stroke='#111' stroke-width='5'/><path d='M5 5l12 12M17 5L5 17M4 14l4 4M18 14l-4 4' stroke='#fff' stroke-width='2.4'/></g>";
const BLADES_NO =
  "<line x1='29' y1='25' x2='51' y2='3' stroke='#111' stroke-width='5'/><line x1='29' y1='25' x2='51' y2='3' stroke='#e03131' stroke-width='2.6'/>";
/* A bow drawn, its arrow on the string pointing right. */
const BOW_SVG =
  "<g transform='translate(28 3)' fill='none' stroke-linecap='round' stroke-linejoin='round'><path d='M8 1Q-1 11 8 21M8 1V21M3 11H21M17 7l4 4-4 4M5 8l-2 3 2 3' stroke='#111' stroke-width='4.6'/><path d='M8 1Q-1 11 8 21M3 11H21M17 7l4 4-4 4M5 8l-2 3 2 3' stroke='#fff' stroke-width='2.2'/><path d='M8 1V21' stroke='#fff' stroke-width='1.2'/></g>";
const FEET_WARN = FEET_SVG.replace("fill='#fff'", "fill='#ffc61a'");
/* A dark disc at the top right, with a question mark in it. */
const ASK_BADGE =
  "<circle cx='51.5' cy='8' r='7.5' fill='#111' stroke='#ffc61a' stroke-width='1.4'/><path d='M48.8 6.2a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.2.9-1.2 1.8v.6' fill='none' stroke='#ffc61a' stroke-width='2' stroke-linecap='round'/><circle cx='51.5' cy='13.4' r='1.2' fill='#ffc61a'/>";
/* A dark disc at the top right, with the Dash chevrons: not movement enough left this turn. */
const SHORT_BADGE =
  "<circle cx='51.5' cy='8' r='7.5' fill='#111' stroke='#ffc61a' stroke-width='1.4'/><path transform='translate(45.6 2.1) scale(0.5)' d='M4 6l6 6-6 6M12 6l6 6-6 6' fill='none' stroke='#ffc61a' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'/>";
/* A dark disc at the top right, crossed out: no way through. */
const CROSS_BADGE =
  "<circle cx='51.5' cy='8' r='7.5' fill='#111' stroke='#ffc61a' stroke-width='1.4'/><path d='M48.5 5l6 6M54.5 5l-6 6' stroke='#ffc61a' stroke-width='2.2' stroke-linecap='round'/>";
/* A dark disc at the top right, with a ladder in it: another height, with no ramp or ladder on the way there. */
const LADDER_BADGE =
  "<circle cx='51.5' cy='8' r='7.5' fill='#111' stroke='#ffc61a' stroke-width='1.4'/><path d='M48.6 3v10M54.4 3v10M48.6 5.4h5.8M48.6 8h5.8M48.6 10.6h5.8' fill='none' stroke='#ffc61a' stroke-width='1.6' stroke-linecap='round'/>";
/* An attack's edge, badged at the top right: a green disc with a chevron up (advantage), a red one with a chevron down (disadvantage). */
const edgeBadge = (mode: Edge['mode'], cx: number) =>
  mode === 'advantage'
    ? `<circle cx='${cx}' cy='8' r='7.5' fill='#1d6b2c' stroke='#111' stroke-width='1.4'/><path d='M${cx - 4} 10.5l4-4.5 4 4.5' fill='none' stroke='#fff' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/>`
    : `<circle cx='${cx}' cy='8' r='7.5' fill='#b3261e' stroke='#111' stroke-width='1.4'/><path d='M${cx - 4} 5.5l4 4.5 4-4.5' fill='none' stroke='#fff' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/>`;
/* Crosshairs for aiming a spell or an attack, with room for an edge badge at the top right. */
const AIM_SVG =
  "<g fill='none' stroke-linecap='round'><circle cx='12' cy='14' r='6.5' stroke='#111' stroke-width='3.6'/><path d='M12 3v6M12 19v6M1 14h6M17 14h6' stroke='#111' stroke-width='3.6'/><circle cx='12' cy='14' r='6.5' stroke='#fff' stroke-width='1.6'/><path d='M12 3v6M12 19v6M1 14h6M17 14h6' stroke='#fff' stroke-width='1.6'/></g>";
const aimCursor = (edge: Edge | null | undefined) => (edge ? cursorOf(40, AIM_SVG + edgeBadge(edge.mode, 31), [12, 14], 'crosshair') : 'crosshair');
/* A right click's strike or shot, badged with its edge. */
const edgeCursor = (kind: 'strike' | 'shoot', edge: Edge) =>
  cursorOf(62, ARROW_SVG + SLASH_SVG + (kind === 'strike' ? BLADES_SVG : BOW_SVG) + edgeBadge(edge.mode, 53.5), [2, 2], 'pointer');
/* A Shift peek's end, badged as its cursor is. */
const PEEK_BADGES = { unclear: ASK_BADGE, short: SHORT_BADGE, obstructed: CROSS_BADGE, ledge: LADDER_BADGE } as const;
/* What a Shift peek shows: a walk (aim: how it falls short), or a cross where a right click would not move. */
type Peek = { path: Cell[]; aim: keyof typeof PEEK_BADGES | null; warn: Cell | null } | { no: Cell };
/* A red padlock: the GM has locked movement. */
const PADLOCK_SVG =
  "<g transform='translate(29 2)'><path d='M5 11V7.5a5.5 5.5 0 0 1 11 0V11' fill='none' stroke='#111' stroke-width='4.6'/><path d='M5 11V7.5a5.5 5.5 0 0 1 11 0V11' fill='none' stroke='#e03131' stroke-width='2.2'/><rect x='1.5' y='10.5' width='18' height='13' rx='2.2' fill='#e03131' stroke='#111' stroke-width='1.6'/><circle cx='10.5' cy='15.8' r='1.9' fill='#111'/><path d='M10.5 16.5v3.4' stroke='#111' stroke-width='1.9' stroke-linecap='round'/></g>";
const RIGHT_CURSORS = {
  /* The GM has locked movement: no move goes. */
  padlock: cursorOf(54, ARROW_SVG + SLASH_SVG + PADLOCK_SVG, [2, 2], 'not-allowed'),
  move: cursorOf(54, ARROW_SVG + SLASH_SVG + `<g transform='translate(26 0)'>${FEET_SVG}</g>`, [2, 2], 'pointer'),
  strike: cursorOf(54, ARROW_SVG + SLASH_SVG + BLADES_SVG, [2, 2], 'pointer'),
  spent: cursorOf(54, ARROW_SVG + SLASH_SVG + BLADES_SVG + BLADES_NO, [2, 2], 'pointer'),
  /* The ranged weapon in hand: a shot from where it stands; struck through when the action is spent, or it can't be made (range, sight). */
  shoot: cursorOf(54, ARROW_SVG + SLASH_SVG + BOW_SVG, [2, 2], 'pointer'),
  noShot: cursorOf(54, ARROW_SVG + SLASH_SVG + BOW_SVG + BLADES_NO, [2, 2], 'not-allowed'),
  /* No move at all (off the map, no movement left, already as near as it gets, or walking in an encounter): struck through, and a right click does nothing. */
  blocked: cursorOf(54, ARROW_SVG + SLASH_SVG + `<g transform='translate(26 0)'>${FEET_SVG}</g>` + BLADES_NO, [2, 2], 'not-allowed'),
  /* Into ground never seen: the footsteps in warning yellow, and a question; it goes as far as it can. */
  unclear: cursorOf(60, ARROW_SVG + SLASH_SVG + `<g transform='translate(24 0)'>${FEET_WARN}</g>` + ASK_BADGE, [2, 2], 'pointer'),
  /* Walled or taken: the footsteps in warning yellow, and a barrier; it goes as near as it can. */
  /* Too far for this turn's movement: yellow footsteps and the Dash chevrons; it goes as near as it can. */
  short: cursorOf(60, ARROW_SVG + SLASH_SVG + `<g transform='translate(24 0)'>${FEET_WARN}</g>` + SHORT_BADGE, [2, 2], 'pointer'),
  obstructed: cursorOf(60, ARROW_SVG + SLASH_SVG + `<g transform='translate(24 0)'>${FEET_WARN}</g>` + CROSS_BADGE, [2, 2], 'pointer'),
  /* Up or down a height with no ramp or ladder on the way: the footsteps in warning yellow, and a ladder; it goes as near as it can. */
  ledge: cursorOf(60, ARROW_SVG + SLASH_SVG + `<g transform='translate(24 0)'>${FEET_WARN}</g>` + LADDER_BADGE, [2, 2], 'pointer'),
} as const;

type Gesture =
  | { kind: 'pan'; x: number; y: number; ox: number; oy: number }
  | { kind: 'ruler' }
  | { kind: 'paint' }
  /* An area being covered with the armed repeating picture: where the pointer began (feet, and on the screen). */
  | { kind: 'area'; from: { x: number; y: number }; x: number; y: number; dragging: boolean }
  | { kind: 'edit'; last: Cell; from: Cell; x: number; y: number }
  | { kind: 'shape'; x: number; y: number }
  | { kind: 'shapeMove'; id: string; x: number; y: number; dragging: boolean }
  /* The group turned by its knob round its middle (feet): the pointer's angle from there when pressed (degrees, 0 up). */
  | { kind: 'turn'; cx: number; cy: number; a0: number }
  /* A placed picture moved, sized or turned by the GM: where the pointer began (feet, and on the screen), and the picture then. */
  | { kind: 'image'; id: string; handle: ImageHandle; from: { x: number; y: number }; x: number; y: number; was: MapImage; dragging: boolean }
  /* The right button: a click (the menu, or cancel) unless it drags, then it pans. */
  | { kind: 'right'; x: number; y: number; ox: number; oy: number; t: number; panning: boolean; cell: Cell; id: string | null; at: { x: number; y: number } }
  | { kind: 'object'; id: string; x: number; y: number; dragging: boolean }
  | {
      kind: 'press';
      id: string | null;
      x: number;
      y: number;
      dragging: boolean;
      plan: MovePlan | null;
      to: Cell | null;
      /* Where it started (feet), and whether shift was held: a box adds to the group. */
      from: Cell;
      shift: boolean;
      /* Pressed on a picture the GM may take hold of (no token there): it, and the point pressed (feet, unrounded). */
      pic?: string | null;
      pt?: { x: number; y: number };
      /* Dragging empty ground: a box; dragging one of the group: the whole group. */
      box?: boolean;
      group?: boolean;
      /* Dragged onto a foe: the strike, and the last point (feet) the pointer was at before it came onto the foe. */
      strike?: { targetId: string; plan: StrikePlan; key: string } | null;
      approach?: Cell;
    };

export function Board(props: BoardProps) {
  const { map, board } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fogCanvas = useRef<HTMLCanvasElement>(null);
  const fogSmall = useRef<HTMLCanvasElement | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  /* The map's picture, and the 3D view's raised tops and ramps, which are painted from the board's own layers. */
  const picture = useRef<HTMLImageElement>(null);
  const [pictureLoaded, setPictureLoaded] = useState(0);
  const topCanvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const rampCanvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const uid = useId().replace(/:/g, '');

  /*
   * Fog: one pixel per 1 ft cell, drawn a few times larger and a little
   * blurred, then stretched (smoothly, so its edges are soft) over the map
   * by the browser. Drawn straight into the small
   * canvas as tokens walk: the graphics card only takes up the few new
   * pixels and scales them (as a picture, every change was made a PNG, read
   * back, and the whole map's worth of fog drawn again, which held a walk to
   * a few frames a second).
   */
  const fog = props.fog ?? null;
  useEffect(() => {
    const cv = fogCanvas.current;
    if (!fog || !cv) return;
    const s = fogScale(props.map.width, props.map.height);
    if (cv.width !== props.map.width * s) cv.width = props.map.width * s;
    if (cv.height !== props.map.height * s) cv.height = props.map.height * s;
    const small = (fogSmall.current ??= document.createElement('canvas'));
    if (small.width !== props.map.width) small.width = props.map.width;
    if (small.height !== props.map.height) small.height = props.map.height;
    const sm = small.getContext('2d')!;
    const img = sm.createImageData(props.map.width, props.map.height);
    /* Alpha by what the viewer makes of each cell (never seen, remembered, bright, dim, dark); the GM's is a lighter blue-grey wash. */
    const [shade, rgb] = fog.tint
      ? [
          [110, 45, 0, 35, 70],
          [24, 30, 52],
        ]
      : /* Remembered ground darker than anything in sight, even by darkvision alone, so the two never look alike. */
        [
          [255, 205, 0, 80, 140],
          [6, 6, 12],
        ];
    /* With no light drawn, what is in sight is clear, whatever the light there. */
    const alpha = props.noLight ? [shade[0]!, shade[1]!, 0, 0, 0] : shade;
    for (let i = 0; i < fog.cells.length; i++) {
      img.data[i * 4] = rgb[0]!;
      img.data[i * 4 + 1] = rgb[1]!;
      img.data[i * 4 + 2] = rgb[2]!;
      img.data[i * 4 + 3] = alpha[fog.cells[i]!] ?? 0;
    }
    sm.putImageData(img, 0, 0);
    /* Shadows' edges: the foot squares drawn larger, a little blurred, so a shadow falls in a soft line, not in steps. */
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = true;
    ctx.filter = `blur(${0.7 * s}px)`;
    ctx.drawImage(small, 0, 0, cv.width, cv.height);
    ctx.filter = 'none';
  }, [fog, props.map.width, props.map.height, props.noLight]);
  /*
   * Overhead pictures stand above the creatures, so above the fog drawn on the
   * ground: for players the same fog is drawn again over them, only where
   * they are, so a roof never shows past what the party has seen.
   */
  /* A placed picture as the GM's drag leaves it, until it is let go. */
  const [imageDrag, setImageDrag] = useState<MapImage | null>(null);
  const fogOver = useRef<HTMLCanvasElement>(null);
  const overImages = useMemo(() => {
    const list = (props.images ?? []).filter((m) => m.layer === 'over');
    return imageDrag ? list.map((m) => (m.id === imageDrag.id ? imageDrag : m)) : list;
  }, [props.images, imageDrag]);
  const coverOver = !!fog && !fog.tint && overImages.length > 0;
  useEffect(() => {
    const cv = fogOver.current;
    const src = fogCanvas.current;
    if (!coverOver || !cv || !src) return;
    if (cv.width !== src.width) cv.width = src.width;
    if (cv.height !== src.height) cv.height = src.height;
    const s = src.width / props.map.width;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, cv.width, cv.height);
    g.save();
    g.beginPath();
    for (const m of overImages) {
      const a = ((m.rot ?? 0) * Math.PI) / 180;
      const [cos, sin] = [Math.cos(a), Math.sin(a)];
      const corners = [
        [-m.w / 2, -m.h / 2],
        [m.w / 2, -m.h / 2],
        [m.w / 2, m.h / 2],
        [-m.w / 2, m.h / 2],
      ].map(([x, y]) => [(m.x + x! * cos - y! * sin) * s, (m.y + x! * sin + y! * cos) * s] as const);
      g.moveTo(corners[0]![0], corners[0]![1]);
      for (const [x, y] of corners.slice(1)) g.lineTo(x, y);
      g.closePath();
    }
    g.clip();
    g.drawImage(src, 0, 0);
    g.restore();
  }, [coverOver, overImages, fog, props.map.width, props.noLight]);
  /* Players see no door where they have never looked. */
  const doorHidden = (d: { cells: number[] }) => !!fog && !fog.tint && d.cells.every((i) => fog.cells[i] === 0);
  /* The pointer within the viewport, for the follower. */
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  /*
   * While the board pans or zooms it is marked moving: the browser then
   * slides one layer drawn once, with its big shadow and the looping
   * glows paused, in place of painting the whole board again each frame.
   * A moment after it stops, it is drawn again, sharp at the new zoom.
   */
  const zoomer = useRef<HTMLDivElement>(null);
  const settle = useRef<number | null>(null);
  const viewed = useRef(false);
  /*
   * The zoom the moving layer was drawn at. The browser keeps drawing it at
   * that size however far out the view goes, so zooming far out of a big
   * map would want more of the graphics card than it has (and the page
   * flashes white where it gives tiles up). Once the zoom is two thirds of that, the
   * layer is let go for two frames, and the browser draws it again small.
   */
  const layerZoom = useRef(1);
  const relayering = useRef(false);
  const markMoving = (el: HTMLElement, z: number, nz: number, zooming = false) => {
    /*
     * Far out, no layer at all: the whole map is about the window's size
     * there, cheap to draw again at each frame, and a layer of it (held at
     * a closer zoom) is what the graphics card could not keep.
     */
    if (nz < FAR_ZOOM) {
      el.classList.remove('moving', 'zooming');
      return;
    }
    if (relayering.current) return;
    if (el.classList.contains('moving') && nz < layerZoom.current / 1.5) {
      relayering.current = true;
      el.classList.remove('moving', 'zooming');
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          relayering.current = false;
          layerZoom.current = live.current.zoom;
          /* Unless it has stopped meanwhile (and was drawn sharp again). */
          if (settle.current !== null && live.current.zoom >= FAR_ZOOM) el.classList.add('moving');
        }),
      );
      return;
    }
    if (!el.classList.contains('moving')) layerZoom.current = z;
    el.classList.add('moving');
    if (zooming) el.classList.add('zooming');
  };
  useEffect(() => {
    const el = zoomer.current;
    if (!el) return;
    if (!viewed.current) {
      viewed.current = true;
      return;
    }
    markMoving(el, zoom, zoom);
    document.documentElement.classList.add('map-moving');
    if (settle.current !== null) clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      settle.current = null;
      el.classList.remove('moving');
      document.documentElement.classList.remove('map-moving');
    }, 250);
  }, [offset, zoom]);
  useEffect(
    () => () => {
      if (settle.current !== null) clearTimeout(settle.current);
      document.documentElement.classList.remove('map-moving');
    },
    [],
  );
  const [ruler, setRuler] = useState<{ from: Cell; to: Cell } | null>(null);
  const [paint, setPaint] = useState<{ from: Cell; to: Cell } | null>(null);
  /* The area the armed repeating picture would cover: from corner to corner (feet), by the foot with Shift. */
  const [area, setArea] = useState<{ from: { x: number; y: number }; to: { x: number; y: number }; free: boolean } | null>(null);
  /* The map editor's line or room being drawn, grid corner to grid corner. */
  const [editLine, setEditLine] = useState<{ kind: 'line' | 'room' | 'door'; from: Cell; to: Cell } | null>(null);
  /* The shape being drawn, in feet. */
  /* A placed object being dragged (GM): where it would go. */
  /* The picked shape being dragged: by how far, in whole feet. */
  const [shapeDrag, setShapeDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [objDrag, setObjDrag] = useState<{ id: string; to: Cell } | null>(null);
  const [overObj, setOverObj] = useState(false);
  const [sketch, setSketch] = useState<{ kind: 'rect' | 'circle'; x: number; y: number; w: number; h: number } | null>(null);
  const heightCanvas = useRef<HTMLCanvasElement>(null);
  /* Lower ground, smaller token: the map's highest level is full size. A flat map draws every token full size. */
  const scaleAt = (p: Cell) => tokenScale({ map, heights: props.heights }, p);
  /* A token as drawn on the flat map: smaller than its base, so the ground round it shows. */
  const radius = (cr: Creature, at: Cell = cr.pos) => (drawnFt(cr.sizeFt) / 2) * PX * scaleAt(at) - 1;
  /* Its whole base: what a click finds it by, and how big a figure stands in the 3D view. */
  const baseRadius = (cr: Creature, at: Cell = cr.pos) => (cr.sizeFt / 2) * PX * scaleAt(at) - 2;
  const [drag, setDrag] = useState<{ id: string; to: Cell; plan: MovePlan | null } | null>(null);
  /* A creature thrown back slides there: redrawn each frame until the last slide is over. */
  const shoves = props.fx.filter((f): f is Extract<Fx, { kind: 'shove' }> => f.kind === 'shove');
  const [, setFrame] = useState(0);
  const walks = props.walks ?? [];
  /* A token going back from where it was dropped to where the rules put it (a move cut short, or refused). */
  const [glides, setGlides] = useState<{ id: string; from: Cell; start: number }[]>([]);
  const carries = props.carries ?? [];
  const shoveKey = [
    ...shoves.map((f) => f.id),
    ...walks.map((w) => `w${w.id}:${w.start}`),
    ...carries.map((k) => `k${k.id}`),
    ...glides.map((g) => `g${g.id}:${g.start}`),
  ].join();
  useEffect(() => {
    if (!shoveKey) return;
    const end = Math.max(
      ...shoves.map((f) => f.start + f.delay + f.duration),
      ...walks.map((w) => w.start + w.duration),
      ...carries.map((k) => k.start + carryMs(k)),
      ...glides.map((g) => g.start + GLIDE_MS),
    );
    let raf = 0;
    const loop = () => {
      setFrame((n) => n + 1);
      if (Date.now() < end) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [shoveKey]); /* eslint-disable-line react-hooks/exhaustive-deps */
  /*
   * The dragged token's reach this turn, and the map beyond it shaded: a picture
   * a pixel a foot, clear where a walk could end, dim where it can't, smoothed
   * as it is stretched over the map. Worked out once a drag (and board) only.
   */
  const dragId = drag?.id ?? null;
  const reach = useMemo(() => (dragId && props.moveRange ? props.moveRange(dragId) : null), [dragId, props.moveRange]); // eslint-disable-line react-hooks/exhaustive-deps
  const reachShade = useMemo(() => {
    if (!reach?.walk) return null;
    const { width, height } = map;
    const cv = document.createElement('canvas');
    cv.width = width;
    cv.height = height;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(width, height);
    const { costFt, foe } = reach.walk;
    for (let i = 0; i < width * height; i++) {
      if (costFt[i]! <= reach.budgetFt + 1e-9 || foe[i]) continue;
      img.data[i * 4] = 40;
      img.data[i * 4 + 1] = 38;
      img.data[i * 4 + 2] = 36;
      img.data[i * 4 + 3] = 150;
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL();
  }, [reach, map]);
  /* A box being dragged over the map (feet), and a group being dragged: by how far. */
  const [box, setBox] = useState<{ from: Cell; to: Cell } | null>(null);
  /* The foe a dragged token would strike, and whether it can (crossed swords, or crossed out). */
  const [striking, setStriking] = useState<{ targetId: string; can: boolean; title: string } | null>(null);
  /* On a tilted or turned board the box is drawn on the screen, corner to corner where the pointer went (viewport px). */
  const [screenBox, setScreenBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [groupDrag, setGroupDrag] = useState<{ dx: number; dy: number } | null>(null);
  /* The group being turned: round its middle (feet), by degrees clockwise. */
  const [groupTurn, setGroupTurn] = useState<{ cx: number; cy: number; deg: number } | null>(null);
  const group = props.group ?? [];
  /* The pictures the GM may take hold of now: loose ones, or any while arranging. */
  const grabbable = useMemo(
    () => (props.onShiftImages ? (props.images ?? []).filter((m) => !!props.arrange || !m.scenery) : []),
    [props.images, props.onShiftImages, props.arrange],
  );
  /* A picture as drawn now: where a drag has it, or shifted with its group. */
  const drawn = (m: MapImage) => {
    if (m.id === imageDrag?.id) return imageDrag;
    /* Carried: on its way, or riding the piece that is. */
    for (const k of props.carries ?? []) {
      const now = carryAt(k, Date.now());
      if (!now) continue;
      if (k.pieceId === m.id) return { ...m, x: now.x, y: now.y, rot: now.rot };
      const rider = k.pieces.find((r) => r.id === m.id);
      if (rider) return { ...m, ...now.ride(rider.from) };
    }
    if (groupDrag && group.includes(m.id)) return { ...m, x: m.x + groupDrag.dx, y: m.y + groupDrag.dy };
    if (groupTurn && group.includes(m.id)) {
      const a = rad(groupTurn.deg);
      const [ox, oy] = [m.x - groupTurn.cx, m.y - groupTurn.cy];
      const x = groupTurn.cx + ox * Math.cos(a) - oy * Math.sin(a);
      const y = groupTurn.cy + ox * Math.sin(a) + oy * Math.cos(a);
      return isToken(m) ? { ...m, x, y } : { ...m, x, y, rot: (m.rot ?? 0) + groupTurn.deg };
    }
    return m;
  };
  /* The piece the group is gathered on: its one picture that carries (none, or more than one: none). */
  const carried = () => {
    const ps = (props.images ?? []).filter((m) => group.includes(m.id) && carrier(m));
    return ps.length === 1 ? ps[0]! : null;
  };
  /* The group's bounds (feet), its tokens and pictures together; its middle is what it turns round (a piece's own, if it is gathered on one). */
  const groupBounds = () => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const id of group) {
      const cr = board.creatures[id];
      const m = cr ? null : props.images?.find((x) => x.id === id);
      /* A turned picture counts as it lies: the box round its turned corners. */
      const turned = m?.rot ? (m.rot * Math.PI) / 180 : 0;
      const [cos, sin] = [Math.abs(Math.cos(turned)), Math.abs(Math.sin(turned))];
      const [cx, cy, hw, hh] = cr
        ? [cr.pos.x + 0.5, cr.pos.y + 0.5, cr.sizeFt / 2, cr.sizeFt / 2]
        : m
          ? [m.x, m.y, (m.w * cos + m.h * sin) / 2, (m.w * sin + m.h * cos) / 2]
          : [NaN, 0, 0, 0];
      if (Number.isNaN(cx)) continue;
      [x0, y0, x1, y1] = [Math.min(x0, cx - hw), Math.min(y0, cy - hh), Math.max(x1, cx + hw), Math.max(y1, cy + hh)];
    }
    const piece = carried();
    return x0 <= x1 ? { x0, y0, x1, y1, cx: piece?.x ?? (x0 + x1) / 2, cy: piece?.y ?? (y0 + y1) / 2 } : null;
  };
  /* The pointer's angle (degrees, 0 straight up, clockwise) from a point, both in feet. */
  const angleFrom = (cx: number, cy: number, p: { x: number; y: number }) => (Math.atan2(p.x - cx, -(p.y - cy)) * 180) / Math.PI;
  /*
   * What a drag left (a picture, a group's shift or turn) stays drawn where it was dropped until the server has
   * answered and the board shows it there (or back): no flash at the old place in between.
   */
  const holdUntil = <T,>(set: (f: (v: T | null) => T | null) => void, value: T, answer: unknown) => {
    set(() => value);
    void Promise.resolve(answer).finally(() => set((v) => (v === value ? null : v)));
  };
  /* A dropped token, shown where it was dropped until the server has answered (and the board shows it there, or back). */
  const [landing, setLanding] = useState<{ id: string; to: Cell; from: Cell; settled?: boolean; ok?: boolean } | null>(null);
  const boardNow = useRef(props.board);
  boardNow.current = props.board;
  /*
   * A drop answered: held where it was dropped until the board has it (there, or elsewhere), then a
   * glide to where the rules put it if that is not where it was dropped. A refusal glides it straight back.
   */
  useEffect(() => {
    const l = landing;
    if (!l?.settled) return;
    const done = () => {
      const at = boardNow.current.creatures[l.id]?.pos;
      if (at && (at.x !== l.to.x || at.y !== l.to.y)) {
        const glide = { id: l.id, from: l.to, start: Date.now() };
        setGlides((gs) => [...gs.filter((g) => g.id !== l.id), glide]);
        setTimeout(() => setGlides((gs) => gs.filter((g) => g !== glide)), GLIDE_MS + 50);
      }
      setLanding((x) => (x === l ? null : x));
    };
    const at = props.board.creatures[l.id]?.pos;
    if (!at || !l.ok || at.x !== l.from.x || at.y !== l.from.y) return done();
    const t = setTimeout(done, 1500);
    return () => clearTimeout(t);
  }, [landing, props.board]);
  const gesture = useRef<Gesture | null>(null);
  /* The picture last pressed while arranging, and when: a second press soon after opens its properties. */
  const lastPress = useRef<{ id: string | null; t: number }>({ id: null, t: 0 });
  /* When the right button last came up: the browser's own context menu event that may follow is then ignored. */
  const rightUp = useRef(0);
  const fitted = useRef(false);
  /*
   * The 3D view as drawn: on or not, the tilt, and how far the figures have
   * risen (0 lying flat as tokens, 1 standing; they lie down as the board
   * comes flat, under 15 degrees). Tilt and rise ease to what the viewer
   * chose; switched off, the view stays on until both are back at 0, and
   * the board is then the flat map exactly. The spot in the middle of the
   * screen stays where it is while the board tilts.
   */
  const on3d = !!props.view3d;
  const goalTilt = props.view3d?.tilt ?? 0;
  const goalYaw = props.view3d?.yaw ?? props.turn2d ?? 0;
  /* A quarter turn when flat, an eighth in the 3D view: what the turn buttons and the flat map's Q and E step by. */
  const turnStep = on3d ? 45 : 90;
  /* Turned the short way round. */
  const goalOf = (on: boolean, tilt: number, yaw: number, from: number) => {
    const y = yaw;
    /* Never tipped past upright, whatever it is asked (the panel allows 55). */
    const t = Math.min(60, Math.max(0, tilt));
    return { tilt: on ? t : 0, rise: on ? Math.min(1, t / 15) : 0, yaw: y + 360 * Math.round((from - y) / 360) };
  };
  const [cam, setCam] = useState(() => ({ on: on3d, ...goalOf(on3d, goalTilt, goalYaw, 0) }));
  const live = useRef({ zoom, offset, cam });
  live.current = { zoom, offset, cam };
  const lastFrame = useRef(0);
  /* The easing's next frame, and whether Q or E is turning the board (the easing then stops, so the two never pull against each other). */
  const easeFrame = useRef(0);
  const spinning = useRef(false);
  const viewOf = (c: { tilt: number; yaw: number }, zoom_ = live.current.zoom, offset_ = live.current.offset): View => ({
    tilt: c.tilt,
    yaw: c.yaw,
    zoom: zoom_,
    offset: offset_,
    w: map.width * PX,
    h: map.height * PX,
  });
  useEffect(() => {
    const start = live.current.cam;
    const goal = goalOf(on3d, goalTilt, goalYaw, start.yaw);
    /* Already there, or as near as makes no difference (a turn by the keys, saved to a hundredth of a degree). */
    if (Math.abs(start.tilt - goal.tilt) < 0.05 && Math.abs(start.rise - goal.rise) < 0.004 && Math.abs(start.yaw - goal.yaw) < 0.05) {
      if (start.on !== on3d || start.tilt !== goal.tilt || start.rise !== goal.rise || start.yaw !== goal.yaw) {
        const on = on3d || goal.tilt > 0 || goal.rise > 0;
        setCam((live.current.cam = { ...goal, on }));
      }
      return;
    }
    const v = viewport.current;
    const mid = v ? { x: v.clientWidth / 2, y: v.clientHeight / 2 } : null;
    const anchor = mid && onFloor(mid, 0, viewOf(start));
    const step = (now: number) => {
      /* Q or E held turns the board itself: the easing gives way to it. */
      if (spinning.current) return;
      /* By the time gone, not by frames, so a slow machine turns as quickly as a fast one. */
      /*
       * A frame's time is when the frame began, which can be before the
       * change that started this easing: never less than nothing. A slider
       * dragged restarts the easing at each step; the time runs on from the
       * last frame, so the board keeps up with it.
       */
      const gap = now - lastFrame.current;
      const dt = gap > 0 && gap < 100 ? gap : 16;
      lastFrame.current = now;
      const k = 1 - Math.exp(-dt / 110);
      const c = live.current.cam;
      const ease = (a: number, b: number, near: number) => (Math.abs(b - a) < near ? b : a + (b - a) * k);
      const next: typeof c = { on: true, tilt: ease(c.tilt, goal.tilt, 0.05), rise: ease(c.rise, goal.rise, 0.004), yaw: ease(c.yaw, goal.yaw, 0.05) };
      const done = next.tilt === goal.tilt && next.rise === goal.rise && next.yaw === goal.yaw;
      /* Back to the flat map once it lies flat: it may still be turning. */
      Object.assign(next, { on: on3d || next.tilt > 0 || next.rise > 0 });
      live.current.cam = next;
      setCam(next);
      if (anchor && mid) {
        const o = live.current.offset;
        const p = onScreen(anchor, 0, viewOf(next));
        const moved = { x: o.x + mid.x - p.x, y: o.y + mid.y - p.y };
        live.current.offset = moved;
        setOffset(moved);
      }
      if (!done) easeFrame.current = requestAnimationFrame(step);
    };
    easeFrame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(easeFrame.current);
  }, [on3d, goalTilt, goalYaw, map.width, map.height]);
  const tilted = cam.on;
  /* Screen pixels a board pixel, for the size token pictures are made at. */
  const artScale = zoom * (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);
  /*
   * Held keys move the camera smoothly: W A S D (or the arrow keys) pan the
   * map, Shift pans faster; in the 3D view Q and E turn it about the middle
   * of the screen, and letting go keeps it where it stopped. On the flat map
   * a press of Q or E turns it a quarter turn.
   */
  const turnRef = useRef(props.onTurn);
  turnRef.current = props.onTurn;
  const goalYawRef = useRef(goalYaw);
  goalYawRef.current = goalYaw;
  const canTurn = on3d && !!props.onTurn;
  const canSnap = !on3d && !!props.onTurn;
  useEffect(() => {
    const held = { q: false, e: false, up: false, down: false, left: false, right: false, fast: false };
    const PAN: Record<string, 'up' | 'down' | 'left' | 'right'> = {
      w: 'up',
      arrowup: 'up',
      s: 'down',
      arrowdown: 'down',
      a: 'left',
      arrowleft: 'left',
      d: 'right',
      arrowright: 'right',
    };
    let frame = 0;
    let last = 0;
    let turned = false;
    const step = (now: number) => {
      const dir = canTurn ? (held.e ? 1 : 0) - (held.q ? 1 : 0) : 0;
      const px = (held.left ? 1 : 0) - (held.right ? 1 : 0);
      const py = (held.up ? 1 : 0) - (held.down ? 1 : 0);
      /* The turn let go (panning may go on): the board keeps the angle it stopped at. */
      if (!dir && turned) {
        spinning.current = false;
        turned = false;
        turnRef.current?.(live.current.cam.yaw);
      }
      if (!dir && !px && !py) {
        frame = 0;
        return;
      }
      if (dir && !spinning.current) {
        spinning.current = true;
        cancelAnimationFrame(easeFrame.current);
      }
      const dt = Math.min(50, Math.max(0, now - (last || now)));
      last = now;
      if (px || py) {
        const speed = (held.fast ? PAN_FAST_PX_PER_S : PAN_PX_PER_S) * (dt / 1000);
        const o = live.current.offset;
        live.current.offset = { x: o.x + px * speed, y: o.y + py * speed };
        setOffset(live.current.offset);
      }
      if (dir) {
        const v = viewport.current;
        const c = live.current.cam;
        const next = { ...c, yaw: c.yaw + dir * TURN_DEG_PER_S * (dt / 1000) };
        if (v) {
          const mid = { x: v.clientWidth / 2, y: v.clientHeight / 2 };
          const anchor = onFloor(mid, 0, viewOf(c));
          const p = onScreen(anchor, 0, viewOf(next));
          const o = live.current.offset;
          live.current.offset = { x: o.x + mid.x - p.x, y: o.y + mid.y - p.y };
          setOffset(live.current.offset);
        }
        live.current.cam = next;
        setCam(next);
        turned = true;
      }
      frame = requestAnimationFrame(step);
    };
    const key = (down: boolean) => (e: KeyboardEvent) => {
      if (e.key === 'Shift') held.fast = down;
      const k = e.key.toLowerCase();
      const pan = PAN[k];
      const turn = (canTurn || canSnap) && (k === 'q' || k === 'e');
      if ((!pan && !turn) || ((e.ctrlKey || e.metaKey || e.altKey) && down)) return;
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (turn && canSnap) {
        const g = goalYawRef.current;
        if (down && !e.repeat) turnRef.current?.(k === 'e' ? Math.floor(g / 90) * 90 + 90 : Math.ceil(g / 90) * 90 - 90);
        return;
      }
      if (pan) held[pan] = down;
      else held[k as 'q' | 'e'] = down;
      held.fast = e.shiftKey;
      if (down && !frame) {
        last = 0;
        frame = requestAnimationFrame(step);
      }
    };
    const onDown = key(true);
    const onUp = key(false);
    /* A key let go elsewhere (the window losing focus) stops the camera too. */
    const onBlur = () => {
      for (const k of Object.keys(held) as (keyof typeof held)[]) held[k] = false;
    };
    addEventListener('keydown', onDown);
    addEventListener('keyup', onUp);
    addEventListener('blur', onBlur);
    return () => {
      cancelAnimationFrame(frame);
      spinning.current = false;
      if (turned) turnRef.current?.(live.current.cam.yaw);
      removeEventListener('keydown', onDown);
      removeEventListener('keyup', onUp);
      removeEventListener('blur', onBlur);
    };
  }, [canTurn, canSnap]); /* eslint-disable-line react-hooks/exhaustive-deps */
  /*
   * Walls and levels standing up, in the 3D view. Never-seen ground stays
   * flat under the fog. They rise and settle with the figures.
   */
  const fogCells = fog && !fog.tint ? fog.cells : null;
  const { raised, raisedLimit } = useMemo((): { raised: Raised | null; raisedLimit: RaisedLimit } => {
    if (!tilted || props.view3d?.raised === false) return { raised: null, raisedLimit: null };
    const build = (codes?: Set<string>) =>
      buildRaised(
        map,
        props.heights,
        PX,
        (i) => !!fogCells && fogCells[i] === 0,
        (i) => (fog ? (fog.cells[i] ?? 2) : 2),
        codes,
      );
    /* Too many sides: obstacles stay flat; still too many, nothing stands up. */
    const all = build();
    if (!all || all.faces.length <= FACE_BUDGET) return { raised: all, raisedLimit: null };
    const walls = build(WALL_CODES);
    if (!walls || walls.faces.length <= FACE_BUDGET) return { raised: walls, raisedLimit: 'obstacles' };
    return { raised: null, raisedLimit: 'all' };
  }, [tilted, props.view3d?.raised, map, props.heights, fogCells, fog]);
  const onRaisedLimit = props.onRaisedLimit;
  useEffect(() => onRaisedLimit?.(raisedLimit), [raisedLimit, onRaisedLimit]);
  /** How far up the raised pieces have come (they rise with the figures). */
  const lift = raised ? cam.rise : 0;
  /** The ground's height (px, as drawn) under a cell. */
  const zAt = (p: Cell) => groundZ(raised, map.width, p.x + 0.5, p.y + 0.5) * lift;
  /*
   * Near a ramp, for something lying on the ground about a creature's
   * middle (radius r, px): with its middle on the ramp, the turn that lays
   * it along the slope; with only its edge over a ramp, no turn, but the
   * height (px) of the highest ground under it, so the slope does not bury
   * part of it. A standing card's foot comes up to that height too.
   */
  const slopeAt = (p: Cell, r: number): { turn: string; z: number } => {
    const base = zAt(p);
    if (!raised?.ramps.length || !lift) return { turn: '', z: base };
    const k = raised.rampOf[p.y * map.width + p.x] ?? -1;
    if (k >= 0) {
      const ramp = raised.ramps[k]!;
      const deg = (Math.atan2((ramp.zTo - ramp.zFrom) * lift, (ramp.northSouth ? ramp.h : ramp.w) * PX) * 180) / Math.PI;
      return { turn: ramp.northSouth ? ` rotateX(${deg.toFixed(2)}deg)` : ` rotateY(${(-deg).toFixed(2)}deg)`, z: base };
    }
    const f = r / PX;
    let z = base;
    for (const [dx, dy] of [
      [f, 0],
      [-f, 0],
      [0, f],
      [0, -f],
      [0.7 * f, 0.7 * f],
      [-0.7 * f, 0.7 * f],
      [0.7 * f, -0.7 * f],
      [-0.7 * f, -0.7 * f],
    ] as const) {
      const x = p.x + 0.5 + dx;
      const y = p.y + 0.5 + dy;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      if ((raised.rampOf[Math.floor(y) * map.width + Math.floor(x)] ?? -1) >= 0) z = Math.max(z, groundZ(raised, map.width, x, y) * lift);
    }
    return { turn: '', z };
  };
  /**
   * The point of the board (px) under a point of the viewport, in the 3D
   * view: of every surface the pointer's line meets (the board, each raised
   * top, each ramp), the one nearest the eye.
   */
  const pick = (s: { x: number; y: number }) => {
    const v = viewOf(cam, zoom, offset);
    let best = onFloor(s, 0, v);
    let near = turned(best, 0, v).depth;
    const cellOf = (p: { x: number; y: number }) => {
      const x = Math.floor(p.x / PX);
      const y = Math.floor(p.y / PX);
      return x < 0 || y < 0 || x >= map.width || y >= map.height ? -1 : y * map.width + x;
    };
    const take = (p: { x: number; y: number }, z: number) => {
      const d = turned(p, z, v).depth;
      if (d > near) ((best = p), (near = d));
    };
    if (raised && lift > 0.02) {
      for (const t of raised.tops) {
        const p = onFloor(s, t.z * lift, v);
        const i = cellOf(p);
        if (i >= 0 && raised.top[i] === t.z && raised.rampOf[i]! < 0) take(p, t.z * lift);
      }
      raised.ramps.forEach((r, k) => {
        /* Where the line meets the slope: halve the gap between too high and too low. */
        let lo = Math.min(r.zFrom, r.zTo) * lift;
        let hi = Math.max(r.zFrom, r.zTo) * lift;
        let p = onFloor(s, lo, v);
        for (let n = 0; n < 24; n++) {
          const z = (lo + hi) / 2;
          p = onFloor(s, z, v);
          if (rampZ(r, p.x / PX, p.y / PX) * lift > z) lo = z;
          else hi = z;
        }
        const i = cellOf(p);
        if (i >= 0 && raised.rampOf[i] === k) take(p, (lo + hi) / 2);
      });
    }
    return best;
  };
  /*
   * Light in the 3D view. A figure is as bright as the light where it
   * stands (the floor's dim and dark wash cannot reach it standing up); a
   * flame stands as a glow; and where the scene is not in bright light, a
   * figure near a light casts its shadow away from it.
   */
  const lighting = tilted && !props.noLight;
  const lightAt = (p: Cell) => {
    if (!lighting || !fog) return 1;
    const v = fog.cells[p.y * map.width + p.x] ?? 2;
    return (fog.tint ? [1, 1, 1, 0.85, 0.7] : [1, 1, 1, 0.72, 0.45])[v] ?? 1;
  };
  const shining = useMemo(() => {
    if (!lighting || (props.sceneLight ?? 'bright') === 'bright') return [];
    return [
      ...(props.objects ?? []).filter((o) => o.lit).map((o) => ({ id: o.id, at: o.pos, reach: o.brightFt + o.dimFt })),
      ...pieceLights(map, props.images)
        .filter((o) => o.lit)
        .map((o) => ({ id: o.id, at: o.pos, reach: o.brightFt + o.dimFt })),
      ...Object.values(board.creatures)
        .filter((cr) => cr.light && !cr.hidden)
        .map((cr) => ({ id: cr.id, at: cr.pos, reach: LIGHTS[cr.light!].brightFt + LIGHTS[cr.light!].dimFt })),
    ];
  }, [lighting, props.sceneLight, props.objects, props.images, map, board.creatures]);
  /** Which way a figure's shadow falls (px): away from the nearest light it is in, more the nearer. */
  const shadowOf = (cr: Creature, size: number) => {
    let best: { dx: number; dy: number; d: number; reach: number } | null = null;
    for (const l of shining) {
      if (l.id === cr.id) continue;
      const dx = cr.pos.x - l.at.x;
      const dy = cr.pos.y - l.at.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.1 && d < l.reach && (!best || d < best.d)) best = { dx, dy, d, reach: l.reach };
    }
    if (!best) return { x: 0, y: 0 };
    const k = size * 0.45 * (1 - best.d / best.reach / 2);
    return { x: (best.dx / best.d) * k, y: (best.dy / best.d) * k };
  };
  /*
   * Text drawn on the board (the ruler's reading, a dragged token's name)
   * stretched back up by as much as the tilt squashes it, so it reads as on
   * the flat map.
   */
  const upright = (x: number, y: number) =>
    cam.tilt || cam.yaw ? `translate(${x} ${y}) rotate(${-cam.yaw}) scale(1 ${1 / Math.cos(rad(cam.tilt))}) translate(${-x} ${-y})` : undefined;
  /* On the flat map turned: a token (its picture, badges, name and hit points) turned back about its middle, so it reads heads up. */
  const flatUp = (x: number, y: number) => (!tilted && cam.yaw ? upright(x, y) : undefined);

  /*
   * The terrain's colours, a pixel a foot, shown scaled up square by square
   * (CSS): a full-size canvas of a big map is millions of pixels the browser
   * must composite at every frame of the 3D view. The grid is CSS too.
   */
  const [terrainUrl, setTerrainUrl] = useState<string | null>(null);
  useEffect(() => {
    const cv = (canvas.current ??= document.createElement('canvas'));
    cv.width = map.width;
    cv.height = map.height;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(map.width, map.height);
    for (let i = 0; i < map.terrain.length; i++) {
      const [r, gr, b] = rgbOf(TERRAIN_COLORS[map.terrain[i]!] ?? '#f0f');
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = gr;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return showAsPicture(cv, setTerrainUrl);
  }, [map]);

  /*
   * Heights by contour, not colour: a ledge (two levels side by side) is a
   * hard line with hachures falling to the lower side; a ramp's end is a
   * dashed line, and its sides, which can't be crossed, draw as ledges.
   * Drawn once and shown as a picture: a canvas on the board is a layer the
   * browser composites again at every frame a token walks. Only while the
   * height tool paints is it the live canvas itself.
   */
  const heightLive = props.tool === 'height';
  const heightOff = useRef<HTMLCanvasElement | null>(null);
  const [heightUrl, setHeightUrl] = useState<string | null>(null);
  useEffect(() => {
    const hs = props.heights;
    if (!hs || !props.showHeights) return void setHeightUrl(null);
    const cv = heightLive ? heightCanvas.current : (heightOff.current ??= document.createElement('canvas'));
    if (!cv) return;
    if (!heightLive) {
      cv.width = map.width * PX;
      cv.height = map.height * PX;
    }
    const g = cv.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, map.width * PX, map.height * PX);
    const { cols, rows } = heightGrid(map);
    const S = PX;
    /* A level's rank; a ramp is half a level above the lowest it joins. */
    const rank = (i: number) => {
      const code = hs[i];
      if (code !== HEIGHT_CODE.ramp) return code === HEIGHT_CODE.high ? 2 : code === HEIGHT_CODE.low ? 0 : 1;
      return standing({ map, heights: hs }, { x: (i % cols) + 0.5, y: Math.floor(i / cols) + 0.5 }).rank + 0.5;
    };
    const ledges = new Path2D();
    const ticks = new Path2D();
    const slopes = new Path2D();
    const T = 8;
    /* An edge from (x0,y0) to (x1,y1); (nx,ny) points to the lower side; hachures about every 12 px. */
    const edge = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number, ledge: boolean) => {
      const path = ledge ? ledges : slopes;
      (path.moveTo(x0, y0), path.lineTo(x1, y1));
      if (!ledge) return;
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 12.5));
      for (let k = 0; k < n; k++) {
        const tx = x0 + ((x1 - x0) * (k + 0.5)) / n;
        const ty = y0 + ((y1 - y0) * (k + 0.5)) / n;
        (ticks.moveTo(tx, ty), ticks.lineTo(tx + nx * T, ty + ny * T));
      }
    };
    /*
     * Edges between neighbouring cells, joined into runs where the step stays
     * the same. A ramp's sides can't be crossed: they draw as ledges, and only
     * its ends as dashed ramp edges.
     */
    const axis = rampAxis(map, hs);
    /* 0: no edge; ±1: a ramp's end (dashed); ±2: a ledge. The sign: which side is higher. */
    const step = (i: number, j: number, across: number) => {
      const s = Math.sign(rank(i) - rank(j));
      if (!s) return 0;
      const ri = hs[i] === HEIGHT_CODE.ramp;
      const rj = hs[j] === HEIGHT_CODE.ramp;
      if (ri && rj) return 0;
      if (!ri && !rj) return 2 * s;
      const ax = axis[i] || axis[j];
      return ax && ax !== across ? 2 * s : s;
    };
    for (let x = 0; x + 1 < cols; x++) {
      let run = 0;
      let from = 0;
      for (let y = 0; y <= rows; y++) {
        const d = y < rows ? step(y * cols + x, y * cols + x + 1, RAMP_EW) : 0;
        if (d === run) continue;
        if (run) edge((x + 1) * S, from * S, (x + 1) * S, y * S, Math.sign(run), 0, Math.abs(run) === 2);
        ((run = d), (from = y));
      }
    }
    for (let y = 0; y + 1 < rows; y++) {
      let run = 0;
      let from = 0;
      for (let x = 0; x <= cols; x++) {
        const d = x < cols ? step(y * cols + x, (y + 1) * cols + x, RAMP_NS) : 0;
        if (d === run) continue;
        if (run) edge(from * S, (y + 1) * S, x * S, (y + 1) * S, 0, Math.sign(run), Math.abs(run) === 2);
        ((run = d), (from = x));
      }
    }
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(40, 25, 10, 0.9)';
    g.lineWidth = 3;
    g.stroke(ledges);
    g.lineWidth = 1.5;
    g.stroke(ticks);
    g.setLineDash([6, 5]);
    g.strokeStyle = 'rgba(40, 25, 10, 0.7)';
    g.stroke(slopes);
    g.setLineDash([]);
    /* Ladders: two rails the way up, rungs across them every foot. */
    g.strokeStyle = 'rgba(92, 58, 24, 0.95)';
    g.lineWidth = 2;
    for (const l of laddersList(map, hs)) {
      g.save();
      /* Draw as if it climbs north–south: x across, y the way up. */
      if (l.eastWest) g.transform(0, 1, 1, 0, l.x * S, l.y * S);
      else g.translate(l.x * S, l.y * S);
      const across = (l.eastWest ? l.h : l.w) * S;
      const along = (l.eastWest ? l.w : l.h) * S;
      const inset = Math.min(across * 0.2, S);
      g.beginPath();
      (g.moveTo(inset, 0), g.lineTo(inset, along), g.moveTo(across - inset, 0), g.lineTo(across - inset, along));
      for (let k = S; k < along; k += S) (g.moveTo(inset, k), g.lineTo(across - inset, k));
      g.stroke();
      g.restore();
    }
    if (!heightLive) return showAsPicture(cv, setHeightUrl);
  }, [map, props.heights, props.showHeights, heightLive]);

  /*
   * The raised tops and ramps show the board as it is under them: the
   * picture, the terrain at its opacity, the grid, the fog; each clipped to
   * its own cells.
   */
  const raisedShown = !!raised && lift > 0.002;
  useEffect(() => {
    if (!raised || !raisedShown) return;
    const paint = (cv: HTMLCanvasElement, x0: number, y0: number, clip: string) => {
      const g = cv.getContext('2d');
      if (!g) return;
      const W = cv.width;
      const H = cv.height;
      g.clearRect(0, 0, W, H);
      g.save();
      g.clip(new Path2D(clip));
      const img = picture.current;
      if (props.background && img?.complete && img.naturalWidth) {
        const sx = img.naturalWidth / (map.width * PX);
        const sy = img.naturalHeight / (map.height * PX);
        g.drawImage(img, x0 * sx, y0 * sy, W * sx, H * sy, 0, 0, W, H);
      } else {
        g.fillStyle = '#e9e3d4';
        g.fillRect(0, 0, W, H);
      }
      if (canvas.current) {
        g.globalAlpha = props.terrainOpacity;
        g.imageSmoothingEnabled = false;
        g.drawImage(canvas.current, x0 / PX, y0 / PX, W / PX, H / PX, 0, 0, W, H);
        g.globalAlpha = 1;
      }
      /* The 5 ft grid over it, as on the floor. */
      g.strokeStyle = GRID_LINE;
      g.lineWidth = 1;
      g.beginPath();
      const S = 5 * PX;
      for (let x = Math.ceil(x0 / S) * S; x <= x0 + W; x += S) (g.moveTo(x - x0 + 0.5, 0), g.lineTo(x - x0 + 0.5, H));
      for (let y = Math.ceil(y0 / S) * S; y <= y0 + H; y += S) (g.moveTo(0, y - y0 + 0.5), g.lineTo(W, y - y0 + 0.5));
      g.stroke();
      if (fog && fogCanvas.current) {
        g.imageSmoothingEnabled = true;
        const fs = fogScale(map.width, map.height);
        g.drawImage(fogCanvas.current, (x0 / PX) * fs, (y0 / PX) * fs, (W / PX) * fs, (H / PX) * fs, 0, 0, W, H);
      }
      g.restore();
    };
    raised.tops.forEach((t, k) => {
      const cv = topCanvases.current[k];
      if (cv) paint(cv, t.x0 * PX, t.y0 * PX, runsPath(t.runs, PX, t.x0 * PX, t.y0 * PX));
    });
    raised.ramps.forEach((r, k) => {
      const cv = rampCanvases.current[k];
      if (cv) paint(cv, r.x0 * PX, r.y0 * PX, cv.dataset.runs ?? '');
    });
  }, [raised, raisedShown, pictureLoaded, props.background, props.terrainOpacity, fog, props.noLight, map]);
  /** A side of something raised: walls in their own colour, the sides of higher ground earthen; shaded by the way they face and by the light. */
  const side = (f: Face, k: number) => {
    const shade = { s: 1, e: 0.8, w: 0.8, n: 0.6 }[f.side];
    const seen = fog?.tint ? 1 : f.tone === 1 ? 0.55 : 1;
    const lit = lighting && fog ? ((fog.tint ? [1, 1, 1, 0.85, 0.7] : [1, 1, 1, 0.72, 0.45])[f.tone] ?? 1) : 1;
    const [r, g, b] = rgbOf(SIDE_FILL[f.code] ?? SIDE_FILL['']!).map((v) => Math.round(v * shade * seen * lit));
    const across = f.side === 'n' || f.side === 's';
    /* A ramp's side slopes with it: its top runs from zHigh at the start to zEnd at the end. */
    const zEnd = f.zEnd ?? f.zHigh;
    const top = Math.max(f.zHigh, zEnd);
    return (
      <i
        key={`side-${k}`}
        className="raised-side"
        style={{
          width: f.len * PX,
          height: top - f.zLow,
          clipPath: f.zEnd === undefined ? undefined : `polygon(0 ${top - f.zHigh}px, 100% ${top - zEnd}px, 100% 100%, 0 100%)`,
          background: `linear-gradient(rgba(255, 255, 255, 0.1), rgba(0, 0, 0, 0.3)), rgb(${r}, ${g}, ${b})`,
          transform: `translate3d(${f.x * PX}px, ${f.y * PX}px, ${top}px)${across ? '' : ' rotateZ(90deg)'} rotateX(-90deg)`,
        }}
      />
    );
  };

  /*
   * All the sides, built once for the map, its fog and its light: a map with
   * many walls or obstacles has thousands, and the board renders again at
   * every frame of a turn or a pan, where they don't change.
   */
  const sides = useMemo(() => raised?.faces.map(side), [raised, fog, lighting]); /* eslint-disable-line react-hooks/exhaustive-deps */

  /*
   * The world falling away. Drawing the live board ever smaller would make the graphics card
   * hold all of it (see markMoving); instead a canvas the size of the window covers it, and
   * each frame draws on it the map's picture (or its terrain), the fog and the party's own
   * tokens as dots, at the zoom of that moment, about the middle of the window. The board
   * under it stays as it was; when the effect ends, the view is back where it was.
   */
  const fallCanvas = useRef<HTMLCanvasElement>(null);
  const falling = useRef<{ zoom: number; offset: { x: number; y: number } } | null>(null);
  useEffect(() => {
    const v = viewport.current;
    const cv = fallCanvas.current;
    if (props.fall == null || !v || !cv) {
      if (falling.current) {
        setZoom(falling.current.zoom);
        setOffset(falling.current.offset);
        falling.current = null;
      }
      return;
    }
    if (!falling.current) falling.current = { zoom: live.current.zoom, offset: live.current.offset };
    const { zoom: z0, offset: o0 } = falling.current;
    const dpr = window.devicePixelRatio || 1;
    const vw = v.clientWidth;
    const vh = v.clientHeight;
    cv.width = Math.round(vw * dpr);
    cv.height = Math.round(vh * dpr);
    const g = cv.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    const W = map.width * PX;
    const H = map.height * PX;
    const s0 = Math.max(W, H) * z0;
    const c = { x: vw / 2, y: vh / 2 };
    let ground: CanvasImageSource | null = picture.current?.complete ? picture.current : null;
    if (!ground && terrainUrl) {
      const img = new Image();
      img.src = terrainUrl;
      ground = img;
    }
    const party = Object.values(board.creatures).filter((cr) => cr.side === 'party');
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const t = (now - start) / 1000;
      const k = fallSize(s0, t) / s0;
      const z = z0 * k;
      const ox = c.x - (c.x - o0.x) * k;
      const oy = c.y - (c.y - o0.y) * k;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#07070a';
      g.fillRect(0, 0, cv.width, cv.height);
      g.setTransform(dpr * z, 0, 0, dpr * z, dpr * ox, dpr * oy);
      if (ground && (!(ground instanceof HTMLImageElement) || ground.complete)) g.drawImage(ground, 0, 0, W, H);
      else {
        g.fillStyle = '#8a8574';
        g.fillRect(0, 0, W, H);
      }
      if (fogCanvas.current && fog) g.drawImage(fogCanvas.current, 0, 0, W, H);
      g.fillStyle = '#ffd36a';
      for (const cr of party) {
        g.beginPath();
        g.arc((cr.pos.x + cr.sizeFt / 2) * PX, (cr.pos.y + cr.sizeFt / 2) * PX, Math.max((cr.sizeFt / 2) * PX, 2.5 / z), 0, Math.PI * 2);
        g.fill();
      }
      if (t < FALL_S + 0.1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [props.fall]); // eslint-disable-line react-hooks/exhaustive-deps

  /* The furthest out the view goes: the whole map in the viewport (with a little room), or 0.25 if that is closer. */
  const floorZoom = () => {
    const v = viewport.current;
    if (!v) return 0.25;
    return Math.min(0.25, 0.9 * Math.min(v.clientWidth / (map.width * PX), v.clientHeight / (map.height * PX)));
  };
  /* Fit the map to the viewport once; again on "fit". */
  const fit = () => {
    const v = viewport.current;
    if (!v) return;
    /* The board's corners as the camera shows them (at zoom 1, not moved): fit their bounds. Flat, that is the map itself. */
    const at1 = viewOf(live.current.cam, 1, { x: 0, y: 0 });
    const corners = [
      [0, 0],
      [at1.w, 0],
      [0, at1.h],
      [at1.w, at1.h],
    ].map(([x, y]) => onScreen({ x: x!, y: y! }, 0, at1));
    const x0 = Math.min(...corners.map((p) => p.x));
    const x1 = Math.max(...corners.map((p) => p.x));
    const y0 = Math.min(...corners.map((p) => p.y));
    const y1 = Math.max(...corners.map((p) => p.y));
    const z = Math.min(2.5, Math.max(Math.min(0.3, floorZoom()), Math.min((v.clientWidth - 40) / (x1 - x0), (v.clientHeight - 80) / (y1 - y0))));
    const o = { x: v.clientWidth / 2 - (z * (x0 + x1)) / 2, y: Math.max(56, (v.clientHeight - (y1 - y0) * z) / 2) - z * y0 };
    /* The tokens that must show, where they sit at zoom 1 (not moved); with a margin of 30 ft round them. */
    const keepAt = (props.keepInView ?? [])
      .map((id) => board.creatures[id])
      .filter((c) => !!c)
      .map((c) => onScreen({ x: (c!.pos.x + 0.5) * PX, y: (c!.pos.y + 0.5) * PX }, 0, at1));
    const edge = 40;
    const shown = keepAt.every((p) => {
      const sx = p.x * z + o.x;
      const sy = p.y * z + o.y;
      return sx >= edge && sy >= edge + 16 && sx <= v.clientWidth - edge && sy <= v.clientHeight - edge;
    });
    /* A map too big to show whole at a readable size: the player starts round their own tokens instead. */
    if (shown && (z >= 0.3 || !keepAt.length)) {
      setZoom(z);
      setOffset(o);
      return;
    }
    /* Some would be off screen, or too small to make out: fit them (no closer than 1:1), centred, the map kept to the view's edges where it is bigger. */
    const m = 30 * PX;
    const bx0 = Math.min(...keepAt.map((p) => p.x)) - m;
    const bx1 = Math.max(...keepAt.map((p) => p.x)) + m;
    const by0 = Math.min(...keepAt.map((p) => p.y)) - m;
    const by1 = Math.max(...keepAt.map((p) => p.y)) + m;
    const zk = Math.max(floorZoom(), Math.min(1, Math.max(z, 0.5), (v.clientWidth - 40) / (bx1 - bx0), (v.clientHeight - 80) / (by1 - by0)));
    const keep = (c: number, lo: number, hi: number, view: number) => (hi - lo > view ? Math.min(-lo, Math.max(view - hi, c)) : c);
    const cx = v.clientWidth / 2 - (zk * (bx0 + bx1)) / 2;
    const cy = v.clientHeight / 2 - (zk * (by0 + by1)) / 2;
    const tilted = !!live.current.cam.tilt;
    setZoom(zk);
    setOffset({ x: tilted ? cx : keep(cx, x0 * zk, x1 * zk, v.clientWidth), y: tilted ? cy : keep(cy, y0 * zk, y1 * zk, v.clientHeight) });
  };
  /* Centre a token: where it shows at no offset, moved to the middle of the viewport (at the zoom as it is). */
  const centerN = props.centerOn?.n;
  useEffect(() => {
    const v = viewport.current;
    const cr = props.centerOn?.pos ? { pos: props.centerOn.pos } : props.centerOn ? board.creatures[props.centerOn.id] : undefined;
    if (!v || !cr) return;
    if (props.centerOn!.ifHidden) {
      const at = onScreen({ x: (cr.pos.x + 0.5) * PX, y: (cr.pos.y + 0.5) * PX }, 0, viewOf(live.current.cam));
      const edge = 40;
      if (at.x >= edge && at.y >= edge && at.x <= v.clientWidth - edge && at.y <= v.clientHeight - edge) return;
    }
    const want = props.centerOn!.radiusFt;
    const close = want ? Math.min(4, Math.max(floorZoom(), Math.min(v.clientWidth, v.clientHeight) / (2 * want * PX))) : live.current.zoom;
    const z = props.centerOn!.inOnly ? Math.max(close, live.current.zoom) : close;
    const s0 = onScreen({ x: (cr.pos.x + 0.5) * PX, y: (cr.pos.y + 0.5) * PX }, 0, viewOf(live.current.cam, z, { x: 0, y: 0 }));
    if (z !== live.current.zoom) setZoom(z);
    /*
     * No more of the map off screen than need be: on each axis, a map wider
     * than the view keeps its edges at or past the view's; one narrower stays
     * whole in it. The token then sits as near the middle as that allows.
     * (Flat views only: tilted, the map's outline on screen is no box.)
     */
    const keep = (o: number, lo: number, hi: number, view: number) => {
      const size = hi - lo;
      return size > view ? Math.min(-lo, Math.max(view - hi, o)) : Math.max(-lo, Math.min(view - hi, o));
    };
    let ox = v.clientWidth / 2 - s0.x;
    let oy = v.clientHeight / 2 - s0.y;
    if (!live.current.cam.tilt) {
      const at0 = viewOf(live.current.cam, z, { x: 0, y: 0 });
      const corners = [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: 0, y: h },
        { x: w, y: h },
      ].map((p) => onScreen(p, 0, at0));
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      ox = keep(ox, Math.min(...xs), Math.max(...xs), v.clientWidth);
      oy = keep(oy, Math.min(...ys), Math.max(...ys), v.clientHeight);
    }
    setOffset({ x: ox, y: oy });
  }, [centerN]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fitted.current) {
      fit();
      fitted.current = true;
    }
  });

  /*
   * Wheel zoom around the cursor (a non-passive listener, so the page does
   * not scroll). Each notch sets the zoom it ends at, once; while the wheel
   * turns, the board is marked zooming and a short transition takes it
   * there. The browser plays that on its compositor, scaling the board as
   * already drawn in place of drawing it again at every step, and draws it
   * sharp once it stops. Translate and scale change together in step, so
   * the point under the cursor stays put all the way.
   */
  useEffect(() => {
    const v = viewport.current;
    if (!v) return;
    let quiet: number | null = null;
    /*
     * Coalesced: the first notch applies at once (no lag); notches that come
     * while a frame is pending add up and apply together at that frame, so
     * the board changes at most once a frame however fast the wheel turns.
     */
    let frame: number | null = null;
    let pending = 0;
    let anchor = { x: 0, y: 0 };
    const flush = () => {
      frame = null;
      if (pending === 0) return;
      const dy = pending;
      pending = 0;
      if (apply(dy, anchor.x, anchor.y)) frame = requestAnimationFrame(flush);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = v.getBoundingClientRect();
      anchor = { x: e.clientX - r.left, y: e.clientY - r.top };
      /* Lines and pages, as some mice send, count as a notch's worth of pixels. */
      const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 100 : 1);
      if (frame !== null) {
        pending += dy;
        return;
      }
      if (apply(dy, anchor.x, anchor.y)) frame = requestAnimationFrame(flush);
    };
    const apply = (dy: number, mx: number, my: number) => {
      if (falling.current) return false;
      const { zoom: z, offset: o } = live.current;
      const nz = Math.min(4, Math.max(floorZoom(), z * Math.exp(-dy * 0.0015)));
      if (nz === z) return false;
      const next = { x: mx - ((mx - o.x) * nz) / z, y: my - ((my - o.y) * nz) / z };
      live.current = { ...live.current, zoom: nz, offset: next };
      /*
       * Marked moving here, before the scale changes (not only after React
       * renders it): the board is a layer of its own already when the new
       * scale comes, so the browser scales it as drawn and draws it again
       * only once the wheel stops. The viewport too: the 3D view's labels,
       * on a layer of their own, glide with the board.
       */
      if (zoomer.current) markMoving(zoomer.current, z, nz, true);
      document.documentElement.classList.add('map-moving');
      v.classList.add('zooming');
      if (quiet !== null) clearTimeout(quiet);
      quiet = window.setTimeout(() => {
        quiet = null;
        zoomer.current?.classList.remove('zooming');
        v.classList.remove('zooming');
      }, 200);
      setZoom(nz);
      setOffset(next);
      return true;
    };
    v.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      v.removeEventListener('wheel', onWheel);
      if (quiet !== null) clearTimeout(quiet);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, []);

  /* Escape clears the ruler. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRuler(null);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (props.tool !== 'ruler') setRuler(null);
    if (props.tool !== 'height') setPaint(null);
    if (props.tool !== 'shape') setSketch(null);
    if (props.tool !== 'map') setEditLine(null);
  }, [props.tool]);

  /** The foot under the pointer. */
  const feet = (e: { clientX: number; clientY: number }): Cell => {
    if (tilted || cam.yaw) {
      const p = at(e);
      return { x: Math.min(map.width - 1, Math.max(0, Math.floor(p.x))), y: Math.min(map.height - 1, Math.max(0, Math.floor(p.y))) };
    }
    const r = svg.current!.getBoundingClientRect();
    return {
      x: Math.min(map.width - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * map.width))),
      y: Math.min(map.height - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * map.height))),
    };
  };
  /** Whether the pointer is over the map itself, not the ground past its edge. */
  const onMap = (e: { clientX: number; clientY: number }) => {
    let x: number, y: number;
    if (tilted || cam.yaw) ({ x, y } = at(e));
    else {
      const r = svg.current!.getBoundingClientRect();
      x = ((e.clientX - r.left) / r.width) * map.width;
      y = ((e.clientY - r.top) / r.height) * map.height;
    }
    return x >= 0 && y >= 0 && x < map.width && y < map.height;
  };
  /** The grid corner nearest the pointer, on the editor's grid. */
  const corner = (e: { clientX: number; clientY: number }): Cell => {
    const p = at(e);
    const k = props.editFt ?? 5;
    const snap = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v / k) * k));
    return { x: snap(p.x, map.width), y: snap(p.y, map.height) };
  };
  /** The point under the pointer, in feet (not rounded to a cell). */
  const at = (e: { clientX: number; clientY: number }) => {
    if (tilted || cam.yaw) {
      const v = viewport.current!.getBoundingClientRect();
      const p = pick({ x: e.clientX - v.left, y: e.clientY - v.top });
      return { x: p.x / PX, y: p.y / PX };
    }
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * map.width, y: ((e.clientY - r.top) / r.height) * map.height };
  };
  /*
   * Where each throw of dice lies: the spot in the view it was thrown to,
   * turned once into a place on the board, its dice scaled against the zoom
   * of that moment so they look the same size whatever the zoom.
   */
  const lying = useRef(new Map<number, Lying>());
  const placeDice = (d: Shown): Lying => {
    const had = lying.current.get(d.id);
    if (had) return had;
    /* The board as it shows: the view, cut to the map where the map is smaller (tilted, the view alone). */
    const v = viewport.current!.getBoundingClientRect();
    const m = tilted || cam.yaw ? v : svg.current!.getBoundingClientRect();
    const left = Math.max(v.left, m.left);
    const top = Math.max(v.top, m.top);
    const w = Math.max(0, Math.min(v.right, m.right) - left);
    const h = Math.max(0, Math.min(v.bottom, m.bottom) - top);
    /* Kept in from the edge far enough that the whole throw shows. */
    const inset = Math.min(80, w / 2, h / 2);
    /* At the foot, further in: clear of the map's controls along the bottom. */
    const foot = d.ny > 0.7 ? Math.min(130, h / 2) : inset;
    const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
    const p = at({
      clientX: clamp(left + (w * d.x) / 100, left + inset, left + w - inset),
      clientY: clamp(top + (h * d.y) / 100, top + inset, top + h - foot),
    });
    /* The caption at the seat, just in from the edge (at the head or foot, room left either side for its words). */
    const room = Math.abs(d.nx) > 0.5 ? Math.min(12, w / 2) : Math.min(150, w / 2);
    /* Clear of the map's tool rail, where it stands over the board's left edge. */
    const rail = document.querySelector('.toolbar[aria-label="Map tools"]')?.getBoundingClientRect();
    const railRight = rail && rail.width && rail.left < left + w / 2 ? Math.max(0, rail.right - left + 8) : 0;
    const e = at({
      clientX: clamp(left + (w * d.sx) / 100, left + Math.max(room, d.nx < -0.5 ? railRight : 0), left + w - room),
      /* On a side, a little below the seat. */
      clientY: clamp(top + (h * d.sy) / 100 + (Math.abs(d.nx) > 0.5 ? 46 : 0), top + Math.min(22, h / 2), top + h - Math.min(22, h / 2)),
    });
    const mid = at({ clientX: left + w / 2, clientY: top + h / 2 });
    const placed = {
      x: p.x * PX,
      y: p.y * PX,
      scale: Math.min(3, Math.max(0.4, 1 / live.current.zoom)),
      edge: { x: e.x * PX, y: e.y * PX },
      mid: { x: mid.x * PX, y: mid.y * PX },
    };
    if (lying.current.size > 40) for (const id of lying.current.keys()) if (!props.dice?.some((x) => x.id === id)) lying.current.delete(id);
    lying.current.set(d.id, placed);
    return placed;
  };
  /*
   * The shape a drag draws: corners on the 5 ft grid (Alt: any foot). A box
   * from corner to corner, Shift making it square; a circle out from its
   * centre, its radius in whole squares.
   */
  const shapeOf = (from: { x: number; y: number }, e: { clientX: number; clientY: number; shiftKey: boolean; altKey: boolean }) => {
    /* Placed on the 1 ft grid (a circle centred on a square, as a token stands); sized in 5 ft steps (Alt: 1 ft). */
    const step = e.altKey ? 1 : 5;
    const snap = (v: number) => Math.round(v / step) * step;
    const to = at(e);
    if (props.shapeKind === 'circle') {
      const cx = Math.floor(from.x) + 0.5;
      const cy = Math.floor(from.y) + 0.5;
      const r = snap(Math.hypot(to.x - cx, to.y - cy));
      return { kind: 'circle' as const, x: cx - r, y: cy - r, w: 2 * r, h: 2 * r };
    }
    const x0 = Math.round(from.x);
    const y0 = Math.round(from.y);
    let dx = snap(to.x - x0);
    let dy = snap(to.y - y0);
    if (e.shiftKey) {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx < 0 ? -1 : 1) * side;
      dy = (dy < 0 ? -1 : 1) * side;
    }
    return { kind: 'rect' as const, x: Math.min(x0, x0 + dx), y: Math.min(y0, y0 + dy), w: Math.abs(dx), h: Math.abs(dy) };
  };
  const tokenUnder = (target: EventTarget | null) =>
    ((target as Element | null)?.closest?.('[data-token]') as Element | null)?.getAttribute('data-token') ?? null;
  /*
   * The figure under the pointer. In the 3D view the browser sometimes
   * reports the floor over a figure (it sorts the board's planes its own
   * way), so then the figures' pictures as drawn are looked at too: the
   * nearest to the viewer (lowest on the screen) whose face is under it;
   * failing that, the token whose base on the board is under it.
   */
  const tokenAt = (target: EventTarget | null, e?: { clientX: number; clientY: number }) => {
    const hit = tokenUnder(target);
    if (hit || !tilted || !e) return hit;
    return figureAt(e);
  };
  /** The figure drawn under a point of the screen, by geometry alone: a 3D figure's picture, then a token's round on the board. `skip`: one to look past. */
  const figureAt = (e: { clientX: number; clientY: number }, skip?: string) => {
    if (tilted) {
      let best: { id: string; y: number } | null = null;
      for (const f of viewport.current?.querySelectorAll('.standees .standee-face') ?? []) {
        const r = f.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
        const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
        const id = f.closest('[data-token]')?.getAttribute('data-token');
        if (id && id !== skip && dx * dx + dy * dy <= 1 && (!best || r.bottom > best.y)) best = { id, y: r.bottom };
      }
      if (best) return best.id;
    }
    /* The bases on the board: the point of the board under the pointer, within a token's round. */
    const q = at(e);
    const base = shown
      .filter((cr) => cr.id !== skip)
      .map((cr) => ({ id: cr.id, d: Math.hypot(q.x * PX - c(cr.pos.x), q.y * PX - c(cr.pos.y)) - baseRadius(cr) }))
      .filter((x) => x.d <= 0)
      .sort((a, b) => a.d - b.d)[0];
    return base?.id ?? null;
  };

  /* A move dropped (or right clicked): sent, the token shown where it lands unless it will walk there. */
  const sendMove = (id: string, path: Cell[], dragged: boolean) => {
    const to = path[path.length - 1];
    const from = board.creatures[id]?.pos;
    const mark = to && from && (dragged || !props.walksFor?.(id)) ? { id, to, from } : null;
    setLanding(mark);
    landWhenAnswered(mark, props.onDrop(id, path, dragged));
  };
  const landWhenAnswered = (mark: { id: string; to: Cell; from: Cell } | null, answer: unknown) => {
    const end = (ok: boolean) => setLanding((l) => (mark && l === mark ? { ...mark, settled: true, ok } : l));
    void Promise.resolve(answer).then(
      (r) => end(r !== false),
      () => end(false),
    );
  };
  /* A strike dropped (or right clicked): moving beside the foe first, where it must. */
  const sendStrike = (id: string, targetId: string, plan: StrikePlan, dragged: boolean) => {
    const from = board.creatures[id]?.pos;
    const mark = plan.path.length && from && (dragged || !props.walksFor?.(id)) ? { id, to: plan.to, from } : null;
    if (mark) setLanding(mark);
    landWhenAnswered(mark, props.onStrike!(id, targetId, plan, dragged));
  };
  /*
   * A token of the viewer's chosen, which they may move: a right click on
   * the map moves it there, and on a foe strikes it, as dropping a drag
   * would. On a token (itself, a friend), the menu as ever.
   */
  const rightMover =
    props.selectedId && props.tool === 'inspect' && !props.aiming && board.creatures[props.selectedId] && props.canDrag(props.selectedId)
      ? props.selectedId
      : null;
  const rightPlans = useRef<{
    board: RulesBoard;
    mover: string;
    key: string;
    strike: { foe: string; plan: StrikePlan | null } | null;
    move: MovePlan | null;
  } | null>(null);
  /* own: the token under the pointer (as it went down, for a click: the map holds the pointer after). */
  const rightTarget = (e: { clientX: number; clientY: number; target: EventTarget | null }, own = tokenAt(e.target, e)) => {
    if (!rightMover) return null;
    const other = figureAt(e, rightMover) ?? (own && own !== rightMover ? own : null);
    if (own === rightMover && !other) return { kind: 'menu' as const };
    /*
     * Another token: a foe that can be struck is struck. A bystander or a foe not to be struck now is walked up to, as near as it
     * gets; the dead are no obstacle, nor is a friend (they may share ground), and the move goes right where the pointer is.
     */
    const mc = board.creatures[rightMover];
    const oc = other ? board.creatures[other] : undefined;
    const dead = !!oc && (!isAlive(oc) || oc.death.dead);
    const foe = oc && !dead && mc && isHostile(mc, oc) ? other : null;
    /* A friend on the same side may be stood on, as with a drag: the move goes right where the pointer is. */
    const beside = oc && !dead && oc.side !== mc?.side ? other : null;
    /* Off the map altogether: nowhere to go. */
    if (!other && !onMap(e)) return { kind: 'blocked' as const, near: null };
    const cell = beside ? oc!.pos : feet(e);
    const key = beside ? `by:${beside}` : `${cell.x},${cell.y}`;
    const r = rightPlans.current;
    if (!(r && r.board === board && r.mover === rightMover && r.key === key)) {
      const strike = foe && props.strikeAt && props.onStrike ? { foe, plan: props.strikeAt(rightMover, foe, mc!.pos, true) } : null;
      rightPlans.current = { board, mover: rightMover, key, strike, move: strike?.plan ? null : props.planPath(rightMover, cell, beside ?? undefined) };
    }
    const now = rightPlans.current!;
    /* On its walk in an encounter: no other move, nor a strike that needs a step first. */
    const locked = !!props.moveLocked?.(rightMover);
    if (foe && now.strike?.plan?.refused) return { kind: 'noShot' as const, near: other };
    /* The GM's lock: a strike from where it stands still goes; anything that takes a step does not. */
    const stopped = props.gmLocked ? ('padlock' as const) : ('blocked' as const);
    if (foe && now.strike?.plan)
      return locked && now.strike.plan.path.length ? { kind: stopped, near: other } : { kind: 'strike' as const, foe, plan: now.strike.plan };
    if (props.gmLocked) return { kind: 'padlock' as const, near: other };
    if (!now.move || locked) return { kind: 'blocked' as const, near: other };
    return { kind: 'move' as const, path: now.move.path, aim: now.move.aim, near: other };
  };
  const [rightAim, setRightAim] = useState<{ kind: keyof typeof RIGHT_CURSORS; foe: string | null; edge?: Edge['mode'] } | null>(null);
  const aimAt = (e: React.PointerEvent | null) => {
    const t = e ? rightTarget(e) : null;
    const next =
      t && t.kind !== 'menu'
        ? {
            kind:
              t.kind === 'strike'
                ? t.plan.shot
                  ? t.plan.canAttack
                    ? ('shoot' as const)
                    : ('noShot' as const)
                  : t.plan.canAttack
                    ? ('strike' as const)
                    : ('spent' as const)
                : t.kind === 'move' && t.aim
                  ? t.aim
                  : t.kind,
            foe:
              t.kind === 'strike' ? t.foe : t.kind === 'move' || t.kind === 'blocked' || t.kind === 'padlock' || t.kind === 'noShot' ? (t.near ?? null) : null,
            ...(t.kind === 'strike' && t.plan.canAttack && t.plan.edge ? { edge: t.plan.edge.mode } : {}),
          }
        : null;
    if (next?.kind !== rightAim?.kind || next?.foe !== rightAim?.foe || next?.edge !== rightAim?.edge) setRightAim(next);
  };
  const rightCursor = rightAim
    ? rightAim.edge && (rightAim.kind === 'strike' || rightAim.kind === 'shoot')
      ? edgeCursor(rightAim.kind, { mode: rightAim.edge, why: [] })
      : RIGHT_CURSORS[rightAim.kind]
    : null;
  /*
   * Shift held, with a token chosen: the way a right click would take it to the point under the pointer, drawn on the map and
   * redrawn as the pointer moves; let go of Shift and it is gone. Not into ground never seen (that would show what the fog hides).
   */
  const lastPtr = useRef<{ clientX: number; clientY: number; target: EventTarget | null } | null>(null);
  const shiftHeld = useRef(false);
  const [peek, setPeek] = useState<Peek | null>(null);
  const peekAt = (e: { clientX: number; clientY: number; target: EventTarget | null } | null) => {
    const t = e && shiftHeld.current ? rightTarget(e) : null;
    /*
     * What a right click would do, drawn as its cursor has it: the walk (yellow, with the cursor's badge at its end, where it only
     * goes as near as it can), a strike's step up, or a red cross where it would not move at all. Into the fog the way is not drawn
     * (it would show what the fog hides): a straight line to the point, with a question.
     */
    let next: Peek | null = null;
    if (t?.kind === 'move')
      next =
        t.aim === 'unclear'
          ? { path: [feet(e!)], aim: 'unclear', warn: null }
          : { path: t.path, aim: t.aim ?? null, warn: rightPlans.current?.move?.warn ?? null };
    else if (t?.kind === 'strike' && t.plan.path.length) next = { path: t.plan.path, aim: null, warn: null };
    else if (t?.kind === 'blocked' || t?.kind === 'padlock') next = { no: feet(e!) };
    const key = (k: Peek | null) => (!k ? '' : 'no' in k ? `no:${k.no.x},${k.no.y}` : `${k.aim}:${k.path.map((q) => `${q.x},${q.y}`).join(';')}`);
    setPeek((was) => (key(was) === key(next) ? was : next));
  };
  const peekRef = useRef(peekAt);
  peekRef.current = peekAt;
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' || shiftHeld.current) return;
      shiftHeld.current = true;
      peekRef.current(lastPtr.current);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== 'Shift') return;
      shiftHeld.current = false;
      setPeek(null);
    };
    const off = () => {
      shiftHeld.current = false;
      setPeek(null);
    };
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', off);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', off);
    };
  }, []);
  /* Over a token: the strike cursor on the foe a right click would strike. */
  const tokenCursor = (id: string) => {
    if (props.aiming) return aimCursor(props.edgeAt?.(id));
    if (rightAim?.foe === id && rightCursor) return rightCursor;
    /* An attack picked on the sheet: a click on a foe makes it, its edge on the cursor. */
    const edge = props.edgeAt?.(id);
    return edge ? aimCursor(edge) : 'pointer';
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    lastEvent.current = e;
    if (e.button === 2) {
      const r = viewport.current!.getBoundingClientRect();
      gesture.current = {
        kind: 'right',
        x: e.clientX,
        y: e.clientY,
        ox: offset.x,
        oy: offset.y,
        t: performance.now(),
        panning: false,
        cell: feet(e),
        id: tokenAt(e.target, e),
        at: { x: e.clientX - r.left, y: e.clientY - r.top },
      };
      return;
    }
    if (e.button === 1 || (e.button === 0 && props.tool === 'pan' && !props.aiming)) {
      gesture.current = { kind: 'pan', x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
      return;
    }
    if (e.button !== 0) return;
    /* A repeating picture armed: a drag covers an area with it. */
    if (props.drawArea && !props.aiming) {
      gesture.current = { kind: 'area', from: at(e), x: e.clientX, y: e.clientY, dragging: false };
      return;
    }
    /* The group's knob, or the turning knob of a picked picture that is one of a group: the whole group turns. */
    const turnKnob = !!(e.target as Element).closest?.('[data-group-turn]');
    const pickedTurn =
      !!props.arrange?.picked &&
      group.length > 1 &&
      group.includes(props.arrange.picked) &&
      (e.target as Element).closest?.('[data-handle]')?.getAttribute('data-handle') === 'rot';
    if ((turnKnob || pickedTurn) && props.onGroupTurn && !props.aiming) {
      const b = groupBounds();
      if (b) {
        gesture.current = { kind: 'turn', cx: b.cx, cy: b.cy, a0: angleFrom(b.cx, b.cy, at(e)) };
        return;
      }
    }
    /* The GM arranging pictures: a handle of the picked one, or a picture where no token stands. */
    if (props.arrange && !props.aiming) {
      const handle = (e.target as Element).closest?.('[data-handle]')?.getAttribute('data-handle') as ImageHandle | 'props' | null;
      const picked = props.arrange.picked ? props.images?.find((m) => m.id === props.arrange!.picked) : undefined;
      /* Its ⚙: its properties. */
      if (handle === 'props' && picked) {
        props.arrange.onOpen?.(picked.id);
        return;
      }
      const hit = handle && picked ? picked : tokenAt(e.target, e) ? null : imageAt(props.images ?? [], at(e));
      /* One of a group, taken by its middle: the whole group goes (below). */
      const grouped = !!hit && !handle && group.length > 1 && group.includes(hit.id);
      /* Pressed twice quickly: its properties. */
      const again = lastPress.current;
      lastPress.current = { id: hit && !handle ? hit.id : null, t: e.timeStamp };
      if (hit && !handle && again.id === hit.id && e.timeStamp - again.t < 400 && props.arrange.onOpen) {
        lastPress.current = { id: null, t: 0 };
        if (hit.id !== props.arrange.picked) props.arrange.onPick(hit.id);
        props.arrange.onOpen(hit.id);
        return;
      }
      if (hit && !grouped) {
        if (hit.id !== props.arrange.picked) props.arrange.onPick(hit.id);
        gesture.current = {
          kind: 'image',
          id: hit.id,
          handle: handle && picked ? (handle as ImageHandle) : 'move',
          from: at(e),
          x: e.clientX,
          y: e.clientY,
          was: hit,
          dragging: false,
        };
        return;
      }
      if (!hit && props.arrange.picked) props.arrange.onPick(null);
    }
    if (props.tool === 'ruler' && !props.aiming) {
      const p = feet(e);
      setRuler({ from: p, to: p });
      gesture.current = { kind: 'ruler' };
      return;
    }
    if (props.tool === 'shape' && !props.aiming && props.onShape) {
      const p = at(e);
      /* Pressing on the picked shape drags it, where the viewer may move it. */
      const picked = props.selectedShape ? props.shapes.find((x) => x.id === props.selectedShape) : undefined;
      if (picked && shapeAt([picked], p) && props.onMoveShape && (props.canEditShape?.(picked.id) ?? true)) {
        gesture.current = { kind: 'shapeMove', id: picked.id, x: p.x, y: p.y, dragging: false };
        return;
      }
      gesture.current = { kind: 'shape', x: p.x, y: p.y };
      return;
    }
    if (props.tool === 'map' && props.onEdit) {
      const p = feet(e);
      const from = corner(e);
      gesture.current = { kind: 'edit', last: p, from, x: e.clientX, y: e.clientY };
      if (props.editKind === 'brush') props.onEdit({ kind: 'stroke', from: p, to: p });
      return;
    }
    if (props.tool === 'height' && !props.aiming && props.onPaintHeight) {
      const p = feet(e);
      setPaint({ from: p, to: p });
      gesture.current = { kind: 'paint' };
      return;
    }
    const id = tokenAt(e.target, e);
    /* The GM grabs a placed object under the pointer (a token there wins). */
    const obj = !id && !props.aiming && props.tool === 'inspect' && props.onMoveObject ? objectNear(feet(e)) : undefined;
    if (obj) {
      gesture.current = { kind: 'object', id: obj.id, x: e.clientX, y: e.clientY, dragging: false };
      return;
    }
    /* Pressing on the picked shape, where no token or object is, drags it (shapes are the last thing a click finds). */
    if (!id && !props.aiming && props.tool === 'inspect' && props.selectedShape && props.onMoveShape) {
      const p = at(e);
      const picked = props.shapes.find((x) => x.id === props.selectedShape);
      if (picked && shapeAt([picked], p) && (props.canEditShape?.(picked.id) ?? true)) {
        gesture.current = { kind: 'shapeMove', id: picked.id, x: p.x, y: p.y, dragging: false };
        return;
      }
    }
    const pt = at(e);
    const pic = !id && props.tool === 'inspect' && !props.aiming ? (imageAt(grabbable, pt)?.id ?? null) : null;
    gesture.current = { kind: 'press', id, x: e.clientX, y: e.clientY, dragging: false, plan: null, to: null, from: feet(e), shift: e.shiftKey, pic, pt };
  };
  /* The nearest placed object within 2 ft of a point. */
  const objectNear = (p: Cell) =>
    (props.objects ?? [])
      .map((o) => ({ o, d: Math.hypot(o.pos.x - p.x, o.pos.y - p.y) }))
      .filter((x) => x.d <= 2)
      .sort((a, b) => a.d - b.d)[0]?.o;

  /*
   * The last pointer event of a gesture under way: if its release is never heard (let go outside the window, the capture
   * lost, the browser cancelling the pointer), the gesture ends there, as if let go where the pointer was last seen.
   */
  const lastEvent = useRef<React.PointerEvent | null>(null);
  const missedRelease = () => {
    const last = lastEvent.current;
    lastEvent.current = null;
    if (gesture.current && last) onPointerUp(last);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    /* A gesture going on with no button held: its release went unheard. */
    if (gesture.current && e.pointerType === 'mouse' && e.buttons === 0) return missedRelease();
    if (gesture.current) lastEvent.current = e;
    const g = gesture.current;
    const p = feet(e);
    props.onHover(p);
    if (props.follower) {
      const r = viewport.current!.getBoundingClientRect();
      setPointer({ x: e.clientX - r.left, y: e.clientY - r.top });
    }
    if (!g) {
      const over = !!props.onMoveObject && props.tool === 'inspect' && !props.aiming && !!objectNear(p);
      if (over !== overObj) setOverObj(over);
      aimAt(over ? null : e);
      lastPtr.current = { clientX: e.clientX, clientY: e.clientY, target: e.target };
      if (shiftHeld.current) peekAt(over ? null : e);
      return;
    }
    if (g.kind === 'pan') setOffset({ x: g.ox + e.clientX - g.x, y: g.oy + e.clientY - g.y });
    else if (g.kind === 'right') {
      if (!g.panning && Math.hypot(e.clientX - g.x, e.clientY - g.y) < RIGHT_PAN_PX) return;
      g.panning = true;
      setOffset({ x: g.ox + e.clientX - g.x, y: g.oy + e.clientY - g.y });
    } else if (g.kind === 'ruler') setRuler((r) => r && { from: r.from, to: p });
    else if (g.kind === 'paint') setPaint((r) => r && { from: r.from, to: p });
    else if (g.kind === 'area') {
      if (!g.dragging && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      g.dragging = true;
      setArea({ from: g.from, to: at(e), free: e.shiftKey });
    } else if (g.kind === 'edit') {
      const kind = props.editKind;
      if (kind === 'brush') {
        if (p.x !== g.last.x || p.y !== g.last.y) props.onEdit?.({ kind: 'stroke', from: g.last, to: p });
        g.last = p;
      } else if (kind === 'line' || kind === 'room' || kind === 'door') {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
        setEditLine({ kind, from: g.from, to: corner(e) });
      }
    } else if (g.kind === 'shape') {
      const sh = shapeOf(g, e);
      setSketch(sh.w > 0 && sh.h > 0 ? sh : null);
    } else if (g.kind === 'turn') {
      let deg = angleFrom(g.cx, g.cy, at(e)) - g.a0;
      if (!e.shiftKey) deg = Math.round(deg / 5) * 5;
      deg = ((deg % 360) + 360) % 360;
      setGroupTurn({ cx: g.cx, cy: g.cy, deg });
    } else if (g.kind === 'image') {
      if (!g.dragging && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 3) return;
      g.dragging = true;
      const to = dragImage(g.was, g.handle, g.from, at(e), { free: e.shiftKey, maxX: map.width, maxY: map.height });
      setImageDrag({ ...g.was, ...to });
    } else if (g.kind === 'shapeMove') {
      const p2 = at(e);
      const dx = Math.round(p2.x - g.x);
      const dy = Math.round(p2.y - g.y);
      if (!g.dragging && !dx && !dy) return;
      g.dragging = true;
      setShapeDrag({ id: g.id, dx, dy });
    } else if (g.kind === 'object') {
      if (!g.dragging && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      g.dragging = true;
      setObjDrag({ id: g.id, to: p });
    } else if (g.kind === 'press' && g.pic) {
      if (!g.dragging && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      g.dragging = true;
      const was = props.images?.find((m) => m.id === g.pic);
      if (!was) return;
      if (group.length > 1 && group.includes(was.id) && props.onGroupDrop) {
        g.group = true;
        g.to = p;
        setGroupDrag({ dx: p.x - g.from.x, dy: p.y - g.from.y });
      } else setImageDrag({ ...was, ...dragImage(was, 'move', g.pt!, at(e), { free: e.shiftKey, maxX: map.width, maxY: map.height }) });
    } else if (!g.id && !props.aiming && props.tool === 'inspect' && props.onGroup) {
      if (!g.dragging && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      g.dragging = true;
      g.box = true;
      if (tilted || cam.yaw) {
        const r = viewport.current!.getBoundingClientRect();
        setScreenBox({ x0: g.x - r.left, y0: g.y - r.top, x1: e.clientX - r.left, y1: e.clientY - r.top });
      } else setBox({ from: g.from, to: p });
    } else if (g.id && group.length > 1 && group.includes(g.id) && !props.aiming && props.tool === 'inspect' && props.onGroupDrop) {
      if (!g.dragging && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      g.dragging = true;
      g.group = true;
      g.to = p;
      const lead = board.creatures[g.id];
      if (lead) setGroupDrag({ dx: p.x - lead.pos.x, dy: p.y - lead.pos.y });
    } else if (g.id && !props.aiming && props.tool === 'inspect' && props.canDrag(g.id) && !props.moveLocked?.(g.id)) {
      if (!g.dragging && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      g.dragging = true;
      /* Onto a foe: a strike, from the side it came in from. */
      const foe = props.strikeAt ? figureAt(e, g.id) : null;
      if (foe) {
        const t = board.creatures[foe];
        const from = g.approach ?? board.creatures[g.id]?.pos ?? p;
        const key = t ? `${foe}:${Math.round(Math.atan2(from.y - t.pos.y - 0.5, from.x - t.pos.x - 0.5) / (Math.PI / 36))}` : foe;
        const plan = g.strike?.key === key ? g.strike.plan : props.strikeAt!(g.id, foe, from);
        if (plan) {
          if (g.strike?.key !== key) {
            g.strike = { targetId: foe, plan, key };
            g.to = plan.to;
            g.plan = plan.path.length ? { path: plan.path, warn: null, ...(plan.costFt !== undefined ? { costFt: plan.costFt } : {}) } : null;
            setDrag({ id: g.id, to: plan.to, plan: g.plan });
            const name = board.creatures[foe]?.name ?? 'it';
            setStriking({
              targetId: foe,
              can: plan.canAttack,
              title: plan.canAttack
                ? `Drop to ${plan.draw ? 'draw and ' : ''}strike ${name} with ${plan.attackName}`
                : `${plan.reason ?? 'No action left'}: dropping moves beside ${name} only`,
            });
          }
          return;
        }
      }
      if (g.strike) setStriking(null);
      g.strike = null;
      /* Unrounded: just outside the foe a whole foot swings the angle by 20 degrees. */
      g.approach = at(e);
      g.to = p;
      g.plan = props.planPath(g.id, p);
      setDrag({ id: g.id, to: p, plan: g.plan });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    lastEvent.current = null;
    const g = gesture.current;
    gesture.current = null;
    if (striking && !(g?.kind === 'press' && g.strike)) setStriking(null);
    if (g?.kind === 'right') {
      rightUp.current = performance.now();
      /* A quick flick that barely moved is still a click: the map goes back where it was. */
      const quick = performance.now() - g.t < RIGHT_CLICK_MS && Math.hypot(e.clientX - g.x, e.clientY - g.y) < RIGHT_FLICK_PX;
      if (g.panning && !quick) return;
      if (g.panning) setOffset({ x: g.ox, y: g.oy });
      setDrag(null);
      /* The GM with a piece picked: it goes there, its riders with it. */
      const piece = carried();
      if (piece && props.onCarry && !g.id) {
        props.onCarry(piece.id, at(e));
        return;
      }
      const t = rightTarget(e, g.id);
      if (t && (t.kind === 'move' || t.kind === 'strike')) {
        setStriking(null);
        if (t.kind === 'move') sendMove(rightMover!, t.path, false);
        else if (t.kind === 'strike') sendStrike(rightMover!, t.foe, t.plan, false);
        return;
      }
      /* Out of reach: the cursor says so, and nothing happens. */
      if (t?.kind === 'blocked' || t?.kind === 'padlock' || t?.kind === 'noShot') return;
      props.onMenu(g.cell, g.id, g.at);
      return;
    }
    if (g?.kind === 'shape') {
      const sh = shapeOf(g, e);
      setSketch(null);
      if (sh.w > 0 && sh.h > 0) props.onShape?.(sh);
      else props.onPickShape?.(shapeAt(props.shapes, at(e))?.id ?? null);
      return;
    }
    if (g?.kind === 'turn') {
      const turned = groupTurn;
      if (!turned?.deg) return setGroupTurn(null);
      holdUntil(setGroupTurn, turned, props.onGroupTurn?.(g.cx, g.cy, Math.round(turned.deg * 10) / 10));
      return;
    }
    if (g?.kind === 'image') {
      if (!g.dragging) return setImageDrag(null);
      const to = dragImage(g.was, g.handle, g.from, at(e), { free: e.shiftKey, maxX: map.width, maxY: map.height });
      const was = g.was;
      if (to.x !== was.x || to.y !== was.y || to.w !== was.w || to.h !== was.h || (to.rot ?? 0) !== (was.rot ?? 0)) {
        const dropped = { ...was, ...to };
        holdUntil(setImageDrag, dropped, props.arrange?.onChange(g.id, { x: to.x, y: to.y, w: to.w, h: to.h, rot: to.rot ?? 0 }));
      } else setImageDrag(null);
      return;
    }
    if (g?.kind === 'shapeMove') {
      setShapeDrag(null);
      const sh = props.shapes.find((x) => x.id === g.id);
      const p2 = at(e);
      const dx = Math.round(p2.x - g.x);
      const dy = Math.round(p2.y - g.y);
      if (sh && g.dragging && (dx || dy)) props.onMoveShape?.(g.id, sh.x + dx, sh.y + dy);
      return;
    }
    if (g?.kind === 'object') {
      setObjDrag(null);
      if (!g.dragging) return props.onPoint(feet(e));
      const o = props.objects?.find((x) => x.id === g.id);
      const to = feet(e);
      if (o && (o.pos.x !== to.x || o.pos.y !== to.y)) props.onMoveObject?.(g.id, to);
      return;
    }
    if (g?.kind === 'edit') {
      setEditLine(null);
      const kind = props.editKind;
      const moved = Math.hypot(e.clientX - g.x, e.clientY - g.y) >= 5;
      if (kind === 'fill' || kind === 'light' || kind === 'label' || (kind === 'door' && !moved)) props.onEdit?.({ kind: 'click', at: feet(e) });
      else if ((kind === 'line' || kind === 'door') && moved) props.onEdit?.({ kind: 'line', from: g.from, to: corner(e) });
      else if (kind === 'room' && moved) props.onEdit?.({ kind: 'room', from: g.from, to: corner(e) });
      return;
    }
    if (g?.kind === 'area') {
      setArea(null);
      if (!g.dragging || !props.drawArea) return props.onPoint(feet(e));
      const r = areaBox({ from: g.from, to: at(e), free: e.shiftKey });
      if (r) props.drawArea.onArea(r);
      return;
    }
    if (g?.kind === 'paint') {
      if (paint) {
        const b = paintBox(paint.from, feet(e));
        props.onPaintHeight?.(b.from, b.to);
      }
      setPaint(null);
      return;
    }
    if (!g || g.kind !== 'press') return;
    if (g.box) {
      setBox(null);
      setScreenBox(null);
      const to = feet(e);
      const [x0, x1] = [Math.min(g.from.x, to.x), Math.max(g.from.x, to.x)];
      const [y0, y1] = [Math.min(g.from.y, to.y), Math.max(g.from.y, to.y)];
      /* Tilted or turned: those whose square, as seen, is inside the box drawn on the screen. */
      const r = viewport.current!.getBoundingClientRect();
      const v = viewOf(cam, zoom, offset);
      const [sx0, sx1] = [Math.min(g.x, e.clientX) - r.left, Math.max(g.x, e.clientX) - r.left];
      const [sy0, sy1] = [Math.min(g.y, e.clientY) - r.top, Math.max(g.y, e.clientY) - r.top];
      const seen = (cr: Creature) => {
        const q = onScreen({ x: c(cr.pos.x), y: c(cr.pos.y) }, zAt(cr.pos), v);
        const inside = (y: number) => q.x >= sx0 && q.x <= sx1 && y >= sy0 && y <= sy1;
        /* A standing card's face is over its square: either counts. */
        const r = baseRadius(cr);
        const d = 2 * r;
        const face = tilted && !props.view3d?.chips && !isDead(cr) ? (d + Math.max(6, d * 0.45) - r) * cam.rise * zoom : 0;
        return inside(q.y) || (face > 0 && inside(q.y - face));
      };
      const inBox = Object.values(board.creatures)
        .filter(
          (cr) => (tilted || cam.yaw ? seen(cr) : cr.pos.x >= x0 && cr.pos.x <= x1 && cr.pos.y >= y0 && cr.pos.y <= y1) && (props.groupable?.(cr.id) ?? true),
        )
        .map((cr) => cr.id);
      /* Pictures the GM may take hold of, by their middles. */
      const pics = grabbable
        .filter((m) =>
          tilted || cam.yaw
            ? (() => {
                const q = onScreen({ x: m.x * PX, y: m.y * PX }, zAt({ x: Math.floor(m.x), y: Math.floor(m.y) }), v);
                return q.x >= sx0 && q.x <= sx1 && q.y >= sy0 && q.y <= sy1;
              })()
            : m.x >= x0 && m.x <= x1 + 1 && m.y >= y0 && m.y <= y1 + 1,
        )
        .map((m) => m.id);
      inBox.push(...pics);
      props.onGroup?.(g.shift ? [...new Set([...group, ...inBox])] : inBox);
      return;
    }
    if (g.group) {
      const lead = g.id ? board.creatures[g.id]?.pos : g.from;
      if (!g.to || !lead) return setGroupDrag(null);
      const by = { dx: g.to.x - lead.x, dy: g.to.y - lead.y };
      holdUntil(setGroupDrag, by, props.onGroupDrop?.((g.id ?? g.pic)!, g.to, by));
      return;
    }
    if (g.pic && g.dragging) {
      const was = props.images?.find((m) => m.id === g.pic);
      if (!was) return setImageDrag(null);
      const to = dragImage(was, 'move', g.pt!, at(e), { free: e.shiftKey, maxX: map.width, maxY: map.height });
      if (to.x !== was.x || to.y !== was.y) holdUntil(setImageDrag, { ...was, ...to }, props.onShiftImages?.([was.id], to.x - was.x, to.y - was.y));
      else setImageDrag(null);
      return;
    }
    if (g.dragging && g.id && g.strike && props.onStrike) {
      setDrag(null);
      setStriking(null);
      sendStrike(g.id, g.strike.targetId, g.strike.plan, true);
      return;
    }
    if (g.dragging) {
      setDrag(null);
      if (g.id && g.plan) sendMove(g.id, g.plan.path, true);
      return;
    }
    if (props.tool === 'ping' && !props.aiming) props.onMark(feet(e));
    else if (g.id && g.shift && props.onGroup && !props.aiming && props.tool === 'inspect') {
      /* Shift-click: in or out of the group. */
      if (group.includes(g.id)) props.onGroup(group.filter((x) => x !== g.id));
      else if (props.groupable?.(g.id) ?? true) props.onGroup([...group, g.id]);
    } else if (g.pic && g.shift && props.onGroup) {
      const pic = g.pic;
      props.onGroup(group.includes(pic) ? group.filter((x) => x !== pic) : [...group, pic]);
    } else if (g.pic && props.onGroup && !props.arrange) {
      /* A click on a loose picture picks it out, as a box round it would. */
      props.onGroup([g.pic]);
    } else if (g.id) {
      if (group.length) props.onGroup?.([]);
      if (props.tool === 'inspect' && props.selectedShape) props.onPickShape?.(null);
      props.onToken(g.id);
    } else {
      if (group.length) props.onGroup?.([]);
      /* A click on a sign opens it. */
      const sign =
        props.onOpenPiece && props.tool === 'inspect' && !props.aiming
          ? imageAt(
              (props.images ?? []).filter((m) => m.sign),
              at(e),
            )
          : null;
      if (sign) return props.onOpenPiece!(sign.id);
      /* A click on bare map picks the shape there, if any (the newest on top); elsewhere, none. */
      if (props.tool === 'inspect' && !props.aiming) props.onPickShape?.(shapeAt(props.shapes, at(e))?.id ?? null);
      props.onPoint(feet(e));
    }
  };

  const areaRects: Cell[] = [];
  if (props.area) for (const i of props.area) areaRects.push({ x: i % map.width, y: Math.floor(i / map.width) });
  const w = map.width * PX;
  const h = map.height * PX;
  /* The table's rim round the map, in board pixels: a twentieth of its shorter side, within bounds. */
  const rim = Math.round(Math.min(400, Math.max(48, Math.min(w, h) * 0.05)));
  /* Into the fog: no line, nor where it stops (that would show what the fog hides). */
  const peekWalk = peek && 'path' in peek ? peek : null;
  const showPath = drag ? (drag.plan?.aim === 'unclear' ? undefined : drag.plan?.path) : peek ? peekWalk?.path : props.path;
  const warn = drag ? (drag.plan?.warn ?? null) : peek ? (peekWalk?.warn ?? null) : props.warn;
  /* A peek that goes only as near as it can: drawn in the warning yellow of its cursor. */
  /* A drag too, when what stops it is a height: the ladder at where it stops. */
  const peekAim = drag ? (drag.plan?.aim === 'ledge' ? 'ledge' : null) : peekWalk?.aim ? peekWalk.aim : null;
  const pathFrom = drag ? board.creatures[drag.id]?.pos : props.selectedId ? board.creatures[props.selectedId]?.pos : null;
  const c = (v: number) => (v + 0.5) * PX;
  /*
   * A hit point bar, three quarters of a token's width, just below it. Bars
   * sit under the tokens, so a neighbour's token covers the bar reaching
   * into its space; the selected token's bar is drawn on top.
   */
  const chosen = (cr: Creature) => cr.id === props.selectedId || cr.id === props.inspectId;
  /** The creatures as drawn: a token just dropped stands where it was dropped. */
  const walkNow = Date.now();
  const shown = Object.values(board.creatures).flatMap((cr) => {
    for (const k of props.carries ?? []) {
      const rider = k.creatures.find((r) => r.id === cr.id);
      const now = rider && carryAt(k, walkNow);
      if (now) {
        const p = now.ride({ x: rider.from.x + 0.5, y: rider.from.y + 0.5 });
        return { ...cr, pos: { x: p.x - 0.5, y: p.y - 0.5 } };
      }
    }
    const w = walks.find((x) => x.creatureId === cr.id);
    if (w) {
      const on = { ...cr, pos: walkAt(w, walkNow) };
      return !props.walkSeen || props.walkSeen(on) ? [on] : [];
    }
    if (landing && cr.id === landing.id) return { ...cr, pos: landing.to };
    const gl = glides.find((x) => x.id === cr.id);
    if (gl) {
      const u = Math.min(1, (walkNow - gl.start) / GLIDE_MS);
      const k = 1 - (1 - u) ** 3;
      if (u < 1) return { ...cr, pos: { x: gl.from.x + (cr.pos.x - gl.from.x) * k, y: gl.from.y + (cr.pos.y - gl.from.y) * k } };
    }
    /* Thrown back: where it is on the way, easing out as it skids to a stop. */
    const sh = shoves.find((f) => f.creatureId === cr.id);
    if (!sh) return cr;
    const t = (Date.now() - sh.start - sh.delay) / sh.duration;
    if (t >= 1) return cr;
    const k = t <= 0 ? 0 : 1 - (1 - t) ** 3;
    return { ...cr, pos: { x: sh.from.x + (sh.to.x - sh.from.x) * k, y: sh.from.y + (sh.to.y - sh.from.y) * k } };
  });
  /** A token: its rings, its base or picture; the chosen one lifts off the map with a halo. */
  const token = (cr: Creature) => {
    /* In the 3D view a figure stands as big as its base, on a base as big. */
    const r = tilted ? baseRadius(cr) : radius(cr);
    const cx = c(cr.pos.x);
    const cy = c(cr.pos.y);
    const exact = props.exactHp(cr);
    const status = statusOf(cr, props.clock ?? 0, cr.inCombat);
    return (
      <g
        key={cr.id}
        data-token={cr.id}
        opacity={cr.hidden ? 0.45 : isDead(cr) ? 0.6 : cr.ethereal ? 0.8 : 1}
        className={cr.ethereal ? 'token-ethereal' : undefined}
        style={{ cursor: tokenCursor(cr.id) }}
        transform={flatUp(cx, cy)}
      >
        {/* Its whole base answers the pointer, though the token is drawn smaller. */}
        <circle cx={cx} cy={cy} r={baseRadius(cr)} fill="transparent" />
        {props.activeId === cr.id && <circle cx={cx} cy={cy} r={r + 5} fill="none" stroke="#e8b923" strokeWidth={3} />}
        {group.includes(cr.id) && (
          <circle className="group-ring" cx={cx} cy={cy} r={r + 3.5} fill="none" stroke="#7fd3ff" strokeWidth={2.5} strokeDasharray="5 3" />
        )}
        {chosen(cr) && (
          <>
            {/* The chosen token lifts off the map: a shadow under it, a bright halo round it. */}
            <circle cx={cx} cy={cy + 4} r={r + 2} fill="#000" opacity={0.75} filter="url(#token-lift)" />
            <circle cx={cx} cy={cy} r={r + 6} fill="none" stroke="#ffe7a0" strokeWidth={9} opacity={0.9} filter="url(#token-glow)" />
            <circle cx={cx} cy={cy} r={r + 4.5} fill="none" stroke="#1a1408" strokeWidth={2} />
            <circle cx={cx} cy={cy} r={r + 2.2} fill="none" stroke="#fff8dc" strokeWidth={3} />
          </>
        )}
        {/* In the 3D view the figure stands on its card: this is its base on the board, fainter. */}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={cr.hp <= 0 ? '#555' : SIDE_COLORS[cr.side]}
          fillOpacity={tilted ? 0.4 : undefined}
          stroke="#111"
          strokeWidth={1.5}
        />
        {cr.art && !tilted && <Art href={props.artUrl(cr.art, cr.id)} cx={cx} cy={cy} r={r} id={cr.id} down={cr.hp <= 0} scale={artScale} />}
        {props.highlightId === cr.id && (
          <circle cx={cx} cy={cy} r={r + 7} fill="none" stroke="#5ec8ff" strokeWidth={4} opacity={0.95} pointerEvents="none" data-testid="token-highlight" />
        )}
        {props.candidates.includes(cr.id) && !props.targets.includes(cr.id) && (
          <circle cx={cx} cy={cy} r={r + 5} fill="none" stroke="#e8590c" strokeWidth={2.5} strokeDasharray="4 3" />
        )}
        {props.targets.includes(cr.id) && <circle cx={cx} cy={cy} r={r / 2} fill="none" stroke="#fff" strokeWidth={2} />}
        {cr.art && !tilted && <circle cx={cx} cy={cy} r={r} fill="none" stroke={SIDE_COLORS[cr.side]} strokeWidth={2} pointerEvents="none" />}
        {/* Dead: a red cross over the token (in the 3D view, on its card). */}
        {isDead(cr) && !tilted && (
          <path
            d={`M${cx - r * 0.7} ${cy - r * 0.7} L${cx + r * 0.7} ${cy + r * 0.7} M${cx + r * 0.7} ${cy - r * 0.7} L${cx - r * 0.7} ${cy + r * 0.7}`}
            stroke="#c1121f"
            strokeWidth={Math.max(3, r * 0.22)}
            strokeLinecap="round"
            pointerEvents="none"
          />
        )}
        {/* Branded (Branding Smite), or lit by Guiding Bolt: it sheds a soft golden light. */}
        {(cr.glowing || cr.guided) && !isDead(cr) && (
          <circle
            className="token-branded"
            cx={cx}
            cy={cy}
            r={r + 5}
            fill="none"
            stroke="#fff1a8"
            strokeWidth={8}
            filter="url(#token-glow)"
            pointerEvents="none"
          />
        )}
        {/* Fire Shield: flames wreathe the token, red-gold (warm) or icy blue (chill), for as long as it lasts. */}
        {cr.fireShield && !isDead(cr) && (
          <g className={`token-fireshield ${cr.fireShield === 'cold' ? 'chill' : 'warm'}`} transform={`translate(${cx} ${cy})`} pointerEvents="none">
            <circle r={r + 6} className="fs-glow" filter="url(#token-glow)" />
            {[0, 1, 2].map((k) => (
              <g key={k} className={`fs-ring fs-ring-${k}`}>
                {Array.from({ length: 10 }, (_, i) => (
                  <path
                    key={i}
                    d={`M${-3.5} ${-(r + 2)} Q0 ${-(r + 9 + ((i + k) % 3) * 3)} ${3.5} ${-(r + 2)} Z`}
                    transform={`rotate(${i * 36 + k * 12})`}
                    className="fs-tongue"
                  />
                ))}
              </g>
            ))}
          </g>
        )}
        {/* Holding a spell: a slow gold pulse round the token, there for all to see. */}
        {cr.concentration && !isDead(cr) && (
          <circle className="token-conc" cx={cx} cy={cy} r={r + 3} fill="none" stroke="#f3cd5a" strokeWidth={2.5} strokeDasharray="5 4" pointerEvents="none" />
        )}
        {/* A Sigil Knight's lit sigils: a glyph each on the lower left of the rim, in its element's colour. */}
        {!!cr.sigils?.length &&
          !isDead(cr) &&
          !tilted &&
          cr.sigils.map((g, i) => {
            const a = ((135 + i * 34) * Math.PI) / 180;
            const b = Math.min(14, Math.max(9, r * 0.5));
            return (
              <g
                key={g}
                className={`token-sigil sigil-${g}`}
                transform={`translate(${cx + Math.cos(a) * (r + 1)} ${cy + Math.sin(a) * (r + 1)})`}
                pointerEvents="none"
              >
                <circle r={b / 2 + 1.5} />
                <text y={b * 0.32} fontSize={b * 0.9}>
                  {SIGIL_GLYPH[g]}
                </text>
              </g>
            );
          })}
        {/* Its status: painted badges round the upper right of the rim, three at most and a count of the rest. */}
        {(() => {
          if (isDead(cr) || tilted) return null;
          const list = status.filter((e) => e.kind !== 'concentration');
          if (!list.length) return null;
          const b = Math.min(16, Math.max(10, r * 0.6));
          const at = (i: number) => {
            const a = ((-75 + i * 38) * Math.PI) / 180;
            return { x: cx + Math.cos(a) * (r + 1), y: cy + Math.sin(a) * (r + 1) };
          };
          return (
            <g pointerEvents="none">
              {list.slice(0, 3).map((e, i) => (
                <image key={e.key} href={statusIconUrl(e.icon)} x={at(i).x - b / 2} y={at(i).y - b / 2} width={b} height={b} />
              ))}
              {list.length > 3 && (
                <text className="token-more" x={at(3).x} y={at(3).y + b * 0.3} fontSize={b * 0.8}>
                  +{list.length - 3}
                </text>
              )}
            </g>
          );
        })()}
        <title>{`${cr.name}: ${exact ? `${cr.hp}/${cr.maxHp} HP, AC ${cr.ac}` : hpBand(cr).label}${status.length ? `\n${status.map(statusLine).join('\n')}` : ''}${isDead(cr) ? ' (dead)' : ''}${cr.hidden ? ' (hidden)' : ''}`}</title>
      </g>
    );
  };
  /*
   * A figure in the 3D view: a card with its picture on a round face and a
   * post under it, swinging up from where it lies on the board (where it
   * looks just as the flat map's token) to stand on its square facing the
   * viewer, its name and hit point bar over its head. The dead stay lying.
   * Its rings (chosen, active, targeted) stay on the board under it.
   */
  const standee = (cr: Creature) => {
    const r = baseRadius(cr);
    const d = 2 * r;
    const post = Math.max(6, d * 0.45);
    const tall = d + post;
    const dead = isDead(cr);
    const k = dead ? 0 : cam.rise;
    const status = dead ? [] : statusOf(cr, props.clock ?? 0, cr.inCombat).filter((e) => e.kind !== 'concentration');
    const exact = props.exactHp(cr);
    const frac = Math.max(0, cr.hp / cr.maxHp);
    const b = Math.min(16, Math.max(10, r * 0.6));
    const lv = 1 - (1 - lightAt(cr.pos)) * cam.rise;
    /*
     * The card stands upright on its square, stretched up by as much as the
     * tilt squashes it, so it looks as one facing the viewer but leans into
     * no square behind it: a wall or door there stays behind the card.
     */
    const up = 90 * k;
    const stretch = Math.cos(rad(cam.tilt * (1 - k))) / Math.cos(rad(up - cam.tilt));
    return (
      <div
        key={`stand-${cr.id}`}
        data-token={cr.id}
        className={`standee${chosen(cr) ? ' chosen' : props.activeId === cr.id ? ' active' : ''}${group.includes(cr.id) ? ' grouped' : ''}`}
        title={`${cr.name}: ${exact ? `${cr.hp}/${cr.maxHp} HP, AC ${cr.ac}` : hpBand(cr).label}${dead ? ' (dead)' : ''}${cr.hidden ? ' (hidden)' : ''}`}
        style={{
          width: d,
          height: tall,
          opacity: cr.hidden ? 0.45 : dead ? 0.6 : 1,
          cursor: tokenCursor(cr.id),
          transform: `translate3d(${c(cr.pos.x)}px, ${c(cr.pos.y)}px, ${slopeAt(cr.pos, r).z + (dead ? 0.5 : chosen(cr) ? 2 : 1)}px)${dead ? slopeAt(cr.pos, r).turn : ''} rotateZ(${-cam.yaw * k}deg) rotateX(${-up}deg) scaleY(${stretch.toFixed(4)}) translate(${-r}px, ${-r - (tall - r) * k}px)`,
        }}
      >
        {/* Carrying a light: it glows round the figure. */}
        {lighting && cr.light && !dead && (
          <i className="standee-flame" style={{ width: d * 2.4, height: d * 2.4, left: -d * 0.7, top: -d * 0.7, opacity: k }} />
        )}
        <div
          className="standee-face"
          style={{
            width: d,
            height: d,
            background: cr.hp <= 0 ? '#555' : SIDE_COLORS[cr.side],
            borderColor: SIDE_COLORS[cr.side],
            filter: lv < 0.99 ? `brightness(${lv.toFixed(2)})` : undefined,
          }}
        >
          {cr.art && <img src={props.artUrl(cr.art, cr.id)} alt="" draggable={false} className={cr.hp <= 0 ? 'down' : undefined} />}
          {dead && <i className="standee-dead" style={{ borderWidth: Math.max(3, r * 0.22) / 2 }} />}
          {status.slice(0, 3).map((e, i) => {
            const a = ((-75 + i * 38) * Math.PI) / 180;
            return (
              <img
                key={e.key}
                className="standee-badge"
                src={statusIconUrl(e.icon)}
                alt=""
                style={{ width: b, height: b, left: r + Math.cos(a) * (r + 1) - b / 2, top: r + Math.sin(a) * (r + 1) - b / 2 }}
              />
            );
          })}
        </div>
        <div className="standee-post" style={{ height: post, opacity: k }} />
        {!dead && (
          <div className="standee-label">
            <span>{cr.name}</span>
            {exact && (
              <i>
                <b style={{ width: `${frac * 100}%`, background: frac > 0.5 ? '#228b22' : '#e8a923' }} />
              </i>
            )}
          </div>
        )}
      </div>
    );
  };
  /*
   * A figure as a chip: a thick disc lying on its square, like a game piece,
   * its picture on the top face; its name and hit point bar float over it,
   * facing the viewer. The edge is a stack of discs a pixel apart.
   */
  const chip = (cr: Creature) => {
    const r = baseRadius(cr);
    const d = 2 * r;
    const h = Math.max(3, Math.round(d * 0.12));
    const dead = isDead(cr);
    const k = dead ? 0 : cam.rise;
    const status = dead ? [] : statusOf(cr, props.clock ?? 0, cr.inCombat).filter((e) => e.kind !== 'concentration');
    const exact = props.exactHp(cr);
    const b = Math.min(16, Math.max(10, r * 0.6));
    const lv = 1 - (1 - lightAt(cr.pos)) * cam.rise;
    const color = cr.hp <= 0 ? '#555' : SIDE_COLORS[cr.side];
    /* The chosen one lifts a little off the board. */
    const slope = slopeAt(cr.pos, r);
    const z = slope.z + (dead ? 0.5 : 1) + (chosen(cr) ? Math.max(4, d * 0.15) * k : 0);
    return (
      <div
        key={`chip-${cr.id}`}
        data-token={cr.id}
        className={`standee chip${chosen(cr) ? ' chosen' : props.activeId === cr.id ? ' active' : ''}${group.includes(cr.id) ? ' grouped' : ''}`}
        title={`${cr.name}: ${exact ? `${cr.hp}/${cr.maxHp} HP, AC ${cr.ac}` : hpBand(cr).label}${dead ? ' (dead)' : ''}${cr.hidden ? ' (hidden)' : ''}`}
        style={{
          opacity: cr.hidden ? 0.45 : dead ? 0.6 : 1,
          cursor: tokenCursor(cr.id),
          transform: `translate3d(${c(cr.pos.x)}px, ${c(cr.pos.y)}px, ${z}px)${slope.turn}`,
        }}
      >
        {Array.from({ length: h }, (_, j) => (
          <i
            key={j}
            className="chip-edge"
            style={{
              width: d,
              height: d,
              background: `linear-gradient(rgba(0, 0, 0, ${0.5 - 0.15 * lv}), rgba(0, 0, 0, ${0.5 - 0.15 * lv})), ${color}`,
              transform: `translate3d(${-r}px, ${-r}px, ${j}px)`,
            }}
          />
        ))}
        {lighting && cr.light && !dead && (
          <i
            className="standee-flame"
            style={{ width: d * 2.4, height: d * 2.4, transform: `translate3d(${-1.2 * d}px, ${-1.2 * d}px, ${h}px)`, opacity: k }}
          />
        )}
        <div
          className="standee-face"
          style={{
            position: 'absolute',
            width: d,
            height: d,
            background: color,
            borderColor: SIDE_COLORS[cr.side],
            filter: lv < 0.99 ? `brightness(${lv.toFixed(2)})` : undefined,
            /* Turned back against the map, so the picture stays heads up whichever way the board is turned. */
            transform: `translate3d(0, 0, ${h}px) rotateZ(${-cam.yaw}deg) translate(${-r}px, ${-r}px)`,
          }}
        >
          {cr.art && <img src={props.artUrl(cr.art, cr.id)} alt="" draggable={false} className={cr.hp <= 0 ? 'down' : undefined} />}
          {dead && <i className="standee-dead" style={{ borderWidth: Math.max(3, r * 0.22) / 2 }} />}
          {status.slice(0, 3).map((e, i) => {
            const a = ((-75 + i * 38) * Math.PI) / 180;
            return (
              <img
                key={e.key}
                className="standee-badge"
                src={statusIconUrl(e.icon)}
                alt=""
                style={{ width: b, height: b, left: r + Math.cos(a) * (r + 1) - b / 2, top: r + Math.sin(a) * (r + 1) - b / 2 }}
              />
            );
          })}
        </div>
      </div>
    );
  };
  /*
   * A chip's name and hit point bar, drawn flat on the screen just over it:
   * an upright label in the 3D scene would be sorted behind the see-through
   * tops of raised walls, so the labels sit on a layer of their own, as the
   * names do on the flat map.
   */
  const chipLabel = (cr: Creature) => {
    const r = baseRadius(cr);
    const h = Math.max(3, Math.round(2 * r * 0.12));
    const v = viewOf(cam, zoom, offset);
    const p = onScreen({ x: c(cr.pos.x), y: c(cr.pos.y) }, zAt(cr.pos) + h, v);
    const up = zoom * r * Math.cos(rad(cam.tilt)) + 2;
    const exact = props.exactHp(cr);
    const frac = Math.max(0, cr.hp / cr.maxHp);
    return (
      <div
        key={`chip-label-${cr.id}`}
        className="standee-label chip-label"
        style={{ left: p.x, top: p.y - up, opacity: cr.hidden ? 0.6 : 1, transform: `translate(-50%, -100%) scale(${zoom})` }}
      >
        <span>{cr.name}</span>
        {exact && (
          <i>
            <b style={{ width: `${frac * 100}%`, background: frac > 0.5 ? '#228b22' : '#e8a923' }} />
          </i>
        )}
      </div>
    );
  };
  /*
   * In the 3D view, a number rising from a creature: drawn flat on the screen
   * from just over its figure's head (the card's top, or a chip's label), and
   * rising straight up the screen, as if into the air over it.
   */
  const floatTag = (f: Extract<Fx, { kind: 'float' }>) => {
    const cr = board.creatures[f.creatureId];
    const at = cr?.pos ?? f.at;
    const v = viewOf(cam, zoom, offset);
    const q = onScreen({ x: c(at.x), y: c(at.y) }, zAt(at), v);
    const r = cr ? baseRadius(cr) : PX / 2 - 2;
    const d = 2 * r;
    const lie = r * Math.cos(rad(cam.tilt)) * zoom;
    const lift =
      cr && isDead(cr) ? lie : props.view3d?.chips ? lie + 22 * zoom : (d + Math.max(6, d * 0.45)) * cam.rise * zoom + lie * (1 - cam.rise) + 26 * zoom;
    return (
      <div
        key={f.id}
        className="fx-float-3d"
        style={{ left: q.x, top: q.y - lift - f.rise * zoom, transform: `translate(-50%, -100%) scale(${Math.max(0.7, Math.min(1.6, zoom)).toFixed(3)})` }}
      >
        <span className={`fx-float fx-${f.tone}`} style={{ animationDelay: `${f.delay}ms`, animationDuration: `${FLOAT_MS}ms` }}>
          {f.text}
          {f.tone === 'crit' && <AtkIcon d={ATK_ICONS.crit} />}
        </span>
      </div>
    );
  };
  /** A figure's shadow on the board under it, thrown away from a light near it. */
  const shadow = (cr: Creature) => {
    if (isDead(cr)) return null;
    const d = 2 * baseRadius(cr);
    /* A chip is low: its shadow is round, a little wider than it, and thrown only a short way. */
    const chips = !!props.view3d?.chips;
    const far = shadowOf(cr, d);
    const off = chips ? { x: far.x * 0.3, y: far.y * 0.3 } : far;
    const w = chips ? d * 1.15 : d * 0.9;
    const h = chips ? d * 1.15 : d * 0.55;
    return (
      <i
        key={`shadow-${cr.id}`}
        className="standee-shadow"
        style={{
          width: w,
          height: h,
          opacity: cam.rise * (cr.hidden ? 0.3 : 0.6),
          transform: `translate3d(${c(cr.pos.x) + off.x - w / 2}px, ${c(cr.pos.y) + off.y - h / 2}px, ${slopeAt(cr.pos, d / 2).z + 0.3}px)${slopeAt(cr.pos, d / 2).turn}`,
        }}
      />
    );
  };
  /** A lit flame on the board: a warm glow standing over it, facing the viewer. */
  const flame = (o: MapObject) => {
    const g = Math.min(8, 2.5 + o.brightFt / 6) * PX;
    return (
      <i
        key={`flame-${o.id}`}
        className="standee-glow"
        style={{
          width: 2 * g,
          height: 2 * g,
          opacity: Math.max(0.15, cam.rise),
          transform: `translate3d(${c(o.pos.x)}px, ${c(o.pos.y)}px, ${zAt(o.pos) + 0.6}px) rotateZ(${-cam.yaw * cam.rise}deg) rotateX(${-cam.tilt * cam.rise}deg) translate(${-g}px, ${-g - 2 * PX * cam.rise}px)`,
        }}
      />
    );
  };
  /** The doors on the board: their glyphs, which the GM clicks to open and shut them. */
  const doorMarks = () =>
    props.showDoors !== false &&
    doorsOf(map).map((d) => {
      if (doorHidden(d)) return null;
      const open = doorOpen(map, d);
      const size = Math.min(Math.min(d.w, d.h, 5) * 0.8, 4) * PX;
      const click = props.onDoor && !props.aiming && props.tool === 'inspect';
      return (
        <g
          key={`door-${d.key}`}
          className={click ? 'door-toggle' : undefined}
          data-door={d.key}
          transform={`translate(${(d.x + d.w / 2) * PX - size / 2} ${(d.y + d.h / 2) * PX - size / 2}) scale(${size / 24})`}
          pointerEvents={click ? 'all' : 'none'}
          onPointerDown={click ? (e) => e.stopPropagation() : undefined}
          onClick={click ? () => props.onDoor!(d.key, !open) : undefined}
        >
          <title>
            {open ? 'An open door' : 'A shut door'}
            {click ? (open ? ': click to shut it' : ': click to open it') : ''}
          </title>
          <DoorGlyph open={open} />
        </g>
      );
    });
  /** The placed lights, while the map is edited (or one is dragged). */
  const lightMarks = () =>
    (props.lightMarks ? (props.objects ?? []) : (props.objects ?? []).filter((o) => objDrag?.id === o.id)).map((o) =>
      objDrag?.id === o.id ? (
        <g key={o.id}>
          <g opacity={0.35}>
            <LightMark light={o} glow={!props.noLight} />
          </g>
          <LightMark light={{ ...o, pos: objDrag.to }} glow={!props.noLight} />
        </g>
      ) : (
        <LightMark key={o.id} light={o} glow={!props.noLight} />
      ),
    );
  /*
   * What is drawn on the ground that must show on raised ground as well:
   * shapes, spell zones, lights, the area, the path, doors, the ruler,
   * pings and spell effects. Each raised top
   * draws them again over itself (clipped to it), as the board under it is hidden.
   */
  /** Shapes drawn on the map, and spell zones (clouds, growth, light) lying on the ground. */
  const groundArt = () => (
    <>
      {props.shapes.map((sh) => (
        <ShapeMark
          key={sh.id}
          shape={shapeDrag?.id === sh.id ? { ...sh, x: sh.x + shapeDrag.dx, y: sh.y + shapeDrag.dy } : sh}
          selected={sh.id === props.selectedShape}
          label={shapeDrag?.id === sh.id}
        />
      ))}
      {sketch && <ShapeMark shape={{ ...sketch, id: 'sketch', color: props.shapeColor, by: '' }} selected={false} label />}
      {(props.highlights ?? []).map((a) => (
        <HighlightMark key={`hl-${a.id}`} h={a} />
      ))}
      {(props.board.zones ?? []).map((z) => {
        /* An aura goes with its caster, where the caster is drawn: a dropped token stands at once where it was dropped, and so does its aura. */
        const at = z.at ?? (landing?.id === z.casterId ? landing.to : props.board.creatures[z.casterId]?.pos);
        if (!at) return null;
        if (z.kind === 'cloud')
          return (
            <GroundClip key={z.id} map={props.board.map} at={at} radiusFt={z.radiusFt}>
              <CloudMark zone={z} at={at} billowing={props.fx.some((f) => f.kind === 'billow' && f.zoneId === z.id)} />
            </GroundClip>
          );
        if (z.shaft) return <ShaftMark key={z.id} zone={z} at={at} held={z.shaft.creatureId ? props.board.creatures[z.shaft.creatureId]?.pos : undefined} />;
        if (z.kind === 'growth')
          return (
            <GrowthMark
              key={z.id}
              map={props.board.map}
              zone={z}
              at={at}
              growing={props.fx.some((f) => (f.kind === 'sprout' || f.kind === 'billow') && f.zoneId === z.id)}
            />
          );
        return <ZoneMark key={z.id} zone={z} at={at} />;
      })}
      {Object.values(props.board.creatures).map((cr) => {
        /* A dryad's song: a ring of drifting notes where it carries. */
        const song = cr.singer ? cr.effects.find((fx) => fx.mods.song)?.mods.song : undefined;
        if (!song) return null;
        return <SongMark key={`song-${cr.id}`} at={landing?.id === cr.id ? landing.to : cr.pos} song={song} radiusFt={30 + cr.sizeFt / 2} />;
      })}
    </>
  );
  /** Spell effects as they play. */
  const fxMarks = () =>
    props.fx.map((f) =>
      /* A cloud's billowing is drawn by its zone (CloudMark). */
      f.kind === 'billow' ? null : f.kind === 'shot' ? (
        <Shot key={f.id} fx={f} />
      ) : f.kind === 'lightning' ? (
        <Lightning key={f.id} fx={f} w={w} h={h} />
      ) : f.kind === 'jet' ? (
        <Jet key={f.id} fx={f} />
      ) : f.kind === 'cone' ? (
        <ConeBlast key={f.id} fx={f} />
      ) : f.kind === 'whirl' ? (
        <Whirl key={f.id} fx={f} />
      ) : f.kind === 'prism' ? (
        <PrismBeam key={f.id} fx={f} />
      ) : f.kind === 'mist' ? (
        <MistFx key={f.id} fx={f} />
      ) : f.kind === 'drain' ? (
        <DrainFx key={f.id} fx={f} />
      ) : f.kind === 'brand' ? (
        <BrandFx key={f.id} fx={f} />
      ) : f.kind === 'mark' ? (
        <MarkFx key={f.id} fx={f} />
      ) : f.kind === 'sprout' ? (
        <GroundClip key={f.id} map={props.board.map} at={f.at} radiusFt={f.radiusFt}>
          <Sprout fx={f} />
        </GroundClip>
      ) : f.kind === 'hail' ? (
        <Hail key={f.id} fx={f} />
      ) : f.kind === 'tide' ? (
        <Tide key={f.id} fx={f} />
      ) : f.kind === 'fireball' ? (
        <Fireball key={f.id} fx={f} w={w} h={h} />
      ) : f.kind === 'clash' ? (
        <Clash key={f.id} fx={f} />
      ) : f.kind === 'strike' ? (
        <StrikeFx key={f.id} fx={f} />
      ) : f.kind === 'burst' ? (
        <BurstFx key={f.id} fx={f} />
      ) : f.kind === 'wave' ? (
        <WaveFx key={f.id} fx={f} />
      ) : f.kind === 'shove' ? (
        <ShoveFx key={f.id} fx={f} />
      ) : f.kind === 'shimmer' ? (
        <ShimmerFx key={f.id} fx={f} />
      ) : f.kind === 'sigil' ? (
        <SigilFx key={f.id} fx={f} />
      ) : tilted ? null /* In the 3D view a number rises up the screen, over the figure (floatTag). */ : (
        <Floater key={f.id} fx={f} turn={flatUp(cpx(f.at.x), cpx(f.at.y))} />
      ),
    );
  const topMarks = () => (
    <>
      {groundArt()}
      {lightMarks()}
      {areaRects.map((r) => (
        <rect key={`${r.x},${r.y}`} x={r.x * PX} y={r.y * PX} width={PX} height={PX} fill="rgba(230,120,20,0.35)" />
      ))}
      {pathMarks()}
      {carryMarks()}
      {doorMarks()}
      {swords && <Swords x={swords.x} y={swords.y} />}
      {ruler && <line x1={c(ruler.from.x)} y1={c(ruler.from.y)} x2={c(ruler.to.x)} y2={c(ruler.to.y)} stroke="#111" strokeWidth={2.5} strokeDasharray="8 4" />}
      {props.marks
        .filter((m) => now - m.at < 3000)
        .map((m) => (
          <circle key={`${m.at}-${m.accountId}`} cx={c(m.pos.x)} cy={c(m.pos.y)} r={6} fill={m.color} />
        ))}
      {fxMarks()}
    </>
  );
  /** A token's rings and base, lying on the ground where it stands (in the 3D view, at its height). */
  const flatToken = (cr: Creature) => {
    const R = baseRadius(cr) + 16;
    const cx = c(cr.pos.x);
    const cy = c(cr.pos.y);
    return (
      <svg
        key={`flat-${cr.id}`}
        className="flat-token"
        width={2 * R}
        height={2 * R}
        viewBox={`${cx - R} ${cy - R} ${2 * R} ${2 * R}`}
        style={{ transform: `translate3d(${cx - R}px, ${cy - R}px, ${slopeAt(cr.pos, R - 14).z + 0.2}px)${slopeAt(cr.pos, R - 14).turn}` }}
      >
        {token(cr)}
      </svg>
    );
  };
  /** A name above its token, small and whole. */
  const nameOf = (cr: Creature) => (
    <text
      key={`name-${cr.id}`}
      className="token-name"
      x={c(cr.pos.x)}
      y={c(cr.pos.y) - radius(cr) - 3}
      opacity={cr.hidden ? 0.6 : 1}
      transform={flatUp(c(cr.pos.x), c(cr.pos.y))}
    >
      {cr.name}
    </text>
  );
  /* Only where the numbers are known: players read a monster's state from its hover note, not a bar. */
  const hpBar = (cr: Creature) => {
    if (!props.exactHp(cr)) return null;
    const r = radius(cr);
    const frac = Math.max(0, cr.hp / cr.maxHp);
    const x = c(cr.pos.x) - 0.75 * r;
    const y = c(cr.pos.y) + r + 4;
    return (
      <g key={`hp-${cr.id}`} opacity={cr.hidden ? 0.45 : 1} pointerEvents="none" transform={flatUp(c(cr.pos.x), c(cr.pos.y))}>
        <rect x={x} y={y} width={1.5 * r} height={5} rx={1.5} fill="#0008" />
        <rect x={x} y={y} width={1.5 * r * frac} height={5} rx={1.5} fill={frac > 0.5 ? '#228b22' : '#e8a923'} />
      </g>
    );
  };
  /* The path a move takes (blue), or, peeked at, as near as it gets (yellow, its cursor's badge at the end), or a red cross: no move. */
  const pathMarks = () => {
    if (peek && 'no' in peek)
      return (
        <g transform={upright(c(peek.no.x), c(peek.no.y))} pointerEvents="none" data-testid="peek-no">
          <circle cx={c(peek.no.x)} cy={c(peek.no.y)} r={10} fill="#fffdf8" stroke="#e03131" strokeWidth={2} />
          <path d={`M${c(peek.no.x) - 4.5} ${c(peek.no.y) - 4.5}l9 9m0 -9l-9 9`} stroke="#e03131" strokeWidth={2.6} strokeLinecap="round" />
        </g>
      );
    if (!showPath || !pathFrom) return null;
    const points = [pathFrom, ...showPath].map((p) => `${c(p.x)},${c(p.y)}`).join(' ');
    const end = showPath[showPath.length - 1];
    return (
      <g pointerEvents="none">
        {peekAim && <polyline points={points} fill="none" stroke="#111" strokeWidth={5} strokeLinecap="round" opacity={0.55} />}
        <polyline points={points} fill="none" stroke={peekAim ? '#ffc61a' : '#1b4fa8'} strokeWidth={3} strokeDasharray="6 4" />
        {peekAim && end && (
          <g transform={upright(c(end.x), c(end.y))} data-testid={`peek-${peekAim}`}>
            <g
              transform={`translate(${c(end.x) - 51.5} ${c(end.y) - 8 - 16}) translate(51.5 8) scale(1.3) translate(-51.5 -8)`}
              dangerouslySetInnerHTML={{ __html: PEEK_BADGES[peekAim] }}
            />
          </g>
        )}
      </g>
    );
  };
  /* A carried piece's way (yellow), and the piece faint where it would end, facing the last run; or a red cross: no way there. */
  const carryMarks = () => {
    const cp = props.carryPreview;
    const piece = cp && props.images?.find((m) => m.id === cp.pieceId);
    if (!cp || !piece || props.carries?.some((k) => k.pieceId === piece.id)) return null;
    if (!cp.path?.length)
      return (
        <g pointerEvents="none" data-testid="carry-no">
          <circle cx={cp.to.x * PX} cy={cp.to.y * PX} r={10} fill="#fffdf8" stroke="#e03131" strokeWidth={2} />
          <path d={`M${cp.to.x * PX - 4.5} ${cp.to.y * PX - 4.5}l9 9m0 -9l-9 9`} stroke="#e03131" strokeWidth={2.6} strokeLinecap="round" />
        </g>
      );
    const pts = [piece, ...cp.path];
    const last = pts[pts.length - 1]!;
    const prev = pts[pts.length - 2]!;
    const rot = facing(last.x - prev.x, last.y - prev.y);
    const points = pts.map((p) => `${p.x * PX},${p.y * PX}`).join(' ');
    return (
      <g pointerEvents="none" data-testid="carry-way">
        {props.imageSrc && (
          <image
            href={props.imageSrc(piece.art)}
            x={(last.x - piece.w / 2) * PX}
            y={(last.y - piece.h / 2) * PX}
            width={piece.w * PX}
            height={piece.h * PX}
            preserveAspectRatio="none"
            transform={`rotate(${rot} ${last.x * PX} ${last.y * PX})`}
            opacity={0.4}
          />
        )}
        <polyline points={points} fill="none" stroke="#111" strokeWidth={5} strokeLinecap="round" opacity={0.45} />
        <polyline points={points} fill="none" stroke="#ffc61a" strokeWidth={3} strokeDasharray="6 4" />
      </g>
    );
  };
  /* The provocation marker sits halfway along the step that leaves the enemy's reach, above the tokens. */
  const swords = (() => {
    if (!warn || !showPath || !pathFrom) return null;
    const pts = [pathFrom, ...showPath];
    const i = pts.findIndex((p) => p.x === warn.x && p.y === warn.y);
    const next = i >= 0 ? pts[i + 1] : undefined;
    return next ? { x: (c(warn.x) + c(next.x)) / 2, y: (c(warn.y) + c(next.y)) / 2 } : { x: c(warn.x), y: c(warn.y) };
  })();
  const cursor =
    objDrag || shapeDrag || imageDrag
      ? 'grabbing'
      : props.aiming || props.drawArea
        ? 'crosshair'
        : props.tool === 'pan'
          ? 'grab'
          : props.tool === 'ruler' || props.tool === 'ping' || props.tool === 'height' || props.tool === 'shape' || props.tool === 'map'
            ? 'crosshair'
            : overObj
              ? 'grab'
              : (rightCursor ?? 'default');
  /* The feet the height tool would paint, corner to corner: with the 5 ft brush, whole squares. */
  const paintBox = (from: Cell, to: Cell) => {
    const k = props.paintFt;
    const at = (v: number, n: number, end: boolean) => Math.min(n - 1, Math.max(0, Math.floor(Math.floor(v) / k) * k + (end ? k - 1 : 0)));
    const [ax, bx] = [from.x, to.x].sort((a, b) => a - b) as [number, number];
    const [ay, by] = [from.y, to.y].sort((a, b) => a - b) as [number, number];
    return { from: { x: at(ax, map.width, false), y: at(ay, map.height, false) }, to: { x: at(bx, map.width, true), y: at(by, map.height, true) } };
  };
  /* The area the armed repeating picture covers, corner to corner: every foot the drag went over, on the map. */
  const areaBox = (a: { from: { x: number; y: number }; to: { x: number; y: number }; free: boolean }) => {
    if (!props.drawArea) return null;
    const st = tileStep(a.free);
    const span = (u: number, v: number, n: number) => {
      const lo = Math.max(0, Math.floor(Math.min(u, v) / st) * st);
      const hi = Math.min(n, Math.max(lo + st, Math.ceil(Math.max(u, v) / st) * st));
      return [Math.round(lo * 10) / 10, Math.round((hi - lo) * 10) / 10] as const;
    };
    const [x, w] = span(a.from.x, a.to.x, map.width);
    const [y, h] = span(a.from.y, a.to.y, map.height);
    return w > 0 && h > 0 ? { x: x + w / 2, y: y + h / 2, w, h } : null;
  };
  const areaRect = area && areaBox(area);
  const paintRect =
    paint &&
    (() => {
      const b = paintBox(paint.from, paint.to);
      return { x: b.from.x * PX, y: b.from.y * PX, w: (b.to.x - b.from.x + 1) * PX, h: (b.to.y - b.from.y + 1) * PX };
    })();
  const dist = ruler ? Math.round(Math.hypot(ruler.to.x - ruler.from.x, ruler.to.y - ruler.from.y)) : 0;
  const now = Date.now();

  /* The map shakes under a lightning bolt as it strikes or a thunderclap (Shatter), and harder under a fireball as it bursts. */
  const quake = props.fx.find(
    (f): f is Extract<Fx, { kind: 'lightning' | 'fireball' | 'hail' | 'burst' | 'wave' }> =>
      f.kind === 'lightning' || f.kind === 'fireball' || f.kind === 'hail' || f.kind === 'wave' || (f.kind === 'burst' && !!f.shake),
  );
  return (
    <div
      ref={viewport}
      className="viewport"
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={missedRelease}
      onLostPointerCapture={missedRelease}
      onPointerLeave={() => {
        props.onHover(null);
        setPointer(null);
        aimAt(null);
        lastPtr.current = null;
        setPeek(null);
      }}
      onAuxClick={(e) => e.preventDefault()}
      onDragOver={(e) => {
        const token = !!props.onDropToken && !!props.dropType && e.dataTransfer.types.includes(props.dropType);
        if (!token && !(props.onDropPicture && e.dataTransfer.types.includes(PICTURE_DRAG))) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        props.onHover(feet(e));
      }}
      onDragLeave={() => props.onHover(null)}
      onDrop={(e) => {
        if (props.onDropPicture && e.dataTransfer.types.includes(PICTURE_DRAG)) {
          e.preventDefault();
          props.onHover(null);
          return props.onDropPicture(feet(e));
        }
        const key = props.dropType ? e.dataTransfer.getData(props.dropType) : '';
        if (!key || !props.onDropToken) return;
        e.preventDefault();
        props.onDropToken(key, feet(e));
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        /* The right button is settled when it comes up (some systems send this on the way down, some after). */
        if (gesture.current?.kind === 'right' || performance.now() - rightUp.current < 600) return;
        /* Otherwise (the menu key, a long touch): the menu, here. */
        gesture.current = null;
        setDrag(null);
        const r = viewport.current!.getBoundingClientRect();
        props.onMenu(feet(e), tokenAt(e.target, e), { x: e.clientX - r.left, y: e.clientY - r.top });
      }}
    >
      {props.gloom && <Gloom />}
      {props.fall != null && (
        <canvas
          ref={fallCanvas}
          className="fall-view"
          aria-hidden="true"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerMove={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      )}
      <div
        ref={zoomer}
        className={tilted ? 'zoomer tilted' : 'zoomer'}
        style={{
          width: w,
          height: h,
          transform:
            `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` +
            (cam.tilt || cam.yaw
              ? ` translate(${w / 2}px, ${h / 2}px) rotateX(${cam.tilt}deg) rotateZ(${cam.yaw}deg) translate(${-w / 2}px, ${-h / 2}px)`
              : ''),
        }}
      >
        {/* The table the map lies on: a wooden rim round it, about where the dice come in from; seen when zoomed out past the map. */}
        {!tilted && <div className="table-rim" aria-hidden="true" style={{ '--rim': `${rim}px` } as CSSProperties} />}
        {!tilted &&
          props.chairs?.map((ch) => {
            /* Out along its angle from the middle to just past the rim, square to the side it sits at, facing the table. */
            const dx = Math.cos(ch.angle);
            const dy = Math.sin(ch.angle);
            const ax = w / 2 + rim * 1.9;
            const ay = h / 2 + rim * 1.9;
            const tx = Math.abs(dx) > 1e-6 ? ax / Math.abs(dx) : Infinity;
            const ty = Math.abs(dy) > 1e-6 ? ay / Math.abs(dy) : Infinity;
            const t = Math.min(tx, ty);
            const side = tx <= ty ? (dx > 0 ? 0 : 180) : dy > 0 ? 90 : -90;
            return (
              <div
                key={ch.key}
                className={`table-chair ${ch.mine ? 'mine' : ''}`}
                aria-hidden="true"
                style={{ left: w / 2 + t * dx, top: h / 2 + t * dy, '--rim': `${rim}px` } as CSSProperties}
              >
                <i style={{ transform: `translate(-50%, -50%) rotate(${side + 90}deg)` }} />
                <span>{ch.name}</span>
              </div>
            );
          })}
        {/* The board itself, one flat sheet however it is tilted; the figures stand on it. */}
        <div className="floor">
          {props.background && (
            <img
              ref={picture}
              className="map-picture"
              src={props.background}
              alt=""
              draggable={false}
              width={w}
              height={h}
              onLoad={() => setPictureLoaded((n) => n + 1)}
            />
          )}
          {terrainUrl && <img className="terrain" src={terrainUrl} alt="" draggable={false} width={w} height={h} style={{ opacity: props.terrainOpacity }} />}
          {/* Heights fade with the terrain colours (a map's picture often draws them already); full while painting them. */}
          {/* Heights' contours need the full size: only drawn when there are any to show. */}
          {props.heights && props.showHeights && heightLive && <canvas ref={heightCanvas} width={w} height={h} />}
          {props.heights && props.showHeights && !heightLive && heightUrl && (
            <img className="heights" src={heightUrl} alt="" draggable={false} width={w} height={h} style={{ opacity: props.terrainOpacity }} />
          )}
          {props.imageSrc && (
            <ImageLayer
              className="map-images floor-images"
              images={(props.images ?? []).filter((m) => m.layer !== 'over' && !isToken(m)).map(drawn)}
              src={props.imageSrc}
              w={w}
              h={h}
              outlined={group}
            />
          )}
          <div className="grid-lines" style={{ width: w, height: h, backgroundSize: `${5 * PX}px ${5 * PX}px` }} />
          {/* Map pieces drawn as tokens: over the grid like the creatures, under the fog. */}
          {props.imageSrc && (
            <ImageLayer
              className="map-images piece-images"
              images={(props.images ?? []).filter(isToken).map(drawn)}
              src={props.imageSrc}
              w={w}
              h={h}
              outlined={group}
              picked={props.arrange?.picked}
            />
          )}
          {fog && <canvas ref={fogCanvas} className="fog" style={{ width: w, height: h }} />}
          <svg
            ref={svg}
            width={w}
            height={h}
            data-testid="board"
            className={quake ? (quake.kind === 'fireball' ? 'fx-shake fx-shake-big' : 'fx-shake') : undefined}
            style={
              quake?.kind === 'fireball'
                ? { animationDelay: `${quake.delay + quake.fly}ms` }
                : quake?.kind === 'hail'
                  ? { animationDelay: `${quake.delay + HAIL_FIRST_MS + HAIL_FALL_MS}ms` }
                  : quake?.kind === 'burst' || quake?.kind === 'wave'
                    ? { animationDelay: `${quake.delay}ms` }
                    : undefined
            }
          >
            <defs>
              <radialGradient id="zone-moon">
                <stop offset="0%" stopColor="rgba(235, 242, 255, 0.55)" />
                <stop offset="70%" stopColor="rgba(200, 215, 255, 0.3)" />
                <stop offset="100%" stopColor="rgba(180, 200, 255, 0.08)" />
              </radialGradient>
              <radialGradient id="zone-globe">
                <stop offset="0%" stopColor="rgba(180, 215, 255, 0.04)" />
                <stop offset="75%" stopColor="rgba(170, 210, 255, 0.12)" />
                <stop offset="100%" stopColor="rgba(150, 200, 255, 0.35)" />
              </radialGradient>
              <GrowthPatterns />
              <filter id="token-lift" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="3" />
              </filter>
              <filter id="token-glow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="2.5" />
              </filter>
            </defs>
            {lightMarks()}
            {groundArt()}
            {/* The editor's wall, door or room as it is drawn: along the grid lines, corner to corner. */}
            {editLine &&
              (editLine.kind === 'room' ? (
                <rect
                  x={Math.min(editLine.from.x, editLine.to.x) * PX}
                  y={Math.min(editLine.from.y, editLine.to.y) * PX}
                  width={Math.abs(editLine.to.x - editLine.from.x) * PX}
                  height={Math.abs(editLine.to.y - editLine.from.y) * PX}
                  fill="rgba(244, 239, 227, 0.35)"
                  stroke={TERRAIN_COLORS['#']}
                  strokeWidth={PX}
                  pointerEvents="none"
                />
              ) : (
                <line
                  x1={editLine.from.x * PX}
                  y1={editLine.from.y * PX}
                  x2={editLine.to.x * PX}
                  y2={editLine.to.y * PX}
                  stroke={editLine.kind === 'door' ? TERRAIN_COLORS['+'] : TERRAIN_COLORS['#']}
                  strokeWidth={PX}
                  strokeLinecap="square"
                  opacity={0.8}
                  pointerEvents="none"
                />
              ))}
            {areaRect && props.drawArea && (
              <g pointerEvents="none" data-testid="area-preview">
                <TileFill m={{ id: 'area-preview', ...areaRect, tile: props.drawArea.tile }} src={props.drawArea.src} opacity={0.8} />
                <rect
                  x={(areaRect.x - areaRect.w / 2) * PX}
                  y={(areaRect.y - areaRect.h / 2) * PX}
                  width={areaRect.w * PX}
                  height={areaRect.h * PX}
                  fill="none"
                  stroke="#7fd3ff"
                  strokeWidth={2 / zoom}
                  strokeDasharray={`${6 / zoom} ${4 / zoom}`}
                />
                <text
                  className="area-size"
                  x={(areaRect.x + areaRect.w / 2) * PX + 6 / zoom}
                  y={(areaRect.y + areaRect.h / 2) * PX + 16 / zoom}
                  fontSize={14 / zoom}
                >
                  {areaRect.w} × {areaRect.h} ft
                </text>
              </g>
            )}
            {paintRect && (
              <rect
                x={paintRect.x}
                y={paintRect.y}
                width={paintRect.w}
                height={paintRect.h}
                fill={props.paintLevel === 'middle' ? 'rgba(255, 248, 225, 0.18)' : HEIGHT_COLORS[props.paintLevel]}
                stroke="#c9a24a"
                strokeWidth={2}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}
            {props.range &&
              (() => {
                /* The whole map with a hole the size of the spell's reach: everything outside it is dimmed. */
                const cx = c(props.range.at.x);
                const cy = c(props.range.at.y);
                const r = props.range.ft * PX;
                const hole = `M${cx - r} ${cy} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
                return (
                  <g pointerEvents="none" data-testid="range-shade">
                    <path d={`M0 0 H${w} V${h} H0 Z ${hole}`} fillRule="evenodd" fill="rgba(128,124,118,0.5)" />
                    <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,244,214,0.6)" strokeWidth={2} strokeDasharray="8 6" />
                  </g>
                );
              })()}
            {areaRects.map((r) => (
              <rect key={`${r.x},${r.y}`} x={r.x * PX} y={r.y * PX} width={PX} height={PX} fill="rgba(230,120,20,0.35)" />
            ))}
            {pathMarks()}
            {carryMarks()}
            {drag &&
              board.creatures[drag.id] &&
              (reachShade ? (
                <image href={reachShade} x={0} y={0} width={w} height={h} preserveAspectRatio="none" pointerEvents="none" data-testid="reach-shade" />
              ) : (
                reach &&
                !reach.walk &&
                (() => {
                  /* Moves go straight (pathfinding off): a circle of the feet left. */
                  const o = board.creatures[drag.id]!.pos;
                  const r = reach.budgetFt * PX;
                  const hole = `M${c(o.x) - r} ${c(o.y)} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
                  return (
                    <path d={`M0 0 H${w} V${h} H0 Z ${hole}`} fillRule="evenodd" fill="rgba(40,38,36,0.59)" pointerEvents="none" data-testid="reach-shade" />
                  );
                })()
              ))}
            {drag && !drag.plan && board.creatures[drag.id] && (
              <circle cx={c(drag.to.x)} cy={c(drag.to.y)} r={(board.creatures[drag.id]!.sizeFt / 2) * PX + 3} fill="none" stroke="#c23b3b" strokeWidth={3}>
                <title>No way there within reach</title>
              </circle>
            )}
            {doorMarks()}
            {/*
             * Layers: hit point bars under the tokens, the tokens, their names; then the
             * chosen token with its bar and name, on top of everything.
             */}
            {!tilted && shown.filter((cr) => !chosen(cr) && !isDead(cr)).map(hpBar)}
            {/* The dead lie under the living. In the 3D view each token lies at its own height, with the figures. */}
            {shown
              .filter((cr) => !tilted && !chosen(cr))
              .sort((a, b) => Number(isDead(b)) - Number(isDead(a)))
              .map(token)}
            {!tilted && shown.filter((cr) => !chosen(cr)).map(nameOf)}
            {/* Words on the map stand above the tokens, so a sign is never hidden under a creature. */}
            {!tilted &&
              (props.labels ?? []).map((l) => (
                <LabelMark key={`lb-${l.id}`} l={l} picked={l.id === props.pickedLabel} edit={!!props.editLabels} onOpen={props.onOpenLabel} />
              ))}
            {!tilted && shown.filter(chosen).map((cr) => [token(cr), hpBar(cr), nameOf(cr)])}
            {/* A group dragged: a see-through copy of each, where it would go. */}
            {groupDrag &&
              group.map((id) => {
                const cr = board.creatures[id];
                if (!cr) return null;
                const to = { x: cr.pos.x + groupDrag.dx, y: cr.pos.y + groupDrag.dy };
                const r = radius(cr, to);
                return (
                  <g key={`group-ghost-${id}`} className="drag-ghost" opacity={0.55} pointerEvents="none" transform={flatUp(c(to.x), c(to.y))}>
                    <circle cx={c(to.x)} cy={c(to.y)} r={r} fill={SIDE_COLORS[cr.side]} stroke="#7fd3ff" strokeWidth={2} />
                    {cr.art && <Art href={props.artUrl(cr.art, cr.id)} cx={c(to.x)} cy={c(to.y)} r={r} id={`${cr.id}-gghost`} down={false} scale={artScale} />}
                  </g>
                );
              })}
            {groupTurn &&
              group.map((id) => {
                const cr = board.creatures[id];
                if (!cr) return null;
                const to = turnedCell(cr.pos, groupTurn.cx, groupTurn.cy, groupTurn.deg);
                const r = radius(cr, to);
                return (
                  <g key={`turn-ghost-${id}`} className="drag-ghost" opacity={0.55} pointerEvents="none" transform={flatUp(c(to.x), c(to.y))}>
                    <circle cx={c(to.x)} cy={c(to.y)} r={r} fill={SIDE_COLORS[cr.side]} stroke="#7fd3ff" strokeWidth={2} />
                    {cr.art && <Art href={props.artUrl(cr.art, cr.id)} cx={c(to.x)} cy={c(to.y)} r={r} id={`${cr.id}-tghost`} down={false} scale={artScale} />}
                  </g>
                );
              })}
            {/* The group's knob: drag it round to turn the whole group. */}
            {group.length > 1 &&
              props.onGroupTurn &&
              !tilted &&
              !cam.yaw &&
              !groupDrag &&
              (() => {
                const b = groupBounds();
                if (!b) return null;
                /* Just above the group, but never off the top of the view: there, just inside it. */
                const [kx, ky] = [b.cx * PX, Math.max(b.y0 * PX - 22 / zoom, -offset.y / zoom + 16 / zoom)];
                return (
                  <g className="group-turn" transform={groupTurn ? `rotate(${groupTurn.deg} ${b.cx * PX} ${b.cy * PX})` : undefined}>
                    <line x1={kx} y1={b.y0 * PX} x2={kx} y2={ky} stroke="#7fd3ff" strokeWidth={1.5 / zoom} pointerEvents="none" />
                    <circle data-group-turn="1" cx={kx} cy={ky} r={7 / zoom} fill="#7fd3ff" stroke="#123" strokeWidth={1.5 / zoom} style={{ cursor: 'grab' }}>
                      <title>Drag round to turn the group</title>
                    </circle>
                  </g>
                );
              })()}
            {box && (
              <rect
                className="group-box"
                x={Math.min(box.from.x, box.to.x) * PX}
                y={Math.min(box.from.y, box.to.y) * PX}
                width={(Math.abs(box.to.x - box.from.x) + 1) * PX}
                height={(Math.abs(box.to.y - box.from.y) + 1) * PX}
                fill="rgba(127, 211, 255, 0.12)"
                stroke="#7fd3ff"
                strokeWidth={1.5}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}
            {/* While dragging, the token stays put and a see-through copy follows the pointer. */}
            {drag &&
              board.creatures[drag.id] &&
              (() => {
                const cr = board.creatures[drag.id]!;
                const r = radius(cr, drag.to);
                return (
                  <g className="drag-ghost" opacity={0.55} pointerEvents="none" transform={flatUp(c(drag.to.x), c(drag.to.y))}>
                    <circle cx={c(drag.to.x)} cy={c(drag.to.y)} r={r} fill={SIDE_COLORS[cr.side]} stroke="#111" strokeWidth={1.5} />
                    {cr.art && (
                      <Art href={props.artUrl(cr.art, cr.id)} cx={c(drag.to.x)} cy={c(drag.to.y)} r={r} id={`${cr.id}-ghost`} down={false} scale={artScale} />
                    )}
                    <text
                      className="token-name"
                      x={c(drag.to.x)}
                      y={c(drag.to.y) - r - 3}
                      transform={tilted ? upright(c(drag.to.x), c(drag.to.y) - r - 3) : undefined}
                    >
                      {cr.name}
                    </text>
                  </g>
                );
              })()}
            {props.ghost && (
              <g className="drag-ghost" opacity={0.55} pointerEvents="none">
                <circle
                  cx={c(props.ghost.pos.x)}
                  cy={c(props.ghost.pos.y)}
                  r={(drawnFt(props.ghost.sizeFt) / 2) * PX - 1}
                  fill={SIDE_COLORS.foe}
                  stroke="#fff"
                  strokeWidth={1.5}
                />
                {props.ghost.art && (
                  <Art
                    href={props.artUrl(props.ghost.art)}
                    cx={c(props.ghost.pos.x)}
                    cy={c(props.ghost.pos.y)}
                    r={(drawnFt(props.ghost.sizeFt) / 2) * PX - 1}
                    id="place-ghost"
                    scale={artScale}
                    down={false}
                  />
                )}
              </g>
            )}
            {swords && <Swords x={swords.x} y={swords.y} />}
            {!!props.dice?.length && (
              <foreignObject x={0} y={0} width={w} height={h} className="dice-layer">
                <DiceTray shown={props.dice} place={placeDice} dismiss={props.diceAway ?? (() => undefined)} />
              </foreignObject>
            )}
            {fxMarks()}
            {drag?.plan &&
              drag.plan.costFt !== undefined &&
              drag.plan.aim !== 'unclear' &&
              (() => {
                /* Beside the drop point: the feet a drop there leaves (in combat), or what the walk costs. */
                const left = reach ? Math.max(0, Math.floor(reach.budgetFt - drag.plan.costFt + 1e-9)) : null;
                const label = left !== null ? `${left} ft left` : `${Math.round(drag.plan.costFt)} ft`;
                const r = ((board.creatures[drag.id]?.sizeFt ?? 5) / 2) * PX;
                const x = c(drag.to.x) + r + 6;
                const y = c(drag.to.y) - r;
                const bw = label.length * 7.4 + 14;
                return (
                  <g pointerEvents="none" transform={upright(c(drag.to.x), c(drag.to.y))} data-testid="move-left">
                    <rect x={x} y={y - 20} width={bw} height={22} rx={11} fill={left === 0 ? '#8b1e1e' : '#1b4fa8'} />
                    <text x={x + bw / 2} y={y - 4} textAnchor="middle" fontSize={13} fontWeight={700} fill="#fff">
                      {label}
                    </text>
                  </g>
                );
              })()}
            {ruler && (
              <g pointerEvents="none">
                <line x1={c(ruler.from.x)} y1={c(ruler.from.y)} x2={c(ruler.to.x)} y2={c(ruler.to.y)} stroke="#111" strokeWidth={2.5} strokeDasharray="8 4" />
                <g transform={upright(c(ruler.to.x), c(ruler.to.y))}>
                  <rect x={c(ruler.to.x) + 8} y={c(ruler.to.y) - 26} width={58} height={22} rx={4} fill="#111" />
                  <text x={c(ruler.to.x) + 37} y={c(ruler.to.y) - 10} textAnchor="middle" fontSize={13} fontWeight={700} fill="#fff">
                    {dist} ft
                  </text>
                </g>
              </g>
            )}
            {props.marks
              .filter((m) => now - m.at < 3000)
              .map((m) => (
                <g key={`${m.at}-${m.accountId}`} pointerEvents="none" className="mark">
                  <circle cx={c(m.pos.x)} cy={c(m.pos.y)} r={6} fill={m.color} />
                  <circle cx={c(m.pos.x)} cy={c(m.pos.y)} r={20} fill="none" stroke={m.color} strokeWidth={3} className="ripple" />
                </g>
              ))}
          </svg>
          {/* Overhead pictures: above the creatures, seen through where one stands under them; then the fog over them. */}
          {props.imageSrc && !tilted && (
            <ImageLayer
              className="map-images over-images"
              images={groupDrag ? overImages.map(drawn) : overImages}
              outlined={group}
              src={props.imageSrc}
              w={w}
              h={h}
              faded={
                props.arrange
                  ? undefined
                  : underCover(
                      overImages,
                      shown.map((cr) => ({ x: cr.pos.x + 0.5, y: cr.pos.y + 0.5 })),
                    )
              }
            />
          )}
          {coverOver && !tilted && <canvas ref={fogOver} className="fog fog-over" style={{ width: w, height: h }} />}
          {props.arrange?.picked &&
            !props.carries?.some((k) => k.pieceId === props.arrange!.picked) &&
            (() => {
              const m = imageDrag?.id === props.arrange.picked ? imageDrag : props.images?.find((x) => x.id === props.arrange!.picked);
              return m ? <ImageHandles m={m} w={w} h={h} scale={zoom} props={!!props.arrange.onOpen} /> : null;
            })()}
        </div>
        {raised && lift > 0.002 && (
          <div className="raised" style={{ transform: `scale3d(1, 1, ${lift})` }}>
            {raised.tops.map((t, k) => (
              <div
                key={`top-${t.z}`}
                className="raised-top"
                style={{
                  width: (t.x1 - t.x0 + 1) * PX,
                  height: (t.y1 - t.y0 + 1) * PX,
                  transform: `translate3d(${t.x0 * PX}px, ${t.y0 * PX}px, ${t.z}px)`,
                }}
              >
                <canvas ref={(el) => void (topCanvases.current[k] = el)} width={(t.x1 - t.x0 + 1) * PX} height={(t.y1 - t.y0 + 1) * PX} />
                <svg
                  width={(t.x1 - t.x0 + 1) * PX}
                  height={(t.y1 - t.y0 + 1) * PX}
                  viewBox={`${t.x0 * PX} ${t.y0 * PX} ${(t.x1 - t.x0 + 1) * PX} ${(t.y1 - t.y0 + 1) * PX}`}
                >
                  <clipPath id={`${uid}-top-${k}`}>
                    <path d={runsPath(t.runs, PX)} />
                  </clipPath>
                  <g clipPath={`url(#${uid}-top-${k})`}>{topMarks()}</g>
                </svg>
              </div>
            ))}
            {raised.ramps.map((r, k) => {
              const W = r.w * PX;
              const H = r.h * PX;
              const dz = r.zTo - r.zFrom;
              const runs: [number, number, number][] = r.cells.map((i) => [i % map.width, Math.floor(i / map.width), 1]);
              return (
                <div
                  key={`ramp-${k}`}
                  className="raised-ramp"
                  style={
                    r.northSouth
                      ? {
                          width: W,
                          height: Math.hypot(H, dz),
                          transform: `translate3d(${r.x0 * PX}px, ${r.y0 * PX}px, ${r.zFrom}px) rotateX(${(Math.atan2(dz, H) * 180) / Math.PI}deg)`,
                        }
                      : {
                          width: Math.hypot(W, dz),
                          height: H,
                          transform: `translate3d(${r.x0 * PX}px, ${r.y0 * PX}px, ${r.zFrom}px) rotateY(${(-Math.atan2(dz, W) * 180) / Math.PI}deg)`,
                        }
                  }
                >
                  <canvas ref={(el) => void (rampCanvases.current[k] = el)} width={W} height={H} data-runs={runsPath(runs, PX, r.x0 * PX, r.y0 * PX)} />
                </div>
              );
            })}
            {sides}
          </div>
        )}
        {tilted && (
          <div className="standees">
            {shown.filter((cr) => isDead(cr)).map(flatToken)}
            {shown.filter((cr) => !isDead(cr)).map(flatToken)}
            {shown.map(shadow)}
            {lighting && props.lightMarks && (props.objects ?? []).filter((o) => o.lit && objDrag?.id !== o.id).map(flame)}
            {shown.map(props.view3d?.chips ? chip : standee)}
          </div>
        )}
      </div>
      {tilted && props.view3d?.chips && (
        <div className="chip-labels">
          {shown
            .filter((cr) => !isDead(cr))
            .sort(
              (x, y) =>
                onScreen({ x: c(x.pos.x), y: c(x.pos.y) }, 0, viewOf(cam, zoom, offset)).y -
                onScreen({ x: c(y.pos.x), y: c(y.pos.y) }, 0, viewOf(cam, zoom, offset)).y,
            )
            .map(chipLabel)}
        </div>
      )}
      {tilted && props.fx.some((f) => f.kind === 'float') && (
        <div className="chip-labels">{props.fx.flatMap((f) => (f.kind === 'float' ? [floatTag(f)] : []))}</div>
      )}
      {striking &&
        board.creatures[striking.targetId] &&
        (() => {
          const t = board.creatures[striking.targetId]!;
          const q = onScreen({ x: c(t.pos.x), y: c(t.pos.y) }, zAt(t.pos), viewOf(cam, zoom, offset));
          return (
            <div className={striking.can ? 'strike-badge' : 'strike-badge spent'} style={{ left: q.x, top: q.y }} title={striking.title}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 5l12 12M17 5L5 17M4 14l4 4M18 14l-4 4" />
                {!striking.can && <line className="strike-no" x1="2" y1="22" x2="22" y2="2" />}
              </svg>
              <span>{striking.title}</span>
            </div>
          );
        })()}
      {screenBox && (
        <div
          className="screen-box"
          style={{
            left: Math.min(screenBox.x0, screenBox.x1),
            top: Math.min(screenBox.y0, screenBox.y1),
            width: Math.abs(screenBox.x1 - screenBox.x0),
            height: Math.abs(screenBox.y1 - screenBox.y0),
          }}
        />
      )}
      <div className="zoom-controls" data-help="view" onPointerDown={(e) => e.stopPropagation()}>
        <button aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(4, z * 1.25))}>
          +
        </button>
        <button aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(floorZoom(), z / 1.25))}>
          −
        </button>
        <button aria-label="Fit the map" onClick={fit}>
          Fit
        </button>
        {props.onTurn && (
          <>
            <button
              aria-label="Turn the map left"
              title={on3d ? 'Turn the map left (hold Q to turn smoothly)' : 'Turn the map left (Q)'}
              onClick={() => props.onTurn!(Math.ceil(goalYaw / turnStep) * turnStep - turnStep)}
            >
              ⟲
            </button>
            {/* Where north is: click to turn north up again. */}
            <button className="compass" aria-label="North up" title="North up" onClick={() => props.onTurn!(0)}>
              <svg viewBox="-12 -12 24 24" aria-hidden="true" style={{ transform: `rotate(${cam.yaw}deg)` }}>
                <path d="M0 -10 L4 2 L0 0 L-4 2 Z" />
                <text y={9} textAnchor="middle">
                  N
                </text>
              </svg>
            </button>
            <button
              aria-label="Turn the map right"
              title={on3d ? 'Turn the map right (hold E to turn smoothly)' : 'Turn the map right (E)'}
              onClick={() => props.onTurn!(Math.floor(goalYaw / turnStep) * turnStep + turnStep)}
            >
              ⟳
            </button>
          </>
        )}
        {props.railEnd}
      </div>
      {props.follower && pointer && (
        <div className="follower" role="status" style={{ left: pointer.x + 16, top: pointer.y + 18 }}>
          {props.follower}
          <small>right-click to cancel</small>
        </div>
      )}
    </div>
  );
}

/** A Sigil Knight's sigils as glyphs, on its token and its turn bar. */
export const SIGIL_GLYPH: Record<Sigil, string> = { ember: '✹', rime: '❄', storm: 'ϟ', quake: '◆' };

/** A placed light: a flame in a disc, glowing while lit. */
function LightMark({ light, glow }: { light: MapObject; glow: boolean }) {
  const x = (light.pos.x + 0.5) * PX;
  const y = (light.pos.y + 0.5) * PX;
  const r = 1.6 * PX;
  return (
    <g className={`map-light ${light.lit ? 'lit' : 'out'}`} pointerEvents="none">
      <title>
        {light.name}
        {light.lit ? '' : ' (out)'}
      </title>
      {light.lit && glow && <circle cx={x} cy={y} r={r * 1.7} fill="rgba(255, 196, 90, 0.35)" filter="url(#token-glow)" />}
      <circle cx={x} cy={y} r={r} fill={light.lit ? '#3a2410' : '#2a2620'} stroke={light.lit ? '#ffcf5a' : '#8a8270'} strokeWidth={1.5} />
      <path
        transform={`translate(${x - r * 0.62} ${y - r * 0.72}) scale(${(r * 1.24) / 24})`}
        d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-7 1 2 1 4 3 5 0-4-1-7 0-10z"
        fill={light.lit ? '#ffcf5a' : '#8a8270'}
      />
    </g>
  );
}
