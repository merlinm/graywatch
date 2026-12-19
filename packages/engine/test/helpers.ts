import {
  boardOf,
  creatureOf,
  decideScene,
  emptyCharacter,
  emptyScene,
  freshDeath,
  mapFromRows,
  scriptedRng,
  weapon,
  weaponAttack,
  type Actor,
  type Attack,
  type CharacterSheet,
  type CharacterState,
  type Condition,
  type MonsterInit,
  type Routed,
  type SceneDecideContext,
  type SceneIntent,
  type SceneSettings,
  type Side,
  type Spellcasting,
  type World,
} from '../src';

export const GM: Actor = { userId: 'gm', role: 'gm' };
export const player = (id: string): Actor => ({ userId: `u-${id}`, role: 'player' });

export const ROOM = ['##########', '#........#', '#..,,....#', '#..##....#', '#........#', '##########'];

/** The centre of 5 ft square (x, y), in feet: tests lay things out on a 5 ft grid. */
export const sq = (x: number, y: number) => ({ x: x * 5 + 2, y: y * 5 + 2 });

export interface HeroOptions {
  hp?: number;
  maxHp?: number;
  ac?: number;
  conditions?: Condition[];
  attacks?: Attack[];
  campaign?: CharacterState['campaign'];
  sceneId?: string | null;
  reactionOrders?: CharacterState['reactionOrders'];
  spellcasting?: Spellcasting | null;
  slotsUsed?: number[];
  /** Sheet fields to override: traits, immunities and the like. */
  sheet?: Partial<CharacterSheet>;
}

/** A 3rd-level cleric's casting, Wis 16: DC 13, +5. Bless, Cure Wounds, Sacred Flame, Hold Person. */
export const CLERIC: Spellcasting = {
  ability: 'wis',
  saveDc: 13,
  attackBonus: 5,
  casterLevel: 3,
  spells: ['srd51:spell:sacred-flame', 'srd51:spell:bless', 'srd51:spell:cure-wounds', 'srd51:spell:hold-person'],
  slots: [0, 4, 2, 0, 0, 0, 0, 0, 0, 0],
};

/** A 5th-level wizard's casting, Int 16: DC 13, +5. */
export const WIZARD: Spellcasting = {
  ability: 'int',
  saveDc: 13,
  attackBonus: 5,
  casterLevel: 5,
  spells: ['srd51:spell:fire-bolt', 'srd51:spell:magic-missile', 'srd51:spell:burning-hands', 'srd51:spell:sleep', 'srd51:spell:fireball'],
  slots: [0, 4, 3, 2, 0, 0, 0, 0, 0, 0],
};

/**
 * A finished character owned by `u-<id>`: Str 16, Dex 12, Con 14, AC 16,
 * 20 HP, speed 30, initiative +1, saves Str/Con.
 * Longsword: +5 to hit, 1d8+3 slashing. Shortbow: +3, 1d6+1.
 */
export function hero(id: string, o: HeroOptions = {}): CharacterState {
  const abilities = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
  const attacks = (
    o.attacks ?? [
      weaponAttack(weapon('longsword')!, { abilities, profBonus: 2, proficient: true }),
      weaponAttack(weapon('shortbow')!, { abilities, profBonus: 2, proficient: true }),
    ]
  ).map((a) => ({ source: 'test', ...a }));
  const maxHp = o.maxHp ?? 20;
  const sheet: CharacterSheet = {
    name: id,
    level: 1,
    race: null,
    subrace: null,
    classId: 'srd51:class:fighter',
    background: null,
    backgroundName: null,
    size: 'medium',
    speedFt: 30,
    darkvisionFt: 0,
    abilities,
    mods: { str: 3, dex: 1, con: 2, int: 0, wis: 0, cha: 0 },
    profBonus: 2,
    saveProfs: ['str', 'con'],
    saves: { str: 5, dex: 1, con: 4, int: 0, wis: 0, cha: 0 },
    skills: {},
    passivePerception: 10,
    initiative: 1,
    hitDie: 10,
    maxHp,
    ac: { value: o.ac ?? 16, breakdown: 'test' },
    armorWorn: null,
    shield: false,
    languages: [],
    tools: [],
    toolExpertise: [],
    armorProf: [],
    weaponProf: [],
    resist: [],
    cantrips: [],
    spellcasting: o.spellcasting ?? null,
    attacks,
    features: [],
    items: [],
    ...o.sheet,
  };
  return {
    ...emptyCharacter(id),
    ownerId: `u-${id}`,
    status: 'active',
    sheet,
    campaign: o.campaign ?? null,
    levels: [{ classId: 'srd51:class:fighter', hp: maxHp, hpMethod: 'max' }],
    live: {
      hp: o.hp ?? maxHp,
      tempHp: 0,
      conditions: o.conditions ?? [],
      death: freshDeath(),
      slotsUsed: o.slotsUsed ?? Array(10).fill(0),
      effects: [],
      concentration: null,
      hitDice: 1,
    },
    sceneId: o.sceneId ?? null,
    reactionOrders: o.reactionOrders ?? {},
    version: 3,
  };
}

/** Drives a scene through decideScene() with forced dice, keeping every routed event. */
export class Table {
  w: World;
  log: Routed[] = [];
  /** Characters as they were loaded, for replay checks. */
  initial: Record<string, CharacterState> = {};
  now = 1_000_000;

  /** `rows` is laid out in 5 ft squares (each character becomes 5 × 5 one-foot cells). */
  constructor(opts: { rows?: string[]; campaignId?: string | null; settings?: Partial<SceneSettings>; fog?: boolean } = {}) {
    const map = mapFromRows(opts.rows ?? ROOM, { scale: 5, id: 'map-1' });
    this.w = { scene: emptyScene('sc-1'), characters: {}, map };
    this.do({ type: 'scene.create', name: 'Test', mapId: map.id }, [], GM, {
      create: { campaignId: opts.campaignId ?? null, ...(opts.settings ? { settings: opts.settings } : {}), ...(opts.fog ? { fog: true } : {}) },
    });
  }

  do(intent: SceneIntent, rolls: number[] = [], actor: Actor = GM, extra: Partial<SceneDecideContext> = {}): Routed[] {
    const rng = scriptedRng(rolls);
    const r = decideScene(this.w, intent, { actor, rng, now: this.now, ...extra });
    if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
    if (rng.remaining()) throw new Error(`${rng.remaining()} scripted rolls unused`);
    this.w = r.world;
    this.log.push(...r.events);
    return r.events;
  }

  /** Expects the intent to be refused; returns the error code. The world is unchanged. */
  refuse(intent: SceneIntent, actor: Actor = GM, rolls: number[] = []): string {
    const r = decideScene(this.w, intent, { actor, rng: scriptedRng(rolls), now: this.now });
    if (r.ok) throw new Error(`expected refusal, got ${r.events.map((e) => e.event.type).join(', ')}`);
    return r.error.code;
  }

  /** Loads a character (as the server would) and places it at the centre of square (x, y). */
  hero(id: string, x: number, y: number, o: HeroOptions = {}, place: { joinCombat?: boolean; side?: Side } = {}) {
    const ch = hero(id, o);
    this.initial[id] = structuredClone(ch);
    this.w.characters[id] = ch;
    return this.do({ type: 'token.place', characterId: id, pos: sq(x, y), ...place });
  }

  monster(init: MonsterInit, x: number, y: number, place: { side?: Side; hidden?: boolean; joinCombat?: boolean } = {}, rolls: number[] = []) {
    return this.do({ type: 'token.place', monster: init, pos: sq(x, y), ...place }, rolls);
  }

  /** Starts combat with initiative forced: pass d20 results in placement order. */
  start(d20s: number[], surprised?: string[]) {
    const rolls = d20s.flatMap((d, i) => [d, 1000 - i]);
    return this.do({ type: 'combat.start', ...(surprised ? { surprised } : {}) }, rolls);
  }

  c(id: string) {
    return creatureOf(this.w, id)!;
  }

  get board() {
    return boardOf(this.w);
  }

  get current() {
    const cb = this.w.scene.combat;
    return cb ? cb.order[cb.turnIndex] : undefined;
  }

  /** Event types, without the undo checkpoint every undoable action ends with. */
  types(events: Routed[]) {
    return events.map((e) => e.event.type).filter((t) => t !== 'action.checkpoint');
  }
}

/** The first event of a type, typed. */
export function ev<T extends Routed['event']['type']>(events: Routed[], type: T) {
  return events.find((e) => e.event.type === type)?.event as Extract<Routed['event'], { type: T }>;
}
