/*
 * Combat effects drawn over the map: projectiles for ranged attacks and
 * darts, a clash of swords on whoever a melee attack is aimed at, bolts of
 * lightning, fireballs, geysers of acid, icy blasts, a whirlpool (Maelstrom),
 * a wave of pearl-light (Pearl Tide), a storm of hail (Ice Storm), ground
 * overgrowing (Plant Growth, Spike Growth), a hunter's mark closing on its
 * quarry, a rainbow beam (Prism Ray), and numbers that float up from a creature when it
 * is hurt or healed. Made only from events that arrive live (never from history), and
 * only from what the viewer's events already say: a player sees damage
 * numbers because the log shows them too.
 */

import { spell, spellArea, talents, type Board, type Cell } from '@graywatch/engine';
import type { StoredEvent } from '../api';

export type SigilStyle = 'holy' | 'arcane' | 'pact';

export type Fx =
  /**
   * Something flying from one creature to another: an arrow, a thrown blade,
   * a spell. `beam`: a ray drawn whole from end to end (Ray of Frost,
   * Eldritch Blast); `mote`: a glowing ball with a tail (Chill Touch). `color`
   * tints a beam or a mote by what it deals.
   */
  | {
      id: number;
      kind: 'shot';
      from: Cell;
      to: Cell;
      style: 'arrow' | 'thrown' | 'bolt' | 'dart' | 'holy' | 'star' | 'beam' | 'mote';
      color?: string;
      delay: number;
      duration: number;
    }
  | { id: number; kind: 'float'; creatureId: string; at: Cell; text: string; tone: 'damage' | 'crit' | 'heal' | 'miss'; delay: number; rise: number }
  /**
   * A jet down a line, for a line that is not lightning: a geyser of acid
   * (a black dragon's breath, an ankheg's spray) or a gout of flame. `hits`
   * are the creatures it drenched.
   */
  | { id: number; kind: 'jet'; element: 'acid' | 'fire'; from: Cell; to: Cell; hits: Cell[]; seed: number; delay: number; duration: number }
  /**
   * A blast filling a cone from the caster toward `to` (its far end on the axis), starting `startFt` out:
   * an icy blast (Cone of Cold, cold breath), flame (Burning Hands, fire breath) or a cloud of poison.
   */
  | {
      id: number;
      kind: 'cone';
      element: 'cold' | 'fire' | 'poison';
      from: Cell;
      to: Cell;
      startFt: number;
      hits: Cell[];
      seed: number;
      delay: number;
      duration: number;
    }
  /** A bolt of lightning down a line (Lightning Bolt): `hits` are where it struck someone. */
  | {
      id: number;
      kind: 'lightning';
      from: Cell;
      to: Cell;
      hits: Cell[];
      seed: number;
      delay: number;
      duration: number;
      /** Without the flash over the whole map (Chain Lightning's later leaps). */ dim?: boolean;
    }
  /**
   * A ball of fire (Fireball and the other fiery spheres): a bead flies
   * `fly` ms from `from` to `at`, then bursts to `radiusFt`; `hits` are
   * the creatures caught in it.
   */
  | { id: number; kind: 'fireball'; from: Cell; at: Cell; radiusFt: number; hits: Cell[]; seed: number; delay: number; fly: number; duration: number }
  /** A whirlpool of sea water spinning in a sphere (Maelstrom): `hits` are the creatures it caught. */
  | { id: number; kind: 'whirl'; at: Cell; radiusFt: number; hits: Cell[]; seed: number; delay: number; duration: number }
  /**
   * A wave of pearl-light rolling out from the caster (Pearl Tide) as far as
   * `reachFt`, washing over each creature it heals `lag` ms after it starts.
   */
  | { id: number; kind: 'tide'; from: Cell; reachFt: number; hits: { at: Cell; lag: number }[]; seed: number; delay: number; duration: number }
  /** Heavy hail hammering down over a sphere (Ice Storm): `hits` are the creatures caught, each struck by stones of its own. */
  | { id: number; kind: 'hail'; at: Cell; radiusFt: number; hits: Cell[]; seed: number; delay: number; duration: number }
  /**
   * Ground overgrowing as a growth spell is cast (Plant Growth, Spike
   * Growth): the zone `zoneId` spreads out from `at` while shoots spring up.
   */
  | { id: number; kind: 'billow'; zoneId: string; delay: number; duration: number }
  | { id: number; kind: 'sprout'; zoneId: string; at: Cell; radiusFt: number; thorny: boolean; seed: number; delay: number; duration: number }
  /** A rainbow beam from `from` to `to` (Prism Ray); a miss runs on past the target. */
  | { id: number; kind: 'prism'; from: Cell; to: Cell; hit: boolean; seed: number; delay: number; duration: number }
  /** A hunter's mark settling on a creature: sights close in and lock. `sizeFt` is the creature's. */
  | { id: number; kind: 'mark'; at: Cell; sizeFt: number; delay: number; duration: number }
  | { id: number; kind: 'drain'; from: Cell; to: Cell; sizeFt: number; hit: boolean; seed: number; delay: number; duration: number }
  | { id: number; kind: 'mist'; at: Cell; sizeFt: number; arrive: boolean; seed: number; delay: number; duration: number }
  | { id: number; kind: 'brand'; at: Cell; sizeFt: number; delay: number; duration: number }
  /**
   * The spells with no picture of their own get one of three, in the colour
   * of what they deal. A strike: a spell lands on a creature (Sacred Flame's
   * column of light, a burst of acid or poison on the rest). A burst: an area
   * flares and fades (Shatter, Thunderwave, Sleep). A shimmer: healing
   * reaches a creature. Effects need none: their status icons show them.
   */
  | { id: number; kind: 'strike'; at: Cell; sizeFt: number; color: string; pillar: boolean; delay: number; duration: number }
  /** `shake`: a thunderclap (Shatter, Thunderwave): the map shakes as it goes off. */
  | { id: number; kind: 'burst'; at: Cell; radiusFt: number; square: boolean; color: string; delay: number; duration: number; shake?: boolean }
  | { id: number; kind: 'shimmer'; at: Cell; sizeFt: number; tone: 'heal'; seed: number; delay: number; duration: number }
  /**
   * A thunderclap rolling out through a cube from the caster (Thunderwave):
   * `deg` is the way it faces, its near face `nearFt` out from the caster's
   * centre, `sideFt` across. It shakes the map as it goes off.
   */
  | { id: number; kind: 'wave'; from: Cell; deg: number; nearFt: number; sideFt: number; color: string; delay: number; duration: number }
  /** A creature thrown back (Thunderwave's push): its token slides from `from` to `to`, starting at epoch ms `start` + `delay`. */
  | { id: number; kind: 'shove'; creatureId: string; from: Cell; to: Cell; sizeFt: number; start: number; delay: number; duration: number }
  /**
   * A sigil of light over a caster as any spell goes off: its sign over the
   * caster and smaller ones winking in round it like raindrops, drawn like a
   * neon tube. `holy`: a holy sign (an ankh, a sun cross, an eye in a
   * triangle), for a cleric's and a paladin's spells; `pact`: a dark red,
   * nearly purple pentagram, for a warlock's; `arcane`: a star-gazer's sign (a planet or a sign of the zodiac) for the rest.
   * `glyph` picks which sign of its kind.
   */
  | { id: number; kind: 'sigil'; at: Cell; sizeFt: number; style: SigilStyle; glyph: number; seed: number; color: string; delay: number; duration: number }
  /** Swords crossing over the target of a melee attack: `sizeFt` is the target's. */
  | { id: number; kind: 'clash'; at: Cell; sizeFt: number; outcome: 'hit' | 'crit' | 'miss'; delay: number; duration: number };

/** How long a jet lasts in all (pools and fumes linger); it reaches its far end in JET_REACH_MS. */
export const JET_MS = 2400;
export const JET_REACH_MS = 320;

/** How long a cone blast lasts in all (frost, smoke or haze linger); it reaches its far edge in CONE_REACH_MS. */
export const CONE_MS = 2200;
export const CONE_REACH_MS = 300;

/**
 * Fire in a cone (Burning Hands, fire breath): beams of flame sweep slowly
 * across it from side to side. The first goes from one edge to the other in
 * FIRE_SWEEP_MS; something in the cone burns as that beam crosses it.
 */
export const FIRE_SWEEP_MS = 1500;
/** The cone's half angle: as wide as it is long. */
export const CONE_HALF_DEG = (Math.atan(0.5) * 180) / Math.PI;
/** When the first beam crosses a point `deg` off the cone's axis (eased in and out, as the beam turns). */
export const fireSweepAt = (deg: number) => {
  const t = Math.min(1, Math.max(0, (deg + CONE_HALF_DEG) / (2 * CONE_HALF_DEG)));
  /* The inverse of an ease-in-out (smoothstep) turn: when the beam's angle reaches t of the way. */
  const u = 0.5 - Math.sin(Math.asin(1 - 2 * t) / 3);
  return Math.round(u * FIRE_SWEEP_MS);
};

/** The first damage type a spell or monster action deals, if any. */
const damageTypeOf = (sp: NonNullable<ReturnType<typeof spell>>): string | null => JSON.stringify(sp.steps).match(/"type":"(\w+)"/)?.[1] ?? null;

/** Strike, burst and shimmer: the shared pictures for spells with none of their own. */
export const STRIKE_FX_MS = 900;
/** A ray: drawn out to its target in BEAM_HIT_MS, then fading; gone by BEAM_MS. */
export const BEAM_MS = 650;
export const BEAM_HIT_MS = 160;
export const BURST_MS = 1100;
/** A thunderclap through a cube: it reaches the far face in WAVE_TRAVEL_MS; a creature thrown back slides for SHOVE_MS. */
export const WAVE_MS = 1300;
export const WAVE_TRAVEL_MS = 480;
export const SHOVE_MS = 420;
export const SHIMMER_MS = 1400;
export const SIGIL_MS = 1500;

/** The neon a caster's sigil shines in: gold for a holy sign, argon violet for an arcane one unless what the spell deals has a colour of its own. */
const DIVINE_NEON = '#ffd84a';
const PACT_NEON = '#7d0a3a';
const ARGON = '#b77cff';
const NEON: Record<string, string> = {
  acid: '#8dff4a',
  cold: '#4fe6ff',
  fire: '#ff6a2a',
  lightning: '#62b6ff',
  necrotic: '#c45cff',
  poison: '#8dff4a',
  psychic: '#ff4fd2',
  radiant: '#ffe14a',
};
/**
 * The sign a spell shows as it goes off: by the class the caster casts it as
 * (a cleric's or paladin's holy, a warlock's a pentagram), or, for a monster,
 * holy when the spell is the cleric's or paladin's and no arcane caster's.
 */
const sigilStyle = (sp: NonNullable<ReturnType<typeof spell>>, as: string | undefined): SigilStyle =>
  as ? (as === 'cleric' || as === 'paladin' ? 'holy' : as === 'warlock' ? 'pact' : 'arcane') : divineSpell(sp) ? 'holy' : 'arcane';
/** A holy spell: on the cleric's or the paladin's list and on no arcane caster's (one of Graywatch's own, on no list, if it deals radiant). */
const divineSpell = (sp: NonNullable<ReturnType<typeof spell>>) =>
  sp.classes.length
    ? sp.classes.some((k) => k === 'cleric' || k === 'paladin') && !sp.classes.some((k) => k === 'wizard' || k === 'sorcerer' || k === 'warlock')
    : damageTypeOf(sp) === 'radiant';

/** The colour of each kind of damage, for strikes and bursts. */
const ELEMENT_COLOR: Record<string, string> = {
  acid: '#9ad94a',
  cold: '#a8e6ff',
  fire: '#ff8a3a',
  force: '#c8a8ff',
  lightning: '#cfe6ff',
  necrotic: '#7b4f93',
  poison: '#86c43c',
  psychic: '#ff7ad6',
  radiant: '#fff0a0',
  thunder: '#d9d2ff',
  bludgeoning: '#cdbb98',
  piercing: '#cdbb98',
  slashing: '#cdbb98',
};
/** Spells coloured other than by their damage: areas that deal none (a lull of sleep, a veil of mist, faerie light, a spray of colour), and Chill Touch's ghostly hand. */
const AREA_COLOR: Record<string, string> = {
  'srd51:spell:chill-touch': '#a6f0d0',
  'srd51:spell:sleep': '#b9a8ff',
  'srd51:spell:faerie-fire': '#d58bff',
  'srd51:spell:color-spray': '#ff9ad5',
  'original:spell:veil-of-mist': '#dfe6ea',
};
const colorOf = (sp: NonNullable<ReturnType<typeof spell>>) => AREA_COLOR[sp.id] ?? ELEMENT_COLOR[damageTypeOf(sp) ?? ''] ?? '#e8dcc0';

/** How long a whirlpool spins (it is whole by WHIRL_REACH_MS), and how long a tide shines; it rolls TIDE_MS_PER_FT a foot. */
export const WHIRL_MS = 2600;
export const WHIRL_REACH_MS = 350;
export const TIDE_MS = 1600;
export const TIDE_MS_PER_FT = 9;

/** How long a hailstorm lasts (ice lies a while after); stones fall HAIL_FALL_MS each, the first on a creature by HAIL_FIRST_MS. */
export const HAIL_MS = 2600;
export const HAIL_FALL_MS = 240;
export const HAIL_FIRST_MS = 320;

/** How long a prism beam shines; it reaches its target in PRISM_REACH_MS. */
export const PRISM_MS = 1000;
export const PRISM_REACH_MS = 110;

/** Vampiric Touch: a dark grasp on the creature touched, then its life streaming back to the caster. */
export const DRAIN_MS = 1700;
export const DRAIN_GRASP_MS = 160;
export const DRAIN_BACK_MS = 850;
/** Stinking Cloud: how long the gas takes to billow out from its point (the cloud itself is drawn as a zone). */
export const BILLOW_MS = 1600;
/** Misty Step: silver mist where the caster vanishes, and again where it appears. */
export const MIST_MS = 1400;
export const MIST_ARRIVE_MS = 220;
/** Branding Smite landing: a flare of radiance on the creature hit. */
export const BRAND_MS = 1500;
/** How long a mark takes to close in and fade. */
export const MARK_MS = 1300;

/** How long ground takes to overgrow, shoots and all. */
export const SPROUT_MS = 1800;

/** How long a lightning bolt crackles; it strikes in its first STRIKE_MS. */
export const LIGHTNING_MS = 1100;
export const STRIKE_MS = 140;

/** How long a fireball burns after it bursts, and how long a sword clash shows (the blades meet at CLASH_HIT_MS). */
export const FIREBALL_MS = 1700;
export const CLASH_MS = 750;
export const CLASH_HIT_MS = 190;

export const FLOAT_MS = 1400;
let next = 1;

/**
 * When (epoch ms) something lands on each creature, carried from one batch to
 * the next: a character's damage or healing arrives on its own stream, after
 * the scene's batch that drew the spell, and must still wait for it to land.
 */
const landsAt = new Map<string, number>();

/** The effects for a batch of fresh events, timed so a number appears when its projectile lands. */
/**
 * `engineOff`: the GM has the rules engine off, so a spell attack is cast
 * with no attack roll to draw it: its shot flies from the cast itself.
 */
export function effectsFor(events: StoredEvent[], board: Board, { engineOff = false }: { engineOff?: boolean } = {}): Fx[] {
  const out: Fx[] = [];
  const now = Date.now();
  /* When something last lands on each creature in this batch (or one just before), and how many numbers it already has. */
  const lands = new Map<string, number>();
  for (const [id, at] of landsAt) if (at > now) lands.set(id, at - now);
  landsAt.clear();
  const floats = new Map<string, number>();
  let shots = 0;
  let clashes = 0;

  const shoot = (fromId: string, toId: string, style: Extract<Fx, { kind: 'shot' }>['style'], miss: boolean, color?: string) => {
    const a = board.creatures[fromId];
    const t = board.creatures[toId];
    if (!a || !t) return;
    const dist = Math.hypot(t.pos.x - a.pos.x, t.pos.y - a.pos.y);
    const delay = shots++ * (style === 'dart' ? 120 : 180);
    /* A spell takes its time, so it can be seen even between neighbours; a beam is there at once and lingers. */
    const magic = style !== 'arrow' && style !== 'thrown' && style !== 'dart';
    const duration = style === 'beam' ? BEAM_MS : magic ? Math.min(800, 380 + dist * 5) : Math.min(650, 180 + dist * 5);
    let to = t.pos;
    if (miss) {
      /* A miss flies past: beyond the target and a little to one side. */
      const ux = (t.pos.x - a.pos.x) / (dist || 1);
      const uy = (t.pos.y - a.pos.y) / (dist || 1);
      const side = (shots % 2 ? 1 : -1) * (t.sizeFt / 2 + 2);
      to = { x: Math.round(t.pos.x + ux * 12 - uy * side), y: Math.round(t.pos.y + uy * 12 + ux * side) };
    }
    out.push({ id: next++, kind: 'shot', from: a.pos, to, style, ...(color ? { color } : {}), delay, duration });
    const hitAt = style === 'beam' ? BEAM_HIT_MS : duration * (miss ? 0.8 : 1);
    lands.set(toId, Math.max(lands.get(toId) ?? 0, delay + hitAt));
  };

  /*
   * A spell attack (Fire Bolt, Ray of Frost, Guiding Bolt…): a fireball for
   * fire, a ray for cold, force, lightning and radiant, a glowing mote for the
   * rest; a touch (Shocking Grasp) only flares on the creature touched. A hit
   * flares on the target, in the spell's colour.
   */
  const spellShot = (casterId: string, targetId: string, sp: NonNullable<ReturnType<typeof spell>>, miss: boolean) => {
    const t = board.creatures[targetId];
    if (!t) return;
    const type = damageTypeOf(sp) ?? '';
    const color = colorOf(sp);
    if (sp.id === 'srd51:spell:guiding-bolt') shoot(casterId, targetId, 'holy', miss);
    else if (sp.rangeFt !== 'touch')
      shoot(casterId, targetId, type === 'fire' ? 'bolt' : ['cold', 'force', 'lightning', 'radiant'].includes(type) ? 'beam' : 'mote', miss, color);
    if (miss) return;
    const delay = lands.get(targetId) ?? 0;
    out.push({ id: next++, kind: 'strike', at: t.pos, sizeFt: t.sizeFt, color, pillar: false, delay, duration: STRIKE_FX_MS });
    lands.set(targetId, delay + 150);
  };
  /* Spell attacks cast with the engine off: no roll follows, so the cast draws them. */
  const unrolled: { casterId: string; sp: NonNullable<ReturnType<typeof spell>>; targets: string[] }[] = [];

  const float = (targetId: string, text: string, tone: Extract<Fx, { kind: 'float' }>['tone']) => {
    const t = board.creatures[targetId];
    if (!t) return;
    const n = floats.get(targetId) ?? 0;
    floats.set(targetId, n + 1);
    out.push({ id: next++, kind: 'float', creatureId: targetId, at: t.pos, text, tone, delay: (lands.get(targetId) ?? 0) + n * 220, rise: n * 12 });
  };

  /* A line spell (or breath): the bolt, or the jet, runs from the caster's edge to the far end of its cells (a wall cuts it short). */
  const bolt = (casterId: string, sp: NonNullable<ReturnType<typeof spell>>, toward: Cell, struck: string[]) => {
    const caster = board.creatures[casterId];
    if (!caster || sp.target.kind !== 'line') return;
    const dx = toward.x - caster.pos.x;
    const dy = toward.y - caster.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    const [ux, uy] = [dx / len, dy / len];
    let far = caster.sizeFt / 2 + 1;
    try {
      const w = board.map.width;
      for (const k of spellArea(board, sp, caster, null, toward).cells)
        far = Math.max(far, ((k % w) - caster.pos.x) * ux + (Math.floor(k / w) - caster.pos.y) * uy);
    } catch {
      far = caster.sizeFt / 2 + sp.target.lengthFt;
    }
    const at = (d: number) => ({ x: caster.pos.x + ux * d, y: caster.pos.y + uy * d });
    const hits = struck.map((id) => board.creatures[id]?.pos).filter((x): x is Cell => !!x);
    /* Acid and fire pour down the line as a jet; anything else (lightning) strikes as a bolt. */
    const type = damageTypeOf(sp);
    if (type === 'acid' || type === 'fire') {
      const from = at(caster.sizeFt / 2);
      const to = at(far);
      const span = Math.max(1, far - caster.sizeFt / 2);
      out.push({ id: next++, kind: 'jet', element: type, from, to, hits, seed: Math.floor(Math.random() * 1e9), delay: 0, duration: JET_MS });
      for (const id of struck) {
        const c = board.creatures[id]!;
        const d = (c.pos.x - from.x) * ux + (c.pos.y - from.y) * uy;
        lands.set(id, Math.max(lands.get(id) ?? 0, Math.round((JET_REACH_MS * Math.max(0, d)) / span) + 80));
      }
      return;
    }
    out.push({
      id: next++,
      kind: 'lightning',
      from: at(caster.sizeFt / 2),
      to: at(far),
      hits,
      seed: Math.floor(Math.random() * 1e9),
      delay: 0,
      duration: LIGHTNING_MS,
    });
    for (const id of struck) lands.set(id, Math.max(lands.get(id) ?? 0, STRIKE_MS + 60));
  };

  /* A cone: the blast spreads from the caster's edge out to its length along the aim. */
  const cone = (casterId: string, sp: NonNullable<ReturnType<typeof spell>>, toward: Cell, struck: string[]) => {
    const caster = board.creatures[casterId];
    if (!caster || sp.target.kind !== 'cone') return;
    const type = damageTypeOf(sp);
    if (type !== 'cold' && type !== 'fire' && type !== 'poison') return;
    const dx = toward.x - caster.pos.x;
    const dy = toward.y - caster.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    const far = caster.sizeFt / 2 + sp.target.lengthFt;
    const to = { x: caster.pos.x + (dx / len) * far, y: caster.pos.y + (dy / len) * far };
    const hits = struck.map((id) => board.creatures[id]?.pos).filter((x): x is Cell => !!x);
    out.push({
      id: next++,
      kind: 'cone',
      element: type,
      from: caster.pos,
      to,
      startFt: caster.sizeFt / 2,
      hits,
      seed: Math.floor(Math.random() * 1e9),
      delay: 0,
      duration: CONE_MS,
    });
    const axis = Math.atan2(dy, dx);
    for (const id of struck) {
      const c = board.creatures[id]!;
      const d = Math.hypot(c.pos.x - caster.pos.x, c.pos.y - caster.pos.y);
      const off = ((((Math.atan2(c.pos.y - caster.pos.y, c.pos.x - caster.pos.x) - axis) * 180) / Math.PI + 540) % 360) - 180;
      const land = type === 'fire' ? fireSweepAt(off) : Math.round(CONE_REACH_MS * Math.min(1, d / far));
      lands.set(id, Math.max(lands.get(id) ?? 0, land + 80));
    }
  };

  /* A cube (Thunderwave): a thunderclap at the caster's hand, its fronts rolling out through the square it fills; each creature caught is hit as they reach it. */
  const wave = (casterId: string, sp: NonNullable<ReturnType<typeof spell>>, toward: Cell, struck: string[]) => {
    const caster = board.creatures[casterId];
    if (!caster || sp.target.kind !== 'cube') return;
    const [dx, dy] = [toward.x - caster.pos.x, toward.y - caster.pos.y];
    const len = Math.hypot(dx, dy) || 1;
    const [ux, uy] = [dx / len, dy / len];
    const nearFt = caster.sizeFt / 2;
    const sideFt = sp.target.sizeFt;
    out.push({
      id: next++,
      kind: 'wave',
      from: caster.pos,
      deg: (Math.atan2(dy, dx) * 180) / Math.PI,
      nearFt,
      sideFt,
      color: colorOf(sp),
      delay: 0,
      duration: WAVE_MS,
    });
    for (const id of struck) {
      const c = board.creatures[id];
      if (!c) continue;
      const along = (c.pos.x - caster.pos.x) * ux + (c.pos.y - caster.pos.y) * uy;
      const lag = Math.round(WAVE_TRAVEL_MS * Math.min(1, Math.max(0, (along - nearFt) / sideFt))) + 80;
      lands.set(id, Math.max(lands.get(id) ?? 0, lag));
    }
  };

  const shimmer = (id: string, tone: 'heal', delay: number) => {
    const t = board.creatures[id];
    if (t) out.push({ id: next++, kind: 'shimmer', at: t.pos, sizeFt: t.sizeFt, tone, seed: Math.floor(Math.random() * 1e9), delay, duration: SHIMMER_MS });
  };

  /*
   * Chain Lightning: a bolt from the caster to the first creature, which
   * flares white-hot, then the lightning leaps on from creature to creature,
   * each nearest the last, every leap a beat after the one before, every
   * creature struck crackling as it lands.
   */
  const cascade = (from: Cell, targets: string[]) => {
    const [first, ...rest] = targets;
    const order = [first!];
    const left = [...rest];
    while (left.length) {
      const at = board.creatures[order.at(-1)!]!.pos;
      left.sort((a, b) => dist(board.creatures[a]!.pos, at) - dist(board.creatures[b]!.pos, at));
      order.push(left.shift()!);
    }
    const LEAP_MS = 230;
    let src = from;
    for (const [k, id] of order.entries()) {
      const c = board.creatures[id]!;
      const delay = k === 0 ? 0 : STRIKE_MS + 120 + (k - 1) * LEAP_MS;
      /* Only the first bolt lights the whole map: a flash at every leap would wash it out. */
      out.push({
        id: next++,
        kind: 'lightning',
        from: src,
        to: c.pos,
        hits: [c.pos],
        seed: Math.floor(Math.random() * 1e9),
        delay,
        duration: LIGHTNING_MS,
        ...(k > 0 ? { dim: true } : {}),
      });
      const land = delay + STRIKE_MS;
      out.push({
        id: next++,
        kind: 'strike',
        at: c.pos,
        sizeFt: c.sizeFt,
        color: ELEMENT_COLOR.lightning!,
        pillar: false,
        delay: land,
        duration: STRIKE_FX_MS,
      });
      /* The first, where the bolt struck in full: a ring of charge flares out round it. */
      if (k === 0) out.push({ id: next++, kind: 'burst', at: c.pos, radiusFt: c.sizeFt, square: false, color: '#e6f4ff', delay: land, duration: BURST_MS });
      lands.set(id, Math.max(lands.get(id) ?? 0, land + 60));
      src = c.pos;
    }
  };

  /*
   * A spell with no picture of its own: a strike on each creature it is cast
   * at (Chain Lightning arcs from one to the next), or a burst over its area.
   * Effects it brings show as status icons; healing shimmers as it lands.
   */
  const plain = (casterId: string, sp: NonNullable<ReturnType<typeof spell>>, p: Record<string, unknown>) => {
    const caster = board.creatures[casterId];
    const targets = ((p.targets as string[] | null) ?? []).filter((id) => board.creatures[id]);
    const t = sp.target;
    if (sp.id === 'srd51:spell:chain-lightning' && caster && targets.length) return cascade(caster.pos, targets);
    /* Only damage strikes: a spell that only lays an effect (Hold Person) shows by its status icon. */
    const harms = sp.steps.some((st) => (st.op === 'save' || st.op === 'damage') && !!st.damage?.length);
    if ((t.kind === 'creatures' || t.kind === 'foes') && harms) {
      const color = colorOf(sp);
      const pillar = damageTypeOf(sp) === 'radiant';
      for (const [k, id] of targets.entries()) {
        const c = board.creatures[id]!;
        out.push({ id: next++, kind: 'strike', at: c.pos, sizeFt: c.sizeFt, color, pillar, delay: k * 90, duration: STRIKE_FX_MS });
        lands.set(id, Math.max(lands.get(id) ?? 0, k * 90 + 250));
      }
      return;
    }
    if (t.kind !== 'sphere' && t.kind !== 'cube' && t.kind !== 'square' && t.kind !== 'cone') return;
    const point = (p.point as Cell | null) ?? null;
    const toward = (p.toward as Cell | null) ?? null;
    const area = ((p.area as string[] | null) ?? []).filter((id) => board.creatures[id]);
    const color = colorOf(sp);
    const shake = damageTypeOf(sp) === 'thunder';
    if (t.kind === 'sphere' && point)
      out.push({ id: next++, kind: 'burst', at: point, radiusFt: t.radiusFt, square: false, color, delay: 0, duration: BURST_MS, shake });
    else {
      /* A cube, square or cone: a flare over the cells it fills. */
      try {
        const w = board.map.width;
        if (!caster) return;
        const cells = spellArea(board, sp, caster, point, toward).cells;
        if (!cells.size) return;
        let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const k of cells) {
          const [x, y] = [k % w, Math.floor(k / w)];
          [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
        }
        const square = t.kind !== 'cone';
        out.push({
          id: next++,
          kind: 'burst',
          at: { x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2 },
          radiusFt: Math.max(x1 - x0 + 1, y1 - y0 + 1) / 2,
          square,
          color,
          delay: 0,
          duration: BURST_MS,
          shake,
        });
      } catch {
        return;
      }
    }
    for (const id of area) lands.set(id, Math.max(lands.get(id) ?? 0, 250));
  };

  /* Call Lightning: a bolt straight down out of the cloud onto the point; anyone within its radius is struck as it lands. */
  const skyBolt = (point: Cell, radiusFt: number) => {
    const struck = Object.values(board.creatures).filter((c) => Math.hypot(c.pos.x - point.x, c.pos.y - point.y) <= radiusFt + c.sizeFt / 2);
    out.push({
      id: next++,
      kind: 'lightning',
      from: { x: point.x + 4, y: point.y - 40 },
      to: point,
      hits: struck.map((c) => c.pos),
      seed: Math.floor(Math.random() * 1e9),
      delay: 0,
      duration: LIGHTNING_MS,
    });
    for (const c of struck) lands.set(c.id, Math.max(lands.get(c.id) ?? 0, STRIKE_MS + 60));
  };

  /* A fiery sphere: from the caster (Flame Strike falls from the sky) to the point, then the burst. */
  const fireball = (casterId: string, sp: NonNullable<ReturnType<typeof spell>>, at: Cell, struck: string[]) => {
    const caster = board.creatures[casterId];
    if (!caster || sp.target.kind !== 'sphere') return;
    const fromSky = /flame-strike$/.test(sp.id);
    const from = fromSky ? { x: at.x + 6, y: at.y - 60 } : caster.pos;
    const fly = Math.round(Math.min(520, 200 + Math.hypot(at.x - from.x, at.y - from.y) * 4));
    out.push({
      id: next++,
      kind: 'fireball',
      from,
      at,
      radiusFt: sp.target.radiusFt,
      hits: struck.map((id) => board.creatures[id]?.pos).filter((x): x is Cell => !!x),
      seed: Math.floor(Math.random() * 1e9),
      delay: 0,
      fly,
      duration: fly + FIREBALL_MS,
    });
    for (const id of struck) lands.set(id, Math.max(lands.get(id) ?? 0, fly + 140));
  };

  /* Maelstrom: the whirlpool opens at the point and drags in whoever it caught. */
  const whirl = (sp: NonNullable<ReturnType<typeof spell>>, at: Cell, struck: string[]) => {
    if (sp.target.kind !== 'sphere') return;
    const hits = struck.map((id) => board.creatures[id]?.pos).filter((x): x is Cell => !!x);
    out.push({ id: next++, kind: 'whirl', at, radiusFt: sp.target.radiusFt, hits, seed: Math.floor(Math.random() * 1e9), delay: 0, duration: WHIRL_MS });
    for (const id of struck) lands.set(id, Math.max(lands.get(id) ?? 0, WHIRL_REACH_MS + 150));
  };

  /* Ice Storm: hail hammers the whole area; whoever it caught is struck by stones of its own, the first early on. */
  const hail = (sp: NonNullable<ReturnType<typeof spell>>, at: Cell, struck: string[]) => {
    if (sp.target.kind !== 'sphere') return;
    const hits = struck.map((id) => board.creatures[id]?.pos).filter((x): x is Cell => !!x);
    out.push({ id: next++, kind: 'hail', at, radiusFt: sp.target.radiusFt, hits, seed: Math.floor(Math.random() * 1e9), delay: 0, duration: HAIL_MS });
    for (const id of struck) lands.set(id, Math.max(lands.get(id) ?? 0, HAIL_FIRST_MS + HAIL_FALL_MS));
  };

  /* Pearl Tide: the wave rolls out from the caster and reaches each creature in turn; its healing shows as the wave arrives. */
  const tide = (casterId: string, targets: string[]) => {
    const caster = board.creatures[casterId];
    if (!caster) return;
    const reach = (c: { pos: Cell }) => Math.hypot(c.pos.x - caster.pos.x, c.pos.y - caster.pos.y);
    const found = targets.flatMap((id) => (board.creatures[id] ? [{ id, pos: board.creatures[id]!.pos }] : []));
    const reachFt = Math.max(15, ...found.map(reach)) + 5;
    const hits = found.map((c) => ({ at: c.pos, lag: Math.round(reach(c) * TIDE_MS_PER_FT) }));
    const rolls = Math.round(reachFt * TIDE_MS_PER_FT);
    out.push({ id: next++, kind: 'tide', from: caster.pos, reachFt, hits, seed: Math.floor(Math.random() * 1e9), delay: 0, duration: rolls + TIDE_MS });
    for (const c of found) lands.set(c.id, Math.max(lands.get(c.id) ?? 0, Math.round(reach(c) * TIDE_MS_PER_FT) + 250));
  };

  /* Prism Ray: the beam is there almost at once; a miss runs on past the target. */
  const prism = (fromId: string, toId: string, miss: boolean) => {
    const a = board.creatures[fromId];
    const t = board.creatures[toId];
    if (!a || !t) return;
    let to = t.pos;
    if (miss) {
      const d = Math.hypot(t.pos.x - a.pos.x, t.pos.y - a.pos.y) || 1;
      const [ux, uy] = [(t.pos.x - a.pos.x) / d, (t.pos.y - a.pos.y) / d];
      const side = t.sizeFt / 2 + 3;
      to = { x: Math.round(t.pos.x + ux * 15 - uy * side), y: Math.round(t.pos.y + uy * 15 + ux * side) };
    }
    const delay = shots++ * 180;
    out.push({ id: next++, kind: 'prism', from: a.pos, to, hit: !miss, seed: Math.floor(Math.random() * 1e9), delay, duration: PRISM_MS });
    lands.set(toId, Math.max(lands.get(toId) ?? 0, delay + PRISM_REACH_MS + 40));
  };

  /* Vampiric Touch: the grasp lands on the target, and what it takes reaches the caster later. */
  const drain = (fromId: string, toId: string, miss: boolean) => {
    const a = board.creatures[fromId];
    const t = board.creatures[toId];
    if (!a || !t) return;
    out.push({
      id: next++,
      kind: 'drain',
      from: t.pos,
      to: a.pos,
      sizeFt: t.sizeFt,
      hit: !miss,
      seed: Math.floor(Math.random() * 1e9),
      delay: 0,
      duration: DRAIN_MS,
    });
    lands.set(toId, Math.max(lands.get(toId) ?? 0, DRAIN_GRASP_MS));
    if (!miss) lands.set(fromId, Math.max(lands.get(fromId) ?? 0, DRAIN_BACK_MS));
  };

  /* A melee attack: the blades meet over the target, one clash after another for several attacks. */
  const clash = (targetId: string, outcome: 'hit' | 'crit' | 'miss') => {
    const t = board.creatures[targetId];
    if (!t) return;
    const delay = clashes++ * 260;
    out.push({ id: next++, kind: 'clash', at: t.pos, sizeFt: t.sizeFt, outcome, delay, duration: CLASH_MS });
    lands.set(targetId, Math.max(lands.get(targetId) ?? 0, delay + CLASH_HIT_MS));
  };

  for (const e of events) {
    const p = e.payload;
    switch (e.type) {
      case 'attack.rolled': {
        const attacker = board.creatures[p.attackerId];
        const attack = attacker?.attacks.find((x) => x.id === p.attackId);
        const miss = p.outcome === 'miss';
        if (p.spellId && PRISMATIC.has(p.spellId)) prism(p.attackerId, p.targetId, miss);
        else if (p.spellId === 'srd51:spell:vampiric-touch') drain(p.attackerId, p.targetId, miss);
        else if (p.spellId && spell(p.spellId)) spellShot(p.attackerId, p.targetId, spell(p.spellId)!, miss);
        else if (!attack && attacker?.talents && String(p.attackId).startsWith('talent:')) {
          /* A talent with dice of its own: at range a bolt, else at arm's length. */
          const own = talents.talentAttacks(attacker, String(p.attackId).slice(7))[0];
          if (own?.kind === 'ranged') shoot(p.attackerId, p.targetId, 'dart', miss);
          else clash(p.targetId, miss ? 'miss' : p.outcome === 'crit' ? 'crit' : 'hit');
        } else if (attack?.kind === 'ranged') shoot(p.attackerId, p.targetId, /-thrown$/.test(p.attackId) ? 'thrown' : 'arrow', miss);
        else clash(p.targetId, miss ? 'miss' : p.outcome === 'crit' ? 'crit' : 'hit');
        /* Mirror Image: an attack that went to a duplicate harms no one. */
        if (p.mirror?.struck) float(p.targetId, miss ? 'miss' : 'a duplicate shatters', 'miss');
        else if (miss) float(p.targetId, 'miss', 'miss');
        break;
      }
      case 'spell.cast': {
        const sp = spell(p.spellId);
        /*
         * Darts (Magic Missile) need no attack roll: one per target named, repeats included. Rays aimed the same way
         * (Scorching Ray) are drawn by their attack rolls, one shot each, hit or miss.
         */
        if (sp?.target.kind === 'darts' && !sp.steps.some((st) => st.op === 'attack'))
          for (const t of p.targets as string[]) shoot(p.casterId, t, 'dart', false);
        if (sp?.target.kind === 'line' && p.toward) bolt(p.casterId, sp, p.toward, (p.area as string[] | null) ?? []);
        if (sp?.target.kind === 'cone' && p.toward) cone(p.casterId, sp, p.toward, (p.area as string[] | null) ?? []);
        if (sp?.target.kind === 'sphere' && p.point && FIERY.has(sp.id)) fireball(p.casterId, sp, p.point, (p.area as string[] | null) ?? []);
        if (sp?.id === 'original:spell:maelstrom' && p.point) whirl(sp, p.point, (p.area as string[] | null) ?? []);
        if (sp?.id === 'srd51:spell:ice-storm' && p.point) hail(sp, p.point, (p.area as string[] | null) ?? []);
        /* Falling Stars: a star streaks down out of the sky onto each enemy, one after another. */
        if (sp?.id === 'original:spell:falling-star')
          for (const [k, id] of ((p.targets as string[] | null) ?? []).entries()) {
            const t = board.creatures[id];
            if (!t) continue;
            const delay = k * 140 + Math.round(Math.random() * 80);
            out.push({ id: next++, kind: 'shot', from: { x: t.pos.x - 14, y: t.pos.y - 42 }, to: t.pos, style: 'star', delay, duration: 380 });
            out.push({ id: next++, kind: 'brand', at: t.pos, sizeFt: t.sizeFt, delay: delay + 360, duration: 900 });
            lands.set(id, Math.max(lands.get(id) ?? 0, delay + 380));
          }
        if (sp?.id === 'original:spell:pearl-tide') tide(p.casterId, (p.targets as string[] | null) ?? []);
        if (sp?.target.kind === 'cube' && p.toward) wave(p.casterId, sp, p.toward, (p.area as string[] | null) ?? []);
        if (sp && !drawn(sp)) plain(p.casterId, sp, p);
        if (sp && /:spell:/.test(sp.id)) {
          const c = board.creatures[p.casterId];
          const style = sigilStyle(sp, c?.spellcasting?.classOf?.[sp.id]);
          if (c)
            out.push({
              id: next++,
              kind: 'sigil',
              at: c.pos,
              sizeFt: c.sizeFt,
              style,
              glyph: Math.floor(Math.random() * 12),
              seed: Math.floor(Math.random() * 1e9),
              color: style === 'holy' ? DIVINE_NEON : style === 'pact' ? PACT_NEON : (NEON[damageTypeOf(sp) ?? ''] ?? ARGON),
              delay: 0,
              duration: SIGIL_MS,
            });
        }
        if (engineOff && sp?.steps.some((st) => st.op === 'attack') && !PRISMATIC.has(sp.id))
          unrolled.push({ casterId: p.casterId, sp, targets: (p.targets as string[] | null) ?? [] });
        break;
      }
      case 'image.added': {
        /* Ground a spell lays spreads out as its picture draws it; growth sends up shoots as well. */
        const m = p.image;
        if (!m.source || !m.effect) break;
        if (m.effect.slipDc || m.effect.reel) out.push({ id: next++, kind: 'billow', zoneId: m.id, delay: 0, duration: BILLOW_MS });
        else
          out.push({
            id: next++,
            kind: 'sprout',
            zoneId: m.id,
            at: { x: Math.floor(m.x), y: Math.floor(m.y) },
            radiusFt: m.w / 2,
            thorny: !!m.effect.thorns,
            seed: Math.floor(Math.random() * 1e9),
            delay: 0,
            duration: SPROUT_MS,
          });
        break;
      }
      case 'zone.added':
        if (p.zone.kind === 'storm' && p.zone.at) skyBolt(p.zone.at, p.zone.radiusFt);
        /* Ice and broken ground spread as their marks draw them (a billow draws nothing of its own). */
        if (p.zone.kind === 'growth' && p.zone.spellId === 'earthshaker') out.push({ id: next++, kind: 'billow', zoneId: p.zone.id, delay: 0, duration: 450 });
        else if (p.zone.kind === 'growth' && p.zone.slipFt) out.push({ id: next++, kind: 'billow', zoneId: p.zone.id, delay: 0, duration: BILLOW_MS });
        else if (p.zone.kind === 'growth' && p.zone.at)
          out.push({
            id: next++,
            kind: 'sprout',
            zoneId: p.zone.id,
            at: p.zone.at,
            radiusFt: p.zone.radiusFt,
            thorny: !!p.zone.everyFt,
            seed: Math.floor(Math.random() * 1e9),
            delay: 0,
            duration: SPROUT_MS,
          });
        if (p.zone.kind === 'cloud') out.push({ id: next++, kind: 'billow', zoneId: p.zone.id, delay: 0, duration: BILLOW_MS });
        break;
      case 'zone.acted': {
        const z = board.zones?.find((x) => x.id === p.id);
        if (z?.kind === 'storm') skyBolt(p.point, z.radiusFt);
        break;
      }
      case 'damage.dealt':
        /* The Graywatch ruleset: a hit the armour took whole. */
        if (!p.total && p.armour?.stopped) float(p.targetId, 'stopped by armour', 'miss');
        else float(p.targetId, `−${p.total}`, p.crit ? 'crit' : 'damage');
        break;
      case 'effect.gained': {
        const t = board.creatures[p.targetId];
        if (p.effect.mods?.mark && t) out.push({ id: next++, kind: 'mark', at: t.pos, sizeFt: t.sizeFt, delay: 0, duration: MARK_MS });
        if (p.effect.mods?.guided && t)
          out.push({ id: next++, kind: 'brand', at: t.pos, sizeFt: t.sizeFt, delay: lands.get(p.targetId) ?? 0, duration: BRAND_MS });
        if (p.effect.mods?.glowing && t) out.push({ id: next++, kind: 'brand', at: t.pos, sizeFt: t.sizeFt, delay: 0, duration: BRAND_MS });
        break;
      }
      /* Thrown back as the blast reaches it (or straight away, when its save came later). */
      case 'pushed': {
        if (!p.ft) break;
        const t = board.creatures[p.creatureId];
        out.push({
          id: next++,
          kind: 'shove',
          creatureId: p.creatureId,
          from: p.from,
          to: p.to,
          sizeFt: t?.sizeFt ?? 5,
          start: now,
          delay: lands.get(p.creatureId) ?? 0,
          duration: SHOVE_MS,
        });
        break;
      }
      case 'teleported': {
        const t = board.creatures[p.creatureId];
        const sizeFt = t?.sizeFt ?? 5;
        const seed = Math.floor(Math.random() * 1e9);
        out.push({ id: next++, kind: 'mist', at: p.from, sizeFt, arrive: false, seed, delay: 0, duration: MIST_MS });
        out.push({ id: next++, kind: 'mist', at: p.to, sizeFt, arrive: true, seed: seed + 1, delay: MIST_ARRIVE_MS, duration: MIST_MS });
        break;
      }
      case 'hp.healed':
        if (p.amount > 0) float(p.targetId, `+${p.amount}`, 'heal');
        if (p.amount > 0) shimmer(p.targetId, 'heal', 0);
        break;
    }
  }
  for (const u of unrolled) for (const t of u.targets) spellShot(u.casterId, t, u.sp, false);
  for (const [id, ms] of lands) landsAt.set(id, now + ms);
  return out;
}

const dist = (a: Cell, b: Cell) => Math.hypot(a.x - b.x, a.y - b.y);

/** A spell drawn by a picture of its own (or by an attack roll's, a zone's, a teleport's or a token's). */
function drawn(sp: NonNullable<ReturnType<typeof spell>>): boolean {
  const t = sp.target.kind;
  if (OWN_PICTURE.has(sp.id) || PRISMATIC.has(sp.id)) return true;
  if (sp.steps.some((st) => st.op === 'attack' || st.op === 'zone' || st.op === 'teleport' || st.op === 'summon')) return true;
  if (t === 'darts' || t === 'line' || t === 'cube') return true;
  if (t === 'cone') return ['cold', 'fire', 'poison'].includes(damageTypeOf(sp) ?? '');
  if (t === 'sphere') return FIERY.has(sp.id);
  return false;
}
const OWN_PICTURE = new Set(['original:spell:maelstrom', 'srd51:spell:ice-storm', 'original:spell:falling-star', 'original:spell:pearl-tide']);

/** The spell attacks that shine as a rainbow beam: Graywatch's Prism Ray. */
const PRISMATIC = new Set(['original:spell:prism-ray']);

/** The spheres that burst as fire: Fireball, Flame Strike, and Graywatch's Cinder Bloom. */
const FIERY = new Set(['srd51:spell:fireball', 'srd51:spell:flame-strike', 'original:spell:cinder-bloom']);

/** How long an effect stays on screen, so it can be removed afterwards. */
export const lifetime = (fx: Fx) => fx.delay + (fx.kind === 'float' ? FLOAT_MS : fx.duration) + 100;
