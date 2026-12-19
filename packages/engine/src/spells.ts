import originalSpellsJson from './content/original/spells.json';
import spellsJson from './content/srd51/spells.json';
import monsterActionsJson from './content/srd51/monster-actions.json';
import originalMonsterActionsJson from './content/original/monster-actions.json';
import racesJson from './content/srd51/races.json';
import { coveredCells, lineOfEffect, stopsSpells, withinFt } from './grid';
import { RuleError, type Ability, type Board, type Cell, type Condition, type Creature, type DamageType, type EffectMods, type GridMap } from './types';

/*
 * Spells as data. A spell names who or what it targets and a list of steps
 * built from a few engine primitives; the engine (engine.ts, "spells")
 * resolves them. Nothing here rolls dice or changes state.
 */

export interface DamageSpec {
  dice: string;
  bonus?: number;
  type: DamageType;
  /** Extra dice per slot level above the spell's level. Same die size as `dice`. */
  perSlot?: string;
}

/** What a lasting effect does to the creatures it holds. */
export interface EffectSpec {
  conditions?: Condition[];
  mods?: EffectMods;
  /** What the holder gains as the effect ends (Haste: lethargy until after its next turn). */
  aftermath?: { name: string; mods: EffectMods };
  /** Added to mods.maxHp for each slot level above the spell's (Aid: 5). */
  maxHpPerSlot?: number;
  /** Added to mods.smite for each slot level above the spell's (Branding Smite: 1d6). */
  smitePerSlot?: string;
  /** mods.weaponBonus from a slot of at least this level: [slot, bonus] pairs (Magic Weapon: 4th → +2, 6th → +3). */
  weaponBonusAt?: [number, number][];
  /** The target repeats the spell's save at the end of each of its turns. */
  repeatSave?: boolean;
  endsOnDamage?: boolean;
}

export type SpellStep =
  /**
   * A spell attack roll against each target. `effect` holds a target it hits;
   * with `repeatSave`, the target repeats that save at the end of each of its
   * turns (Ray of Enfeeblement).
   */
  | {
      op: 'attack';
      kind: 'melee' | 'ranged';
      damage: DamageSpec[];
      effect?: EffectSpec;
      repeatSave?: Ability;
      /** The caster regains half the damage a hit deals, and may make the attack again as an action while concentrating (Vampiric Touch). */
      drain?: boolean;
    }
  /**
   * Each target saves. Damage is rolled once for everyone; `effect` holds
   * those who fail; `pushFt` shoves those who fail straight away from the
   * caster (Thunderwave), as far as the way is clear.
   */
  | { op: 'save'; ability: Ability; half: boolean; damage?: DamageSpec[]; effect?: EffectSpec; pushFt?: number }
  /** Damage that always hits (one roll per target entry: Magic Missile's darts). */
  | { op: 'damage'; damage: DamageSpec[] }
  /**
   * Hit points back: rolled `dice` (plus the spellcasting modifier with
   * `addMod`), or a flat `amount` with `amountPerSlot` more per slot level
   * above the spell's (Heal). `cures` ends those conditions too.
   */
  | {
      op: 'heal';
      dice?: string;
      addMod: boolean;
      perSlot?: string;
      notTypes?: string[];
      amount?: number;
      amountPerSlot?: number;
      cures?: Condition[];
    }
  /** Temporary hit points for the caster: `dice` + `bonus`, `bonusPerSlot` more per slot level above (False Life). */
  | { op: 'tempHp'; dice: string; bonus: number; bonusPerSlot?: number }
  /** A lasting effect on every target, no save (Bless). */
  | ({ op: 'apply' } & EffectSpec)
  /**
   * An HP pool, rolled once, takes creatures lowest current HP first while it
   * lasts: Sleep puts them to sleep (unconscious, woken by damage), Color
   * Spray blinds them.
   */
  | { op: 'hpPool'; pool: string; perSlot: string; condition: 'unconscious' | 'blinded' }
  /** Enlarge or reduce each target (Enlarge/Reduce): willing, at once; hostile, on a failed save (`ability`). */
  | { op: 'resize'; ability: Ability }
  /** The caster steps through the air to the point: no path, no opportunity attacks, heights no matter (Misty Step). */
  | { op: 'teleport' }
  /**
   * A spectral weapon appears at the point as a token its caster runs
   * (Spiritual Weapon): `hp` hit points (house rule) plus `hpPerSlot` per slot
   * level above the spell's, AC the caster's spell save DC, a melee spell
   * attack for `damage` plus the spellcasting modifier, `perTwoSlots` more
   * dice per two slot levels above. It never fails a save and takes no
   * reactions. As the caster's bonus action it moves `moveFt` and strikes
   * (`summon.act`); it may strike a creature next to it as it appears.
   */
  /**
   * A familiar in the form picked (the spell's variants) comes to the point:
   * one at a time, a new one in place of the old. It comes and goes with its
   * master as a pet (`pet.call`, `pet.dismiss`).
   */
  | { op: 'familiar' }
  | { op: 'summon'; name: string; art: string; hp: number; hpPerSlot: number; moveFt: number; damage: DamageSpec[]; perTwoSlots?: string }
  /**
   * A lingering area held by concentration (SpellZone): a beam at the point
   * (Moonbeam), an aura around the caster (Spirit Guardians), or a storm
   * that strikes at once and again each time the caster calls (Call
   * Lightning). `reachFt`: how far the beam moves, or how far from the
   * storm's centre a strike may land.
   */
  | {
      op: 'zone';
      zone: 'beam' | 'aura' | 'storm' | 'growth' | 'cloud' | 'orb';
      radiusFt: number;
      reachFt: number;
      ability: Ability;
      half: boolean;
      damage: DamageSpec[];
      enemiesOnly?: boolean;
      slows?: boolean;
      /** Growth: extra cost per foot of movement inside (SpellZone.costFt). */
      costFt?: number;
      /** Growth: `damage` for every this many feet moved inside (SpellZone.everyFt). */
      everyFt?: number;
      /** Growth: a save for every this many feet moved inside, or fall prone (SpellZone.slipFt). */
      slipFt?: number;
      /** A globe: the highest spell level it keeps out, at the spell's own level; one more for each slot level above (SpellZone.globe). */
      globe?: number;
    };

export type TargetSpec =
  | {
      kind: 'creatures';
      count: number;
      perSlot?: number;
      /** Fewer targets are fine (Bless "up to three"). */
      upTo?: boolean;
      /** Only these creature types (Hold Person: humanoids). */
      types?: string[];
      /** Every target within this many feet of every other. */
      withinFtOfEachOther?: number;
      /** Every target after the first within this many feet of the first (Chain Lightning's leaps). */
      nearFirstFt?: number;
      /** Only creatures not wearing armor (Mage Armor). */
      unarmored?: boolean;
    }
  /** One entry per dart; a creature may be named more than once. */
  | { kind: 'darts'; count: number; perSlot: number }
  /** A sphere around a point in range. `spreads`: it flows around corners (Fireball). */
  | { kind: 'sphere'; radiusFt: number; spreads?: boolean }
  /** A cone from the caster. */
  | { kind: 'cone'; lengthFt: number }
  /** A cube coming out of the caster, one face against its base, turned to face any way it is aimed. */
  | { kind: 'cube'; sizeFt: number }
  /** A cube centred on a point in range, square to the grid (Faerie Fire). */
  | { kind: 'square'; sizeFt: number }
  /** A line from the caster's edge, aimed any way (Lightning Bolt). */
  | { kind: 'line'; lengthFt: number; widthFt: number }
  /** A point in range, where the spell's zone goes (Moonbeam, Call Lightning). */
  | { kind: 'point' }
  /** The caster alone, aimed at nothing (Spirit Guardians). */
  | { kind: 'self' }
  /** Every creature hostile to the caster within range and in sight, aimed at nothing (Falling Stars). */
  | { kind: 'foes' };

/** Aimed by a point in range: the area is centred there. */
export const aimsAtPoint = (t: TargetSpec): t is Extract<TargetSpec, { kind: 'sphere' | 'square' | 'point' }> =>
  t.kind === 'sphere' || t.kind === 'square' || t.kind === 'point';
/** Aimed by a direction from the caster. */
export const aimsToward = (t: TargetSpec): t is Extract<TargetSpec, { kind: 'cone' | 'cube' | 'line' }> =>
  t.kind === 'cone' || t.kind === 'cube' || t.kind === 'line';
/** An area spell: the engine finds who is in it. */
export const isArea = (t: TargetSpec) => t.kind === 'sphere' || t.kind === 'square' || aimsToward(t);

/** The zone a spell leaves, if it leaves one. */
export const zoneStep = (s: SpellDef) => s.steps.find((st): st is Extract<SpellStep, { op: 'zone' }> => st.op === 'zone');

/** Throws unless the point is on the map, within the spell's range (from the caster's edge) and in line of effect. */
export function checkSpellPoint(board: Board, s: SpellDef, caster: Creature, point: unknown): Cell {
  const isPt = (p: unknown): p is Cell => !!p && Number.isInteger((p as Cell).x) && Number.isInteger((p as Cell).y);
  if (!isPt(point)) throw new RuleError('invalid', `${s.name} needs a point (x, y in feet)`);
  if (point.x < 0 || point.y < 0 || point.x > board.map.width || point.y > board.map.height) throw new RuleError('invalid', 'that point is off the map');
  const range = rangeOf(s);
  const dx = point.x - caster.pos.x;
  const dy = point.y - caster.pos.y;
  const lim = 2 * range + caster.sizeFt; /* measured from the edge of the caster's base */
  if (4 * (dx * dx + dy * dy) > lim * lim) throw new RuleError('out_of_range', `that point is beyond ${s.name}'s ${range} ft range`);
  const cell = { x: Math.min(point.x, board.map.width - 1), y: Math.min(point.y, board.map.height - 1) };
  if (!lineOfEffect(board.map, caster.pos, cell)) throw new RuleError('blocked', 'something solid is in the way');
  return { x: point.x, y: point.y };
}

/** The cells within `radiusFt` of a point, in line of effect from it: what a zone covers, for drawing it. */
export function zoneCells(map: GridMap, p: Cell, radiusFt: number): Set<number> {
  return sphereCells(map, p, radiusFt);
}

/**
 * Any spell a character can have: everything the sheet shows. Spells the
 * engine plays on the map also carry `target` and `steps` (SpellDef); the
 * rest are settled at the table with the GM.
 */
/** One form of a spell the caster picks as it is cast. */
export interface SpellVariant {
  id: string;
  label: string;
  mods: EffectMods;
  /** Find Familiar: the form's monster (content id); `chain`: only with Pact of the Chain. */
  monster?: string;
  chain?: boolean;
}

export interface SpellEntry {
  id: string;
  name: string;
  /** 0 = cantrip. */
  level: number;
  school: string;
  /** 'longer': a minute or more (castingText says how long); 'reaction': castingText says when. */
  castingTime: 'action' | 'bonus' | 'reaction' | 'longer';
  castingText?: string;
  rangeFt: number | 'touch' | 'self';
  /** Range in words when feet don't say it: "self (15-ft cone)", "1 mile". */
  rangeText?: string;
  concentration: boolean;
  /** null = instantaneous, unless `duration` says otherwise. One minute = 10 rounds. */
  durationRounds: number | null;
  /** Duration in words when rounds don't say it: "until dispelled", "10 days". */
  duration?: string;
  ritual?: boolean;
  /** The class spell lists it is on: "cleric", "wizard". */
  classes: string[];
  target?: TargetSpec;
  steps?: SpellStep[];
  /** Cantrip damage dice grow at caster levels 5, 11 and 17. */
  cantripScaling?: boolean;
  /**
   * Forms to pick from as it is cast (Protection from Energy: which damage
   * type): each adds its mods to what the spell's apply step gives.
   */
  variants?: SpellVariant[];
  summary: string;
  /**
   * A monster's own action played like a spell (a dragon's breath): its own
   * save DC and attack bonus rather than the caster's, no slot, and how
   * often it can be used: again on a d6 roll of `recharge` or more at the
   * start of the monster's turn, or `perDay` times.
   */
  monsterAction?: boolean;
  dc?: number;
  toHit?: number;
  recharge?: number;
  perDay?: number;
  /** Used this many times, then back after a short or long rest (a dragonborn's breath). */
  perRest?: number;
  /** Its damage grows by `dice` at each of these character levels (a dragonborn's breath: 2d6, then 3d6 at 6th…). */
  growsAt?: { levels: number[]; dice: string };
}

/** A spell the engine plays on the map. */
export interface SpellDef extends SpellEntry {
  /** 'longer' (a minute or more): cast outside combat only. 'reaction': at any moment, on anyone's turn (house rule). */
  castingTime: 'action' | 'bonus' | 'reaction' | 'longer';
  target: TargetSpec;
  steps: SpellStep[];
}

/** The SRD's spells, then Graywatch's own (on no class list: subclasses grant them). */
export const SPELL_LIST: readonly SpellEntry[] = [...(spellsJson as SpellEntry[]), ...(originalSpellsJson as SpellEntry[])];

/** The engine can play it: it knows whom it targets and what it does. */
export const playable = (s: SpellEntry): s is SpellDef => !!s.target && !!s.steps?.length;

export const SPELLS: readonly SpellDef[] = SPELL_LIST.filter(playable);

/** The action a dragonborn of this draconic ancestry breathes. */
export const breathId = (ancestry: string) => `srd51:action:dragonborn-breath-${ancestry}`;

/** A dragonborn's breath, one per ancestry, from the shape, damage type and save the race's ancestry choice gives. */
function breaths(): SpellDef[] {
  type Breath = { type: DamageType; shape: 'line' | 'cone'; size: number[]; save: Ability };
  type Option = { id: string; grants?: { features?: { id: string; data?: Breath }[] } };
  const race = (racesJson as { id: string; choices?: { id: string; options?: Option[] }[] }[]).find((r) => r.id === 'srd51:race:dragonborn');
  const options = race?.choices?.find((c) => c.id === 'ancestry')?.options ?? [];
  return options.flatMap((o) => {
    const b = o.grants?.features?.find((f) => f.id === 'breath-weapon')?.data;
    if (!b) return [];
    const target: TargetSpec = b.shape === 'line' ? { kind: 'line', lengthFt: b.size[1]!, widthFt: b.size[0]! } : { kind: 'cone', lengthFt: b.size[0]! };
    const where = b.shape === 'line' ? `a ${b.size[0]} by ${b.size[1]} ft line` : `a ${b.size[0]} ft cone`;
    const save = b.save === 'dex' ? 'Dexterity' : 'Constitution';
    return [
      {
        id: breathId(o.id),
        name: 'Breath Weapon',
        level: 0,
        school: 'evocation',
        castingTime: 'action' as const,
        rangeFt: 'self' as const,
        concentration: false,
        durationRounds: null,
        classes: [],
        target,
        steps: [{ op: 'save' as const, ability: b.save, half: true, damage: [{ dice: '2d6', type: b.type }] }],
        perRest: 1,
        growsAt: { levels: [6, 11, 16], dice: '1d6' },
        monsterAction: true,
        summary: `${b.type[0]!.toUpperCase()}${b.type.slice(1)} in ${where}: ${save} save (DC 8 + Constitution modifier + proficiency bonus), 2d6 ${b.type}, half on a success; 3d6 at 6th level, 4d6 at 11th, 5d6 at 16th. Once, then back after a short or long rest.`,
      },
    ];
  });
}

/** Monsters' own actions played like spells (breath weapons), and a dragonborn's breath: on no class list, never in the spell library. */
export const MONSTER_ACTIONS: readonly SpellDef[] = [
  ...([...monsterActionsJson, ...originalMonsterActionsJson] as SpellEntry[]).filter(playable).map((a) => ({ ...a, monsterAction: true })),
  ...breaths(),
];

/** How many times an action with limited uses can be used before it comes back (recharge, per day, per rest): 0 when unlimited. */
export const actionUses = (s: SpellEntry) => (s.recharge || s.perDay || s.perRest ? (s.perDay ?? s.perRest ?? 1) : 0);

const sid = (id: string) => (id.includes(':') ? id : `srd51:spell:${id}`);
/** A spell the engine plays, or undefined. */
export const spell = (id: string) => SPELLS.find((s) => s.id === sid(id)) ?? MONSTER_ACTIONS.find((s) => s.id === id);
/** Any spell, played on the map or with the GM. */
export const spellEntry = (id: string): SpellEntry | undefined => SPELL_LIST.find((s) => s.id === sid(id)) ?? MONSTER_ACTIONS.find((s) => s.id === id);

/** The key a monster action's uses are kept under (Vitals.usesSpent). */
export const actionUseKey = (id: string) => `action:${id}`;

/** A spell does harm (attack, damage, save, sleep): only cast in combat, at creatures, like an attack. */
export const isHostileSpell = (s: SpellDef) => s.steps.some((st) => st.op !== 'heal' && st.op !== 'apply' && st.op !== 'tempHp');

/** The slots of a level it holds at most just now: its own, and those made beyond them (Font of Magic, shown as fewer than none spent). */
export const slotCap = (c: Pick<Creature, 'spellcasting' | 'slotsUsed'>, l: number) => (c.spellcasting?.slots[l] ?? 0) + Math.max(0, -(c.slotsUsed[l] ?? 0));

/**
 * The slot a spell is cast with unless the caster says otherwise: its own
 * level, or for a caster with no slots of that level (a warlock's are all
 * one level) the lowest level above it that has slots.
 */
export function defaultSlot(slots: readonly number[], level: number): number {
  if (level === 0 || (slots[level] ?? 0) > 0) return level;
  const up = slots.findIndex((n, l) => l > level && n > 0);
  return up > 0 ? up : level;
}

/** Cantrip dice multiplier by caster level. */
export const cantripTier = (casterLevel: number) => (casterLevel >= 17 ? 4 : casterLevel >= 11 ? 3 : casterLevel >= 5 ? 2 : 1);

/**
 * `NdS` with its count multiplied by `times` and `extra` (`MdS`) added
 * `extraTimes` times: scaleDice('3d6', 1, '1d6', 2) = '5d6'.
 */
export function scaleDice(dice: string, times: number, extra?: string, extraTimes = 0): string {
  const m = /^(\d+)d(\d+)$/.exec(dice);
  if (!m) throw new Error(`spell dice must be NdS, got ${dice}`);
  let count = Number(m[1]) * times;
  if (extra && extraTimes > 0) {
    const e = /^(\d+)d(\d+)$/.exec(extra);
    if (!e || e[2] !== m[2]) throw new Error(`extra dice ${extra} must match ${dice}`);
    count += Number(e[1]) * extraTimes;
  }
  return `${count}d${m[2]}`;
}

/** How many creatures (or darts) a cast at `slot` may target. */
export function targetCount(s: SpellDef, slot: number): number {
  const t = s.target;
  if (t.kind === 'creatures' || t.kind === 'darts') return t.count + (t.perSlot ?? 0) * Math.max(0, slot - s.level);
  return 0;
}

/** Range in feet: touch is 5 ft (reach), self is 0. */
export const rangeOf = (s: SpellDef) => (s.rangeFt === 'touch' ? 5 : s.rangeFt === 'self' ? 0 : s.rangeFt);

/* ------------------------------------------------------------------ */
/* Areas. Everything is decided on the 1 ft cells with integer maths.  */
/* A creature is in an area if any cell under its base is.             */
/* ------------------------------------------------------------------ */

/** Cells within `radiusFt` of point `p` (the middle of its cell) with a clear line from it. */
function sphereCells(map: GridMap, p: Cell, radiusFt: number): Set<number> {
  const out = new Set<number>();
  const r2 = 4 * radiusFt * radiusFt;
  for (let y = Math.max(0, p.y - radiusFt); y <= Math.min(map.height - 1, p.y + radiusFt); y++)
    for (let x = Math.max(0, p.x - radiusFt); x <= Math.min(map.width - 1, p.x + radiusFt); x++) {
      const dx = 2 * (x - p.x);
      const dy = 2 * (y - p.y);
      if (dx * dx + dy * dy <= r2 && !stopsSpells(map, x, y) && lineOfEffect(map, p, { x, y })) out.add(y * map.width + x);
    }
  return out;
}

/** A cube centred on a point, square to the grid: cells within half its side each way, in line of effect from the point. */
function squareCells(map: GridMap, p: Cell, sizeFt: number): Set<number> {
  const out = new Set<number>();
  const h = sizeFt / 2;
  for (let y = Math.max(0, Math.ceil(p.y - h)); y <= Math.min(map.height - 1, Math.floor(p.y + h - 1e-9)); y++)
    for (let x = Math.max(0, Math.ceil(p.x - h)); x <= Math.min(map.width - 1, Math.floor(p.x + h - 1e-9)); x++)
      if (!stopsSpells(map, x, y) && lineOfEffect(map, p, { x, y })) out.add(y * map.width + x);
  return out;
}

/**
 * A line from the edge of the caster's base toward a point, `widthFt` wide
 * and `lengthFt` long. It stops at the first wall in its way: cells beyond
 * one (no line of effect from the caster) are left out.
 */
function lineCells(map: GridMap, caster: Cell, sizeFt: number, toward: Cell, lengthFt: number, widthFt: number): Set<number> {
  const out = new Set<number>();
  const dx = toward.x - caster.x;
  const dy = toward.y - caster.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const start = sizeFt / 2;
  const end = start + lengthFt;
  const reach = Math.ceil(end + widthFt);
  for (let y = Math.max(0, caster.y - reach); y <= Math.min(map.height - 1, caster.y + reach); y++)
    for (let x = Math.max(0, caster.x - reach); x <= Math.min(map.width - 1, caster.x + reach); x++) {
      const ox = x - caster.x;
      const oy = y - caster.y;
      const along = ox * ux + oy * uy;
      if (along <= start - 0.5 || along > end) continue;
      if (Math.abs(ox * uy - oy * ux) > widthFt / 2) continue;
      if (stopsSpells(map, x, y) || !lineOfEffect(map, caster, { x, y })) continue;
      out.add(y * map.width + x);
    }
  return out;
}

/**
 * Cells a spreading sphere reaches: everything in plain sight of the point
 * (as sphereCells), plus cells reached around corners within the radius,
 * walking open cells with steps of 1 ft straight and 1.5 ft diagonally.
 */
function spreadingCells(map: GridMap, p: Cell, radiusFt: number): Set<number> {
  const out = sphereCells(map, p, radiusFt);
  const w = map.width;
  /* Half-feet: 2 per straight step, 3 per diagonal step. Start from the point's own cell. */
  const limit = 2 * radiusFt;
  const best = new Map<number, number>();
  const queue: [number, number][] = [];
  if (!stopsSpells(map, p.x, p.y)) {
    best.set(p.y * w + p.x, 0);
    queue.push([0, p.y * w + p.x]);
  }
  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const [d, k] = queue.shift()!;
    if (d > (best.get(k) ?? Infinity)) continue;
    out.add(k);
    const x = k % w;
    const y = (k - x) / w;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (stopsSpells(map, nx, ny)) continue;
        if (dx && dy && (stopsSpells(map, x + dx, y) || stopsSpells(map, x, y + dy))) continue; /* no squeezing through a corner */
        const nd = d + (dx && dy ? 3 : 2);
        const nk = ny * w + nx;
        if (nd <= limit && nd < (best.get(nk) ?? Infinity)) {
          best.set(nk, nd);
          queue.push([nd, nk]);
        }
      }
  }
  return out;
}

/**
 * A cone from the caster's centre toward `toward`: a cell is inside if its
 * centre is ahead of the caster, no further off the axis than half its
 * distance along it (the 5e cone: as wide as it is far), and no further
 * along the axis than the cone's length beyond the edge of the caster's base.
 */
function coneCells(map: GridMap, caster: Cell, sizeFt: number, toward: Cell, lengthFt: number): Set<number> {
  const out = new Set<number>();
  const dx = toward.x - caster.x;
  const dy = toward.y - caster.y;
  const d2 = dx * dx + dy * dy;
  const reach = lengthFt + Math.ceil(sizeFt / 2);
  const max = 2 * lengthFt + sizeFt; /* doubled axis length */
  for (let y = Math.max(0, caster.y - reach); y <= Math.min(map.height - 1, caster.y + reach); y++)
    for (let x = Math.max(0, caster.x - reach); x <= Math.min(map.width - 1, caster.x + reach); x++) {
      const qx = 2 * (x - caster.x);
      const qy = 2 * (y - caster.y);
      const along = qx * dx + qy * dy; /* |q|·|D|·cos */
      if (along <= 0) continue;
      const across = Math.abs(qx * dy - qy * dx); /* |q|·|D|·sin */
      if (2 * across > along) continue;
      if (along * along > max * max * d2) continue;
      if (stopsSpells(map, x, y) || !lineOfEffect(map, caster, { x, y })) continue;
      out.add(y * map.width + x);
    }
  return out;
}

/** The creatures (ids, in board order) whose bases touch any of the cells. */
function creaturesIn(board: Board, cells: Set<number>, exclude: string | null): string[] {
  const w = board.map.width;
  return Object.values(board.creatures)
    .filter((c) => c.id !== exclude && !c.ethereal && coveredCells(c.pos, c.sizeFt).some((p) => cells.has(p.y * w + p.x)))
    .map((c) => c.id);
}

export interface AreaResult {
  cells: Set<number>;
  creatures: string[];
}

/**
 * Who an area spell catches. Validates the point or direction (RuleError).
 * Spheres are centred on `point` (in range, with a clear line from the
 * caster); cones start at the caster and leave the caster out.
 */
export function spellArea(board: Board, s: SpellDef, caster: Creature, point?: Cell | null, toward?: Cell | null): AreaResult {
  const t = s.target;
  const isPt = (p: unknown): p is Cell => !!p && Number.isInteger((p as Cell).x) && Number.isInteger((p as Cell).y);
  if (t.kind === 'point') {
    /* No one is caught as it is cast: this is what the zone will cover, for aiming. */
    const p = checkSpellPoint(board, s, caster, point);
    return { cells: sphereCells(board.map, p, zoneStep(s)?.radiusFt ?? 5), creatures: [] };
  }
  if (t.kind === 'sphere' || t.kind === 'square') {
    checkSpellPoint(board, s, caster, point);
    if (!isPt(point)) throw new RuleError('invalid', `${s.name} needs a point (x, y in feet)`);
    const cells =
      t.kind === 'square'
        ? squareCells(board.map, point, t.sizeFt)
        : t.spreads
          ? spreadingCells(board.map, point, t.radiusFt)
          : sphereCells(board.map, point, t.radiusFt);
    return { cells, creatures: creaturesIn(board, cells, null) };
  }
  if (t.kind === 'line') {
    if (!isPt(toward) || (toward.x === caster.pos.x && toward.y === caster.pos.y))
      throw new RuleError('invalid', `${s.name} needs a direction (a point to aim at)`);
    const cells = lineCells(board.map, caster.pos, caster.sizeFt, toward, t.lengthFt, t.widthFt);
    return { cells, creatures: creaturesIn(board, cells, caster.id) };
  }
  if (t.kind === 'cone') {
    if (!isPt(toward) || (toward.x === caster.pos.x && toward.y === caster.pos.y))
      throw new RuleError('invalid', `${s.name} needs a direction (a point to aim at)`);
    const cells = coneCells(board.map, caster.pos, caster.sizeFt, toward, t.lengthFt);
    return { cells, creatures: creaturesIn(board, cells, caster.id) };
  }
  if (t.kind === 'cube') {
    if (!isPt(toward) || (toward.x === caster.pos.x && toward.y === caster.pos.y))
      throw new RuleError('invalid', `${s.name} needs a direction (a point to aim at)`);
    const cells = cubeCells(board.map, caster.pos, caster.sizeFt, toward, t.sizeFt);
    return { cells, creatures: creaturesIn(board, cells, caster.id) };
  }
  throw new Error(`${s.id} has no area`);
}

/**
 * A cube from the caster, turned to face `toward` at any angle: its near
 * face lies against the caster's base, centred on the line from the
 * caster's centre to `toward`, and it reaches `side` feet out from there.
 * It covers each 1 ft cell whose centre falls inside it; cells behind walls
 * (no line of effect from the caster) are left out.
 */
function cubeCells(map: GridMap, caster: Cell, sizeFt: number, toward: Cell, side: number): Set<number> {
  const out = new Set<number>();
  const len = Math.hypot(toward.x - caster.x, toward.y - caster.y) || 1;
  const [ux, uy] = [(toward.x - caster.x) / len, (toward.y - caster.y) / len];
  const near = sizeFt / 2;
  /* Every cell it could reach lies within this distance of the caster's centre. */
  const reach = Math.ceil(Math.hypot(near + side, side / 2)) + 1;
  for (let y = Math.max(0, caster.y - reach); y <= Math.min(map.height - 1, caster.y + reach); y++)
    for (let x = Math.max(0, caster.x - reach); x <= Math.min(map.width - 1, caster.x + reach); x++) {
      const ox = x - caster.x;
      const oy = y - caster.y;
      const along = ox * ux + oy * uy;
      const across = -ox * uy + oy * ux;
      if (along < near || along > near + side || Math.abs(across) > side / 2) continue;
      if (stopsSpells(map, x, y) || !lineOfEffect(map, caster, { x, y })) continue;
      out.add(y * map.width + x);
    }
  return out;
}

/** Is the creature a legal target by range (from the caster's edge to the target's) and line of effect? */
export function checkSpellTarget(board: Board, s: SpellDef, caster: Creature, target: Creature): void {
  if (target.ethereal) throw new RuleError('invalid', `${target.name} is ethereal: nothing can target it`);
  const range = rangeOf(s);
  if (target.id !== caster.id && !withinFt(caster, target, Math.max(5, range)))
    throw new RuleError('out_of_range', `${target.name} is out of ${s.name}'s range (${s.rangeFt === 'touch' ? 'touch' : `${range} ft`})`);
  if (target.id !== caster.id) {
    const cells = coveredCells(target.pos, target.sizeFt);
    if (!cells.some((c) => lineOfEffect(board.map, caster.pos, c))) throw new RuleError('blocked', `something solid is between you and ${target.name}`);
  }
}
