/*
 * What each talent does, as data for one interpreter (combat.ts). A talent
 * missing here is shown on the sheet and settled with the GM. Those marked
 * `loose` are played more simply than their text says.
 */

import type { Ability, Condition } from '../types';
import type { TalentMods, TalentTag } from './types';

/** A number, or the talent's own stat. */
export type Amount = number | 'stat' | '-stat';

export interface Lasting {
  name: string;
  /**
   * How long: one that helps ends as the user's turn starts, so many turns
   * on; one that harms, as it ends. 'next': to the end of the holder's next turn.
   */
  rounds: number | 'next';
  mods: Omit<TalentMods, 'more' | 'less' | 'hurt'> & { more?: Amount; less?: Amount; hurt?: Amount };
  ac?: number;
  speed?: number | 'half' | 'none';
  /** No reactions. */
  dull?: boolean;
  condition?: Condition;
}

export interface Outcome {
  effects?: Lasting[];
  prone?: boolean;
  push?: number;
  pull?: number;
  swap?: boolean;
  /** The user steps after what it pushed. */
  follow?: boolean;
  /** Only on a Dazed target. */
  ifDazed?: boolean;
  /** All its Bleeding at once. */
  bleedOut?: boolean;
  doses?: number;
  /** Its concentration ends if the user wins a contest of the stat. */
  unravel?: boolean | 'more';
}

export type Need = 'still' | 'ran' | 'hidden' | 'missed' | 'hurt' | 'met' | 'avenge' | 'shield' | 'mail' | 'attacked' | 'beside';

export interface TalentUse {
  /** What it takes of the turn (default: the action). */
  cost?: 'action' | 'bonus' | 'none';
  /** Free talents that cost the turn's movement. */
  move?: boolean;
  needs?: Need[];
  /** melee, ranged, weapon: made with what is in hand; spell: its own dice, at range; blade: the weapon, with the talent's stat; body: its own dice, at arm's length. */
  attack?: 'melee' | 'ranged' | 'weapon' | 'spell' | 'blade' | 'body';
  dice?: string;
  rangeFt?: number;
  reachFt?: number;
  toHit?: number;
  step?: number;
  /** Steps only when: the target is Dazed, or an ally in formation is next to it. */
  stepIf?: { when: 'dazed' | 'formation' | 'swung'; step: number };
  armour?: number;
  only?: 'medium-heavy';
  tag?: TalentTag;
  level?: number;
  half?: boolean;
  /** The stat added to damage once below half hit points. */
  painful?: boolean;
  /** How many foes, each attacked or saving; `twice`: the same one may be both. */
  foes?: number;
  twice?: boolean;
  /** Feet the user may hop to reach a foe, provoking nothing (between two, or to the first with `leap`). */
  hop?: number;
  leap?: number;
  /** Foes caught: within so many feet of the user, of the one targeted, or in a line. */
  area?: { from: 'user' | 'target' | 'line'; ft: number };
  /** The foes after the first stand this near it. */
  near?: number;
  hit?: Outcome;
  save?: { by: Ability; fail: Outcome };
  /** On the user as it is used. */
  self?: Lasting[];
  /** Allies helped: this many, this near (feet); `all`: every one in it. */
  allies?: {
    count: number | 'all';
    ft: number;
    effects?: Lasting[];
    temp?: string;
    clear?: boolean;
    retry?: boolean;
    raise?: boolean;
    recover?: boolean;
    refresh?: boolean;
    self?: boolean;
  };
  /** Temporary hit points: dice, and the stat. */
  temp?: string;
  /** Ends Burning and Bleeding on the user (`any`: the worst one, whatever it is). */
  clear?: 'fire-blood' | 'any';
  retry?: number;
  sweat?: number;
  /** Spends one of its Recoveries. */
  recover?: boolean;
  bind?: 'check' | 'sure';
  /** Moves after it, provoking nothing: this many feet more (0: only what it has). `onHit`: only then. */
  extra?: number;
  extraOnHit?: boolean;
  dash?: boolean;
  hide?: 'cover' | 'anywhere';
  /** A drop is followed by another attack, with the stat more. */
  follow?: boolean;
  /** Held while the user concentrates. */
  hold?: { on: 'self' | 'ally'; effect: Lasting };
  loose?: boolean;
  linked?: Partial<TalentUse>;
}

const bad = (name: string, rounds: number | 'next', mods: Lasting['mods'], more: Partial<Lasting> = {}): Lasting => ({
  name,
  rounds,
  mods: { bad: true, ...mods },
  ...more,
});
const good = (name: string, rounds: number, mods: Lasting['mods'], more: Partial<Lasting> = {}): Lasting => ({ name, rounds, mods, ...more });

export const dazed = (r: number) => bad('Dazed', r, { condition: 'dazed', hitMe: 2 }, { dull: true });
export const bleeding = (r: number) => bad('Bleeding', r, { condition: 'bleeding' });
export const burning = (r: number) => bad('Burning', r, { condition: 'burning' });
export const chilled = (r: number) => bad('Chilled', r, { condition: 'chilled' }, { speed: -5 });
export const hexed = (r: number) => bad('Hexed', r, { condition: 'hexed', spell: -2 });
export const jolted = () => bad('Jolted', 'next', { condition: 'jolted' });
const halfSpeed = (r: number) => bad('Slowed', r, {}, { speed: 'half' });
const held = (r: number) => bad('Held', r, {}, { speed: 'none' });
const disarmed = () => bad('Disarmed', 1, { step: -4 });
const guarded = (name: string, r: number, once = false) => good(name, r, { less: 'stat', ...(once ? { once } : {}) });
const urged = (name: string) => good(name, 1, { more: 'stat', once: true });
const flying = { extra: 0 } as const;

export const TALENT_USES: Record<string, TalentUse | 'passive'> = {
  /* Swords */
  'swords/feint': { attack: 'melee', step: -1, save: { by: 'wis', fail: { effects: [dazed(1)] } } },
  'swords/lunge': { attack: 'melee', reachFt: 5, self: [good('Lunging', 1, { bad: true }, { ac: -1 })] },
  'swords/opening-cut': { attack: 'melee', save: { by: 'con', fail: { effects: [bleeding(2)] } } },
  'swords/deep-cut': { attack: 'melee', hit: { ifDazed: true, effects: [bleeding(1)] } },
  'swords/dancing-blade': { attack: 'melee', foes: 2, hop: 5 },
  'swords/parry': { attack: 'melee', self: [good('Parry', 1, { blow: { steps: 2, both: 3 }, once: true })] },
  'swords/riposte': { attack: 'melee', needs: ['missed'], step: 1, stepIf: { when: 'swung', step: 2 } },
  'swords/slip-away': { attack: 'melee', extra: 20 },
  'swords/disarm': { attack: 'melee', save: { by: 'str', fail: { effects: [disarmed()] } }, loose: true },
  'swords/beat-aside': { attack: 'melee', step: -1, hit: { effects: [bad('Beaten Aside', 1, { hitMe: 2, others: true, once: true })] } },
  'swords/turn-about': { attack: 'melee', save: { by: 'str', fail: { swap: true } } },
  'swords/answering-steel': 'passive',
  'swords/final-cut': { attack: 'melee', hit: { bleedOut: true } },
  /* Polearms */
  'polearms/drive-back': { attack: 'melee', step: -1, save: { by: 'str', fail: { push: 5 } } },
  'polearms/trip': { attack: 'melee', half: true, save: { by: 'str', fail: { prone: true } } },
  'polearms/receive-charge': { attack: 'melee', needs: ['still', 'met'], step: 2 },
  'polearms/sweep': { attack: 'melee', foes: 3, step: -2, loose: true },
  'polearms/pinning-thrust': { attack: 'melee', save: { by: 'str', fail: { effects: [held(2)] } } },
  'polearms/keep-away': { attack: 'melee', save: { by: 'str', fail: { effects: [bad('Kept Away', 1, { leash: 'apart' })] } } },
  'polearms/hedge-of-points': { attack: 'melee', step: -1, self: [good('Hedge of Points', 1, { hedge: true })] },
  'polearms/great-shove': { attack: 'melee', save: { by: 'str', fail: { push: 20 } } },
  'polearms/formation': 'passive',
  'polearms/press-as-one': { attack: 'melee', stepIf: { when: 'formation', step: 1 } },
  'polearms/close-ranks': { attack: 'melee', allies: { count: 'all', ft: 5, effects: [guarded('Close Ranks', 1)] } },
  'polearms/run-through': 'passive',
  'polearms/long-reach': { attack: 'melee', reachFt: 5, self: [good('Long Reach', 3, { reach: 5 })] },
  /* Heavy Weapons */
  'heavy/dent': { attack: 'melee', armour: -1, only: 'medium-heavy' },
  'heavy/wild-swing': { attack: 'melee', step: 1, self: [good('Wild Swing', 1, { bad: true }, { ac: -2 })] },
  'heavy/crack-plate': { attack: 'melee', armour: -3 },
  'heavy/crushing-blow': { attack: 'melee', armour: -2, only: 'medium-heavy' },
  'heavy/split-open': { attack: 'melee', hit: { effects: [bad('Split Open', 2, { armour: -2 })] } },
  'heavy/shoulder-in': { attack: 'melee', hit: { push: 5, follow: true } },
  'heavy/rattle': { attack: 'melee', step: -1, hit: { effects: [bad('Rattled', 1, { step: -2 })] } },
  'heavy/ring-the-bell': { attack: 'melee', save: { by: 'con', fail: { effects: [jolted()] } } },
  'heavy/break-guard': { attack: 'melee', save: { by: 'str', fail: { effects: [bad('Guard Broken', 2, { unshielded: true })] } } },
  'heavy/ground-slam': { area: { from: 'user', ft: 5 }, save: { by: 'str', fail: { prone: true } } },
  'heavy/ruin': 'passive',
  'heavy/follow-through': { attack: 'melee', follow: true },
  /* Ranged */
  'ranged/snap-shot': { attack: 'ranged', step: -1, self: [good('Snap Shot', 1, {}, { speed: 10 })] },
  'ranged/aim': { attack: 'ranged', move: true, toHit: 2 },
  'ranged/find-the-gap': { attack: 'ranged', armour: -2 },
  'ranged/perfect-shot': { attack: 'ranged', needs: ['still'], move: true, step: 1 },
  'ranged/volley': { attack: 'ranged', foes: 3, near: 10, step: -1 },
  'ranged/fall-back': { attack: 'ranged', extra: 10 },
  'ranged/covering-fire': { attack: 'ranged', step: -1, hit: { effects: [bad('Covered', 1, { toHit: -2 })] } },
  'ranged/point-blank': { attack: 'ranged', needs: ['beside'], save: { by: 'str', fail: { push: 10 } } },
  'ranged/leg-shot': { attack: 'ranged', save: { by: 'con', fail: { effects: [halfSpeed(2)] } } },
  'ranged/called-shot': { attack: 'ranged', half: true, save: { by: 'str', fail: { effects: [disarmed()] } }, loose: true },
  'ranged/mark-the-target': { foes: 1, rangeFt: 120, save: { by: 'wis', fail: { effects: [bad('Marked', 2, { hitMe: 2, others: true })] } } },
  'ranged/lone-target': 'passive',
  'ranged/quick-hands': { attack: 'ranged', foes: 2, twice: true, step: -2 },
  /* Grip */
  'grip/on-guard': { attack: 'melee', toHit: -2, self: [good('On Guard', 1, { armour: 1 })] },
  'grip/cover': { attack: 'melee', step: -1, allies: { count: 1, ft: 5, effects: [good('Covered', 1, {}, { ac: 1 })] } },
  'grip/shield-training': 'passive',
  'grip/shield-bash': { cost: 'bonus', attack: 'melee', dice: '1d4', needs: ['shield', 'attacked'], save: { by: 'str', fail: { prone: true } } },
  'grip/share-the-blow': {
    cost: 'bonus',
    allies: { count: 1, ft: 5, effects: [guarded('Share the Blow', 1)] },
    linked: { allies: { count: 'all', ft: 5, effects: [guarded('Share the Blow', 1)] } },
  },
  'grip/firm-grip': 'passive',
  'grip/shove-through': { attack: 'melee', step: -1, save: { by: 'str', fail: { push: 10 } } },
  'grip/full-weight': { attack: 'melee', step: 2, linked: { save: { by: 'str', fail: { prone: true } } } },
  'grip/light-hand': 'passive',
  'grip/tie-up': { attack: 'melee', step: -1, save: { by: 'str', fail: { effects: [bad('Tied Up', 1, { leash: 'stay' })] } } },
  'grip/disarm': {
    attack: 'melee',
    save: { by: 'str', fail: { effects: [disarmed()] } },
    linked: { save: { by: 'str', fail: { effects: [bad('Disarmed', 2, { step: -4 })] } } },
    loose: true,
  },
  'grip/master-stance': 'passive',
  'grip/change-grip': {
    attack: 'melee',
    self: [good('Change Grip', 3, { more: 1 }, { ac: 1 })],
    linked: { self: [good('Change Grip', 3, { more: 1, toHit: 1 }, { ac: 1 })] },
    loose: true,
  },
  /* Armour */
  'armour/brace': { attack: 'weapon', step: -1, self: [guarded('Braced', 1, true)] },
  'armour/broken-in': 'passive',
  'armour/iron-shell': { attack: 'weapon', self: [guarded('Iron Shell', 1)], linked: { self: [guarded('Iron Shell', 2)] } },
  'armour/iron-fist': { attack: 'body', dice: '1d10', needs: ['mail'] },
  'armour/shrug-off': { cost: 'bonus', clear: 'fire-blood', temp: '1d8', linked: { clear: 'any' } },
  'armour/rolling-step': {
    attack: 'melee',
    self: [good('Rolling Step', 3, { nimble: true })],
    linked: { self: [good('Rolling Step', 3, { nimble: true }, { speed: 5 })] },
  },
  'armour/dead-weight': { attack: 'weapon', step: -1, save: { by: 'str', fail: { effects: [halfSpeed(1)] } } },
  'armour/avalanche': {
    area: { from: 'line', ft: 30 },
    save: { by: 'str', fail: { prone: true } },
    linked: { attack: 'body', dice: '1d8' },
    loose: true,
  },
  'armour/loose-straps': { cost: 'none', self: [good('Loose Straps', 1, { ease: 3 })], linked: { self: [good('Loose Straps', 1, { ease: 6 })] } },
  'armour/rune-plates': { cost: 'bonus', hold: { on: 'self', effect: good('Rune Plates', 100, { spellStep: 1 }) } },
  'armour/spell-shell': {
    cost: 'none',
    self: [guarded('Spell Shell', 1)],
    linked: { allies: { count: 1, ft: 5, effects: [guarded('Spell Shell', 1)] } },
  },
  'armour/second-skin': 'passive',
  'armour/perfect-fit': {
    cost: 'bonus',
    self: [good('Perfect Fit', 3, { twice: true })],
    linked: { self: [good('Perfect Fit', 3, { twice: true, plus: 2 })] },
  },
  /* Endurance */
  'endurance/grit': { attack: 'weapon', step: -2, temp: '1d4' },
  'endurance/hearty': 'passive',
  'endurance/deep-breath': { cost: 'bonus', temp: '1d8', linked: { temp: '2d8' } },
  'endurance/ride-the-pain': { attack: 'weapon', painful: true },
  'endurance/refuse-to-fall': { cost: 'bonus', self: [good('Refuse to Fall', 1, { floor: true })], linked: { temp: '2d8' }, loose: true },
  'endurance/shake-free': { cost: 'bonus', retry: 1, linked: { retry: 2 } },
  'endurance/stand-fast': { attack: 'weapon', self: [good('Stand Fast', 1, { saves: 2 })] },
  'endurance/sweat-it-out': { attack: 'weapon', sweat: 2, linked: { hit: { doses: 2 } } },
  'endurance/bind-your-own': { bind: 'check', linked: { bind: 'sure' } },
  'endurance/wear-them-down': { attack: 'weapon', save: { by: 'con', fail: { effects: [bad('Worn Down', 1, { step: -1 })] } } },
  'endurance/burn-reserves': { cost: 'bonus', recover: true, linked: { allies: { count: 1, ft: 30, recover: true } } },
  'endurance/too-stubborn': 'passive',
  'endurance/comeback': { attack: 'weapon', needs: ['hurt'], temp: '2d8', linked: { allies: { count: 1, ft: 60, temp: '2d8' } } },
  /* Motion */
  'motion/sidestep': { attack: 'melee', step: 1, extra: 5, extraOnHit: true },
  'motion/sprint': { dash: true },
  'motion/running-strike': { attack: 'melee', needs: ['ran'], step: 3, linked: { save: { by: 'str', fail: { prone: true } } } },
  'motion/leaping-strike': { attack: 'melee', leap: 15, step: 2 },
  'motion/two-places': { attack: 'melee', foes: 2, hop: 20, linked: { tag: 'storm', level: 1 } },
  'motion/evasive': 'passive',
  'motion/weave': { attack: 'melee', toHit: -2, self: [good('Weaving', 1, { hitMe: -2 })] },
  'motion/tumble': { attack: 'melee', ...flying, linked: { save: { by: 'dex', fail: { effects: [dazed(1)] } } }, loose: true },
  'motion/drag-along': { attack: 'melee', step: 1, extra: 10, extraOnHit: true, loose: true },
  'motion/carry-along': { attack: 'melee', extra: 30, loose: true },
  'motion/never-still': 'passive',
  'motion/second-gear': {
    attack: 'melee',
    self: [good('Second Gear', 3, {}, { speed: 10 })],
    linked: { self: [good('Second Gear', 3, {}, { speed: 20 })] },
  },
  /* Shadow */
  'shadow/low-blow': { attack: 'weapon', stepIf: { when: 'dazed', step: 1 } },
  'shadow/hit-and-hide': { attack: 'weapon', half: true, hide: 'cover' },
  'shadow/from-behind': { attack: 'weapon', needs: ['hidden'], armour: -2, linked: { armour: -3 } },
  'shadow/killing-stroke': { attack: 'weapon', needs: ['hidden'], step: 2 },
  'shadow/coated-blade': { attack: 'weapon', tag: 'venom', level: 1, linked: { level: 3 } },
  'shadow/smoke': {
    area: { from: 'target', ft: 5 },
    rangeFt: 30,
    save: { by: 'dex', fail: { effects: [bad('In Smoke', 2, { short: true })] } },
    linked: { area: { from: 'target', ft: 10 }, save: { by: 'dex', fail: { effects: [bad('In Smoke', 3, { short: true })] } } },
    loose: true,
  },
  'shadow/duck-down': { attack: 'weapon', step: -1, hide: 'anywhere' },
  'shadow/decoy': { cost: 'bonus', self: [good('Decoy', 1, { decoy: 1 })], linked: { self: [good('Decoy', 2, { decoy: 1 })] } },
  'shadow/sand-in-the-eyes': { foes: 1, rangeFt: 10, save: { by: 'dex', fail: { effects: [bad('Sand in the Eyes', 1, { short: true })] } } },
  'shadow/unseen': 'passive',
  'shadow/gone': { hide: 'anywhere', dash: true, extra: 0, loose: true },
  /* Command */
  'command/point-out': { foes: 1, rangeFt: 60, save: { by: 'wis', fail: { effects: [bad('Pointed Out', 1, { hitMe: 2, others: true })] } } },
  'command/steady-word': { cost: 'none', move: true, allies: { count: 1, ft: 60, effects: [good('Steady', 1, { saves: 2, once: true })] } },
  'command/set-them-up': {
    attack: 'weapon',
    hit: { effects: [bad('Set Up', 1, { hurt: 'stat', others: true, once: true })] },
    linked: { hit: { effects: [bad('Set Up', 1, { hurt: 'stat', hitMe: 2, others: true, once: true })] } },
  },
  'command/your-moment': { allies: { count: 1, ft: 60, effects: [urged('Your Moment')] } },
  'command/all-together': { allies: { count: 'all', ft: 60, effects: [urged('All Together')] }, loose: true },
  'command/take-heart': { allies: { count: 'all', ft: 15, temp: '1d4', self: true }, linked: { allies: { count: 'all', ft: 15, temp: '1d10', self: true } } },
  'command/close-up': { cost: 'bonus', hold: { on: 'self', effect: good('Close Up', 100, { aura: { ft: 10, hitMe: -1 } }) } },
  'command/on-your-feet': { allies: { count: 2, ft: 60, retry: true }, linked: { allies: { count: 2, ft: 60, retry: true, temp: '1d8' } } },
  'command/double-time': {
    allies: { count: 1, ft: 60, effects: [good('Double Time', 1, { more: 'stat', once: true }, { speed: 10 })] },
    linked: { allies: { count: 2, ft: 60, effects: [good('Double Time', 1, { more: 'stat', once: true }, { speed: 10 })] } },
  },
  'command/give-ground': { foes: 1, rangeFt: 60, save: { by: 'wis', fail: { push: 10 } }, loose: true },
  'command/presence': 'passive',
  'command/finest-hour': { allies: { count: 2, ft: 60, temp: '1d8', refresh: true } },
  /* Artifice */
  'artifice/pocket-bow': { attack: 'spell', dice: '1d6' },
  'artifice/fire-pot': { area: { from: 'target', ft: 5 }, rangeFt: 60, save: { by: 'dex', fail: { effects: [burning(1)] } } },
  'artifice/spilled-pitch': { area: { from: 'target', ft: 5 }, rangeFt: 30, save: { by: 'dex', fail: { effects: [held(1)] } }, loose: true },
  'artifice/grapple-line': { foes: 1, rangeFt: 30, save: { by: 'str', fail: { pull: 10 } }, loose: true },
  'artifice/turret': { attack: 'spell', dice: '1d10', loose: true },
  'artifice/storm-jar': { attack: 'spell', dice: '1d8', area: { from: 'target', ft: 5 }, tag: 'storm', level: 1, linked: { level: 2 } },
  /* Mending */
  'mending/glimmer': { attack: 'spell', dice: '1d6' },
  'mending/staunch': { allies: { count: 1, ft: 5, temp: '1d4', clear: true } },
  'mending/blessed-weapon': { attack: 'blade', tag: 'radiant', level: 1, linked: { level: 2 } },
  'mending/sunlance': { attack: 'spell', dice: '1d10', tag: 'radiant', level: 1 },
  'mending/burning-dawn': {
    attack: 'spell',
    dice: '1d8',
    area: { from: 'target', ft: 10 },
    tag: 'radiant',
    level: 1,
    linked: { level: 2, hit: { effects: [burning(1)] } },
  },
  'mending/sheltering-hands': {
    allies: { count: 1, ft: 30, temp: '1d8' },
    linked: { allies: { count: 1, ft: 30, temp: '2d8', effects: [good('Sheltered', 1, { armour: 1 })] } },
  },
  'mending/guiding-light': { allies: { count: 1, ft: 60, effects: [urged('Guiding Light')] } },
  'mending/not-today': { allies: { count: 1, ft: 30, temp: '1d4', raise: true }, linked: { allies: { count: 1, ft: 30, temp: '2d8', raise: true } } },
  'mending/nerve-touch': { foes: 1, rangeFt: 5, save: { by: 'con', fail: { effects: [bad('Numbed', 1, { more: '-stat' })] } } },
  'mending/steady-hands': 'passive',
  'mending/small-miracle': { allies: { count: 1, ft: 30, recover: true }, linked: { allies: { count: 2, ft: 30, recover: true, clear: true } } },
  /* Warding */
  'warding/force-bolt': { attack: 'spell', dice: '1d6' },
  'warding/raised-hand': { self: [guarded('Raised Hand', 1)] },
  'warding/heavy-mark': { foes: 1, rangeFt: 60, save: { by: 'str', fail: { effects: [halfSpeed(1), dazed(1)] } } },
  'warding/rebuke': { attack: 'spell', dice: '1d12', needs: ['avenge'], linked: { step: 2 } },
  'warding/woven-air': {
    cost: 'bonus',
    self: [good('Woven Air', 3, { air: '1d6' })],
    linked: { self: [good('Woven Air', 3, { air: '1d8' }, { speed: 5 })] },
  },
  'warding/force-edge': { cost: 'bonus', hold: { on: 'self', effect: good('Force Edge', 100, { edge: true }) } },
  'warding/dull-the-magic': {
    foes: 1,
    rangeFt: 60,
    save: { by: 'wis', fail: { effects: [hexed(2)] } },
    linked: { area: { from: 'target', ft: 5 } },
  },
  'warding/binding-word': { attack: 'spell', dice: '1d8', save: { by: 'wis', fail: { effects: [hexed(1)] } } },
  'warding/unravel': { foes: 1, rangeFt: 60, hit: { unravel: true }, linked: { hit: { unravel: 'more' } } },
  'warding/lasting-wards': 'passive',
  'warding/sanctum': {
    allies: { count: 'all', ft: 10, self: true, effects: [guarded('Sanctum', 1)] },
    linked: { allies: { count: 'all', ft: 10, self: true, effects: [good('Sanctum', 2, { less: 'stat', saves: 2 })] } },
  },
  /* Elements */
  'elements/spark': { attack: 'spell', dice: '1d6' },
  'elements/firebrand': { attack: 'blade', tag: 'fire', level: 1, linked: { level: 2 } },
  'elements/fire-lance': { attack: 'spell', dice: '1d10', tag: 'fire', level: 1 },
  'elements/thunderclap': {
    attack: 'spell',
    dice: '1d8',
    area: { from: 'user', ft: 5 },
    tag: 'storm',
    level: 1,
    linked: { area: { from: 'user', ft: 10 }, level: 2 },
  },
  'elements/frost-armour': {
    cost: 'bonus',
    self: [good('Frost Armour', 2, { armour: 1 })],
    area: { from: 'user', ft: 5 },
    save: { by: 'con', fail: { effects: [chilled(1)] } },
    linked: { self: [good('Frost Armour', 2, { armour: 2 })] },
  },
  'elements/icy-strikes': { cost: 'bonus', hold: { on: 'ally', effect: good('Icy Strikes', 100, { tag: 'cold', level: 1 }) } },
  'elements/gust': { area: { from: 'line', ft: 30 }, save: { by: 'str', fail: { push: 5 } }, linked: { save: { by: 'str', fail: { push: 10 } } } },
  'elements/headwind': { foes: 1, rangeFt: 60, save: { by: 'str', fail: { effects: [bad('Headwind', 1, { leash: 'anyone' })] } } },
  'elements/ride-the-wind': { attack: 'spell', dice: '1d6', extra: 10, loose: true },
  'elements/chain-reaction': 'passive',
  'elements/eye-of-the-storm': {
    cost: 'bonus',
    self: [good('Eye of the Storm', 3, { eye: 1 })],
    linked: { self: [good('Eye of the Storm', 3, { eye: 1, eyeDice: '1d10' })] },
  },
  /* Veiling */
  'veiling/needle-thought': { attack: 'spell', dice: '1d6' },
  'veiling/terrible-blade': {
    attack: 'blade',
    save: { by: 'wis', fail: { effects: [bad('Afraid', 1, { leash: 'closer' })] } },
    linked: { save: { by: 'wis', fail: { effects: [bad('Afraid', 3, { leash: 'closer' })] } } },
  },
  'veiling/nightmare': { attack: 'spell', dice: '1d10', armour: -1 },
  'veiling/panic': { foes: 1, rangeFt: 60, save: { by: 'wis', fail: { push: 30 } }, linked: { area: { from: 'target', ft: 10 } }, loose: true },
  'veiling/shimmer': {
    cost: 'bonus',
    self: [good('Shimmer', 1, { hitMe: -2 })],
    linked: { allies: { count: 'all', ft: 5, effects: [good('Shimmer', 1, { hitMe: -2 })] } },
    loose: true,
  },
  'veiling/phantom-twin': { foes: 1, rangeFt: 30, save: { by: 'wis', fail: { effects: [dazed(1)] } }, loose: true },
  'veiling/vanish': { cost: 'bonus', self: [good('Unseen', 2, { more: 'stat', once: true }, { condition: 'invisible' })], loose: true },
  'veiling/cloud-the-eyes': { foes: 1, rangeFt: 60, save: { by: 'wis', fail: { effects: [bad('Clouded Eyes', 1, { toHit: -2 })] } } },
  'veiling/turncoat': { foes: 1, rangeFt: 60, save: { by: 'wis', fail: { effects: [bad('Turned', 1, { wasted: true, once: true })] } }, loose: true },
  'veiling/lingering-doubt': 'passive',
  /* Calling */
  'calling/small-spirit': { attack: 'spell', dice: '1d6', rangeFt: 30, loose: true },
  'calling/hunt-together': { attack: 'spell', dice: '1d10', rangeFt: 30, foes: 2, twice: true, step: -2, linked: { step: 0 }, loose: true },
  'calling/great-beast': { attack: 'spell', dice: '1d10', rangeFt: 30, loose: true },
  'calling/stampede': {
    attack: 'spell',
    dice: '1d8',
    area: { from: 'line', ft: 20 },
    linked: { area: { from: 'line', ft: 40 }, save: { by: 'str', fail: { prone: true } } },
  },
  'calling/watchful-spirit': {
    cost: 'bonus',
    allies: { count: 1, ft: 60, effects: [guarded('Watchful Spirit', 1, true)] },
    linked: { allies: { count: 1, ft: 60, effects: [guarded('Watchful Spirit', 1)] } },
  },
  'calling/spirit-claws': { cost: 'bonus', hold: { on: 'ally', effect: good('Spirit Claws', 100, { step: 1 }) } },
  'calling/shared-hurt': { cost: 'bonus', self: [guarded('Shared Hurt', 1)], linked: { self: [guarded('Shared Hurt', 3)] } },
  'calling/snatch': { foes: 1, rangeFt: 60, save: { by: 'str', fail: { pull: 10 } }, loose: true },
};

/** A talent's use with its link met, or without. */
export function useOf(id: string, linked: boolean): TalentUse | null {
  const u = TALENT_USES[id];
  if (!u || u === 'passive') return null;
  return linked && u.linked ? { ...u, ...u.linked } : u;
}
