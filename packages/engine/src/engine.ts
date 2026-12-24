import * as talents from './talents/combat';
import { rulesetName } from './charstream';
import { deepEqual } from './equal';
import {
  d20Count,
  d20Expr,
  DiceError,
  favoured,
  hindered,
  isRollMode,
  keptD20,
  keptRolls,
  modeName,
  parseDice,
  rollD20,
  resolveMode,
  rollDice,
  rerollWorst,
  type D20Roll,
  type RollMode,
} from './dice';
import { AREA_EVERY_FT, areaEffect, averageOf, crossed, inArea } from './areas';
import { SRD_CONTENT, attackNotes, type FeatureData } from './character';
import {
  checkPath,
  feetInside,
  footCells,
  groundCells,
  SLIP_DC,
  coveredCells,
  doorOpen,
  doorsOf,
  effectiveSpeed,
  findPath,
  fits,
  lineOfEffect,
  heightGrid,
  isAlive,
  isHostile,
  distanceFt,
  charmedBy,
  isIncapacitated,
  movementBudget,
  PACE_STEPS,
  occupantsAt,
  pushTo,
  validateMap,
  withinFt,
  canReact,
  terrainAt,
  SIZE_FT,
  walkCosts,
} from './grid';
import type { Rng } from './rng';
import { abilityMod, adjustDamage, attackContext, saveContext } from './rules';
import {
  cantripTier,
  defaultSlot,
  checkSpellTarget,
  checkSpellPoint,
  isHostileSpell,
  aimsAtPoint,
  aimsToward,
  isArea,
  rangeOf,
  scaleDice,
  spell,
  spellArea,
  spellEntry,
  actionUseKey,
  actionUses,
  targetCount,
  type DamageSpec,
  type EffectSpec,
  type SpellDef,
  type SpellStep,
} from './spells';
import {
  monster as monsterDef,
  monsterInit,
  weapon,
  weaponEffect,
  weaponEffectKey,
  weaponEffectsOf,
  wildShapeBeasts,
  type MonsterDef,
  type WeaponEffectDef,
} from './content';
import { MONSTER_ART } from './tokenArt';
import { applyRouted, boardOf, characterStats, creatureOf, numbered, type Routed, type World } from './scene';
import {
  type ArmourRoll,
  campaignRollsOf,
  rollChoices,
  rollBy,
  rollPrefsOf,
  ownDice,
  type RollKind,
  ABILITIES,
  CONDITIONS,
  DAMAGE_TYPES,
  SONGS,
  LIGHTS,
  MAX_OBJECTS,
  LABEL_LIMITS,
  IMAGE_LIMITS,
  TILE_FT,
  PROP_ART,
  type LabelSize,
  type MapLabel,
  type MapImage,
  INCAPACITATING,
  RuleError,
  type Ability,
  type Actor,
  type AreaEffect,
  type Attack,
  type BonusDie,
  type Board,
  type Cell,
  type GridMap,
  type CombatFields,
  type Condition,
  type ConditionalDamage,
  type Creature,
  type CreatureEffect,
  type Technique,
  TECHNIQUES,
  type EffectMods,
  type MonsterInit,
  type Song,
  type CreatureRef,
  type DamagePart,
  type DamageRecord,
  type DamageType,
  type Sigil,
  SIGILS,
  SCREEN_FX,
  SHOTS,
  type Shot,
  SIGIL_ELEMENT,
  SIGIL_NAME,
  ASPECT_NAMES,
  type SaveThreat,
  type Encounter,
  type GmSetFields,
  type InitiativeRoll,
  type InitiativeWait,
  type AttackWait,
  type HitCarry,
  type CastWait,
  type LiveEvent,
  type Bond,
  type Monster,
  type PetRecord,
  type MonsterFields,
  type PendingReaction,
  type ReactionAnswer,
  type RolledDamage,
  type SaveOutcome,
  type SavePrompt,
  type SceneEvent,
  type SceneIntent,
  type ScenePatch,
  type SceneSettings,
  type StandingOrder,
  type ReactionKind,
  type TokenFields,
  type UndoEntry,
  type Vitals,
  type Side,
  MAX_SHAPES,
  SHAPE_COLORS,
  type SpellZone,
  MASKS,
  type Mask,
  VERSES,
  type Verse,
  DANCES,
  METAMAGIC,
  METAMAGIC_NAMES,
  type Metamagic,
  type Dance,
  type ScaleBase,
  type Spellcasting,
  SHIFT_FORMS,
  type ShiftForm,
  type WizardSchool,
  SUBSTANCES,
  SUBSTANCE_NAMES,
  type EarnedBy,
} from './types';
import { fogBits, fogLayout, fogPatch, revealSeen } from './fog';
import { adoptedPieces, newImageAt, tokenAt, tokenSide } from './pieces';
import { checkCarry, isShape, rideTo, ridersOf } from './carry';
import { lightCells, partyEyes, partySight } from './sight';
import { freshDeath, freshSlots, pickVitals } from './vitals';

/* ================================================================== */
/* decide: validate an intent against the rules and produce events.   */
/* Events go to the stream that owns what they change: the scene, or  */
/* a character standing in it.                                        */
/* ================================================================== */

export interface SceneDecideContext {
  actor: Actor;
  rng: Rng;
  /** Epoch ms, for reaction deadlines. The server passes the clock; recorded in events, so replay never reads it. */
  now?: number;
  /** For scene.create: set by the server from the campaign, never by the client. */
  create?: {
    campaignId: string | null;
    settings?: Partial<SceneSettings>;
    clock?: number;
    /** The campaign's ruleset; missing: 5e. */
    ruleset?: 'talents';
    /** Start with fog of war on (the server's scenes do). */ fog?: boolean;
  };
}

export type SceneDecideResult = { ok: true; events: Routed[]; world: World } | { ok: false; error: { code: RuleError['code']; message: string } };

interface Ctx extends SceneDecideContext {
  now: number;
  w: World;
  emit(r: Routed): void;
  /** A player's own spell damage dice, typed in: spell damage rolls take them in turn. */
  spellDice?: Rng;
  /** A spell cast from a Mirrorsoul's reflection: its caster's spell attacks are measured from there. */
  castFrom?: { id: string; pos: Cell };
  /** A creature being taken off the scene: what it called up goes quietly (no reflection bursts). */
  leaving?: string;
  /** Thousand Fangs: the monk striking out, whose unarmed hits carry venom for free. */
  fangs?: string;
}

/** The kinds of creature Primeval Awareness senses. */
const PRIMEVAL_TYPES = ['aberration', 'celestial', 'dragon', 'elemental', 'fey', 'fiend', 'undead'];

/** Actions the GM can take back (within the current turn). */
/** What the rules engine plays for the table, refused while the GM has it off. */
const ENGINE_ONLY = new Set<SceneIntent['type']>([
  'talent.use',
  'guard.set',
  'help',
  'action.surge',
  'fast.hands',
  'second.wind',
  'brace',
  'whirlwind',
  'timeflux',
  'dryad.summon',
  'dryad.sing',
  'mark.move',
  'inspire',
  'font',
  'siphon',
  'glass.step',
  'shadows.merge',
  'camouflage',
  'school',
  'offering.give',
  'nova',
  'chain.bind',
  'forsworn.strength',
  'rage',
  'rage.end',
  'reckless',
  'frenzy.strike',
  'intimidate',
  'storm.ride',
  'storm.bolt',
  'shield.bash',
  'sigil.kindle',
  'shaft.nock',
  'shaft.storm',
  'waymark.link',
  'pin.pull',
  'earth.shake',
  'riptide',
  'storm.surge',
  'hearthfire',
  'wrong.turn',
  'crossing',
  'stonefall',
  'aspect',
  'giant.kill',
  'horde.break',
  'hunt.volley',
  'bring.ready',
  'mistwalk',
  'guard.stance',
  'swarm.call',
  'sun.flare',
  'stun.ready',
  'stillness',
  'wholeness',
  'bell.toll',
  'bell.great',
  'primeval.awareness',
  'wild.shape',
  'venom.ready',
  'fangs',
  'lantern',
  'lantern.flare',
  'lay.hands',
  'divine.sense',
  'sacred.weapon',
  'preserve.life',
  'defend.shift',
  'turn.unholy',
  'familiar.strike',
  'mask.don',
  'verse.sing',
  'dance',
  'spell.repeat',
  'summon.act',
  'reaction.respond',
  'time.advance',
]);

const UNDOABLE = new Set<SceneIntent['type']>([
  'move',
  'moves',
  'stand',
  'action',
  'help',
  'attack',
  'talent.use',
  'reaction.respond',
  'reaction.expire',
  'heal',
  'cast',
  'save.roll',
  'save.expire',
  'effect.end',
  'effect.add',
  'condition.remove',
  'mark.move',
  'inspire',
  'font',
  'siphon',
  'glass.step',
  'shadows.merge',
  'camouflage',
  'school',
  'offering.give',
  'nova',
  'chain.bind',
  'forsworn.strength',
  'rage',
  'rage.end',
  'reckless',
  'frenzy.strike',
  'intimidate',
  'storm.ride',
  'storm.bolt',
  'shield.bash',
  'sigil.kindle',
  'shaft.nock',
  'shaft.storm',
  'waymark.link',
  'pin.pull',
  'earth.shake',
  'riptide',
  'storm.surge',
  'hearthfire',
  'wrong.turn',
  'crossing',
  'stonefall',
  'aspect',
  'giant.kill',
  'horde.break',
  'hunt.volley',
  'bring.ready',
  'mistwalk',
  'guard.stance',
  'substance.use',
  'vanish',
  'swarm.call',
  'sun.flare',
  'smite.ready',
  'stealth.set',
  'guard.set',
  'stun.ready',
  'stillness',
  'wholeness',
  'bell.toll',
  'bell.great',
  'primeval.awareness',
  'wild.shape',
  'venom.ready',
  'fangs',
  'lantern',
  'lantern.flare',
  'lay.hands',
  'divine.sense',
  'sacred.weapon',
  'preserve.life',
  'defend.shift',
  'turn.unholy',
  'pet.call',
  'pet.dismiss',
  'familiar.strike',
  'mask.don',
  'verse.sing',
  'dance',
  'spell.repeat',
  'summon.act',
]);

/* Nobody acts while a fight waits for initiative. */
const WAIT_FOR_INITIATIVE = new Set<SceneIntent['type']>([...UNDOABLE, 'combat.start', 'combat.join', 'combat.leave', 'combat.end', 'time.advance']);
/* Nor while a player rolls their own spell's damage. */
const WAIT_FOR_CAST = new Set<SceneIntent['type']>([...UNDOABLE, 'turn.end', 'gm.turn', 'combat.join', 'combat.leave', 'time.advance']);
/* Nor while a player rolls their own attack's dice (the GM may still end the fight). */
const WAIT_FOR_ATTACK = new Set<SceneIntent['type']>([...UNDOABLE, 'turn.end', 'gm.turn', 'combat.join', 'combat.leave', 'time.advance']);
/* Nor while a dying character's player rolls a death save (the GM may still end the fight). */
const WAIT_FOR_DEATH_SAVE = new Set<SceneIntent['type']>([...UNDOABLE, 'turn.end', 'gm.turn', 'combat.join', 'combat.leave', 'time.advance']);

export function decideScene(world: World, intent: SceneIntent, ctx: SceneDecideContext): SceneDecideResult {
  const w = structuredClone(world);
  const events: Routed[] = [];
  const c: Ctx = {
    ...ctx,
    now: ctx.now ?? 0,
    w,
    emit(r) {
      events.push(r);
      applyRouted(w, r);
    },
  };
  try {
    const handler = HANDLERS[intent?.type as SceneIntent['type']] as ((c: Ctx, i: SceneIntent) => void) | undefined;
    if (!handler) fail('invalid', `unknown intent "${String(intent?.type)}"`);
    if (intent.type !== 'scene.create') {
      if (w.scene.status !== 'open') fail('wrong_status', 'the scene has not been set up');
      if (w.map?.id !== w.scene.map.id) throw new Error(`map ${w.scene.map.id} is not loaded`);
    }
    if (!engineOn(c) && ENGINE_ONLY.has(intent.type)) fail('engine_off', 'the rules engine is off: the GM rules on this by hand');
    if (w.scene.initiative && WAIT_FOR_INITIATIVE.has(intent.type)) fail('initiative_pending', 'waiting for initiative to be rolled');
    if (w.scene.castWait && WAIT_FOR_CAST.has(intent.type)) fail('cast_pending', `waiting for ${view(c, w.scene.castWait.casterId).name}'s spell damage`);
    if (w.scene.attackWait && WAIT_FOR_ATTACK.has(intent.type))
      fail('attack_pending', `waiting for ${view(c, w.scene.attackWait.attackerId).name}'s attack roll`);
    if (w.scene.deathSave && WAIT_FOR_DEATH_SAVE.has(intent.type))
      fail('death_pending', `waiting for ${view(c, w.scene.deathSave.creatureId).name}'s death save`);
    handler!(c, intent);
    /* A spell waiting on a caster since taken off the map: nothing to cast. */
    const cw = c.w.scene.castWait;
    if (cw && !creatureOf(c.w, cw.casterId)) scene(c, { type: 'cast.settled', casterId: cw.casterId, by: 'moot' });
    /* An attack waiting on a creature since taken off the map: nothing to roll. */
    const aw = c.w.scene.attackWait;
    if (aw && (!creatureOf(c.w, aw.attackerId) || !creatureOf(c.w, aw.targetId))) scene(c, { type: 'attack.settled', attackerId: aw.attackerId, by: 'moot' });
    /* A death save waiting on someone the GM has since healed, stabilised or removed: nothing to roll. */
    const due = c.w.scene.deathSave;
    if (due) {
      const who = creatureOf(c.w, due.creatureId);
      if (!who || who.hp > 0 || who.death.stable || who.death.dead) scene(c, { type: 'death.done', creatureId: due.creatureId, by: 'moot' });
    }
    if (UNDOABLE.has(intent.type)) checkpoint(c, world, intent.type);
    if (intent.type !== 'scene.create') revealFog(c, events);
  } catch (err) {
    if (err instanceof RuleError) return { ok: false, error: { code: err.code, message: err.message } };
    throw err;
  }
  return { ok: true, events, world: w };
}

/* ---------------- the fog of war ---------------- */

/** How often along a path the party looks around as it walks, in feet. */
const LOOK_EVERY_FT = 5;
/*
 * In bright light a look sees across the map: most looks along a path go
 * only so far (what is near changes step by step: a door passed, a corner
 * turned), and one in so many feet, at each turn of the path, and where it
 * ends, looks all the way (from a few feet on, what is far looks the same).
 */
const NEAR_LOOK_FT = 60;
const FAR_LOOK_EVERY_FT = 20;

/**
 * With the fog on and not paused: whatever the party now sees, from where
 * each stands and along every path walked in this intent, is revealed.
 */
function revealFog(c: Ctx, events: Routed[]) {
  const f = c.w.scene.fog;
  if (!f?.on || f.paused) return;
  const b = board(c);
  const light = c.w.scene.light ?? 'bright';
  const eyes = new Set(partyEyes(b).map((x) => x.id));
  const along: { creature: Creature; at: Cell; rangeFt?: number }[] = [];
  for (const r of events) {
    if (r.event.type !== 'moved' || !eyes.has(r.event.creatureId)) continue;
    const who = b.creatures[r.event.creatureId]!;
    /* Waypoints joined by straight lines: look around every few feet along each (all the way at each waypoint, and every so often). */
    const points = [r.event.from, ...r.event.path];
    let sinceFar = 0;
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1]!;
      const z = points[k]!;
      const len = Math.hypot(z.x - a.x, z.y - a.y);
      for (let d = 0; d < len; d += LOOK_EVERY_FT) {
        const far = d === 0 || sinceFar >= FAR_LOOK_EVERY_FT;
        sinceFar = far ? LOOK_EVERY_FT : sinceFar + LOOK_EVERY_FT;
        const at = { x: Math.round(a.x + ((z.x - a.x) * d) / len), y: Math.round(a.y + ((z.y - a.y) * d) / len) };
        along.push(far ? { creature: who, at } : { creature: who, at, rangeFt: NEAR_LOOK_FT });
      }
    }
  }
  /* Where the walk ends, the walker looks all the way: it stands there (with the party's other eyes). */
  const known = { bits: fogBits(f.revealed, b.map), layout: fogLayout(b.map) };
  const added = revealSeen(partySight(b, light, along, undefined, undefined, known), f.revealed, b.map);
  if (added) scene(c, { type: 'fog.revealed', z: fogPatch(added.bits, added.blocks) });
}

/* ---------------- emitting ---------------- */

function scene(c: Ctx, e: SceneEvent) {
  c.emit({ stream: 'scene', id: c.w.scene.id, event: e });
  /* Moving of its own accord ends what holds only while it stays still (One with Shadows); a GM's lift or a shove does not. */
  if ((e.type === 'moved' && !e.gm) || e.type === 'teleported') {
    const held = vitalsOf(c, e.creatureId)?.effects.filter((fx) => fx.mods.untilMoves) ?? [];
    for (const fx of held) loseEffect(c, e.creatureId, fx.id, 'moved');
  }
}

/**
 * A vitals event goes to whoever owns the creature: its character stream
 * (on this scene or linked to it), or the scene for a monster.
 */
function live(c: Ctx, creatureId: string, e: LiveEvent) {
  const t = c.w.scene.tokens[creatureId];
  if (t?.kind === 'monster') c.emit({ stream: 'scene', id: c.w.scene.id, event: e });
  else if (c.w.characters[creatureId]) c.emit({ stream: 'character', id: creatureId, event: e });
  else throw new Error(`no creature ${creatureId} is loaded`);
}

/* ---------------- guards ---------------- */

const fail = (code: RuleError['code'], msg: string): never => {
  throw new RuleError(code, msg);
};

const sortIds = (ids: Iterable<string>) => [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** A check's bonus from the creature: a character's sheet where it has one, else its abilities. */
function checkBonus(c: Ctx, who: Creature, kind: 'ability' | 'save' | 'skill' | 'tool', key: string): { bonus: number; name: string; ability: Ability } {
  const sheet = who.kind === 'character' ? c.w.characters[who.id]?.sheet : null;
  /* Wild Shape: the sheet's bonus, its Strength, Dexterity or Constitution part the beast's. */
  const body = (a: Ability, n: number) => (sheet && who.form ? n - sheet.mods[a] + abilityMod(who.abilities[a]) : n);
  const ability = (k: string) => ((ABILITIES as readonly string[]).includes(k) ? (k as Ability) : fail('invalid', `no ability "${String(k).slice(0, 20)}"`));
  if (kind === 'ability') {
    const a = ability(key);
    return { bonus: abilityMod(who.abilities[a]), name: `${a.toUpperCase()} check`, ability: a };
  }
  if (kind === 'save') {
    const a = ability(key);
    const bonus = sheet ? body(a, sheet.saves[a]) : abilityMod(who.abilities[a]) + (who.saveProfs.includes(a) ? who.profBonus : 0);
    return { bonus, name: `${a.toUpperCase()} save`, ability: a };
  }
  if (kind === 'skill') {
    const def = SRD_CONTENT.skills.find((s) => s.id === key) ?? fail('invalid', `no skill "${String(key).slice(0, 30)}"`);
    const own = sheet?.skills[key]?.bonus;
    const bonus = own !== undefined ? body(def.ability, own) : abilityMod(who.abilities[def.ability]);
    return { bonus, name: `${def.name} check`, ability: def.ability };
  }
  if (kind === 'tool') {
    /* `<tool>/<ability>`: the GM says which ability fits; proficiency (doubled with expertise) adds the bonus. */
    const [toolId = '', abilityKey = ''] = String(key).split('/');
    const tool = SRD_CONTENT.tools.find((t) => t.id === toolId) ?? fail('invalid', `no tool "${toolId.slice(0, 30)}"`);
    const a = ability(abilityKey);
    const prof = sheet?.tools.includes(tool.id) ? (sheet.toolExpertise?.includes(tool.id) ? 2 : 1) * sheet.profBonus : 0;
    return { bonus: (sheet ? body(a, sheet.mods[a]) : abilityMod(who.abilities[a])) + prof, name: `${tool.name} (${a.toUpperCase()})`, ability: a };
  }
  return fail('invalid', 'kind is ability, save, skill or tool');
}

/** A label or sign as `ch` leaves it: its place on the map, its words (trimmed, not empty), size and whether players may see it. */
function labelOf(c: Ctx, was: MapLabel, ch: { pos?: Cell; text?: string; more?: string; size?: LabelSize; hidden?: boolean }): MapLabel {
  const out: MapLabel = { ...was };
  if (ch.pos !== undefined) out.pos = cellIn(board(c).map, ch.pos);
  if (ch.text !== undefined) {
    const text = typeof ch.text === 'string' ? ch.text.replace(/\s+/g, ' ').trim() : '';
    if (!text) fail('invalid', `a ${was.kind} needs some words`);
    if (text.length > LABEL_LIMITS.text) fail('invalid', `at most ${LABEL_LIMITS.text} letters on the map: put the rest in what it says when clicked`);
    out.text = text;
  }
  if (ch.more !== undefined) {
    const more = typeof ch.more === 'string' ? ch.more.trim() : '';
    if (more.length > LABEL_LIMITS.more) fail('invalid', `at most ${LABEL_LIMITS.more} letters when clicked`);
    if (more) out.more = more;
    else delete out.more;
  }
  if (ch.size !== undefined) {
    if (ch.size !== 's' && ch.size !== 'm' && ch.size !== 'l') fail('invalid', 'a size is s, m or l');
    if (ch.size === 'm') delete out.size;
    else out.size = ch.size;
  }
  if (ch.hidden !== undefined) {
    if (typeof ch.hidden !== 'boolean') fail('invalid', 'hidden is true or false');
    if (ch.hidden) out.hidden = true;
    else delete out.hidden;
  }
  if (!out.text) fail('invalid', `a ${was.kind} needs some words`);
  return out;
}

/** Feet or degrees kept to a tenth. */
const tenth = (v: number) => Math.round(v * 10) / 10;

/** A picture as `ch` leaves it: its middle on the map, its size, how far it is turned, its layer, name and whether players may see it. */
type ImageChange = Partial<Omit<MapImage, 'id' | 'art' | 'light' | 'sign' | 'shape' | 'tile' | 'area' | 'effect' | 'source'>> & {
  area?: MapImage['area'] | null;
  effect?: AreaEffect | null;
  shape?: string | null;
  tile?: number | null;
  light?: { brightFt: number; dimFt: number; lit?: boolean } | null;
  sign?: MapImage['sign'] | null;
};
function imageOf(c: Ctx, was: MapImage, ch: ImageChange): MapImage {
  const out: MapImage = { ...was };
  const map = board(c).map;
  const num = (v: unknown, what: string) => (typeof v === 'number' && Number.isFinite(v) ? v : fail('invalid', `${what} is a number`));
  if (ch.x !== undefined) out.x = tenth(Math.min(map.width, Math.max(0, num(ch.x, 'x'))));
  if (ch.y !== undefined) out.y = tenth(Math.min(map.height, Math.max(0, num(ch.y, 'y'))));
  for (const k of ['w', 'h'] as const)
    if (ch[k] !== undefined) {
      const v = tenth(num(ch[k], k === 'w' ? 'width' : 'height'));
      if (v < IMAGE_LIMITS.minFt || v > IMAGE_LIMITS.maxFt) fail('invalid', `a picture is ${IMAGE_LIMITS.minFt} to ${IMAGE_LIMITS.maxFt} ft a side`);
      out[k] = v;
    }
  if (ch.rot !== undefined) {
    const r = tenth(((num(ch.rot, 'rot') % 360) + 360) % 360) % 360;
    if (r) out.rot = r;
    else delete out.rot;
  }
  if (ch.layer !== undefined) {
    if (ch.layer !== 'floor' && ch.layer !== 'over') fail('invalid', 'a layer is floor or over');
    if (ch.layer === 'over') out.layer = 'over';
    else delete out.layer;
  }
  if (ch.name !== undefined) {
    const name = typeof ch.name === 'string' ? ch.name.replace(/\s+/g, ' ').trim() : '';
    if (name.length > IMAGE_LIMITS.name) fail('invalid', `at most ${IMAGE_LIMITS.name} letters in a picture's name`);
    if (name) out.name = name;
    else delete out.name;
  }
  if (ch.hidden !== undefined) {
    if (typeof ch.hidden !== 'boolean') fail('invalid', 'hidden is true or false');
    if (ch.hidden) out.hidden = true;
    else delete out.hidden;
  }
  if (ch.scenery !== undefined) {
    if (typeof ch.scenery !== 'boolean') fail('invalid', 'scenery is true or false');
    if (ch.scenery) out.scenery = true;
    else delete out.scenery;
  }
  if (ch.look !== undefined) {
    if (ch.look !== 'picture' && ch.look !== 'token') fail('invalid', 'a look is picture or token');
    if (ch.look === 'token') out.look = 'token';
    else delete out.look;
  }
  if (ch.light !== undefined) {
    if (ch.light === null) delete out.light;
    else {
      const l = ch.light as unknown as Record<string, unknown>;
      if (!l || typeof l !== 'object') fail('invalid', 'a light has brightFt and dimFt');
      const ft = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 120 ? v : fail('invalid', 'a light reaches 0 to 120 ft'));
      const [brightFt, dimFt] = [ft(l.brightFt), ft(l.dimFt)];
      if (brightFt + dimFt === 0) fail('invalid', 'a light must reach some way');
      if (l.lit !== undefined && typeof l.lit !== 'boolean') fail('invalid', 'lit is true or false');
      out.light = { brightFt, dimFt, lit: typeof l.lit === 'boolean' ? l.lit : (was.light?.lit ?? true) };
    }
  }
  if (ch.sign !== undefined) {
    if (ch.sign === null) delete out.sign;
    else {
      if (!ch.sign || typeof ch.sign !== 'object') fail('invalid', 'a sign is { more }');
      const more = typeof ch.sign.more === 'string' ? ch.sign.more.trim() : '';
      if (ch.sign.more !== undefined && typeof ch.sign.more !== 'string') fail('invalid', "a sign's more is words");
      if (more.length > LABEL_LIMITS.more) fail('invalid', `at most ${LABEL_LIMITS.more} letters when clicked`);
      out.sign = more ? { more } : {};
    }
  }
  if (ch.shape !== undefined) {
    if (ch.shape === null) delete out.shape;
    else if (isShape(ch.shape)) out.shape = ch.shape;
    else fail('invalid', "a shape is a piece's cells as carry.ts keeps them");
  }
  if (ch.tile !== undefined) {
    if (ch.tile === null) delete out.tile;
    else if (Number.isInteger(ch.tile) && ch.tile >= TILE_FT.min && ch.tile <= TILE_FT.max) out.tile = ch.tile;
    else fail('invalid', `a picture repeats every ${TILE_FT.min} to ${TILE_FT.max} whole feet`);
  }
  for (const k of ['spreads', 'ragged'] as const)
    if (ch[k] !== undefined) {
      if (typeof ch[k] !== 'boolean') fail('invalid', `${k} is true or false`);
      if (ch[k]) out[k] = true;
      else delete out[k];
    }
  if (ch.area !== undefined) {
    if (ch.area === null) delete out.area;
    else if (ch.area === 'circle' || ch.area === 'cone') out.area = ch.area;
    else fail('invalid', 'an area is a circle or a cone, or null for all its box');
  }
  if (ch.effect !== undefined) {
    if (ch.effect === null) delete out.effect;
    else out.effect = areaEffect(ch.effect) ?? fail('invalid', 'that effect does nothing, or cannot be read');
  }
  /* A repeating picture covers all its box, or its own shape in it; only one can do anything to those on it. */
  if (out.tile) delete out.shape;
  else for (const k of ['area', 'spreads', 'ragged', 'effect'] as const) delete out[k];
  if (out.sign && !out.name) fail('invalid', 'a sign needs some words on it: its name');
  if (out.look === 'token') {
    if (ch.tile) fail('invalid', 'a token does not repeat');
    for (const k of ['tile', 'area', 'spreads', 'ragged', 'effect'] as const) delete out[k];
    /* A token: square in its sizes (TOKEN_SIDES), on the squares like a creature, never turned, on the floor. */
    const side = tokenSide(ch.w !== undefined || ch.h !== undefined ? Math.max(ch.w ?? 0, ch.h ?? 0) : Math.max(out.w, out.h));
    out.w = out.h = side;
    out.x = tokenAt(out.x, side, map.width);
    out.y = tokenAt(out.y, side, map.height);
    delete out.rot;
    delete out.layer;
  }
  return out;
}

function gmOnly(c: Ctx) {
  if (c.actor.role !== 'gm') fail('forbidden', 'only the GM can do that');
}

function inMode(c: Ctx, mode: 'free' | 'combat') {
  if (c.w.scene.mode !== mode) fail('wrong_mode', mode === 'combat' ? 'only during combat (the GM starts it)' : 'not during combat');
}

function noPending(c: Ctx) {
  if (c.w.scene.pending) fail('reaction_pending', 'waiting for a reaction');
  const p = c.w.scene.prompts[0];
  if (p) fail('save_pending', `waiting for ${view(c, p.creatureId).name} to roll a ${p.ability} save (${p.label})`);
}

function board(c: Ctx): Board {
  return boardOf(c.w);
}

function view(c: Ctx, id: string): Creature {
  return (typeof id === 'string' && creatureOf(c.w, id)) || fail('unknown_creature', `nothing called "${String(id).slice(0, 64)}" is on this scene`);
}

function controls(c: Ctx, who: Creature): boolean {
  return c.actor.role === 'gm' || (who.controller !== null && who.controller === c.actor.userId);
}

function control(c: Ctx, who: Creature) {
  if (!controls(c, who)) fail('forbidden', `you do not control ${who.name}`);
}

/** In combat: it must be this creature's turn, nothing pending, and the actor must control it (or be GM). */
function acting(c: Ctx, id: string): Creature {
  inMode(c, 'combat');
  noPending(c);
  const who = view(c, id);
  const cb = c.w.scene.combat!;
  if (cb.order[cb.turnIndex] !== id) fail('not_your_turn', `it is not ${who.name}'s turn`);
  control(c, who);
  return who;
}

/* ---------------- shared resolution steps ---------------- */

/** A d20 for an attack roll or save: Lucky rolls a natural 1 again, once, and keeps the new roll. */
function d20(c: Ctx, who: Creature, mode: RollMode): D20Roll {
  const roll = rollD20(c.rng, mode);
  if (!who.traits?.lucky || roll.natural !== 1) return roll;
  const again = c.rng.int(20);
  const pool = [...roll.rolls];
  pool.splice(pool.indexOf(1), 1, again);
  const natural = keptD20(mode, pool);
  return { mode, rolls: [...roll.rolls, again], natural, lucky: true };
}

/** Rolls initiative; `natural` is the player's own d20 (two with advantage), typed in. */
function rollInitiative(c: Ctx, who: Creature, natural?: number[]): InitiativeRoll {
  const mode = who.traits?.initiativeAdvantage ? 'advantage' : 'normal';
  let roll: D20Roll;
  if (natural !== undefined) {
    const need = mode === 'normal' ? 1 : 2;
    if (!Array.isArray(natural) || natural.length !== need || natural.some((n) => !Number.isInteger(n) || n < 1 || n > 20))
      fail('invalid', `enter ${need === 1 ? 'one d20' : 'two d20s (advantage)'}, each 1-20`);
    roll = { mode, rolls: [...natural], natural: Math.max(...natural) };
  } else roll = rollD20(c.rng, mode);
  return { creatureId: who.id, roll, bonus: who.initiativeBonus, total: roll.natural + who.initiativeBonus, tiebreak: c.rng.int(1000) };
}

/** The fight starts: everyone's initiative in, in the order their dice were handed out. */
function beginCombat(c: Ctx, w: Pick<InitiativeWait, 'participants' | 'surprised' | 'encounterId' | 'rolls'>) {
  const rolls = w.participants.map((id) => w.rolls.find((r) => r.creatureId === id)!);
  const order = sortOrder(rolls.map((r) => ({ id: r.creatureId, total: r.total, bonus: r.bonus, tiebreak: r.tiebreak })));
  scene(c, { type: 'combat.started', rolls, order, surprised: [...w.surprised], encounterId: w.encounterId });
  downedAreProne(c, order);
  quiversRefill(c, order);
  startTurnFrom(c, 0, 1);
}

function sortOrder(entries: { id: string; total: number; bonus: number; tiebreak: number }[]): string[] {
  return [...entries].sort((a, b) => b.total - a.total || b.bonus - a.bonus || b.tiebreak - a.tiebreak).map((e) => e.id);
}

/** The Help this creature gave lapses as its next turn starts. */
function lapseHelps(c: Ctx, helperId: string) {
  for (const h of c.w.scene.helps ?? []) if (h.helperId === helperId) scene(c, { type: 'help.ended', helpId: h.id, reason: 'lapsed' });
}

/** Prone matters only in a fight: out of combat nobody is knocked down for long, so it is not given. */
const fighting = (c: Ctx, id: string) => c.w.scene.mode === 'combat' && view(c, id).inCombat;

function addCondition(c: Ctx, target: Creature, condition: Condition, sourceId: string | null) {
  if (target.conditionImmune.includes(condition)) return;
  if (condition === 'prone' && !fighting(c, target.id)) return;
  /* Illuminated Bulwark: no one else knocks a conscious Radiant Star paladin down. */
  if (condition === 'prone' && target.traits?.illuminatedBulwark && sourceId !== target.id && target.hp > 0 && !target.conditions.includes('unconscious'))
    return;
  /* Unmoved (Circle of Stone): nor a Stone druid. */
  if (condition === 'prone' && target.traits?.circle?.unmoved && sourceId !== target.id && target.hp > 0 && !target.conditions.includes('unconscious')) return;
  /* Immovable: nor a Defender. */
  if (condition === 'prone' && target.traits?.defender?.immovable && sourceId !== target.id && target.hp > 0 && !target.conditions.includes('unconscious'))
    return;
  /* Hold the Breach: nor a raging Siegebreaker. */
  const braced = condition === 'prone' && target.traits?.holdBreach && sourceId !== target.id && target.hp > 0;
  if (braced && creatureOf(c.w, target.id)?.raging !== undefined) return;
  /* Slow Fall (house rule): a monk's reaction lands it on its feet. */
  if (
    condition === 'prone' &&
    target.traits?.monk?.slowFall &&
    sourceId !== null &&
    sourceId !== target.id &&
    target.hp > 0 &&
    !view(c, target.id).conditions.includes('prone') &&
    autoReady(c, view(c, target.id), 'slow-fall')
  ) {
    scene(c, { type: 'reaction.used', creatureId: target.id, name: 'Slow Fall', forId: null });
    scene(c, { type: 'fall.slowed', creatureId: target.id });
    return;
  }
  if (!view(c, target.id).conditions.includes(condition)) live(c, target.id, { type: 'condition.added', targetId: target.id, condition, sourceId });
  /* Incapacitated creatures can't concentrate. */
  if (INCAPACITATING.includes(condition) && view(c, target.id).concentratingOn) endConcentration(c, target.id, `${target.name} is ${condition}`, true);
  /* Nor sing. */
  if (INCAPACITATING.includes(condition)) endVerses(c, target.id, `${target.name} is ${condition}`);
  /* Knocked out cold, a rage ends (at 0 hit points, Relentless Rage has its say first). */
  if (condition === 'unconscious' && view(c, target.id).hp > 0) {
    const rage = view(c, target.id).effects.find((fx) => fx.spellId === 'rage');
    if (rage) loseEffect(c, target.id, rage.id, `${target.name} is unconscious`);
  }
  /* Wild Shape: knocked out, the druid is itself again (its own hit points as they were). */
  if (condition === 'unconscious' && view(c, target.id).form) leaveShape(c, target.id, `${target.name} fell unconscious`, 'none');
}

/** A bard's verses stop (incapacitated, down, gone, or run out: `only` those). */
function endVerses(c: Ctx, bardId: string, reason: string, only?: (z: SpellZone) => boolean) {
  for (const z of [...(c.w.scene.zones ?? [])])
    if (z.verse && z.casterId === bardId && (!only || only(z))) scene(c, { type: 'zone.removed', id: z.id, reason });
}

function removeCondition(c: Ctx, target: Creature, condition: Condition) {
  if (view(c, target.id).conditions.includes(condition)) live(c, target.id, { type: 'condition.removed', targetId: target.id, condition });
}

/** Out of the fight, everyone down on the ground gets up (prone is a combat condition only). */
function standOutOfCombat(c: Ctx, ids: readonly string[]) {
  for (const id of ids) {
    const x = view(c, id);
    if (!fighting(c, id) && x.conditions.includes('prone')) removeCondition(c, x, 'prone');
  }
}

/** Into the fight: a creature lying unconscious at 0 HP is prone there. */
function downedAreProne(c: Ctx, ids: readonly string[]) {
  for (const id of ids) {
    const x = view(c, id);
    if (x.hp === 0 && x.conditions.includes('unconscious')) addCondition(c, x, 'prone', null);
  }
}

function rollDamage(c: Ctx, target: Creature, parts: DamagePart[], crit: boolean, attack?: Attack, halve = false): DamageRecord[] {
  /* Savage Attacks, Brutal Critical: the weapon's die once more on a critical hit. */
  const rolled = parts.map((p, i) =>
    rollDice(p.dice, c.rng, {
      doubleDice: crit,
      ...(crit && i === 0 && attack?.critExtraDice ? { extraDice: attack.critExtraDice } : {}),
      ...(i === 0 && attack?.rerollBelow ? { rerollBelow: attack.rerollBelow } : {}),
    }),
  );
  /* Empowered Spell: the worst dice again. */
  if (attack?.empower) rerollWorst(rolled, attack.empower, c.rng);
  return parts.map((p, i) => {
    const r = rolled[i]!;
    const whole = Math.max(0, r.total + p.bonus);
    const raw = halve ? Math.floor(whole / 2) : whole;
    return { type: p.type, dice: p.dice, rolls: keptRolls(r), bonus: p.bonus, raw, ...adjustDamage(target, p, raw) };
  });
}

/**
 * Applies damage, then everything that follows from it: dropping to 0 HP,
 * dying, death, concentration checks, waking sleepers.
 */
function dealDamage(c: Ctx, sourceId: string | null, targetId: string, given: DamageRecord[], crit: boolean, borne = false, armour?: ArmourRoll) {
  const src = sourceId ? creatureOf(c.w, sourceId) : null;
  /* Bear Their Wounds: a paladin within 30 ft takes an ally's damage from an attack or spell in its place, its own resistances applying. */
  const bearer = !borne && src && src.id !== targetId && given.some((p) => p.applied > 0) ? woundBearer(c, src, targetId) : undefined;
  if (bearer) {
    const spent = bearer.usesSpent?.['channel-divinity'] ?? 0;
    scene(c, { type: 'reaction.used', creatureId: bearer.id, name: 'Bear Their Wounds', forId: targetId });
    live(c, bearer.id, { type: 'uses.spent', targetId: bearer.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Bear Their Wounds' });
    scene(c, { type: 'wounds.borne', creatureId: bearer.id, forId: targetId });
    const moved = given.map((p) => ({ ...p, ...adjustDamage(bearer, { dice: p.dice, bonus: p.bonus, type: p.type }, p.raw) }));
    return dealDamage(c, sourceId, bearer.id, moved, crit, true);
  }
  /* Shared Wounds: a Defender within 10 ft takes half of an ally's damage from another creature, its own resistances applying. */
  const sharer = !borne && src && src.id !== targetId ? woundSharer(c, src, targetId) : undefined;
  if (sharer) {
    let share = Math.floor(given.reduce((n, p) => n + p.applied, 0) / 2);
    if (share > 0) {
      const moved: DamageRecord[] = [];
      const kept = given.map((p) => {
        const take = Math.min(p.applied, share);
        share -= take;
        if (take > 0) moved.push({ ...p, raw: take, ...adjustDamage(sharer, { dice: p.dice, bonus: p.bonus, type: p.type }, take) });
        return take > 0 ? { ...p, applied: p.applied - take } : p;
      });
      scene(c, { type: 'wounds.shared', creatureId: sharer.id, forId: targetId, amount: moved.reduce((n, p) => n + p.raw, 0) });
      dealDamage(c, sourceId, sharer.id, moved, crit, true);
      given = kept;
    }
  }
  /* Withering Root: its necrotic damage ignores resistance. */
  const pierce = src?.traits?.pierceResist;
  const parts = pierce
    ? given.map((p) => (p.modifier === 'resisted' && pierce.includes(p.type) ? { ...p, applied: p.raw, modifier: 'none' as const } : p))
    : given;
  if (dealDamageToHp(c, sourceId, targetId, parts, crit, armour) === false) return;
  const total = parts.reduce((n, p) => n + p.applied, 0);
  if (total <= 0) return;
  if (src && src.id !== targetId) afterHurting(c, src, parts, total);
  const t = creatureOf(c.w, targetId);
  if (!t) return;
  if (t.traits?.scourgedZeal && isAlive(t) && !t.death.dead) scourge(c, t);
  if (t.raging !== undefined) rageHurt(c, t, sourceId);
  for (const fx of [...t.effects]) if (fx.endsOnDamage) loseEffect(c, targetId, fx.id, 'took damage');
  if (t.hp === 0 || t.death.dead) endVerses(c, targetId, `${t.name} dropped to 0 HP`);
  /* A summoned weapon at 0 hit points is gone, and its spell with it. */
  if (t.summon && t.hp === 0) {
    volatileBurst(c, t, t.summon);
    const caster = local(c, refOf(c, t.summon.casterId));
    if (caster && vitalsOf(c, caster)?.effects.some((x) => x.id === t.summon!.effectId)) loseEffect(c, caster, t.summon.effectId, `${t.name} was destroyed`);
    if (c.w.scene.tokens[t.id]) removeToken(c, t.id);
    return;
  }
  /* A creature a feature called up (a dryad's wolf) is gone at 0 hit points. */
  if (t.bond && t.hp === 0) {
    volatileBurst(c, t, t.bond);
    const caster = local(c, refOf(c, t.bond.casterId));
    if (caster && vitalsOf(c, caster)?.effects.some((x) => x.id === t.bond!.effectId)) loseEffect(c, caster, t.bond.effectId, `${t.name} fell`);
    if (c.w.scene.tokens[t.id]) removeToken(c, t.id);
    return;
  }
  const conc = view(c, targetId).concentration;
  if (!conc) return;
  if (t.hp === 0 || t.death.dead) endConcentration(c, targetId, `${t.name} dropped to 0 HP`, true);
  else
    requestSave(
      c,
      t,
      'con',
      t.talents ? Math.max(10, total) + t.talents.penalty : Math.max(10, Math.floor(total / 2)),
      `concentration on ${conc.name}`,
      sourceId,
      { op: 'concentration', effectId: conc.effectId },
    );
}

/** Wild Shape ends: its own shape and its own hit points again. `reason`: why, if it did not choose to. */
function leaveShape(c: Ctx, id: string, reason: string | null, cost: 'bonus' | 'none') {
  live(c, id, { type: 'form.left', targetId: id, reason: reason ?? 'chose to' });
  scene(c, { type: 'shape.changed', creatureId: id, into: null, cost, ...(reason ? { reason } : {}) });
}

function dealDamageToHp(c: Ctx, sourceId: string | null, targetId: string, parts: DamageRecord[], crit: boolean, armour?: ArmourRoll): false | void {
  const t = view(c, targetId);
  const total = parts.reduce((n, p) => n + p.applied, 0);
  const absorbed = Math.min(t.tempHp, total);
  const toHp = total - absorbed;
  /* Wild Shape: the beast takes it; what is left past its last hit point falls on the druid, back in its own shape. */
  if (t.form) {
    const hpAfter = Math.max(0, t.hp - toHp);
    live(c, t.id, {
      type: 'damage.dealt',
      sourceId,
      targetId,
      crit,
      parts,
      total,
      tempHpBefore: t.tempHp,
      tempHpAfter: t.tempHp - absorbed,
      hpBefore: t.hp,
      hpAfter,
      form: true,
    });
    if (hpAfter > 0) return;
    leaveShape(c, t.id, `the ${t.form.name.toLowerCase()} dropped to 0 HP`, 'none');
    const over = toHp - t.hp;
    if (over <= 0) return;
    const p = parts.find((x) => x.applied > 0) ?? parts[0]!;
    return dealDamageToHp(c, sourceId, targetId, [{ ...p, rolls: [], bonus: 0, raw: over, applied: over, modifier: 'none' }], crit);
  }
  const hpBefore = t.hp;
  /* Rewind: damage that would drop it to 0 never lands, a use spent. */
  const rewind = t.traits?.rewind;
  if (rewind && hpBefore > 0 && toHp >= hpBefore && (t.usesSpent?.[rewind.featureId] ?? 0) < rewind.uses) {
    live(c, t.id, { type: 'uses.spent', targetId: t.id, featureId: rewind.featureId, used: (t.usesSpent?.[rewind.featureId] ?? 0) + 1, reason: rewind.name });
    scene(c, { type: 'rewound', creatureId: t.id, amount: total, source: rewind.name });
    return false;
  }
  /* Death Ward: the first drop to 0 stops at 1, and the ward is spent. */
  const ward = hpBefore > 0 && toHp >= hpBefore ? t.effects.find((fx) => fx.mods.deathWard && (fx.endsAt === null || fx.endsAt > c.w.scene.clock)) : undefined;
  /* Last Stand: a Defender's drop to 0 stops at 1, a use spent. */
  const standing = t.traits?.defender?.lastStand ?? 0;
  const stand = !ward && hpBefore > 0 && toHp >= hpBefore && standing > (t.usesSpent?.['last-stand'] ?? 0);
  /* Phoenix Seed (Circle of Ash): a drop to 0 that does not kill outright rises in flame with half its hit points, a use spent. */
  const phoenix =
    !ward &&
    !stand &&
    t.kind === 'character' &&
    !!t.traits?.circle?.phoenix &&
    hpBefore > 0 &&
    toHp >= hpBefore &&
    toHp - hpBefore < t.maxHp &&
    (t.usesSpent?.['phoenix-seed'] ?? 0) < 1;
  /* Refuse to Fall (the talents ruleset): nothing takes it below 1. */
  const floor = hpBefore > 0 && toHp >= hpBefore && t.effects.some((fx) => fx.mods.talent?.floor && (fx.endsAt === null || fx.endsAt > c.w.scene.clock));
  const hpAfter = ward || stand || floor ? 1 : phoenix ? Math.max(1, Math.floor(t.maxHp / 2)) : Math.max(0, hpBefore - toHp);
  const overflow = toHp - hpBefore;
  live(c, t.id, {
    type: 'damage.dealt',
    sourceId,
    targetId,
    crit,
    parts,
    total,
    tempHpBefore: t.tempHp,
    tempHpAfter: t.tempHp - absorbed,
    hpBefore,
    hpAfter,
    ...(armour ? { armour } : {}),
  });
  if (floor) return;
  if (ward) return loseEffect(c, t.id, ward.id, `${t.name} held on at 1 hit point`);
  if (stand) return lastStand(c, t);
  if (phoenix) return phoenixRises(c, t);
  if (toHp <= 0) return;

  if (t.kind === 'monster') {
    if (hpBefore > 0 && hpAfter === 0) {
      live(c, t.id, { type: 'creature.downed', creatureId: t.id, dying: false });
      live(c, t.id, { type: 'death.outcome', creatureId: t.id, outcome: 'dead' });
      /* Dark One's Blessing: dropping a foe gives temporary hit points (they don't stack: the higher stays). */
      const killer = sourceId ? creatureOf(c.w, sourceId) : null;
      const gain = killer?.traits?.tempHpOnKill ?? 0;
      if (killer && gain > 0 && isHostile(killer, t) && isAlive(killer) && gain > killer.tempHp)
        live(c, killer.id, {
          type: 'tempHp.gained',
          targetId: killer.id,
          before: killer.tempHp,
          after: gain,
          source: killer.traits?.tempHpOnKillSource ?? "Dark One's Blessing",
        });
    }
    return;
  }

  if (t.death.dead) return;
  if (hpBefore === 0) {
    /* Damage while dying: a failed death save (two on a critical hit), or instant death. */
    if (toHp >= t.maxHp) {
      live(c, t.id, { type: 'death.outcome', creatureId: t.id, outcome: 'massive-damage' });
      return;
    }
    const failures = Math.min(3, t.death.failures + (crit ? 2 : 1));
    live(c, t.id, { type: 'death.save', creatureId: t.id, cause: 'damage', roll: null, successes: t.death.successes, failures });
    if (failures >= 3) live(c, t.id, { type: 'death.outcome', creatureId: t.id, outcome: 'dead' });
    return;
  }
  if (hpAfter === 0) {
    if (overflow >= t.maxHp) {
      live(c, t.id, { type: 'creature.downed', creatureId: t.id, dying: false });
      live(c, t.id, { type: 'death.outcome', creatureId: t.id, outcome: 'massive-damage' });
      return;
    }
    live(c, t.id, { type: 'creature.downed', creatureId: t.id, dying: true });
    addCondition(c, t, 'unconscious', sourceId);
    addCondition(c, t, 'prone', sourceId);
    if (t.talents) talents.giveWound(table(c), t.id);
  }
}

function heal(c: Ctx, target: Creature, amount: number, roll?: { dice: string; rolls: number[]; bonus: number }, byGm = false) {
  if (!isAlive(target) || target.death.dead) fail('target_dead', `${target.name} is dead`);
  /* Aura of Shackles: a foe in a Shackled Knight's aura regains nothing (the GM's own hand still heals). */
  const knight = byGm ? undefined : shacklerOf(c, target);
  if (knight) {
    scene(c, { type: 'healing.denied', targetId: target.id, byId: knight.id });
    return;
  }
  /* Exposed (the talents ruleset): nothing heals it. */
  if (!byGm && target.effects.some((fx) => fx.mods.talent?.condition === 'exposed')) return;
  /* Withered (a Necromancer's Withering): half as much. */
  if (!byGm && target.effects.some((fx) => fx.mods.withered && (fx.endsAt === null || fx.endsAt > c.w.scene.clock))) amount = Math.floor(amount / 2);
  const hpAfter = Math.min(target.maxHp, target.hp + amount);
  live(c, target.id, {
    type: 'hp.healed',
    targetId: target.id,
    amount,
    hpBefore: target.hp,
    hpAfter,
    ...(roll ? { roll } : {}),
    ...(target.form ? { form: true } : {}),
  });
  /* Coming back from 0 HP wakes a dying creature, but not one an effect holds asleep. */
  if (target.hp === 0 && hpAfter > 0 && !imposedByEffect(c, target.id, 'unconscious', null)) removeCondition(c, target, 'unconscious');
}

/** A conscious Shackled Knight hostile to the creature, with it inside the Aura of Shackles. */
function shacklerOf(c: Ctx, target: Creature): Creature | undefined {
  if (!c.w.map) return undefined;
  return Object.values(board(c).creatures).find(
    (g) =>
      !!g.traits?.shackles &&
      g.id !== target.id &&
      g.hp > 0 &&
      !g.death.dead &&
      !g.conditions.includes('unconscious') &&
      isHostile(g, target) &&
      withinFt(g, target, g.traits.shackles.rangeFt),
  );
}

/** Rolls the extra dice effects add to a roll (Bless). */
/* ---------------- bardic inspiration ---------------- */

/** What an inspiration die's end says (the log keeps quiet about it: the roll says it). */
export const INSPIRATION_SPENT = 'the inspiration was spent';

/** How high a die (`d8`) can roll. */
const dieSides = (die: string) => Number(die.replace(/^1?d/, '')) || 0;

/** The College of Masks' masks: their names, and how far the aura reaches. */
export const MASK_NAMES: Record<Mask, string> = { devil: 'Mask of the Devil', jester: 'Mask of the Jester', myrmidon: 'Mask of the Myrmidon' };
const MASK_FT = 30;

/* ---------------- dances (College of Dance) ---------------- */

export const DANCE_NAMES: Record<Dance, string> = {
  ballet: 'Ballet of the Warrior',
  waltz: 'Waltz of the Mirror',
  tarantella: 'Tarantella',
  'pas-de-deux': 'Pas de Deux',
};

/**
 * Waltz of the Mirror: a melee attack that missed the dancer is answered,
 * for its reaction, with a strike back (automatic, unless switched off).
 */
function riposte(c: Ctx, dancerId: string, attackerId: string, attack: Attack) {
  if (attack.kind !== 'melee' || dancerId === attackerId) return;
  const d = creatureOf(c.w, dancerId);
  const a = creatureOf(c.w, attackerId);
  if (!d?.waltzing || !a || !isAlive(a) || a.death.dead || !isHostile(d, a) || !autoReady(c, d, 'riposte')) return;
  const id = reactionAttack(c, dancerId, attackerId);
  if (!id) return;
  scene(c, { type: 'reaction.used', creatureId: dancerId, name: 'Riposte', forId: null });
  resolveAttack(c, dancerId, attackerId, id, true);
}

/** Ballet of the Warrior: the dancer strikes each enemy in its reach now that it has not struck this turn. */
function balletStrikes(c: Ctx, dancerId: string) {
  const d = creatureOf(c.w, dancerId);
  if (!d?.turn.ballet || !isAlive(d) || d.hp === 0) return;
  const b = board(c);
  for (const id of c.w.scene.tokenOrder) {
    const x = b.creatures[id];
    const now = creatureOf(c.w, dancerId);
    if (!x || !now || x.id === dancerId || x.ethereal || !isAlive(x) || x.death.dead || !isHostile(now, x) || (now.turn.danced ?? []).includes(x.id)) continue;
    const attackId = reactionAttack(c, dancerId, x.id);
    if (!attackId) continue;
    scene(c, { type: 'dance.passed', creatureId: dancerId, targetId: x.id, dance: 'ballet' });
    resolveAttack(c, dancerId, x.id, attackId, false, undefined, 'ballet');
  }
}

/** Tarantella: each enemy whose space the dancer's path crossed, not yet tumbled this turn, saves or falls prone. */
function tumbles(c: Ctx, dancerId: string, from: Cell, path: Cell[]) {
  const d = creatureOf(c.w, dancerId);
  if (!d?.tumbling) return;
  const crossed = new Set<string>();
  let prev = from;
  for (const to of path) {
    const n = Math.max(1, Math.ceil(Math.hypot(to.x - prev.x, to.y - prev.y)));
    for (let k = 1; k <= n; k++) {
      const p = { x: Math.round(prev.x + ((to.x - prev.x) * k) / n), y: Math.round(prev.y + ((to.y - prev.y) * k) / n) };
      for (const o of occupantsAt(board(c), p, d.sizeFt, d.id)) if (isHostile(d, o)) crossed.add(o.id);
    }
    prev = to;
  }
  const dc = d.spellcasting?.saveDc ?? 8 + d.profBonus + abilityMod(d.abilities.cha);
  for (const id of c.w.scene.tokenOrder) {
    if (!crossed.has(id) || (creatureOf(c.w, dancerId)?.turn.tumbled ?? []).includes(id)) continue;
    const x = creatureOf(c.w, id);
    if (!x || !isAlive(x) || x.death.dead) continue;
    scene(c, { type: 'dance.passed', creatureId: dancerId, targetId: id, dance: 'tarantella' });
    requestSave(c, x, 'dex', dc, 'Tarantella', dancerId, { op: 'condition', condition: 'prone' });
  }
}

/** The College of Song's verses: their names, and how many rounds one lasts. */
export const VERSE_NAMES: Record<Verse, string> = { valor: 'Verse of Valor', swiftness: 'Verse of Swiftness', resolve: 'Verse of Resolve' };
const VERSE_ROUNDS = 3;

/** Bardic Inspiration uses a bard has left until a rest (other bard features draw on them too). */
const inspirationLeft = (who: Creature) => (who.inspirationMax ?? 0) - (who.usesSpent?.['bardic-inspiration'] ?? 0);

/** Sorcery points a sorcerer has left until a long rest. */
export const sorceryLeft = (who: Creature) => Math.max(0, (who.sorceryMax ?? 0) - (who.usesSpent?.['font-of-magic'] ?? 0));

/** Font of Magic: what a slot of each level costs to make, in sorcery points (none above 5th). */
export const FONT_COST: Record<number, number> = { 1: 2, 2: 3, 3: 5, 4: 6, 5: 7 };

/** Spends (or, with `n` below 0, gets back) sorcery points. */
function spendSorcery(c: Ctx, who: Creature, n: number, reason: string) {
  const used = Math.max(0, (who.usesSpent?.['font-of-magic'] ?? 0) + n);
  live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'font-of-magic', used, reason });
}

/* ---------------- Channel Weaver ---------------- */

export const WEAVE_GATHER = 'original:spell:gather-the-weave';
export const WEAVE_DISCHARGE = 'original:spell:weave-discharge';
/** A Discharge's damage type, by a d8. */
export const WEAVE_TYPES: DamageType[] = ['acid', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'radiant', 'thunder'];
/** How far the static aura reaches, how far Scatter throws, and how near the Static overflow stifles. */
const WEAVE_AURA_FT = 30;
const SCATTER_FT = 30;
const STATIC_FT = 10;

/** The Charge a Channel Weaver's staff holds. */
export const weaveCharge = (who: Creature) => who.usesSpent?.['weave-charge'] ?? 0;

function setCharge(c: Ctx, who: Creature, n: number, reason: string) {
  if (weaveCharge(who) !== n) live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'weave-charge', used: n, reason });
}

/** Gather the Weave: as the weaver's turn starts its staff gains Charge, and a d20 at or under the Charge overflows it. */
function weaveAtTurnStart(c: Ctx, id: string) {
  const x = creatureOf(c.w, id);
  const weaver = x?.traits?.weaver;
  if (!x || !weaver || !isAlive(x) || x.death.dead) return;
  const fx = x.effects.find((f) => f.mods.weave && x.concentration?.effectId === f.id);
  if (!fx) return;
  const before = weaveCharge(x);
  const charge = Math.min(weaver.level, before + fx.mods.weave!);
  setCharge(c, x, charge, 'Gather the Weave');
  const roll = rollDice('1d20', c.rng).total;
  scene(c, { type: 'weave.charged', creatureId: id, gain: charge - before, charge, roll });
  if (roll <= charge) overflow(c, id, charge);
}

/** The staff overflows: its Charge is gone, and the d6 (the better of two with Steady Hand) says how. */
function overflow(c: Ctx, id: string, charge: number) {
  const x = view(c, id);
  const rolls = [rollDice('1d6', c.rng).total, ...(x.traits?.weaver?.steady ? [rollDice('1d6', c.rng).total] : [])];
  const result = Math.max(...rolls);
  setCharge(c, x, 0, 'Overflow');
  scene(c, { type: 'weave.overflow', creatureId: id, charge, rolls, result });
  const effect = (name: string, mods: EffectMods): CreatureEffect => ({
    id: `${c.w.scene.id}/${c.w.scene.version + 1}`,
    spellId: 'overflow',
    name,
    caster: refOf(c, id),
    concentration: false,
    conditions: [],
    mods,
    repeatSave: null,
    endsOnDamage: false,
    endsAt: c.w.scene.clock + 6,
    tickOn: id,
  });
  switch (result) {
    case 1: {
      /* Backlash: 1d4 force for each Charge lost. */
      const r = rollDice(`${charge}d4`, c.rng);
      dealDamage(c, null, id, toRecords(x, [{ type: 'force', dice: `${charge}d4`, rolls: keptRolls(r), bonus: 0, raw: r.total }]), false);
      break;
    }
    case 2: {
      /* Scatter: to an open space within 30 ft, at random; nobody gets an opportunity attack. */
      const b = board(c);
      const open: Cell[] = [];
      for (let dx = -SCATTER_FT; dx <= SCATTER_FT; dx += 5)
        for (let dy = -SCATTER_FT; dy <= SCATTER_FT; dy += 5) {
          const to = { x: x.pos.x + dx, y: x.pos.y + dy };
          if ((dx || dy) && Math.hypot(dx, dy) <= SCATTER_FT && fits(b.map, to, x.sizeFt) && !occupantsAt(b, to, x.sizeFt, x.id).length) open.push(to);
        }
      if (open.length) scene(c, { type: 'teleported', creatureId: id, from: x.pos, to: open[rollDice(`1d${open.length}`, c.rng).total - 1]! });
      break;
    }
    case 3: {
      /* Static: everyone within 10 ft, friends too, loses its reactions until the weaver's next turn. */
      const fx = effect('Static (no reactions)', { stifled: true });
      for (const o of Object.values(board(c).creatures))
        if (o.id !== id && !o.ethereal && isAlive(o) && !o.death.dead && withinFt(x, o, STATIC_FT)) gainEffect(c, o.id, fx);
      break;
    }
    case 4:
      /* Glimmer: Shimmery Barbs on the weaver. */
      gainEffect(c, id, { ...effect('Glimmer', { edge: true, ward: true }), endsAt: c.w.scene.clock + 60 });
      break;
    case 5:
      /* Shell: temporary hit points, twice the Charge. */
      if (2 * charge > x.tempHp) live(c, id, { type: 'tempHp.gained', targetId: id, before: x.tempHp, after: 2 * charge, source: 'Overflow (Shell)' });
      break;
    default:
      /* Wellspring: sorcery points back, half the Charge (at least 1). */
      if (x.sorceryMax) spendSorcery(c, x, -Math.max(1, Math.floor(charge / 2)), 'Overflow (Wellspring)');
  }
}

/** Gather the Weave held with Static Aura: enemies within 30 ft take no reactions and hold concentration less surely. */
function staticAura(c: Ctx, caster: Creature, effectId: string) {
  scene(c, {
    type: 'zone.added',
    zone: {
      id: effectId,
      spellId: WEAVE_GATHER,
      name: 'Static',
      casterId: caster.id,
      kind: 'aura',
      at: null,
      radiusFt: WEAVE_AURA_FT,
      reachFt: 0,
      save: { ability: 'con', dc: 0 },
      damage: [],
      half: false,
      enemiesOnly: true,
      slows: false,
      struck: {},
      stifles: true,
    },
  });
}

/* ---------------- Bloodbound ---------------- */

export const BLOOD_PER_POINT = 3;
export const RITE_PER_LEVEL = 5;

/** Sorcery points a Bloodbound can still pay in blood: 3 hit points each, never down to 0 (`hp`: what it would have). */
export const bloodPoints = (who: Creature, hp = who.hp) => (who.traits?.bloodbound ? Math.max(0, Math.floor((hp - 1) / BLOOD_PER_POINT)) : 0);

/** Crimson Rite: the slot levels it could pay for now (a use left, a slot of that level, more hit points than it costs). */
export function riteSlots(who: Creature): number[] {
  const uses = who.traits?.bloodbound?.rite ?? 0;
  if (!uses || (who.usesSpent?.['crimson-rite'] ?? 0) >= uses) return [];
  return (who.spellcasting?.slots ?? []).flatMap((n, l) => (l > 0 && n > 0 && who.hp > RITE_PER_LEVEL * l ? [l] : []));
}

function payHp(c: Ctx, id: string, amount: number, reason: string) {
  const x = view(c, id);
  live(c, id, { type: 'hp.paid', targetId: id, amount, hpBefore: x.hp, hpAfter: x.hp - amount, reason, ...(x.form ? { form: true } : {}) });
}

/** Sorcery points spent; what is lacking paid in blood (Blood Price). */
function payPoints(c: Ctx, who: Creature, n: number, reason: string) {
  const own = Math.min(n, sorceryLeft(who));
  if (own) spendSorcery(c, who, own, reason);
  if (n > own) payHp(c, who.id, (n - own) * BLOOD_PER_POINT, `${reason} (Blood Price)`);
}

/* ---------------- Mirrorsoul ---------------- */

export const MIRROR_REFLECTION = 'original:spell:reflection';
const SHATTER_FT = 5;

/** A Mirrorsoul's reflection on this map, if it has called one. */
export function reflectionOf(w: World, who: Creature): Creature | null {
  const fx = who.effects.find((f) => f.spellId === MIRROR_REFLECTION && f.mods.summon && w.scene.tokens[f.mods.summon]);
  return fx ? creatureOf(w, fx.mods.summon!) : null;
}

/** Shatterpoint: the reflection bursts as it goes; each creature within 5 ft of it saves. */
function shatter(c: Ctx, casterId: string, reflectionId: string) {
  const caster = creatureOf(c.w, casterId);
  const at = c.w.scene.tokens[reflectionId]?.pos;
  if (!caster?.traits?.mirrorsoul?.shatter || !at || c.leaving === casterId) return;
  scene(c, { type: 'reflection.shattered', creatureId: casterId, at: { ...at } });
  const caught = Object.values(board(c).creatures).filter(
    (x) => x.id !== casterId && x.id !== reflectionId && !x.ethereal && isAlive(x) && !x.death.dead && withinFt({ pos: at, sizeFt: 5 }, x, SHATTER_FT),
  );
  if (!caught.length) return;
  const r = rollDice('2d6', c.rng);
  const damage: RolledDamage[] = [{ type: 'force', dice: '2d6', rolls: keptRolls(r), bonus: 0, raw: r.total }];
  const dc = caster.spellcasting?.saveDc ?? 8 + caster.profBonus + abilityMod(caster.abilities.cha);
  for (const x of caught) requestSave(c, x, 'dex', dc, 'Shatterpoint', casterId, { op: 'spell', damage, half: true, effect: null });
}

/** Spends one of a bard's inspiration uses. */
function spendInspiration(c: Ctx, who: Creature, reason: string) {
  live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'bardic-inspiration', used: (who.usesSpent?.['bardic-inspiration'] ?? 0) + 1, reason });
}

/** The inspiration die a creature holds, when it could make up `short` (Graywatch spends it only then: a roll it can turn round). */
function inspiredBy(who: Creature, short: number): CreatureEffect | undefined {
  const fx = who.effects.find((x) => x.mods.inspired);
  return fx && short > 0 && dieSides(fx.mods.inspired!) >= short ? fx : undefined;
}

/**
 * A bard whose Cutting Words could turn this hit (by `over`, 0 = just made
 * it) into a miss: within 60 ft of the attacker, seeing it, hostile to it and
 * friendly to the target, its reaction ready and a use left.
 */
function cuttingWords(c: Ctx, attacker: Creature, t: Creature, over: number): Creature | undefined {
  if (attacker.conditionImmune.includes('charmed') || attacker.conditions.includes('invisible')) return undefined;
  const b = board(c);
  return c.w.scene.tokenOrder
    .map((id) => b.creatures[id])
    .find(
      (g): g is Creature =>
        !!g?.traits?.cuttingWords &&
        !!g.traits.inspiration &&
        g.id !== attacker.id &&
        isHostile(g, attacker) &&
        !isHostile(g, t) &&
        !g.conditions.includes('blinded') &&
        withinFt(g, attacker, 60) &&
        dieSides(g.traits.inspiration.die) > over &&
        inspirationLeft(g) > 0 &&
        autoReady(c, g, 'cutting-words'),
    );
}

/**
 * A Radiant Star paladin whose Guiding Star could turn this miss (short by
 * `short`) into a hit: an ally of the attacker within 30 ft of it, hostile to
 * the target, its reaction ready and a Channel Divinity use left.
 */
function guidingStar(c: Ctx, attacker: Creature, t: Creature, short: number): Creature | undefined {
  const b = board(c);
  return c.w.scene.tokenOrder
    .map((id) => b.creatures[id])
    .find(
      (g): g is Creature =>
        !!g?.traits?.guidingStar &&
        g.id !== attacker.id &&
        !isHostile(g, attacker) &&
        isHostile(g, t) &&
        withinFt(g, attacker, 30) &&
        g.traits.guidingStar.bonus >= short &&
        (g.usesSpent?.['channel-divinity'] ?? 0) < (g.divinityMax ?? 0) &&
        autoReady(c, g, 'guiding-star'),
    );
}

function rollBonusDice(c: Ctx, dice: { effectId: string; dice: string }[]): BonusDie[] {
  return dice.map((d) => {
    const r = rollDice(d.dice, c.rng);
    return { effectId: d.effectId, dice: d.dice, rolls: keptRolls(r), total: r.total };
  });
}

/**
 * Rolls a saving throw now. `natural` is a d20 the player rolled at the table
 * (saveRolls 'entered'): one die, or two with advantage or disadvantage.
 */
function rollSave(
  c: Ctx,
  target: Creature,
  ability: Ability,
  dc: number,
  label: string,
  by: 'server' | 'player' | 'entered' | 'timeout',
  natural?: number[],
  threats: SaveThreat[] = [],
): boolean {
  const sc = saveContext(target, ability, threats);
  let roll: D20Roll | null = null;
  let total = 0;
  let success = false;
  let bonusDice: BonusDie[] = [];
  /* A spell's summoned weapon shrugs off every save (house rule); so does a creature a sorcerer's Careful Spell spares. */
  const sure = (!!target.summon && !target.summon.pet) || threats.includes('careful');
  if (sure) success = true;
  else if (!sc.autoFail) {
    if (natural) {
      const need = d20Count(sc.mode);
      if (!Array.isArray(natural) || natural.length !== need || natural.some((n) => !Number.isInteger(n) || n < 1 || n > 20))
        fail('invalid', `enter ${need === 1 ? 'one d20' : `${need === 2 ? 'two' : 'three'} d20s (${modeName(sc.mode)})`}, each 1-20`);
      const pick = keptD20(sc.mode, natural);
      roll = { mode: sc.mode, rolls: [...natural], natural: pick };
    } else roll = d20(c, target, sc.mode);
    bonusDice = rollBonusDice(c, target.saveDice);
    total = roll.natural + sc.bonus + bonusDice.reduce((n, b) => n + b.total, 0);
    success = total >= dc;
  }
  /* Indomitable: a failed roll is rolled again, its bonuses as before, and the new roll stands; before any die another feature adds, and unless switched off. */
  const firm = target.traits?.indomitable;
  let rerolled: { name: string; roll: D20Roll; total: number } | undefined;
  if (
    !success &&
    roll &&
    !sc.autoFail &&
    firm &&
    (target.usesSpent?.[firm.featureId] ?? 0) < firm.uses &&
    c.w.characters[target.id]?.reactionOrders?.indomitable !== 'never'
  ) {
    rerolled = { name: firm.name, roll, total };
    roll = d20(c, target, sc.mode);
    total = roll.natural + sc.bonus + bonusDice.reduce((n, b) => n + b.total, 0);
    success = total >= dc;
  }
  /* Bardic Inspiration: the die, on a failed save that it could still turn round. */
  const muse = !success && roll && !sc.autoFail ? inspiredBy(target, dc - total) : undefined;
  let inspired: { creatureId: string; die: string; roll: number } | undefined;
  if (muse) {
    inspired = { creatureId: muse.caster.id, die: muse.mods.inspired!, roll: rollDice(`1${muse.mods.inspired!}`, c.rng).total };
    total += inspired.roll;
    success = total >= dc;
  }
  /* Dark One's Own Luck: its own die, on a failed save it could still turn round, once between rests. */
  const own = target.traits?.ownLuck;
  let luck: { name: string; die: string; roll: number } | undefined;
  if (!success && roll && !sc.autoFail && own && (target.usesSpent?.[own.featureId] ?? 0) < own.uses && dieSides(own.die) >= dc - total) {
    luck = { name: own.name, die: own.die, roll: rollDice(`1${own.die}`, c.rng).total };
    total += luck.roll;
    success = total >= dc;
  }
  scene(c, {
    type: 'save.rolled',
    targetId: target.id,
    ability,
    dc,
    roll,
    bonus: sc.bonus,
    total,
    success,
    autoFail: sure ? false : sc.autoFail,
    ...(sure ? { autoSuccess: true } : {}),
    label,
    ...(bonusDice.length ? { bonusDice } : {}),
    ...(inspired ? { inspired } : {}),
    ...(luck ? { luck } : {}),
    ...(rerolled ? { rerolled } : {}),
    by,
  });
  if (rerolled && firm)
    live(c, target.id, {
      type: 'uses.spent',
      targetId: target.id,
      featureId: firm.featureId,
      used: (target.usesSpent?.[firm.featureId] ?? 0) + 1,
      reason: firm.name,
    });
  if (luck && own)
    live(c, target.id, {
      type: 'uses.spent',
      targetId: target.id,
      featureId: own.featureId,
      used: (target.usesSpent?.[own.featureId] ?? 0) + 1,
      reason: own.name,
    });
  if (muse) loseEffect(c, target.id, muse.id, INSPIRATION_SPENT);
  for (const fx of target.effects) if (fx.mods.talent?.saves && fx.mods.talent.once) loseEffect(c, target.id, fx.id, 'its save used it');
  return success;
}

/**
 * Asks for a saving throw. Monsters, and everyone when the campaign has the
 * server roll, save at once; a player's creature otherwise gets a prompt and
 * the outcome waits for their roll.
 */
/** The `spellId` of an effect from ground no spell laid (webs, poison gas). */
const AREA_HOLD = 'area';

/** What a save is against, from what failing it would do: some features give advantage against some things. */
function threatsOf(c: Ctx, targetId: string, then: SaveOutcome, sourceId: string | null = null): SaveThreat[] {
  const out = new Set<SaveThreat>();
  /* Seen It Before (a Diviner): against one that hit it, it saves with advantage. */
  if (sourceId && sourceId !== targetId && creatureOf(c.w, sourceId)?.seenBy?.includes(targetId)) out.add('foreseen');
  const conditions: Condition[] = [];
  if (then.op === 'spell') {
    if (!then.mundane) out.add('magic');
    if (then.damage.some((d) => d.type === 'poison')) out.add('poison');
    conditions.push(...(then.effect?.conditions ?? []));
  } else if (then.op === 'repeat') {
    const fx = creatureOf(c.w, targetId)?.effects.find((f) => f.id === then.effectId);
    if (fx?.spellId !== AREA_HOLD) out.add('magic');
    conditions.push(...(fx?.conditions ?? []));
  } else if (then.op === 'condition') conditions.push(then.condition);
  else if (then.op === 'turn') conditions.push(...then.effect.conditions);
  else if (then.op === 'reel') {
    out.add('magic');
    out.add('poison');
  }
  if (conditions.includes('poisoned')) out.add('poison');
  if (conditions.includes('charmed')) out.add('charmed');
  if (conditions.includes('frightened')) out.add('frightened');
  if (conditions.includes('blinded')) out.add('blinded');
  if (then.op === 'concentration') out.add('concentration');
  if (then.op === 'spell' && then.careful) out.add('careful');
  if (then.op === 'spell' && then.heightened) out.add('heightened');
  return [...out];
}

function requestSave(c: Ctx, target: Creature, ability: Ability, dc: number, label: string, sourceId: string | null, then: SaveOutcome) {
  const mode = rollBy(c.w.scene.settings, target.controller, 'saves', !engineOn(c));
  const threats = threatsOf(c, target.id, then, sourceId);
  if (
    mode === 'engine' ||
    target.controller === null ||
    (target.summon && !target.summon.pet) ||
    threats.includes('careful') ||
    saveContext(target, ability, threats).autoFail
  ) {
    const success = rollSave(c, target, ability, dc, label, 'server', undefined, threats);
    saveOutcome(c, target.id, success, then, sourceId, ability);
    return;
  }
  const timeout = c.w.scene.settings.reactionTimeoutSec;
  const prompt: SavePrompt = {
    id: `s${c.w.scene.version + 1}`,
    creatureId: target.id,
    ability,
    dc,
    label,
    sourceId,
    then,
    deadline: timeout === null ? null : c.now + timeout * 1000,
  };
  scene(c, { type: 'save.prompted', prompt });
}

/** Answers a prompt: rolls (or takes the entered die) and carries out what it was for. */
function answerPrompt(c: Ctx, p: SavePrompt, by: 'player' | 'entered' | 'timeout' | 'server', natural?: number[]) {
  const target = view(c, p.creatureId);
  scene(c, { type: 'save.closed', promptId: p.id });
  const success = rollSave(c, target, p.ability, p.dc, p.label, by, natural, threatsOf(c, target.id, p.then, p.sourceId));
  saveOutcome(c, target.id, success, p.then, p.sourceId, p.ability);
}

function saveOutcome(c: Ctx, targetId: string, success: boolean, then: SaveOutcome, sourceId: string | null, ability?: Ability) {
  const t = creatureOf(c.w, targetId);
  if (!t) return;
  switch (then.op) {
    case 'spell': {
      /* Evasion: a Dexterity save against damage that halves takes none on a success, half on a failure. */
      const evade = !!then.half && ability === 'dex' && !!t.traits?.evasion && !t.conditions.some((k) => INCAPACITATING.includes(k));
      if (then.damage.length && isAlive(t) && !t.death.dead && !(success && (!then.half || evade || then.sculpted))) {
        const parts = then.damage.map((d) => {
          const raw = success || evade ? Math.floor(d.raw / 2) : d.raw;
          return { ...d, raw, ...adjustDamage(t, { dice: d.dice, bonus: d.bonus, type: d.type }, raw) };
        });
        if (then.school) spellHurts(c, sourceId, targetId, parts, false);
        else dealDamage(c, sourceId, targetId, parts, false);
      }
      /* Compelled Step: failing against an Enchanter's enchantment spell. */
      if (!success && then.school === 'enchantment' && sourceId) compelOffer(c, sourceId, targetId);
      /* Shoved away (Thunderwave): forced movement, so no cost and no opportunity attacks. Even a creature dropped by the damage goes. */
      if (then.push && !success && creatureOf(c.w, targetId)) {
        const who = view(c, targetId);
        const p = pushTo(board(c), who, then.push.from, then.push.ft, then.push.pull);
        if (p.ft > 0 || p.stoppedBy)
          scene(c, {
            type: 'pushed',
            creatureId: targetId,
            from: { ...who.pos },
            to: p.to,
            ft: p.ft,
            stoppedBy: p.stoppedBy,
            ...(then.push.pull ? { pulled: true } : {}),
          });
      }
      /* Knocked down (Earthshaker). */
      const down = then.prone && !success ? creatureOf(c.w, targetId) : null;
      if (down && isAlive(down) && !down.death.dead) addCondition(c, down, 'prone', sourceId);
      const fx = then.effect;
      if (!success && then.also && isAlive(t) && !t.death.dead) for (const more of then.also) gainEffect(c, targetId, more);
      if (fx) {
        if (!success && isAlive(t) && !t.death.dead) gainEffect(c, targetId, fx);
        const caster = fx.concentration ? local(c, fx.caster) : null;
        if (caster) settleConcentration(c, caster);
      }
      return;
    }
    case 'concentration':
      if (!success && t.concentration?.effectId === then.effectId) endConcentration(c, targetId, `${t.name} lost concentration`, true);
      return;
    case 'repeat':
      if (success) loseEffect(c, targetId, then.effectId, 'saved');
      return;
    case 'talent':
      talents.savedOrNot(table(c), targetId, success, then, sourceId, ability);
      return;
    case 'condition':
      if (!success && isAlive(t) && !t.death.dead) addCondition(c, t, then.condition, sourceId);
      return;
    case 'turn':
      if (success || !isAlive(t) || t.death.dead) return;
      /* Destroy Undead: too weak to bear it, it is gone. */
      if (then.destroy) {
        const all = t.hp + t.tempHp;
        dealDamage(c, sourceId, targetId, [{ type: 'radiant', dice: '0', rolls: [], bonus: all, raw: all, applied: all, modifier: 'none' }], false);
        return;
      }
      gainEffect(c, targetId, then.effect);
      return;
    case 'relentless':
      if (success && isAlive(t) && !t.death.dead && t.hp === 0) heal(c, t, 1, undefined, true);
      else loseEffect(c, targetId, then.effectId, `${t.name} fell`);
      return;
    case 'ram': {
      if (success || !isAlive(t) || t.death.dead) return;
      /* Forced movement, so no opportunity attacks; stopped short by something hard, it and what it hit are hurt and fall. */
      const p = pushTo(board(c), t, then.from, then.ft);
      if (p.ft > 0 || p.stoppedBy) scene(c, { type: 'pushed', creatureId: targetId, from: { ...t.pos }, to: p.to, ft: p.ft, stoppedBy: p.stoppedBy });
      if (!p.hard) return;
      for (const id of [targetId, ...(p.into ? [p.into] : [])]) {
        const x = creatureOf(c.w, id);
        if (!x || !isAlive(x) || x.death.dead) continue;
        dealDamage(c, sourceId, id, rollDamage(c, x, [{ dice: then.dice, bonus: 0, type: 'bludgeoning' }], false), false);
        const after = creatureOf(c.w, id);
        if (after && isAlive(after) && !after.death.dead) addCondition(c, after, 'prone', sourceId);
      }
      return;
    }
    case 'reap':
      if (!success && sourceId) reap(c, sourceId, targetId, then.type);
      return;
    case 'reel': {
      const turn = c.w.scene.combat?.turns[targetId];
      if (!success && turn && !turn.actionUsed && isAlive(t) && !t.death.dead)
        scene(c, { type: 'action.lost', creatureId: targetId, reason: 'retching and reeling' });
      return;
    }
  }
}

/** Conditional damage that stealth earns (Sneak Attack): what needs advantage or an ally. */
export const stealthEarns = (x: ConditionalDamage): boolean => x.when === 'advantage-or-ally';

/** Whether stealth means anything for this creature: an attack with something stealth earns, or a Nightshade's Unseen Hand. */
export function usesStealth(c: Pick<Creature, 'attacks' | 'traits'>): boolean {
  return !!c.traits?.nightshade || c.attacks.some((a) => (a.conditional ?? []).some(stealthEarns));
}

/** Whether a hit earns a feature's conditional damage: once a turn, and its condition. */
function earns(c: Ctx, x: ConditionalDamage, attacker: Creature, target: Creature, mode: RollMode, used: string[], natural: number, stealth = false): boolean {
  if (x.oncePerTurn && used.includes(x.id)) return false;
  if (x.vs && !x.vs.includes(target.creatureType)) return false;
  if (x.not?.includes(target.creatureType)) return false;
  if (x.natural20 && natural !== 20) return false;
  if (x.when === 'wounded') return target.hp < target.maxHp;
  if (x.when === 'bloodied') return target.hp < target.maxHp / 2;
  if (x.when === 'advantage-or-ally') return !!earnedBy(c, attacker, target, mode, stealth);
  return true;
}

/** What earns a hit its advantage-or-ally damage (Sneak Attack), or null. */
function earnedBy(c: Ctx, attacker: Creature, target: Creature, mode: RollMode, stealth: boolean): EarnedBy | null {
  /* From stealth (the table's call): earned, whatever else cancels the advantage. */
  if (stealth) return { by: 'stealth' };
  if (hindered(mode)) return null;
  if (favoured(mode)) return { by: 'advantage' };
  /* Another creature hostile to the target, able to act, within 5 ft of it; one the players can see, if there is one, as the log names it. */
  const beside = Object.values(board(c).creatures).filter(
    (o) => !o.ethereal && o.id !== attacker.id && o.id !== target.id && isHostile(o, target) && isAlive(o) && !isIncapacitated(o) && withinFt(o, target, 5),
  );
  const ally = beside.find((o) => !c.w.scene.tokens[o.id]?.hidden) ?? beside[0];
  return ally ? { by: 'ally', allyId: ally.id } : null;
}

/** Rolls one attack and its consequences. Turn order and action economy are the caller's business. */
/** An attack about to be rolled: the rules' advantage and the GM's ruling, Bracing Shot, and anyone guarding the target. Changes nothing. */
function prepareAttack(
  c: Ctx,
  attackerId: string,
  targetId: string,
  attackId: string | Attack,
  reaction: boolean,
  spellId: string | undefined,
  ruled: RollMode | null,
) {
  /* Cast from a Mirrorsoul's reflection: the spell attack is made from its space. */
  const b = board(c);
  const from = spellId && c.castFrom?.id === attackerId ? c.castFrom.pos : null;
  const ctx = attackContext(
    from ? { ...b, creatures: { ...b.creatures, [attackerId]: { ...b.creatures[attackerId]!, pos: { ...from } } } } : b,
    attackerId,
    targetId,
    attackId,
  );
  /* The GM's ruling on advantage stands over the rules'. */
  if (ruled) {
    ctx.mode = ruled;
    if (favoured(ruled)) ctx.advantage = [...ctx.advantage, `the GM ruled ${modeName(ruled)}`];
    if (hindered(ruled)) ctx.disadvantage = [...ctx.disadvantage, `the GM ruled ${modeName(ruled)}`];
    if (ruled === 'normal') {
      ctx.advantage = [];
      ctx.disadvantage = [];
    }
  }
  const t = view(c, targetId);
  const attacker = view(c, attackerId);
  /* Bracing Shot: a steadied ranged weapon attack hits more surely, and harder. */
  const brace = attacker.traits?.kengo?.bracingShot;
  const braced = !spellId && !reaction && !!brace && attacker.turn.braced && ctx.attack.kind === 'ranged';
  /* Flourish: its next attack roll this turn, a weapon's. */
  if (!spellId && !reaction && attacker.turn.poised) ctx.attack = { ...ctx.attack, toHit: ctx.attack.toHit + attacker.turn.poised };
  if (braced)
    ctx.attack = {
      ...ctx.attack,
      toHit: ctx.attack.toHit + brace!.toHit,
      damage: ctx.attack.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus + brace!.damage } : d)),
    };
  /* Someone who picked the target to guard (Protection, Guardian's Instinct): disadvantage, for their reaction. Not on an attack already at it. */
  let guard: Creature | undefined;
  if (!ruled && !hindered(ctx.mode) && isHostile(attacker, t)) {
    const b = board(c);
    guard = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .find(
        (g): g is Creature =>
          !!g?.traits?.guard &&
          g.guarding?.id === t.id &&
          g.id !== t.id &&
          g.id !== attacker.id &&
          !isHostile(g, t) &&
          isHostile(g, attacker) &&
          withinFt(g, g.traits.guard.near === 'target' ? t : attacker, 5) &&
          canReact(g),
      );
    if (guard) {
      ctx.disadvantage = [...ctx.disadvantage, `${guard.name}'s ${guard.traits!.guard!.name}`];
      ctx.mode = resolveMode(ctx.advantage.length, ctx.disadvantage.length);
    }
  }
  /* Escape the Horde: an opportunity attack on a Hunter who chose it rolls with disadvantage. */
  if (!ruled && reaction && t.traits?.hunt?.escapeHorde && c.w.scene.pending?.moverId === t.id) {
    ctx.disadvantage = [...ctx.disadvantage, 'Escape the Horde'];
    ctx.mode = resolveMode(ctx.advantage.length, ctx.disadvantage.length);
  }
  /* Stealth on: the attack comes from hiding, with advantage. */
  if (!ruled && attacker.effects.some((fx) => fx.mods.stealth)) {
    ctx.advantage = [...ctx.advantage, 'from stealth'];
    ctx.mode = resolveMode(ctx.advantage.length, ctx.disadvantage.length);
  }
  /* Mistwalk: the Fogwalker's first weapon attack out of the mist has advantage. */
  if (!ruled && !spellId && !reaction && attacker.effects.some((fx) => fx.mods.mistwalk)) {
    ctx.advantage = [...ctx.advantage, 'Mistwalk'];
    ctx.mode = resolveMode(ctx.advantage.length, ctx.disadvantage.length);
  }
  return { ctx, t, attacker, braced, guard };
}

/** A reaction's timeout from now, as the deadline a player's own roll waits until. */
function deadlineFrom(c: Ctx): number | null {
  const t = c.w.scene.settings.reactionTimeoutSec;
  return t == null ? null : c.now + t * 1000;
}

/**
 * A weapon attack its player rolls (Roll button or their own dice): it waits
 * for them, checked now as it will be rolled. The GM's attacks never wait.
 */
function waitForAttack(
  c: Ctx,
  a: Creature,
  targetId: string,
  attack: string | Attack,
  how: 'hasted' | 'offHand' | 'bonus' | 'nock' | 'flurry' | 'cleave' | null,
  ruled: RollMode | null,
  next?: AttackWait['next'],
): boolean {
  if (c.actor.role === 'gm' || rollBy(c.w.scene.settings, a.controller, 'attacks', !engineOn(c)) === 'engine') return false;
  const { ctx } = prepareAttack(c, a.id, targetId, attack, false, undefined, ruled);
  scene(c, {
    type: 'attack.waiting',
    wait: {
      attackerId: a.id,
      targetId,
      attack,
      name: ctx.attack.name,
      how,
      ...(next ? { next } : {}),
      ruled,
      mode: ctx.mode,
      stage: 'hit',
      deadline: deadlineFrom(c),
    },
  });
  return true;
}

/** Cleave: the second creature, next to the first, in the weapon's reach, and not the first. */
function cleaveTarget(c: Ctx, a: Creature, targetId: string, alsoId: string | undefined, attackId: string): string {
  const name = weaponEffect('cleave')?.name ?? 'Cleave';
  if (alsoId === undefined) return fail('invalid', `${name} strikes two creatures: pick a second, next to the first`);
  if (alsoId === targetId || alsoId === a.id) fail('invalid', `${name} strikes two different creatures`);
  const first = view(c, targetId);
  const other = view(c, alsoId);
  if (!withinFt(first, other, 5)) fail('invalid', `${other.name} is not next to ${first.name}`);
  attackContext(board(c), a.id, alsoId, attackId);
  return alsoId;
}

/** Cleave's second strike, once the first has settled: waiting for the player's dice, or rolled now. */
function followOn(c: Ctx, attackerId: string, next: NonNullable<AttackWait['next']>, ruled: RollMode | null) {
  const a = creatureOf(c.w, attackerId);
  const t = creatureOf(c.w, next.targetId);
  if (!a || !t || !isAlive(a) || a.death.dead || a.hp === 0 || !isAlive(t) || t.death.dead) return;
  try {
    attackContext(board(c), attackerId, next.targetId, next.attack);
  } catch (err) {
    if (err instanceof RuleError) return;
    throw err;
  }
  if (waitForAttack(c, view(c, attackerId), next.targetId, next.attack, 'cleave', ruled)) return;
  resolveAttack(c, attackerId, next.targetId, next.attack, false, undefined, 'cleave', ruled);
}

/** The attack waiting at this stage, for whoever controls the attacker; typed dice only where the player rolls by hand. */
function attackWaiting(c: Ctx, stage: AttackWait['stage'], typed: unknown): AttackWait {
  const w = c.w.scene.attackWait ?? fail('invalid', 'no attack is waiting');
  if (w.stage !== stage) fail('invalid', stage === 'hit' ? 'the attack is past its roll to hit' : 'roll to hit first');
  const a = view(c, w.attackerId);
  control(c, a);
  /* The GM never types dice in: rolling for a player's creature, the server rolls. */
  if (typed !== undefined && !mayType(c, a.controller, 'attacks')) fail('invalid', 'this attack is rolled on the server');
  return w;
}

/** The dice a hit's damage takes, part by part, as the player rolls them: doubled on a critical hit (and the extra die of Brutal Critical). */
function partsToRoll(c: Ctx, carry: HitCarry): NonNullable<AttackWait['parts']> {
  return hitParts(c, carry).map((p, i) => {
    let extra = carry.crit && i === 0 ? (carry.attack.critExtraDice ?? 0) : 0;
    let count = 0;
    const terms = parseDice(p.dice).flatMap((t) => {
      if (!('sides' in t)) return [];
      const n = (carry.crit && !t.keep ? t.count * 2 : t.count) + (t.keep ? 0 : extra);
      if (!t.keep) extra = 0;
      count += n;
      return [`${n}d${t.sides}`];
    });
    return { dice: terms.join('+'), count, type: p.type, bonus: p.bonus, ...(p.from ? { from: p.from } : {}) };
  });
}

/**
 * Whether the acting player may give their own dice for this roll: one the player rolls (never the server's, never the
 * GM's), where the GM has not switched entered dice off. They may always use the game dice instead.
 */
function mayType(c: Ctx, controller: string | null, kind: RollKind): boolean {
  return c.actor.role !== 'gm' && ownDice(c.w.scene.settings, controller, kind, !engineOn(c));
}

/**
 * The dice a player gave for one part of a roll (like 2d6+1d8): each die as it fell, or the part's total, spread over its
 * dice as evenly as it goes.
 */
function enteredDice(part: { dice: string }, given: unknown): number[] {
  const sides = parseDice(part.dice).flatMap((t) => ('sides' in t ? Array<number>(t.count).fill(t.sides) : []));
  if (typeof given === 'number') {
    const most = sides.reduce((n, x) => n + x, 0);
    if (!Number.isInteger(given) || given < sides.length || given > most) fail('invalid', `${part.dice} totals ${sides.length} to ${most}`);
    const out = sides.map(() => 1);
    let left = given - sides.length;
    while (left > 0)
      for (let k = 0; k < out.length && left > 0; k++)
        if (out[k]! < sides[k]!) {
          out[k]!++;
          left--;
        }
    return out;
  }
  if (!Array.isArray(given) || given.length !== sides.length) fail('invalid', `enter each die of ${part.dice}, or its total`);
  (given as unknown[]).forEach((n, k) => {
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > sides[k]!)
      fail('invalid', `each die is a whole number from 1 to its sides (d${sides[k]})`);
  });
  return given as number[];
}

/** The d20s a player typed for an attack: one, two with advantage or disadvantage, three with double. */
function typedRoll(natural: number[], mode: RollMode): D20Roll {
  const rolls = typedD20s(natural, d20Count(mode));
  return { mode, rolls: [...rolls], natural: keptD20(mode, rolls) };
}

/** How an attack is made, beyond the Attack action: each spends what it spends (scene.ts, attack.rolled). */
type How =
  | 'hasted'
  | 'followThrough'
  | 'whirlwind'
  | 'offHand'
  | 'bonus'
  | 'ballet'
  | 'cleave'
  | 'ricochet'
  | 'skewer'
  | 'volley'
  | 'nock'
  | 'flurry'
  | 'horde'
  | 'talent'
  | null;

function resolveAttack(
  c: Ctx,
  attackerId: string,
  targetId: string,
  attackId: string | Attack,
  reaction: boolean,
  spellId?: string,
  how: How = null,
  ruled: RollMode | null = null,
): 'hit' | 'crit' | 'miss' {
  const { outcome, carry } = attackToHit(c, attackerId, targetId, attackId, reaction, spellId, how, ruled);
  if (carry) attackDamage(c, carry);
  return outcome;
}

/** Rolls to hit (`natural`: the player's own d20s). On a hit, what it carries into its damage. */
function attackToHit(
  c: Ctx,
  attackerId: string,
  targetId: string,
  attackId: string | Attack,
  reaction: boolean,
  spellId: string | undefined,
  how: How,
  ruled: RollMode | null,
  natural?: number[],
  /** One roll for several targets (Skewer, Storm of Shafts): this natural d20, as it fell. */
  fixed?: number,
): { outcome: 'hit' | 'crit' | 'miss'; carry: HitCarry | null } {
  const { ctx, t, attacker, braced, guard } = prepareAttack(c, attackerId, targetId, attackId, reaction, spellId, ruled);
  /* Attacking a foe ends the attacker's own Sanctuary (and Tranquility). */
  if (attacker.id !== t.id && isHostile(attacker, t) && wardDc(attacker) !== null) breakWard(c, attackerId);
  /* Chaos Channeler: the caster's own spell attacks are critical hits on 2 less. */
  const chaos = !!spellId && !!attacker.traits?.chaosChanneler;
  if (chaos) ctx.attack = { ...ctx.attack, critOn: (ctx.attack.critOn ?? 20) - 2 };
  /* The Executioner: Heavy Hand once a turn, and Finishing Blow's die and wider crit on a foe below half its hit points. */
  const headsman = !spellId && ctx.attack.kind === 'melee' ? attacker.traits?.executioner : undefined;
  if (headsman) {
    const bloodied = t.hp < t.maxHp / 2;
    const die = /d\d+/.exec(ctx.attack.damage[0]?.dice ?? '')?.[0];
    ctx.attack = {
      ...ctx.attack,
      ...(headsman.finishing && bloodied ? { critOn: (ctx.attack.critOn ?? 20) - 1 } : {}),
      conditional: [
        ...(ctx.attack.conditional ?? []),
        { id: 'heavy-hand', name: 'Heavy Hand', dice: String(headsman.heavyHand), oncePerTurn: true },
        ...(headsman.finishing && bloodied && die ? [{ id: 'finishing-blow', name: 'Finishing Blow', dice: `1${die}` }] : []),
      ],
    };
  }
  /* A Fletchwarden's marked shaft on the string goes with its next bow shot: +1d8 for each shot (radiant for a Flare). */
  const nocked =
    !spellId && !reaction && shaftWeapon(ctx.attack) && (how === null || how === 'hasted' || how === 'nock')
      ? c.w.scene.combat?.turns[attackerId]?.nocked
      : undefined;
  const impact = { x: t.pos.x, y: t.pos.y };
  /* Crossbow Mechanic: a crossbow still holding its two bolts fires both. */
  const load = ctx.attack.doubleLoad && !spellId && c.w.scene.combat ? `${ctx.attack.id}${how === 'offHand' ? ':off' : ''}` : null;
  const doubled = !!load && !(c.w.scene.combat!.singleLoaded?.[attackerId] ?? []).includes(load);
  if (doubled) {
    const own = ctx.attack.damage[0];
    ctx.attack = {
      ...ctx.attack,
      toHit: ctx.attack.toHit - 2,
      damage: own ? [...ctx.attack.damage, { dice: own.dice, bonus: 0, type: own.type }] : ctx.attack.damage,
    };
  }
  if (guard) scene(c, { type: 'reaction.used', creatureId: guard.id, name: guard.traits!.guard!.name, forId: t.id, guard: true });
  /* Mirror Image: first a d20 for whether the attack goes to a duplicate, by how many are left. An attacker that can't see is not fooled. */
  const mirrorFx = t.effects.find((fx) => (fx.mods.images ?? 0) > 0 && (fx.endsAt === null || fx.endsAt > c.w.scene.clock));
  let mirror: { natural: number; needed: number; images: number; struck: boolean } | undefined;
  if (mirrorFx && attacker.id !== t.id && !attacker.conditions.includes('blinded')) {
    const images = mirrorFx.mods.images!;
    const needed = images >= 3 ? 6 : images === 2 ? 8 : 11;
    const natural = rollDice('1d20', c.rng).total;
    mirror = { natural, needed, images, struck: natural >= needed };
  }
  /* An Arrow-catching shield: +2 AC against ranged attacks. */
  /* Multiattack Defense: after this attacker's hit this turn, +4 AC against its other attacks. */
  const bracedAgainst = !!t.traits?.hunt?.multiDefense && (c.w.scene.combat?.turns[attackerId]?.usedOnce ?? []).includes(`braced:${t.id}`);
  const targetAc =
    (mirror?.struck ? 10 + abilityMod(t.abilities.dex) : t.ac) + (t.traits?.arrowCatching && ctx.attack.kind === 'ranged' ? 2 : 0) + (bracedAgainst ? 4 : 0);
  const roll: D20Roll =
    fixed !== undefined
      ? { mode: 'normal', rolls: [fixed], natural: fixed }
      : natural !== undefined
        ? typedRoll(natural, ctx.mode)
        : d20(c, attacker, ctx.mode);
  if (ctx.help) scene(c, { type: 'help.ended', helpId: ctx.help.id, reason: 'used' });
  const bonusDice = rollBonusDice(c, attacker.attackDice);
  let total = roll.natural + ctx.attack.toHit + bonusDice.reduce((n, b) => n + b.total, 0);
  let outcome: 'hit' | 'crit' | 'miss' =
    roll.natural >= Math.max(2, ctx.attack.critOn ?? 20) ? 'crit' : roll.natural === 1 ? 'miss' : total >= targetAc ? 'hit' : 'miss';
  /* The Fated Shaft: it cannot miss, and it strikes as a critical hit. */
  if (nocked?.fated) outcome = 'crit';
  /* Cutting Words: a bard's reaction takes its die off a hit that the die could turn into a miss. */
  let cut: { creatureId: string; die: string; roll: number } | undefined;
  const cutter = outcome === 'hit' && !ruled ? cuttingWords(c, attacker, t, total - targetAc) : undefined;
  if (cutter) {
    const die = cutter.traits!.inspiration!.die;
    cut = { creatureId: cutter.id, die, roll: rollDice(`1${die}`, c.rng).total };
    spendInspiration(c, cutter, 'Cutting Words');
    scene(c, { type: 'reaction.used', creatureId: cutter.id, name: 'Cutting Words', forId: t.id });
    total -= cut.roll;
    if (total < targetAc) outcome = 'miss';
  }
  /* Pas de Deux: the partner's die, on this attack roll whatever it is, and on the damage if it hits. */
  const partner = attacker.effects.find((fx) => fx.mods.partnered);
  const partnered = partner ? { die: partner.mods.partnered!, roll: rollDice(`1${partner.mods.partnered!}`, c.rng).total } : undefined;
  if (partnered) {
    total += partnered.roll;
    if (outcome === 'miss' && roll.natural !== 1 && total >= targetAc) outcome = 'hit';
  }
  /* Bardic Inspiration: the attacker's die, on a miss (not a natural 1) that the die could still turn into a hit. */
  const muse = outcome === 'miss' && roll.natural !== 1 ? inspiredBy(attacker, targetAc - total) : undefined;
  let inspired: { creatureId: string; die: string; roll: number } | undefined;
  if (muse) {
    inspired = { creatureId: muse.caster.id, die: muse.mods.inspired!, roll: rollDice(`1${muse.mods.inspired!}`, c.rng).total };
    total += inspired.roll;
    if (total >= targetAc) outcome = 'hit';
  }
  /* Guiding Star: a paladin's reaction and Channel Divinity add its bonus to an ally's miss (not a natural 1) that it turns into a hit. */
  const star = outcome === 'miss' && roll.natural !== 1 && !ruled && !mirror?.struck ? guidingStar(c, attacker, t, targetAc - total) : undefined;
  let guided: { creatureId: string; bonus: number } | undefined;
  if (star) {
    guided = { creatureId: star.id, bonus: star.traits!.guidingStar!.bonus };
    scene(c, { type: 'reaction.used', creatureId: star.id, name: 'Guiding Star', forId: attacker.id });
    live(c, star.id, {
      type: 'uses.spent',
      targetId: star.id,
      featureId: 'channel-divinity',
      used: (star.usesSpent?.['channel-divinity'] ?? 0) + 1,
      reason: 'Guiding Star',
    });
    total += guided.bonus;
    outcome = 'hit';
  }
  if (outcome === 'hit' && ctx.autoCrit) outcome = 'crit';
  /* The talents ruleset: a decoy struck, a turned mind. */
  const tricked = !!ctx.attack.talent && talents.fooled(table(c), attacker, t);
  if (tricked) outcome = 'miss';
  /* Adamantine armor: a critical hit on it is a normal hit. */
  if (outcome === 'crit' && t.traits?.adamantine) outcome = 'hit';
  if (attacker.raging !== undefined && isHostile(attacker, t)) feedRage(c, attacker.id);
  /* Extra damage that only sometimes applies (Sneak Attack): which of it this hit earns. */
  const used = c.w.scene.combat?.turns[attackerId]?.usedOnce ?? [];
  /* Stealth: spent by this attack roll, hit or miss; a hit earns what stealth earns. */
  const hiding = attacker.effects.find((fx) => fx.mods.stealth);
  if (hiding) loseEffect(c, attackerId, hiding.id, 'attacked from stealth', true);
  const extras = outcome === 'miss' ? [] : (ctx.attack.conditional ?? []).filter((x) => earns(c, x, attacker, t, ctx.mode, used, roll.natural, !!hiding));
  const reason = extras.some(stealthEarns) ? earnedBy(c, attacker, t, ctx.mode, !!hiding) : null;
  scene(c, {
    type: 'attack.rolled',
    attackerId,
    targetId,
    attackId: ctx.attack.id,
    reaction,
    ...(spellId ? { spellId } : {}),
    ...(how ? { [how]: true } : {}),
    ...(braced ? { braced } : {}),
    ...(ctx.highGround ? { highGround: ctx.highGround } : {}),
    ...(bonusDice.length ? { bonusDice } : {}),
    roll,
    toHit: ctx.attack.toHit,
    total,
    targetAc,
    outcome,
    advantage: ctx.advantage,
    disadvantage: ctx.disadvantage,
    ...(ctx.notes?.length ? { notes: ctx.notes } : {}),
    ...(extras.length ? { extras: extras.map((x) => x.id) } : {}),
    ...(reason ? { why: Object.fromEntries(extras.filter(stealthEarns).map((x) => [x.id, reason])) } : {}),
    ...(mirror ? { mirror } : {}),
    ...(ctx.song ? { song: ctx.song } : {}),
    ...(natural !== undefined ? { entered: true } : {}),
    ...(doubled ? { doubleLoaded: load! } : {}),
    ...(chaos && roll.natural === 1 ? { backfire: true } : {}),
    ...(cut ? { cut } : {}),
    ...(inspired ? { inspired } : {}),
    ...(partnered ? { partnered } : {}),
    ...(guided ? { guided } : {}),
    ...(nocked ? { shots: [...nocked.shots], ...(nocked.fated ? { fated: true } : {}) } : {}),
  });
  if (ctx.attack.talent) talents.rolled(table(c), attacker, t, ctx.attack, outcome !== 'miss');
  if (muse) loseEffect(c, attackerId, muse.id, INSPIRATION_SPENT);
  if (partner) loseEffect(c, attackerId, partner.id, INSPIRATION_SPENT);
  /* Chaos Channeler: a natural 1 turns the spell on its caster, 1d4 force for each of its levels. */
  if (chaos && roll.natural === 1) {
    const dice = `${Math.max(1, spell(spellId!)?.level ?? 1)}d4`;
    dealDamage(c, attackerId, attackerId, rollDamage(c, attacker, [{ dice, bonus: 0, type: 'force' }], false), false);
  }
  /* Guiding Bolt's light: spent by the first attack against it, hit or miss. */
  for (const fx of t.effects) if (fx.mods.guided) loseEffect(c, targetId, fx.id, 'an attack used it');
  /* Shimmery Barbs: each half is spent by its own roll, the attacker's edge and the target's ward. */
  spendHalf(c, attackerId, 'edge', 'its attack used it');
  spendHalf(c, targetId, 'ward', 'an attack against it used it');
  /* Rattle: spent by the rattled creature's next attack roll. */
  for (const fx of attacker.effects) if (fx.mods.rattled) loseEffect(c, attackerId, fx.id, 'its attack used it');
  /* Dazzling Shell: so is the glare. */
  for (const fx of attacker.effects) if (fx.mods.dazzled) loseEffect(c, attackerId, fx.id, 'its attack used it');
  /* Mistwalk: spent by the weapon attack it favoured, hit or miss. */
  const mist = !spellId && !reaction ? attacker.effects.find((fx) => fx.mods.mistwalk) : undefined;
  if (mist) loseEffect(c, attackerId, mist.id, 'its attack used it', true);
  /* Invisibility ends with the attack (a spell's attacks end it once the spell is cast). */
  if (!spellId) for (const fx of attacker.effects) if (fx.mods.untilActs) loseEffect(c, attackerId, fx.id, `${attacker.name} attacked`);
  /* An attack on a duplicate harms no one; a hit destroys the duplicate. */
  if (mirror?.struck) {
    if (outcome !== 'miss') {
      loseEffect(c, targetId, mirrorFx!.id, 'a duplicate was destroyed');
      if (mirror.images > 1)
        gainEffect(c, targetId, { ...structuredClone(mirrorFx!), id: `${mirrorFx!.id}-`, mods: { ...mirrorFx!.mods, images: mirror.images - 1 } });
    }
    if (nocked) shaftsLand(c, attackerId, targetId, ctx.attack.id, nocked.shots, false, roll.natural, impact);
    return { outcome: 'miss', carry: null };
  }
  if (outcome === 'miss') {
    riposte(c, t.id, attackerId, ctx.attack);
    if (nocked) shaftsLand(c, attackerId, targetId, ctx.attack.id, nocked.shots, false, roll.natural, impact);
    return { outcome, carry: null };
  }
  const shaftDice = (nocked?.shots ?? []).map((s) => ({
    dice: '1d8',
    type: s === 'flare' ? ('radiant' as const) : (ctx.attack.damage[0]?.type ?? 'piercing'),
  }));
  /* Multiattack Defense: a hit on its own turn braces the Hunter against this attacker's others. */
  if (t.traits?.hunt?.multiDefense && attackerId !== t.id && c.w.scene.combat?.order[c.w.scene.combat.turnIndex] === attackerId && !bracedAgainst)
    scene(c, { type: 'defense.braced', creatureId: attackerId, targetId: t.id });
  const mistDice = mist ? [{ dice: '1d6', type: ctx.attack.damage[0]?.type ?? ('piercing' as const) }] : [];
  return {
    outcome,
    carry: {
      attackerId,
      targetId,
      attack: ctx.attack,
      extras: extras.map((x) => x.id),
      crit: outcome === 'crit',
      ...(favoured(roll.mode) ? { advantaged: true } : {}),
      ...(hiding ? { fromStealth: true } : {}),
      ...(spellId ? { spellId } : {}),
      ...(partnered ? { bonusDamage: partnered.roll } : {}),
      ...(star || shaftDice.length || mistDice.length
        ? { extraDice: [...(star ? [{ dice: star.traits!.guidingStar!.dice, type: 'radiant' as const }] : []), ...shaftDice, ...mistDice] }
        : {}),
      ...(nocked ? { shaft: { shots: [...nocked.shots], natural: roll.natural, impact } } : {}),
      ...(how === 'flurry' && attacker.traits?.monk?.openHand ? { technique: attacker.turn.technique ?? 'topple' } : {}),
      ...(venomOf(c, attacker, ctx.attack, spellId) ? { venom: venomOf(c, attacker, ctx.attack, spellId)! } : {}),
    },
  };
}

/** Venom Fang on an unarmed hit: free in Thousand Fangs; else readied, once a turn, with 1 ki to spend. */
function venomOf(c: Ctx, a: Creature, attack: Attack, spellId: string | undefined): 'ki' | 'free' | null {
  if (spellId || attack.id !== 'unarmed' || !a.traits?.serpent?.venom) return null;
  if (c.fangs === a.id) return 'free';
  return a.effects.some((fx) => fx.mods.venomReady) && !a.turn.venomed && kiLeft(a) >= 1 ? 'ki' : null;
}

/** Eldritch Curse: what more force damage this caster's spells deal, to each creature they damage. */
function curseOn(c: Ctx, casterId: string): number {
  const fxs = vitalsOf(c, casterId)?.effects ?? [];
  return fxs.reduce((n, fx) => n + (fx.mods.curse && (fx.endsAt === null || fx.endsAt > c.w.scene.clock) ? fx.mods.curse : 0), 0);
}

/** Eldritch Curse's force damage, as a rolled part added to a spell's damage on one creature. */
function curseParts(c: Ctx, casterId: string): RolledDamage[] {
  const n = curseOn(c, casterId);
  return n ? [{ type: 'force', dice: '', rolls: [], bonus: n, raw: n }] : [];
}

/** A hit's damage, before Reduce's 1d4 off: the attack's own, what the hit earned, and what effects add to a weapon hit. */
function hitParts(c: Ctx, carry: HitCarry): DamagePart[] {
  const { attackerId, targetId, spellId } = carry;
  const ctx = { attack: carry.attack };
  const t = view(c, targetId);
  const attacker = view(c, attackerId);
  const extras = (carry.attack.conditional ?? []).filter((x) => carry.extras.includes(x.id));
  const own = ctx.attack.damage[0]?.type;
  /* Hunter's Mark: the attacker's weapon hits on a creature it marked deal more, of the weapon's own type. */
  const me = refOf(c, attackerId);
  const marks = spellId ? [] : t.effects.filter((fx) => fx.mods.mark && fx.caster.id === me.id && fx.caster.sceneId === me.sceneId);
  /* Branding Smite: the attacker's next weapon hit deals more, radiant. */
  const smite = spellId ? undefined : attacker.effects.find((fx) => fx.mods.smite);
  const divine = divineSmite(attacker, t, carry);
  /* Grim Tally: 1d4 for each of the attacker's marks on the target, on a melee weapon hit, up to its limit. */
  const tallyMax = !spellId && ctx.attack.kind === 'melee' ? (attacker.traits?.executioner?.tallyMax ?? 0) : 0;
  const tally = tallyMax ? Math.min(tallyMax, tallyOf(t, me)) : 0;
  /* Mask of the Myrmidon: more on each attack hit, added to the attack's own damage; Pas de Deux's die too. */
  const rally = (attacker.rallied ?? 0) + (carry.bonusDamage ?? 0);
  return [
    ...ctx.attack.damage.map((d, k) => ({ ...d, bonus: d.bonus + (k === 0 ? rally : 0), from: ctx.attack.name })),
    ...extras.filter((x) => !x.wound).map((x) => ({ dice: x.dice, bonus: 0, type: x.type ?? own ?? 'bludgeoning', from: x.name })),
    ...marks.map((fx) => ({ dice: fx.mods.mark!, bonus: 0, type: own ?? 'bludgeoning', from: fx.name })),
    ...(tally ? [{ dice: `${tally}d4`, bonus: 0, type: own ?? ('bludgeoning' as const), from: 'Grim Tally' }] : []),
    /* A Sigil Knight's lit sigils: 1d4 of each one's element on a weapon hit. */
    ...(spellId ? [] : (attacker.sigils ?? []).map((g) => ({ dice: '1d4', bonus: 0, type: SIGIL_ELEMENT[g], from: 'Sigil' }))),
    /* Eldritch Curse: the caster's spell hits deal more force. */
    ...(spellId && curseOn(c, attackerId) ? [{ dice: '0', bonus: curseOn(c, attackerId), type: 'force' as const, from: 'Eldritch Curse' }] : []),
    ...(smite ? [{ dice: smite.mods.smite!, bonus: 0, type: 'radiant' as const, from: smite.name }] : []),
    /* Divine Smite, readied: its slot's radiant dice. */
    ...(divine ? [{ dice: divine.dice, bonus: 0, type: 'radiant' as const, from: 'Divine Smite' }] : []),
    /* Nightshade Oil on the blade: 2d6 poison. */
    ...(coatOf(attacker, carry)?.mods.coating === 'oil' ? [{ dice: '2d6', bonus: 0, type: 'poison' as const, from: 'Nightshade Oil' }] : []),
    /* Bring It Down, readied: 2d8 more of the weapon's own. */
    ...(bringingDown(attacker, carry) ? [{ dice: '2d8', bonus: 0, type: own ?? ('piercing' as const), from: 'Bring It Down' }] : []),
    /* Guiding Star's light on the hit it made. */
    ...(carry.extraDice ?? []).map((d) => ({ dice: d.dice, bonus: 0, type: d.type })),
    /* Venom Fang: 2d6 poison on the unarmed hit that carries it. */
    ...(carry.venom ? [{ dice: '2d6', bonus: 0, type: 'poison' as const, from: 'Venom Fang' }] : []),
    /* Rage: more on a Strength melee weapon hit. */
    ...(!spellId && attacker.raging && ctx.attack.kind === 'melee' && (ctx.attack.ability ?? 'str') === 'str'
      ? [{ dice: '0', bonus: attacker.raging, type: own ?? ('bludgeoning' as const), from: 'Rage' }]
      : []),
    /* Verse of Valor: 1d4 more thunder on a weapon hit. */
    ...(!spellId && attacker.verses?.includes('valor') ? [{ dice: '1d4', bonus: 0, type: 'thunder' as const, from: 'Verse of Valor' }] : []),
    /* Enlarged: 1d4 more on a weapon hit. */
    ...(!spellId && attacker.resize === 'enlarge' ? [{ dice: '1d4', bonus: 0, type: own ?? ('bludgeoning' as const), from: 'Enlarged' }] : []),
    /* Divine Favor: more on each weapon hit. */
    ...(spellId
      ? []
      : attacker.effects.filter(
          (fx) => fx.mods.hitDice && (!fx.mods.hitDice.melee || ctx.attack.kind === 'melee') && (fx.endsAt === null || fx.endsAt > c.w.scene.clock),
        )
    ).map((fx) => ({
      dice: fx.mods.hitDice!.dice,
      bonus: 0,
      type: fx.mods.hitDice!.type,
      from: fx.name,
    })),
  ];
}

/** A hit's damage, then what follows it (Branding Smite, Fire Shield, the attack's riders). `dice`: the player's own, part by part. */
function attackDamage(c: Ctx, carry: HitCarry, dice?: number[][]) {
  const { attackerId, targetId, spellId, crit } = carry;
  const ctx = { attack: carry.attack };
  const t = view(c, targetId);
  const attacker = view(c, attackerId);
  const smite = spellId ? undefined : attacker.effects.find((fx) => fx.mods.smite);
  const divine = divineSmite(attacker, t, carry);
  const hpBefore = t.hp;
  const parts = hitParts(c, carry);
  /* Reduced: 1d4 less on a weapon hit, taken off the weapon's own damage (it still deals at least 1). */
  if (!spellId && attacker.resize === 'reduce' && parts[0]) {
    const less = rollDice('1d4', c.rng).total;
    parts[0] = { ...parts[0], bonus: parts[0].bonus - less };
  }
  /* Ray of Enfeeblement: a weapon attack made with Strength deals half damage. */
  const strength = (ctx.attack.ability ?? (ctx.attack.kind === 'melee' ? 'str' : 'dex')) === 'str';
  const weak = !spellId && attacker.weakened && strength;
  /* Bronze Body: the target's reaction and 1 ki take 1d10 + Wis off a melee hit, and ring it back on the attacker as thunder. */
  const bronze =
    !spellId &&
    carry.attack.kind === 'melee' &&
    t.traits?.ironBell?.bronze &&
    attacker.id !== t.id &&
    isHostile(t, attacker) &&
    kiLeft(t) >= 1 &&
    autoReady(c, t, 'bronze-body');
  if (bronze) {
    scene(c, { type: 'reaction.used', creatureId: t.id, name: 'Bronze Body', forId: null });
    spendKi(c, t, 1, 'Bronze Body');
  }
  /* Deflect Missiles: the target's reaction takes 1d10 + Dex + monk level off a ranged weapon hit. */
  const deflect = !spellId && carry.attack.kind === 'ranged' && t.traits?.monk?.deflect && attacker.id !== t.id && autoReady(c, t, 'deflect-missiles');
  if (deflect) scene(c, { type: 'reaction.used', creatureId: t.id, name: 'Deflect Missiles', forId: null });
  /* Uncanny Dodge: the target's reaction halves the hit. */
  const dodge = !deflect && !bronze && t.traits?.uncannyDodge && attacker.id !== t.id && autoReady(c, t, 'uncanny-dodge');
  if (dodge) scene(c, { type: 'reaction.used', creatureId: t.id, name: 'Uncanny Dodge', forId: null });
  const halve = weak || !!dodge || !!carry.attack.talent?.half;
  if (parts.length) {
    /* The player's own dice, typed in, part by part: they stand in for the server's (a reroll of low dice is theirs to make). */
    const flat = dice?.flat();
    let k = 0;
    const typed: Ctx = flat
      ? {
          ...c,
          rng: {
            int: (sides) => {
              const n = flat[k++];
              if (n === undefined || !Number.isInteger(n) || n < 1 || n > sides) fail('invalid', `each die is a whole number from 1 to its sides (d${sides})`);
              return n!;
            },
          },
        }
      : c;
    let records = rollDamage(typed, t, parts, crit, flat ? { ...ctx.attack, rerollBelow: undefined, empower: undefined } : ctx.attack, halve);
    if (flat && k !== flat.length) fail('invalid', `${flat.length - k} dice too many`);
    /* Ki-Empowered Strikes (house rule): an unarmed strike's bludgeoning ignores resistance. */
    if (attacker.traits?.monk?.empowered && carry.attack.id === 'unarmed')
      records = records.map((p) => (p.modifier === 'resisted' && p.type === 'bludgeoning' ? { ...p, applied: p.raw, modifier: 'none' as const } : p));
    if (deflect) records = deflectMissile(c, t, records);
    let rung = 0;
    if (bronze) {
      const before = records.reduce((n, p) => n + p.applied, 0);
      records = cutDamage(records, rollDice('1d10', c.rng).total + t.traits!.ironBell!.bronze!.amount);
      rung = before - records.reduce((n, p) => n + p.applied, 0);
    }
    /* The talents ruleset: the target's armour takes its share. */
    const worn = carry.attack.talent ? talents.soaked(table(c), t, carry.attack, records) : null;
    if (worn) records = worn.records;
    if (spellId) spellHurts(c, attackerId, targetId, records, crit);
    else dealDamage(c, attackerId, targetId, records, crit, false, worn?.armour);
    if (carry.attack.talent)
      talents.landed(
        table(c),
        attackerId,
        targetId,
        carry.attack,
        crit,
        records.reduce((n, p) => n + p.applied, 0),
      );
    if (bronze) ringBack(c, targetId, attackerId, rung);
    if (deflect && records.every((p) => p.applied === 0)) throwBack(c, targetId, attackerId, carry.attack);
    mothToFlame(c, attackerId, targetId);
    /* Life-stealing: as many temporary hit points as its necrotic dealt (they do not add up: the more is kept). */
    const earned = (carry.attack.conditional ?? []).filter((x) => carry.extras.includes(x.id) && !x.wound);
    const steal = earned.findIndex((x) => x.lifeSteal);
    const got = steal >= 0 ? (records[carry.attack.damage.length + steal]?.applied ?? 0) : 0;
    const me = got ? creatureOf(c.w, attackerId) : undefined;
    if (me && got > me.tempHp) live(c, attackerId, { type: 'tempHp.gained', targetId: attackerId, before: me.tempHp, after: got, source: 'Life-stealing' });
  }
  /* A weapon effect's hit: a push, a fall, a bleeding wound, a rattled foe. */
  if (carry.attack.weaponFx && !spellId) weaponFxHit(c, attackerId, targetId, carry.attack);
  /* Wounding: the hit leaves a wound (once a turn). */
  if ((carry.attack.conditional ?? []).some((x) => x.wound && carry.extras.includes(x.id))) wound(c, attackerId, targetId);
  if (smite) brand(c, attackerId, targetId, smite);
  /* Weight of the Vow: the hit that earned its necrotic drags the target's feet until the end of its next turn. */
  const weighed = carry.extras.includes('weight-of-the-vow') ? creatureOf(c.w, targetId) : undefined;
  if (weighed && isAlive(weighed) && !weighed.death.dead) vowWeighs(c, attackerId, weighed);
  /* Stunning Strike: a melee weapon hit spends the ki; the target saves or is stunned until the end of the monk's next turn. */
  const stun = !spellId && carry.attack.kind === 'melee' ? attacker.effects.find((fx) => fx.mods.stunningStrike) : undefined;
  if (stun) stunningStrike(c, view(c, attackerId), targetId, stun.id);
  if (carry.venom) venomFang(c, view(c, attackerId), targetId, carry.venom);
  if (carry.technique) openHand(c, view(c, attackerId), targetId, carry.technique);
  if (!spellId && carry.attack.id === 'unarmed' && attacker.traits?.ironBell?.resonance) ring(c, attackerId, targetId);
  /* Wyrmstalker and Fogwalker: Bring It Down, Scale-Splitter, Ghost Shot. */
  if (!spellId) huntOnHit(c, attackerId, targetId, carry, bringingDown(attacker, carry));
  /* Nightshade: the coating on the blade goes into the wound. */
  if (!spellId) coatingOnHit(c, attackerId, targetId, carry);
  /* Divine Smite: the hit spends the readied slot. */
  if (divine) {
    live(c, attackerId, { type: 'slot.used', targetId: attackerId, level: divine.level });
    loseEffect(c, attackerId, divine.effectId, 'the smite struck', true);
  }
  /* Repelling Blast: the hit shoves a Large or smaller creature straight away from the caster. */
  const repel = spellId && attacker.traits?.repel?.spells.includes(spellId) ? attacker.traits.repel : null;
  const shoved = repel ? creatureOf(c.w, targetId) : null;
  if (repel && shoved && shoved.sizeFt <= 10) {
    const from = c.castFrom?.id === attackerId ? c.castFrom.pos : attacker.pos;
    const p = pushTo(board(c), shoved, from, repel.ft);
    if (p.ft > 0 || p.stoppedBy) scene(c, { type: 'pushed', creatureId: targetId, from: { ...shoved.pos }, to: p.to, ft: p.ft, stoppedBy: p.stoppedBy });
  }
  /* Crashing Wave (Tide Domain): the once-a-turn cold hit drives a Large or smaller target 5 ft; stopped by something hard, it falls prone, and a creature it hits takes 1d8 bludgeoning. */
  const washed = !spellId && carry.extras.includes('crashing-wave') ? creatureOf(c.w, targetId) : null;
  if (washed && washed.sizeFt <= 10 && isAlive(washed) && !washed.death.dead) {
    const p = pushTo(board(c), washed, attacker.pos, 5);
    if (p.ft > 0 || p.stoppedBy) scene(c, { type: 'pushed', creatureId: targetId, from: { ...washed.pos }, to: p.to, ft: p.ft, stoppedBy: p.stoppedBy });
    if (p.hard) {
      const down = creatureOf(c.w, targetId);
      if (down && isAlive(down) && !down.death.dead) addCondition(c, down, 'prone', attackerId);
      const into = p.into ? creatureOf(c.w, p.into) : null;
      if (into && isAlive(into) && !into.death.dead)
        dealDamage(c, attackerId, into.id, rollDamage(c, into, [{ dice: '1d8', bonus: 0, type: 'bludgeoning' }], false), false);
    }
  }
  /* Paralysis of Choice (Crossroads Domain): the once-a-turn force hit leaves the target unable to move on its next turn. */
  const stuck = !spellId && carry.extras.includes('paralysis-of-choice') ? creatureOf(c.w, targetId) : null;
  if (stuck && isAlive(stuck) && !stuck.death.dead) {
    const fight = !!c.w.scene.combat && stuck.inCombat;
    gainEffect(c, targetId, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-choice-${targetId}`,
      spellId: 'paralysis-of-choice',
      name: 'Paralysis of Choice',
      caster: refOf(c, attackerId),
      concentration: false,
      conditions: [],
      mods: { speedTimes: 0 },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: fight ? null : c.w.scene.clock + 6,
      tickOn: null,
      untilTurnEnd: fight ? turnMark(c) : null,
    });
  }
  /* Shared Flame (Hearth Domain): the once-a-turn fire hit warms the striker with 1d8 temporary hit points. */
  if (!spellId && carry.extras.includes('shared-flame')) {
    const me = view(c, attackerId);
    const n = rollDice('1d8', c.rng).total;
    if (isAlive(me) && !me.death.dead && n > me.tempHp)
      live(c, attackerId, { type: 'tempHp.gained', targetId: attackerId, before: me.tempHp, after: n, source: 'Shared Flame' });
  }
  /* Fire Shield: a melee hit from within 5 ft burns (or chills) the attacker back. */
  const shield = t.effects.find((fx) => fx.mods.retaliate && (fx.endsAt === null || fx.endsAt > c.w.scene.clock));
  const struck = view(c, attackerId);
  if (shield && ctx.attack.kind === 'melee' && withinFt(struck, t, 5) && isAlive(struck) && !struck.death.dead) {
    const back = shield.mods.retaliate!;
    dealDamage(c, targetId, attackerId, rollDamage(c, struck, [{ dice: back.dice, bonus: 0, type: back.type }], false), false);
  }
  /* Scales of the Wyrm: a melee hit from within 5 ft scorches the attacker. */
  const scales = t.traits?.retaliate;
  const scorched = view(c, attackerId);
  if (scales && ctx.attack.kind === 'melee' && withinFt(scorched, t, 5) && isAlive(scorched) && !scorched.death.dead)
    dealDamage(c, targetId, attackerId, rollDamage(c, scorched, [{ dice: '0', bonus: scales.amount, type: scales.type }], false), false);
  /* Living Conductor: a raging Stormborn struck in melee from within 5 ft shocks the attacker for its rage bonus. */
  const conductor = creatureOf(c.w, targetId);
  const shocked = creatureOf(c.w, attackerId);
  if (
    conductor?.traits?.livingConductor &&
    conductor.raging &&
    shocked &&
    ctx.attack.kind === 'melee' &&
    attackerId !== targetId &&
    withinFt(shocked, conductor, 5) &&
    isAlive(shocked) &&
    !shocked.death.dead
  )
    dealDamage(c, targetId, attackerId, rollDamage(c, shocked, [{ dice: '0', bonus: conductor.raging, type: 'lightning' }], false), false);
  /* Arc Strike: once a turn, a raging Stormborn's melee weapon hit leaps on to the nearest other foe within 10 ft of the target. */
  if (!spellId && ctx.attack.kind === 'melee') arcStrike(c, attackerId, targetId);
  /* Battering Ram: once a turn, a raging Siegebreaker's heavy melee weapon hit may drive the target back. */
  if (!spellId && ctx.attack.kind === 'melee' && ctx.attack.heavy) batteringRam(c, attackerId, targetId);
  /* Sunstrike: once a turn, a raging Sunforged's melee weapon hit sets the target glowing. */
  if (!spellId && ctx.attack.kind === 'melee') sunstrike(c, attackerId, targetId);
  /* A Sigil Knight's lit sigils: each one's touch on the creature hit. */
  if (!spellId) sigilTouch(c, attackerId, targetId);
  /* The Executioner: a mark, then Reap, Cleave and Momentum. */
  if (!spellId && ctx.attack.kind === 'melee') executionerHit(c, attackerId, targetId, ctx.attack.id, hpBefore, crit, ctx.attack.damage[0]?.type ?? 'slashing');
  /* A Fletchwarden's marked shaft: what its shots do where it struck. */
  if (carry.shaft) shaftsLand(c, attackerId, targetId, ctx.attack.id, carry.shaft.shots, true, carry.shaft.natural, carry.shaft.impact);
  /* A wizard's school: Refraction, Dazzling Shell, Seen It Before. */
  schoolOnHit(c, attackerId, targetId, ctx.attack, spellId);
  const rider = ctx.attack.onHit;
  /* A hit that destroyed a summoned or bonded creature took it off the map: no rider to follow. */
  if (!creatureOf(c.w, targetId)) return;
  const after = view(c, targetId);
  /* More damage on a failed save (venom), rolled now, halved on a success when the rider says so. */
  if (rider?.damage?.length && isAlive(after) && !after.death.dead) {
    const damage = rider.damage.map((d) => {
      const r = rollDice(d.dice, c.rng);
      return { type: d.type, dice: d.dice, rolls: keptRolls(r), bonus: d.bonus, raw: Math.max(0, r.total + d.bonus) };
    });
    requestSave(c, after, rider.save.ability, rider.save.dc, `${ctx.attack.name}: ${rider.damage.map((d) => d.type).join(' and ')}`, attackerId, {
      op: 'spell',
      damage,
      half: rider.half ?? false,
      effect: null,
    });
  }
  const cond = rider?.condition;
  const later = view(c, targetId);
  if (rider && cond && isAlive(later) && !later.death.dead && !later.conditions.includes(cond) && !later.conditionImmune.includes(cond))
    requestSave(c, later, rider.save.ability, rider.save.dc, `${ctx.attack.name}: ${cond}`, attackerId, {
      op: 'condition',
      condition: cond,
    });
}

/** A Defender to share an ally's wounds: conscious, within 10 ft of it, on its side, and not the one that hurt it. */
function woundSharer(c: Ctx, src: Creature, targetId: string): Creature | undefined {
  const t = creatureOf(c.w, targetId);
  if (!t || t.hp === 0 || t.summon) return undefined;
  const b = board(c);
  return c.w.scene.tokenOrder
    .map((id) => b.creatures[id])
    .find(
      (g): g is Creature =>
        !!g?.traits?.defender?.sharedWounds &&
        g.id !== targetId &&
        g.id !== src.id &&
        g.side === t.side &&
        t.side !== 'neutral' &&
        isAlive(g) &&
        !g.death.dead &&
        g.hp > 0 &&
        !isIncapacitated(g) &&
        withinFt(g, t, 10),
    );
}

/** Last Stand: held at 1 hit point, a use spent; until its next turn ends, foes within 30 ft can attack no one else. */
/** Phoenix Seed: the druid rises in flame, a use spent; every enemy within 10 ft takes 2d8 fire. */
function phoenixRises(c: Ctx, t: Creature) {
  live(c, t.id, { type: 'uses.spent', targetId: t.id, featureId: 'phoenix-seed', used: (t.usesSpent?.['phoenix-seed'] ?? 0) + 1, reason: 'Phoenix Seed' });
  scene(c, { type: 'phoenix.rose', creatureId: t.id });
  const me = view(c, t.id);
  const b = board(c);
  for (const id of c.w.scene.tokenOrder) {
    const x = b.creatures[id];
    if (!x || x.id === me.id || x.ethereal || !isHostile(me, x) || !isAlive(x) || x.death.dead || !withinFt(me, x, 10)) continue;
    dealDamage(c, me.id, x.id, rollDamage(c, x, [{ dice: '2d8', bonus: 0, type: 'fire' }], false), false);
  }
}

function lastStand(c: Ctx, t: Creature) {
  live(c, t.id, { type: 'uses.spent', targetId: t.id, featureId: 'last-stand', used: (t.usesSpent?.['last-stand'] ?? 0) + 1, reason: 'Last Stand' });
  scene(c, { type: 'stand.taken', creatureId: t.id });
  gainEffect(c, t.id, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-stand`,
    spellId: 'last-stand',
    name: 'Last Stand',
    caster: refOf(c, t.id),
    concentration: false,
    conditions: [],
    mods: { lastStand: true },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: c.w.scene.clock + 12,
    tickOn: null,
    untilTurnEnd: turnMark(c),
  });
}

/** Last Stand: the Defender, holding the line within 30 ft of `attacker`, that it must attack instead of `targetId`. */
export function standingFor(b: Board, attacker: Creature, targetId: string): Creature | undefined {
  return Object.values(b.creatures).find(
    (d) =>
      d.id !== targetId &&
      d.id !== attacker.id &&
      d.lastStand &&
      isHostile(attacker, d) &&
      isAlive(d) &&
      !d.death.dead &&
      d.hp > 0 &&
      withinFt(attacker, d, 30),
  );
}

/** A paladin ready to bear an ally's wounds: within 30 ft of it, friendly to it, its reaction and a Channel Divinity use left. */
function woundBearer(c: Ctx, src: Creature, targetId: string): Creature | undefined {
  const t = creatureOf(c.w, targetId);
  if (!t || t.hp === 0) return undefined;
  const b = board(c);
  return c.w.scene.tokenOrder
    .map((id) => b.creatures[id])
    .find(
      (g): g is Creature =>
        !!g?.traits?.bearWounds &&
        g.id !== targetId &&
        g.id !== src.id &&
        !isHostile(g, t) &&
        withinFt(g, t, 30) &&
        (g.usesSpent?.['channel-divinity'] ?? 0) < (g.divinityMax ?? 0) &&
        autoReady(c, g, 'bear-wounds'),
    );
}

/** Scourged Zeal: hurt, its melee weapon hits deal more until the end of its next turn. */
function scourge(c: Ctx, t: Creature) {
  const inFight = !!c.w.scene.combat && t.inCombat;
  const mark = inFight ? turnMark(c) : null;
  const old = t.effects.find((fx) => fx.spellId === 'scourged-zeal');
  if (old && inFight && old.untilTurnEnd === mark) return;
  if (old) loseEffect(c, t.id, old.id, 'hurt again');
  gainEffect(c, t.id, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-zeal`,
    spellId: 'scourged-zeal',
    name: 'Scourged Zeal',
    caster: refOf(c, t.id),
    concentration: false,
    conditions: [],
    mods: { hitDice: { dice: t.traits!.scourgedZeal!, type: 'piercing', melee: true } },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: inFight ? null : c.w.scene.clock + 12,
    tickOn: null,
    untilTurnEnd: mark,
  });
}

/* ---------------- rage (barbarian) ---------------- */

/** Rage uses spent so far; refused when none is left. */
function rageSpent(who: Creature): number {
  const spent = who.usesSpent?.rage ?? 0;
  if (spent >= (who.traits?.rage?.uses ?? 0)) fail('invalid', `${who.name} has no rage left until a long rest`);
  return spent;
}

/** A rage begins: a use spent, concentration dropped, a minute of fury (frenzied, with Frenzy's toll waiting). */
function startRage(c: Ctx, who: Creature, cost: 'bonus' | 'none', frenzy: boolean, feral = false) {
  const rage = who.traits!.rage!;
  const spent = rageSpent(who);
  live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'rage', used: spent + 1, reason: 'Rage' });
  scene(c, { type: 'raged', creatureId: who.id, cost, frenzy, ...(feral ? { feral: true } : {}) });
  if (who.concentration) endConcentration(c, who.id, `${who.name} flew into a rage`, true);
  gainEffect(c, who.id, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-rage`,
    spellId: 'rage',
    name: frenzy ? 'Rage (frenzied)' : 'Rage',
    caster: refOf(c, who.id),
    concentration: false,
    conditions: [],
    mods: {
      rage: rage.damage,
      resist: ['bludgeoning', 'piercing', 'slashing'],
      saveAdvantage: ['str'],
      checkAdvantage: ['str'],
      ...(frenzy ? { frenzied: true } : {}),
    },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: c.w.scene.clock + 60,
    tickOn: null,
  });
  /* Solar Flare: once a rage, so a new rage has it again. */
  if (who.traits?.solarFlare && (who.usesSpent?.['solar-flare'] ?? 0) > 0)
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'solar-flare', used: 0, reason: 'a new rage' });
  /* Dawnbreak: it and its allies within 10 ft are lifted. */
  const dawn = who.traits?.dawnbreak;
  if (dawn) {
    const b = board(c);
    for (const x of c.w.scene.tokenOrder.map((id) => b.creatures[id])) {
      if (!x || x.ethereal || !isAlive(x) || x.death.dead || (x.id !== who.id && (x.side !== who.side || isHostile(who, x) || !withinFt(who, x, 10)))) continue;
      if (dawn.amount > x.tempHp) live(c, x.id, { type: 'tempHp.gained', targetId: x.id, before: x.tempHp, after: dawn.amount, source: 'Dawnbreak' });
    }
  }
}

/** Feral Instinct: a surprised barbarian with a rage left rages as its turn starts, and plays the turn. */
function feralRage(c: Ctx, id: string): boolean {
  const who = creatureOf(c.w, id);
  const rage = who?.traits?.rage;
  if (!who || !who.traits?.feralInstinct || !rage || rage.heavy || who.raging !== undefined || who.hp === 0 || isIncapacitated(who)) return false;
  if ((who.usesSpent?.rage ?? 0) >= rage.uses) return false;
  startRage(c, who, 'bonus', false, true);
  return true;
}

/** The rage has fury to go on: it attacked a foe, or it was hurt, since its last turn ended. */
function feedRage(c: Ctx, id: string) {
  const cb = c.w.scene.combat;
  if (!cb || !cb.order.includes(id) || (cb.fury ?? []).includes(id)) return;
  scene(c, { type: 'rage.fed', creatureId: id, fed: true });
}

/** Hurt while raging: it feeds the rage; dropped to 0, Relentless Rage asks for a save, or the rage ends. */
function rageHurt(c: Ctx, t: Creature, sourceId: string | null) {
  const fx = t.effects.find((x) => x.spellId === 'rage');
  if (!fx) return;
  if (t.hp > 0) return feedRage(c, t.id);
  if (t.death.dead || !t.traits?.relentless) return loseEffect(c, t.id, fx.id, `${t.name} fell`);
  const times = t.usesSpent?.['relentless-rage'] ?? 0;
  live(c, t.id, { type: 'uses.spent', targetId: t.id, featureId: 'relentless-rage', used: times + 1, reason: 'Relentless Rage' });
  requestSave(c, t, 'con', 10 + 5 * times, 'Relentless Rage', sourceId, { op: 'relentless', effectId: fx.id });
}

/** A rage that went a turn without attacking a foe or being hurt dies down; otherwise its fury is counted afresh. */
function rageAtTurnEnd(c: Ctx, id: string) {
  const who = creatureOf(c.w, id);
  const fx = who?.effects.find((x) => x.spellId === 'rage');
  if (!who || !fx) return;
  if ((c.w.scene.combat?.fury ?? []).includes(id)) scene(c, { type: 'rage.fed', creatureId: id, fed: false });
  else loseEffect(c, id, fx.id, 'its fury cooled');
}

/** A frenzied rage ending: its toll, disadvantage on ability checks until a long rest (eight hours on the clock). */
function frenzyToll(c: Ctx, holderId: string, fx: CreatureEffect) {
  const x = creatureOf(c.w, holderId);
  if (!x || x.death.dead) return;
  gainEffect(c, holderId, {
    id: `${fx.id}-toll`,
    spellId: 'frenzy-toll',
    name: "Frenzy's toll",
    caster: fx.caster,
    concentration: false,
    conditions: [],
    mods: { checkDisadvantage: true },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: c.w.scene.clock + 8 * 3600,
    tickOn: null,
  });
}

/* ---------------- the Stormborn (barbarian) ---------------- */

/** Arc Strike: the lightning leaps from the creature hit to the nearest other foe of the striker's within 10 ft of it (once a turn). */
function arcStrike(c: Ctx, attackerId: string, fromId: string) {
  const a = creatureOf(c.w, attackerId);
  const arc = a?.traits?.arcStrike;
  if (!a || !arc || a.raging === undefined) return;
  if ((c.w.scene.combat?.turns[attackerId]?.usedOnce ?? []).includes('arc-strike')) return;
  const b = board(c);
  const from = b.creatures[fromId];
  if (!from) return;
  const next = c.w.scene.tokenOrder
    .map((id) => b.creatures[id])
    .filter(
      (x): x is Creature => !!x && x.id !== fromId && x.id !== a.id && !x.ethereal && isHostile(a, x) && isAlive(x) && !x.death.dead && withinFt(from, x, 10),
    )
    .sort((p, q) => Math.hypot(p.pos.x - from.pos.x, p.pos.y - from.pos.y) - Math.hypot(q.pos.x - from.pos.x, q.pos.y - from.pos.y))[0];
  if (!next) return;
  scene(c, { type: 'arc.leapt', creatureId: a.id, fromId, toId: next.id });
  dealDamage(c, a.id, next.id, rollDamage(c, next, [{ dice: arc.dice, bonus: 0, type: 'lightning' }], false), false);
}

/* ---------------- the Sunforged (barbarian) ---------------- */

/** Sunstrike: the creature hit glows until the start of the striker's next turn, or until an attack roll against it uses the glow up. */
function sunstrike(c: Ctx, attackerId: string, targetId: string) {
  const a = creatureOf(c.w, attackerId);
  if (!a?.traits?.sunstrike || a.raging === undefined) return;
  const turn = c.w.scene.combat?.turns[attackerId];
  if (!turn || (turn.usedOnce ?? []).includes('sunstrike')) return;
  const t = creatureOf(c.w, targetId);
  if (!t || t.id === a.id || !isAlive(t) || t.death.dead) return;
  scene(c, { type: 'sun.struck', creatureId: a.id, targetId: t.id });
  for (const fx of t.effects) if (fx.spellId === 'sunstrike') loseEffect(c, t.id, fx.id, 'struck anew', true);
  gainEffect(c, t.id, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-sunstrike`,
    spellId: 'sunstrike',
    name: 'Sunstrike',
    caster: refOf(c, a.id),
    concentration: false,
    conditions: [],
    mods: { glowing: true, guided: true },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: c.w.scene.clock + 6,
    tickOn: a.id,
    nextTurn: true,
  });
}

/* ---------------- the Sigil Knight (fighter) ---------------- */

/** A lit sigil: the effect its knight wears, with its passive (Ember singes, Storm quickens, Quake braces). */
function sigilEffect(c: Ctx, who: Creature, g: Sigil): CreatureEffect {
  const passive: EffectMods =
    g === 'ember' ? { retaliate: { dice: '1d4', type: 'fire' } } : g === 'storm' ? { speedBonus: 10 } : g === 'quake' ? { acBonus: 1 } : {};
  return {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-sigil-${g}`,
    spellId: 'sigil',
    name: `${SIGIL_NAME[g]} Sigil`,
    caster: refOf(c, who.id),
    concentration: false,
    conditions: [],
    mods: { sigil: g, ...passive },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: null,
    tickOn: null,
  };
}

/** A sigil gone dark: a burst of its element round its knight; foes save (Dex) for half. */
function releaseSigil(c: Ctx, who: Creature, g: Sigil) {
  const k = who.traits?.sigilKnight;
  if (!k) return;
  scene(c, { type: 'sigil.released', creatureId: who.id, sigil: g, radiusFt: k.burstFt });
  const b = board(c);
  const caught = c.w.scene.tokenOrder
    .map((id) => b.creatures[id])
    .filter((x): x is Creature => !!x && x.id !== who.id && !x.ethereal && isHostile(who, x) && isAlive(x) && !x.death.dead && withinFt(who, x, k.burstFt));
  if (!caught.length) return;
  const r = rollDice('2d6', c.rng);
  const damage: RolledDamage[] = [{ type: SIGIL_ELEMENT[g], dice: '2d6', rolls: keptRolls(r), bonus: 0, raw: r.total }];
  for (const x of caught) requestSave(c, x, 'dex', k.dc, `${SIGIL_NAME[g]} Sigil`, who.id, { op: 'spell', damage, half: true, effect: null });
}

/** A weapon hit's touch from each lit sigil: Rime slows (10 ft less), Storm stuns its reactions, Quake shoves it 5 ft; Ember's fire is all its own. */
function sigilTouch(c: Ctx, attackerId: string, targetId: string) {
  const a = creatureOf(c.w, attackerId);
  if (!a?.sigils?.length || attackerId === targetId) return;
  for (const g of a.sigils) {
    const t = creatureOf(c.w, targetId);
    if (!t || !isAlive(t) || t.death.dead) return;
    const inFight = !!c.w.scene.combat && t.inCombat;
    if (g === 'rime' || g === 'storm') {
      const id = g === 'rime' ? 'rime-touch' : 'storm-touch';
      for (const fx of t.effects) if (fx.spellId === id) loseEffect(c, t.id, fx.id, 'touched anew', true);
      gainEffect(c, t.id, {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-${id}`,
        spellId: id,
        name: g === 'rime' ? 'Rimed' : 'Storm-struck',
        caster: refOf(c, a.id),
        concentration: false,
        conditions: [],
        mods: g === 'rime' ? { speedBonus: -10 } : { stifled: true },
        repeatSave: null,
        endsOnDamage: false,
        endsAt: inFight ? null : c.w.scene.clock + 6,
        tickOn: g === 'storm' && inFight ? t.id : null,
        ...(g === 'storm' && inFight ? { nextTurn: true } : {}),
        untilTurnEnd: g === 'rime' && inFight ? turnMark(c) : null,
      });
    }
    if (g === 'quake' && t.sizeFt <= 10) {
      const p = pushTo(board(c), t, a.pos, 5);
      if (p.ft > 0 || p.stoppedBy) scene(c, { type: 'pushed', creatureId: t.id, from: { ...t.pos }, to: p.to, ft: p.ft, stoppedBy: p.stoppedBy });
    }
  }
}

/* ---------------- the Fletchwarden (fighter) ---------------- */

/** A shot a marked shaft rides on: a bow or crossbow's, not a thrown weapon's. */
function shaftWeapon(a: Attack): boolean {
  return a.kind === 'ranged' && /bow/i.test(a.id) && !a.id.endsWith('-thrown');
}

/**
 * A weapon effect made with one of the attacker's attacks (WeaponEffectDef): the attack as the effect
 * changes it, and the effect's use spent, once per character between short rests. Only with a weapon
 * the attacker is proficient with.
 */
function effectAttack(c: Ctx, a: Creature, attackId: string, effectId: string): Attack {
  const { fx, attack, with_ } = effectReady(c, a, attackId, effectId, 'attack');
  const own = attack.damage[0]?.type ?? 'bludgeoning';
  /* Cleave: the dice alone, without the ability modifier (a penalty stays). */
  const cut = fx.diceOnly ? Math.max(0, abilityMod(a.abilities[attack.ability ?? (attack.kind === 'melee' ? 'str' : 'dex')])) : 0;
  /* Sweep: a Strength save against 8 + proficiency + the wielder's Strength modifier, or prone. */
  const save = fx.prone?.save;
  return {
    ...attack,
    name: `${attack.name}: ${fx.name}`,
    toHit: attack.toHit + (fx.toHit ?? 0),
    damage: [
      ...attack.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus + (with_.damage ?? 0) - cut } : d)),
      ...(fx.dice ? [{ dice: fx.dice, bonus: 0, type: own }] : []),
    ],
    ...(fx.steady ? { steady: true } : {}),
    ...(save ? { onHit: { save: { ability: save, dc: 8 + a.profBonus + abilityMod(a.abilities[save]) }, condition: 'prone' as const } } : {}),
    weaponFx: fx.id,
  };
}

/**
 * A weapon effect may go off with this attack's weapon (in hand, as every sheet
 * attack is; proficient; its one use left): spends the use and gives it back.
 */
function effectReady(c: Ctx, a: Creature, attackId: string, effectId: string, cost: WeaponEffectDef['cost']) {
  const fx = weaponEffect(effectId) ?? fail('invalid', `no such weapon effect: ${String(effectId)}`);
  if (fx.cost !== cost) fail('invalid', fx.cost === 'bonus' ? `${fx.name} is a bonus action, not an attack` : `${fx.name} is made as an attack`);
  const attack = a.attacks.find((x) => x.id === attackId) ?? fail('unknown_attack', `${a.name} has no attack "${attackId}"`);
  const with_ = weaponEffectsOf(attack.source).includes(fx)
    ? fx.weapons[attack.source!.split('#')[0]!]!
    : fail('invalid', `${fx.name} is not made with a ${attack.name}`);
  if (attack.notProficient) fail('invalid', `${a.name} is not proficient with a ${attack.name}, so cannot use ${fx.name}`);
  const key = weaponEffectKey(fx.id);
  const used = a.usesSpent?.[key] ?? 0;
  if (used >= 1) fail('invalid', `${a.name} has used ${fx.name}: it comes back after a short rest`);
  live(c, a.id, { type: 'uses.spent', targetId: a.id, featureId: key, used: used + 1, reason: fx.name });
  return { fx, attack, with_ };
}

/** Quick Throw: this attack's weapon thrown (a melee one at its thrown range), without the ability modifier on its damage. */
function throwOf(a: Creature, attackId: string): Attack {
  const attack = a.attacks.find((x) => x.id === attackId) ?? fail('unknown_attack', `${a.name} has no attack "${attackId}"`);
  const def = weapon(attack.source?.split('#')[0] ?? '');
  if (!def?.properties.includes('thrown')) return fail('invalid', `a ${attack.name} is not a thrown weapon`);
  const ability = attack.ability ?? (attack.kind === 'melee' ? 'str' : 'dex');
  const cut = Math.max(0, abilityMod(a.abilities[ability]));
  const { reachFt: _reach, ...rest } = attack;
  return {
    ...rest,
    kind: 'ranged',
    rangeFt: attack.rangeFt ?? def.rangeFt,
    damage: attack.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus - cut } : d)),
  };
}

/** Nock and Loose: a bow's (not a crossbow's). */
function bowShot(a: Attack): boolean {
  return shaftWeapon(a) && !/crossbow/i.test(a.id);
}

/** Could `attackerId` make this attack at `targetId` right now (in range, a fit target)? */
function canShoot(c: Ctx, attackerId: string, targetId: string, attackId: string): boolean {
  try {
    attackContext(board(c), attackerId, targetId, attackId);
    return true;
  } catch {
    return false;
  }
}

/** A Fletchwarden's arrow left on the map: a waymark, its flare, a tripwire or a tether. */
function shaftZone(
  c: Ctx,
  archerId: string,
  name: string,
  at: Cell,
  radiusFt: number,
  dc: number,
  shaft: NonNullable<SpellZone['shaft']>,
  extra: Partial<SpellZone> = {},
) {
  scene(c, {
    type: 'zone.added',
    zone: {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-${shaft.kind}`,
      spellId: 'marked-shafts',
      name,
      casterId: archerId,
      kind: 'growth',
      at: { x: at.x, y: at.y },
      radiusFt,
      reachFt: 0,
      save: { ability: 'dex', dc },
      damage: [],
      half: false,
      enemiesOnly: true,
      slows: false,
      struck: {},
      endsAt: c.w.scene.clock + 60,
      shaft,
      ...extra,
    },
  });
}

/**
 * A marked shaft lands, hit or miss, where `impact` was: Stake pins the
 * creature hit (or plants in its square, making it difficult ground), Flare
 * lights the ground and dazzles foes near it, the arrow stays as a waymark;
 * then Ricochet bounces on to another foe, and Skewer runs on along its line,
 * the one roll (`natural`) against each creature's AC.
 */
function shaftsLand(c: Ctx, attackerId: string, targetId: string, attackId: string, shots: Shot[], hit: boolean, natural: number, impact: Cell) {
  const archer = creatureOf(c.w, attackerId);
  if (!archer || !shots.length) return;
  const fw = archer.traits?.fletchwarden;
  const dc = fw?.dc ?? 10;
  let pinnedId: string | undefined;
  let ground = false;
  if (shots.includes('stake')) {
    const t = creatureOf(c.w, targetId);
    if (hit && t && isAlive(t) && !t.death.dead && t.hp > 0) {
      for (const fx of t.effects) if (fx.mods.pinned) loseEffect(c, t.id, fx.id, 'staked anew', true);
      gainEffect(c, t.id, {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-stake`,
        spellId: 'marked-shafts',
        name: 'Staked',
        caster: refOf(c, archer.id),
        concentration: false,
        conditions: [],
        mods: { pinned: dc },
        repeatSave: null,
        endsOnDamage: false,
        endsAt: c.w.scene.clock + 60,
        tickOn: null,
      });
      pinnedId = t.id;
    } else ground = true;
  }
  if (shots.includes('flare')) {
    shaftZone(c, archer.id, 'Flare', impact, 20, dc, { kind: 'flare' }, { save: { ability: 'con', dc } });
    const b = board(c);
    const inFight = !!c.w.scene.combat;
    for (const id of c.w.scene.tokenOrder) {
      const x = b.creatures[id];
      if (!x || x.ethereal || !isHostile(archer, x) || !isAlive(x) || x.death.dead) continue;
      if (Math.hypot(x.pos.x - impact.x, x.pos.y - impact.y) > 10 + x.sizeFt / 2) continue;
      const effect: CreatureEffect = {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-flare-${x.id}`,
        spellId: 'marked-shafts',
        name: 'Flare',
        caster: refOf(c, archer.id),
        concentration: false,
        conditions: ['blinded'],
        mods: {},
        repeatSave: null,
        endsOnDamage: false,
        endsAt: inFight && x.inCombat ? null : c.w.scene.clock + 6,
        tickOn: null,
        untilTurnEnd: inFight && x.inCombat ? turnMark(c) : null,
      };
      requestSave(c, x, 'con', dc, 'Flare', archer.id, { op: 'spell', damage: [], half: false, effect });
    }
  }
  /* The arrow stays: a waymark (Waymarks), or the stake planted in the ground. */
  if (fw?.waymarks || ground)
    shaftZone(
      c,
      archer.id,
      ground ? 'Staked ground' : 'Waymark',
      impact,
      2.5,
      dc,
      { kind: 'waymark', ...(pinnedId ? { pinnedId } : {}) },
      ground ? { costFt: 1 } : {},
    );
  if (shots.includes('ricochet')) {
    const b = board(c);
    const next = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter(
        (x): x is Creature =>
          !!x &&
          x.id !== targetId &&
          x.id !== archer.id &&
          !x.ethereal &&
          isHostile(archer, x) &&
          isAlive(x) &&
          !x.death.dead &&
          Math.hypot(x.pos.x - impact.x, x.pos.y - impact.y) <= 20 + x.sizeFt / 2 &&
          canShoot(c, archer.id, x.id, attackId),
      )
      .sort((p, q) => Math.hypot(p.pos.x - impact.x, p.pos.y - impact.y) - Math.hypot(q.pos.x - impact.x, q.pos.y - impact.y) || p.hp - q.hp)[0];
    if (next) resolveAttack(c, archer.id, next.id, attackId, false, undefined, 'ricochet');
  }
  if (shots.includes('skewer')) {
    const from = creatureOf(c.w, attackerId)!.pos;
    const len = Math.hypot(impact.x - from.x, impact.y - from.y);
    if (len > 0) {
      const [ux, uy] = [(impact.x - from.x) / len, (impact.y - from.y) / len];
      const b = board(c);
      const along = c.w.scene.tokenOrder
        .map((id) => b.creatures[id])
        .flatMap((x) => {
          if (!x || x.id === targetId || x.id === archer.id || x.ethereal || !isAlive(x) || x.death.dead) return [];
          const [dx, dy] = [x.pos.x - from.x, x.pos.y - from.y];
          const d = dx * ux + dy * uy;
          const off = Math.abs(dx * uy - dy * ux);
          return d > 0 && d <= 60 && off < 2.5 + x.sizeFt / 2 ? [{ x, d }] : [];
        })
        .sort((p, q) => p.d - q.d);
      for (const { x } of along) {
        if (!canShoot(c, archer.id, x.id, attackId)) continue;
        const { carry } = attackToHit(c, archer.id, x.id, attackId, false, undefined, 'skewer', null, undefined, natural);
        if (carry) attackDamage(c, carry);
      }
    }
  }
}

/** Waymarks: a Fletchwarden with no marked shafts left gets two back as the fight starts. */
function quiversRefill(c: Ctx, ids: string[]) {
  for (const id of ids) {
    const x = creatureOf(c.w, id);
    const fw = x?.traits?.fletchwarden;
    if (!x || !fw?.waymarks) continue;
    const spent = x.usesSpent?.['marked-shafts'] ?? 0;
    if (spent < fw.uses) continue;
    live(c, id, { type: 'uses.spent', targetId: id, featureId: 'marked-shafts', used: Math.max(0, fw.uses - 2), reason: 'Waymarks' });
  }
}

/** A Tripwire: a foe whose move crosses it takes 2d6 piercing and makes a Dex save or falls prone (once a turn each). */
function tripwire(c: Ctx, z: SpellZone, id: string, from: Cell, path: Cell[]) {
  const [a, b] = [z.at!, z.shaft!.to!];
  /* From one side of the wire to the other (a step onto it counts with the step off), between its ends. */
  const side = (o: Cell, s: Cell, t: Cell) => (s.x - o.x) * (t.y - o.y) - (s.y - o.y) * (t.x - o.x);
  const pts = [from, ...path];
  let last: Cell | null = null;
  let crossed = false;
  for (const q of pts) {
    const s = side(a, b, q);
    if (Math.abs(s) < 1e-9) continue;
    if (last && Math.sign(side(a, b, last)) !== Math.sign(s) && side(last, q, a) * side(last, q, b) <= 0) crossed = true;
    last = q;
  }
  if (!crossed) return;
  const x = creatureOf(c.w, id);
  const archer = creatureOf(c.w, z.casterId);
  if (!x || !archer || !isHostile(archer, x) || x.ethereal || !isAlive(x) || x.death.dead) return;
  const mark = zoneMark(c);
  if (z.struck[id] === mark) return;
  scene(c, { type: 'zone.struck', id: z.id, creatureId: id, mark });
  dealDamage(c, z.casterId, id, rollDamage(c, x, [{ dice: '2d6', bonus: 0, type: 'piercing' }], false), false);
  const after = creatureOf(c.w, id);
  if (after && isAlive(after) && !after.death.dead && after.hp > 0 && !after.conditions.includes('prone'))
    requestSave(c, after, 'dex', z.save.dc, 'Tripwire', z.casterId, { op: 'condition', condition: 'prone' });
}

/** A Tether holds its creature within its radius of the waymark: no step of a move may take it farther out than that (or than it stands now). */
function tethered(c: Ctx, who: Creature, path: Cell[]) {
  for (const z of c.w.scene.zones ?? []) {
    if (z.shaft?.kind !== 'tether' || z.shaft.creatureId !== who.id || !z.at) continue;
    const far = (p: Cell) => Math.hypot(p.x - z.at!.x, p.y - z.at!.y);
    const limit = Math.max(z.radiusFt, far(who.pos)) + 1e-6;
    if (path.some((p) => far(p) > limit)) fail('cannot_move', `${who.name} is tethered: no more than ${z.radiusFt} ft from the waymark`);
  }
}

/* ---------------- the Executioner (fighter) ---------------- */

/** Grim Tally: the marks of the Executioner `who` on `t`. */
function tallyOf(t: Creature, who: CreatureRef): number {
  const fx = t.effects.find((x) => x.mods.tally && x.caster.id === who.id && x.caster.sceneId === who.sceneId);
  return fx?.mods.tally ?? 0;
}

/** Grim Tally: `n` more of the Executioner's marks on the target (one effect, replaced as it grows). */
function addTally(c: Ctx, a: Creature, targetId: string, n: number) {
  const t = creatureOf(c.w, targetId);
  if (!t || !isAlive(t) || t.death.dead || n < 1) return;
  const me = refOf(c, a.id);
  const old = t.effects.find((x) => x.mods.tally && x.caster.id === me.id && x.caster.sceneId === me.sceneId);
  if (old) loseEffect(c, t.id, old.id, 'marked again', true);
  const tally = (old?.mods.tally ?? 0) + n;
  gainEffect(c, t.id, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-tally`,
    spellId: 'grim-tally',
    name: `Grim Tally (${tally})`,
    caster: me,
    concentration: false,
    conditions: [],
    mods: { tally },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: null,
    tickOn: null,
  });
}

/**
 * After an Executioner's melee weapon hit: a mark on the target; Reap on a
 * foe the hit left low; then, on a crit or a kill, Cleave's free strike at
 * another foe in reach (the slain one's marks passing to it), and a kill's
 * Momentum.
 */
function executionerHit(c: Ctx, attackerId: string, targetId: string, attackId: string, hpBefore: number, crit: boolean, type: DamageType) {
  const a = creatureOf(c.w, attackerId);
  const x = a?.traits?.executioner;
  if (!a || !x || attackerId === targetId) return;
  const t = creatureOf(c.w, targetId);
  const killed = !!t && hpBefore > 0 && (t.hp === 0 || t.death.dead);
  const marks = t ? tallyOf(t, refOf(c, a.id)) : 0;
  if (t && !killed && isHostile(a, t)) addTally(c, a, t.id, 1);
  const turn = c.w.scene.combat?.turns[attackerId];
  if (!turn) return;
  /* Reap: once a turn, a foe left at its limit or under saves or drops; three marks or more, it drops. */
  const low = creatureOf(c.w, targetId);
  if (
    x.reap &&
    low &&
    !killed &&
    isHostile(a, low) &&
    isAlive(low) &&
    !low.death.dead &&
    low.hp > 0 &&
    low.hp <= x.reap.hp &&
    !(turn.usedOnce ?? []).includes('reap')
  ) {
    const sure = marks + 1 >= 3;
    scene(c, { type: 'reap.struck', creatureId: a.id, targetId: low.id, sure });
    if (sure) reap(c, a.id, low.id, type);
    else requestSave(c, low, 'con', x.reap.dc, 'Reap', a.id, { op: 'reap', type });
  }
  const after = creatureOf(c.w, targetId);
  const dropped = killed || (!!after && hpBefore > 0 && (after.hp === 0 || after.death.dead));
  if (dropped && x.cleave) scene(c, { type: 'momentum.gained', creatureId: a.id, ft: 10 });
  if (!x.cleave || !(crit || dropped) || (turn.usedOnce ?? []).includes('cleave')) return;
  const now = creatureOf(c.w, a.id);
  if (!now || !isAlive(now) || now.death.dead || now.hp === 0 || isIncapacitated(now)) return;
  /* The next foe: the nearest in reach that the strike can be made at, the weakest of the nearest. */
  const b = board(c);
  /* The weapon that struck, or else its first melee weapon. */
  const melee = now.attacks.find((w) => w.id === attackId && w.kind === 'melee') ?? now.attacks.find((w) => w.kind === 'melee' && !w.bonusAction);
  if (!melee) return;
  const next = Object.values(b.creatures)
    .filter((o) => o.id !== targetId && o.id !== now.id && !o.ethereal && isHostile(now, o) && isAlive(o) && !o.death.dead && o.hp > 0)
    .filter((o) => !standingFor(b, now, o.id))
    .filter((o) => {
      try {
        attackContext(b, now.id, o.id, melee.id);
        return true;
      } catch (err) {
        if (!(err instanceof RuleError)) throw err;
        return false;
      }
    })
    .sort((p, q) => distanceFt(now, p) - distanceFt(now, q) || p.hp - q.hp || p.id.localeCompare(q.id))[0];
  if (!next) return;
  scene(c, { type: 'cleave.struck', creatureId: now.id, fromId: targetId, targetId: next.id });
  /* The slain foe's marks pass on. */
  if (dropped && marks) addTally(c, now, next.id, marks + (killed ? 0 : 1));
  resolveAttack(c, now.id, next.id, melee.id, false, undefined, 'cleave');
}

/** Reap: the creature drops to 0 hit points, as damage of the weapon's type that nothing lessens. */
function reap(c: Ctx, attackerId: string, targetId: string, type: DamageType) {
  const t = creatureOf(c.w, targetId);
  if (!t || !isAlive(t) || t.death.dead || t.hp === 0) return;
  const amount = t.hp + t.tempHp;
  dealDamage(c, attackerId, targetId, [{ type, dice: '', rolls: [], bonus: amount, raw: amount, applied: amount, modifier: 'none' }], false);
}

/** Noon Heat: an enemy starting its turn within 5 ft of a raging Sunforged takes its rage bonus in fire. */
function noonAtTurnStart(c: Ctx, id: string) {
  const b = board(c);
  for (const g of Object.values(b.creatures)) {
    const now = creatureOf(c.w, id);
    if (!now || !isAlive(now) || now.death.dead) return;
    if (!g.traits?.noonHeat || g.raging === undefined || g.hp === 0 || g.death.dead || !isHostile(g, now) || !withinFt(g, now, 5)) continue;
    dealDamage(c, g.id, id, rollDamage(c, now, [{ dice: '0', bonus: g.raging, type: 'fire' }], false), false);
  }
}

/* ---------------- the Siegebreaker (barbarian) ---------------- */

/** Battering Ram: a Strength save, or the target (no bigger than Large) is driven 10 ft straight away; once a turn, raging, unless switched off. */
function batteringRam(c: Ctx, attackerId: string, targetId: string) {
  const a = creatureOf(c.w, attackerId);
  const ram = a?.traits?.batteringRam;
  if (!a || !ram || a.raging === undefined) return;
  const turn = c.w.scene.combat?.turns[attackerId];
  if (!turn || (turn.usedOnce ?? []).includes('battering-ram')) return;
  if (c.w.scene.tokens[attackerId]?.kind === 'character' && c.w.characters[attackerId]?.reactionOrders['battering-ram'] === 'never') return;
  const t = creatureOf(c.w, targetId);
  if (!t || t.sizeFt > 10 || !isAlive(t) || t.death.dead || t.id === a.id) return;
  scene(c, { type: 'ram.struck', creatureId: a.id, targetId: t.id });
  requestSave(c, t, 'str', ram.dc, 'Battering Ram', a.id, { op: 'ram', from: { ...a.pos }, ft: 10, dice: '1d6' });
}

/** Weight of the Vow: 10 ft less speed until the end of the creature's next turn (a new weight replaces the old). */
function vowWeighs(c: Ctx, knightId: string, t: Creature) {
  const inFight = !!c.w.scene.combat && t.inCombat;
  for (const fx of t.effects) if (fx.spellId === 'weight-of-the-vow') loseEffect(c, t.id, fx.id, 'weighed anew', true);
  gainEffect(c, t.id, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-vow`,
    spellId: 'weight-of-the-vow',
    name: 'Weight of the Vow',
    caster: refOf(c, knightId),
    concentration: false,
    conditions: [],
    mods: { speedBonus: -10 },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: inFight ? null : c.w.scene.clock + 6,
    tickOn: null,
    untilTurnEnd: inFight ? turnMark(c) : null,
  });
}

/** Aura of Vigil: a conscious paladin within 10 ft of a creature, on its side (or, `foe`, against it). */
function vigilKeeper(b: Board, who: Creature, foe: boolean): Creature | undefined {
  return Object.values(b.creatures).find(
    (g) =>
      !!g.traits?.vigil &&
      g.id !== who.id &&
      g.hp > 0 &&
      !g.death.dead &&
      !g.conditions.includes('unconscious') &&
      isHostile(g, who) === foe &&
      withinFt(g, who, 10),
  );
}

/** Advantage on a death save: a vigil kept over the dying creature. */
export function vigilOver(b: Board, who: Creature): boolean {
  return !!vigilKeeper(b, who, false);
}

/** Aura of Gravity: a foe starting its turn near a Radiant Star paladin is slowed to half speed for that turn. */
function gravityAtTurnStart(c: Ctx, id: string) {
  const who = creatureOf(c.w, id);
  if (!who || !isAlive(who) || who.death.dead || who.effects.some((fx) => fx.spellId === 'aura-of-gravity')) return;
  const b = board(c);
  const star = Object.values(b.creatures).find(
    (g) =>
      !!g.traits?.gravity &&
      g.hp > 0 &&
      !g.death.dead &&
      !g.conditions.includes('unconscious') &&
      isHostile(g, who) &&
      withinFt(g, who, g.traits.gravity.rangeFt),
  );
  if (!star) return;
  gainEffect(c, id, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-gravity`,
    spellId: 'aura-of-gravity',
    name: 'Aura of Gravity',
    caster: refOf(c, star.id),
    concentration: false,
    conditions: [],
    mods: { speedTimes: 0.5 },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: null,
    tickOn: null,
    untilTurnEnd: turnMark(c) - 1,
  });
}

/** Aura of Vigil: a foe starting its turn beside a keeper of the vigil is pricked. */
function vigilAtTurnStart(c: Ctx, id: string) {
  const who = creatureOf(c.w, id);
  if (!who || !isAlive(who) || who.death.dead) return;
  const b = board(c);
  for (const g of Object.values(b.creatures)) {
    const now = creatureOf(c.w, id);
    if (!now || !isAlive(now) || now.death.dead) return;
    if (!g.traits?.vigil || g.hp === 0 || g.death.dead || g.conditions.includes('unconscious') || !isHostile(g, now) || !withinFt(g, now, 10)) continue;
    dealDamage(c, g.id, id, rollDamage(c, now, [{ dice: '0', bonus: g.traits.vigil.amount, type: 'piercing' }], false), false);
  }
}

/** What hurting a creature gives the one who hurt it: a thrall's owner healed (Withering Root), temporary hit points from fire (Hoard's Hunger). */
function afterHurting(c: Ctx, src: Creature, parts: DamageRecord[], total: number) {
  const ownerId = src.bond?.pet ? src.bond.casterId : null;
  const owner = ownerId ? creatureOf(c.w, ownerId) : null;
  if (owner?.traits?.thrallDrain && total >= 2 && isAlive(owner) && !owner.death.dead && owner.hp < owner.maxHp) heal(c, owner, Math.floor(total / 2));
  const hunger = src.traits?.fireHunger;
  if (hunger && parts.some((p) => p.type === 'fire' && p.applied > 0) && isAlive(src) && !src.death.dead && hunger.amount > src.tempHp)
    live(c, src.id, { type: 'tempHp.gained', targetId: src.id, before: src.tempHp, after: hunger.amount, source: hunger.source });
  /* Green After Fire (Circle of Ash): once a turn, fire it deals mends the most hurt of its side within 30 ft. */
  const green = src.traits?.circle?.green ? src.traits.circle : null;
  if (green && parts.some((p) => p.type === 'fire' && p.applied > 0) && isAlive(src) && !src.death.dead && !(src.turn.usedOnce ?? []).includes('green')) {
    const b = board(c);
    const hurt = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter(
        (x): x is Creature =>
          !!x &&
          !x.ethereal &&
          !x.summon &&
          x.side === src.side &&
          !isHostile(src, x) &&
          isAlive(x) &&
          !x.death.dead &&
          x.hp < x.maxHp &&
          x.creatureType !== 'undead' &&
          x.creatureType !== 'construct' &&
          withinFt(src, x, 30),
      )
      .sort((p, q) => p.hp / p.maxHp - q.hp / q.maxHp)[0];
    if (hurt) {
      scene(c, { type: 'green.grown', creatureId: src.id, targetId: hurt.id });
      heal(c, view(c, hurt.id), Math.max(1, green.wis));
    }
  }
}

/** A drawing touch (Vampiric Touch): the caster regains half the hit points the target lost, temporary ones included. */
function drain(c: Ctx, casterId: string, before: Creature) {
  const after = creatureOf(c.w, before.id);
  const lost = before.hp + before.tempHp - (after ? after.hp + after.tempHp : 0);
  const me = view(c, casterId);
  if (lost >= 2 && isAlive(me) && !me.death.dead) heal(c, me, Math.floor(lost / 2));
}

/** Spends one of a druid's Wild Shape uses on a circle feature; refused when none is left. */
function wildShapeUse(c: Ctx, who: Creature, reason: string) {
  const ws = who.traits?.wildShape ?? fail('invalid', `${who.name} has no Wild Shape`);
  const spent = who.usesSpent?.['wild-shape'] ?? 0;
  if (spent >= ws.uses) fail('invalid', `${who.name} has no Wild Shape left until a rest`);
  live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'wild-shape', used: spent + 1, reason });
}

/** Bring It Down, readied, on a weapon hit with its use not yet spent: the effect that readies it. */
function bringingDown(attacker: Creature, carry: HitCarry): CreatureEffect | null {
  if (carry.spellId || !attacker.traits?.hunt?.bringDown || (attacker.usesSpent?.['bring-it-down'] ?? 0) >= 1) return null;
  return attacker.effects.find((x) => x.mods.bringDown) ?? null;
}

/* ---------------- Nightshade ---------------- */

/** The coating on a weapon hit's blade (none on a spell's). */
function coatOf(attacker: Creature, carry: HitCarry): CreatureEffect | null {
  if (carry.spellId) return null;
  return attacker.effects.find((x) => x.mods.coating) ?? null;
}

/** A coated weapon hit: the coating is spent; the target makes a Constitution save, with disadvantage if the hit came from stealth. */
function coatingOnHit(c: Ctx, attackerId: string, targetId: string, carry: HitCarry) {
  const a = creatureOf(c.w, attackerId);
  const fx = a ? coatOf(a, carry) : null;
  if (!a || !fx) return;
  loseEffect(c, a.id, fx.id, 'it went into the wound', true);
  const t = creatureOf(c.w, targetId);
  if (!t || !isAlive(t) || t.death.dead || t.id === a.id) return;
  const kind = fx.mods.coating!;
  const f = !!c.w.scene.combat && t.inCombat;
  const dc = a.traits?.nightshade?.dc ?? 10;
  const effect: CreatureEffect = {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-${kind}-${t.id}`,
    spellId: `coating-${kind}`,
    name: SUBSTANCE_NAMES[kind],
    caster: refOf(c, a.id),
    concentration: false,
    conditions: kind === 'oil' ? ['poisoned'] : kind === 'dreamless' ? ['incapacitated'] : [],
    mods: kind === 'blackroot' ? { speedTimes: 0.5, stifled: true } : {},
    repeatSave: null,
    endsOnDamage: false,
    endsAt: f ? null : c.w.scene.clock + 6,
    tickOn: null,
    untilTurnEnd: f ? turnMark(c) : null,
  };
  requestSave(c, t, 'con', dc, SUBSTANCE_NAMES[kind], a.id, {
    op: 'spell',
    damage: [],
    half: false,
    effect,
    ...(carry.fromStealth ? { heightened: true } : {}),
  });
}

/* ---------------- ranger archetypes ---------------- */

/** A weapon hit's ranger riders: Bring It Down (readied), Scale-Splitter's opening, Ghost Shot's dread. */
function huntOnHit(c: Ctx, attackerId: string, targetId: string, carry: HitCarry, bring: CreatureEffect | null) {
  const a = creatureOf(c.w, attackerId);
  const h = a?.traits?.hunt;
  if (!a || !h) return;
  const standing = () => {
    const t = creatureOf(c.w, targetId);
    return t && isAlive(t) && !t.death.dead ? t : null;
  };
  const fight = (x: Creature) => !!c.w.scene.combat && x.inCombat;
  if (bring) {
    live(c, a.id, { type: 'uses.spent', targetId: a.id, featureId: 'bring-it-down', used: (a.usesSpent?.['bring-it-down'] ?? 0) + 1, reason: 'Bring It Down' });
    loseEffect(c, a.id, bring.id, 'it struck', true);
    const t = standing();
    if (t) {
      const f = fight(t);
      const pinned: CreatureEffect = {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-brought-${t.id}`,
        spellId: 'bring-it-down',
        name: 'Brought Down',
        caster: refOf(c, a.id),
        concentration: false,
        conditions: [],
        mods: { speedTimes: 0 },
        repeatSave: null,
        endsOnDamage: false,
        endsAt: f ? null : c.w.scene.clock + 6,
        tickOn: null,
        untilTurnEnd: f ? turnMark(c) : null,
      };
      requestSave(c, t, 'str', h.dc, 'Bring It Down', a.id, { op: 'spell', damage: [], half: false, effect: pinned, prone: true });
    }
  }
  /* Scale-Splitter: the once-a-turn hit opens a gap; the next attack roll on it, before the Wyrmstalker's next turn, has advantage. */
  const split = carry.extras.includes('scale-splitter') ? standing() : null;
  if (split && split.id !== a.id) {
    for (const fx of split.effects) if (fx.spellId === 'scale-splitter') loseEffect(c, split.id, fx.id, 'split anew', true);
    gainEffect(c, split.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-split`,
      spellId: 'scale-splitter',
      name: 'Split Scale',
      caster: refOf(c, a.id),
      concentration: false,
      conditions: [],
      mods: { guided: true },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 6,
      tickOn: a.id,
      nextTurn: true,
    });
  }
  /* Ghost Shot: once a turn, a hit made with advantage: a Wisdom save or frightened until the end of the target's next turn. */
  const turn = c.w.scene.combat?.turns[a.id];
  const ghost = h.ghostShot && carry.advantaged && turn && !(turn.usedOnce ?? []).includes('ghost-shot') ? standing() : null;
  if (ghost && ghost.id !== a.id && isHostile(a, ghost)) {
    scene(c, { type: 'ghost.shot', creatureId: a.id, targetId: ghost.id });
    const f = fight(ghost);
    requestSave(c, ghost, 'wis', h.dc, 'Ghost Shot', a.id, {
      op: 'spell',
      damage: [],
      half: false,
      effect: {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-ghost-${ghost.id}`,
        spellId: 'ghost-shot',
        name: 'Ghost Shot',
        caster: refOf(c, a.id),
        concentration: false,
        conditions: ['frightened'],
        mods: {},
        repeatSave: null,
        endsOnDamage: false,
        endsAt: f ? null : c.w.scene.clock + 6,
        tickOn: null,
        untilTurnEnd: f ? turnMark(c) : null,
      },
    });
  }
}

/** Divine Smite, readied for this hit: a melee weapon hit, with a slot of its level still left. 2d8, 1d8 a level above 1st, at most 5d8; 1d8 more on undead and fiends. */
function divineSmite(attacker: Creature, t: Creature, carry: HitCarry): { level: number; dice: string; effectId: string } | null {
  if (carry.spellId || carry.attack.kind !== 'melee') return null;
  const fx = attacker.effects.find((x) => x.mods.divineSmite);
  if (!fx) return null;
  const level = fx.mods.divineSmite!;
  if ((attacker.spellcasting?.slots[level] ?? 0) - (attacker.slotsUsed[level] ?? 0) <= 0) return null;
  const n = Math.min(5, level + 1) + (t.creatureType === 'undead' || t.creatureType === 'fiend' ? 1 : 0);
  return { level, dice: `${n}d8`, effectId: fx.id };
}

/** A creature using a feature's action: on its turn in a fight (its action not yet spent), or at any time outside one. */
function paladinActs(c: Ctx, id: string, cost: 'action' | 'bonus' = 'action'): Creature {
  const seen = view(c, id);
  const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
  const who = inFight ? acting(c, seen.id) : seen;
  if (!inFight) {
    noPending(c);
    control(c, who);
  }
  if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
  if (inFight && cost === 'action' && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
  if (inFight && cost === 'bonus' && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
  return who;
}

/** Channel Divinity spent so far; refused when none is left. */
function divinitySpent(who: Creature): number {
  const spent = who.usesSpent?.['channel-divinity'] ?? 0;
  if (spent >= (who.divinityMax ?? 0)) fail('invalid', `${who.name} has no Channel Divinity left until a rest`);
  return spent;
}

/** A challenge rating ("1/4", "2") as a number. */
function crValue(cr: string | number | undefined): number | null {
  if (cr === undefined) return null;
  if (typeof cr === 'number') return cr;
  const [a, b] = cr.split('/').map(Number);
  return b ? a! / b : (a ?? null);
}

/** Branding Smite lands: the smite leaves the attacker and the creature hit glows, for as long as the caster concentrates. */
function brand(c: Ctx, attackerId: string, targetId: string, smite: CreatureEffect) {
  loseEffect(c, attackerId, smite.id, 'the smite struck', true);
  const conc = vitalsOf(c, attackerId)?.concentration;
  if (conc?.effectId !== smite.id) return;
  live(c, attackerId, { type: 'concentration.changed', targetId: attackerId, targets: [] });
  const t = view(c, targetId);
  if (!isAlive(t) || t.death.dead) {
    settleConcentration(c, attackerId);
    return;
  }
  const { smite: _s, ...mods } = smite.mods;
  gainEffect(c, targetId, { ...smite, mods: { ...mods, glowing: true } });
}

/**
 * Starts the turn at `index`: skips the dead, passes surprised creatures'
 * first turn, and rolls death saves for dying characters.
 */
function startTurnFrom(c: Ctx, index: number, round: number) {
  const n = c.w.scene.combat?.order.length ?? 0;
  if (!n) return;
  /* The engine off: turns go round as advice, and nothing happens on its own (no time, no rolls, no effects). */
  if (!engineOn(c)) {
    const i = index >= n ? 0 : index;
    scene(c, { type: 'turn.started', creatureId: c.w.scene.combat!.order[i]!, round: index >= n ? round + 1 : round, turnIndex: i });
    return;
  }
  let i = index;
  let r = round;
  for (let guard = 0; guard < 2 * n + 2; guard++) {
    if (i >= n) {
      i = 0;
      r += 1;
      /* A round is six seconds. Effects timed to someone with no turn coming run out now. */
      scene(c, { type: 'time.advanced', seconds: 6, clock: c.w.scene.clock + 6, reason: 'round' });
      const turns = new Set(
        c.w.scene.combat!.order.filter((x) => {
          const cr = creatureOf(c.w, x);
          return cr && isAlive(cr) && !cr.death.dead;
        }),
      );
      expire(c, null, turns);
    }
    const id = c.w.scene.combat!.order[i]!;
    /* Effects timed to this creature's turn run out as it comes round, even if the turn itself is skipped. */
    expire(c, id);
    const who = creatureOf(c.w, id);
    if (!who || who.death.dead || !isAlive(who)) {
      i += 1;
      continue;
    }
    lapseHelps(c, id);
    scene(c, { type: 'turn.started', creatureId: id, round: r, turnIndex: i });
    recharge(c, who);
    zonesAtTurnStart(c, id);
    areasAtTurnStart(c, id);
    heroismAtTurnStart(c, id);
    woundsAtTurnStart(c, id);
    bleedAtTurnStart(c, id);
    songsAtTurnStart(c, id);
    weaveAtTurnStart(c, id);
    vigilAtTurnStart(c, id);
    gravityAtTurnStart(c, id);
    noonAtTurnStart(c, id);
    if (c.w.scene.ruleset === 'talents') talents.turnStarts(table(c), id);
    if (who.surprised) {
      scene(c, { type: 'surprise.ended', creatureId: id });
      /* Feral Instinct: surprised, a barbarian who can rage does so at once, and acts. */
      if (!feralRage(c, id)) {
        i += 1;
        continue;
      }
    }
    /* As it is now: a song may have healed it. */
    const now = creatureOf(c.w, id)!;
    if (now.kind === 'character' && now.hp === 0 && !now.death.stable) {
      /* Where the player rolls their own, the turn waits for it. */
      if (engineOn(c) && rollBy(c.w.scene.settings, now.controller, 'checks', !engineOn(c)) !== 'engine') {
        const t = c.w.scene.settings.reactionTimeoutSec;
        scene(c, { type: 'death.prompted', creatureId: id, deadline: t == null ? null : c.now + t * 1000 });
      } else deathSave(c, now);
    }
    return;
  }
}

/** A monster's spent actions with a recharge come back on a d6 roll high enough, at the start of its turn. */
function recharge(c: Ctx, who: Creature) {
  for (const id of who.spellcasting?.spells ?? []) {
    const sp = spell(id);
    const key = actionUseKey(id);
    if (!sp?.recharge || !(who.usesSpent?.[key] ?? 0)) continue;
    const r = rollDice('1d6', c.rng);
    const back = r.total >= sp.recharge;
    scene(c, {
      type: 'dice.rolled',
      rollId: `r${c.w.scene.version + 1}`,
      by: c.actor.userId,
      creatureId: who.id,
      label: `${sp.name}: recharges on ${sp.recharge}–6${back ? ', ready again' : ''}`,
      expr: r.expr,
      terms: r.terms,
      total: r.total,
      secret: false,
    });
    if (back) live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: key, used: 0, reason: `${sp.name} recharged` });
  }
}

/** The d20s a player typed in: `need` of them, each 1-20. */
function typedD20s(natural: unknown, need: number): number[] {
  if (!Array.isArray(natural) || natural.length !== need || natural.some((n) => !Number.isInteger(n) || n < 1 || n > 20))
    fail('invalid', `enter ${need === 1 ? 'one d20' : 'two d20s (advantage or disadvantage)'}, each 1-20`);
  return natural as number[];
}

function deathSave(c: Ctx, who: Creature, natural?: number[]) {
  /* Aura of Vigil: advantage. */
  const mode = vigilOver(board(c), who) ? 'advantage' : 'normal';
  const roll: D20Roll =
    natural !== undefined ? { mode, rolls: typedD20s(natural, mode === 'advantage' ? 2 : 1), natural: Math.max(...natural) } : rollD20(c.rng, mode);
  const entered = natural !== undefined ? { entered: true } : {};
  let { successes, failures } = who.death;
  if (roll.natural === 20) {
    live(c, who.id, { type: 'death.save', creatureId: who.id, cause: 'roll', roll, ...entered, successes, failures });
    heal(c, who, 1);
    return;
  }
  if (roll.natural === 1) failures += 2;
  else if (roll.natural >= 10) successes += 1;
  else failures += 1;
  successes = Math.min(3, successes);
  failures = Math.min(3, failures);
  live(c, who.id, { type: 'death.save', creatureId: who.id, cause: 'roll', roll, ...entered, successes, failures });
  if (failures >= 3) live(c, who.id, { type: 'death.outcome', creatureId: who.id, outcome: 'dead' });
  else if (successes >= 3) live(c, who.id, { type: 'death.outcome', creatureId: who.id, outcome: 'stable' });
}

/** Rolls initiative for a creature arriving mid-fight and slots it in without changing whose turn it is. */
function joinCombat(c: Ctx, who: Creature) {
  const cb = c.w.scene.combat!;
  if (cb.order.includes(who.id)) fail('invalid', `${who.name} is already in the fight`);
  const r = rollInitiative(c, who);
  const current = cb.order[cb.turnIndex];
  const order = slotIn(c, cb.order, who.id, r.total, r.bonus);
  scene(c, { type: 'combat.joined', ...r, order, turnIndex: current ? order.indexOf(current) : 0 });
  downedAreProne(c, [who.id]);
}

/**
 * Puts a creature into the order before the first one with a lower
 * initiative (on a tie, a lower bonus), leaving everyone else where they
 * are, so an order the GM arranged by hand stays as arranged.
 */
function slotIn(c: Ctx, order: string[], id: string, total: number, bonus: number | null): string[] {
  const cb = c.w.scene.combat!;
  const rest = order.filter((x) => x !== id);
  const at = rest.findIndex((x) => {
    const t = cb.initiative[x] ?? 0;
    return t < total || (bonus !== null && t === total && view(c, x).initiativeBonus < bonus);
  });
  return at < 0 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** A picture reference: built-in art, or one of the campaign's images. */
function artRef(art: unknown): string | null {
  if (art === undefined || art === null) return null;
  if (typeof art !== 'string' || !/^(builtin\/[a-z0-9][\w.-]{0,80}|c[1-9]\d{0,9}|m[1-9]\d{0,9}\.[1-9]\d{0,9})$/.test(art))
    fail('invalid', 'art is builtin/<file>, c<number> or m<account>.<map>');
  return art as string;
}

/** The spell that called up a weapon, for the log. */
function spellOfSummon(c: Ctx, link: { casterId: string; effectId: string }): string | undefined {
  return vitalsOf(c, link.casterId)?.effects.find((x) => x.id === link.effectId)?.spellId;
}

/** Takes a token off the scene: its turn, its concentration, its waiting saves, the weapons it called up. */
function removeToken(c: Ctx, tokenId: string) {
  const who = view(c, tokenId);
  /* What it called up goes with it (Spiritual Weapon). */
  c.leaving = who.id;
  for (const fx of [...who.effects]) if (fx.mods.summon) loseEffect(c, who.id, fx.id, `${who.name} left`);
  delete c.leaving;
  const cb = c.w.scene.combat;
  let patch: { order: string[]; turnIndex: number } | null = null;
  let wasCurrent = false;
  if (cb && cb.order.includes(who.id)) {
    const idx = cb.order.indexOf(who.id);
    const order = cb.order.filter((id) => id !== who.id);
    let turnIndex = cb.turnIndex;
    wasCurrent = idx === turnIndex;
    if (idx < turnIndex) turnIndex -= 1;
    if (turnIndex >= order.length) turnIndex = 0;
    patch = { order, turnIndex };
  }
  /*
   * Leaving the scene ends the creature's concentration and its waiting
   * saves. A character keeps the effects on it (they are its own); a
   * monster's are gone with it.
   */
  for (const p of [...c.w.scene.prompts]) if (p.creatureId === who.id) scene(c, { type: 'save.closed', promptId: p.id });
  endConcentration(c, who.id, `${who.name} left`);
  endVerses(c, who.id, `${who.name} left`);
  if (who.kind === 'monster') for (const fx of [...view(c, who.id).effects]) loseEffect(c, who.id, fx.id, 'left the scene');
  /* A familiar or companion: its owner keeps its hit points for when it comes back. */
  const pet = c.w.scene.monsters[who.id];
  if (pet) petLeaves(c, pet);
  scene(c, { type: 'token.removed', tokenId: who.id, combat: patch });
  if (who.kind === 'character') c.emit({ stream: 'character', id: who.id, event: { type: 'character.left', sceneId: c.w.scene.id } });
  if (wasCurrent && patch?.order.length) startTurnFrom(c, patch.turnIndex, cb!.round);
}

/** A second Goblin is "Goblin #2", and numbers go on from the highest ever used here, so the log never means two creatures by one name. */
function uniqueName(c: Ctx, name: string): string {
  const { base } = numbered(name);
  let top = c.w.scene.nameCounts?.[base] ?? 0;
  for (const m of Object.values(c.w.scene.monsters)) {
    const x = numbered(m.name);
    if (x.base === base) top = Math.max(top, x.n);
  }
  return top ? `${base} #${top + 1}` : name;
}

/** Takes a creature out of the running fight; it stays on the map. If it was its turn, the next one starts. */
function leaveCombat(c: Ctx, who: Creature) {
  const cb = c.w.scene.combat!;
  const idx = cb.order.indexOf(who.id);
  if (idx < 0) return;
  if (cb.order.length === 1) fail('invalid', `${who.name} is the last one in the fight: end combat instead`);
  const order = cb.order.filter((id) => id !== who.id);
  const wasCurrent = idx === cb.turnIndex;
  const turnIndex = wasCurrent ? Math.min(idx, order.length - 1) : idx < cb.turnIndex ? cb.turnIndex - 1 : cb.turnIndex;
  scene(c, { type: 'combat.left', creatureId: who.id, order, turnIndex });
  standOutOfCombat(c, [who.id]);
  /* Starting at its old place runs on to the next creature, and into the next round if it was last. */
  if (wasCurrent) startTurnFrom(c, idx, cb.round);
}

/* ---------------- encounters ----------------
 * The GM prepares encounters on a scene: rosters of monsters (each in at
 * most one) and characters (all of them unless the GM says otherwise). One
 * runs at a time, as the scene's combat; changing its roster while it runs
 * brings creatures into the fight or takes them out.
 */

const encountersOf = (c: Ctx) => c.w.scene.encounters ?? [];

function encounterOf(c: Ctx, id: string): Encounter {
  return encountersOf(c).find((e) => e.id === id) ?? fail('invalid', `no encounter "${String(id).slice(0, 30)}" on this scene`);
}

const runningId = (c: Ctx) => (c.w.scene.mode === 'combat' ? (c.w.scene.combat?.encounterId ?? null) : null);

/** Who the encounter takes in, in placement order. */
function membersOf(c: Ctx, e: Encounter): string[] {
  return c.w.scene.tokenOrder.filter((id) => {
    const t = c.w.scene.tokens[id]!;
    if (t.kind === 'monster') return e.monsters.includes(id);
    return e.allCharacters !== e.characters.includes(id);
  });
}

/** Records the encounter's new roster; if it is the one being fought, brings the newcomers in and takes the dropped out. */
function updateEncounter(c: Ctx, before: Encounter, after: Encounter) {
  const live = runningId(c) === before.id;
  const was = live ? membersOf(c, before) : [];
  scene(c, { type: 'encounter.updated', encounter: after });
  if (!live) return;
  const now = membersOf(c, after);
  for (const id of was) if (!now.includes(id)) leaveCombat(c, view(c, id));
  for (const id of now) {
    const who = view(c, id);
    if (!was.includes(id) && !c.w.scene.combat!.order.includes(id) && isAlive(who) && !who.death.dead) joinCombat(c, who);
  }
}

/** Puts a creature in an encounter, taking a monster out of any other one first. */
function addToEncounter(c: Ctx, e: Encounter, who: Creature) {
  if (who.kind === 'monster') {
    if (e.monsters.includes(who.id)) fail('invalid', `${who.name} is already in ${e.name}`);
    const other = encountersOf(c).find((x) => x.id !== e.id && x.monsters.includes(who.id));
    if (other) updateEncounter(c, other, { ...other, monsters: other.monsters.filter((id) => id !== who.id) });
    const fresh = encounterOf(c, e.id);
    updateEncounter(c, fresh, { ...fresh, monsters: [...fresh.monsters, who.id] });
    return;
  }
  const listed = e.characters.includes(who.id);
  if (e.allCharacters !== listed) fail('invalid', `${who.name} is already in ${e.name}`);
  updateEncounter(c, e, { ...e, characters: listed ? e.characters.filter((id) => id !== who.id) : [...e.characters, who.id] });
}

function removeFromEncounter(c: Ctx, e: Encounter, who: Creature) {
  if (who.kind === 'monster') {
    if (!e.monsters.includes(who.id)) fail('invalid', `${who.name} is not in ${e.name}`);
    updateEncounter(c, e, { ...e, monsters: e.monsters.filter((id) => id !== who.id) });
    return;
  }
  const listed = e.characters.includes(who.id);
  if (e.allCharacters === listed) fail('invalid', `${who.name} is not in ${e.name}`);
  updateEncounter(c, e, { ...e, characters: listed ? e.characters.filter((id) => id !== who.id) : [...e.characters, who.id] });
}

function encounterName(n: unknown): string {
  if (typeof n !== 'string' || !n.trim() || n.trim().length > 60) fail('invalid', 'an encounter name is 1 to 60 characters');
  return (n as string).trim();
}

/* ---------------- lasting effects ----------------
 * An effect is held by each creature it affects, on that creature's own
 * state, and the caster holds the concentration. Creatures linked by an
 * effect can be on different scenes: characters elsewhere are loaded by the
 * server because of the link (linkedCharacterIds), and reached by id.
 */

/** Live state of a loaded creature: anyone on the board, or a linked character elsewhere. */
function vitalsOf(c: Ctx, id: string): Vitals | null {
  const t = c.w.scene.tokens[id];
  if (t?.kind === 'monster') return c.w.scene.monsters[id] ?? null;
  return c.w.characters[id]?.live ?? null;
}

/** Everyone loaded, in a fixed order: the board, then linked characters. */
function loadedIds(c: Ctx): string[] {
  const ids = [...c.w.scene.tokenOrder];
  for (const id of sortIds(Object.keys(c.w.characters))) if (!ids.includes(id) && c.w.characters[id]?.live) ids.push(id);
  return ids;
}

function refOf(c: Ctx, id: string): CreatureRef {
  return c.w.scene.tokens[id]?.kind === 'monster' ? { id, sceneId: c.w.scene.id } : { id, sceneId: null };
}

/** The loaded creature a reference names, if it is loaded. */
function local(c: Ctx, r: CreatureRef): string | null {
  if (r.sceneId === null) return c.w.characters[r.id]?.live ? r.id : null;
  return r.sceneId === c.w.scene.id && c.w.scene.monsters[r.id] ? r.id : null;
}

/** Does any effect other than `except` impose this condition on the creature? */
function imposedByEffect(c: Ctx, id: string, condition: Condition, except: string | null): boolean {
  return (vitalsOf(c, id)?.effects ?? []).some((fx) => fx.id !== except && fx.conditions.includes(condition));
}

/** Takes away a condition an effect imposed, unless something else still imposes it (another effect, or lying at 0 HP). */
function liftCondition(c: Ctx, id: string, condition: Condition, effectId: string) {
  const v = vitalsOf(c, id);
  if (!v?.conditions.includes(condition) || imposedByEffect(c, id, condition, effectId)) return;
  if (condition === 'unconscious' && v.hp === 0) return;
  live(c, id, { type: 'condition.removed', targetId: id, condition });
}

/** A new effect from a spell, not yet held by anyone. Starts the caster's concentration if it needs it. */
function makeEffect(c: Ctx, sp: SpellDef, caster: Creature, spec: EffectSpec, repeat: { ability: Ability; dc: number } | null): CreatureEffect {
  const fx: CreatureEffect = {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}`,
    spellId: sp.id,
    name: sp.name,
    caster: refOf(c, caster.id),
    concentration: sp.concentration,
    conditions: [...(spec.conditions ?? [])],
    mods: { ...(spec.mods ?? {}) },
    repeatSave: spec.repeatSave ? repeat : null,
    endsOnDamage: spec.endsOnDamage ?? false,
    endsAt: sp.durationRounds === null ? null : c.w.scene.clock + 6 * sp.durationRounds,
    tickOn: sp.durationRounds === null ? null : caster.id,
    /* A reaction in a fight, perhaps before the caster's turn this round: "until the start of your next turn" is the next one that starts. */
    ...(sp.castingTime === 'reaction' && sp.durationRounds === 1 && c.w.scene.mode === 'combat' && caster.inCombat ? { nextTurn: true } : {}),
    ...(spec.aftermath ? { aftermath: structuredClone(spec.aftermath) } : {}),
  };
  if (fx.concentration)
    live(c, caster.id, {
      type: 'concentration.started',
      targetId: caster.id,
      concentration: { effectId: fx.id, spellId: sp.id, name: sp.name, targets: [], endsAt: fx.endsAt },
    });
  return fx;
}

function gainEffect(c: Ctx, targetId: string, fx: CreatureEffect) {
  if (vitalsOf(c, targetId)?.effects.some((x) => x.id === fx.id)) return;
  /* Time has no hold on it (Fate Domain): slowing takes no hold. */
  if (fx.mods.slowed && creatureOf(c.w, targetId)?.traits?.timeless) return;
  live(c, targetId, { type: 'effect.gained', targetId, effect: structuredClone(fx) });
  if (fx.concentration) {
    const caster = local(c, fx.caster);
    const conc = caster ? vitalsOf(c, caster)!.concentration : null;
    if (caster && conc?.effectId === fx.id)
      live(c, caster, { type: 'concentration.changed', targetId: caster, targets: [...conc.targets, refOf(c, targetId)] });
  }
  for (const k of fx.conditions) addCondition(c, view(c, targetId), k, fx.caster.id);
}

/* ---------------- spell zones ---------------- */

/**
 * A spell's lasting area, put on the map (Moonbeam, Spirit Guardians, a
 * Flaming Sphere), and the caster's concentration on it when the spell
 * needs that.
 */
function placeZone(
  c: Ctx,
  sp: SpellDef,
  caster: Creature,
  st: Extract<SpellStep, { op: 'zone' }>,
  point: Cell | null,
  slot: number,
  saveDc: number,
): SpellZone {
  const id = `${c.w.scene.id}/${c.w.scene.version + 1}`;
  if (sp.concentration)
    live(c, caster.id, {
      type: 'concentration.started',
      targetId: caster.id,
      concentration: {
        effectId: id,
        spellId: sp.id,
        name: sp.name,
        targets: [],
        endsAt: sp.durationRounds === null ? null : c.w.scene.clock + 6 * sp.durationRounds,
      },
    });
  const extra = spellExtras(
    caster,
    sp,
    st.damage.map((d) => d.type),
  );
  const zone: SpellZone = {
    id,
    spellId: sp.id,
    name: sp.name,
    casterId: caster.id,
    kind: st.zone,
    at: st.zone === 'aura' ? null : point,
    radiusFt: st.radiusFt,
    reachFt: st.reachFt,
    save: { ability: st.ability, dc: saveDc },
    damage: [
      ...st.damage.map((d, k) => ({
        dice: scaleDice(d.dice, 1, d.perSlot, slot - sp.level),
        bonus: (d.bonus ?? 0) + (k === 0 ? extra.bonus : 0),
        type: d.type,
      })),
      ...(st.damage[0] ? extra.dice.map((dice) => ({ dice, bonus: 0, type: st.damage[0]!.type })) : []),
    ],
    half: st.half,
    enemiesOnly: !!st.enemiesOnly,
    slows: !!st.slows,
    struck: {},
    ...(st.costFt ? { costFt: st.costFt } : {}),
    ...(st.everyFt ? { everyFt: st.everyFt } : {}),
    ...(st.slipFt ? { slipFt: st.slipFt } : {}),
    ...(st.globe !== undefined ? { globe: st.globe + slot - sp.level } : {}),
    slot,
  };
  /* Ground that lies where it was cast is a picture that does something; the rest are zones. */
  if (st.zone === 'growth' || st.zone === 'cloud') placeArea(c, sp, caster, st, zone);
  else scene(c, { type: 'zone.added', zone });
  return zone;
}

/** Where a zone is centred now: its point, or its caster (an aura). */
function zoneCentre(c: Ctx, z: SpellZone): Cell | null {
  return z.at ?? c.w.scene.tokens[z.casterId]?.pos ?? null;
}

/** Does a creature's base at `pos` touch the zone's area? */
function inZone(c: Ctx, z: SpellZone, who: Creature, pos: Cell = who.pos): boolean {
  const o = zoneCentre(c, z);
  /* A cloud holds only those wholly inside it; the rest catch those they touch. */
  const edge = z.kind === 'cloud' ? -who.sizeFt / 2 : who.sizeFt / 2;
  if (!o || Math.hypot(pos.x - o.x, pos.y - o.y) > z.radiusFt + edge) return false;
  if (z.kind !== 'cloud') return true;
  /* Gas spreads round corners but not through walls: it holds only those standing on ground it reached. */
  const map = board(c).map;
  const ground = groundCells(map, o, z.radiusFt);
  return footCells(pos, who.sizeFt).every((p) => ground.has(p.y * map.width + p.x));
}

/**
 * Whether a globe keeps a spell of this slot level, coming from `from`, off
 * a creature: it stands inside a globe that holds out that level, and the
 * spell comes from outside that globe (one cast inside, or the globe's own
 * caster's, is not stopped).
 */
function warded(c: Ctx, slot: number, from: Cell | null, x: Creature): boolean {
  return (c.w.scene.zones ?? []).some((g) => {
    if (g.globe === undefined || slot > g.globe || !inZone(c, g, x)) return false;
    const o = zoneCentre(c, g);
    return !!o && !!from && Math.hypot(from.x - o.x, from.y - o.y) > g.radiusFt;
  });
}

/** The mark a zone's once-a-turn rule counts by: the turn in combat; outside it, the clock (time has to pass). */
const zoneMark = (c: Ctx) => (c.w.scene.combat ? turnMark(c) : -(c.w.scene.clock + 1));

/** The zone's save and damage, against one creature: rolled afresh each time. */
function zoneHurts(c: Ctx, z: SpellZone, x: Creature) {
  if (x.ethereal) return;
  /* A foul cloud: only the action is at stake, and nothing that shrugs off poison minds it. */
  if (z.kind === 'cloud') {
    if (x.immune.includes('poison') || x.conditionImmune.includes('poisoned')) return;
    requestSave(c, x, z.save.ability, z.save.dc, z.name, z.casterId, { op: 'reel' });
    return;
  }
  /* A bard's mask (Devil, Jester): a failure holds the creature until its next turn, when it saves again if still in the aura. */
  if (z.fails) {
    const fx: CreatureEffect = {
      id: z.id,
      spellId: z.spellId,
      name: z.name,
      caster: refOf(c, z.casterId),
      concentration: false,
      conditions: [...z.fails],
      mods: {},
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 6,
      tickOn: x.id,
      nextTurn: true,
    };
    requestSave(c, x, z.save.ability, z.save.dc, z.name, z.casterId, { op: 'spell', damage: [], half: false, effect: fx });
    return;
  }
  const damage: RolledDamage[] = z.damage.map((d) => {
    const r = rollDice(d.dice, c.rng);
    return { type: d.type, dice: d.dice, rolls: keptRolls(r), bonus: d.bonus, raw: Math.max(0, r.total + d.bonus) };
  });
  const school = spellEntry(z.spellId)?.school;
  requestSave(c, x, z.save.ability, z.save.dc, z.name, z.casterId, { op: 'spell', damage, half: z.half, effect: null, ...(school ? { school } : {}) });
}

/**
 * A creature meets a beam or aura: on entering it, or starting its turn in
 * it. Once a turn each; an aura spares the caster's friends.
 */
function zoneTouch(c: Ctx, z: SpellZone, id: string) {
  if (z.kind === 'storm' || z.kind === 'growth' || (id === z.casterId && z.kind !== 'cloud' && z.kind !== 'orb')) return;
  /* Mask of the Myrmidon and a bard's verses only help, as long as friends stand in them (creatureOf). */
  if (z.rally || z.verse || z.stifles || z.globe !== undefined || z.glyph) return;
  const x = creatureOf(c.w, id);
  if (!x || x.ethereal || !isAlive(x) || x.death.dead) return;
  /* An area reaching in from outside a globe stops at its edge. */
  if (z.slot !== undefined && warded(c, z.slot, zoneCentre(c, z), x)) return;
  const caster = creatureOf(c.w, z.casterId);
  if (z.enemiesOnly && (!caster || !isHostile(caster, x))) return;
  const mark = zoneMark(c);
  if (z.struck[id] === mark) return;
  scene(c, { type: 'zone.struck', id: z.id, creatureId: id, mark });
  zoneHurts(c, z, x);
}

/** A strike from a storm: everyone within its radius of the point saves. */
function zoneStrike(c: Ctx, z: SpellZone, point: Cell) {
  for (const id of c.w.scene.tokenOrder) {
    const x = creatureOf(c.w, id);
    if (!x || !isAlive(x) || x.death.dead) continue;
    if (Math.hypot(x.pos.x - point.x, x.pos.y - point.y) <= z.radiusFt + x.sizeFt / 2) zoneHurts(c, z, x);
  }
}

/**
 * A creature moved from `from` along `path`: any beam or aura it came into
 * catches it, and thorny ground it crossed (Spike Growth) cuts it.
 */
function zonesEntered(c: Ctx, id: string, from: Cell, path: Cell[]) {
  braceStrikes(c, id, from, path);
  slips(c, id, from, path);
  areasEntered(c, id, from, path);
  areasLetGo(c, id);
  for (const z of [...(c.w.scene.zones ?? [])]) {
    if (z.kind === 'growth') {
      thorns(c, z, id, from, path);
      if (z.shaft?.kind === 'tripwire' && z.at && z.shaft.to) tripwire(c, z, id, from, path);
      continue;
    }
    /* A cloud catches those who start their turn in it, not those passing through. */
    if (z.kind === 'storm' || z.kind === 'cloud' || z.kind === 'orb' || id === z.casterId) continue;
    const x = creatureOf(c.w, id);
    if (!x) return;
    if (inZone(c, z, x, from)) continue;
    if (path.some((p) => inZone(c, z, x, p))) zoneTouch(c, z, id);
  }
}

/** Brace: each foe that moves into a braced weapon's reach takes its damage, once while it is braced; no reaction, no roll to hit. */
function braceStrikes(c: Ctx, moverId: string, from: Cell, path: Cell[]) {
  const cb = c.w.scene.combat;
  if (!cb) return;
  const b = board(c);
  const mover = b.creatures[moverId];
  if (!mover) return;
  for (const id of c.w.scene.tokenOrder) {
    const g = b.creatures[id];
    const turn = cb.turns[id];
    if (!g || !turn?.bracing || id === moverId || !isHostile(g, mover) || (turn.braceHit ?? []).includes(moverId)) continue;
    if (!isAlive(g) || g.death.dead || g.hp === 0 || isIncapacitated(g)) continue;
    const atk = g.attacks.find((x) => x.id === turn.bracing);
    if (!atk) continue;
    const reach = atk.reachFt ?? 5;
    if (withinFt(g, { ...mover, pos: from }, reach) || !path.some((p) => withinFt(g, { ...mover, pos: p }, reach))) continue;
    const now = creatureOf(c.w, moverId);
    if (!now || !isAlive(now) || now.death.dead) return;
    scene(c, { type: 'brace.struck', creatureId: id, targetId: moverId });
    dealDamage(c, id, moverId, rollDamage(c, view(c, moverId), atk.damage, false, atk), false);
  }
}

/**
 * Icy ground, painted on the map or laid by a spell (Sleet Storm): a
 * Dexterity save for every 5 ft (or the spell's `slipFt`) the creature's
 * centre crossed on it this move; a failure leaves it prone where it stopped.
 */
function slips(c: Ctx, id: string, from: Cell, path: Cell[]) {
  const ice = [icyGround(c, from, path)];
  for (const z of c.w.scene.zones ?? [])
    if (z.kind === 'growth' && z.slipFt && z.at)
      ice.push({ feet: feetInside(board(c).map, from, path, z.at, z.radiusFt), every: z.slipFt, dc: z.save.dc, label: z.name, source: z.casterId });
  for (const s of ice)
    for (let k = Math.floor(s.feet / s.every + 1e-9); k > 0; k--) {
      const x = creatureOf(c.w, id);
      if (!x || !isAlive(x) || x.death.dead || x.hp === 0 || x.conditions.includes('prone')) return;
      requestSave(c, x, 'dex', s.dc, s.label, s.source, { op: 'condition', condition: 'prone' });
    }
}

/** The feet of a move that crossed ice, painted or laid (AreaEffect.slipDc): one sheet however many lie over each other, the worst it touched counting. */
function icyGround(c: Ctx, from: Cell, path: Cell[]): { feet: number; every: number; dc: number; label: string; source: string | null } {
  const b = board(c);
  const who = { every: AREA_EVERY_FT, dc: 0, label: 'Ice', source: null as string | null };
  const laid = (b.areas ?? []).filter((m) => m.effect!.slipDc);
  const { feet } = crossed(from, path, (p) => {
    let on = !!terrainAt(b.map, p.x, p.y)?.slippery;
    if (on && who.dc < SLIP_DC) Object.assign(who, { dc: SLIP_DC, label: 'Ice', source: null });
    for (const m of laid) {
      if (!inArea(b.map, m, p)) continue;
      on = true;
      if (who.dc < m.effect!.slipDc!) Object.assign(who, { dc: m.effect!.slipDc!, label: m.effect!.name, source: areaSource(c, m) });
    }
    return on;
  });
  return { ...who, feet };
}

/** Whose doing an area is: the caster's, while a spell of theirs holds it. */
const areaSource = (c: Ctx, m: MapImage): string | null => (m.source && creatureOf(c.w, m.source.casterId) ? m.source.casterId : null);

/** The areas, those of one name together, the worse first (what it deals, then its save). */
function areasByName(areas: readonly MapImage[]): MapImage[][] {
  const by = new Map<string, MapImage[]>();
  for (const m of areas) by.set(m.effect!.name, [...(by.get(m.effect!.name) ?? []), m]);
  const worth = (m: MapImage) => averageOf(m.effect!.thorns) * 1000 + averageOf(m.effect!.damage) * 100 + (m.effect!.save?.dc ?? 0);
  return [...by.values()].map((g) => g.sort((a, b) => worth(b) - worth(a)));
}

/** What an area does to those who come onto it or start a turn on it. */
const touches = (m: MapImage) => !!(m.effect!.damage || m.effect!.condition);

/** A creature moved: brambles it crossed cut it for every 5 ft, and fire, webs or gas it came into catch it. */
function areasEntered(c: Ctx, id: string, from: Cell, path: Cell[]) {
  const b = board(c);
  const groups = areasByName((b.areas ?? []).filter((m) => m.effect!.thorns || touches(m)));
  for (const g of groups) {
    const cuts = g.filter((m) => m.effect!.thorns);
    let worst: MapImage | null = null;
    const { feet } = crossed(from, path, (p) => {
      const at = cuts.findIndex((m) => inArea(b.map, m, p));
      if (at >= 0 && (!worst || cuts.indexOf(worst) > at)) worst = cuts[at]!;
      return at >= 0;
    });
    const times = Math.floor(feet / AREA_EVERY_FT + 1e-9);
    const x = creatureOf(c.w, id);
    if (!x || !isAlive(x) || x.death.dead) return;
    const cut = worst as MapImage | null;
    if (times && cut) {
      const parts = cut.effect!.thorns!.map((d) => ({ dice: scaleDice(d.dice, times), bonus: (d.bonus ?? 0) * times, type: d.type }));
      dealDamage(c, areaSource(c, cut), id, rollDamage(c, x, parts, false), false);
    }
    for (const m of g.filter(touches))
      if (crossed(from, path, (p) => inArea(b.map, m, p)).entered) {
        areaTouch(c, m, id);
        break;
      }
  }
}

/** A creature's turn starts on ground that acts then: fire, webs, gas. */
function areasAtTurnStart(c: Ctx, id: string) {
  const b = board(c);
  for (const g of areasByName((b.areas ?? []).filter((m) => touches(m) || m.effect!.reel))) {
    const x = creatureOf(c.w, id);
    if (!x) return;
    /* A foul cloud holds only those wholly inside it. */
    const m = g.find((a) => (a.effect!.reel ? footCells(x.pos, x.sizeFt).every((p) => inArea(b.map, a, p)) : inArea(b.map, a, x.pos)));
    if (m) areaTouch(c, m, id);
  }
}

/** An area's hold on creatures it caught (webs), for as long as it lies there. */
const areaHold = (c: Ctx, m: MapImage) => `${c.w.scene.id}/area-${m.id}`;

/** An area acts on a creature, once a turn for each name. */
function areaTouch(c: Ctx, m: MapImage, id: string) {
  const e = m.effect!;
  const x = creatureOf(c.w, id);
  if (!x || x.ethereal || !isAlive(x) || x.death.dead) return;
  const from = { x: Math.floor(m.x), y: Math.floor(m.y) };
  if (m.source && warded(c, m.source.slot, from, x)) return;
  const mark = zoneMark(c);
  if (c.w.scene.areaStruck?.[id]?.[e.name] === mark) return;
  const source = areaSource(c, m);
  const spared = !!e.condition && x.conditionImmune.includes(e.condition);
  if (e.reel) {
    if (x.immune.includes('poison') || x.conditionImmune.includes('poisoned')) return;
    scene(c, { type: 'area.struck', creatureId: id, name: e.name, mark });
    requestSave(c, x, e.save!.ability, e.save!.dc, e.name, source, { op: 'reel' });
    return;
  }
  const hold = areaHold(c, m);
  /* Already held by it: its save comes at the end of its turn. */
  const held = x.effects.some((fx) => fx.id === hold);
  if (!e.damage && (spared || held)) return;
  scene(c, { type: 'area.struck', creatureId: id, name: e.name, mark });
  const effect: CreatureEffect | null =
    e.condition && !spared && !held
      ? {
          id: hold,
          spellId: m.source?.spellId ?? AREA_HOLD,
          name: e.name,
          caster: refOf(c, source ?? id),
          concentration: false,
          conditions: [e.condition],
          mods: {},
          repeatSave: e.lasts === 'save' && e.save ? { ability: e.save.ability, dc: e.save.dc } : null,
          endsOnDamage: false,
          endsAt: c.w.scene.clock + (e.lasts === 'save' ? 60 : 6),
          tickOn: id,
          ...(e.lasts === 'save' ? {} : { nextTurn: true }),
        }
      : null;
  if (!e.save) {
    if (e.damage)
      dealDamage(
        c,
        source,
        id,
        rollDamage(
          c,
          x,
          e.damage.map((d) => ({ dice: d.dice, bonus: d.bonus ?? 0, type: d.type })),
          false,
        ),
        false,
      );
    const now = creatureOf(c.w, id);
    if (effect && now && isAlive(now) && !now.death.dead) gainEffect(c, id, effect);
    return;
  }
  const damage: RolledDamage[] = (e.damage ?? []).map((d) => {
    const r = rollDice(d.dice, c.rng);
    return { type: d.type, dice: d.dice, rolls: keptRolls(r), bonus: d.bonus ?? 0, raw: Math.max(0, r.total + (d.bonus ?? 0)) };
  });
  const school = m.source ? spellEntry(m.source.spellId)?.school : undefined;
  requestSave(c, x, e.save.ability, e.save.dc, e.name, source, {
    op: 'spell',
    damage,
    half: !!e.save.half,
    effect,
    ...(school ? { school } : {}),
    ...(m.source ? {} : { mundane: true }),
  });
}

/** Lets go of creatures held by ground (webs) that is gone, changed, or no longer under them. */
function areasLetGo(c: Ctx, only?: string) {
  const start = `${c.w.scene.id}/area-`;
  for (const id of only ? [only] : loadedIds(c))
    for (const fx of [...(vitalsOf(c, id)?.effects ?? [])]) {
      if (!fx.id.startsWith(start)) continue;
      const m = (c.w.scene.images ?? []).find((x) => areaHold(c, x) === fx.id);
      const at = c.w.scene.tokens[id]?.pos;
      const holds = !!m?.effect?.condition && fx.conditions.includes(m.effect.condition);
      /* What wears off by itself at the next turn (gas) stays with one who has left it. */
      if (holds && (!fx.repeatSave || !at || inArea(board(c).map, m!, at))) continue;
      if (!m || !holds || fx.repeatSave) loseEffect(c, id, fx.id, m ? 'off it' : 'it is gone');
    }
}

/**
 * Ground a spell lays (Sleet Storm, Spike Growth, Plant Growth, Stinking
 * Cloud): a round picture of it, spreading as far as walls let it, that does
 * what the spell does with the caster's numbers, held by the caster's
 * concentration if the spell needs that.
 */
function placeArea(c: Ctx, sp: SpellDef, caster: Creature, st: Extract<SpellStep, { op: 'zone' }>, zone: SpellZone) {
  const at = zone.at!;
  const damage = zone.damage.map(({ dice, bonus, type }) => ({ dice, type, ...(bonus ? { bonus } : {}) }));
  const cloud = zone.kind === 'cloud';
  const effect: AreaEffect = {
    name: sp.name,
    ...(st.costFt ? { costFt: st.costFt } : {}),
    ...(st.slipFt ? { slipDc: zone.save.dc } : {}),
    ...(st.everyFt && damage.length ? { thorns: damage } : {}),
    ...(cloud ? { save: { ability: st.ability, dc: zone.save.dc }, reel: true } : {}),
  };
  const art = cloud ? 'tile-poison-gas' : st.slipFt ? 'tile-ice' : st.everyFt ? 'tile-brambles' : 'tile-overgrowth';
  const image: MapImage = {
    id: `im${(c.w.scene.imageSeq ?? 0) + 1}`,
    art: `builtin/props/${art}.svg`,
    /* The middle of the cell the point names. */
    x: at.x + 0.5,
    y: at.y + 0.5,
    w: 2 * st.radiusFt,
    h: 2 * st.radiusFt,
    name: sp.name,
    scenery: true,
    tile: 5,
    area: 'circle',
    spreads: true,
    ragged: true,
    effect,
    source: { spellId: sp.id, name: sp.name, casterId: caster.id, ...(sp.concentration ? { effectId: zone.id } : {}), slot: zone.slot! },
  };
  const images = c.w.scene.images ?? [];
  const to = newImageAt(images, image);
  scene(c, { type: 'image.added', image, ...(to < images.length ? { at: to } : {}) });
}

/** A concentration over: the ground it held goes, or stays as ground of its own if the GM keeps it. */
function endAreas(c: Ctx, effectId: string) {
  const held = (c.w.scene.images ?? []).filter((m) => m.source?.effectId === effectId);
  for (const m of held) {
    if (!m.source!.kept) scene(c, { type: 'image.removed', id: m.id });
    else {
      const { source: _source, ...own } = m;
      scene(c, { type: 'image.set', id: m.id, image: own });
    }
  }
  if (held.length) areasLetGo(c);
}

/** A picture taken off the map: whom it held go free, and a spell that laid it ends with it. */
function dropImage(c: Ctx, m: MapImage) {
  scene(c, { type: 'image.removed', id: m.id });
  if (m.effect) areasLetGo(c);
  const held = m.source?.effectId;
  if (held && !(c.w.scene.images ?? []).some((x) => x.source?.effectId === held)) endEffect(c, held, 'the GM cleared it');
}

/**
 * Thorny ground: its damage, with no save, for every `everyFt` feet the
 * creature's centre travelled inside it on this move (its caster's too: the
 * thorns spare no one).
 */
function thorns(c: Ctx, z: SpellZone, id: string, from: Cell, path: Cell[]) {
  if (!z.everyFt || !z.damage.length || !z.at) return;
  const feet = feetInside(board(c).map, from, path, z.at, z.radiusFt);
  const times = Math.floor(feet / z.everyFt + 1e-9);
  const x = creatureOf(c.w, id);
  if (!times || !x || !isAlive(x) || x.death.dead) return;
  const parts: DamagePart[] = z.damage.map((d) => ({ dice: scaleDice(d.dice, times), bonus: d.bonus * times, type: d.type }));
  dealDamage(c, z.casterId, id, rollDamage(c, x, parts, false), false);
}

/** A creature's turn starts: the beams and auras it stands in catch it. */
function zonesAtTurnStart(c: Ctx, id: string) {
  const x = creatureOf(c.w, id);
  if (!x) return;
  for (const z of [...(c.w.scene.zones ?? [])]) if (z.kind !== 'storm' && z.kind !== 'growth' && z.kind !== 'orb' && inZone(c, z, x)) zoneTouch(c, z, id);
}

/** What a weapon effect's hit does after its damage (WeaponEffectDef): Crushing Blow, Trip, Twist the Blade, Rattle. */
function weaponFxHit(c: Ctx, attackerId: string, targetId: string, attack: Attack) {
  const fx = weaponEffect(attack.weaponFx!);
  const t = creatureOf(c.w, targetId);
  if (!fx || !t || !isAlive(t) || t.death.dead) return;
  const inFight = !!c.w.scene.combat && t.inCombat;
  const mark = (name: string, mods: EffectMods, untilEnd: boolean) =>
    gainEffect(c, targetId, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-wfx-${fx.id}`,
      spellId: `wfx:${fx.id}`,
      name,
      caster: refOf(c, attackerId),
      concentration: false,
      conditions: [],
      mods,
      repeatSave: null,
      endsOnDamage: false,
      /* In a fight the bleed goes at its turn's start and the rattle with its turn's end; out of one, within the round. */
      endsAt: inFight ? null : c.w.scene.clock + 6,
      tickOn: null,
      untilTurnEnd: inFight && untilEnd ? turnMark(c) : null,
    });
  if (fx.pushFt) {
    const from = view(c, attackerId).pos;
    const p = pushTo(board(c), t, from, fx.pushFt);
    if (p.ft > 0 || p.stoppedBy) scene(c, { type: 'pushed', creatureId: targetId, from: { ...t.pos }, to: p.to, ft: p.ft, stoppedBy: p.stoppedBy });
  }
  /* Trip: no save, but only the kinds it names (a humanoid). */
  if (fx.prone?.vs && fx.prone.vs.includes(view(c, targetId).creatureType) && !t.conditionImmune.includes('prone'))
    addCondition(c, view(c, targetId), 'prone', attackerId);
  if (fx.bleed) mark('Bleeding', { bleed: { dice: fx.bleed, type: attack.damage[0]?.type ?? 'piercing' } }, false);
  if (fx.rattle) mark('Rattled', { rattled: true }, true);
}

/** Twist the Blade: the wound bleeds as the holder's turn starts, then closes. */
function bleedAtTurnStart(c: Ctx, id: string) {
  const x = creatureOf(c.w, id);
  for (const fx of x?.effects.filter((f) => f.mods.bleed) ?? []) {
    const now = creatureOf(c.w, id);
    if (!now || !isAlive(now) || now.death.dead) return;
    loseEffect(c, id, fx.id, 'the wound bled');
    dealDamage(c, local(c, fx.caster), id, rollDamage(c, view(c, id), [{ dice: fx.mods.bleed!.dice, bonus: 0, type: fx.mods.bleed!.type }], false), false);
  }
}

/** Wounding: one more wound on the target, all of them in one effect. */
function wound(c: Ctx, attackerId: string, targetId: string) {
  const t = creatureOf(c.w, targetId);
  if (!t || !isAlive(t) || t.death.dead) return;
  const was = t.effects.find((f) => f.mods.wounds);
  const n = (was?.mods.wounds ?? 0) + 1;
  if (was) loseEffect(c, targetId, was.id, 'wounded again');
  gainEffect(c, targetId, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-wound${n}`,
    spellId: 'wounding',
    name: n === 1 ? 'Wounded' : `Wounded (${n})`,
    caster: refOf(c, attackerId),
    concentration: false,
    conditions: [],
    mods: { wounds: n },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: null,
    tickOn: null,
  });
}

/** Wounding, as the holder's turn starts: 1d4 necrotic for each wound, then a DC 15 Constitution save to close them all. */
function woundsAtTurnStart(c: Ctx, id: string) {
  const x = creatureOf(c.w, id);
  const fx = x?.effects.find((f) => f.mods.wounds);
  if (!x || !fx || !isAlive(x) || x.death.dead) return;
  const n = fx.mods.wounds!;
  scene(c, { type: 'wounds.bled', creatureId: id, wounds: n });
  dealDamage(c, local(c, fx.caster), id, rollDamage(c, x, [{ dice: `${n}d4`, bonus: 0, type: 'necrotic' }], false), false);
  const after = creatureOf(c.w, id);
  if (!after || !isAlive(after) || after.death.dead) return;
  requestSave(c, view(c, id), 'con', 15, 'Wounding', local(c, fx.caster), { op: 'repeat', effectId: fx.id });
}

/** Heroism: temporary hit points topped up to the spell's amount as the holder's turn starts. */
function heroismAtTurnStart(c: Ctx, id: string) {
  const x = creatureOf(c.w, id);
  if (!x || !isAlive(x) || x.death.dead) return;
  const fx = x.effects.filter((f) => f.mods.heroism && (f.endsAt === null || f.endsAt > c.w.scene.clock));
  /* Verse of Resolve: the same, from a friendly bard's verse it stands in. */
  const b = board(c);
  const verses = (c.w.scene.zones ?? []).filter(
    (z) => z.verse === 'resolve' && z.tempHp && x.verses?.includes('resolve') && b.creatures[z.casterId]?.side === x.side,
  );
  const sources = [...fx.map((f) => ({ n: f.mods.heroism!, name: f.name })), ...verses.map((z) => ({ n: z.tempHp!, name: z.name }))].sort((p, q) => q.n - p.n);
  const best = sources[0];
  if (best && best.n > x.tempHp) live(c, id, { type: 'tempHp.gained', targetId: id, before: x.tempHp, after: best.n, source: best.name });
}

/** The dryads singing `song` near a creature: friends of its, within 30 ft of it. */
function singersNear(b: Board, x: Creature, song: Song): Creature[] {
  return Object.values(b.creatures).filter(
    (d) => d.singer && d.id !== x.id && d.side === x.side && !isHostile(d, x) && d.effects.some((fx) => fx.mods.song === song) && withinFt(d, x, SONG_FT),
  );
}

/**
 * Song of the Dryad, as a friend's turn starts within 30 ft of a singing
 * dryad: the Eagle's speed and temporary hit points, the Spring's healing
 * (which gets the dying back up). Two dryads singing the same song give twice.
 */
function songsAtTurnStart(c: Ctx, id: string) {
  const b = board(c);
  const x = b.creatures[id];
  if (!x || x.ethereal || !isAlive(x) || x.death.dead) return;
  const spring = singersNear(b, x, 'spring').length;
  if (spring && x.hp < x.maxHp) heal(c, x, 3 * spring);
  const eagle = singersNear(b, x, 'eagle').length;
  if (!eagle) return;
  const now = creatureOf(c.w, id)!;
  if (5 * eagle > now.tempHp) live(c, id, { type: 'tempHp.gained', targetId: id, before: now.tempHp, after: 5 * eagle, source: 'Song of the Eagle' });
  gainEffect(c, id, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-eagle`,
    spellId: 'song-of-the-dryad',
    name: 'Song of the Eagle',
    caster: refOf(c, id),
    concentration: false,
    conditions: [],
    mods: { speedBonus: 10 * eagle },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: c.w.scene.clock + 6,
    tickOn: null,
    untilTurnEnd: turnMark(c),
  });
}

const SONG_NAMES: Record<Song, string> = { wolf: 'Song of the Wolf', eagle: 'Song of the Eagle', spring: 'Song of the Spring' };

/** How far a dryad's song carries, and how far from the druid a dryad may appear. */
const SONG_FT = 30;
const DRYAD_RANGE_FT = 60;

/** A creature a feature calls up, built as `token.place` builds a monster. */
function bondedMonster(c: Ctx, init: MonsterInit, bond: Bond): Monster {
  const { hp: _hp, tempHp: _t, conditions: _k, controller, slotsUsed: _s, effects: _fx, concentration: _conc, id: _id, ...stats } = structuredClone(init);
  return {
    ...stats,
    id: init.id!,
    name: uniqueName(c, init.name),
    creatureType: stats.creatureType ?? 'beast',
    spellcasting: stats.spellcasting ?? null,
    controller: controller ?? null,
    hp: init.hp ?? init.maxHp,
    tempHp: 0,
    conditions: [],
    death: freshDeath(),
    slotsUsed: freshSlots(),
    effects: [],
    concentration: null,
    bond,
  };
}

/** The nearest open place for a base of `d` ft around `p` (within 30 ft), or null. */
function openNear(c: Ctx, p: Cell, d: number): Cell | null {
  const b = board(c);
  const spots: Cell[] = [];
  for (let dy = -30; dy <= 30; dy += 5) for (let dx = -30; dx <= 30; dx += 5) if (dx || dy) spots.push({ x: p.x + dx, y: p.y + dy });
  spots.sort((a, z) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(z.x - p.x, z.y - p.y) || a.y - z.y || a.x - z.x);
  return spots.find((q) => onMap(c, q) && fits(b.map, q, d) && !occupantsAt(b, q, d).length) ?? null;
}

/** Where a once-a-long-rest spell grant's use is kept, in Vitals.usesSpent. */
export const grantKey = (spellId: string) => `grant:${spellId}`;

/* ---------------- Familiars and companions ---------------- */

/** The key of a character's familiar among its pets. */
export const FAMILIAR = 'familiar';
export const FIND_FAMILIAR = 'srd51:spell:find-familiar';
/** How far off a familiar may deliver its master's touch spell; how far from its master it comes back. */
export const FAMILIAR_TOUCH_FT = 100;
export const PET_CALL_FT = 30;

/** A character's familiar or companions standing on this map ('familiar', or the companion's id). */
export function petsOf(w: World, ownerId: string, key: string): Monster[] {
  return Object.values(w.scene.monsters).filter(
    (m) => !!w.scene.tokens[m.id] && ((m.bond?.casterId === ownerId && m.bond.pet === key) || (m.summon?.casterId === ownerId && m.summon.pet === key)),
  );
}

/** Creatures called up mid-fight join it right after `after`, each rolling initiative. */
function joinAfter(c: Ctx, after: string, ids: string[]) {
  let prev = after;
  for (const id of ids) {
    const cb = c.w.scene.combat!;
    const r = rollInitiative(c, view(c, id));
    const rest = cb.order.filter((x) => x !== id);
    const order = [...rest.slice(0, rest.indexOf(prev) + 1), id, ...rest.slice(rest.indexOf(prev) + 1)];
    const current = cb.order[cb.turnIndex]!;
    scene(c, { type: 'combat.joined', ...r, total: cb.initiative[after] ?? r.total, order, turnIndex: order.indexOf(current) });
    prev = id;
  }
}

/**
 * A familiar or companion comes to `at`, with the hit points its record
 * keeps: a token of its own, held by an effect on its owner, and its record
 * kept with the owner. `ownerTurn`: it acts in its owner's turn (as a
 * spell's weapon) rather than its own.
 */
function placePet(
  c: Ctx,
  who: Creature,
  key: string,
  rec: PetRecord,
  init: MonsterInit,
  at: Cell,
  o: {
    made: boolean;
    cost: 'action' | 'bonus' | 'none';
    lasts: number | null;
    art: string | null;
    familiar?: boolean;
    ownerTurn?: { moveFt: number; cost: 'action' | 'bonus' | 'none' };
  },
) {
  let id = `p${c.w.scene.version + 1}`;
  while (c.w.scene.tokens[id] || c.w.characters[id]) id += 'p';
  const fx: CreatureEffect = {
    id: `${c.w.scene.id}/${id}`,
    spellId: key === FAMILIAR ? 'familiar' : `companion:${key}`,
    name: rec.name,
    caster: refOf(c, who.id),
    concentration: false,
    conditions: [],
    mods: { summon: id },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: o.lasts === null ? null : c.w.scene.clock + o.lasts,
    tickOn: null,
    untilTurnEnd: null,
  };
  gainEffect(c, who.id, fx);
  const link = { casterId: who.id, effectId: fx.id };
  const monster = bondedMonster(
    c,
    { ...init, id, name: rec.name, controller: who.controller, hp: rec.hp },
    { ...link, pet: key, ...(o.familiar ? { familiar: true } : {}) },
  );
  if (o.ownerTurn) {
    delete monster.bond;
    monster.summon = { ...link, moveFt: o.ownerTurn.moveFt, cost: o.ownerTurn.cost, pet: key };
  }
  scene(c, { type: 'token.placed', token: { id, kind: 'monster', pos: { ...at }, side: who.side, hidden: false, art: o.art }, monster });
  live(c, who.id, { type: 'pet.set', targetId: who.id, key, pet: { ...rec, name: monster.name }, reason: o.made ? 'came' : 'called back' });
  scene(c, { type: 'pet.called', creatureId: who.id, key, petId: id, cost: o.cost, made: o.made });
  if (!o.ownerTurn && c.w.scene.mode === 'combat' && view(c, who.id).inCombat) joinAfter(c, who.id, [id]);
}

/** A familiar or companion leaving the map: its record keeps its hit points; one that fell is gone (a familiar for good, a companion till rebuilt). */
function petLeaves(c: Ctx, m: Monster) {
  const link = m.bond?.pet ? m.bond : m.summon?.pet ? m.summon : null;
  if (!link?.pet) return;
  const rec = c.w.characters[link.casterId]?.live?.pets?.[link.pet];
  if (!rec) return;
  const fell = m.hp === 0;
  const pet = !fell ? { ...rec, hp: m.hp } : m.bond?.familiar ? null : { ...rec, hp: 0, gone: true };
  live(c, link.casterId, { type: 'pet.set', targetId: link.casterId, key: link.pet, pet, reason: fell ? `${m.name} fell` : `${m.name} left` });
}

/** Where a familiar or companion may come: within 30 ft of its owner, on open floor nobody holds. */
function petSpot(c: Ctx, who: Creature, p: unknown, sizeFt: number, name: string): Cell {
  const q = isCell(p) && onMap(c, p) ? p : fail('invalid', 'that point is off the map');
  if (!withinFt(who, { pos: q, sizeFt }, PET_CALL_FT)) fail('out_of_range', `${name} comes within ${PET_CALL_FT} ft of ${who.name}`);
  const b = board(c);
  if (!fits(b.map, q, sizeFt)) fail('blocked', 'that space is not open floor');
  if (occupantsAt(b, q, sizeFt).length) fail('occupied', 'that space is taken');
  return { x: q.x, y: q.y };
}

/** A familiar as its form makes it: the form's numbers, named for its master. */
function familiarInit(def: MonsterDef, who: Creature): MonsterInit {
  return monsterInit(def, { id: 'familiar', name: `${who.name}'s ${def.name.toLowerCase()}` });
}

/** What calling a companion spends: a spell slot (the lowest left), or uses of a feature. */
function spendFor(c: Ctx, who: Creature, spends: string, amount: number, why: string) {
  if (spends === 'spell-slot') {
    const sc = who.spellcasting;
    const level = sc ? sc.slots.findIndex((n, k) => k > 0 && n - (who.slotsUsed[k] ?? 0) > 0) : -1;
    if (level < 1) fail('no_slot', `${who.name} has no spell slot left for ${why}`);
    live(c, who.id, { type: 'slot.used', targetId: who.id, level });
    return;
  }
  const f = c.w.characters[who.id]?.sheet?.features.find((x) => x.id === spends && x.uses);
  if (!f?.uses) return fail('invalid', `${why} draws on something ${who.name} does not have`);
  const used = who.usesSpent?.[f.id] ?? 0;
  const left = f.uses.max - used;
  if (left < amount) fail('invalid', `${who.name} has ${left > 0 ? `only ${left}` : 'no'} ${f.name} left`);
  live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: f.id, used: used + amount, reason: why });
}

/** A creature's turn ends: a burning ball beside it (Flaming Sphere) scorches it. */
function zonesAtTurnEnd(c: Ctx, id: string) {
  const x = creatureOf(c.w, id);
  if (!x) return;
  for (const z of [...(c.w.scene.zones ?? [])]) if (z.kind === 'orb' && inZone(c, z, x)) zoneTouch(c, z, id);
}

/** The ball's own radius, in feet (Flaming Sphere: 5 ft across). */
const ORB_FT = 2.5;

/**
 * Rolls a burning ball from its place toward `to`, foot by foot: it stops
 * short of a wall, and against the first creature it would run into, which
 * it rams. Where it comes to rest, and whom it rammed.
 */
function rollOrb(c: Ctx, z: SpellZone, to: Cell): { at: Cell; rammed: string | null } {
  const from = z.at!;
  const b = board(c);
  const n = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y));
  let at = from;
  for (let k = 1; k <= n; k++) {
    const p = { x: Math.round(from.x + ((to.x - from.x) * k) / n), y: Math.round(from.y + ((to.y - from.y) * k) / n) };
    if (!terrainAt(b.map, p.x, p.y)?.walkable) return { at, rammed: null };
    const hit = Object.values(b.creatures).find(
      (o) =>
        !o.ethereal &&
        isAlive(o) &&
        Math.hypot(o.pos.x - p.x, o.pos.y - p.y) < ORB_FT + o.sizeFt / 2 &&
        Math.hypot(o.pos.x - from.x, o.pos.y - from.y) >= ORB_FT + o.sizeFt / 2,
    );
    if (hit) return { at, rammed: hit.id };
    at = p;
  }
  return { at, rammed: null };
}

/* ---------------- ki (Kengo Disciple) ---------------- */

const kiLeft = (who: Creature) => (who.kiMax ?? 0) - (who.usesSpent?.ki ?? 0);

function spendKi(c: Ctx, who: Creature, n: number, reason: string) {
  if (kiLeft(who) < n) fail('no_ki', `${who.name} has no ki points left`);
  live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'ki', used: (who.usesSpent?.ki ?? 0) + n, reason });
}

/** Damage less `cut`, taken off part by part. */
function cutDamage(records: DamageRecord[], cut: number): DamageRecord[] {
  return records.map((p) => {
    const take = Math.min(p.applied, cut);
    cut -= take;
    return take > 0 ? { ...p, applied: p.applied - take } : p;
  });
}

/** Deflect Missiles: 1d10 + Dex + monk level off the hit's damage, part by part. */
function deflectMissile(c: Ctx, t: Creature, records: DamageRecord[]): DamageRecord[] {
  const r = rollDice('1d10', c.rng);
  const before = records.reduce((n, p) => n + p.applied, 0);
  const left = cutDamage(records, r.total + t.traits!.monk!.deflect!.amount);
  const after = left.reduce((n, p) => n + p.applied, 0);
  scene(c, { type: 'missile.deflected', creatureId: t.id, amount: before - after, caught: after === 0 });
  return left;
}

/** A missile caught whole is thrown back, for 1 ki: a ranged attack (20/60 ft) with the monk's Martial Arts die. */
function throwBack(c: Ctx, monkId: string, attackerId: string, missile: Attack) {
  const m = creatureOf(c.w, monkId);
  const a = creatureOf(c.w, attackerId);
  if (!m || !a || m.hp === 0 || isIncapacitated(m) || !isAlive(a) || a.death.dead || !isHostile(m, a) || kiLeft(m) < 1) return;
  const strike = m.attacks.find((x) => x.id === 'unarmed');
  if (!strike) return;
  const dex = abilityMod(m.abilities.dex);
  const prof = strike.toHit - abilityMod(m.abilities[strike.ability ?? 'str']);
  const back: Attack = {
    id: 'deflected',
    name: `${missile.name} (thrown back)`,
    kind: 'ranged',
    ability: 'dex',
    toHit: dex + prof,
    rangeFt: [20, 60],
    damage: [{ dice: strike.damage[0]?.dice ?? '1d4', bonus: dex, type: missile.damage[0]?.type ?? 'piercing' }],
    monk: true,
  };
  try {
    attackContext(board(c), monkId, attackerId, back);
  } catch (err) {
    if (err instanceof RuleError) return;
    throw err;
  }
  spendKi(c, m, 1, 'Deflect Missiles');
  resolveAttack(c, monkId, attackerId, back, true);
}

/**
 * Moth to the Flame: a foe in a Lantern Moth's bright light has hit someone else. The monk's reaction and 1 ki carry it up to half
 * its speed toward the foe, provoking nothing, and an unarmed strike if it ends within reach. Only where it can get within reach.
 */
function mothToFlame(c: Ctx, attackerId: string, hitId: string) {
  const b = board(c);
  const f = b.creatures[attackerId];
  if (!f || !isAlive(f) || f.death.dead) return;
  for (const id of c.w.scene.tokenOrder) {
    const m = b.creatures[id];
    if (!m || !m.traits?.lanternMoth?.moth || !m.lanternLit || m.id === hitId || m.id === f.id || !isHostile(m, f) || !withinFt(m, f, 15)) continue;
    const fist = m.attacks.find((a) => a.id === 'unarmed');
    if (!fist || kiLeft(m) < 1 || !autoReady(c, m, 'moth-flame')) continue;
    const reach = fist.reachFt ?? 5;
    let path: Cell[] = [];
    if (!withinFt(m, f, reach)) {
      const half = Math.floor(effectiveSpeed(m) / 2);
      const walk = walkCosts(b, m.id, half);
      if (!walk) continue;
      const { width: w, height: h } = b.map;
      const r = Math.ceil((m.sizeFt + f.sizeFt) / 2 + reach);
      let best: { at: Cell; cost: number } | null = null;
      for (let y = Math.max(0, f.pos.y - r); y <= Math.min(h - 1, f.pos.y + r); y++)
        for (let x = Math.max(0, f.pos.x - r); x <= Math.min(w - 1, f.pos.x + r); x++) {
          const cost = walk.costFt[y * w + x]!;
          if (Number.isFinite(cost) && (!best || cost < best.cost) && withinFt({ pos: { x, y }, sizeFt: m.sizeFt }, f, reach)) best = { at: { x, y }, cost };
        }
      const found = best && findPath(b, m.id, best.at, half);
      if (!found) continue;
      path = found.path;
    }
    scene(c, { type: 'reaction.used', creatureId: m.id, name: 'Moth to the Flame', forId: null });
    spendKi(c, m, 1, 'Moth to the Flame');
    scene(c, { type: 'moth.darted', creatureId: m.id, targetId: f.id, forId: hitId });
    if (path.length) {
      scene(c, { type: 'moved', creatureId: m.id, from: { ...m.pos }, path: path.map((p) => ({ x: p.x, y: p.y })), costFt: 0 });
      zonesEntered(c, m.id, m.pos, path);
    }
    const now = creatureOf(c.w, m.id);
    const foe = creatureOf(c.w, f.id);
    if (now && foe && isAlive(now) && !now.death.dead && now.hp > 0 && !isIncapacitated(now) && isAlive(foe) && !foe.death.dead)
      resolveAttack(c, m.id, f.id, 'unarmed', true);
    return;
  }
}

/** Bronze Body: what the monk's body took off the hit rings back on the attacker as thunder. */
function ringBack(c: Ctx, monkId: string, attackerId: string, amount: number) {
  scene(c, { type: 'bronze.rang', creatureId: monkId, attackerId, amount });
  const a = creatureOf(c.w, attackerId);
  if (amount <= 0 || !a || !isAlive(a) || a.death.dead) return;
  const part = { type: 'thunder' as const, dice: '0', bonus: amount };
  dealDamage(c, monkId, attackerId, [{ ...part, rolls: [], raw: amount, ...adjustDamage(a, part, amount) }], false);
}

/** Resonance: an unarmed hit adds a ring on the target (up to 3), all lasting until the end of the monk's next turn. */
function ring(c: Ctx, monkId: string, targetId: string) {
  const t = creatureOf(c.w, targetId);
  if (!t || !isAlive(t) || t.death.dead) return;
  const old = t.effects.find((fx) => fx.mods.rings && fx.caster.id === monkId);
  const rings = Math.min(3, (old?.mods.rings ?? 0) + 1);
  if (old) loseEffect(c, targetId, old.id, 'rings anew', true);
  gainEffect(c, targetId, {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-rings-${targetId}`,
    spellId: 'resonance',
    name: `Ringing (${rings})`,
    caster: refOf(c, monkId),
    concentration: false,
    conditions: [],
    mods: { rings },
    repeatSave: null,
    endsOnDamage: false,
    endsAt: c.w.scene.clock + 12,
    tickOn: monkId,
    ...(c.w.scene.combat ? { untilTurnEnd: turnMark(c), untilTurnEndOf: monkId } : {}),
  });
}

/** The foes within 30 ft that ring with this monk's rings, and how many each. */
function ringing(c: Ctx, m: Creature): { x: Creature; fx: CreatureEffect }[] {
  const b = board(c);
  const out: { x: Creature; fx: CreatureEffect }[] = [];
  for (const id of c.w.scene.tokenOrder) {
    const x = b.creatures[id];
    const fx = x?.effects.find((e) => e.mods.rings && e.caster.id === m.id);
    if (x && fx && isAlive(x) && !x.death.dead && isHostile(m, x) && withinFt(m, x, 30)) out.push({ x, fx });
  }
  return out;
}

/** Open Hand Technique, on a Flurry of Blows hit: topple (Dex save or prone), push (Str save or 15 ft away), or stifle (no reactions until the end of the monk's next turn). */
function openHand(c: Ctx, m: Creature, targetId: string, technique: Technique) {
  const t = creatureOf(c.w, targetId);
  if (!t || !isAlive(t) || t.death.dead || !m.traits?.monk) return;
  const dc = m.traits.monk.dc;
  if (technique === 'topple') requestSave(c, t, 'dex', dc, 'Open Hand Technique', m.id, { op: 'spell', damage: [], half: false, effect: null, prone: true });
  else if (technique === 'push')
    requestSave(c, t, 'str', dc, 'Open Hand Technique', m.id, { op: 'spell', damage: [], half: false, effect: null, push: { from: m.pos, ft: 15 } });
  else
    gainEffect(c, t.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-stifle-${t.id}`,
      spellId: 'open-hand-technique',
      name: 'Open Hand Technique',
      caster: refOf(c, m.id),
      concentration: false,
      conditions: [],
      mods: { stifled: true },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 12,
      tickOn: m.id,
      ...(c.w.scene.combat ? { untilTurnEnd: turnMark(c), untilTurnEndOf: m.id } : {}),
    });
}

/** The Sanctuary DC warding a creature now: a spell's, or a monk's Tranquility while unbroken since its last long rest. */
function wardDc(who: Creature): number | null {
  const fx = who.effects.find((x) => x.mods.sanctuary);
  if (fx) return fx.mods.sanctuary!;
  const monk = who.traits?.monk;
  return monk?.tranquility && (who.usesSpent?.tranquility ?? 0) < 1 ? monk.dc : null;
}

/**
 * Sanctuary: before attacking or casting at a warded foe, a Wisdom save. A
 * failure turns it aside: nothing is spent, but that creature is off limits
 * to it for the rest of the turn. True when it balked.
 */
function balks(c: Ctx, who: Creature, targetIds: string[]): boolean {
  for (const id of targetIds) {
    if (id === who.id) continue;
    const t = creatureOf(c.w, id);
    if (!t || !isHostile(who, t)) continue;
    const dc = wardDc(t);
    if (dc === null) continue;
    if ((who.turn.balked ?? []).includes(id)) fail('invalid', `${who.name} cannot bring themselves to target ${t.name} this turn (Sanctuary)`);
    if (rollSave(c, who, 'wis', dc, 'Sanctuary', 'server')) continue;
    scene(c, { type: 'sanctuary.balked', creatureId: who.id, targetId: id });
    return true;
  }
  return false;
}

/** The warded creature attacked or cast at a foe: its Sanctuary ends, and a monk's Tranquility until its next long rest. */
function breakWard(c: Ctx, id: string) {
  const who = creatureOf(c.w, id);
  if (!who) return;
  for (const fx of [...who.effects]) if (fx.mods.sanctuary) loseEffect(c, id, fx.id, `${who.name} turned on a foe`);
  if (who.traits?.monk?.tranquility && (who.usesSpent?.tranquility ?? 0) < 1)
    live(c, id, { type: 'uses.spent', targetId: id, featureId: 'tranquility', used: 1, reason: 'Tranquility broken' });
}

/** Stunning Strike, readied, on a melee hit: 1 ki, and a Con save against the monk's ki DC or stunned until the end of its next turn. */
function stunningStrike(c: Ctx, m: Creature, targetId: string, readyId: string) {
  loseEffect(c, m.id, readyId, 'the strike landed', true);
  const t = creatureOf(c.w, targetId);
  if (!t || !isAlive(t) || t.death.dead || kiLeft(m) < 1 || !m.traits?.monk) return;
  spendKi(c, m, 1, 'Stunning Strike');
  const stunned: CreatureEffect = {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-stun-${t.id}`,
    spellId: 'stunning-strike',
    name: 'Stunning Strike',
    caster: refOf(c, m.id),
    concentration: false,
    conditions: ['stunned'],
    mods: {},
    repeatSave: null,
    endsOnDamage: false,
    /* In a fight, the monk's next turn ending takes it away; the clock is a backstop. */
    endsAt: c.w.scene.clock + 12,
    tickOn: m.id,
    ...(c.w.scene.combat ? { untilTurnEnd: turnMark(c), untilTurnEndOf: m.id } : {}),
  };
  requestSave(c, t, 'con', m.traits.monk.dc, 'Stunning Strike', m.id, { op: 'spell', damage: [], half: false, effect: stunned });
}

/** Venom Fang, on an unarmed hit that carried it: the readied 1 ki (Thousand Fangs spends none), then a Con save against the monk's ki DC or poisoned until the end of its next turn. */
function venomFang(c: Ctx, m: Creature, targetId: string, how: 'ki' | 'free') {
  if (how === 'ki') {
    for (const fx of m.effects) if (fx.mods.venomReady) loseEffect(c, m.id, fx.id, 'the fang struck', true);
    spendKi(c, m, 1, 'Venom Fang');
  }
  scene(c, { type: 'venom.bit', creatureId: m.id, targetId, free: how === 'free' });
  const t = creatureOf(c.w, targetId);
  if (!t || !isAlive(t) || t.death.dead || !m.traits?.monk) return;
  const poisoned: CreatureEffect = {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-venom-${t.id}`,
    spellId: 'venom-fang',
    name: 'Venom Fang',
    caster: refOf(c, m.id),
    concentration: false,
    conditions: ['poisoned'],
    mods: {},
    repeatSave: null,
    endsOnDamage: false,
    endsAt: c.w.scene.clock + 12,
    tickOn: m.id,
    ...(c.w.scene.combat ? { untilTurnEnd: turnMark(c), untilTurnEndOf: m.id } : {}),
  };
  requestSave(c, t, 'con', m.traits.monk.dc, 'Venom Fang', m.id, { op: 'spell', damage: [], half: false, effect: poisoned });
}

/** Follow-Through: its attacks spent, once a turn, 1 ki for one more attack at a creature it has not attacked this turn. */
function followThrough(c: Ctx, a: Creature, targetId: string, attackId: string, spent: boolean) {
  if (!a.traits?.kengo?.followThrough) fail('invalid', `${a.name} has no Follow-Through`);
  if (!spent || a.turn.attacksMade === 0) fail('invalid', `Follow-Through comes after ${a.name}'s attacks with the Attack action`);
  if (a.turn.followThrough) fail('no_attacks_left', 'Follow-Through is once a turn');
  if ((a.turn.targets ?? []).includes(targetId)) fail('invalid', `Follow-Through needs a creature ${a.name} has not attacked this turn`);
  view(c, targetId);
  attackContext(board(c), a.id, targetId, attackId);
  spendKi(c, a, 1, 'Follow-Through');
  resolveAttack(c, a.id, targetId, attackId, false, undefined, 'followThrough');
}

/** Where combat stands, as one number that grows turn by turn. */
const turnMark = (c: Ctx) => (c.w.scene.combat ? c.w.scene.combat.round * 1000 + c.w.scene.combat.turnIndex : 0);

/**
 * An effect ending leaves another behind (Haste: lethargy). In combat it
 * lasts until the holder ends its next turn; outside combat, a round of time.
 */
function sufferAftermath(c: Ctx, holderId: string, fx: CreatureEffect) {
  const after = fx.aftermath!;
  const holder = creatureOf(c.w, holderId);
  if (!holder || holder.death.dead) return;
  const inFight = !!c.w.scene.combat && holder.inCombat;
  const next: CreatureEffect = {
    id: `${fx.id}-after`,
    spellId: fx.spellId,
    name: after.name,
    caster: fx.caster,
    concentration: false,
    conditions: [],
    mods: structuredClone(after.mods),
    repeatSave: null,
    endsOnDamage: false,
    /* In combat, a backstop two rounds on; the holder's turn ending is what takes it away. */
    endsAt: c.w.scene.clock + (inFight ? 12 : 6),
    tickOn: null,
    untilTurnEnd: inFight ? turnMark(c) : null,
  };
  gainEffect(c, holderId, next);
}

/**
 * An effect with two halves spent apart (Shimmery Barbs: edge and ward):
 * the used half goes, and what is left stays on, as the same effect anew.
 */
function spendHalf(c: Ctx, holderId: string, k: 'edge' | 'ward', reason: string) {
  for (const fx of vitalsOf(c, holderId)?.effects ?? []) {
    if (!fx.mods[k]) continue;
    loseEffect(c, holderId, fx.id, reason);
    const rest = { ...fx.mods };
    delete rest[k];
    if (rest.edge || rest.ward) gainEffect(c, holderId, { ...structuredClone(fx), id: `${fx.id}+`, mods: rest });
  }
}

function loseEffect(c: Ctx, holderId: string, effectId: string, reason: string, fromCaster = false) {
  const fx = vitalsOf(c, holderId)?.effects.find((x) => x.id === effectId);
  if (!fx) return;
  const maxBefore = fx.mods.maxHp ? (creatureOf(c.w, holderId)?.maxHp ?? 0) : 0;
  live(c, holderId, { type: 'effect.lost', targetId: holderId, effectId, reason });
  /* A maximum that falls back (Aid ending) takes current hit points over it with it. */
  if (fx.mods.maxHp) {
    const x = creatureOf(c.w, holderId);
    if (x && x.maxHp < maxBefore && x.hp > x.maxHp)
      live(c, holderId, { type: 'vitals.set', targetId: holderId, before: { hp: x.hp }, after: { hp: x.maxHp }, cause: 'effect', reason: `${fx.name} ended` });
  }
  for (const k of fx.conditions) liftCondition(c, holderId, k, effectId);
  if (fx.aftermath) sufferAftermath(c, holderId, fx);
  if (fx.mods.frenzied) frenzyToll(c, holderId, fx);
  if (fx.mods.rage !== undefined && c.w.scene.combat?.fury?.includes(holderId)) scene(c, { type: 'rage.fed', creatureId: holderId, fed: false });
  /* The weapon it kept on the map goes with it (Spiritual Weapon); a Mirrorsoul's reflection may burst as it goes. */
  if (fx.mods.summon && fx.spellId === MIRROR_REFLECTION) shatter(c, holderId, fx.mods.summon);
  if (fx.mods.summon && c.w.scene.tokens[fx.mods.summon]) removeToken(c, fx.mods.summon);
  /* Heroism's temporary hit points go with it. */
  if (fx.mods.heroism) {
    const x = creatureOf(c.w, holderId);
    if (x && x.tempHp > 0)
      live(c, holderId, {
        type: 'vitals.set',
        targetId: holderId,
        before: { tempHp: x.tempHp },
        after: { tempHp: 0 },
        cause: 'effect',
        reason: `${fx.name} ended`,
      });
  }
  if (!fx.concentration || fromCaster) return;
  const caster = local(c, fx.caster);
  const conc = caster ? vitalsOf(c, caster)!.concentration : null;
  if (!caster || conc?.effectId !== effectId) return;
  const me = refOf(c, holderId);
  live(c, caster, { type: 'concentration.changed', targetId: caster, targets: conc.targets.filter((t) => t.id !== me.id || t.sceneId !== me.sceneId) });
  settleConcentration(c, caster);
}

const promptFor = (p: SavePrompt, effectId: string) =>
  (p.then.op === 'spell' && p.then.effect?.id === effectId) || ((p.then.op === 'repeat' || p.then.op === 'concentration') && p.then.effectId === effectId);

/** A concentration holding nobody, with no saves still to come, is over. */
function settleConcentration(c: Ctx, casterId: string) {
  const conc = vitalsOf(c, casterId)?.concentration;
  if (!conc || conc.targets.length || c.w.scene.prompts.some((p) => promptFor(p, conc.effectId))) return;
  /* A zone on the map is what it holds (Moonbeam). */
  if ((c.w.scene.zones ?? []).some((z) => z.id === conc.effectId) || (c.w.scene.images ?? []).some((m) => m.source?.effectId === conc.effectId)) return;
  /* A mark whose creature has gone waits to be moved (Hunter's Mark). */
  if (marking(conc.spellId)) return;
  endConcentration(c, casterId, 'no one is affected');
}

/** `broken`: it was lost, not let go (a failed save, 0 hit points, incapacitated): a Channel Weaver's staff overflows. */
function endConcentration(c: Ctx, casterId: string, reason: string, broken = false) {
  const conc = vitalsOf(c, casterId)?.concentration;
  if (!conc) return;
  live(c, casterId, { type: 'concentration.ended', targetId: casterId, effectId: conc.effectId, reason });
  for (const z of c.w.scene.zones ?? []) if (z.id === conc.effectId) scene(c, { type: 'zone.removed', id: z.id, reason });
  endAreas(c, conc.effectId);
  for (const p of [...c.w.scene.prompts]) if (promptFor(p, conc.effectId)) scene(c, { type: 'save.closed', promptId: p.id });
  for (const t of conc.targets) {
    const id = local(c, t);
    if (id) loseEffect(c, id, conc.effectId, reason, true);
  }
  /* A mask's hold on those who failed its save goes with it. */
  for (const id of loadedIds(c)) loseEffect(c, id, conc.effectId, reason, true);
  /* Gather the Weave: the staff's Charge overflows if it was broken, and fades if it was let go. */
  if (conc.spellId === WEAVE_GATHER) {
    const x = creatureOf(c.w, casterId);
    const n = x ? weaveCharge(x) : 0;
    if (x && n > 0) {
      if (broken) overflow(c, casterId, n);
      else setCharge(c, x, 0, 'Gather the Weave ended');
    }
  }
}

/** The dice a marking spell (Hunter's Mark) adds, if the spell is one. */
function marking(spellId: string): string | null {
  const sp = spell(spellId);
  const st = sp?.steps.find((x) => x.op === 'apply');
  return st && st.op === 'apply' ? (st.mods?.mark ?? null) : null;
}

/** Ends an effect everywhere it can be reached: the caster's concentration, and every holder loaded. */
function endEffect(c: Ctx, effectId: string, reason: string) {
  /* A verse is a zone of its own, held by no concentration. */
  for (const z of [...(c.w.scene.zones ?? [])]) if (z.verse && z.id === effectId) scene(c, { type: 'zone.removed', id: z.id, reason });
  for (const id of loadedIds(c)) if (vitalsOf(c, id)?.concentration?.effectId === effectId) endConcentration(c, id, reason);
  for (const id of loadedIds(c)) loseEffect(c, id, effectId, reason);
}

/**
 * Takes away effects that have run out by the clock. In combat they run out
 * as their creature's turn starts (`onTurnOf`), so a one-minute spell lasts
 * ten full rounds. When a round starts, those timed to a creature with no
 * turn coming (not in `withTurns`) run out at once; when the GM lets time
 * pass, everything due does.
 */
function expire(c: Ctx, onTurnOf: string | null, withTurns?: Set<string>) {
  const now = c.w.scene.clock;
  const due = (ticker: string | null) => (onTurnOf !== null ? ticker === onTurnOf : !withTurns || ticker === null || !withTurns.has(ticker));
  for (const id of loadedIds(c)) {
    for (const fx of [...(vitalsOf(c, id)?.effects ?? [])]) {
      if (fx.endsAt === null || (fx.endsAt > now && !(fx.nextTurn && onTurnOf !== null)) || !due(fx.tickOn)) continue;
      const caster = fx.concentration ? local(c, fx.caster) : null;
      if (caster && vitalsOf(c, caster)?.concentration?.effectId === fx.id) endConcentration(c, caster, 'duration');
      else loseEffect(c, id, fx.id, 'duration');
    }
    const conc = vitalsOf(c, id)?.concentration;
    if (conc && conc.endsAt !== null && conc.endsAt <= now && due(id)) endConcentration(c, id, 'duration');
    if (due(id)) endVerses(c, id, 'duration', (z) => z.endsAt !== undefined && z.endsAt <= now);
    /* Wild Shape: the hours run out as its turn comes round. */
    const form = vitalsOf(c, id)?.form;
    if (form && form.endsAt !== null && form.endsAt <= now && due(id)) leaveShape(c, id, 'its time ran out', 'none');
    /* Ground broken for a while (Earthshaker): whole again as its maker's turn comes round. */
    if (due(id))
      for (const z of [...(c.w.scene.zones ?? [])])
        if (!z.verse && z.casterId === id && z.endsAt !== undefined && z.endsAt <= now) scene(c, { type: 'zone.removed', id: z.id, reason: 'duration' });
  }
}

/* ---------------- a wizard's arcane school (the original traditions) ---------------- */

/** A school feature at work, for the log; `cost` what it took in a fight. */
function schoolUsed(c: Ctx, who: Creature, name: string, cost: 'action' | 'bonus' | 'none', more: { targetId?: string; note?: string } = {}) {
  const inFight = c.w.scene.mode === 'combat' && who.inCombat;
  scene(c, { type: 'school.used', creatureId: who.id, name, cost: inFight ? cost : 'none', ...more });
}

/** The wizard acting: on its turn in a fight (the action or bonus action unspent), otherwise its controller. */
function schoolActor(c: Ctx, id: string, cost: 'action' | 'bonus' | 'none'): Creature {
  if (cost !== 'none') return paladinActs(c, id, cost);
  const seen = view(c, id);
  const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
  const who = inFight ? acting(c, seen.id) : seen;
  if (!inFight) {
    noPending(c);
    control(c, who);
  }
  if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
  return who;
}

/** A once-a-rest school feature: refused when spent, else spent now. */
function spendSchool(c: Ctx, who: Creature, key: string, name: string, rest: 'short' | 'long') {
  const used = who.usesSpent?.[key] ?? 0;
  if (used >= 1) fail('invalid', `${who.name} has used ${name}: it comes back after a ${rest === 'short' ? 'short or long' : 'long'} rest`);
  live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: key, used: used + 1, reason: name });
}

/** An effect a school feature puts on a creature: until the start of `whose` next turn, or for `secs` out of step with turns. */
function schoolEffect(c: Ctx, by: Creature, tag: string, name: string, mods: EffectMods, span: 'brief' | 'turn' | number, whose = by.id): CreatureEffect {
  const fighting = !!c.w.scene.combat;
  return {
    id: `${c.w.scene.id}/${c.w.scene.version + 1}-${tag}`,
    spellId: `school:${tag.split('-')[0]}`,
    name,
    caster: refOf(c, by.id),
    concentration: false,
    conditions: [],
    mods,
    repeatSave: null,
    endsOnDamage: false,
    ...(span === 'brief'
      ? { endsAt: c.w.scene.clock + 6, tickOn: whose, nextTurn: fighting }
      : span === 'turn'
        ? { endsAt: c.w.scene.clock + 6, tickOn: null, ...(fighting ? { untilTurnEnd: turnMark(c) - 1 } : {}) }
        : { endsAt: c.w.scene.clock + span, tickOn: null }),
  };
}

/** Null Field (an Abjurer's): a foe's damaging spell does the Abjurer's Intelligence modifier less to its side within 10 ft of it (itself too). */
function nullField(c: Ctx, sourceId: string | null, targetId: string, parts: DamageRecord[]): DamageRecord[] {
  const t = creatureOf(c.w, targetId);
  const src = sourceId ? creatureOf(c.w, sourceId) : null;
  if (!t || !src || !isHostile(src, t) || !parts.some((p) => p.applied > 0)) return parts;
  const b = board(c);
  const abjurer = c.w.scene.tokenOrder
    .map((id) => b.creatures[id])
    .find(
      (x): x is Creature =>
        !!x?.traits?.wizard?.nullField && x.side === t.side && x.hp > 0 && !isIncapacitated(x) && !x.death.dead && (x.id === t.id || withinFt(x, t, 10)),
    );
  if (!abjurer) return parts;
  const before = parts.reduce((n, p) => n + p.applied, 0);
  const cut = cutDamage(parts, abjurer.traits!.wizard!.int);
  const took = before - cut.reduce((n, p) => n + p.applied, 0);
  schoolUsed(c, abjurer, 'Null Field', 'none', { targetId, note: `${took} less to ${t.name}` });
  return cut;
}

/** Withering (a Necromancer's): necrotic from its spell leaves the creature regaining half from healing until the necromancer's next turn. */
function withering(c: Ctx, sourceId: string | null, targetId: string, parts: DamageRecord[]) {
  const src = sourceId ? creatureOf(c.w, sourceId) : null;
  if (!src?.traits?.wizard?.wither || !parts.some((p) => p.type === 'necrotic' && p.applied > 0)) return;
  const t = creatureOf(c.w, targetId);
  if (!t || !isAlive(t) || t.death.dead || t.id === src.id) return;
  for (const fx of t.effects) if (fx.mods.withered && fx.caster.id === src.id) loseEffect(c, targetId, fx.id, 'withered anew');
  gainEffect(c, targetId, schoolEffect(c, src, `withered-${targetId}`, 'Withered', { withered: true }, 'brief'));
}

/** A spell's damage landing: Null Field first, then the damage, then Withering. */
function spellHurts(c: Ctx, sourceId: string | null, targetId: string, parts: DamageRecord[], crit: boolean) {
  const cut = nullField(c, sourceId, targetId, parts);
  dealDamage(c, sourceId, targetId, cut, crit);
  withering(c, sourceId, targetId, cut);
}

/** Compelled Step (an Enchanter's): a creature that failed a save against its enchantment spell may be walked 10 ft, this turn. */
function compelOffer(c: Ctx, sourceId: string, targetId: string) {
  const src = creatureOf(c.w, sourceId);
  const t = creatureOf(c.w, targetId);
  if (!src?.traits?.wizard?.compel || !t || t.id === src.id || !isAlive(t) || t.death.dead || t.sizeFt > 10) return;
  if (src.effects.some((fx) => fx.mods.compel === targetId)) return;
  gainEffect(c, src.id, schoolEffect(c, src, `compel-${targetId}`, `Compelled Step (${t.name})`, { compel: targetId }, 'turn'));
}

/**
 * A hit and the schools: Refraction splits a radiant spell attack's beam
 * onto another foe; Dazzling Shell glares at a melee attacker; Seen It
 * Before marks the one that hit a diviner.
 */
function schoolOnHit(c: Ctx, attackerId: string, targetId: string, attack: Attack, spellId: string | undefined) {
  const a = creatureOf(c.w, attackerId);
  const t = creatureOf(c.w, targetId);
  if (!a || !t || a.id === t.id) return;
  const aw = a.traits?.wizard;
  if (spellId && aw?.refraction && attack.damage.some((d) => d.type === 'radiant')) {
    const b = board(c);
    const other = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter(
        (x): x is Creature => !!x && x.id !== t.id && x.id !== a.id && isAlive(x) && !x.death.dead && !x.ethereal && isHostile(a, x) && withinFt(x, t, 10),
      )
      .sort((x, z) => distanceFt(x, t) - distanceFt(z, t) || c.w.scene.tokenOrder.indexOf(x.id) - c.w.scene.tokenOrder.indexOf(z.id))[0];
    if (other) {
      schoolUsed(c, a, 'Refraction', 'none', { targetId: other.id, note: `the beam splits onto ${other.name}` });
      spellHurts(c, a.id, other.id, rollDamage(c, other, [{ dice: '0', bonus: aw.int, type: 'radiant' }], false), false);
    }
  }
  const tw = t.traits?.wizard;
  const attacker = creatureOf(c.w, attackerId);
  if (!tw || !attacker || !isAlive(attacker) || attacker.death.dead || !isHostile(t, attacker)) return;
  if (tw.dazzle && attack.kind === 'melee' && !t.armored && !attacker.dazzled) {
    schoolUsed(c, t, 'Dazzling Shell', 'none', { targetId: attacker.id, note: `${attacker.name} is dazzled: disadvantage on its next attack` });
    gainEffect(c, attacker.id, schoolEffect(c, t, `dazzled-${attacker.id}`, 'Dazzled', { dazzled: true }, 60));
  }
  if (tw.seen) {
    for (const fx of attacker.effects) if (fx.mods.seenBy === t.id) loseEffect(c, attacker.id, fx.id, 'seen anew');
    const fx = schoolEffect(c, t, `seen-${attacker.id}`, `Seen by ${t.name}`, { seenBy: t.id }, 12);
    gainEffect(c, attacker.id, c.w.scene.combat ? { ...fx, untilTurnEnd: turnMark(c), untilTurnEndOf: t.id } : fx);
  }
}

/** After a spell is cast: Warding Glyph (abjuration), Doorstep (conjuration), Hardened Skin (transmutation); each for 1st level or higher. */
function schoolOnCast(c: Ctx, plan: CastPlan) {
  const caster = creatureOf(c.w, plan.caster.id);
  const w = caster?.traits?.wizard;
  if (!caster || !w || plan.slot < 1 || plan.sp.level < 1 || caster.hp === 0) return;
  const school = plan.sp.school;
  if (w.glyph && school === 'abjuration') {
    const first = plan.targets.map((id) => creatureOf(c.w, id)).find((x) => !!x);
    const at = plan.point ?? first?.pos ?? caster.pos;
    const near = withinFt(caster, { pos: at, sizeFt: 5 }, 30) ? at : caster.pos;
    for (const z of [...(c.w.scene.zones ?? [])]) if (z.glyph && z.casterId === caster.id) scene(c, { type: 'zone.removed', id: z.id, reason: 'a new glyph' });
    scene(c, {
      type: 'zone.added',
      zone: {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-glyph`,
        spellId: 'warding-glyph',
        name: 'Warding Glyph',
        casterId: caster.id,
        kind: 'aura',
        at: { x: near.x, y: near.y },
        radiusFt: 10,
        reachFt: 0,
        save: { ability: 'wis', dc: w.dc },
        damage: [],
        half: false,
        enemiesOnly: false,
        slows: false,
        glyph: 2,
        struck: {},
        endsAt: c.w.scene.clock + 6,
      },
    });
  }
  if (w.doorstep && school === 'conjuration' && !caster.effects.some((fx) => fx.mods.doorstep))
    gainEffect(c, caster.id, schoolEffect(c, caster, 'doorstep', 'Doorstep', { doorstep: true }, 'turn'));
  if (w.hardened && school === 'transmutation') {
    for (const fx of caster.effects) if (fx.spellId === 'school:hardened') loseEffect(c, caster.id, fx.id, 'hardened anew');
    gainEffect(c, caster.id, schoolEffect(c, caster, 'hardened', 'Hardened Skin', { acBonus: 1 }, 'brief'));
  }
}

/** Volatile Summons (a Conjurer's): what its spell called up bursts as it falls, 1d6 force a spell level on its foes within 5 ft (Dex save, half). */
function volatileBurst(c: Ctx, t: Creature, link: { casterId: string; effectId: string }) {
  const caster = creatureOf(c.w, link.casterId);
  const w = caster?.traits?.wizard;
  if (!caster || !w?.volatile) return;
  const spellId = vitalsOf(c, caster.id)?.effects.find((x) => x.id === link.effectId)?.spellId;
  const level = spellId === 'familiar' ? 1 : spellId ? spellEntry(spellId)?.level : undefined;
  if (level === undefined) return;
  const b = board(c);
  const caught = c.w.scene.tokenOrder
    .map((id) => b.creatures[id])
    .filter((x): x is Creature => !!x && x.id !== t.id && isAlive(x) && !x.death.dead && !x.ethereal && isHostile(caster, x) && withinFt(x, t, 5));
  schoolUsed(c, caster, 'Volatile Summons', 'none', { note: `${t.name} bursts${caught.length ? `: ${caught.map((x) => x.name).join(', ')}` : ''}` });
  const dice = `${Math.max(1, level)}d6`;
  for (const x of caught) {
    const r = rollDice(dice, c.rng);
    requestSave(c, x, 'dex', w.dc, 'Volatile Summons', caster.id, {
      op: 'spell',
      damage: [{ type: 'force', dice, rolls: keptRolls(r), bonus: 0, raw: r.total }],
      half: true,
      effect: null,
    });
  }
}

/** Unravel's pick: the spell (3rd level or lower) to end on a creature: one its friends cast on a foe of the wizard, one its foes cast on a friend; the highest. */
function unravelPick(who: Creature, t: Creature, effectId: unknown): CreatureEffect {
  const spellFx = t.effects.filter((fx) => {
    const sp = spellEntry(fx.spellId);
    return !fx.gm && !!sp && sp.level >= 1 && sp.level <= 3;
  });
  if (typeof effectId === 'string')
    return spellFx.find((fx) => fx.id === effectId) ?? fail('invalid', `no spell of 3rd level or lower by that name holds ${t.name}`);
  const level = (fx: CreatureEffect) => spellEntry(fx.spellId)!.level;
  /* A curse on a friend, a blessing on a foe. */
  const harms = (fx: CreatureEffect) => {
    const d = spell(fx.spellId);
    return !!d && isHostileSpell(d);
  };
  const wanted = spellFx.filter((fx) => (isHostile(who, t) ? !harms(fx) : harms(fx)));
  return [...(wanted.length ? wanted : spellFx)].sort((a, z) => level(z) - level(a))[0] ?? fail('invalid', `no spell of 3rd level or lower holds ${t.name}`);
}

/* ---------------- spells ---------------- */

/**
 * What a caster's features add to one damage roll of this spell (Empowered
 * Evocation, Agonizing Blast): a bonus, and dice of the spell's first type.
 * `first`: the cast's first hit, which every such feature adds to; a later
 * hit gets only those that add to each hit.
 */
function spellExtras(caster: Creature, sp: SpellDef, types: DamageType[], first = true): { bonus: number; dice: string[] } {
  const all = (caster.traits?.spellDamage ?? []).filter(
    (x) =>
      (first || x.eachHit) &&
      (!x.school || x.school === sp.school) &&
      (!x.spells || x.spells.includes(sp.id)) &&
      (!x.types || x.types.some((y) => types.includes(y))),
  );
  /* Quickened Pulse (Bloodbound): below half its hit points, its spellcasting modifier on one damage roll. */
  const pulse =
    first && caster.traits?.bloodbound && caster.spellcasting && caster.hp * 2 < caster.maxHp
      ? Math.max(0, abilityMod(caster.abilities[caster.spellcasting.ability]))
      : 0;
  return { bonus: all.reduce((n, x) => n + x.bonus, 0) + pulse, dice: all.flatMap((x) => (x.dice ? [x.dice] : [])) };
}

/** A spell's damage dice as cast: scaled for the slot and the caster's level, with what features add. */
function spellDamageDice(specs: DamageSpec[], sp: SpellDef, slot: number, caster: Creature): { dice: string; type: DamageType; bonus: number }[] {
  const tier = sp.cantripScaling ? cantripTier(caster.spellcasting!.casterLevel) : 1;
  const extra = spellExtras(
    caster,
    sp,
    specs.map((d) => d.type),
  );
  const grows = sp.growsAt ? sp.growsAt.levels.filter((l) => caster.spellcasting!.casterLevel >= l).length : 0;
  return [
    ...specs.map((d, i) => ({
      dice: scaleDice(scaleDice(d.dice, tier, d.perSlot, slot - sp.level), 1, sp.growsAt?.dice, grows),
      type: d.type,
      bonus: (d.bonus ?? 0) + (i === 0 ? extra.bonus : 0),
    })),
    ...(specs[0] ? extra.dice.map((dice) => ({ dice, type: specs[0]!.type, bonus: 0 })) : []),
  ];
}

/** How many dice an expression rolls. */
function diceCount(expr: string): number {
  return parseDice(expr).reduce((n, t) => n + ('sides' in t ? t.count : 0), 0);
}

function spellDamage(c: Ctx, specs: DamageSpec[], sp: SpellDef, slot: number, caster: Creature, empower = 0): RolledDamage[] {
  /* The player's own dice where they rolled them. */
  const rng = c.spellDice ?? c.rng;
  const parts = spellDamageDice(specs, sp, slot, caster);
  const rolled = parts.map((d) => rollDice(d.dice, rng));
  /* Empowered Spell: the worst dice rolled again, by the server. */
  if (empower) rerollWorst(rolled, empower, c.rng);
  return parts.map((d, k) => {
    const r = rolled[k]!;
    return { type: d.type, dice: d.dice, rolls: keptRolls(r), bonus: d.bonus, raw: Math.max(0, r.total + d.bonus) };
  });
}

/**
 * A damaging spell its caster's player rolls (Roll button or their own dice):
 * it waits for the damage before anything of it happens. The GM's never waits.
 */
function waitForSpellDamage(c: Ctx, plan: CastPlan, intent: Extract<SceneIntent, { type: 'cast' }>): boolean {
  const { sp, caster, slot } = plan;
  /* Discharge: its dice and type are the staff's, rolled by the server. */
  if (sp.id === WEAVE_DISCHARGE) return false;
  if (c.actor.role === 'gm' || rollBy(c.w.scene.settings, caster.controller, 'spellDamage', !engineOn(c)) === 'engine') return false;
  const live = (id: string) => {
    const x = creatureOf(c.w, id);
    return !!x && isAlive(x) && !x.death.dead;
  };
  const parts: CastWait['parts'] = sp.steps.flatMap((st) => {
    const one = (targetId?: string) =>
      spellDamageDice(st.op === 'save' || st.op === 'damage' ? (st.damage ?? []) : [], sp, slot, caster).map((d) => ({
        ...d,
        count: diceCount(d.dice),
        ...(targetId ? { targetId } : {}),
      }));
    if (st.op === 'save' && st.damage?.length && [...new Set(plan.targets)].some(live)) return one();
    if (st.op === 'damage') return plan.targets.filter(live).flatMap((id) => one(id));
    return [];
  });
  if (!parts.length) return false;
  scene(c, { type: 'cast.waiting', wait: { casterId: caster.id, intent: structuredClone(intent), name: sp.name, deadline: deadlineFrom(c), parts } });
  return true;
}

/** What an uploaded class's healing features add to this spell's healing, cast with a slot. */
function healExtras(caster: Creature, sp: SpellDef, slot: number): number {
  return (caster.traits?.healBonuses ?? [])
    .filter((x) => (!x.school || x.school === sp.school) && (!x.spells || x.spells.includes(sp.id)))
    .reduce((n, x) => n + x.bonus + (x.plusSpellLevel ? slot : 0), 0);
}

function toRecords(t: Creature, rolled: RolledDamage[]): DamageRecord[] {
  return rolled.map((d) => ({ ...d, ...adjustDamage(t, { dice: d.dice, bonus: d.bonus, type: d.type }, d.raw) }));
}

interface CastPlan {
  sp: SpellDef;
  caster: Creature;
  slot: number;
  cost: 'action' | 'bonus' | 'reaction' | 'none';
  targets: string[];
  area: string[] | null;
  point: Cell | null;
  toward: Cell | null;
  /** The form picked (a spell's variants; Enlarge/Reduce: enlarge or reduce). */
  variant: string | null;
  /** Metamagic, and what it costs in sorcery points with Elemental Affinity's ward. */
  meta: Metamagic[];
  points: number;
  ward: boolean;
  /** Careful Spell: the creatures spared; Heightened Spell: the one whose save has disadvantage. */
  careful: string[];
  heightened: string | null;
  /** Empowered Spell: how many damage dice may be rolled again. */
  empower: number;
  /** Crimson Rite: no slot spent, hit points instead. */
  rite: boolean;
  /** Cast as a ritual: no slot spent. */
  ritual: boolean;
  /** Cast by Swift Change (a Transmuter): no slot spent, its use instead. */
  swift: boolean;
  /** Granted by a feature: `free`, no slot spent; `limited`, once between long rests. */
  grant: { free: boolean; limited: boolean } | null;
  /** Cast from the Mirrorsoul's reflection: its space; or a touch spell delivered by the caster's familiar (`familiar`). */
  glass: { id: string; pos: Cell; familiar?: boolean } | null;
}

/** What a Metamagic option costs on this spell cast with this slot (Twinned: the spell's level, 1 for a cantrip). */
export const metamagicCost = (m: Metamagic, slot: number) => (m === 'twinned' ? Math.max(1, slot) : m === 'heightened' ? 3 : m === 'quickened' ? 2 : 1);

/** The damage types a spell deals. */
const spellDamageTypes = (sp: SpellDef): DamageType[] =>
  sp.steps.flatMap((st) => ((st.op === 'save' || st.op === 'damage' || st.op === 'attack') && st.damage ? st.damage.map((d) => d.type) : []));

/** Why this Metamagic does nothing for this spell (null: it can be used). */
export function metamagicWhy(m: Metamagic, sp: SpellDef, slot: number): string | null {
  const t = sp.target;
  const saves = sp.steps.some((st) => st.op === 'save');
  switch (m) {
    case 'careful':
      return saves ? null : 'only on a spell that calls for saves';
    case 'heightened':
      return saves ? null : 'only on a spell that calls for a save';
    case 'empowered':
      return spellDamageTypes(sp).length ? null : 'only on a spell that deals damage';
    case 'extended':
      return sp.durationRounds !== null && sp.durationRounds >= 10 ? null : 'only on a spell that lasts a minute or more';
    case 'distant':
      return sp.rangeFt === 'self' ? 'not on a spell with a range of self' : null;
    case 'quickened':
      return sp.castingTime === 'action' ? null : 'only on a spell cast with an action';
    case 'twinned':
      return isArea(t) || t.kind === 'self' || t.kind === 'foes' || t.kind === 'point' || t.kind === 'darts' || targetCount(sp, slot) !== 1
        ? 'only on a spell that targets one creature and no more'
        : null;
    case 'subtle':
      return 'nothing to hide here: no one in Graywatch counters a spell by seeing it cast';
  }
}

/** Checks everything about a cast before anything happens. */
function planCast(c: Ctx, i: Extract<SceneIntent, { type: 'cast' }>): CastPlan {
  const gmSpell = typeof i.spellId === 'string' && !spell(i.spellId) ? spellEntry(i.spellId) : undefined;
  if (gmSpell) fail('invalid', `${gmSpell.name} is played with the GM: tick its slot off by hand`);
  let sp: SpellDef = (typeof i.spellId === 'string' && spell(i.spellId)) || fail('unknown_spell', `no spell "${String(i.spellId).slice(0, 64)}"`);
  const who = view(c, i.casterId);
  const inFight = c.w.scene.mode === 'combat' && who.inCombat;
  if (who.raging !== undefined) fail('invalid', `${who.name} is raging and cannot cast spells`);
  if (who.form) fail('invalid', `${who.name} cannot cast spells in the shape of a ${who.form.name.toLowerCase()}`);
  /* A reaction spell (house rule): cast at any moment, on anyone's turn, with the reaction; never in the middle of something waiting. */
  if (inFight && sp.castingTime === 'reaction') {
    noPending(c);
    control(c, who);
    if (who.turn.reactionUsed) fail('no_action', `${who.name} has already used their reaction this round`);
    if (who.effects.some((fx) => fx.mods.slowed)) fail('no_action', `${who.name} is slowed and cannot take reactions`);
    if (who.stifled) fail('no_action', `${who.name} cannot take reactions right now`);
  } else if (inFight) acting(c, who.id);
  else {
    noPending(c);
    /* Out of combat any spell may be cast, harmful ones too: free of action cost, as the GM allows. */
    control(c, who);
  }
  if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot cast right now`);
  const sc = who.spellcasting;
  /* Ritual Casting: a ritual spell, out of a fight, with no slot; a wizard's from the spellbook, prepared or not. */
  const ritual = !!i.ritual;
  if (ritual) {
    if (!sp.ritual) fail('invalid', `${sp.name} is not a ritual`);
    if (!sc?.rituals?.includes(sp.id)) fail('unknown_spell', `${who.name} cannot cast ${sp.name} as a ritual`);
    if (inFight) fail('wrong_mode', `a ritual takes ten minutes more to cast: not in the middle of combat`);
    if (i.rite || (Array.isArray(i.meta) && i.meta.length) || i.ward) fail('invalid', 'a ritual is cast as it is: no Metamagic or Crimson Rite');
  } else if (!sc || !sc.spells.includes(sp.id)) fail('unknown_spell', `${who.name} cannot cast ${sp.name}`);
  if (actionUses(sp)) {
    const used = who.usesSpent?.[actionUseKey(sp.id)] ?? 0;
    if (used >= actionUses(sp))
      fail(
        'no_slot',
        sp.recharge
          ? `${sp.name} has not recharged yet`
          : sp.perRest
            ? `${who.name} has used ${sp.name}: it comes back after a short or long rest`
            : `${who.name} has used ${sp.name} ${sp.perDay === 1 ? 'once' : `${sp.perDay} times`} today`,
      );
  }
  if (inFight && sp.castingTime === 'longer') fail('wrong_mode', `${sp.name} takes ${sp.castingText ?? 'too long'} to cast: not in the middle of combat`);
  /* Metamagic: known, not more than one (Empowered aside), and of use on this spell. */
  const meta = Array.isArray(i.meta) ? [...new Set(i.meta)] : [];
  for (const m of meta) {
    if (!METAMAGIC.includes(m)) fail('invalid', `no Metamagic "${String(m).slice(0, 32)}"`);
    if (!who.traits?.metamagic?.includes(m)) fail('invalid', `${who.name} does not know ${METAMAGIC_NAMES[m]}`);
  }
  if (meta.filter((m) => m !== 'empowered').length > 1) fail('invalid', 'only one Metamagic on a spell, besides Empowered Spell');
  const cost = inFight && sp.castingTime !== 'longer' ? (meta.includes('quickened') && sp.castingTime === 'action' ? 'bonus' : sp.castingTime) : 'none';
  if (cost === 'action' && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
  if (cost === 'bonus' && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);

  let slot = 0;
  const rite = !!i.rite;
  /* A spell a feature grants: with no slot (an invocation at will, Mystic Arcanum), or with one but once between long rests. */
  const grant = sc?.grants?.[sp.id];
  const free = !!grant?.free;
  const limited = !!grant?.per && (free || !grant.known);
  if (limited && (who.usesSpent?.[grantKey(sp.id)] ?? 0) >= 1)
    fail('no_slot', `${who.name} has used ${grant!.source}: it comes back after a ${grant!.per === 'short' ? 'short or long' : 'long'} rest`);
  if (free && rite) fail('invalid', `${sp.name} needs no slot: no Crimson Rite for it`);
  /* Swift Change: a transmutation spell of 1st to 3rd level at its own level, with no slot, once a long rest. */
  const swift = !!i.swift;
  if (swift) {
    if (!who.traits?.wizard?.swift) fail('invalid', `${who.name} has no Swift Change`);
    if (sp.school !== 'transmutation' || sp.level < 1 || sp.level > 3) fail('invalid', 'Swift Change casts a transmutation spell of 1st to 3rd level');
    if ((who.usesSpent?.['swift-change'] ?? 0) >= 1) fail('no_slot', `${who.name} has used Swift Change: it comes back after a long rest`);
    if (ritual || rite || free) fail('invalid', 'Swift Change goes alone: no ritual, Crimson Rite or granted casting with it');
  }
  if (free) slot = grant!.level ?? sp.level;
  else if (ritual || swift) slot = sp.level;
  else if (sp.level > 0) {
    slot = i.slot ?? defaultSlot(sc!.slots, sp.level);
    if (!Number.isInteger(slot) || slot < sp.level || slot > 9) fail('invalid', `${sp.name} needs a slot of level ${sp.level}-9`);
    if (rite) {
      /* Crimson Rite: a slot level it has, paid in hit points, once between rests. */
      const uses = who.traits?.bloodbound?.rite ?? 0;
      if (!uses) fail('invalid', `${who.name} knows no Crimson Rite`);
      if ((who.usesSpent?.['crimson-rite'] ?? 0) >= uses) fail('invalid', `${who.name} has used Crimson Rite: it comes back after a rest`);
      if (!((sc!.slots[slot] ?? 0) > 0)) fail('no_slot', `${who.name} has no level ${slot} slots`);
      if (who.hp <= RITE_PER_LEVEL * slot)
        fail('invalid', `Crimson Rite at level ${slot} takes ${RITE_PER_LEVEL * slot} hit points; ${who.name} has ${who.hp}`);
    } else {
      const left = (sc!.slots[slot] ?? 0) - (who.slotsUsed[slot] ?? 0);
      if (left <= 0) fail('no_slot', `${who.name} has no level ${slot} slots left`);
    }
  } else if (rite) fail('invalid', 'Crimson Rite is for a spell of 1st level or higher');
  if (sp.id === WEAVE_DISCHARGE && weaveCharge(who) <= 0) fail('invalid', `${who.name}'s staff holds no Charge`);
  for (const m of meta) {
    const why = metamagicWhy(m, sp, slot);
    if (why) fail('invalid', `${METAMAGIC_NAMES[m]}: ${why}`);
  }
  /* Elemental Affinity: a spell of the ancestor's damage type. */
  const ward = !!i.ward;
  if (ward && (!who.traits?.affinity || !spellDamageTypes(sp).includes(who.traits.affinity)))
    fail('invalid', `${who.name} can ward only casting a spell of their ancestor's damage type`);
  const points = meta.reduce((n, m) => n + metamagicCost(m, slot), 0) + (ward ? 1 : 0);
  /* Blood Price: what points it lacks, a Bloodbound pays in hit points (left after a Crimson Rite). */
  const payable = sorceryLeft(who) + bloodPoints(who, who.hp - (rite ? RITE_PER_LEVEL * slot : 0));
  if (points > payable) fail('invalid', `${who.name} has ${payable} sorcery points to spend; that takes ${points}`);
  /* Distant Spell: twice the range, or 30 ft for a touch. Extended Spell: twice as long, up to 24 hours. */
  if (meta.includes('distant')) sp = { ...sp, rangeFt: sp.rangeFt === 'touch' ? 30 : sp.rangeFt === 'self' ? sp.rangeFt : sp.rangeFt * 2 };
  /* Eldritch Spear: farther. */
  const reach = who.traits?.spellRange;
  if (reach?.spells.includes(sp.id) && typeof sp.rangeFt === 'number' && reach.ft > sp.rangeFt) sp = { ...sp, rangeFt: reach.ft };
  if (meta.includes('extended') && sp.durationRounds !== null) sp = { ...sp, durationRounds: Math.min(14_400, sp.durationRounds * 2) };
  const twin = meta.includes('twinned');

  /* Cast from the glass (Mirrorsoul): range, sight and areas are measured from the reflection. */
  let from: Creature = who;
  let glass: { id: string; pos: Cell; familiar?: boolean } | null = null;
  if (i.familiar) {
    /* Find Familiar: a touch spell delivered by the familiar, within 100 ft, with its reaction. */
    if (i.glass) fail('invalid', 'cast from the reflection or through the familiar, not both');
    if (sp.rangeFt !== 'touch') fail('invalid', `only a touch spell goes through a familiar; ${sp.name} is not one`);
    const f = petsOf(c.w, who.id, FAMILIAR)[0] ?? fail('invalid', `${who.name}'s familiar is not here`);
    const fam = view(c, f.id);
    if (!withinFt(who, fam, FAMILIAR_TOUCH_FT)) fail('out_of_range', `${fam.name} must be within ${FAMILIAR_TOUCH_FT} ft of ${who.name}`);
    if (fam.hp === 0 || isIncapacitated(fam)) fail('incapacitated', `${fam.name} cannot act`);
    if (c.w.scene.combat?.turns[fam.id]?.reactionUsed) fail('no_action', `${fam.name} has already used its reaction`);
    from = { ...who, pos: { ...fam.pos } };
    glass = { id: fam.id, pos: { ...fam.pos }, familiar: true };
  }
  if (i.glass) {
    if (!who.traits?.mirrorsoul) fail('invalid', `${who.name} has no reflection to cast from`);
    if (sp.id === MIRROR_REFLECTION) fail('invalid', 'the reflection is called from where you stand');
    const r = reflectionOf(c.w, who) ?? fail('invalid', `${who.name}'s reflection is not on the map`);
    from = { ...who, pos: { ...r.pos } };
    glass = { id: r.id, pos: { ...r.pos } };
  }
  const b = board(c);
  const t = sp.target;
  let targets: string[] = [];
  let area: string[] | null = null;
  if (isArea(t)) {
    area = spellArea(b, sp, from, i.point, i.toward).creatures.filter((id) => id !== glass?.id);
    targets = area;
  } else if (t.kind === 'point') {
    const at = checkSpellPoint(b, sp, from, i.point);
    /* A familiar comes in an open space, in a form its master may take (the chain's only with Pact of the Chain). */
    if (sp.steps.some((st) => st.op === 'familiar')) {
      const form = sp.variants?.find((x) => x.id === i.variant);
      const def = form && monsterDef(form.monster ?? form.id);
      if (form?.chain && !who.traits?.pactChain) fail('invalid', `only a warlock of the chain's familiar can be a ${form.label}`);
      if (def && !fits(b.map, at, SIZE_FT[def.size])) fail('blocked', 'that space is not open floor');
      if (def && occupantsAt(b, at, SIZE_FT[def.size]).length) fail('occupied', 'that space is taken');
    }
    /* A weapon appears in an open space, and may strike a creature beside it at once (Spiritual Weapon). */
    if (sp.steps.some((st) => st.op === 'summon')) {
      if (!fits(b.map, at, 5)) fail('blocked', 'that space is not open floor');
      if (occupantsAt(b, at, 5).length) fail('occupied', 'that space is taken');
      const ids = Array.isArray(i.targets) ? i.targets : [];
      if (ids.length > 1) fail('invalid', `${sp.name} strikes one creature as it appears`);
      if (ids.length && sp.id === MIRROR_REFLECTION) fail('invalid', 'a reflection strikes nobody');
      for (const id of ids) {
        const x = view(c, id);
        if (!isAlive(x) || x.death.dead) fail('target_dead', `${x.name} is dead`);
        if (!withinFt({ pos: at, sizeFt: 5 }, x, 5)) fail('out_of_range', `${x.name} is not within 5 ft of where ${sp.name} appears`);
        if (charmedBy(who).includes(x.id)) fail('charmed', `${who.name} is charmed by ${x.name} and cannot attack them`);
      }
      targets = [...ids];
    }
  } else if (t.kind === 'foes') {
    /* Every enemy still standing in range, with nothing solid between. */
    targets = c.w.scene.tokenOrder.filter((id) => {
      const x = b.creatures[id];
      if (!x || x.ethereal || x.id === who.id || !isAlive(x) || x.death.dead || x.hp === 0 || !isHostile(who, x)) return false;
      try {
        checkSpellTarget(b, sp, from, x);
        return true;
      } catch {
        return false;
      }
    });
    if (!targets.length) fail('invalid', `no enemy is in range and in sight of ${sp.name}`);
  } else if (t.kind === 'self') {
    /* Nothing to aim. */
  } else {
    const ids = Array.isArray(i.targets) && i.targets.length ? i.targets : fail('invalid', `${sp.name} needs a target`);
    const n = targetCount(sp, slot) + (twin ? 1 : 0);
    if (twin && new Set(ids).size !== 2) fail('invalid', 'Twinned Spell: name two creatures');
    if (t.kind === 'darts') {
      if (ids.length !== n) fail('invalid', `${sp.name} has ${n} darts: name a target for each`);
    } else {
      if (new Set(ids).size !== ids.length) fail('invalid', 'a target is named twice');
      if (ids.length > n || (!t.upTo && ids.length !== n)) fail('invalid', `${sp.name} takes ${t.upTo ? 'up to ' : ''}${n} target${n === 1 ? '' : 's'}`);
    }
    for (const id of new Set(ids)) {
      const x = view(c, id);
      if (!isAlive(x) || x.death.dead) fail('target_dead', `${x.name} is dead`);
      if (t.kind === 'creatures' && t.types && !t.types.includes(x.creatureType)) fail('invalid', `${sp.name} only affects ${t.types.join(' or ')}s`);
      if (t.kind === 'creatures' && t.unarmored && x.armored) fail('invalid', `${x.name} is wearing armor`);
      if (isHostileSpell(sp) && x.id === who.id) fail('invalid', `${who.name} cannot target themselves with ${sp.name}`);
      if (isHostileSpell(sp) && charmedBy(who).includes(x.id)) fail('charmed', `${who.name} is charmed by ${x.name} and cannot target them with ${sp.name}`);
      checkSpellTarget(b, sp, from, x);
    }
    if (t.kind === 'creatures' && t.nearFirstFt) {
      const [first, ...rest] = ids.map((id) => view(c, id));
      for (const z of rest) if (!withinFt(first!, z, t.nearFirstFt)) fail('out_of_range', `${z.name} must be within ${t.nearFirstFt} ft of ${first!.name}`);
    }
    if (t.kind === 'creatures' && t.withinFtOfEachOther) {
      const xs = ids.map((id) => view(c, id));
      for (const a of xs)
        for (const z of xs)
          if (a.id < z.id && !withinFt(a, z, t.withinFtOfEachOther))
            fail('out_of_range', `${a.name} and ${z.name} must be within ${t.withinFtOfEachOther} ft of each other`);
    }
    targets = [...ids];
  }
  /* Granted on oneself only (Armor of Shadows). */
  if (free && grant!.self && targets.some((id) => id !== who.id)) fail('invalid', `${grant!.source}: ${sp.name} on yourself only`);
  const isPt = (p: unknown): p is Cell => !!p && Number.isInteger((p as Cell).x) && Number.isInteger((p as Cell).y);
  return {
    sp,
    caster: who,
    slot,
    cost,
    targets,
    area,
    point: aimsAtPoint(t) && isPt(i.point) ? { x: i.point.x, y: i.point.y } : null,
    toward: aimsToward(t) && isPt(i.toward) ? { x: i.toward.x, y: i.toward.y } : null,
    variant: variantOf(sp, i.variant),
    grant: grant ? { free, limited } : null,
    meta,
    points,
    ward,
    rite,
    ritual,
    swift,
    glass,
    ...spellMeta(c, who, meta, targets, i.heightened),
  };
}

/** Careful Spell's spared (allies among the targets, up to the Charisma modifier); Heightened Spell's one; Empowered Spell's dice. */
function spellMeta(c: Ctx, who: Creature, meta: Metamagic[], targets: string[], pick: unknown) {
  const cha = Math.max(1, abilityMod(who.abilities.cha));
  const unique = [...new Set(targets)];
  const careful = meta.includes('careful') ? unique.filter((id) => !isHostile(who, view(c, id))).slice(0, cha) : [];
  let heightened: string | null = null;
  if (meta.includes('heightened')) {
    if (pick !== undefined && !unique.includes(pick as string)) fail('invalid', "Heightened Spell: pick one of the spell's targets");
    heightened = (pick as string | undefined) ?? unique.find((id) => isHostile(who, view(c, id))) ?? unique[0] ?? null;
  }
  return { careful, heightened, empower: meta.includes('empowered') ? cha : 0 };
}

/** The form a cast picks: one of the spell's variants (it must pick one), or Enlarge/Reduce's. */
function variantOf(sp: SpellDef, v: unknown): string | null {
  if (sp.variants?.length) {
    const hit = sp.variants.find((x) => x.id === v);
    return hit ? hit.id : fail('invalid', `${sp.name}: choose ${sp.variants.map((x) => x.label).join(', ')}`);
  }
  if (v === undefined) return null;
  if (sp.steps.some((st) => st.op === 'resize') && (v === 'enlarge' || v === 'reduce')) return v;
  return fail('invalid', `${sp.name} has no form "${String(v)}"`);
}

function castSpell(c: Ctx, asked: CastPlan) {
  /* A globe (Globe of Invulnerability) keeps the spell off those inside it, if it comes from outside: it does nothing to them. */
  const from = asked.glass?.pos ?? asked.caster.pos;
  const keptOff = [...new Set([...asked.targets, ...(asked.area ?? [])])].filter((id) => {
    const x = creatureOf(c.w, id);
    return !!x && warded(c, asked.slot, from, x);
  });
  const plan: CastPlan = keptOff.length
    ? {
        ...asked,
        targets: asked.targets.filter((id) => !keptOff.includes(id)),
        area: asked.area ? asked.area.filter((id) => !keptOff.includes(id)) : null,
      }
    : asked;
  const { caster, slot } = plan;
  let sp = plan.sp;
  /* Discharge: a d6 for each Charge, of a type the d8 picks. */
  const discharge = sp.id === WEAVE_DISCHARGE ? { charge: weaveCharge(caster), damageType: WEAVE_TYPES[rollDice('1d8', c.rng).total - 1]! } : null;
  if (discharge)
    sp = {
      ...sp,
      steps: sp.steps.map((st) => (st.op === 'save' ? { ...st, damage: [{ dice: `${discharge.charge}d6`, type: discharge.damageType }] } : st)),
    };
  /* A second class's spell (multiclassing) goes by that class's ability. */
  const own = caster.spellcasting!.bySpell?.[sp.id];
  const sc = own ? { ...caster.spellcasting!, ...own } : caster.spellcasting!;
  /* A monster's own action (a breath) has its own DC and attack bonus. */
  const saveDc = sp.dc ?? sc.saveDc;
  const attackBonus = sp.toHit ?? sc.attackBonus;
  const sleep = sp.steps.find((st): st is Extract<SpellStep, { op: 'hpPool' }> => st.op === 'hpPool');
  let pool: { dice: string; rolls: number[]; total: number } | undefined;
  if (sleep) {
    const dice = scaleDice(sleep.pool, 1, sleep.perSlot, slot - sp.level);
    const r = rollDice(dice, c.rng);
    pool = { dice, rolls: keptRolls(r), total: r.total };
  }
  scene(c, {
    type: 'spell.cast',
    casterId: caster.id,
    spellId: sp.id,
    slot,
    cost: plan.cost,
    targets: plan.area ? [] : plan.targets,
    point: plan.point,
    toward: plan.toward,
    area: plan.area,
    ...(pool ? { pool } : {}),
    ...(plan.meta.length ? { meta: plan.meta } : {}),
    ...(plan.points ? { points: plan.points } : {}),
    ...(plan.rite ? { rite: true } : {}),
    ...(plan.ritual ? { ritual: true } : {}),
    ...(plan.swift ? { swift: true } : {}),
    ...(plan.glass ? { from: { ...plan.glass.pos } } : {}),
    ...(plan.glass?.familiar ? { via: plan.glass.id } : {}),
    ...(keptOff.length ? { warded: keptOff } : {}),
  });
  if (slot > 0 && !plan.rite && !plan.ritual && !plan.swift && !plan.grant?.free) live(c, caster.id, { type: 'slot.used', targetId: caster.id, level: slot });
  if (plan.swift)
    live(c, caster.id, {
      type: 'uses.spent',
      targetId: caster.id,
      featureId: 'swift-change',
      used: (caster.usesSpent?.['swift-change'] ?? 0) + 1,
      reason: 'Swift Change',
    });
  if (plan.grant?.limited)
    live(c, caster.id, {
      type: 'uses.spent',
      targetId: caster.id,
      featureId: grantKey(sp.id),
      used: (caster.usesSpent?.[grantKey(sp.id)] ?? 0) + 1,
      reason: caster.spellcasting?.grants?.[sp.id]?.source ?? sp.name,
    });
  /* Crimson Rite: hit points for the slot, once between rests. */
  if (plan.rite) {
    payHp(c, caster.id, RITE_PER_LEVEL * slot, `Crimson Rite (${sp.name})`);
    live(c, caster.id, {
      type: 'uses.spent',
      targetId: caster.id,
      featureId: 'crimson-rite',
      used: (caster.usesSpent?.['crimson-rite'] ?? 0) + 1,
      reason: 'Crimson Rite',
    });
  }
  if (plan.glass) c.castFrom = { id: caster.id, pos: { ...plan.glass.pos } };
  /* The familiar delivers it: its reaction. */
  if (plan.glass?.familiar && c.w.scene.combat?.turns[plan.glass.id])
    scene(c, { type: 'reaction.used', creatureId: plan.glass.id, name: `${sp.name}, delivered`, forId: null });
  if (discharge) scene(c, { type: 'weave.discharged', creatureId: caster.id, ...discharge });
  if (plan.points)
    payPoints(c, view(c, caster.id), plan.points, [...plan.meta.map((m) => METAMAGIC_NAMES[m]), ...(plan.ward ? ['Elemental Affinity'] : [])].join(', '));
  /* Elemental Affinity: resistance to the ancestor's damage type for an hour. */
  if (plan.ward && caster.traits?.affinity)
    gainEffect(c, caster.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}`,
      spellId: 'elemental-affinity',
      name: `Elemental Affinity (resist ${caster.traits.affinity})`,
      caster: refOf(c, caster.id),
      concentration: false,
      conditions: [],
      mods: { resist: [caster.traits.affinity] },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 3600,
      tickOn: null,
    });
  if (actionUses(sp)) {
    const key = actionUseKey(sp.id);
    live(c, caster.id, { type: 'uses.spent', targetId: caster.id, featureId: key, used: (caster.usesSpent?.[key] ?? 0) + 1, reason: sp.name });
  }
  /* One concentration spell at a time: casting another ends the first. */
  if (sp.concentration && caster.concentratingOn) endConcentration(c, caster.id, `${caster.name} cast ${sp.name}`);

  /* Invisibility ends once the spell is cast: the ones it had as it began (a fresh one it casts stays). */
  const vanishing = (vitalsOf(c, caster.id)?.effects ?? []).filter((fx) => fx.mods.untilActs).map((fx) => fx.id);
  const unique = [...new Set(plan.targets)];
  for (const st of sp.steps) {
    switch (st.op) {
      case 'attack': {
        const range = rangeOf(sp);
        const attack: Attack = {
          id: sp.id,
          name: sp.name,
          kind: st.kind,
          toHit: attackBonus,
          damage: [],
          ...(st.kind === 'melee' ? { reachFt: Math.max(5, range) } : { rangeFt: [range, range] as [number, number] }),
          ...(plan.empower ? { empower: plan.empower } : {}),
        };
        /* One attack per target; per ray when the spell has several (Scorching Ray), the same target again included. */
        const shots = sp.target.kind === 'darts' ? plan.targets : unique;
        for (const [n, id] of shots.entries()) {
          /* A ray at a creature an earlier ray has already dropped goes nowhere. */
          const x = creatureOf(c.w, id);
          if (!x || !isAlive(x) || x.death.dead) continue;
          const tier = sp.cantripScaling ? cantripTier(sc.casterLevel) : 1;
          attack.damage = st.damage.map((d) => ({ dice: scaleDice(d.dice, tier, d.perSlot, slot - sp.level), bonus: d.bonus ?? 0, type: d.type }));
          /* A feature's bonus and dice go on the first hit's damage, or on every hit's (Agonizing Blast). */
          const extra = spellExtras(
            caster,
            sp,
            st.damage.map((d) => d.type),
            n === 0,
          );
          if (attack.damage.length) {
            attack.damage[0] = { ...attack.damage[0]!, bonus: attack.damage[0]!.bonus + extra.bonus };
            for (const dice of extra.dice) attack.damage.push({ dice, bonus: 0, type: attack.damage[0]!.type });
          }
          const before = creatureOf(c.w, id)!;
          const outcome = resolveAttack(c, caster.id, id, attack, false, sp.id);
          if (st.drain) drain(c, caster.id, before);
          /* A hit holds the target in the spell's effect (Ray of Enfeeblement). */
          const after = creatureOf(c.w, id);
          if (st.effect && outcome !== 'miss' && after && isAlive(after) && !after.death.dead) {
            const fx = makeEffect(c, sp, caster, { ...st.effect, repeatSave: !!st.repeatSave }, st.repeatSave ? { ability: st.repeatSave, dc: saveDc } : null);
            gainEffect(c, id, fx);
            if (fx.concentration) settleConcentration(c, caster.id);
          }
        }
        /* Vampiric Touch: the caster holds the touch, to make again on later turns. */
        if (st.drain && st.damage[0]) {
          const fx = makeEffect(c, sp, caster, { mods: { touch: scaleDice(st.damage[0].dice, 1, st.damage[0].perSlot, slot - sp.level) } }, null);
          gainEffect(c, caster.id, fx);
          if (fx.concentration) settleConcentration(c, caster.id);
        }
        break;
      }
      case 'save': {
        const damage = st.damage ? spellDamage(c, st.damage, sp, slot, caster, plan.empower) : [];
        const fx = st.effect ? makeEffect(c, sp, caster, st.effect, { ability: st.ability, dc: saveDc }) : null;
        /* Sculpt Spells: an evocation spares 1 + its level of the caster's own side caught in it, the caster first. */
        const sculpted =
          caster.traits?.sculptSpells && sp.school === 'evocation'
            ? [...unique]
                .filter((id) => {
                  const x = creatureOf(c.w, id);
                  return !!x && !isHostile(caster, x);
                })
                .sort((a, b) => (a === caster.id ? -1 : b === caster.id ? 1 : 0))
                .slice(0, 1 + sp.level)
            : [];
        for (const id of unique) {
          const x = creatureOf(c.w, id);
          if (!x || !isAlive(x) || x.death.dead) continue;
          /* Potent Cantrip: a cantrip's damage still halves on a success. */
          const half = st.half || (sp.level === 0 && !!caster.traits?.potentCantrip && damage.length > 0);
          const push = st.pushFt ? { push: { from: { ...(plan.glass?.pos ?? caster.pos) }, ft: st.pushFt } } : {};
          const meta = {
            ...(plan.careful.includes(id) || sculpted.includes(id) ? { careful: true } : {}),
            ...(sculpted.includes(id) ? { sculpted: true } : {}),
            ...(plan.heightened === id ? { heightened: true } : {}),
          };
          const cursed = damage.length ? [...damage, ...curseParts(c, caster.id)] : damage;
          requestSave(c, x, st.ability, saveDc, sp.name, caster.id, { op: 'spell', damage: cursed, half, effect: fx, ...push, ...meta, school: sp.school });
        }
        if (fx?.concentration) settleConcentration(c, caster.id);
        break;
      }
      case 'damage':
        for (const id of plan.targets) {
          const x = creatureOf(c.w, id);
          if (!x || !isAlive(x) || x.death.dead) continue;
          spellHurts(c, caster.id, id, toRecords(x, [...spellDamage(c, st.damage, sp, slot, caster, plan.empower), ...curseParts(c, caster.id)]), false);
        }
        break;
      case 'heal':
        for (const id of unique) {
          const x = view(c, id);
          if (st.notTypes?.includes(x.creatureType)) continue;
          /* Disciple of Life: healing spells of 1st level or higher add a flat amount plus the slot's level. */
          const bonus =
            (st.addMod ? abilityMod(caster.abilities[sc.ability]) : 0) +
            (slot > 0 && caster.traits?.healBonus ? caster.traits.healBonus + slot : 0) +
            (slot > 0 ? healExtras(caster, sp, slot) : 0);
          if (st.amount !== undefined) heal(c, x, st.amount + (st.amountPerSlot ?? 0) * Math.max(0, slot - sp.level) + bonus);
          else {
            const dice = scaleDice(st.dice ?? '1d1', 1, st.perSlot, slot - sp.level);
            const r = rollDice(dice, c.rng);
            heal(c, x, Math.max(0, r.total + bonus), { dice, rolls: keptRolls(r), bonus });
          }
          /* Hearth's Welcome: the healed creature is warmed past its hit points too. */
          const warm = caster.traits?.hearth?.welcome;
          const y = view(c, id);
          if (warm && isAlive(y) && !y.death.dead && warm > y.tempHp)
            live(c, id, { type: 'tempHp.gained', targetId: id, before: y.tempHp, after: warm, source: "Hearth's Welcome" });
          for (const k of st.cures ?? []) if (view(c, id).conditions.includes(k)) live(c, id, { type: 'condition.removed', targetId: id, condition: k });
        }
        /* Blessed Healer: healing another with a slot heals the caster too, once a spell. */
        if (slot > 0 && caster.traits?.blessedHealer && unique.some((id) => id !== caster.id)) {
          const me = view(c, caster.id);
          if (isAlive(me) && !me.death.dead) heal(c, me, 2 + slot);
        }
        break;
      case 'tempHp': {
        /* Temporary hit points do not add up: the caster keeps the larger. */
        const r = rollDice(st.dice, c.rng);
        const n = r.total + st.bonus + (st.bonusPerSlot ?? 0) * Math.max(0, slot - sp.level);
        const x = view(c, caster.id);
        if (n > x.tempHp) live(c, caster.id, { type: 'tempHp.gained', targetId: caster.id, before: x.tempHp, after: n, source: sp.name });
        break;
      }
      case 'apply': {
        const { op: _op, maxHpPerSlot, smitePerSlot, weaponBonusAt, ...spec } = st;
        const up = Math.max(0, slot - sp.level);
        /* Aid: more hit points at a higher slot; Branding Smite: more dice. */
        if (spec.mods?.maxHp) spec.mods = { ...spec.mods, maxHp: spec.mods.maxHp + (maxHpPerSlot ?? 0) * up };
        if (spec.mods?.smite) spec.mods = { ...spec.mods, smite: scaleDice(spec.mods.smite, 1, smitePerSlot, up) };
        /* Magic Weapon: a stronger weapon from a high enough slot. */
        const tier = (weaponBonusAt ?? []).filter(([at]) => slot >= at).pop();
        /* The form picked (Protection from Energy's damage type, Fire Shield's warm or chill). */
        const form = sp.variants?.find((x) => x.id === plan.variant);
        if (form) spec.mods = { ...spec.mods, ...form.mods };
        if (spec.mods?.weaponBonus && tier) spec.mods = { ...spec.mods, weaponBonus: tier[1] };
        /* Heroism: as many temporary hit points a turn as the caster's spellcasting modifier (at least 1). */
        if (spec.mods?.heroism) spec.mods = { ...spec.mods, heroism: Math.max(1, abilityMod(caster.abilities[sc.ability])) };
        /* Gather the Weave: Charge each turn as the slot's level. */
        if (spec.mods?.weave) spec.mods = { ...spec.mods, weave: slot };
        /* Sanctuary: the caster's spell save DC. */
        if (spec.mods?.sanctuary) spec.mods = { ...spec.mods, sanctuary: saveDc };
        const fx = makeEffect(c, sp, caster, spec, null);
        if (spec.mods?.weave && caster.traits?.weaver?.static) staticAura(c, caster, fx.id);
        /* A spell on oneself (Branding Smite) holds its caster. */
        for (const id of sp.target.kind === 'self' ? [caster.id] : unique) {
          const before = creatureOf(c.w, id);
          if (!before) continue;
          gainEffect(c, id, fx);
          /* A raised maximum lifts current hit points by as much as it rose (Aid), waking one at 0. */
          const after = view(c, id);
          if (after.maxHp > before.maxHp && isAlive(after) && !after.death.dead) heal(c, after, after.maxHp - before.maxHp);
        }
        if (fx.concentration) settleConcentration(c, caster.id);
        break;
      }
      case 'zone': {
        const zone = placeZone(c, sp, caster, st, plan.point, slot, saveDc);
        /* Call Lightning: the first strike falls as it is cast. */
        if (zone.kind === 'storm' && plan.point) zoneStrike(c, zone, plan.point);
        break;
      }
      case 'resize': {
        for (const id of unique) {
          const x = view(c, id);
          const hostile = isHostile(caster, x);
          const fx = makeEffect(c, sp, caster, { mods: { resize: (plan.variant as 'enlarge' | 'reduce' | null) ?? (hostile ? 'reduce' : 'enlarge') } }, null);
          /* A willing creature takes it as it comes; an enemy may resist. */
          if (hostile) requestSave(c, x, st.ability, saveDc, sp.name, caster.id, { op: 'spell', damage: [], half: false, effect: fx });
          else gainEffect(c, id, fx);
        }
        settleConcentration(c, caster.id);
        break;
      }
      case 'familiar': {
        const at = plan.point ?? fail('invalid', `${sp.name} needs a point`);
        const form = sp.variants?.find((x) => x.id === plan.variant);
        const def = (form && monsterDef(form.monster ?? form.id)) ?? fail('invalid', `${sp.name}: no such form`);
        /* One familiar at a time: the old one goes, on the map or off it. */
        for (const old of petsOf(c.w, caster.id, FAMILIAR)) loseEffect(c, caster.id, old.bond!.effectId, 'a new familiar');
        const init = familiarInit(def, caster);
        placePet(c, view(c, caster.id), FAMILIAR, { name: init.name, hp: init.maxHp, form: def.id }, init, at, {
          made: true,
          cost: 'none',
          lasts: null,
          art: MONSTER_ART[def.id] ?? null,
          familiar: true,
        });
        break;
      }
      case 'summon': {
        const at = plan.point ?? fail('invalid', `${sp.name} needs a point`);
        const up = Math.max(0, slot - sp.level);
        const mod = abilityMod(caster.abilities[sc.ability]);
        /* A Mirrorsoul has one reflection: a new one ends the old (which may burst). */
        const mirror = sp.id === MIRROR_REFLECTION;
        if (mirror)
          for (const old of view(c, caster.id).effects.filter((f) => f.spellId === MIRROR_REFLECTION)) loseEffect(c, caster.id, old.id, 'a new reflection');
        const fx = makeEffect(c, sp, caster, { mods: {} }, null);
        let id = `m${c.w.scene.version + 1}`;
        while (c.w.scene.tokens[id] || c.w.characters[id]) id += 'w';
        fx.mods.summon = id;
        const hp = st.hp + st.hpPerSlot * up;
        const ten = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
        const monster: Monster = {
          id,
          sourceRef: null,
          name: uniqueName(c, mirror ? `${caster.name}'s reflection` : st.name),
          creatureType: 'object',
          sizeFt: 5,
          /* A reflection: the sorcerer's AC, and its likeness. */
          ac: mirror ? caster.ac : saveDc,
          maxHp: hp,
          speedFt: 0,
          abilities: mirror ? { ...caster.abilities } : ten,
          profBonus: caster.profBonus,
          saveProfs: [],
          initiativeBonus: 0,
          attacksPerAction: 1,
          attacks: mirror
            ? []
            : [
                {
                  id: 'strike',
                  name: sp.name,
                  kind: 'melee',
                  toHit: attackBonus,
                  reachFt: 5,
                  damage: st.damage.map((d, k) => ({
                    dice: scaleDice(d.dice, 1, k === 0 ? st.perTwoSlots : undefined, Math.floor(up / 2)),
                    /* Volatile Summons: the Conjurer's Intelligence modifier more. */
                    bonus: (d.bonus ?? 0) + (k === 0 ? mod + (caster.traits?.wizard?.volatile ? caster.traits.wizard.int : 0) : 0),
                    type: d.type,
                  })),
                },
              ],
          resist: [],
          immune: ['poison', 'psychic'],
          vulnerable: [],
          conditionImmune: [...CONDITIONS],
          spellcasting: null,
          controller: caster.controller,
          hp,
          tempHp: 0,
          conditions: [],
          death: freshDeath(),
          slotsUsed: freshSlots(),
          effects: [],
          concentration: null,
          summon: { casterId: caster.id, effectId: fx.id, moveFt: st.moveFt },
        };
        scene(c, {
          type: 'token.placed',
          token: { id, kind: 'monster', pos: { ...at }, side: caster.side, hidden: false, art: mirror ? (c.w.scene.tokens[caster.id]?.art ?? st.art) : st.art },
          monster,
        });
        gainEffect(c, caster.id, fx);
        /* It may strike a creature beside it as it appears. */
        for (const tid of plan.targets) {
          const x = creatureOf(c.w, tid);
          if (x && isAlive(x) && !x.death.dead) resolveAttack(c, id, tid, monster.attacks[0]!, false, sp.id);
        }
        break;
      }
      case 'teleport': {
        const to = plan.point ?? fail('invalid', `${sp.name} needs a point`);
        const me = view(c, caster.id);
        if (!fits(board(c).map, to, me.sizeFt)) fail('blocked', `${me.name} cannot stand there`);
        if (occupantsAt(board(c), to, me.sizeFt, me.id).length) fail('occupied', 'that space is taken');
        scene(c, { type: 'teleported', creatureId: me.id, from: me.pos, to });
        break;
      }
      case 'hpPool': {
        const sleeping = st.condition === 'unconscious';
        const fx = makeEffect(c, sp, caster, { conditions: [st.condition], endsOnDamage: sleeping }, null);
        const order = c.w.scene.tokenOrder;
        const sleepers = unique
          .map((id) => view(c, id))
          .filter(
            (x) =>
              isAlive(x) &&
              !x.death.dead &&
              x.hp > 0 &&
              !x.conditions.includes('unconscious') &&
              (sleeping
                ? x.creatureType !== 'undead' && !x.conditionImmune.includes('charmed') && !x.traits?.noMagicSleep
                : !x.conditions.includes('blinded') && !x.conditionImmune.includes('blinded')),
          )
          .sort((a, z) => a.hp - z.hp || order.indexOf(a.id) - order.indexOf(z.id));
        let left = pool!.total;
        for (const x of sleepers) {
          if (x.hp > left) break;
          left -= x.hp;
          gainEffect(c, x.id, fx);
        }
        break;
      }
    }
  }
  delete c.castFrom;
  for (const id of vanishing) loseEffect(c, caster.id, id, `${caster.name} cast ${sp.name}`);
  /* A wizard's school: Warding Glyph, Doorstep, Hardened Skin. */
  schoolOnCast(c, plan);
  /* Discharge empties the staff, and Gather the Weave ends. */
  if (discharge) {
    setCharge(c, view(c, caster.id), 0, 'Discharge');
    endConcentration(c, caster.id, 'discharged');
  }
}

/* ---------------- movement and reactions ---------------- */

/**
 * Moves along `path` in combat. If a step would leave a hostile creature's
 * reach, the mover halts in the square it is leaving and a reaction window
 * opens; the rest of the path continues once every reactor has answered.
 */
/** Is the rules engine on? (On unless the GM turned it off.) */
const engineOn = (c: Ctx) => c.w.scene.engine !== false;

/**
 * A move with the engine off: anywhere on the map, any time, any distance,
 * through anything. It costs nothing and sets nothing off.
 */
function handMove(c: Ctx, who: Creature, path: Cell[]) {
  control(c, who);
  if (c.w.scene.locked && c.actor.role !== 'gm') fail('locked', 'the GM has locked movement');
  if (!Array.isArray(path) || !path.length) fail('invalid', 'path is empty');
  /* Pathfinding on: round walls and past creatures as the rules would have it, though no speed, turn or opportunity attack counts. */
  if (pathfinding(c) && !who.ethereal) {
    checkPath(board(c), who, path);
    const gm = c.actor.role === 'gm' && who.controller !== null && who.controller !== c.actor.userId;
    scene(c, {
      type: 'moved',
      creatureId: who.id,
      from: { ...who.pos },
      path: path.map((p) => ({ x: p.x, y: p.y })),
      costFt: 0,
      ...(gm ? { gm: true as const } : {}),
    });
    return;
  }
  const to = path[path.length - 1]!;
  if (!isCell(to) || !onMap(c, to)) fail('blocked', 'that point is off the map');
  if (to.x === who.pos.x && to.y === who.pos.y) fail('invalid', `${who.name} is already there`);
  scene(c, { type: 'moved', creatureId: who.id, from: { ...who.pos }, path: [{ x: to.x, y: to.y }], costFt: 0 });
}

/** A creature's attack, for dice rolled by hand: the actor must control the creature. */
function handAttack(c: Ctx, creatureId: string, attackId: string): { who: Creature; attack: Attack } {
  const who = view(c, creatureId);
  control(c, who);
  const attack = who.attacks.find((x) => x.id === attackId) ?? fail('unknown_attack', `${who.name} has no attack "${String(attackId).slice(0, 64)}"`);
  return { who, attack };
}

/** Dice rolled at a player's press, as the dice roller rolls them: in the log, for everyone. */
function handRoll(c: Ctx, who: Creature, expr: string, label: string, opts: Parameters<typeof rollDice>[2] = {}) {
  const r = rollDice(expr, c.rng, opts);
  scene(c, {
    type: 'dice.rolled',
    rollId: `r${c.w.scene.version + 1}`,
    by: c.actor.userId,
    creatureId: who.id,
    label,
    expr: r.expr,
    terms: r.terms,
    total: r.total,
    secret: false,
  });
}

/**
 * A spell cast with the engine off: the slot (or use) is spent and the
 * cast is drawn where it was aimed. The GM rules on the rest: no save is
 * asked, no damage rolled, no effect given. A concentration spell is held
 * as with the engine on, to see and to end by hand (a new one ends the
 * last), and its area stays on the map (Moonbeam); neither does anything.
 */
function castByHand(c: Ctx, i: Extract<SceneIntent, { type: 'cast' }>) {
  const gmSpell = typeof i.spellId === 'string' && !spell(i.spellId) ? spellEntry(i.spellId) : undefined;
  if (gmSpell) fail('invalid', `${gmSpell.name} is played with the GM: tick its slot off by hand`);
  const sp = (typeof i.spellId === 'string' && spell(i.spellId)) || fail('unknown_spell', `no spell "${String(i.spellId).slice(0, 64)}"`);
  const who = view(c, i.casterId);
  control(c, who);
  const sc = who.spellcasting;
  const fighting = c.w.scene.mode === 'combat' && !!c.w.scene.combat?.turns[who.id];
  /* Ritual Casting by hand too: out of a fight, no slot. */
  const ritual = !!i.ritual;
  if (ritual) {
    if (!sp.ritual || !sc?.rituals?.includes(sp.id)) fail('unknown_spell', `${who.name} cannot cast ${sp.name} as a ritual`);
    if (fighting) fail('wrong_mode', 'a ritual takes ten minutes more to cast: not in the middle of combat');
  } else if (!sc || !sc.spells.includes(sp.id)) fail('unknown_spell', `${who.name} cannot cast ${sp.name}`);
  const key = actionUseKey(sp.id);
  if (actionUses(sp) && (who.usesSpent?.[key] ?? 0) >= actionUses(sp))
    fail('no_slot', sp.recharge ? `${sp.name} has not recharged yet` : `${who.name} has used ${sp.name} as often as it can before resting`);
  /* Swift Change by hand too: a transmutation of 1st to 3rd level, its use instead of a slot. */
  const swift = !!i.swift && !ritual;
  if (swift) {
    if (!who.traits?.wizard?.swift) fail('invalid', `${who.name} has no Swift Change`);
    if (sp.school !== 'transmutation' || sp.level < 1 || sp.level > 3) fail('invalid', 'Swift Change casts a transmutation spell of 1st to 3rd level');
    if ((who.usesSpent?.['swift-change'] ?? 0) >= 1) fail('no_slot', `${who.name} has used Swift Change: it comes back after a long rest`);
  }
  let slot = 0;
  if (ritual || swift) slot = sp.level;
  else if (sp.level > 0) {
    slot = i.slot ?? defaultSlot(sc!.slots, sp.level);
    if (!Number.isInteger(slot) || slot < sp.level || slot > 9) fail('invalid', `${sp.name} needs a slot of level ${sp.level}-9`);
    if ((sc!.slots[slot] ?? 0) - (who.slotsUsed[slot] ?? 0) <= 0) fail('no_slot', `${who.name} has no level ${slot} slots left`);
  }
  const ids = Array.isArray(i.targets) ? [...new Set(i.targets.filter((x) => typeof x === 'string'))] : [];
  for (const id of ids) view(c, id);
  const isPt = (p: unknown): p is Cell => isCell(p) && onMap(c, p);
  const point = isPt(i.point) ? { x: i.point.x, y: i.point.y } : null;
  const toward = isPt(i.toward) ? { x: i.toward.x, y: i.toward.y } : null;
  /* Whoever is in its area, so it can be drawn over them. */
  let area: string[] | null = null;
  if (isArea(sp.target))
    try {
      area = spellArea(board(c), sp, who, point ?? undefined, toward ?? undefined).creatures;
    } catch {
      area = [];
    }
  const cost = fighting && sp.castingTime !== 'longer' ? sp.castingTime : 'none';
  scene(c, {
    type: 'spell.cast',
    casterId: who.id,
    spellId: sp.id,
    slot,
    cost,
    targets: area ? [] : ids,
    point,
    toward,
    area,
    ...(ritual ? { ritual: true } : {}),
    ...(swift ? { swift: true } : {}),
  });
  if (slot > 0 && !ritual && !swift) live(c, who.id, { type: 'slot.used', targetId: who.id, level: slot });
  if (swift) live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'swift-change', used: 1, reason: 'Swift Change' });
  if (actionUses(sp)) live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: key, used: (who.usesSpent?.[key] ?? 0) + 1, reason: sp.name });
  if (!sp.concentration) return;
  if (who.concentratingOn) endConcentration(c, who.id, `${who.name} cast ${sp.name}`);
  const zone = sp.steps.find((st): st is Extract<SpellStep, { op: 'zone' }> => st.op === 'zone');
  if (zone) {
    placeZone(c, sp, who, zone, point, slot, sp.dc ?? sc!.bySpell?.[sp.id]?.saveDc ?? sc!.saveDc);
    return;
  }
  live(c, who.id, {
    type: 'concentration.started',
    targetId: who.id,
    concentration: {
      effectId: `${c.w.scene.id}/${c.w.scene.version + 1}`,
      spellId: sp.id,
      name: sp.name,
      targets: [],
      endsAt: sp.durationRounds === null ? null : c.w.scene.clock + 6 * sp.durationRounds,
    },
  });
}

/**
 * A spell's area used again with the engine off (each turn's bolt of Call
 * Lightning, Moonbeam moved, Flaming Sphere rolled): the action (or bonus
 * action) is noted and the spell is drawn where it was aimed; the beam or
 * the sphere goes there. Nothing is rolled: the GM rules on saves and harm.
 */
function zoneByHand(c: Ctx, z: SpellZone, who: Creature, to: Cell, inFight: boolean) {
  control(c, who);
  if (!isCell(to) || !onMap(c, to)) fail('invalid', 'that point is off the map');
  const from = z.at!;
  if (Math.hypot(to.x - from.x, to.y - from.y) > z.reachFt)
    fail(
      'out_of_range',
      z.kind === 'beam' || z.kind === 'orb' ? `${z.name} moves at most ${z.reachFt} ft` : `${z.name} strikes within ${z.reachFt} ft of its cloud`,
    );
  const moves = z.kind === 'beam' || z.kind === 'orb';
  if (moves && to.x === from.x && to.y === from.y) fail('invalid', `${z.name} is already there`);
  const point = { x: to.x, y: to.y };
  scene(c, { type: 'zone.acted', id: z.id, casterId: who.id, cost: inFight ? (z.kind === 'orb' ? 'bonus' : 'action') : 'none', point });
  if (moves) scene(c, { type: 'zone.moved', id: z.id, at: point });
}

/** Is pathfinding on for this scene? (On unless the GM turned it off.) */
const pathfinding = (c: Ctx) => c.w.scene.pathfinding !== false;

const onMap = (c: Ctx, p: Cell) =>
  Number.isInteger(p?.x) && Number.isInteger(p?.y) && p.x >= 0 && p.y >= 0 && p.x < c.w.scene.map.width && p.y < c.w.scene.map.height;

/**
 * A move with pathfinding off: straight to the last waypoint, through
 * anything, so long as it is on the map. In combat it costs the straight-line
 * distance (rounded up) and provokes nothing.
 */
function freeMove(c: Ctx, who: Creature, path: Cell[], combat: boolean) {
  if (!Array.isArray(path) || !path.length) fail('invalid', 'path is empty');
  const to = path[path.length - 1]!;
  if (!onMap(c, to)) fail('blocked', 'that point is off the map');
  if (to.x === who.pos.x && to.y === who.pos.y) fail('invalid', `${who.name} is already there`);
  const costFt = Math.ceil(Math.hypot(to.x - who.pos.x, to.y - who.pos.y) - 1e-9);
  if (combat) {
    const left = movementBudget(who);
    if (costFt > left) fail('not_enough_movement', `that move costs ${costFt} ft; ${left} ft left`);
  }
  scene(c, { type: 'moved', creatureId: who.id, from: { ...who.pos }, path: [{ x: to.x, y: to.y }], costFt });
  if (!who.ethereal) zonesEntered(c, who.id, who.pos, [to]);
}

/**
 * Ballet of the Warrior's walk: waypoint by waypoint (each straight run cut
 * into 5-ft steps), stopping to strike whenever an enemy not yet struck comes
 * into reach. Provokes nothing.
 */
function balletMove(c: Ctx, who: Creature, path: Cell[]) {
  const steps: Cell[] = [];
  let prev = who.pos;
  for (const to of path) {
    const n = Math.max(1, Math.ceil(Math.hypot(to.x - prev.x, to.y - prev.y) / 5));
    for (let k = 1; k <= n; k++) steps.push({ x: Math.round(prev.x + ((to.x - prev.x) * k) / n), y: Math.round(prev.y + ((to.y - prev.y) * k) / n) });
    prev = to;
  }
  let start = 0;
  for (let k = 0; k < steps.length; k++) {
    const now = view(c, who.id);
    if (!now.turn.ballet || now.hp === 0) return;
    const at = { ...now, pos: steps[k]! };
    const b = board(c);
    const due = Object.values(b.creatures).some(
      (x) =>
        x.id !== who.id &&
        !x.ethereal &&
        isAlive(x) &&
        !x.death.dead &&
        isHostile(now, x) &&
        !(now.turn.danced ?? []).includes(x.id) &&
        now.attacks.some((a) => a.kind === 'melee' && withinFt(at, x, a.reachFt ?? 5)),
    );
    if (!due && k < steps.length - 1) continue;
    /* Walk there (if it may stand there: not in another's space), then strike. */
    const leg = steps.slice(start, k + 1);
    if (occupantsAt(b, steps[k]!, now.sizeFt, now.id).length && k < steps.length - 1) continue;
    const cost = checkPath(b, now, leg, { provoke: false });
    scene(c, { type: 'moved', creatureId: who.id, from: { ...now.pos }, path: leg, costFt: cost.costFt });
    zonesEntered(c, who.id, now.pos, leg);
    tumbles(c, who.id, now.pos, leg);
    start = k + 1;
    balletStrikes(c, who.id);
  }
}

/** Jolted (the talents ruleset): it moves or acts, not both. */
function joltStops(who: Creature, did: boolean) {
  if (did && who.effects.some((fx) => fx.mods.talent?.condition === 'jolted')) fail('invalid', `${who.name} is jolted: move or act, not both`);
}

/** What the talents ruleset (talents/combat.ts) needs of the engine's own steps. */
function table(c: Ctx): talents.Table {
  return {
    rng: c.rng,
    clock: () => c.w.scene.clock,
    mark: () => turnMark(c),
    id: () => `${c.w.scene.id}/${c.w.scene.version + 1}`,
    board: () => board(c),
    view: (id) => view(c, id),
    seek: (id) => creatureOf(c.w, id),
    ref: (id) => refOf(c, id),
    fail,
    scene: (e) => scene(c, e),
    live: (id, e) => live(c, id, e),
    gain: (id, fx) => gainEffect(c, id, fx),
    lose: (id, effectId, reason) => loseEffect(c, id, effectId, reason, true),
    condition: (id, k, sourceId) => addCondition(c, view(c, id), k, sourceId),
    uncondition: (id, k) => removeCondition(c, view(c, id), k),
    ask: (id, ability, dc, label, sourceId, then) => requestSave(c, view(c, id), ability, dc, label, sourceId, then),
    save: (id, ability, dc, label) => rollSave(c, view(c, id), ability, dc, label, 'server'),
    hurt: (sourceId, id, dice, bonus, type) => {
      const x = view(c, id);
      if (isAlive(x) && !x.death.dead) dealDamage(c, sourceId, id, rollDamage(c, x, [{ dice, bonus, type }], false), false);
    },
    heal: (id, n, roll) => {
      const x = view(c, id);
      if (x.hp < x.maxHp && isAlive(x) && !x.death.dead) heal(c, x, n, roll);
    },
    unfocus: (id, reason) => endConcentration(c, id, reason),
    strike: (a, t, attack, how) => resolveAttack(c, a, t, attack, false, undefined, how),
    waits: (a, t, attack, how) => waitForAttack(c, view(c, a), t, attack, how, null),
  };
}

function combatMove(c: Ctx, moverId: string, path: Cell[], asked: string[]) {
  const who = view(c, moverId);
  if (effectiveSpeed(who) === 0) fail('cannot_move', `${who.name} cannot move right now`);
  tethered(c, who, path);
  if (c.w.scene.ruleset === 'talents') {
    joltStops(who, who.turn.actionUsed);
    const held = talents.leashed(board(c), who, path);
    if (held) fail('cannot_move', held);
  }
  /* Ethereal: straight there, through anything, provoking nothing. */
  if (!pathfinding(c) || who.ethereal) return freeMove(c, who, path, true);
  const check = checkPath(board(c), who, path, { provoke: !who.turn.disengaged && !who.turn.ballet, ignore: asked });
  const left = movementBudget(who);
  if (check.costFt > left) fail('not_enough_movement', `that move costs ${check.costFt} ft; ${left} ft left`);
  /* Flourish: the first of the move, up to its slip, provokes nothing; the rest goes on as any move. */
  const slip = (who.turn.slipFt ?? 0) - who.turn.movementUsedFt;
  if (slip > 0 && check.firstLeave && !who.turn.disengaged && !who.turn.ballet) {
    let k = 0;
    while (k < path.length && checkPath(board(c), who, path.slice(0, k + 1), { provoke: false }).costFt <= slip) k += 1;
    if (k > 0) {
      const leg = path.slice(0, k).map((p) => ({ x: p.x, y: p.y }));
      scene(c, { type: 'moved', creatureId: moverId, from: { ...who.pos }, path: leg, costFt: checkPath(board(c), who, leg, { provoke: false }).costFt });
      zonesEntered(c, moverId, who.pos, leg);
      tumbles(c, moverId, who.pos, leg);
      if (k < path.length) combatMove(c, moverId, path.slice(k), asked);
      return;
    }
  }
  /* Ballet of the Warrior: the dance stops at each enemy it comes within reach of, strikes, and goes on. */
  if (who.turn.ballet) return balletMove(c, who, path);
  const stop = check.firstLeave;
  if (!stop) {
    scene(c, { type: 'moved', creatureId: moverId, from: { ...who.pos }, path: path.map((p) => ({ x: p.x, y: p.y })), costFt: check.costFt });
    zonesEntered(c, moverId, who.pos, path);
    tumbles(c, moverId, who.pos, path);
    return;
  }
  if (stop.travelled.length) {
    scene(c, { type: 'moved', creatureId: moverId, from: { ...who.pos }, path: stop.travelled, costFt: stop.costFt });
    zonesEntered(c, moverId, who.pos, stop.travelled);
    tumbles(c, moverId, who.pos, stop.travelled);
  }
  openReaction(c, moverId, stop.remaining, stop.leaves, asked);
}

/**
 * An automatic reaction it may take now: in a fight, its reaction unspent,
 * able to act, and not switched off (the master switch or its own). A
 * monster's are always on.
 */
function autoReady(c: Ctx, who: Creature, kind: ReactionKind): boolean {
  const turn = c.w.scene.mode === 'combat' ? c.w.scene.combat?.turns[who.id] : undefined;
  if (!turn || turn.reactionUsed) return false;
  if (!isAlive(who) || who.death.dead || who.hp === 0 || isIncapacitated(who) || who.slowed || who.stifled) return false;
  const orders = c.w.scene.tokens[who.id]?.kind === 'character' ? c.w.characters[who.id]?.reactionOrders : undefined;
  return orders?.auto !== 'never' && orders?.[kind] !== 'never';
}

function standingOrder(c: Ctx, reactorId: string): StandingOrder {
  const t = c.w.scene.tokens[reactorId];
  if (t?.kind === 'character') return c.w.characters[reactorId]?.reactionOrders['opportunity-attack'] ?? 'ask';
  return c.w.scene.settings.monsterReactions;
}

/** The first melee attack that can reach the target right now, if any. */
function reactionAttack(c: Ctx, reactorId: string, targetId: string): string | null {
  const b = board(c);
  /* A familiar makes no attacks of its own. */
  if (b.creatures[reactorId]?.bond?.familiar) return null;
  for (const a of b.creatures[reactorId]?.attacks ?? []) {
    if (a.kind !== 'melee') continue;
    try {
      attackContext(b, reactorId, targetId, a.id);
      return a.id;
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
    }
  }
  return null;
}

/** How long a reaction prompt waits for an answer; unanswered, the reaction is let go. Saves keep the campaign's own timeout. */
export const REACTION_TIMEOUT_SEC = 30;

function openReaction(c: Ctx, moverId: string, remaining: Cell[], reactors: string[], asked: string[]) {
  const reaction: PendingReaction = {
    id: `r${c.w.scene.version + 1}`,
    kind: 'opportunity-attack',
    moverId,
    remaining,
    reactors: sortIds(reactors),
    asked: sortIds(new Set([...asked, ...reactors])),
    answers: {},
    deadline: c.now + REACTION_TIMEOUT_SEC * 1000,
  };
  scene(c, { type: 'reaction.pending', reaction });
  for (const r of reaction.reactors) {
    const order = standingOrder(c, r);
    if (order === 'ask') continue;
    const attackId = order === 'always' ? reactionAttack(c, r, moverId) : null;
    answer(c, reaction.id, r, { take: attackId !== null, attackId, by: 'order' });
  }
  maybeResolve(c);
}

function answer(c: Ctx, reactionId: string, creatureId: string, a: ReactionAnswer) {
  scene(c, { type: 'reaction.answered', reactionId, creatureId, answer: a });
}

/** Once everyone has answered: make the attacks taken, close the window, and continue the move. */
function maybeResolve(c: Ctx) {
  const p = c.w.scene.pending;
  if (!p || !p.reactors.every((r) => p.answers[r])) return;
  const pending = structuredClone(p);
  for (const r of pending.reactors) {
    const a = pending.answers[r]!;
    if (!a.take || !a.attackId) continue;
    const reactor = creatureOf(c.w, r);
    const mover = creatureOf(c.w, pending.moverId);
    if (!reactor || !mover || mover.death.dead || !isAlive(mover)) continue;
    if (!canReact(reactor)) continue;
    try {
      resolveAttack(c, r, pending.moverId, a.attackId, true);
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
    }
  }
  scene(c, { type: 'reaction.resolved', reactionId: pending.id });
  const mover = creatureOf(c.w, pending.moverId);
  if (!mover) return;
  try {
    combatMove(c, pending.moverId, pending.remaining, pending.asked);
  } catch (err) {
    if (!(err instanceof RuleError)) throw err;
    scene(c, { type: 'move.stopped', creatureId: pending.moverId, reason: err.message });
  }
}

/* ---------------- undo ---------------- */

/** Records what the action changed, as the values to put back, so the GM can undo it. */
function checkpoint(c: Ctx, before: World, label: string) {
  const b = before.scene;
  const a = c.w.scene;
  const restore: ScenePatch = { tokens: {}, monsters: {} };
  let changed = false;
  for (const id of sortIds(new Set([...Object.keys(b.tokens), ...Object.keys(a.tokens)]))) {
    if (!deepEqual(b.tokens[id], a.tokens[id])) {
      restore.tokens[id] = structuredClone(b.tokens[id] ?? null);
      changed = true;
    }
  }
  for (const id of sortIds(new Set([...Object.keys(b.monsters), ...Object.keys(a.monsters)]))) {
    if (!deepEqual(b.monsters[id], a.monsters[id])) {
      restore.monsters[id] = structuredClone(b.monsters[id] ?? null);
      changed = true;
    }
  }
  if (!deepEqual(b.tokenOrder, a.tokenOrder)) restore.tokenOrder = [...b.tokenOrder];
  if (!deepEqual(b.combat, a.combat)) {
    restore.combat = structuredClone(b.combat);
    changed = true;
  }
  if (!deepEqual(b.pending, a.pending)) {
    restore.pending = structuredClone(b.pending);
    changed = true;
  }
  if (!deepEqual(b.prompts, a.prompts)) {
    restore.prompts = structuredClone(b.prompts);
    changed = true;
  }
  if (!deepEqual(b.helps ?? [], a.helps ?? [])) {
    restore.helps = structuredClone(b.helps ?? []);
    changed = true;
  }
  const characters: Record<string, Vitals> = {};
  for (const id of sortIds(Object.keys(c.w.characters))) {
    const was = before.characters[id]?.live;
    const now = c.w.characters[id]!.live;
    if (was && now && !deepEqual(pickVitals(was), pickVitals(now))) {
      characters[id] = pickVitals(was);
      changed = true;
    }
  }
  if (!changed) return;
  const entry: UndoEntry = { label, restore, characters };
  scene(c, { type: 'action.checkpoint', entry });
}

/* ---------------- GM edits ---------------- */

const VITAL_KEYS = ['hp', 'tempHp', 'conditions', 'slotsUsed'] as const;
const TOKEN_KEYS = ['pos', 'hidden', 'side'] as const;
const MONSTER_KEYS = ['name', 'ac', 'maxHp', 'speedFt', 'controller'] as const;
const TURN_KEYS = ['movementUsedFt', 'actionUsed', 'bonusUsed', 'reactionUsed'] as const;
const SETTABLE = new Set<string>([...VITAL_KEYS, ...TOKEN_KEYS, ...MONSTER_KEYS, ...TURN_KEYS, 'initiative']);

/** The most steps a monster is scaled up or down (gm.scale). */
const MAX_SCALE_STEPS = 4;

/**
 * A monster's numbers `steps` steps tougher (or weaker, below 0), each step
 * about one of challenge rating, by Graywatch's own rule: AC, attack
 * bonuses and save DCs ±1 a step, each attack's damage ±2 a step, and hit
 * points ×1.25 a step (÷1.25 down).
 */
export function scaleMonster(base: ScaleBase, steps: number): { ac: number; maxHp: number; attacks: Attack[]; spellcasting: Spellcasting | null } {
  const s = steps;
  const dc = (n: number) => Math.max(1, n + s);
  return {
    ac: Math.max(1, base.ac + s),
    maxHp: Math.max(1, Math.round(base.maxHp * 1.25 ** s)),
    attacks: base.attacks.map((a) => ({
      ...structuredClone(a),
      toHit: a.toHit + s,
      damage: a.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus + 2 * s } : { ...d })),
      ...(a.onHit ? { onHit: { ...structuredClone(a.onHit), save: { ...a.onHit.save, dc: dc(a.onHit.save.dc) } } } : {}),
    })),
    spellcasting: base.spellcasting && {
      ...structuredClone(base.spellcasting),
      saveDc: dc(base.spellcasting.saveDc),
      attackBonus: base.spellcasting.attackBonus + s,
    },
  };
}

/** A group's pictures: shifted, or turned round a point and then shifted (a turn of nothing is only the shift). */
function moveImages(c: Ctx, pics: NonNullable<Extract<SceneIntent, { type: 'moves' }>['images']>) {
  if ('deg' in pics) {
    const deg = typeof pics.deg === 'number' ? ((pics.deg % 360) + 360) % 360 : pics.deg;
    const [dx, dy] = [pics.dx ?? 0, pics.dy ?? 0];
    if (deg || !(dx || dy)) HANDLERS['images.turn'](c, { type: 'images.turn', ids: pics.ids, cx: pics.cx, cy: pics.cy, deg: pics.deg });
    if (dx || dy) HANDLERS['images.shift'](c, { type: 'images.shift', ids: pics.ids, dx, dy });
  } else HANDLERS['images.shift'](c, { type: 'images.shift', ids: pics.ids, dx: pics.dx, dy: pics.dy });
}

function gmSet(c: Ctx, who: Creature, set: GmSetFields, reason: string | null) {
  const keys = Object.keys(set ?? {});
  if (!keys.length) fail('invalid', 'nothing to change');
  for (const k of keys) if (!SETTABLE.has(k)) fail('invalid', `cannot set "${k.slice(0, 40)}"`);
  const has = (k: string) => k in set;
  const num = (v: unknown, min: number) => typeof v === 'number' && Number.isInteger(v) && v >= min;
  const bool = (v: unknown) => typeof v === 'boolean';
  if (has('hp') && !num(set.hp, 0)) fail('invalid', 'hp must be a whole number ≥ 0');
  if (has('tempHp') && !num(set.tempHp, 0)) fail('invalid', 'tempHp must be ≥ 0');
  if (
    has('conditions') &&
    (!Array.isArray(set.conditions) || set.conditions.some((k) => !CONDITIONS.includes(k)) || new Set(set.conditions).size !== set.conditions.length)
  )
    fail('invalid', 'conditions must be a list of distinct condition names');
  /* Below 0: slots made with Font of Magic, beyond the usual. */
  if (has('slotsUsed') && (!Array.isArray(set.slotsUsed) || set.slotsUsed.length !== 10 || set.slotsUsed.some((n) => !num(n, -9))))
    fail('invalid', 'slotsUsed is ten whole numbers ≥ -9, one per spell level 0-9');
  if (has('pos')) {
    const p = set.pos!;
    if (!num(p?.x, 0) || !num(p?.y, 0) || p.x >= c.w.scene.map.width || p.y >= c.w.scene.map.height) fail('invalid', 'position is off the map');
  }
  if (has('hidden') && !bool(set.hidden)) fail('invalid', 'hidden is true or false');
  if (has('side') && !['party', 'foe', 'neutral'].includes(set.side as string)) fail('invalid', 'side is party, foe or neutral');
  if (MONSTER_KEYS.some(has)) {
    if (who.kind !== 'monster') fail('invalid', `${who.name}'s ${MONSTER_KEYS.filter(has).join(', ')} come from the character sheet`);
    if (has('name') && (typeof set.name !== 'string' || !set.name.trim() || set.name.length > 120)) fail('invalid', 'name must be 1-120 characters');
    if (has('ac') && !num(set.ac, 0)) fail('invalid', 'ac must be ≥ 0');
    if (has('maxHp') && !num(set.maxHp, 1)) fail('invalid', 'maxHp must be ≥ 1');
    if (has('speedFt') && !num(set.speedFt, 0)) fail('invalid', 'speed must be ≥ 0');
    if (has('controller') && set.controller !== null && (typeof set.controller !== 'string' || !/^[\w-]{1,64}$/.test(set.controller)))
      fail('invalid', 'controller is a player, or null for the GM');
  }
  if (has('initiative') || TURN_KEYS.some(has)) {
    if (!who.inCombat) fail('wrong_mode', `${who.name} is not in combat`);
    if (has('initiative') && !Number.isInteger(set.initiative)) fail('invalid', 'initiative must be a whole number');
    if (has('movementUsedFt') && !num(set.movementUsedFt, 0)) fail('invalid', 'movementUsedFt must be ≥ 0');
    for (const k of ['actionUsed', 'bonusUsed', 'reactionUsed'] as const) if (has(k) && !bool(set[k])) fail('invalid', `${k} is true or false`);
  }
  const maxHp = has('maxHp') ? set.maxHp! : who.maxHp;
  if (has('hp') && set.hp! > maxHp) fail('invalid', `hp cannot exceed max HP (${maxHp})`);

  const pick = <K extends string>(ks: readonly K[], from: Record<string, unknown>) =>
    Object.fromEntries(ks.filter(has).map((k) => [k, structuredClone(from[k])])) as Record<K, never>;

  if (VITAL_KEYS.some(has)) {
    const before: Partial<Vitals> = pick(VITAL_KEYS, who as unknown as Record<string, unknown>);
    const after: Partial<Vitals> = pick(VITAL_KEYS, set as Record<string, unknown>);
    /* Wild Shape: the hit points it shows are the beast's. */
    if (who.form && after.hp !== undefined) {
      before.form = structuredClone(who.form);
      after.form = { ...who.form, hp: after.hp };
      delete before.hp;
      delete after.hp;
    }
    live(c, who.id, { type: 'vitals.set', targetId: who.id, before, after, cause: 'gm', reason });
  }
  if (TOKEN_KEYS.some(has)) {
    const before: TokenFields = pick(TOKEN_KEYS, who as unknown as Record<string, unknown>);
    const after: TokenFields = pick(TOKEN_KEYS, set as Record<string, unknown>);
    scene(c, { type: 'token.set', targetId: who.id, before, after, reason });
  }
  if (MONSTER_KEYS.some(has)) {
    const before: MonsterFields = pick(MONSTER_KEYS, who as unknown as Record<string, unknown>);
    const after: MonsterFields = pick(MONSTER_KEYS, set as Record<string, unknown>);
    scene(c, { type: 'monster.set', targetId: who.id, before, after, reason });
  }
  if (has('initiative') || TURN_KEYS.some(has)) {
    const cb = c.w.scene.combat!;
    const before: CombatFields = {};
    const after: CombatFields = {};
    if (has('initiative')) {
      before.initiative = cb.initiative[who.id];
      after.initiative = set.initiative!;
    }
    if (TURN_KEYS.some(has)) {
      before.turn = pick(TURN_KEYS, cb.turns[who.id] as unknown as Record<string, unknown>);
      after.turn = pick(TURN_KEYS, set as Record<string, unknown>);
    }
    /* A new initiative moves the creature to its place (after any it ties with); everyone else stays put, and so does whose turn it is. */
    const current = cb.order[cb.turnIndex];
    const order = has('initiative') ? slotIn(c, cb.order, who.id, set.initiative!, null) : [...cb.order];
    scene(c, { type: 'combat.set', targetId: who.id, before, after, order, turnIndex: current ? order.indexOf(current) : 0, reason });
  }
}

/* ---------------- intent handlers ---------------- */

type Handlers = { [K in SceneIntent['type']]: (c: Ctx, i: Extract<SceneIntent, { type: K }>) => void };

const isCell = (p: unknown): p is Cell => !!p && Number.isInteger((p as Cell).x) && Number.isInteger((p as Cell).y);

/** A cell on the map, or a refusal. */
function cellIn(map: GridMap, p: unknown): Cell {
  if (!isCell(p)) return fail('invalid', 'pos needs integer x and y');
  if (p.x < 0 || p.y < 0 || p.x >= map.width || p.y >= map.height) fail('invalid', 'that is off the map');
  return { x: p.x, y: p.y };
}

/** The most creatures one `moves` takes. */
const MAX_GROUP = 24;

const HANDLERS: Handlers = {
  'scene.create'(c, i) {
    gmOnly(c);
    if (c.w.scene.status !== 'new') fail('wrong_status', 'the scene already exists');
    const map = c.w.map;
    if (!map || map.id !== i.mapId) fail('invalid', 'unknown map');
    validateMap(map!);
    const name =
      String(i.name ?? '')
        .trim()
        .slice(0, 120) || 'Scene';
    const settings: SceneSettings = { reactionTimeoutSec: null, monsterReactions: 'ask', saveRolls: 'auto', ...(c.create?.settings ?? {}) };
    const clock = c.create?.clock ?? 0;
    scene(c, {
      type: 'scene.created',
      id: c.w.scene.id,
      campaignId: c.create?.campaignId ?? null,
      name,
      map: { id: map!.id, width: map!.width, height: map!.height },
      settings,
      clock,
      ...(c.create?.ruleset ? { ruleset: c.create.ruleset } : {}),
    });
    /* Fog of war from the start, where asked: players see only what their party has seen until the GM lifts it. */
    if (typeof i.fog === 'boolean' ? i.fog : c.create?.fog) scene(c, { type: 'fog.set', on: true });
  },

  'scene.lock'(c, i) {
    gmOnly(c);
    if (typeof i.locked !== 'boolean') fail('invalid', 'locked is true or false');
    /* Players' tokens caught mid-walk stop where they are, on open floor; any other is left at the end of its move. */
    const stops: { creatureId: string; pos: Cell }[] = [];
    if (i.stops !== undefined) {
      if (!i.locked || !Array.isArray(i.stops) || i.stops.length > 100) fail('invalid', 'stops are for locking: at most 100 tokens');
      const b = board(c);
      for (const x of i.stops) {
        const who = typeof x?.creatureId === 'string' ? b.creatures[x.creatureId] : undefined;
        if (!who || who.controller === null || stops.some((y) => y.creatureId === who.id)) continue;
        if (!isCell(x.pos) || !onMap(c, x.pos) || !fits(b.map, x.pos, who.sizeFt)) continue;
        if (x.pos.x !== who.pos.x || x.pos.y !== who.pos.y) stops.push({ creatureId: who.id, pos: { x: x.pos.x, y: x.pos.y } });
      }
    }
    scene(c, { type: 'scene.locked', locked: i.locked, ...(stops.length ? { stops } : {}) });
  },

  'scene.pathfinding'(c, i) {
    gmOnly(c);
    if (typeof i.on !== 'boolean') fail('invalid', 'on is true or false');
    if (i.on === pathfinding(c)) fail('invalid', i.on ? 'pathfinding is already on' : 'pathfinding is already off');
    scene(c, { type: 'scene.pathfinding', on: i.on });
  },

  'scene.rolls'(c, i) {
    gmOnly(c);
    const rolls = campaignRollsOf(i.rolls) ?? fail('invalid', 'rolls gives engine, player or choice for each kind of roll');
    if (typeof i.manual !== 'boolean') fail('invalid', 'manual is true or false');
    scene(c, { type: 'scene.rolls', rolls, manual: i.manual });
  },

  'scene.rollsOff'(c, i) {
    gmOnly(c);
    if (typeof i.player !== 'boolean' || typeof i.manual !== 'boolean') fail('invalid', 'player and manual are true or false');
    const st = c.w.scene.settings;
    if (!!st.playerRollsOff === i.player && !!st.manualOff === i.manual) fail('invalid', 'nothing changes');
    scene(c, { type: 'scene.rollsOff', player: i.player, manual: i.manual });
  },

  'rolls.as'(c, i) {
    if (c.actor.role === 'gm') fail('forbidden', 'the GM rolls on the server');
    if (i.by !== null && i.by !== 'engine' && i.by !== 'player' && i.by !== 'manual') fail('invalid', 'by is engine, player, manual or null');
    const why = i.by === null ? null : rollChoices(c.w.scene.settings, !engineOn(c))[i.by];
    if (why) fail('invalid', why);
    if ((c.w.scene.settings.rollAs?.[c.actor.userId] ?? null) === i.by) fail('invalid', 'nothing changes');
    scene(c, { type: 'rolls.chosen', userId: c.actor.userId, by: i.by });
  },

  'rolls.mine'(c, i) {
    if (c.actor.role === 'gm') fail('forbidden', 'the GM rolls on the server');
    const rolls = rollPrefsOf(i.rolls) ?? fail('invalid', 'rolls gives engine, player or manual for each kind of roll');
    if (deepEqual(rolls, c.w.scene.settings.players?.[c.actor.userId] ?? null)) fail('invalid', 'nothing changes');
    scene(c, { type: 'rolls.set', userId: c.actor.userId, rolls });
  },

  'scene.engine'(c, i) {
    gmOnly(c);
    if (typeof i.on !== 'boolean') fail('invalid', 'on is true or false');
    if (i.on === engineOn(c)) fail('invalid', i.on ? 'the engine is already on' : 'the engine is already off');
    /* A reaction half-played is finished first; saves still waiting are dropped (the dice are the players' now). */
    if (!i.on) {
      noPending(c);
      for (const p of [...c.w.scene.prompts]) scene(c, { type: 'save.closed', promptId: p.id });
    }
    scene(c, { type: 'scene.engine', on: i.on });
  },

  'scene.height'(c, i) {
    gmOnly(c);
    if (!isCell(i.from) || !isCell(i.to)) fail('invalid', 'from and to need integer x and y');
    if (!['low', 'middle', 'high', 'ramp'].includes(i.level)) fail('invalid', 'level is low, middle, high or ramp');
    const { cols, rows } = heightGrid(c.w.scene.map);
    const at = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v)));
    const [x0, x1] = [at(i.from.x, cols), at(i.to.x, cols)].sort((a, b) => a - b) as [number, number];
    const [y0, y1] = [at(i.from.y, rows), at(i.to.y, rows)].sort((a, b) => a - b) as [number, number];
    scene(c, { type: 'scene.heightPainted', x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, level: i.level, ft: 1, levels: 3 });
  },

  'scene.flatten'(c) {
    gmOnly(c);
    if (!c.w.scene.heights) fail('invalid', 'the map is already flat');
    scene(c, { type: 'scene.flattened' });
  },

  'fog.set'(c, i) {
    gmOnly(c);
    if (typeof i.on !== 'boolean') fail('invalid', 'on is true or false');
    if ((c.w.scene.fog?.on ?? false) === i.on) fail('invalid', i.on ? 'the fog is already on' : 'the fog is already off');
    scene(c, { type: 'fog.set', on: i.on });
  },

  'fog.pause'(c, i) {
    gmOnly(c);
    if (typeof i.paused !== 'boolean') fail('invalid', 'paused is true or false');
    if ((c.w.scene.fog?.paused ?? false) === i.paused) fail('invalid', i.paused ? 'revealing is already paused' : 'revealing is not paused');
    scene(c, { type: 'fog.paused', paused: i.paused });
  },

  'fog.reset'(c) {
    gmOnly(c);
    if (!c.w.scene.fog?.revealed) fail('invalid', 'nothing has been revealed');
    scene(c, { type: 'fog.reset' });
  },

  'scene.light'(c, i) {
    gmOnly(c);
    if (!['bright', 'dim', 'dark'].includes(i.level)) fail('invalid', 'the light is bright, dim or dark');
    if ((c.w.scene.light ?? 'bright') === i.level) fail('invalid', `the map is already ${i.level}`);
    if (c.w.scene.gloom && i.level === 'bright') fail('invalid', 'while it is dark and windy, the light is dim at most');
    scene(c, { type: 'scene.lit', level: i.level });
  },

  'shape.add'(c, i) {
    if (i.kind !== 'rect' && i.kind !== 'circle') fail('invalid', 'a shape is a rect or a circle');
    if (!(SHAPE_COLORS as readonly string[]).includes(i.color)) fail('invalid', 'not one of the shape colours');
    const map = board(c).map;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : fail('invalid', 'a shape needs x, y, w and h in feet'));
    const [x, y, w, h] = [n(i.x), n(i.y), n(i.w), n(i.h)];
    if (w < 1 || h < 1) fail('invalid', 'a shape is at least 1 ft across');
    if (i.kind === 'circle' && w !== h) fail('invalid', 'a circle is as wide as it is tall');
    if (x + w <= 0 || y + h <= 0 || x >= map.width || y >= map.height) fail('invalid', 'the shape is off the map');
    if (w > map.width * 2 || h > map.height * 2) fail('invalid', 'the shape is far larger than the map');
    const shapes = c.w.scene.shapes ?? [];
    if (shapes.length >= MAX_SHAPES) fail('invalid', `at most ${MAX_SHAPES} shapes on a map: take some away first`);
    const id = `sh${(c.w.scene.shapeSeq ?? 0) + 1}`;
    scene(c, { type: 'shape.added', shape: { id, kind: i.kind, x, y, w, h, color: i.color, by: c.actor.userId } });
  },

  'shape.remove'(c, i) {
    const shape = (c.w.scene.shapes ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such shape');
    if (c.actor.role !== 'gm' && shape.by !== c.actor.userId) fail('forbidden', 'only whoever drew it, or the GM, can take it away');
    scene(c, { type: 'shape.removed', id: shape.id });
  },

  'object.add'(c, i) {
    gmOnly(c);
    if (i.kind !== 'light') fail('invalid', 'only lights can be placed so far');
    const map = board(c).map;
    const pos = cellIn(map, i.pos);
    const ft = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 120 ? v : fail('invalid', 'a light reaches 0 to 120 ft'));
    const [brightFt, dimFt] = [ft(i.brightFt), ft(i.dimFt)];
    if (brightFt + dimFt === 0) fail('invalid', 'a light must reach some way');
    const name = typeof i.name === 'string' && i.name.trim() ? i.name.trim().slice(0, 40) : 'Light';
    const objects = c.w.scene.objects ?? [];
    if (objects.length >= MAX_OBJECTS) fail('invalid', `at most ${MAX_OBJECTS} objects on a map: take some away first`);
    const id = `ob${(c.w.scene.objectSeq ?? 0) + 1}`;
    scene(c, { type: 'object.added', object: { id, kind: 'light', pos, name, brightFt, dimFt, lit: true } });
  },

  'mark.move'(c, i) {
    const who = view(c, i.casterId);
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    if (inFight) acting(c, who.id);
    else {
      noPending(c);
      control(c, who);
    }
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    const conc = who.concentration ?? fail('invalid', `${who.name} has no mark to move`);
    const dice = marking(conc.spellId) ?? fail('invalid', `${who.name} has no mark to move`);
    const held = conc.targets.map((r) => local(c, r)).filter((id): id is string => !!id);
    const up = held.filter((id) => {
      const x = creatureOf(c.w, id);
      return x && x.hp > 0 && !x.death.dead;
    });
    if (up.length) fail('invalid', `the mark moves only once ${creatureOf(c.w, up[0]!)?.name ?? 'its creature'} drops to 0 HP`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    const t = view(c, i.targetId);
    if (held.includes(t.id)) fail('invalid', `${t.name} is already marked`);
    const sp = spell(conc.spellId)!;
    const range = rangeOf(sp);
    if (Math.hypot(t.pos.x - who.pos.x, t.pos.y - who.pos.y) > range + (who.sizeFt + t.sizeFt) / 2)
      fail('out_of_range', `${t.name} is more than ${range} ft away`);
    scene(c, { type: 'mark.moved', casterId: who.id, effectId: conc.effectId, targetId: t.id, cost: inFight ? 'bonus' : 'none' });
    for (const id of held) loseEffect(c, id, conc.effectId, 'the mark moved', true);
    if (held.length) live(c, who.id, { type: 'concentration.changed', targetId: who.id, targets: [] });
    gainEffect(c, t.id, {
      id: conc.effectId,
      spellId: sp.id,
      name: sp.name,
      caster: refOf(c, who.id),
      concentration: true,
      conditions: [],
      mods: { mark: dice },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: conc.endsAt,
      tickOn: conc.endsAt === null ? null : who.id,
    });
  },

  'spell.repeat'(c, i) {
    const who = view(c, i.casterId);
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    if (inFight) acting(c, who.id);
    else {
      noPending(c);
      control(c, who);
    }
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    const conc = who.concentration ?? fail('invalid', `${who.name} holds no spell to use again`);
    const fx = who.effects.find((x) => x.id === conc.effectId && x.mods.touch) ?? fail('invalid', `${who.name} holds no spell to use again`);
    if (inFight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    const sp = spell(conc.spellId) ?? fail('invalid', 'no such spell');
    const st =
      sp.steps.find((x): x is Extract<SpellStep, { op: 'attack' }> => x.op === 'attack' && !!x.drain) ?? fail('invalid', `${sp.name} cannot be used again`);
    const t = view(c, i.targetId);
    if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is dead`);
    const attack: Attack = {
      id: sp.id,
      name: sp.name,
      kind: st.kind,
      toHit: sp.toHit ?? who.spellcasting?.bySpell?.[sp.id]?.attackBonus ?? who.spellcasting?.attackBonus ?? 0,
      damage: [{ dice: fx.mods.touch!, bonus: 0, type: st.damage[0]!.type }],
      reachFt: 5,
    };
    /* Out of reach, charmed: refused before anything happens. */
    attackContext(board(c), who.id, t.id, attack);
    scene(c, { type: 'spell.repeated', casterId: who.id, spellId: sp.id, targetId: t.id, cost: inFight ? 'action' : 'none' });
    const before = creatureOf(c.w, t.id)!;
    resolveAttack(c, who.id, t.id, attack, false, sp.id);
    drain(c, who.id, before);
  },

  'summon.act'(c, i) {
    const w = view(c, i.summonId);
    const link = w.summon ?? fail('invalid', `${w.name} is not a spell's weapon`);
    const who = view(c, link.casterId);
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    if (inFight) acting(c, who.id);
    else {
      noPending(c);
      control(c, who);
    }
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    /* A spell's weapon: the bonus action; a companion: what its class says (moving alone is free). */
    const strikes = i.targetId !== undefined;
    /* A Hive druid's swarms: one bonus action commands them all, each once a turn. */
    const once = who.turn.usedOnce ?? [];
    if (w.swarm && inFight && once.includes(`hive:${w.id}`)) fail('invalid', `${w.name} has acted this turn`);
    const cost = !inFight ? 'none' : link.pet ? (strikes ? (link.cost ?? 'none') : 'none') : w.swarm && once.includes('hive') ? 'none' : 'bonus';
    if (cost === 'bonus' && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if (cost === 'action' && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    if (i.point === undefined && i.targetId === undefined) fail('invalid', `move ${w.name}, strike with it, or both`);
    let to = { ...w.pos };
    if (i.point !== undefined) {
      if (!isCell(i.point) || !onMap(c, i.point)) fail('invalid', 'that point is off the map');
      if (Math.hypot(i.point.x - w.pos.x, i.point.y - w.pos.y) > link.moveFt + 1e-9) fail('out_of_range', `${w.name} moves at most ${link.moveFt} ft`);
      if (!fits(board(c).map, i.point, w.sizeFt)) fail('blocked', 'that space is not open floor');
      if (!w.swarm && occupantsAt(board(c), i.point, w.sizeFt, w.id).length) fail('occupied', 'that space is taken');
      to = { x: i.point.x, y: i.point.y };
    }
    const attack =
      i.targetId !== undefined
        ? ((i.attackId !== undefined ? w.attacks.find((x) => x.id === i.attackId) : w.attacks[0]) ?? fail('invalid', `${w.name} cannot strike`))
        : null;
    /* Royal Jelly: a swarm sent to a friend feeds it instead of stinging. */
    const feeds = !!w.swarm && i.targetId !== undefined && !isHostile(who, view(c, i.targetId));
    if (feeds) {
      const t = view(c, i.targetId!);
      if (!who.traits?.circle?.jelly) fail('invalid', `${w.name} stings only enemies`);
      if (t.id === w.id || t.summon) fail('invalid', `${w.name} cannot feed that`);
      if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is dead`);
      if (!withinFt({ pos: to, sizeFt: w.sizeFt }, t, 5)) fail('out_of_range', `${t.name} is not within 5 ft of ${w.name}`);
    }
    if (i.targetId !== undefined && attack && !feeds) {
      const t = view(c, i.targetId);
      if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is dead`);
      if (t.id === w.id || t.id === who.id) fail('invalid', `${w.name} cannot strike that`);
      if (!withinFt({ pos: to, sizeFt: w.sizeFt }, t, attack.reachFt ?? 5))
        fail('out_of_range', `${t.name} is not within ${attack.reachFt ?? 5} ft of ${w.name}`);
      if (charmedBy(who).includes(t.id)) fail('charmed', `${who.name} is charmed by ${t.name} and cannot attack them`);
    }
    scene(c, { type: 'summon.acted', summonId: w.id, casterId: who.id, cost, from: { ...w.pos }, to });
    if (w.swarm && inFight) scene(c, { type: 'swarm.commanded', creatureId: who.id, swarmId: w.id });
    if (feeds) {
      const r = rollDice('1d8', c.rng);
      const bonus = who.traits!.circle!.wis;
      heal(c, view(c, i.targetId!), Math.max(0, r.total + bonus), { dice: '1d8', rolls: keptRolls(r), bonus });
      return;
    }
    if (i.targetId !== undefined && attack) resolveAttack(c, w.id, i.targetId, attack, false, link.pet || w.swarm ? undefined : spellOfSummon(c, link));
  },

  'zone.clear'(c, i) {
    gmOnly(c);
    const z = (c.w.scene.zones ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such spell on the map');
    scene(c, { type: 'zone.removed', id: z.id, reason: 'the GM cleared it' });
  },

  'zone.act'(c, i) {
    const z = (c.w.scene.zones ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such spell on the map');
    if (z.kind === 'aura') fail('invalid', `${z.name} moves with its caster`);
    if (z.kind === 'growth') fail('invalid', `${z.name} stays where it grew`);
    if (z.kind === 'cloud') fail('invalid', `${z.name} hangs where it was cast`);
    const who = view(c, z.casterId);
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    if (!engineOn(c)) return zoneByHand(c, z, who, i.point, inFight);
    if (inFight) acting(c, who.id);
    else {
      noPending(c);
      control(c, who);
    }
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    const bonus = z.kind === 'orb';
    if (inFight && !bonus && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    if (inFight && bonus && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if (!isCell(i.point) || !onMap(c, i.point)) fail('invalid', 'that point is off the map');
    const from = z.at!;
    if (Math.hypot(i.point.x - from.x, i.point.y - from.y) > z.reachFt)
      fail(
        'out_of_range',
        z.kind === 'beam' || z.kind === 'orb' ? `${z.name} moves at most ${z.reachFt} ft` : `${z.name} strikes within ${z.reachFt} ft of its cloud`,
      );
    if ((z.kind === 'beam' || bonus) && i.point.x === from.x && i.point.y === from.y) fail('invalid', `${z.name} is already there`);
    const point = { x: i.point.x, y: i.point.y };
    scene(c, { type: 'zone.acted', id: z.id, casterId: who.id, cost: inFight ? (bonus ? 'bonus' : 'action') : 'none', point });
    if (bonus) {
      const roll = rollOrb(c, z, point);
      if (roll.at.x !== from.x || roll.at.y !== from.y) scene(c, { type: 'zone.moved', id: z.id, at: roll.at });
      const rammed = roll.rammed ? creatureOf(c.w, roll.rammed) : null;
      if (rammed && !rammed.death.dead) zoneHurts(c, z, rammed);
    } else if (z.kind === 'beam') scene(c, { type: 'zone.moved', id: z.id, at: point });
    else zoneStrike(c, z, point);
  },

  'label.add'(c, i) {
    gmOnly(c);
    const labels = c.w.scene.labels ?? [];
    if (labels.length >= LABEL_LIMITS.count) fail('invalid', `at most ${LABEL_LIMITS.count} labels and signs on a map: take some away first`);
    if (i.kind !== 'label' && i.kind !== 'sign') fail('invalid', 'a label or a sign');
    const id = `lb${(c.w.scene.labelSeq ?? 0) + 1}`;
    const label = labelOf(c, { id, kind: i.kind, pos: i.pos, text: '' }, i);
    scene(c, { type: 'label.added', label });
  },

  'label.set'(c, i) {
    gmOnly(c);
    const was = (c.w.scene.labels ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such label');
    const label = labelOf(c, was, i);
    if (JSON.stringify(label) === JSON.stringify(was)) fail('invalid', 'nothing to change');
    scene(c, { type: 'label.set', id: was.id, label });
  },

  'label.remove'(c, i) {
    gmOnly(c);
    const was = (c.w.scene.labels ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such label');
    scene(c, { type: 'label.removed', id: was.id });
  },

  'labels.clear'(c, i) {
    gmOnly(c);
    if (i.kind !== 'label' && i.kind !== 'sign') fail('invalid', 'clear labels or signs');
    const gone = (c.w.scene.labels ?? []).filter((l) => l.kind === i.kind);
    if (!gone.length) fail('invalid', `there are no ${i.kind}s on the map`);
    for (const l of gone) scene(c, { type: 'label.removed', id: l.id });
  },

  'image.add'(c, i) {
    gmOnly(c);
    const images = c.w.scene.images ?? [];
    if (images.filter((m) => !m.source).length >= IMAGE_LIMITS.count) fail('invalid', `at most ${IMAGE_LIMITS.count} pictures on a map: take some away first`);
    if (typeof i.art !== 'string' || !(/^c\d{1,9}$/.test(i.art) || PROP_ART.test(i.art)))
      fail('invalid', "art is one of the campaign's pictures or Graywatch's own");
    const id = `im${(c.w.scene.imageSeq ?? 0) + 1}`;
    const { type: _t, art, ...ch } = i;
    const image = imageOf(c, { id, art, x: 0, y: 0, w: 5, h: 5 }, ch);
    /* Floor scenery goes under the loose pictures on the floor. */
    const at = newImageAt(images, image);
    scene(c, { type: 'image.added', image, ...(at < images.length ? { at } : {}) });
  },

  'image.set'(c, i) {
    gmOnly(c);
    const images = c.w.scene.images ?? [];
    const was = images.find((x) => x.id === i.id) ?? fail('invalid', 'no such picture');
    const { type: _t, id: _id, to, ...ch } = i;
    const image = imageOf(c, was, ch);
    if (to !== undefined && to !== 'front' && to !== 'back') fail('invalid', 'to is front or back');
    /* The layers are drawn apart, so front and back are within its layer: drawn last of all, or before the first of its layer. */
    const rest = images.filter((x) => x.id !== was.id);
    const at =
      to === 'front'
        ? rest.length
        : to === 'back'
          ? Math.max(
              0,
              rest.findIndex((x) => (x.layer ?? 'floor') === (image.layer ?? 'floor')),
            )
          : undefined;
    const ids = (list: MapImage[]) => list.map((x) => x.id).join();
    const moved = at !== undefined && ids([...rest.slice(0, at), image, ...rest.slice(at)]) !== ids(images);
    if (JSON.stringify(image) === JSON.stringify(was) && !moved) fail('invalid', 'nothing to change');
    scene(c, { type: 'image.set', id: was.id, image, ...(moved ? { at } : {}) });
    if (was.effect) areasLetGo(c);
  },

  'image.keep'(c, i) {
    gmOnly(c);
    const was = (c.w.scene.images ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such picture');
    const { source, ...own } = was;
    if (!source) fail('invalid', 'no spell holds it: it stays until it is taken away');
    if (typeof i.keep !== 'boolean') fail('invalid', 'keep is true or false');
    if (i.keep === !!source!.kept) fail('invalid', 'nothing to change');
    const { kept: _kept, ...from } = source!;
    /* Nothing ends a spell that needs no concentration: kept, its ground is its own at once. */
    const image = i.keep && !from.effectId ? own : { ...own, source: { ...from, ...(i.keep ? { kept: true } : {}) } };
    scene(c, { type: 'image.set', id: was.id, image });
  },

  'images.shift'(c, i) {
    gmOnly(c);
    const images = c.w.scene.images ?? [];
    if (!Array.isArray(i.ids) || !i.ids.length || i.ids.length > IMAGE_LIMITS.count) fail('invalid', 'ids lists the pictures to move');
    const ids = new Set(i.ids);
    if (ids.size !== i.ids.length) fail('invalid', 'a picture is listed twice');
    const step = (v: unknown, what: string) =>
      typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10000 ? v : fail('invalid', `${what} is a number of feet`);
    const [dx, dy] = [step(i.dx, 'dx'), step(i.dy, 'dy')];
    const moving = images.filter((m) => ids.has(m.id));
    if (moving.length !== ids.size) fail('invalid', 'no such picture');
    for (const was of moving) {
      const image = imageOf(c, was, { x: was.x + dx, y: was.y + dy });
      if (image.x !== was.x || image.y !== was.y) scene(c, { type: 'image.set', id: was.id, image });
    }
    if (moving.some((m) => m.effect)) areasLetGo(c);
  },

  'images.turn'(c, i) {
    gmOnly(c);
    const images = c.w.scene.images ?? [];
    if (!Array.isArray(i.ids) || !i.ids.length || i.ids.length > IMAGE_LIMITS.count) fail('invalid', 'ids lists the pictures to turn');
    const ids = new Set(i.ids);
    if (ids.size !== i.ids.length) fail('invalid', 'a picture is listed twice');
    const ft = (v: unknown, what: string) =>
      typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10000 ? v : fail('invalid', `${what} is a number of feet`);
    const [cx, cy] = [ft(i.cx, 'cx'), ft(i.cy, 'cy')];
    const deg = typeof i.deg === 'number' && Number.isFinite(i.deg) ? ((i.deg % 360) + 360) % 360 : fail('invalid', 'deg is a number of degrees');
    if (!deg) fail('invalid', 'nothing to turn');
    const turning = images.filter((m) => ids.has(m.id));
    if (turning.length !== ids.size) fail('invalid', 'no such picture');
    const a = (deg * Math.PI) / 180;
    for (const was of turning) {
      /* Clockwise on the board, whose y runs down. */
      const [ox, oy] = [was.x - cx, was.y - cy];
      const to = { x: cx + ox * Math.cos(a) - oy * Math.sin(a), y: cy + ox * Math.sin(a) + oy * Math.cos(a) };
      const image = imageOf(c, was, { ...to, ...(was.look === 'token' ? {} : { rot: tenth(((was.rot ?? 0) + deg) % 360) }) });
      if (JSON.stringify(image) !== JSON.stringify(was)) scene(c, { type: 'image.set', id: was.id, image });
    }
    if (turning.some((m) => m.effect)) areasLetGo(c);
  },

  'image.lit'(c, i) {
    const m = (c.w.scene.images ?? []).find((x) => x.id === i.id && (!x.hidden || c.actor.role === 'gm')) ?? fail('invalid', 'no such picture');
    const light = m.light ?? fail('invalid', `the ${(m.name ?? 'picture').toLowerCase()} gives no light`);
    if (typeof i.lit !== 'boolean') fail('invalid', 'lit is true or false');
    if (light.lit === i.lit) fail('invalid', `the ${(m.name ?? 'light').toLowerCase()} is already ${i.lit ? 'lit' : 'out'}`);
    scene(c, { type: 'image.set', id: m.id, image: { ...m, light: { ...light, lit: i.lit } } });
  },

  'pieces.adopt'(c) {
    gmOnly(c);
    const signs = (c.w.scene.labels ?? []).filter((l) => l.kind === 'sign');
    const lights = (c.w.scene.objects ?? []).filter((o) => o.kind === 'light');
    const room = IMAGE_LIMITS.count - (c.w.scene.images ?? []).length;
    if (!signs.length && !lights.length) fail('invalid', 'there are no signs or lights of old to change');
    if (room <= 0) fail('invalid', `at most ${IMAGE_LIMITS.count} pictures on a map: take some away first`);
    const made = adoptedPieces(board(c).map, signs, lights);
    const olds = [
      ...signs.map((l) => ({ type: 'label.removed' as const, id: l.id })),
      ...lights.map((o) => ({ type: 'object.removed' as const, id: o.id, adopted: true })),
    ];
    let seq = c.w.scene.imageSeq ?? 0;
    for (const [k, piece] of made.slice(0, room).entries()) {
      scene(c, olds[k]!);
      scene(c, { type: 'image.added', image: { id: `im${++seq}`, ...piece } });
    }
  },

  'image.remove'(c, i) {
    gmOnly(c);
    const was = (c.w.scene.images ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such picture');
    dropImage(c, was);
  },

  'images.clear'(c) {
    gmOnly(c);
    const gone = c.w.scene.images ?? [];
    if (!gone.length) fail('invalid', 'there are no pictures on the map');
    for (const m of gone) if ((c.w.scene.images ?? []).some((x) => x.id === m.id)) dropImage(c, m);
  },

  'object.remove'(c, i) {
    gmOnly(c);
    const o = (c.w.scene.objects ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such object');
    scene(c, { type: 'object.removed', id: o.id });
  },

  'object.set'(c, i) {
    const o = (c.w.scene.objects ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such object');
    const before: { pos?: Cell; lit?: boolean } = {};
    const after: { pos?: Cell; lit?: boolean } = {};
    if (i.pos !== undefined) {
      gmOnly(c);
      const pos = cellIn(board(c).map, i.pos);
      if (pos.x !== o.pos.x || pos.y !== o.pos.y) [before.pos, after.pos] = [o.pos, pos];
    }
    if (i.lit !== undefined) {
      if (typeof i.lit !== 'boolean') fail('invalid', 'lit is true or false');
      if (i.lit !== o.lit) [before.lit, after.lit] = [o.lit, i.lit];
    }
    if (!Object.keys(after).length)
      fail(
        'invalid',
        i.lit !== undefined ? (o.lit ? `the ${o.name.toLowerCase()} is already lit` : `the ${o.name.toLowerCase()} is already out`) : 'nothing to change',
      );
    scene(c, { type: 'object.set', id: o.id, before, after });
  },

  'shape.move'(c, i) {
    const shape = (c.w.scene.shapes ?? []).find((x) => x.id === i.id) ?? fail('invalid', 'no such shape');
    if (c.actor.role !== 'gm' && shape.by !== c.actor.userId) fail('forbidden', 'only whoever drew it, or the GM, can move it');
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : fail('invalid', 'a shape moves to x and y in feet'));
    const [x, y] = [n(i.x), n(i.y)];
    const map = board(c).map;
    if (x + shape.w <= 0 || y + shape.h <= 0 || x >= map.width || y >= map.height) fail('invalid', 'the shape would be off the map');
    if (x === shape.x && y === shape.y) fail('invalid', 'the shape is already there');
    scene(c, { type: 'shape.moved', id: shape.id, x, y });
  },

  'scene.door'(c, i) {
    gmOnly(c);
    if (typeof i.open !== 'boolean') fail('invalid', 'open is true or false');
    const map = board(c).map;
    const door = doorsOf(map).find((d) => d.key === i.door) ?? fail('invalid', 'no door there');
    if (doorOpen(map, door) === i.open) fail('invalid', i.open ? 'the door is already open' : 'the door is already shut');
    if (!i.open) {
      const cells = new Set(door.cells);
      const inWay = Object.values(board(c).creatures).find((cr) => coveredCells(cr.pos, cr.sizeFt).some((p) => cells.has(p.y * map.width + p.x)));
      if (inWay) fail('blocked', `${inWay.name} stands in the doorway`);
    }
    scene(c, { type: 'scene.doorSet', door: door.key, open: i.open });
  },

  'scene.background'(c, i) {
    gmOnly(c);
    const art = artRef(i.art);
    if (art === (c.w.scene.background ?? null)) fail('invalid', art ? 'the map already has that picture' : 'the map has no picture');
    scene(c, { type: 'scene.backgrounded', art });
  },

  'token.place'(c, i) {
    gmOnly(c);
    if (!isCell(i.pos)) fail('invalid', 'pos needs integer x and y');
    if (!!i.monster === !!i.characterId) fail('invalid', 'place either a monster or a character');
    const s = c.w.scene;
    const side = i.side ?? (i.monster ? 'foe' : 'party');
    if (!['party', 'foe', 'neutral'].includes(side)) fail('invalid', 'side is party, foe or neutral');
    let monster: Monster | null = null;
    let id: string;
    let size = 5;
    if (i.monster) {
      const init = i.monster;
      /* Character ids are the server's numbers, so a monster's starts with a letter. Left out, it is m<scene version>: unique, and the same on replay. */
      id = init.id ?? `m${s.version + 1}`;
      if (typeof id !== 'string' || !/^[A-Za-z][\w-]{0,63}$/.test(id)) fail('invalid', 'a monster needs an id: a letter, then letters, digits, - or _');
      if (s.tokens[id] || c.w.characters[id]) fail('invalid', `"${id}" is already on this scene`);
      if (typeof init.name !== 'string' || !init.name.trim() || init.name.length > 120) fail('invalid', 'name must be 1-120 characters');
      if (![5, 10, 15, 20].includes(init.sizeFt)) fail('invalid', 'sizeFt must be 5, 10, 15 or 20');
      const hp = init.hp ?? init.maxHp;
      if (!(init.maxHp > 0) || !Number.isInteger(hp) || hp < 0 || hp > init.maxHp) fail('invalid', 'bad hit points');
      const { hp: _hp, tempHp, conditions, controller, slotsUsed, effects: _fx, concentration: _conc, ...stats } = structuredClone(init);
      monster = {
        ...stats,
        id,
        name: uniqueName(c, init.name.trim()),
        creatureType: stats.creatureType ?? 'humanoid',
        spellcasting: stats.spellcasting ?? null,
        controller: controller ?? null,
        hp,
        tempHp: tempHp ?? 0,
        conditions: conditions ?? [],
        death: freshDeath(),
        slotsUsed: slotsUsed ?? freshSlots(),
        effects: [],
        concentration: null,
      };
      size = init.sizeFt;
    } else {
      id = i.characterId!;
      const ch = c.w.characters[id] ?? fail('unknown_creature', 'that character is not available');
      if (ch.status !== 'active' || !ch.sheet || !ch.live) fail('invalid', `${ch.build.details.name || 'the character'} is not finished yet`);
      if (s.campaignId && (ch.campaign?.id !== s.campaignId || ch.campaign.status !== 'approved'))
        fail('forbidden', `${ch.sheet!.name} is not an approved character in this campaign`);
      if (ch.sceneId) fail('invalid', ch.sceneId === s.id ? `${ch.sheet!.name} is already here` : `${ch.sheet!.name} is on another scene`);
      if (ch.build.ruleset !== s.ruleset)
        fail('invalid', `${ch.sheet!.name} is a ${rulesetName(ch.build.ruleset)} character; this scene is played by ${rulesetName(s.ruleset)}`);
      size = characterStats(ch.sheet!).sizeFt;
    }
    if (!pathfinding(c)) {
      if (!onMap(c, i.pos)) fail('blocked', 'that point is off the map');
    } else {
      if (!fits(board(c).map, i.pos, size)) fail('blocked', 'that space is not open floor');
      if (occupantsAt(board(c), i.pos, size, undefined, side as Side).length) fail('occupied', 'that space is taken');
    }
    scene(c, {
      type: 'token.placed',
      token: { id, kind: monster ? 'monster' : 'character', pos: { x: i.pos.x, y: i.pos.y }, side, hidden: i.hidden === true, art: artRef(i.art) },
      monster,
    });
    if (!monster) c.emit({ stream: 'character', id, event: { type: 'character.placed', sceneId: s.id } });
    if (s.mode === 'combat' && i.joinCombat !== false) {
      const running = runningId(c);
      if (running) {
        const e = encounterOf(c, running);
        if (membersOf(c, e).includes(id)) joinCombat(c, view(c, id));
        else addToEncounter(c, e, view(c, id));
      } else joinCombat(c, view(c, id));
    }
  },

  'token.art'(c, i) {
    gmOnly(c);
    const who = view(c, i.tokenId);
    if (who.kind === 'character') fail('invalid', `${who.name}'s picture belongs to the character: change it there (character.portrait)`);
    const art = artRef(i.art);
    /* All like it: every monster made from the same stat block (the same SRD monster or library entry). */
    const ref = who.kind === 'monster' ? c.w.scene.monsters[who.id]!.sourceRef : null;
    const ids = i.alike && ref ? c.w.scene.tokenOrder.filter((id) => c.w.scene.monsters[id]?.sourceRef === ref) : [who.id];
    const change = ids.filter((id) => (c.w.scene.tokens[id]!.art ?? null) !== art);
    if (!change.length) fail('invalid', art ? 'it already has that picture' : 'it has no picture');
    for (const id of change) scene(c, { type: 'token.set', targetId: id, before: { art: c.w.scene.tokens[id]!.art ?? null }, after: { art }, reason: null });
  },

  'token.light'(c, i) {
    const who = view(c, i.tokenId);
    if (!controls(c, who)) fail('forbidden', `${who.name} is not yours to light`);
    if (i.light !== null && (!LIGHTS[i.light] || i.light === 'inner-lantern')) fail('invalid', `no such light: ${String(i.light)}`);
    const before = c.w.scene.tokens[who.id]!.light ?? null;
    if (before === i.light) fail('invalid', i.light ? `${who.name} already carries that light` : `${who.name} carries no light`);
    scene(c, { type: 'token.set', targetId: who.id, before: { light: before }, after: { light: i.light }, reason: null });
  },

  'token.remove'(c, i) {
    gmOnly(c);
    noPending(c);
    removeToken(c, view(c, i.tokenId).id);
  },

  'combat.start'(c, i) {
    gmOnly(c);
    inMode(c, 'free');
    if (i.encounterId !== undefined && i.participants !== undefined) fail('invalid', 'start an encounter or list participants, not both');
    const enc = i.encounterId !== undefined ? encounterOf(c, i.encounterId) : null;
    if (enc?.finished) fail('wrong_mode', `${enc.name} is finished: reopen it first`);
    /*
     * Roll in a fixed order (the given list, else placement order), never
     * object-key order: JSONB storage reorders keys, and replays must hand
     * out dice identically.
     */
    const alive = (id: string) => {
      const x = view(c, id);
      /* A spell's weapon acts on its caster's turn, not one of its own. */
      return isAlive(x) && !x.death.dead && !x.summon;
    };
    const ids = i.participants ?? (enc ? membersOf(c, enc) : c.w.scene.tokenOrder).filter(alive);
    if (!Array.isArray(ids) || !ids.length) fail('invalid', enc ? `nobody to fight in ${enc.name}` : 'nobody to fight');
    if (new Set(ids).size !== ids.length) fail('invalid', 'participants listed twice');
    const who = ids.map((id) => view(c, id));
    const surprised = i.surprised ?? [];
    if (!Array.isArray(surprised) || surprised.some((id) => !ids.includes(id))) fail('invalid', 'only participants can be surprised');
    /* Players who roll their own initiative are waited for; the server rolls everyone else's now. */
    const theirs = (x: Creature) => engineOn(c) && rollBy(c.w.scene.settings, x.controller, 'initiative', !engineOn(c)) !== 'engine';
    const rolls = who.filter((x) => !theirs(x)).map((x) => rollInitiative(c, x));
    const waiting = who.filter(theirs).map((x) => x.id);
    /* Unblinking (a Diviner): never surprised. */
    const wary = (id: string) => !!creatureOf(c.w, id)?.traits?.wizard?.unblinking;
    const wait = { participants: ids, surprised: sortIds(new Set(surprised.filter((id) => !wary(id)))), encounterId: enc?.id ?? null, rolls, waiting };
    if (!waiting.length) return beginCombat(c, wait);
    const timeout = c.w.scene.settings.reactionTimeoutSec;
    scene(c, { type: 'initiative.prompted', wait: { ...wait, deadline: timeout === null ? null : c.now + timeout * 1000 } });
  },

  'initiative.roll'(c, i) {
    const w = c.w.scene.initiative ?? fail('invalid', 'nobody is rolling initiative');
    if (!w.waiting.includes(i.creatureId)) fail('invalid', 'that initiative is not waiting');
    const who = view(c, i.creatureId);
    control(c, who);
    /* The GM never types dice in: rolling for a player's creature, the server rolls. */
    if (i.natural !== undefined && !mayType(c, who.controller, 'initiative')) fail('invalid', 'this initiative is rolled on the server');
    const r = rollInitiative(c, who, i.natural);
    scene(c, {
      type: 'initiative.rolled',
      roll: r,
      by: i.natural !== undefined ? 'entered' : c.actor.role === 'gm' && who.controller !== c.actor.userId ? 'gm' : 'player',
    });
    const now = c.w.scene.initiative!;
    if (!now.waiting.length) beginCombat(c, now);
  },

  'death.roll'(c, i) {
    const due = c.w.scene.deathSave ?? fail('invalid', 'no death save is waiting');
    if (due.creatureId !== i.creatureId) fail('invalid', 'that death save is not waiting');
    const who = view(c, i.creatureId);
    control(c, who);
    /* The GM never types dice in: rolling for a player's creature, the server rolls. */
    if (i.natural !== undefined && !mayType(c, who.controller, 'checks')) fail('invalid', 'this death save is rolled on the server');
    if (i.natural !== undefined) typedD20s(i.natural, vigilOver(board(c), who) ? 2 : 1);
    scene(c, {
      type: 'death.done',
      creatureId: who.id,
      by: i.natural !== undefined ? 'entered' : c.actor.role === 'gm' && who.controller !== c.actor.userId ? 'gm' : 'player',
    });
    deathSave(c, view(c, who.id), i.natural);
  },

  'death.expire'(c) {
    const due = c.w.scene.deathSave ?? fail('invalid', 'no death save is waiting');
    const late = due.deadline !== null && c.now >= due.deadline;
    if (c.actor.role !== 'gm' && !late) fail('invalid', 'the death save has not timed out yet');
    scene(c, { type: 'death.done', creatureId: due.creatureId, by: late ? 'timeout' : 'gm' });
    deathSave(c, view(c, due.creatureId));
  },

  'initiative.expire'(c) {
    const w = c.w.scene.initiative ?? fail('invalid', 'nobody is rolling initiative');
    if (c.actor.role !== 'gm' && (w.deadline === null || c.now < w.deadline)) fail('invalid', 'initiative has not timed out yet');
    const late = w.deadline !== null && c.now >= w.deadline;
    for (const id of w.waiting) scene(c, { type: 'initiative.rolled', roll: rollInitiative(c, view(c, id)), by: late ? 'timeout' : 'gm' });
    beginCombat(c, c.w.scene.initiative!);
  },

  'combat.join'(c, i) {
    gmOnly(c);
    inMode(c, 'combat');
    const who = view(c, i.creatureId);
    if (who.summon) fail('invalid', `${who.name} acts on its caster's turn`);
    const running = runningId(c);
    if (running && !c.w.scene.combat!.order.includes(who.id)) {
      const e = encounterOf(c, running);
      if (!membersOf(c, e).includes(who.id)) return addToEncounter(c, e, who);
    }
    joinCombat(c, who);
  },

  'combat.leave'(c, i) {
    gmOnly(c);
    inMode(c, 'combat');
    noPending(c);
    const who = view(c, i.creatureId);
    if (!c.w.scene.combat!.order.includes(who.id)) fail('invalid', `${who.name} is not in the fight`);
    const running = runningId(c);
    if (running) {
      const e = encounterOf(c, running);
      if (membersOf(c, e).includes(who.id)) return removeFromEncounter(c, e, who);
    }
    leaveCombat(c, who);
  },

  'combat.end'(c) {
    gmOnly(c);
    inMode(c, 'combat');
    const order = c.w.scene.combat!.order;
    for (const h of c.w.scene.helps ?? []) if (h.kind === 'attack') scene(c, { type: 'help.ended', helpId: h.id, reason: 'lapsed' });
    scene(c, { type: 'combat.ended' });
    /* Grim Tally: the marks go with the fight. */
    for (const id of c.w.scene.tokenOrder)
      for (const fx of vitalsOf(c, id)?.effects ?? []) if (fx.mods.tally) loseEffect(c, id, fx.id, 'the fight ended', true);
    standOutOfCombat(c, order);
  },

  'encounter.create'(c, i) {
    gmOnly(c);
    const n = (c.w.scene.encounterSeq ?? 0) + 1;
    const name = i.name === undefined ? `Encounter ${n}` : encounterName(i.name);
    const monsters = i.monsters ?? [];
    if (!Array.isArray(monsters) || new Set(monsters).size !== monsters.length) fail('invalid', 'monsters is a list of different monsters');
    for (const id of monsters) if (view(c, id).kind !== 'monster') fail('invalid', 'characters join every encounter unless left out');
    scene(c, { type: 'encounter.created', encounter: { id: `e${n}`, name, monsters: [], allCharacters: true, characters: [] } });
    for (const id of monsters) addToEncounter(c, encounterOf(c, `e${n}`), view(c, id));
  },

  'encounter.rename'(c, i) {
    gmOnly(c);
    const e = encounterOf(c, i.encounterId);
    scene(c, { type: 'encounter.updated', encounter: { ...e, name: encounterName(i.name) } });
  },

  'encounter.delete'(c, i) {
    gmOnly(c);
    const e = encounterOf(c, i.encounterId);
    if (runningId(c) === e.id) fail('wrong_mode', `${e.name} is being fought: end combat first`);
    scene(c, { type: 'encounter.deleted', encounterId: e.id });
  },

  'encounter.finish'(c, i) {
    gmOnly(c);
    if (typeof i.finished !== 'boolean') fail('invalid', 'finished is true or false');
    const e = encounterOf(c, i.encounterId);
    if (i.finished && runningId(c) === e.id) fail('wrong_mode', `${e.name} is being fought: end combat first`);
    const after: Encounter = { ...e, finished: true };
    if (!i.finished) delete after.finished;
    scene(c, { type: 'encounter.updated', encounter: after });
  },

  'encounter.add'(c, i) {
    gmOnly(c);
    if (runningId(c) === i.encounterId) noPending(c);
    addToEncounter(c, encounterOf(c, i.encounterId), view(c, i.creatureId));
  },

  'encounter.remove'(c, i) {
    gmOnly(c);
    if (runningId(c) === i.encounterId) noPending(c);
    removeFromEncounter(c, encounterOf(c, i.encounterId), view(c, i.creatureId));
  },

  'encounter.characters'(c, i) {
    gmOnly(c);
    if (typeof i.all !== 'boolean') fail('invalid', 'all is true or false');
    const e = encounterOf(c, i.encounterId);
    if (runningId(c) === e.id) noPending(c);
    updateEncounter(c, e, { ...e, allCharacters: i.all, characters: [] });
  },

  move(c, i) {
    /* The GM's drag: put there for the table to see, not walked (the rules are the same). */
    if (i.instant) {
      gmOnly(c);
      const emit = c.emit;
      c = {
        ...c,
        emit: (r) => emit(r.stream === 'scene' && r.event.type === 'moved' ? { ...r, event: { ...r.event, instant: true as const } } : r),
      };
    }
    const who = view(c, i.creatureId);
    if (!engineOn(c)) return handMove(c, who, i.path);
    /* Locked: no player moves a token, in a fight or out of one. */
    if (c.w.scene.locked && c.actor.role !== 'gm') fail('locked', 'the GM has locked movement');
    if (c.w.scene.mode === 'combat' && who.inCombat) {
      acting(c, who.id);
      combatMove(c, who.id, i.path, []);
      return;
    }
    /* Free movement: no turn order, no speed limit; walls and creatures still block. */
    noPending(c);
    control(c, who);
    if (c.w.scene.locked && c.actor.role !== 'gm') fail('locked', 'the GM has locked movement');
    if (effectiveSpeed(who) === 0) fail('cannot_move', `${who.name} cannot move right now`);
    if (!pathfinding(c) || who.ethereal) return freeMove(c, who, i.path, false);
    const check = checkPath(board(c), who, i.path);
    /* The GM moving a player's token: marked, so it ends nothing that holds while the creature keeps still. */
    const gm = c.actor.role === 'gm' && who.controller !== null && who.controller !== c.actor.userId;
    scene(c, {
      type: 'moved',
      creatureId: who.id,
      from: { ...who.pos },
      path: i.path.map((p) => ({ x: p.x, y: p.y })),
      costFt: check.costFt,
      ...(gm ? { gm: true as const } : {}),
    });
    zonesEntered(c, who.id, who.pos, i.path);
  },

  moves(c, i) {
    if (c.w.scene.mode === 'combat' && engineOn(c)) fail('wrong_mode', 'a group moves together only outside combat');
    const pics = i.images;
    if (!Array.isArray(i.moves) || (!i.moves.length && !pics) || i.moves.length > MAX_GROUP) fail('invalid', `a group is 1 to ${MAX_GROUP} moves`);
    if (new Set(i.moves.map((m) => m?.creatureId)).size !== i.moves.length) fail('invalid', 'each creature moves once');
    if (i.place) gmOnly(c);
    /* The pictures first: they go all together, or the whole move is refused. */
    if (pics) {
      if (typeof pics !== 'object') fail('invalid', 'images lists the pictures that go along');
      moveImages(c, pics);
      if (!i.moves.length) return;
    }
    let refused: RuleError | null = null;
    let moved = 0;
    for (const m of i.moves) {
      /* Each on a copy: one that is refused leaves no trace. */
      const w = structuredClone(c.w);
      const events: Routed[] = [];
      const one: Ctx = {
        ...c,
        w,
        emit(r) {
          events.push(r);
          applyRouted(w, r);
        },
      };
      try {
        if (i.place) {
          const to = Array.isArray(m?.path) ? m.path[m.path.length - 1] : undefined;
          HANDLERS['gm.set'](one, {
            type: 'gm.set',
            targetId: m?.creatureId,
            set: { pos: to ? { x: to.x, y: to.y } : undefined },
            reason: 'moved by the GM',
          });
        } else HANDLERS.move(one, { type: 'move', creatureId: m?.creatureId, path: m?.path, ...(i.instant ? { instant: true } : {}) });
      } catch (err) {
        if (!(err instanceof RuleError)) throw err;
        refused ??= err;
        continue;
      }
      for (const r of events) c.emit(r);
      moved++;
    }
    if (!moved) throw refused!;
  },

  'piece.carry'(c, i) {
    gmOnly(c);
    if (c.w.scene.mode === 'combat' && engineOn(c)) fail('wrong_mode', 'a piece is carried only outside combat');
    const images = c.w.scene.images ?? [];
    const piece = images.find((m) => m.id === i.id) ?? fail('invalid', 'no such picture');
    const b = board(c);
    /* With the rules off, it goes where it is sent, through anything. */
    const check = engineOn(c)
      ? checkCarry(b, images, piece.id, i.path)
      : (() => {
          const k = checkCarry({ ...b, map: { ...b.map, terrain: '.'.repeat(b.map.terrain.length) }, heights: null, creatures: {} }, images, piece.id, i.path);
          return { ...k, riders: ridersOf(piece, Object.values(b.creatures), images) };
        })();
    const from = check.poses[0]!;
    const to = check.poses[check.poses.length - 1]!;
    const riders = check.riders.creatures.map((id) => b.creatures[id]!);
    const pieces = images.filter((m) => check.riders.pieces.includes(m.id));
    scene(c, {
      type: 'piece.carried',
      id: piece.id,
      from,
      path: check.poses.slice(1),
      creatures: riders.map((cr) => ({ id: cr.id, from: { ...cr.pos } })),
      pieces: pieces.map((m) => ({ id: m.id, from: { x: m.x, y: m.y } })),
      ...(piece.hidden ? { hidden: true as const } : {}),
    });
    const put = (m: MapImage, ch: ImageChange) => {
      const image = imageOf(c, m, ch);
      if (JSON.stringify(image) !== JSON.stringify(m)) scene(c, { type: 'image.set', id: m.id, image });
    };
    put(piece, { x: to.x, y: to.y, rot: to.rot });
    for (const m of pieces) put(m, rideTo(m, from, to));
    for (const cr of riders) {
      const p = rideTo({ x: cr.pos.x + 0.5, y: cr.pos.y + 0.5 }, from, to);
      const at = { x: Math.round(p.x - 0.5), y: Math.round(p.y - 0.5) };
      if (at.x === cr.pos.x && at.y === cr.pos.y) continue;
      /* Each on a copy: one that can't be put there stays. */
      const w = structuredClone(c.w);
      const events: Routed[] = [];
      const one: Ctx = { ...c, w, emit: (r) => (events.push(r), applyRouted(w, r)) };
      try {
        HANDLERS['gm.set'](one, { type: 'gm.set', targetId: cr.id, set: { pos: at }, reason: 'carried' });
      } catch (err) {
        if (!(err instanceof RuleError)) throw err;
        continue;
      }
      for (const r of events) c.emit(r);
    }
  },

  'pieces.shape'(c, i) {
    gmOnly(c);
    const images = c.w.scene.images ?? [];
    if (!i.shapes || typeof i.shapes !== 'object') fail('invalid', 'shapes are pictures and their shapes');
    const entries = Object.entries(i.shapes);
    if (!entries.length || entries.length > IMAGE_LIMITS.count) fail('invalid', 'shapes are pictures and their shapes');
    let changed = 0;
    for (const [id, shape] of entries) {
      const was = images.find((m) => m.id === id) ?? fail('invalid', 'no such picture');
      if (!isShape(shape)) fail('invalid', "a shape is a piece's cells as carry.ts keeps them");
      if (was.shape === shape) continue;
      scene(c, { type: 'image.set', id: was.id, image: { ...was, shape } });
      changed++;
    }
    if (!changed) fail('invalid', 'nothing to change');
  },

  stand(c, i) {
    const who = view(c, i.creatureId);
    if (!who.conditions.includes('prone')) fail('invalid', `${who.name} is not prone`);
    if (!engineOn(c)) {
      control(c, who);
      scene(c, { type: 'stood', creatureId: who.id, costFt: 0 });
      removeCondition(c, who, 'prone');
      return;
    }
    acting(c, who.id);
    const cost = Math.floor(effectiveSpeed(who) / 2);
    if (effectiveSpeed(who) === 0 || cost > movementBudget(who)) fail('not_enough_movement', 'standing up takes half your speed');
    scene(c, { type: 'stood', creatureId: who.id, costFt: cost });
    removeCondition(c, who, 'prone');
  },

  /* The talents ruleset: a talent used on its owner's turn. */
  'talent.use'(c, i) {
    const who = acting(c, i.creatureId);
    if (!who.talents) fail('invalid', `${who.name} has no talents`);
    if (typeof i.talentId !== 'string') fail('invalid', 'which talent?');
    const targets = i.targetIds ?? [];
    if (!Array.isArray(targets) || targets.length > 20 || targets.some((x) => typeof x !== 'string')) fail('invalid', 'targets is a short list of creatures');
    if (i.attackId !== undefined && typeof i.attackId !== 'string') fail('invalid', 'which attack?');
    talents.useTalent(table(c), who.id, i.talentId, targets, i.attackId);
  },

  action(c, i) {
    if (!['dash', 'dodge', 'disengage', 'reload'].includes(i.action)) fail('invalid', 'unknown action');
    if (i.action === 'reload') {
      const who = view(c, i.creatureId);
      if (!who.attacks.some((x) => x.doubleLoad)) fail('invalid', `${who.name} has no crossbow to load with two bolts`);
      if (!c.w.scene.combat?.singleLoaded?.[who.id]?.length) fail('invalid', `${who.name}'s crossbows already hold two bolts`);
      if (i.bonus) fail('invalid', 'reloading takes the action');
    }
    if (!engineOn(c)) {
      /* Advice only: it marks the action spent, whoever's turn it is. */
      inMode(c, 'combat');
      const who = view(c, i.creatureId);
      control(c, who);
      if (!c.w.scene.combat!.turns[who.id]) fail('invalid', `${who.name} is not in the fight`);
      const free = i.bonus && who.traits?.cunning && (i.action === 'dash' || i.action === 'disengage');
      scene(c, { type: 'action.taken', creatureId: who.id, action: i.action, ...(free ? { free: true } : {}) });
      return;
    }
    const who = acting(c, i.creatureId);
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    if (i.ki) {
      /* Patient Defense (Dodge) and Step of the Wind (Dash or Disengage): a bonus action for 1 ki. */
      if (!who.traits?.monk?.ki) fail('invalid', `${who.name} has no ki techniques`);
      if (i.action === 'reload') fail('invalid', 'ki does not reload');
      if (who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
      spendKi(c, who, 1, i.action === 'dodge' ? 'Patient Defense' : 'Step of the Wind');
      scene(c, { type: 'action.taken', creatureId: who.id, action: i.action, bonus: true, ki: true });
      return;
    }
    /* Cunning Action: a Dash or Disengage that costs nothing, once a turn each. */
    if (i.bonus && who.traits?.cunning && (i.action === 'dash' || i.action === 'disengage')) {
      if (i.action === 'dash' ? who.turn.bonusDashed : who.turn.disengaged) fail('invalid', `${who.name} has already done that this turn`);
      scene(c, { type: 'action.taken', creatureId: who.id, action: i.action, free: true });
      return;
    }
    if (i.bonus) {
      const may = i.action === 'dash' ? who.traits?.bonusDash : i.action === 'disengage' ? who.traits?.bonusDisengage : false;
      if (!may) fail('invalid', `${who.name} cannot ${i.action} as a bonus action`);
      if (who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
      scene(c, { type: 'action.taken', creatureId: who.id, action: i.action, bonus: true });
      return;
    }
    if (who.turn.actionUsed) {
      /* Haste's extra action: Dash or Disengage (Dodge is not one it allows). */
      if (!who.hasted || who.turn.hasteUsed) fail('no_action', `${who.name} has already used their action`);
      if (i.action === 'dodge' || i.action === 'reload') fail('no_action', `${who.name}'s hasted action cannot ${i.action === 'dodge' ? 'Dodge' : 'reload'}`);
      scene(c, { type: 'action.taken', creatureId: who.id, action: i.action, hasted: true });
      return;
    }
    scene(c, { type: 'action.taken', creatureId: who.id, action: i.action });
  },

  /* Fast Hands: on its own turn, its bonus action spent, the bonus action comes back, once a turn. */
  'fast.hands'(c, i) {
    const who = acting(c, i.creatureId);
    if (!who.traits?.fastHands) fail('invalid', `${who.name} has no Fast Hands`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (who.turn.fastHanded) fail('invalid', `${who.name} has already taken a second bonus action this turn`);
    if (!who.turn.bonusUsed) fail('invalid', `${who.name} still has their bonus action`);
    scene(c, { type: 'bonus.regained', creatureId: who.id });
  },

  /* Action Surge: on its own turn, its action spent, the action comes back (once a turn, a use each time). */
  'action.surge'(c, i) {
    const who = acting(c, i.creatureId);
    const surge = who.traits?.actionSurge ?? fail('invalid', `${who.name} has no Action Surge`);
    const name = surge.name;
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (who.turn.surged) fail('invalid', `${who.name} has already taken another action this turn`);
    if (!who.turn.actionUsed) fail('invalid', `${who.name} still has their action`);
    const spent = who.usesSpent?.[surge.featureId] ?? 0;
    if (spent >= surge.uses) fail('invalid', `${who.name} has no ${name} left until a rest`);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: surge.featureId, used: spent + 1, reason: name });
    scene(c, { type: 'action.surged', creatureId: who.id, ...(surge.debt ? { source: name } : {}) });
    /* Borrowed Moment: the debt, paid at once: half speed until the end of its next turn. */
    if (surge.debt)
      gainEffect(c, who.id, {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-debt`,
        spellId: surge.featureId,
        name: `${name}: the debt`,
        caster: refOf(c, who.id),
        concentration: false,
        conditions: [],
        mods: { speedTimes: 0.5 },
        repeatSave: null,
        endsOnDamage: false,
        endsAt: null,
        tickOn: null,
        untilTurnEnd: turnMark(c),
      });
  },

  inspire(c, i) {
    /* A bonus action on its own turn in a fight; out of one, any time. */
    const seen = view(c, i.casterId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) noPending(c);
    control(c, who);
    const die = who.traits?.inspiration?.die ?? fail('invalid', `${who.name} has no Bardic Inspiration`);
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if (inspirationLeft(who) <= 0) fail('invalid', `${who.name} has no Bardic Inspiration left until a rest`);
    const t = view(c, i.targetId);
    if (t.id === who.id) fail('invalid', 'a bard inspires someone else');
    if (t.hp === 0 || t.death.dead) fail('invalid', `${t.name} is down`);
    if (t.conditions.includes('deafened')) fail('invalid', `${t.name} cannot hear ${who.name}`);
    if (t.effects.some((x) => x.mods.inspired)) fail('invalid', `${t.name} already holds an inspiration die`);
    if (!withinFt(who, t, 60)) fail('out_of_range', `${t.name} is more than 60 ft away`);
    const id = `${c.w.scene.id}/${c.w.scene.version + 1}`;
    spendInspiration(c, who, 'Bardic Inspiration');
    scene(c, { type: 'inspired', casterId: who.id, targetId: t.id, die, cost: inFight ? 'bonus' : 'none' });
    gainEffect(c, t.id, {
      id,
      spellId: 'bardic-inspiration',
      name: `Bardic Inspiration (${die})`,
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { inspired: die },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 600,
      tickOn: null,
    });
  },

  'glass.step'(c, i) {
    /* A bonus action on its own turn in a fight; out of one, any time. */
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) noPending(c);
    control(c, who);
    if (!who.traits?.mirrorsoul?.step) fail('invalid', `${who.name} cannot Glass Step`);
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    const r = reflectionOf(c.w, who) ?? fail('invalid', `${who.name}'s reflection is not on the map`);
    const here = { ...who.pos };
    scene(c, { type: 'glass.stepped', creatureId: who.id, reflectionId: r.id, cost: inFight ? 'bonus' : 'none' });
    scene(c, { type: 'teleported', creatureId: who.id, from: here, to: { ...r.pos } });
    scene(c, { type: 'teleported', creatureId: r.id, from: { ...r.pos }, to: here });
  },

  siphon(c, i) {
    /* A bonus action on its own turn in a fight; out of one, any time. */
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) noPending(c);
    control(c, who);
    const uses = who.traits?.weaver?.siphon || fail('invalid', `${who.name} cannot Siphon`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    const spent = who.usesSpent?.['weave-siphon'] ?? 0;
    if (spent >= uses) fail('invalid', `${who.name} has used Siphon: it comes back after a long rest`);
    const charge = weaveCharge(who);
    const level = Math.min(3, Math.floor(charge / 2));
    if (level < 1) fail('invalid', `${who.name}'s staff needs 2 Charge to Siphon`);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'weave-siphon', used: spent + 1, reason: 'Siphon' });
    live(c, who.id, { type: 'slot.used', targetId: who.id, level, n: -1 });
    setCharge(c, who, 0, 'Siphon');
    scene(c, { type: 'weave.siphoned', creatureId: who.id, charge, level, cost: inFight ? 'bonus' : 'none' });
    endConcentration(c, who.id, 'siphoned');
  },

  font(c, i) {
    /* A bonus action on its own turn in a fight; out of one, any time. */
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) noPending(c);
    control(c, who);
    if (!who.sorceryMax) fail('invalid', `${who.name} has no sorcery points`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if ((i.make === undefined) === (i.burn === undefined)) fail('invalid', 'make a slot or burn one, not both');
    const slots = who.spellcasting?.slots ?? [];
    const left = sorceryLeft(who);
    const cost = inFight ? 'bonus' : 'none';
    if (i.make !== undefined) {
      const price = FONT_COST[i.make] ?? fail('invalid', 'Font of Magic makes slots of 1st to 5th level');
      /* Blood Price: a Bloodbound pays what it lacks in hit points. */
      if (left + bloodPoints(who) < price)
        fail('invalid', `${who.name} has ${left + bloodPoints(who)} sorcery points to spend; a level ${i.make} slot takes ${price}`);
      payPoints(c, who, price, `a level ${i.make} slot`);
      live(c, who.id, { type: 'slot.used', targetId: who.id, level: i.make, n: -1 });
      scene(c, { type: 'font.used', creatureId: who.id, make: i.make, points: Math.max(0, left - price), cost });
      return;
    }
    const level = i.burn!;
    if (!Number.isInteger(level) || level < 1 || level > 9) fail('invalid', 'no such slot level');
    if ((slots[level] ?? 0) - (who.slotsUsed[level] ?? 0) <= 0) fail('no_slot', `${who.name} has no level ${level} slots left`);
    if (left >= who.sorceryMax!) fail('invalid', `${who.name}'s sorcery points are full`);
    const gain = Math.min(level, who.sorceryMax! - left);
    live(c, who.id, { type: 'slot.used', targetId: who.id, level });
    spendSorcery(c, who, -gain, `a level ${level} slot`);
    scene(c, { type: 'font.used', creatureId: who.id, burn: level, points: left + gain, cost });
  },

  dance(c, i) {
    /* A bonus action on its own turn, in a fight. */
    const who = acting(c, i.creatureId);
    control(c, who);
    const d = who.traits?.dances ?? fail('invalid', `${who.name} has no dances`);
    if (!DANCES.includes(i.dance)) fail('invalid', 'no such dance');
    if (d.armored) fail('invalid', `${who.name} cannot dance in medium or heavy armor`);
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    if (who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if (inspirationLeft(who) <= 0) fail('invalid', `${who.name} has no Bardic Inspiration left until a rest`);
    const name = DANCE_NAMES[i.dance];
    let partner: Creature | null = null;
    if (i.dance === 'pas-de-deux') {
      partner = view(c, i.targetId ?? fail('invalid', `${name} needs an ally`));
      if (partner.id === who.id || isHostile(who, partner) || partner.side !== who.side) fail('invalid', `${name} is danced with an ally`);
      if (!withinFt(who, partner, 30)) fail('out_of_range', `${partner.name} is more than 30 ft away`);
      if (partner.sizeFt !== who.sizeFt) fail('invalid', `${name} swaps places with a creature of the same size`);
    }
    const id = `${c.w.scene.id}/${c.w.scene.version + 1}`;
    spendInspiration(c, view(c, who.id), name);
    scene(c, { type: 'dance.started', creatureId: who.id, dance: i.dance, ...(partner ? { targetId: partner.id } : {}) });
    const fx = (mods: EffectMods, untilTurnEnd: boolean): CreatureEffect => ({
      id,
      spellId: `dance-${i.dance}`,
      name,
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods,
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 6,
      tickOn: who.id,
      ...(untilTurnEnd ? { untilTurnEnd: turnMark(c) - 1 } : { nextTurn: true }),
    });
    if (i.dance === 'ballet') balletStrikes(c, who.id);
    else if (i.dance === 'waltz') gainEffect(c, who.id, fx({ waltz: true }, false));
    else if (i.dance === 'tarantella') gainEffect(c, who.id, fx({ tumbling: true, speedBonus: 15 }, true));
    else if (partner) {
      const here = { ...who.pos };
      scene(c, { type: 'teleported', creatureId: who.id, from: here, to: { ...partner.pos } });
      scene(c, { type: 'teleported', creatureId: partner.id, from: { ...partner.pos }, to: here });
      gainEffect(c, partner.id, {
        ...fx({ partnered: who.traits?.inspiration?.die ?? 'd6' }, false),
        tickOn: null,
        nextTurn: undefined,
        endsAt: c.w.scene.clock + 60,
      });
    }
  },

  'verse.sing'(c, i) {
    /* A bonus action on its own turn in a fight; out of one, any time. */
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) noPending(c);
    control(c, who);
    const v = who.traits?.verses ?? fail('invalid', `${who.name} has no verses`);
    if (!VERSES.includes(i.verse)) fail('invalid', 'no such verse');
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if (inspirationLeft(who) <= 0) fail('invalid', `${who.name} has no Bardic Inspiration left until a rest`);
    const name = VERSE_NAMES[i.verse];
    /* The same verse again starts it afresh; past the most at once, the oldest stops. */
    endVerses(c, who.id, 'sung afresh', (z) => z.verse === i.verse);
    const singing = (c.w.scene.zones ?? []).filter((z) => z.verse && z.casterId === who.id);
    for (const z of singing.slice(0, Math.max(0, singing.length - v.max + 1))) scene(c, { type: 'zone.removed', id: z.id, reason: 'a new verse' });
    const id = `${c.w.scene.id}/${c.w.scene.version + 1}`;
    spendInspiration(c, view(c, who.id), name);
    scene(c, { type: 'verse.sung', creatureId: who.id, verse: i.verse, cost: inFight ? 'bonus' : 'none' });
    scene(c, {
      type: 'zone.added',
      zone: {
        id,
        spellId: `verse-${i.verse}`,
        name,
        casterId: who.id,
        kind: 'aura',
        at: null,
        radiusFt: v.radiusFt,
        reachFt: 0,
        save: { ability: 'cha', dc: 0 },
        damage: [],
        half: false,
        enemiesOnly: false,
        slows: false,
        struck: {},
        verse: i.verse,
        endsAt: c.w.scene.clock + 6 * VERSE_ROUNDS,
        ...(i.verse === 'resolve' ? { tempHp: Math.max(1, abilityMod(who.abilities.cha)) } : {}),
      },
    });
  },

  /* Offering of Blood: an action and a Channel Divinity use; the paladin bleeds its level, its allies within 30 ft regain as much. */
  nova(c, i) {
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) {
      noPending(c);
      control(c, who);
    }
    const nova = who.traits?.nova ?? fail('invalid', `${who.name} has no Nova`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    const spent = who.usesSpent?.['channel-divinity'] ?? 0;
    if (spent >= (who.divinityMax ?? 0)) fail('invalid', `${who.name} has no Channel Divinity left until a rest`);
    const b = board(c);
    const foes = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== who.id && isHostile(x, who) && isAlive(x) && !x.death.dead && !x.ethereal && withinFt(who, x, 10));
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Nova' });
    scene(c, { type: 'nova.burst', creatureId: who.id, foes: foes.map((x) => x.id) });
    if (!foes.length) return;
    const r = rollDice('2d8', c.rng);
    const damage: RolledDamage[] = [{ type: 'radiant', dice: '2d8', rolls: keptRolls(r), bonus: nova.bonus, raw: r.total + nova.bonus }];
    const dc = who.spellcasting?.saveDc ?? 8 + who.profBonus + abilityMod(who.abilities.cha);
    for (const x of foes) {
      const blind: CreatureEffect = {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-nova-${x.id}`,
        spellId: 'nova',
        name: 'Nova',
        caster: refOf(c, who.id),
        concentration: false,
        conditions: ['blinded'],
        mods: {},
        repeatSave: null,
        endsOnDamage: false,
        endsAt: c.w.scene.clock + 6,
        tickOn: who.id,
      };
      requestSave(c, x, 'con', dc, 'Nova', who.id, { op: 'spell', damage, half: true, effect: blind });
    }
  },

  'smite.ready'(c, i) {
    const who = view(c, i.creatureId);
    control(c, who);
    if (!who.traits?.divineSmite) fail('invalid', `${who.name} has no Divine Smite`);
    const old = who.effects.find((fx) => fx.mods.divineSmite);
    if (i.level === null) {
      const ready = old ?? fail('invalid', `${who.name} has no smite readied`);
      loseEffect(c, who.id, ready.id, 'stood down');
      return;
    }
    const level = i.level;
    if (!Number.isInteger(level) || level < 1 || level > 9) fail('invalid', 'no such slot level');
    if ((who.spellcasting?.slots[level] ?? 0) - (who.slotsUsed[level] ?? 0) <= 0) fail('no_slot', `${who.name} has no level ${level} slots left`);
    if (old) loseEffect(c, who.id, old.id, 'readied anew');
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-smite`,
      spellId: 'divine-smite',
      name: 'Divine Smite',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { divineSmite: level },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: null,
      tickOn: null,
    });
  },

  /* Stunning Strike: readied for the next melee weapon hit, which spends the ki (a miss spends nothing). */
  'stun.ready'(c, i) {
    const who = view(c, i.creatureId);
    control(c, who);
    if (!who.traits?.monk?.stun) fail('invalid', `${who.name} has no Stunning Strike`);
    const old = who.effects.find((fx) => fx.mods.stunningStrike);
    if (!i.on) {
      const ready = old ?? fail('invalid', `${who.name} has no Stunning Strike readied`);
      loseEffect(c, who.id, ready.id, 'stood down');
      return;
    }
    if (old) fail('invalid', `${who.name} already has Stunning Strike readied`);
    if (kiLeft(who) < 1) fail('no_ki', `${who.name} has no ki points left`);
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-stunready`,
      spellId: 'stunning-strike-ready',
      name: 'Stunning Strike (readied)',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { stunningStrike: true },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: null,
      tickOn: null,
    });
  },

  /* Toll: 1 ki, once a turn, free: each ringing foe within 30 ft takes 1d8 thunder a ring, then saves (Con) or is deafened and loses its reactions until the monk's next turn. */
  'bell.toll'(c, i) {
    const m = acting(c, i.creatureId);
    const monk = (m.traits?.ironBell?.resonance && m.traits.monk) || fail('invalid', `${m.name} cannot toll`);
    if (m.hp === 0 || isIncapacitated(m)) fail('incapacitated', `${m.name} cannot act`);
    if (m.turn.tolled) fail('invalid', 'Toll is once a turn');
    const hit = ringing(c, m);
    if (!hit.length) fail('invalid', 'no foe within 30 ft is ringing');
    spendKi(c, m, 1, 'Toll');
    scene(c, { type: 'bell.tolled', creatureId: m.id, targets: hit.map((h) => ({ id: h.x.id, rings: h.fx.mods.rings! })) });
    const dc = monk.dc;
    for (const { x, fx } of hit) {
      loseEffect(c, x.id, fx.id, 'the bell tolled', true);
      const n = fx.mods.rings!;
      dealDamage(c, m.id, x.id, rollDamage(c, x, [{ dice: `${n}d8`, bonus: 0, type: 'thunder' }], false), false);
      const now = creatureOf(c.w, x.id);
      if (!now || !isAlive(now) || now.death.dead || now.hp === 0) continue;
      requestSave(c, now, 'con', dc, 'Toll', m.id, {
        op: 'spell',
        damage: [],
        half: false,
        effect: {
          id: `${c.w.scene.id}/${c.w.scene.version + 1}-toll-${x.id}`,
          spellId: 'toll',
          name: 'Tolled',
          caster: refOf(c, m.id),
          concentration: false,
          conditions: ['deafened'],
          mods: { stifled: true },
          repeatSave: null,
          endsOnDamage: false,
          endsAt: c.w.scene.clock + 6,
          tickOn: m.id,
        },
      });
    }
  },

  /* Great Bell: the action and 3 ki, a short rest's uses: every foe within 20 ft takes 4d8 thunder (Con half) and, failing, is driven 10 ft and knocked prone. */
  'bell.great'(c, i) {
    const m = paladinActs(c, i.creatureId);
    const great = m.traits?.ironBell?.greatBell ?? fail('invalid', `${m.name} has no Great Bell`);
    if ((m.usesSpent?.['great-bell'] ?? 0) >= great.uses) fail('invalid', `${m.name} has rung the Great Bell: it comes back after a short rest`);
    if (kiLeft(m) < 3) fail('no_ki', `${m.name} needs 3 ki points`);
    const b = board(c);
    const foes = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== m.id && isAlive(x) && !x.death.dead && isHostile(m, x) && withinFt(m, x, 20));
    spendKi(c, m, 3, 'Great Bell');
    live(c, m.id, { type: 'uses.spent', targetId: m.id, featureId: 'great-bell', used: (m.usesSpent?.['great-bell'] ?? 0) + 1, reason: 'Great Bell' });
    scene(c, { type: 'bell.pealed', creatureId: m.id, targets: foes.map((x) => x.id), action: c.w.scene.mode === 'combat' && m.inCombat });
    const r = rollDice('4d8', c.rng);
    const damage: RolledDamage[] = [{ type: 'thunder', dice: '4d8', rolls: keptRolls(r), bonus: 0, raw: r.total }];
    for (const x of foes)
      requestSave(c, x, 'con', m.traits!.monk?.dc ?? 10, 'Great Bell', m.id, {
        op: 'spell',
        damage,
        half: true,
        effect: null,
        push: { from: m.pos, ft: 10 },
        prone: true,
      });
  },

  /* Venom Fang: readied for the next unarmed hit, which spends the ki (a miss spends nothing); once a turn. */
  'venom.ready'(c, i) {
    const who = view(c, i.creatureId);
    control(c, who);
    if (!who.traits?.serpent?.venom) fail('invalid', `${who.name} has no Venom Fang`);
    const old = who.effects.find((fx) => fx.mods.venomReady);
    if (!i.on) {
      const ready = old ?? fail('invalid', `${who.name} has no Venom Fang readied`);
      loseEffect(c, who.id, ready.id, 'stood down');
      return;
    }
    if (old) fail('invalid', `${who.name} already has Venom Fang readied`);
    if (kiLeft(who) < 1) fail('no_ki', `${who.name} has no ki points left`);
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-venomready`,
      spellId: 'venom-fang-ready',
      name: 'Venom Fang (readied)',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { venomReady: true },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: null,
      tickOn: null,
    });
  },

  /* Thousand Fangs: the action and 3 ki, a short rest's uses: an unarmed strike at every foe within reach, each hit venomed for free. */
  fangs(c, i) {
    const m = paladinActs(c, i.creatureId);
    const fangs = m.traits?.serpent?.fangs ?? fail('invalid', `${m.name} has no Thousand Fangs`);
    if ((m.usesSpent?.['thousand-fangs'] ?? 0) >= fangs.uses) fail('invalid', `${m.name} has struck with Thousand Fangs: it comes back after a short rest`);
    if (kiLeft(m) < 3) fail('no_ki', `${m.name} needs 3 ki points`);
    const unarmed = m.attacks.find((a) => a.id === 'unarmed') ?? fail('invalid', `${m.name} has no unarmed strike`);
    const reach = unarmed.reachFt ?? 5;
    const b = board(c);
    const foes = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== m.id && isAlive(x) && !x.death.dead && isHostile(m, x) && withinFt(m, x, reach));
    if (!foes.length) fail('invalid', `no foe is within ${m.name}'s reach`);
    spendKi(c, m, 3, 'Thousand Fangs');
    live(c, m.id, {
      type: 'uses.spent',
      targetId: m.id,
      featureId: 'thousand-fangs',
      used: (m.usesSpent?.['thousand-fangs'] ?? 0) + 1,
      reason: 'Thousand Fangs',
    });
    scene(c, { type: 'fangs.struck', creatureId: m.id, targets: foes.map((x) => x.id), action: c.w.scene.mode === 'combat' && m.inCombat });
    c.fangs = m.id;
    try {
      for (const f of foes) {
        const t = creatureOf(c.w, f.id);
        const me = creatureOf(c.w, m.id);
        if (!t || !isAlive(t) || t.death.dead || !me || me.hp === 0) continue;
        resolveAttack(c, m.id, f.id, 'unarmed', false);
      }
    } finally {
      delete c.fangs;
    }
  },

  /* A wizard's arcane school: what it does by choice (the rest works by itself). */
  school(c, i) {
    const seen = view(c, i.creatureId);
    const w = seen.traits?.wizard ?? fail('invalid', `${seen.name} has no arcane school to draw on`);
    const has = (k: keyof WizardSchool, name: string) => {
      if (!w[k]) fail('invalid', `${seen.name} has no ${name}`);
    };
    const pointIn = (p: unknown, from: Creature, ft: number, what: string): Cell => {
      const q = isCell(p) && onMap(c, p) ? { x: p.x, y: p.y } : fail('invalid', 'that point is off the map');
      if (!withinFt(from, { pos: q, sizeFt: from.sizeFt }, ft)) fail('out_of_range', `${what} goes no more than ${ft} ft`);
      return q;
    };
    switch (i.act) {
      /* Flicker: a bonus action, once a short rest; attacks against it have disadvantage until its next turn. */
      case 'flicker': {
        has('flicker', 'Flicker');
        const who = schoolActor(c, seen.id, 'bonus');
        spendSchool(c, who, 'flicker', 'Flicker', 'short');
        schoolUsed(c, who, 'Flicker', 'bonus');
        gainEffect(c, who.id, schoolEffect(c, who, 'flicker', 'Flicker', { blurred: true }, 'brief'));
        return;
      }
      /* Read the Foe: a bonus action, once a short rest, on a creature within 60 ft it can see. */
      case 'read': {
        has('read', 'Read the Foe');
        const t = view(c, String(i.targetId));
        if (t.id === seen.id) fail('invalid', 'read someone else');
        if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is down`);
        if (!withinFt(seen, t, 60)) fail('out_of_range', `${t.name} is more than 60 ft away`);
        if (!lineOfEffect(board(c).map, seen.pos, t.pos)) fail('invalid', `${seen.name} cannot see ${t.name}`);
        const who = schoolActor(c, seen.id, 'bonus');
        spendSchool(c, who, 'read-the-foe', 'Read the Foe', 'short');
        schoolUsed(c, who, 'Read the Foe', 'bonus', { targetId: t.id });
        gainEffect(c, t.id, schoolEffect(c, who, `read-${t.id}`, `Read by ${who.name}`, { readBy: who.id }, 'brief'));
        return;
      }
      /* Alchemic Shift: a bonus action, once a short rest; one of three changes for a minute. */
      case 'shift': {
        has('shift', 'Alchemic Shift');
        const form = SHIFT_FORMS.includes(i.form as ShiftForm) ? (i.form as ShiftForm) : fail('invalid', 'pick swim, sight or speed');
        const who = schoolActor(c, seen.id, 'bonus');
        spendSchool(c, who, 'alchemic-shift', 'Alchemic Shift', 'short');
        const [label, mods]: [string, EffectMods] =
          form === 'swim'
            ? ['gills and grip', { climbing: true, swimming: true }]
            : form === 'sight'
              ? ['eyes for the dark', { darkvisionFt: 60 }]
              : ['quick legs', { speedBonus: 10 }];
        schoolUsed(c, who, 'Alchemic Shift', 'bonus', { note: `${label}, for a minute` });
        for (const fx of who.effects) if (fx.spellId === 'school:shift') loseEffect(c, who.id, fx.id, 'shifted anew');
        gainEffect(c, who.id, schoolEffect(c, who, 'shift', `Alchemic Shift (${label})`, mods, 60));
        return;
      }
      /* Unravel: the action, once a long rest; one spell of 3rd level or lower on a creature within 30 ft ends. */
      case 'unravel': {
        has('unravel', 'Unravel');
        const t = view(c, String(i.targetId));
        if (!withinFt(seen, t, 30)) fail('out_of_range', `${t.name} is more than 30 ft away`);
        const fx = unravelPick(seen, t, i.effectId);
        const who = schoolActor(c, seen.id, 'action');
        spendSchool(c, who, 'unravel', 'Unravel', 'long');
        schoolUsed(c, who, 'Unravel', 'action', { targetId: t.id, note: `${fx.name} on ${t.name} comes apart` });
        loseEffect(c, t.id, fx.id, 'Unravel');
        return;
      }
      /* Doorstep: after a conjuration spell, a free step of up to 10 ft to a space it can see. */
      case 'doorstep': {
        has('doorstep', 'Doorstep');
        const who = schoolActor(c, seen.id, 'none');
        const step = who.effects.find((fx) => fx.mods.doorstep) ?? fail('invalid', `${who.name} has no Doorstep waiting: cast a conjuration spell first`);
        const to = pointIn(i.point, who, 10, 'Doorstep');
        const b = board(c);
        if (!fits(b.map, to, who.sizeFt)) fail('blocked', `${who.name} cannot stand there`);
        if (occupantsAt(b, to, who.sizeFt, who.id).length) fail('occupied', 'that space is taken');
        if (!lineOfEffect(b.map, who.pos, to)) fail('invalid', `${who.name} cannot see that space`);
        schoolUsed(c, who, 'Doorstep', 'none');
        scene(c, { type: 'teleported', creatureId: who.id, from: who.pos, to });
        loseEffect(c, who.id, step.id, 'stepped');
        return;
      }
      /* Compelled Step: walk a creature that failed against its enchantment up to 10 ft (it provokes no attacks). */
      case 'compel': {
        has('compel', 'Compelled Step');
        const who = schoolActor(c, seen.id, 'none');
        const t = view(c, String(i.targetId));
        const hold =
          who.effects.find((fx) => fx.mods.compel === t.id) ?? fail('invalid', `${t.name} has not failed a save against ${who.name}'s enchantment this turn`);
        const to = pointIn(i.point, t, 10, 'Compelled Step');
        const b = board(c);
        if (!fits(b.map, to, t.sizeFt)) fail('blocked', `${t.name} cannot stand there`);
        if (occupantsAt(b, to, t.sizeFt, t.id).length) fail('occupied', 'that space is taken');
        if (!lineOfEffect(b.map, t.pos, to)) fail('invalid', `${t.name} cannot walk straight there`);
        const ft = Math.round(distanceFt(t, { pos: to, sizeFt: t.sizeFt }));
        schoolUsed(c, who, 'Compelled Step', 'none', { targetId: t.id, note: `${t.name} walks where it is bid` });
        scene(c, { type: 'pushed', creatureId: t.id, from: { ...t.pos }, to, ft, stoppedBy: null });
        loseEffect(c, who.id, hold.id, 'walked');
        return;
      }
      /* Puppet's String: a bonus action, once a long rest; a creature it has charmed spends its reaction on a weapon attack it picks. */
      case 'puppet': {
        has('puppet', "Puppet's String");
        if (!c.w.scene.combat) fail('wrong_mode', 'attacks happen in combat; ask the GM to start it');
        const t = view(c, String(i.targetId));
        if (!charmedBy(t).includes(seen.id)) fail('invalid', `${t.name} is not charmed by ${seen.name}`);
        if (!withinFt(seen, t, 60)) fail('out_of_range', `${t.name} is more than 60 ft away`);
        if (c.w.scene.combat?.turns[t.id]?.reactionUsed) fail('no_action', `${t.name} has already used its reaction`);
        const victim = view(c, String(i.victimId));
        if (victim.id === t.id) fail('invalid', `${t.name} cannot strike itself`);
        const attack =
          t.attacks.find((a) => {
            try {
              attackContext(board(c), t.id, victim.id, a.id);
              return true;
            } catch {
              return false;
            }
          }) ?? fail('out_of_reach', `${t.name} has no attack that reaches ${victim.name}`);
        const who = schoolActor(c, seen.id, 'bonus');
        spendSchool(c, who, 'puppets-string', "Puppet's String", 'long');
        schoolUsed(c, who, "Puppet's String", 'bonus', { targetId: t.id, note: `${t.name} turns on ${victim.name}` });
        resolveAttack(c, t.id, victim.id, attack.id, true);
        return;
      }
      /* Decoy: a bonus action, once a short rest; an illusory self within 30 ft for a minute (AC the spell DC, 1 hit point). */
      case 'decoy': {
        has('decoy', 'Decoy');
        const who = schoolActor(c, seen.id, 'bonus');
        const at = pointIn(i.point, who, 30, 'Decoy');
        const b = board(c);
        if (!fits(b.map, at, who.sizeFt)) fail('blocked', 'that space is not open floor');
        if (occupantsAt(b, at, who.sizeFt).length) fail('occupied', 'that space is taken');
        spendSchool(c, who, 'decoy', 'Decoy', 'short');
        for (const old of who.effects.filter((fx) => fx.spellId === 'school:decoy')) loseEffect(c, who.id, old.id, 'a new decoy');
        const fx = schoolEffect(c, who, 'decoy', 'Decoy', {}, 60);
        let id = `m${c.w.scene.version + 1}`;
        while (c.w.scene.tokens[id] || c.w.characters[id]) id += 'd';
        fx.mods.summon = id;
        const monster: Monster = {
          id,
          sourceRef: null,
          name: uniqueName(c, `${who.name}'s decoy`),
          creatureType: 'object',
          sizeFt: who.sizeFt,
          ac: w.dc,
          maxHp: 1,
          speedFt: 0,
          abilities: { ...who.abilities },
          profBonus: who.profBonus,
          saveProfs: [],
          initiativeBonus: 0,
          attacksPerAction: 0,
          attacks: [],
          resist: [],
          immune: ['poison', 'psychic'],
          vulnerable: [],
          conditionImmune: [...CONDITIONS],
          spellcasting: null,
          controller: who.controller,
          hp: 1,
          tempHp: 0,
          conditions: [],
          death: freshDeath(),
          slotsUsed: freshSlots(),
          effects: [],
          concentration: null,
          summon: { casterId: who.id, effectId: fx.id, moveFt: 30 },
        };
        schoolUsed(c, who, 'Decoy', 'bonus');
        scene(c, {
          type: 'token.placed',
          token: { id, kind: 'monster', pos: at, side: who.side, hidden: false, art: c.w.scene.tokens[who.id]?.art ?? null },
          monster,
        });
        gainEffect(c, who.id, fx);
        return;
      }
      /* Bone Servant: a bonus action, once a long rest; a humanoid fallen within 30 ft rises as a skeleton for a minute, at its side. */
      case 'bone': {
        has('bone', 'Bone Servant');
        const t = view(c, String(i.targetId));
        if (t.kind !== 'monster' || isAlive(t)) fail('invalid', `${t.name} is not a fallen creature`);
        if (t.creatureType !== 'humanoid') fail('invalid', `${t.name} is not humanoid`);
        if (!withinFt(seen, t, 30)) fail('out_of_range', `${t.name} is more than 30 ft away`);
        const def = monsterDef('skeleton') ?? fail('invalid', 'no skeleton to raise');
        const who = schoolActor(c, seen.id, 'bonus');
        spendSchool(c, who, 'bone-servant', 'Bone Servant', 'long');
        const at = { ...t.pos };
        schoolUsed(c, who, 'Bone Servant', 'bonus', { targetId: t.id, note: `${t.name} rises as a skeleton` });
        removeToken(c, t.id);
        let id = `m${c.w.scene.version + 1}`;
        while (c.w.scene.tokens[id] || c.w.characters[id]) id += 'b';
        const fx = schoolEffect(c, who, 'bone', 'Bone Servant', { summon: id }, 60);
        gainEffect(c, who.id, fx);
        scene(c, {
          type: 'token.placed',
          token: { id, kind: 'monster', pos: at, side: who.side, hidden: false, art: MONSTER_ART[def.id] ?? null },
          monster: bondedMonster(c, monsterInit(def, { id, controller: who.controller }), { casterId: who.id, effectId: fx.id }),
        });
        if (c.w.scene.mode === 'combat' && view(c, who.id).inCombat) joinAfter(c, who.id, [id]);
        return;
      }
      default:
        fail('invalid', `no school act "${String(i.act).slice(0, 32)}"`);
    }
  },

  /* Inner Lantern: opened or shuttered, a bonus action in a fight. Open, it sheds its light and lures the foes in it. */
  lantern(c, i) {
    const seen = view(c, i.creatureId);
    if (!seen.traits?.lanternMoth?.lantern) fail('invalid', `${seen.name} has no Inner Lantern`);
    const lit = seen.effects.find((fx) => fx.mods.lantern);
    if (!!lit === i.open) fail('invalid', `${seen.name}'s lantern is already ${i.open ? 'open' : 'shuttered'}`);
    const who = paladinActs(c, seen.id, 'bonus');
    scene(c, { type: 'lantern.set', creatureId: who.id, open: i.open, bonus: c.w.scene.mode === 'combat' && who.inCombat });
    if (lit) loseEffect(c, who.id, lit.id, 'shuttered', true);
    else
      gainEffect(c, who.id, {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-lantern`,
        spellId: 'inner-lantern',
        name: 'Inner Lantern',
        caster: refOf(c, who.id),
        concentration: false,
        conditions: [],
        mods: { lantern: true },
        repeatSave: null,
        endsOnDamage: false,
        endsAt: null,
        tickOn: null,
      });
  },

  /* Flare: the action and 3 ki, a short rest's uses. Each foe within 30 ft that can see the monk saves (Wis) or is pulled 15 ft, blinded briefly, and drawn for a minute. */
  'lantern.flare'(c, i) {
    const m = paladinActs(c, i.creatureId);
    const flare = m.traits?.lanternMoth?.flare ?? fail('invalid', `${m.name} has no Flare`);
    if ((m.usesSpent?.flare ?? 0) >= flare.uses) fail('invalid', `${m.name} has used Flare: it comes back after a short rest`);
    if (kiLeft(m) < 3) fail('no_ki', `${m.name} needs 3 ki points`);
    const b = board(c);
    const foes = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter(
        (x): x is Creature =>
          !!x &&
          x.id !== m.id &&
          isAlive(x) &&
          !x.death.dead &&
          isHostile(m, x) &&
          withinFt(m, x, 30) &&
          !x.conditions.includes('blinded') &&
          lineOfEffect(b.map, x.pos, m.pos),
      );
    spendKi(c, m, 3, 'Flare');
    live(c, m.id, { type: 'uses.spent', targetId: m.id, featureId: 'flare', used: (m.usesSpent?.flare ?? 0) + 1, reason: 'Flare' });
    scene(c, { type: 'lantern.flared', creatureId: m.id, targets: foes.map((x) => x.id), action: c.w.scene.mode === 'combat' && m.inCombat });
    const dc = m.traits!.monk?.dc ?? 10;
    for (const x of foes) {
      const base = `${c.w.scene.id}/${c.w.scene.version + 1}`;
      requestSave(c, x, 'wis', dc, 'Flare', m.id, {
        op: 'spell',
        damage: [],
        half: false,
        effect: {
          id: `${base}-drawn-${x.id}`,
          spellId: 'flare',
          name: 'Drawn',
          caster: refOf(c, m.id),
          concentration: false,
          conditions: [],
          mods: { drawnTo: m.id },
          repeatSave: { ability: 'wis', dc },
          endsOnDamage: false,
          endsAt: c.w.scene.clock + 60,
          tickOn: x.id,
        },
        also: [
          {
            id: `${base}-dazzled-${x.id}`,
            spellId: 'flare-blind',
            name: 'Flare-blinded',
            caster: refOf(c, m.id),
            concentration: false,
            conditions: ['blinded'],
            mods: {},
            repeatSave: null,
            endsOnDamage: false,
            endsAt: c.w.scene.clock + 12,
            tickOn: m.id,
            ...(c.w.scene.combat ? { untilTurnEnd: turnMark(c), untilTurnEndOf: m.id } : {}),
          },
        ],
        push: { from: m.pos, ft: 15, pull: true },
      });
    }
  },

  /* Wholeness of Body: the action, once a long rest, for three times its monk level in hit points. */
  wholeness(c, i) {
    const who = paladinActs(c, i.creatureId);
    const mend = who.traits?.monk?.wholeness ?? fail('invalid', `${who.name} has no Wholeness of Body`);
    if ((who.usesSpent?.['wholeness-of-body'] ?? 0) >= 1) fail('invalid', `${who.name} has used Wholeness of Body: it comes back after a long rest`);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'wholeness-of-body', used: 1, reason: 'Wholeness of Body' });
    scene(c, { type: 'body.mended', creatureId: who.id, amount: mend.amount, action: c.w.scene.mode === 'combat' && who.inCombat });
    heal(c, view(c, who.id), mend.amount);
  },

  /* Stillness of Mind: the action ends charmed and frightened on itself (the effects that impose them end). */
  stillness(c, i) {
    const who = paladinActs(c, i.creatureId);
    if (!who.traits?.monk?.stillness) fail('invalid', `${who.name} has no Stillness of Mind`);
    const calm: Condition[] = ['charmed', 'frightened'];
    const ended = calm.filter((k) => who.conditions.includes(k));
    if (!ended.length) fail('invalid', `${who.name} is neither charmed nor frightened`);
    scene(c, { type: 'mind.stilled', creatureId: who.id, ended, action: c.w.scene.mode === 'combat' && who.inCombat });
    for (const fx of [...who.effects]) if (fx.conditions.some((k) => calm.includes(k))) loseEffect(c, who.id, fx.id, 'Stillness of Mind');
    const now = view(c, who.id);
    for (const k of calm) if (now.conditions.includes(k)) removeCondition(c, now, k);
  },

  'lay.hands'(c, i) {
    const who = paladinActs(c, i.creatureId);
    const hands = who.traits?.layOnHands ?? fail('invalid', `${who.name} cannot lay on hands`);
    const t = view(c, i.targetId);
    if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is dead`);
    if (t.creatureType === 'undead' || t.creatureType === 'construct') fail('invalid', `Lay on Hands does nothing for ${t.creatureType}s`);
    if (t.id !== who.id && !withinFt(who, t, 5)) fail('out_of_range', `${t.name} is out of reach: a touch takes 5 ft`);
    /* House rule: a touch a paladin level each long rest, healing up to the paladin level and twice the Wisdom modifier, or curing a poison. */
    const spent = who.usesSpent?.['lay-on-hands'] ?? 0;
    if (spent >= hands.uses) fail('invalid', `${who.name} has no Lay on Hands left until a long rest`);
    let amount = 0;
    if (i.cure) {
      if (!t.conditions.includes('poisoned')) fail('invalid', `${t.name} is not poisoned`);
    } else {
      amount = Math.min(hands.heal, t.maxHp - t.hp);
      if (amount < 1) fail('invalid', `${t.name} is not hurt`);
    }
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'lay-on-hands', used: spent + 1, reason: 'Lay on Hands' });
    scene(c, { type: 'hands.laid', creatureId: who.id, targetId: t.id, amount, cured: !!i.cure });
    if (!i.cure) {
      heal(c, t, amount);
      return;
    }
    for (const fx of t.effects) if (fx.conditions.includes('poisoned')) loseEffect(c, t.id, fx.id, 'cured by Lay on Hands');
    const now = view(c, t.id);
    if (now.conditions.includes('poisoned')) removeCondition(c, now, 'poisoned');
  },

  'divine.sense'(c, i) {
    const who = paladinActs(c, i.creatureId);
    const sense = who.traits?.divineSense ?? fail('invalid', `${who.name} has no Divine Sense`);
    const spent = who.usesSpent?.['divine-sense'] ?? 0;
    if (spent >= sense.uses) fail('invalid', `${who.name} has no Divine Sense left until a long rest`);
    const sensed = { celestial: 0, fiend: 0, undead: 0 };
    for (const x of Object.values(board(c).creatures))
      if (x.id !== who.id && isAlive(x) && !x.death.dead && x.creatureType in sensed && withinFt(who, x, 60))
        sensed[x.creatureType as keyof typeof sensed] += 1;
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'divine-sense', used: spent + 1, reason: 'Divine Sense' });
    scene(c, { type: 'divine.sensed', creatureId: who.id, sensed });
  },

  /* Preserve Life: the most hurt first, a hit point at a time, none past half its maximum; never undead or constructs. */
  'preserve.life'(c, i) {
    const who = paladinActs(c, i.creatureId);
    const pl = who.traits?.preserveLife ?? fail('invalid', `${who.name} has no Preserve Life`);
    const only = Array.isArray(i.targetIds) ? new Set(i.targetIds.map(String)) : null;
    const b = board(c);
    const hurt = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter(
        (x): x is Creature =>
          !!x &&
          (only ? only.has(x.id) : !isHostile(who, x) && x.side !== 'neutral') &&
          !x.death.dead &&
          x.creatureType !== 'undead' &&
          x.creatureType !== 'construct' &&
          x.hp < Math.floor(x.maxHp / 2) &&
          (x.id === who.id || withinFt(who, x, 30)),
      );
    if (!hurt.length) fail('invalid', 'no one within 30 ft is below half their hit points');
    const spent = divinitySpent(who);
    const got: Record<string, number> = {};
    for (let left = pl.pool; left > 0; left--) {
      const next = hurt
        .filter((x) => x.hp + (got[x.id] ?? 0) < Math.floor(x.maxHp / 2))
        .sort((a, z) => (a.hp + (got[a.id] ?? 0)) / a.maxHp - (z.hp + (got[z.id] ?? 0)) / z.maxHp)[0];
      if (!next) break;
      got[next.id] = (got[next.id] ?? 0) + 1;
    }
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Preserve Life' });
    scene(c, { type: 'divinity.channeled', creatureId: who.id, name: 'Preserve Life' });
    for (const x of hurt) if (got[x.id]) heal(c, view(c, x.id), got[x.id]!);
  },

  'sacred.weapon'(c, i) {
    const who = paladinActs(c, i.creatureId);
    const sacred = who.traits?.sacredWeapon ?? fail('invalid', `${who.name} has no Sacred Weapon`);
    const spent = divinitySpent(who);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Sacred Weapon' });
    scene(c, { type: 'divinity.channeled', creatureId: who.id, name: 'Sacred Weapon' });
    for (const fx of who.effects) if (fx.spellId === 'sacred-weapon') loseEffect(c, who.id, fx.id, 'channeled anew');
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-sacred`,
      spellId: 'sacred-weapon',
      name: 'Sacred Weapon',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { weaponToHit: sacred.bonus, glowing: true },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 60,
      tickOn: who.id,
    });
  },

  /* A bonus-action weapon effect (Parry): on its own turn, with the weapon in hand; AC until the start of its next turn. */
  'weapon.effect'(c, i) {
    const who = acting(c, i.creatureId);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if (weaponEffect(i.effect)?.throw) fail('invalid', `${weaponEffect(i.effect)!.name} is thrown at a target: make it as an attack`);
    const { fx } = effectReady(c, who, i.attackId, i.effect, 'bonus');
    scene(c, {
      type: 'weapon.effected',
      creatureId: who.id,
      effect: fx.id,
      name: fx.name,
      ...(fx.slipFt ? { slipFt: fx.slipFt } : {}),
      ...(fx.poised ? { poised: fx.poised } : {}),
      ...(fx.brace ? { brace: i.attackId } : {}),
    });
    if (fx.ac || fx.brace)
      gainEffect(c, who.id, {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-wfx-${fx.id}`,
        spellId: `wfx:${fx.id}`,
        name: fx.name,
        caster: refOf(c, who.id),
        concentration: false,
        conditions: [],
        mods: fx.ac ? { acBonus: fx.ac } : {},
        repeatSave: null,
        endsOnDamage: false,
        endsAt: c.w.scene.clock + 6,
        tickOn: who.id,
        nextTurn: true,
      });
  },

  /* Defending: on its own turn, once, some of the weapon's bonus moved to AC until the start of its next turn. */
  'defend.shift'(c, i) {
    const who = acting(c, i.creatureId);
    const d = who.traits?.defending ?? fail('invalid', `${who.name} holds no Defending weapon`);
    if (!Number.isInteger(i.amount) || i.amount < 1 || i.amount > d.bonus) fail('invalid', `move 1 to ${d.bonus} of the bonus`);
    if ((who.turn.usedOnce ?? []).includes('defending')) fail('invalid', 'once a turn');
    scene(c, { type: 'defend.shifted', creatureId: who.id, amount: i.amount });
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-defending`,
      spellId: 'defending',
      name: 'Defending',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { acBonus: i.amount, defending: i.amount },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 6,
      tickOn: who.id,
      nextTurn: true,
    });
  },

  /* Rage: a bonus action (any time out of a fight); not in heavy armor. Frenzy, if it has it and asks. */
  rage(c, i) {
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) {
      noPending(c);
      control(c, who);
    }
    const rage = who.traits?.rage ?? fail('invalid', `${who.name} cannot rage`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (rage.heavy) fail('invalid', `${who.name} cannot rage in heavy armor`);
    if (who.raging !== undefined) fail('invalid', `${who.name} is already raging`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if (i.frenzy && !who.traits?.frenzy) fail('invalid', `${who.name} cannot go into a frenzy`);
    startRage(c, who, inFight ? 'bonus' : 'none', !!i.frenzy);
    /* The turn it rages counts as fury: the rage does not die at the end of it. */
    if (inFight) feedRage(c, who.id);
  },

  'rage.end'(c, i) {
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) {
      noPending(c);
      control(c, who);
    }
    const fx = who.effects.find((x) => x.spellId === 'rage') ?? fail('invalid', `${who.name} is not raging`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    scene(c, { type: 'rage.stopped', creatureId: who.id, cost: inFight ? 'bonus' : 'none' });
    loseEffect(c, who.id, fx.id, 'calmed down');
  },

  /* Reckless Attack: before the first attack of its turn; advantage on its Strength melee attacks this turn, and against it until its next turn. */
  reckless(c, i) {
    const who = acting(c, i.creatureId);
    if (!who.traits?.reckless) fail('invalid', `${who.name} cannot attack recklessly`);
    if (who.turn.attacksMade > 0 || who.turn.actionUsed) fail('invalid', 'only before the first attack of the turn');
    if (who.reckless) fail('invalid', `${who.name} is already attacking recklessly`);
    scene(c, { type: 'reckless.struck', creatureId: who.id });
    const base = { caster: refOf(c, who.id), concentration: false, conditions: [], repeatSave: null, endsOnDamage: false, endsAt: null };
    gainEffect(c, who.id, {
      ...base,
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-reckless`,
      spellId: 'reckless-attack',
      name: 'Reckless Attack',
      mods: { reckless: true },
      tickOn: null,
      untilTurnEnd: turnMark(c) - 1,
    });
    gainEffect(c, who.id, {
      ...base,
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-exposed`,
      spellId: 'reckless-exposed',
      name: 'Reckless (exposed)',
      mods: { exposed: true },
      endsAt: c.w.scene.clock + 6,
      tickOn: who.id,
      nextTurn: true,
    });
  },

  /* Frenzy: raging in a frenzy, a melee weapon attack as a bonus action. */
  'frenzy.strike'(c, i) {
    if (!engineOn(c)) fail('engine_off', 'the rules engine is off: roll to hit and damage instead');
    const a = acting(c, i.attackerId);
    if (a.hp === 0 || isIncapacitated(a)) fail('incapacitated', `${a.name} cannot act`);
    if (!a.frenzied) fail('invalid', `${a.name} is not in a frenzy`);
    if (a.turn.bonusUsed) fail('no_action', `${a.name} has already used their bonus action`);
    const attack = a.attacks.find((x) => x.id === i.attackId) ?? fail('unknown_attack', `${a.name} has no attack "${i.attackId}"`);
    if (attack.kind !== 'melee') fail('invalid', 'a frenzied strike is a melee attack');
    view(c, i.targetId);
    if (waitForAttack(c, a, i.targetId, attack.id, 'bonus', null)) return;
    resolveAttack(c, a.id, i.targetId, attack.id, false, undefined, 'bonus');
  },

  /* Intimidating Presence: an action; a creature within 30 ft makes a Wisdom save or is frightened until the end of the barbarian's next turn. */
  intimidate(c, i) {
    const who = paladinActs(c, i.creatureId);
    const scare = who.traits?.intimidating ?? fail('invalid', `${who.name} has no Intimidating Presence`);
    const t = view(c, i.targetId);
    if (t.id === who.id) fail('invalid', 'frighten someone else');
    if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is down`);
    if (!withinFt(who, t, 30)) fail('out_of_range', `${t.name} is more than 30 ft away`);
    scene(c, { type: 'intimidated', creatureId: who.id, targetId: t.id });
    const inFight = !!c.w.scene.combat && who.inCombat;
    const effect: CreatureEffect = {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-dread-${t.id}`,
      spellId: 'intimidating-presence',
      name: 'Intimidating Presence',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: ['frightened'],
      mods: {},
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 12,
      tickOn: inFight ? who.id : null,
      nextTurn: inFight,
    };
    for (const fx of t.effects) if (fx.spellId === 'intimidating-presence' && fx.caster.id === who.id) loseEffect(c, t.id, fx.id, 'frightened anew');
    requestSave(c, t, 'wis', scare.dc, 'Intimidating Presence', who.id, { op: 'spell', damage: [], half: false, effect });
  },

  /* Ride the Lightning: raging, a bonus action flash of up to 15 ft (no opportunity attacks); foes beside the landing make a Dex save. */
  'storm.ride'(c, i) {
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) {
      noPending(c);
      control(c, who);
    }
    const ride = who.traits?.rideLightning ?? fail('invalid', `${who.name} cannot ride the lightning`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (who.raging === undefined) fail('invalid', `${who.name} rides the lightning only while raging`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    const spent = who.usesSpent?.['ride-the-lightning'] ?? 0;
    if (spent >= ride.uses) fail('invalid', `${who.name} has no rides left until a long rest`);
    const to = i.point;
    if (!to || !Number.isFinite(to.x) || !Number.isFinite(to.y)) fail('invalid', 'give a point');
    if (!withinFt(who, { pos: to, sizeFt: who.sizeFt }, 15)) fail('out_of_range', 'up to 15 ft away');
    const b = board(c);
    if (!fits(b.map, to, who.sizeFt)) fail('blocked', `${who.name} cannot stand there`);
    if (occupantsAt(b, to, who.sizeFt, who.id).length) fail('occupied', 'that space is taken');
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'ride-the-lightning', used: spent + 1, reason: 'Ride the Lightning' });
    scene(c, { type: 'storm.ridden', creatureId: who.id, cost: inFight ? 'bonus' : 'none' });
    scene(c, { type: 'teleported', creatureId: who.id, from: { ...who.pos }, to: { ...to } });
    const landed = view(c, who.id);
    const after = board(c);
    const foes = c.w.scene.tokenOrder
      .map((id) => after.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== who.id && !x.ethereal && isHostile(landed, x) && isAlive(x) && !x.death.dead && withinFt(landed, x, 5));
    if (!foes.length) return;
    const r = rollDice('1d6', c.rng);
    const damage: RolledDamage[] = [{ type: 'lightning', dice: '1d6', rolls: keptRolls(r), bonus: 0, raw: r.total }];
    for (const x of foes) requestSave(c, x, 'dex', ride.dc, 'Ride the Lightning', who.id, { op: 'spell', damage, half: true, effect: null });
  },

  /* Eye of the Storm: raging, once on each of its turns, free: a bolt on a creature within 30 ft, a Dex save for half. */
  'storm.bolt'(c, i) {
    const who = acting(c, i.creatureId);
    const eye = who.traits?.eyeOfStorm ?? fail('invalid', `${who.name} cannot call the storm`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (who.raging === undefined) fail('invalid', `${who.name} calls the storm only while raging`);
    if ((who.turn.usedOnce ?? []).includes('eye-of-the-storm')) fail('invalid', 'once a turn');
    const t = view(c, i.targetId);
    if (t.id === who.id) fail('invalid', 'call it down on someone else');
    if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is down`);
    if (!withinFt(who, t, 30)) fail('out_of_range', `${t.name} is more than 30 ft away`);
    scene(c, { type: 'storm.called', creatureId: who.id, targetId: t.id });
    if (isHostile(who, t)) feedRage(c, who.id);
    const r = rollDice('2d8', c.rng);
    requestSave(c, t, 'dex', eye.dc, 'Eye of the Storm', who.id, {
      op: 'spell',
      damage: [{ type: 'lightning', dice: '2d8', rolls: keptRolls(r), bonus: 0, raw: r.total }],
      half: true,
      effect: null,
    });
  },

  /* Earthshaker: raging, an action; every other creature within 10 ft makes a Strength save (2d8 thunder and prone, half and standing on a success); the ground breaks until its next turn. */
  'earth.shake'(c, i) {
    const who = paladinActs(c, i.creatureId);
    const quake = who.traits?.earthshaker ?? fail('invalid', `${who.name} cannot shake the earth`);
    if (who.raging === undefined) fail('invalid', `${who.name} shakes the earth only while raging`);
    const spent = who.usesSpent?.['earthshaker'] ?? 0;
    if (spent >= quake.uses) fail('invalid', `${who.name} has no Earthshaker left until a long rest`);
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'earthshaker', used: spent + 1, reason: 'Earthshaker' });
    scene(c, { type: 'earth.shaken', creatureId: who.id, cost: inFight ? 'action' : 'none' });
    scene(c, {
      type: 'zone.added',
      zone: {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-quake`,
        spellId: 'earthshaker',
        name: 'Broken ground',
        casterId: who.id,
        kind: 'growth',
        at: { ...who.pos },
        radiusFt: 10 + who.sizeFt / 2,
        reachFt: 0,
        save: { ability: 'str', dc: quake.dc },
        damage: [],
        half: false,
        enemiesOnly: false,
        slows: false,
        struck: {},
        costFt: 1,
        endsAt: c.w.scene.clock + 6,
      },
    });
    const b = board(c);
    const shaken = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== who.id && !x.ethereal && isAlive(x) && !x.death.dead && withinFt(who, x, 10));
    if (!shaken.length) return;
    if (shaken.some((x) => isHostile(who, x))) feedRage(c, who.id);
    const r = rollDice('2d8', c.rng);
    const damage: RolledDamage[] = [{ type: 'thunder', dice: '2d8', rolls: keptRolls(r), bonus: 0, raw: r.total }];
    for (const x of shaken) requestSave(c, x, 'str', quake.dc, 'Earthshaker', who.id, { op: 'spell', damage, half: true, effect: null, prone: true });
  },

  /* Riptide (Tide Domain): Channel Divinity, an action; the creatures picked within 30 ft make a Strength save: cold, and dragged 15 ft (Large or smaller), or half and stay. */
  riptide(c, i) {
    const who = paladinActs(c, i.creatureId);
    const tide = who.traits?.tide;
    const dice = tide?.riptide ?? fail('invalid', `${who.name} cannot call a riptide`);
    const ids = [...new Set((Array.isArray(i.targetIds) ? i.targetIds : []).map(String))].filter((id) => id !== who.id);
    if (!ids.length) fail('invalid', 'pick the creatures the riptide takes');
    const caught = ids.map((id) => {
      const x = view(c, id);
      if (!isAlive(x) || x.death.dead) fail('target_dead', `${x.name} is down`);
      if (!withinFt(who, x, 30)) fail('out_of_range', `${x.name} is more than 30 ft away`);
      return x;
    });
    const spent = divinitySpent(who);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Riptide' });
    scene(c, { type: 'divinity.channeled', creatureId: who.id, name: 'Riptide' });
    const r = rollDice(dice, c.rng);
    const damage: RolledDamage[] = [{ type: 'cold', dice, rolls: keptRolls(r), bonus: 0, raw: r.total }];
    for (const x of caught)
      requestSave(c, x, 'str', tide!.dc, 'Riptide', who.id, {
        op: 'spell',
        damage,
        half: true,
        effect: null,
        ...(x.sizeFt <= 10 ? { push: { from: { ...who.pos }, ft: 15, ...(i.pull ? { pull: true } : {}) } } : {}),
      });
  },

  /* Hearthfire (Hearth Domain): Channel Divinity, an action; every enemy within 15 ft makes a Dexterity save: fire, or half. */
  hearthfire(c, i) {
    const who = paladinActs(c, i.creatureId);
    const hearth = who.traits?.hearth;
    const dice = hearth?.fire ?? fail('invalid', `${who.name} cannot call up the hearthfire`);
    const b = board(c);
    const caught = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== who.id && !x.ethereal && isHostile(who, x) && isAlive(x) && !x.death.dead && withinFt(who, x, 15));
    if (!caught.length) fail('invalid', 'no enemy within 15 ft');
    const spent = divinitySpent(who);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Hearthfire' });
    scene(c, { type: 'divinity.channeled', creatureId: who.id, name: 'Hearthfire' });
    const r = rollDice(dice, c.rng);
    const damage: RolledDamage[] = [{ type: 'fire', dice, rolls: keptRolls(r), bonus: 0, raw: r.total }];
    for (const x of caught) requestSave(c, x, 'dex', hearth!.dc, 'Hearthfire', who.id, { op: 'spell', damage, half: true, effect: null });
  },

  /* Wrong Turn (Crossroads Domain): Channel Divinity, an action; every enemy within 30 ft makes a Wisdom save: psychic and half speed until the end of its next turn, or half the damage. */
  'wrong.turn'(c, i) {
    const who = paladinActs(c, i.creatureId);
    const way = who.traits?.crossroads;
    const dice = way?.turn ?? fail('invalid', `${who.name} cannot send anyone the wrong way`);
    const b = board(c);
    const caught = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== who.id && !x.ethereal && isHostile(who, x) && isAlive(x) && !x.death.dead && withinFt(who, x, 30));
    if (!caught.length) fail('invalid', 'no enemy within 30 ft');
    const spent = divinitySpent(who);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Wrong Turn' });
    scene(c, { type: 'divinity.channeled', creatureId: who.id, name: 'Wrong Turn' });
    const r = rollDice(dice, c.rng);
    const damage: RolledDamage[] = [{ type: 'psychic', dice, rolls: keptRolls(r), bonus: 0, raw: r.total }];
    for (const x of caught) {
      const fight = !!c.w.scene.combat && x.inCombat;
      const effect: CreatureEffect = {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-wrong-turn-${x.id}`,
        spellId: 'wrong-turn',
        name: 'Wrong Turn',
        caster: refOf(c, who.id),
        concentration: false,
        conditions: [],
        mods: { speedTimes: 0.5 },
        repeatSave: null,
        endsOnDamage: false,
        endsAt: fight ? null : c.w.scene.clock + 6,
        tickOn: null,
        untilTurnEnd: fight ? turnMark(c) : null,
      };
      requestSave(c, x, 'wis', way!.dc, 'Wrong Turn', who.id, { op: 'spell', damage, half: true, effect });
    }
  },

  /* Crossing (Crossroads Domain): a bonus action, once a short rest; the cleric and a willing creature within 30 ft swap places. */
  crossing(c, i) {
    const who = paladinActs(c, i.creatureId, 'bonus');
    if (!who.traits?.crossroads?.crossing) fail('invalid', `${who.name} cannot make a crossing`);
    const spent = who.usesSpent?.['crossing'] ?? 0;
    if (spent >= 1) fail('invalid', `${who.name} has used Crossing: it comes back after a short or long rest`);
    const other = view(c, i.targetId);
    if (other.id === who.id || isHostile(who, other) || other.side !== who.side) fail('invalid', 'Crossing swaps places with a willing ally');
    if (!isAlive(other) || other.death.dead) fail('target_dead', `${other.name} is down`);
    if (!withinFt(who, other, 30)) fail('out_of_range', `${other.name} is more than 30 ft away`);
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'crossing', used: spent + 1, reason: 'Crossing' });
    scene(c, { type: 'crossing.taken', creatureId: who.id, targetId: other.id, cost: inFight ? 'bonus' : 'none' });
    const here = { ...who.pos };
    scene(c, { type: 'teleported', creatureId: who.id, from: here, to: { ...other.pos } });
    scene(c, { type: 'teleported', creatureId: other.id, from: { ...other.pos }, to: here });
  },

  /* Stonefall (Circle of Stone): an action and a Wild Shape use; every enemy within 10 ft makes a Strength save: 2d8 bludgeoning and prone, or half and stays up. */
  stonefall(c, i) {
    const who = paladinActs(c, i.creatureId);
    const ci = who.traits?.circle;
    if (!ci?.stonefall) fail('invalid', `${who.name} cannot bring the stone down`);
    if (who.form) fail('invalid', `${who.name} must be in their own shape`);
    wildShapeUse(c, who, 'Stonefall');
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    scene(c, { type: 'stone.fell', creatureId: who.id, cost: inFight ? 'action' : 'none' });
    const b = board(c);
    const caught = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== who.id && !x.ethereal && isHostile(who, x) && isAlive(x) && !x.death.dead && withinFt(who, x, 10));
    if (!caught.length) return;
    const r = rollDice('2d8', c.rng);
    const damage: RolledDamage[] = [{ type: 'bludgeoning', dice: '2d8', rolls: keptRolls(r), bonus: 0, raw: r.total }];
    for (const x of caught) requestSave(c, x, 'str', ci!.dc, 'Stonefall', who.id, { op: 'spell', damage, half: true, effect: null, prone: true });
  },

  /* Aspect of the Wild (Circle of the Wild Heart): a bonus action and a Wild Shape use; the aspects held for a minute. Primal Roar: enemies within 15 ft save or are frightened. */
  aspect(c, i) {
    const who = paladinActs(c, i.creatureId, 'bonus');
    const ci = who.traits?.circle;
    const most = ci?.aspects ?? fail('invalid', `${who.name} has no Aspect of the Wild`);
    if (who.form) fail('invalid', `${who.name} must be in their own shape`);
    const picked = [...new Set(Array.isArray(i.aspects) ? i.aspects : [])];
    if (!picked.length || picked.some((a) => !(a in ASPECT_NAMES))) fail('invalid', 'pick an aspect: talons, hide or legs');
    if (picked.length > most) fail('invalid', most === 1 ? 'one aspect at a time' : `at most ${most} aspects at once`);
    wildShapeUse(c, who, 'Aspect of the Wild');
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    for (const fx of who.effects.filter((x) => x.spellId === 'aspect-of-the-wild')) loseEffect(c, who.id, fx.id, 'a new aspect', true);
    scene(c, { type: 'aspect.taken', creatureId: who.id, aspects: picked, cost: inFight ? 'bonus' : 'none' });
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-aspect`,
      spellId: 'aspect-of-the-wild',
      name: `Aspect of the Wild (${picked.map((a) => ASPECT_NAMES[a]).join(', ')})`,
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: {
        ...(picked.includes('talons') ? { talons: { toHit: ci!.hit, bonus: ci!.wis } } : {}),
        ...(picked.includes('hide') ? { acBonus: 2 } : {}),
        ...(picked.includes('legs') ? { speedBonus: 15 } : {}),
      },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 60,
      tickOn: null,
      untilTurnEnd: null,
    });
    if (!ci!.roar) return;
    const b = board(c);
    for (const id of c.w.scene.tokenOrder) {
      const x = b.creatures[id];
      if (!x || x.id === who.id || x.ethereal || !isHostile(who, x) || !isAlive(x) || x.death.dead || !withinFt(who, x, 15)) continue;
      const fight = !!c.w.scene.combat && x.inCombat;
      const effect: CreatureEffect = {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-roar-${x.id}`,
        spellId: 'primal-roar',
        name: 'Primal Roar',
        caster: refOf(c, who.id),
        concentration: false,
        conditions: ['frightened'],
        mods: {},
        repeatSave: null,
        endsOnDamage: false,
        endsAt: fight ? null : c.w.scene.clock + 6,
        tickOn: null,
        untilTurnEnd: fight ? turnMark(c) : null,
        ...(fight ? { untilTurnEndOf: who.id } : {}),
      };
      requestSave(c, x, 'wis', ci!.dc, 'Primal Roar', who.id, { op: 'spell', damage: [], half: false, effect });
    }
  },

  /* Giant Killer (Hunter): on a Large or bigger creature's turn, once it has attacked the Hunter from within 5 ft, the Hunter's reaction strikes back. */
  'giant.kill'(c, i) {
    inMode(c, 'combat');
    noPending(c);
    const who = view(c, i.creatureId);
    control(c, who);
    if (!who.traits?.hunt?.giantKiller) fail('invalid', `${who.name} has no Giant Killer`);
    if (who.hp === 0 || isIncapacitated(who) || who.death.dead) fail('incapacitated', `${who.name} cannot act`);
    if (!canReact(who)) fail('no_action', `${who.name} cannot take a reaction now`);
    const big = view(c, i.targetId);
    const cb = c.w.scene.combat!;
    if (cb.order[cb.turnIndex] !== big.id) fail('invalid', `Giant Killer answers on ${big.name}'s own turn`);
    if (big.sizeFt < 10) fail('invalid', `${big.name} is not Large or larger`);
    if (!withinFt(who, big, 5)) fail('out_of_reach', `${big.name} is not within 5 ft`);
    if (!(cb.turns[big.id]?.targets ?? []).includes(who.id)) fail('invalid', `${big.name} has not attacked ${who.name} this turn`);
    const attackId = i.attackId ?? reactionAttack(c, who.id, big.id) ?? fail('out_of_reach', `${who.name} has no melee attack that reaches ${big.name}`);
    attackContext(board(c), who.id, big.id, attackId);
    scene(c, { type: 'reaction.used', creatureId: who.id, name: 'Giant Killer', forId: null });
    resolveAttack(c, who.id, big.id, attackId, true);
  },

  /* Horde Breaker (Hunter): once a turn, after a weapon attack, one more with a weapon at a second creature within 5 ft of one it attacked. */
  'horde.break'(c, i) {
    const a = acting(c, i.creatureId);
    if (!a.traits?.hunt?.hordeBreaker) fail('invalid', `${a.name} has no Horde Breaker`);
    if (a.hp === 0 || isIncapacitated(a) || a.lethargic) fail('incapacitated', `${a.name} cannot act`);
    if ((a.turn.usedOnce ?? []).includes('horde')) fail('invalid', 'Horde Breaker is once a turn');
    const struck = a.turn.targets ?? [];
    if (!struck.length) fail('invalid', 'first attack a creature with a weapon');
    if (struck.includes(i.targetId)) fail('invalid', 'Horde Breaker attacks a second creature, not one already attacked this turn');
    const t = view(c, i.targetId);
    const b = board(c);
    if (!struck.some((id) => b.creatures[id] && withinFt(b.creatures[id]!, t, 5)))
      fail('out_of_range', `${t.name} is not within 5 ft of a creature attacked this turn`);
    const attack = a.attacks.find((x) => x.id === i.attackId) ?? fail('unknown_attack', 'no such attack');
    attackContext(b, a.id, t.id, attack.id);
    resolveAttack(c, a.id, t.id, attack.id, false, undefined, 'horde');
  },

  /* Volley (Hunter): an action; a ranged weapon attack at each creature within 10 ft of the one picked, each with its own roll. */
  'hunt.volley'(c, i) {
    if (!engineOn(c)) fail('engine_off', 'the rules engine is off: roll to hit and damage instead');
    const a = acting(c, i.creatureId);
    if (!a.traits?.hunt?.volley) fail('invalid', `${a.name} has no Volley`);
    if (a.hp === 0 || isIncapacitated(a) || a.lethargic) fail('incapacitated', `${a.name} cannot act`);
    if (a.turn.actionUsed || a.turn.attacksMade > 0) fail('no_action', `${a.name} has already used their action`);
    const attack =
      (i.attackId ? a.attacks.find((x) => x.id === i.attackId) : a.attacks.find((x) => x.kind === 'ranged')) ??
      fail('invalid', `${a.name} has no ranged weapon`);
    if (attack.kind !== 'ranged') fail('invalid', 'Volley takes a ranged weapon');
    const centre = view(c, i.targetId);
    const b = board(c);
    const targets = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== a.id && !x.ethereal && isAlive(x) && !x.death.dead && (x.id === centre.id || withinFt(centre, x, 10)))
      .filter((x) => canShoot(c, a.id, x.id, attack.id));
    if (!targets.some((x) => x.id === centre.id)) attackContext(b, a.id, centre.id, attack.id);
    if (!targets.length) fail('out_of_range', 'no one there is in range');
    scene(c, { type: 'volley.loosed', creatureId: a.id, targetIds: targets.map((x) => x.id) });
    for (const x of targets) if (canShoot(c, a.id, x.id, attack.id)) resolveAttack(c, a.id, x.id, attack.id, false, undefined, 'volley');
  },

  /* Stealth (house rule): on or off, at any time, by its controller or the GM; on only for a creature with something that stealth earns. */
  /* Protection, Guardian's Instinct: the ally it steps in for, picked at any moment of a fight. */
  'guard.set'(c, i) {
    inMode(c, 'combat');
    noPending(c);
    const who = view(c, i.creatureId);
    control(c, who);
    const name = who.traits?.guard?.name ?? fail('invalid', `${who.name} has nothing to guard an ally with`);
    if (!who.inCombat) fail('invalid', `${who.name} is not in the fight`);
    if (i.allyId === null) {
      if (!who.guarding) fail('invalid', `${who.name} is guarding no one`);
    } else {
      const ally = view(c, i.allyId);
      if (ally.id === who.id) fail('invalid', `${who.name} cannot guard itself`);
      if (isHostile(ally, who)) fail('invalid', `${ally.name} is not an ally`);
      if (ally.death.dead) fail('invalid', `${ally.name} is dead`);
    }
    scene(c, { type: 'guard.set', creatureId: who.id, allyId: i.allyId, name });
  },

  'stealth.set'(c, i) {
    noPending(c);
    const who = view(c, i.creatureId);
    control(c, who);
    const old = who.effects.find((fx) => fx.mods.stealth);
    if (!i.on) {
      const on = old ?? fail('invalid', `${who.name} is not in stealth`);
      loseEffect(c, who.id, on.id, 'stealth off');
      return;
    }
    if (old) fail('invalid', `${who.name} is already in stealth`);
    if (!usesStealth(who)) fail('invalid', `${who.name} has nothing that stealth earns`);
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-stealth`,
      spellId: 'stealth',
      name: 'Stealth',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { stealth: true },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: null,
      tickOn: null,
    });
  },

  /* Bring It Down (Wyrmstalker): readied (or stood down) for the next weapon hit; once a short rest. */
  'bring.ready'(c, i) {
    const who = view(c, i.creatureId);
    control(c, who);
    if (!who.traits?.hunt?.bringDown) fail('invalid', `${who.name} cannot bring a creature down`);
    const old = who.effects.find((fx) => fx.mods.bringDown);
    if (!i.on) {
      const ready = old ?? fail('invalid', 'nothing readied');
      loseEffect(c, who.id, ready.id, 'stood down');
      return;
    }
    if (old) fail('invalid', 'already readied');
    if ((who.usesSpent?.['bring-it-down'] ?? 0) >= 1) fail('invalid', `${who.name} has used Bring It Down: it comes back after a short or long rest`);
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-bring`,
      spellId: 'bring-it-down',
      name: 'Bring It Down',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { bringDown: true },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: null,
      tickOn: null,
    });
  },

  /* Nightshade: a bonus action (any time out of a fight) and a dose; Dreamless spends its long-rest use instead. */
  'substance.use'(c, i) {
    const who = paladinActs(c, i.creatureId, 'bonus');
    const n = who.traits?.nightshade ?? fail('invalid', `${who.name} carries no vials`);
    if (!SUBSTANCES.includes(i.substance)) fail('invalid', 'oil, blackroot, dreamless, quickwater or steelblood');
    const name = SUBSTANCE_NAMES[i.substance];
    if (i.substance === 'dreamless') {
      if (!n.lethal) fail('invalid', `${who.name} cannot brew Dreamless yet`);
      const spent = who.usesSpent?.['lethal-dose'] ?? 0;
      if (spent >= 1) fail('invalid', `${who.name} has no Dreamless left until a long rest`);
      live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'lethal-dose', used: spent + 1, reason: name });
    } else {
      const spent = who.usesSpent?.['vials-and-tinctures'] ?? 0;
      if (spent >= n.doses) fail('invalid', `${who.name} has no doses left until a short rest`);
      live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'vials-and-tinctures', used: spent + 1, reason: name });
    }
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    scene(c, { type: 'substance.used', creatureId: who.id, substance: i.substance, cost: inFight ? 'bonus' : 'none' });
    const base = {
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      repeatSave: null,
      endsOnDamage: false,
      tickOn: null,
    };
    if (i.substance === 'steelblood') {
      if (n.level > who.tempHp) live(c, who.id, { type: 'tempHp.gained', targetId: who.id, before: who.tempHp, after: n.level, source: name });
      return;
    }
    if (i.substance === 'quickwater') {
      gainEffect(c, who.id, {
        ...base,
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-quickwater`,
        spellId: 'quickwater',
        name,
        mods: { speedBonus: 15 },
        endsAt: inFight ? null : c.w.scene.clock + 6,
        untilTurnEnd: inFight ? turnMark(c) - 1 : null,
      });
      return;
    }
    /* A coating: one at a time, until the next weapon hit or a minute. */
    for (const fx of who.effects.filter((x) => x.mods.coating)) loseEffect(c, who.id, fx.id, 'another coating', true);
    gainEffect(c, who.id, {
      ...base,
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-coating`,
      spellId: 'coating',
      name: `Coated: ${name}`,
      mods: { coating: i.substance },
      endsAt: c.w.scene.clock + 60,
      untilTurnEnd: null,
    });
  },

  /* Vanishing Trick (Glimmerhand): a bonus action once a short rest; invisible until the end of its next turn (or its first attack or spell), and in stealth. */
  vanish(c, i) {
    const who = paladinActs(c, i.creatureId, 'bonus');
    if (!who.traits?.vanishing) fail('invalid', `${who.name} has no Vanishing Trick`);
    const spent = who.usesSpent?.['vanishing-trick'] ?? 0;
    if (spent >= 1) fail('invalid', `${who.name} has no Vanishing Trick left until a short rest`);
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'vanishing-trick', used: spent + 1, reason: 'Vanishing Trick' });
    scene(c, { type: 'vanished', creatureId: who.id, cost: inFight ? 'bonus' : 'none' });
    const base = { caster: refOf(c, who.id), concentration: false, repeatSave: null, endsOnDamage: false, tickOn: null };
    gainEffect(c, who.id, {
      ...base,
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-vanish`,
      spellId: 'vanishing-trick',
      name: 'Vanishing Trick',
      conditions: ['invisible'],
      mods: { untilActs: true },
      endsAt: inFight ? null : c.w.scene.clock + 12,
      untilTurnEnd: inFight ? turnMark(c) : null,
    });
    if (!who.effects.some((fx) => fx.mods.stealth))
      gainEffect(c, who.id, {
        ...base,
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-stealth`,
        spellId: 'stealth',
        name: 'Stealth',
        conditions: [],
        mods: { stealth: true },
        endsAt: null,
        untilTurnEnd: null,
      });
  },

  /* Guarded Stance (Sellsword): a fight's bonus action, a melee weapon in hand: +2 AC until the start of its next turn. */
  'guard.stance'(c, i) {
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'Guarded Stance is for a turn in combat');
    const who = acting(c, i.creatureId);
    if (!who.traits?.guardedStance) fail('invalid', `${who.name} has no Guarded Stance`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if (!who.attacks.some((a) => a.kind === 'melee' && !a.id.startsWith('unarmed'))) fail('invalid', `${who.name} holds no melee weapon`);
    if (who.effects.some((fx) => fx.spellId === 'guarded-stance')) fail('invalid', `${who.name} is already on guard`);
    scene(c, { type: 'stance.taken', creatureId: who.id, cost: 'bonus' });
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-stance`,
      spellId: 'guarded-stance',
      name: 'Guarded Stance',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { acBonus: 2 },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 6,
      tickOn: who.id,
      nextTurn: true,
    });
  },

  /* Mistwalk (Fogwalker): a bonus action and a use; gone into mist and out up to 30 ft away, provoking nothing; the next weapon attack this turn has advantage and 1d6 more. */
  mistwalk(c, i) {
    const who = paladinActs(c, i.creatureId, 'bonus');
    const uses = who.traits?.hunt?.mistwalk ?? fail('invalid', `${who.name} cannot walk the mist`);
    const spent = who.usesSpent?.['mistwalk'] ?? 0;
    if (spent >= uses) fail('invalid', `${who.name} has no Mistwalk left until a long rest`);
    const to = i.point;
    if (!to || !Number.isFinite(to.x) || !Number.isFinite(to.y)) fail('invalid', 'give a point');
    if (!withinFt(who, { pos: to, sizeFt: who.sizeFt }, 30)) fail('out_of_range', 'up to 30 ft away');
    const b = board(c);
    if (!fits(b.map, to, who.sizeFt)) fail('blocked', `${who.name} cannot stand there`);
    if (occupantsAt(b, to, who.sizeFt, who.id).length) fail('occupied', 'that space is taken');
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'mistwalk', used: spent + 1, reason: 'Mistwalk' });
    scene(c, { type: 'mist.walked', creatureId: who.id, cost: inFight ? 'bonus' : 'none' });
    scene(c, { type: 'teleported', creatureId: who.id, from: { ...who.pos }, to: { ...to } });
    for (const fx of who.effects.filter((x) => x.mods.mistwalk)) loseEffect(c, who.id, fx.id, 'walked again', true);
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-mist`,
      spellId: 'mistwalk',
      name: 'Out of the Mist',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { mistwalk: true },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: inFight ? null : c.w.scene.clock + 6,
      tickOn: null,
      untilTurnEnd: inFight ? turnMark(c) : null,
      ...(inFight ? { untilTurnEndOf: who.id } : {}),
    });
  },

  /* Call the Swarm (Circle of the Hive): a bonus action and a Wild Shape use; a swarm of bees at each point within 30 ft, for a minute. */
  'swarm.call'(c, i) {
    const who = paladinActs(c, i.creatureId, 'bonus');
    const ci = who.traits?.circle;
    const n = ci?.swarms ?? fail('invalid', `${who.name} cannot call a swarm`);
    if (who.form) fail('invalid', `${who.name} must be in their own shape`);
    if (!Array.isArray(i.points) || i.points.length !== n) fail('invalid', n === 1 ? 'place the swarm' : `place ${n} swarms`);
    for (const p of i.points) {
      if (!isCell(p) || !onMap(c, p)) fail('invalid', 'that point is off the map');
      if (!withinFt(who, { pos: p, sizeFt: 5 }, 30)) fail('out_of_range', 'a swarm appears within 30 ft');
      if (!fits(board(c).map, p, 5)) fail('blocked', 'that space is not open floor');
    }
    wildShapeUse(c, who, 'Call the Swarm');
    /* The old swarms go home. */
    for (const fx of who.effects.filter((x) => x.spellId === 'call-the-swarm')) loseEffect(c, who.id, fx.id, 'a new swarm', true);
    const ids: string[] = [];
    i.points.forEach((p, k) => {
      let id = `m${c.w.scene.version + 1}s${k}`;
      while (c.w.scene.tokens[id] || c.w.characters[id] || ids.includes(id)) id += 'x';
      ids.push(id);
    });
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    scene(c, { type: 'swarm.called', creatureId: who.id, swarms: ids, cost: inFight ? 'bonus' : 'none' });
    const hp = 5 * ci!.level;
    const sting = { dice: ci!.level >= 10 ? '2d8' : '1d8', bonus: ci!.wis, type: 'piercing' as const };
    i.points.forEach((p, k) => {
      const id = ids[k]!;
      const fx: CreatureEffect = {
        id: `${c.w.scene.id}/${id}-swarm`,
        spellId: 'call-the-swarm',
        name: 'Call the Swarm',
        caster: refOf(c, who.id),
        concentration: false,
        conditions: [],
        mods: { summon: id },
        repeatSave: null,
        endsOnDamage: false,
        endsAt: c.w.scene.clock + 60,
        tickOn: null,
        untilTurnEnd: null,
      };
      const monster: Monster = {
        id,
        sourceRef: null,
        name: uniqueName(c, 'Bee Swarm'),
        creatureType: 'beast',
        sizeFt: 5,
        ac: 12,
        maxHp: hp,
        speedFt: 0,
        abilities: { str: 3, dex: 14, con: 10, int: 1, wis: 10, cha: 2 },
        profBonus: who.profBonus,
        saveProfs: [],
        initiativeBonus: 0,
        attacksPerAction: 1,
        attacks: [{ id: 'sting', name: 'Sting', kind: 'melee', toHit: ci!.hit, reachFt: 5, damage: [sting] }],
        resist: [],
        immune: [],
        vulnerable: [],
        conditionImmune: [...CONDITIONS],
        spellcasting: null,
        controller: who.controller,
        hp,
        tempHp: 0,
        conditions: [],
        death: freshDeath(),
        slotsUsed: freshSlots(),
        effects: [],
        concentration: null,
        swarm: true,
        summon: { casterId: who.id, effectId: fx.id, moveFt: 30 },
      };
      scene(c, {
        type: 'token.placed',
        token: { id, kind: 'monster', pos: { x: p.x, y: p.y }, side: who.side, hidden: false, art: 'builtin/swarm.svg' },
        monster,
      });
      gainEffect(c, who.id, fx);
    });
  },

  /* Storm Surge (Tide Domain): an action, once a short rest; every creature within 10 ft makes a Strength save: 3d6 bludgeoning and thrown 10 ft back, or half and stays. */
  'storm.surge'(c, i) {
    const who = paladinActs(c, i.creatureId);
    if (!who.traits?.tide?.surge) fail('invalid', `${who.name} cannot call a storm surge`);
    const spent = who.usesSpent?.['storm-surge'] ?? 0;
    if (spent >= 1) fail('invalid', `${who.name} has used Storm Surge: it comes back after a short or long rest`);
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'storm-surge', used: spent + 1, reason: 'Storm Surge' });
    scene(c, { type: 'storm.surged', creatureId: who.id, cost: inFight ? 'action' : 'none' });
    const b = board(c);
    const caught = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== who.id && !x.ethereal && isAlive(x) && !x.death.dead && withinFt(who, x, 10));
    if (!caught.length) return;
    const r = rollDice('3d6', c.rng);
    const damage: RolledDamage[] = [{ type: 'bludgeoning', dice: '3d6', rolls: keptRolls(r), bonus: 0, raw: r.total }];
    for (const x of caught)
      requestSave(c, x, 'str', who.traits!.tide!.dc, 'Storm Surge', who.id, {
        op: 'spell',
        damage,
        half: true,
        effect: null,
        ...(x.sizeFt <= 10 ? { push: { from: { ...who.pos }, ft: 10 } } : {}),
      });
  },

  /* Solar Flare: raging, a bonus action once a rage; enemies within 15 ft make a Con save: 2d8 radiant and blinded until the end of their next turn, or half. */
  'sun.flare'(c, i) {
    const who = paladinActs(c, i.creatureId, 'bonus');
    const flare = who.traits?.solarFlare ?? fail('invalid', `${who.name} cannot flare`);
    if (who.raging === undefined) fail('invalid', `${who.name} flares only while raging`);
    if ((who.usesSpent?.['solar-flare'] ?? 0) > 0) fail('invalid', 'once a rage');
    const inFight = c.w.scene.mode === 'combat' && who.inCombat;
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'solar-flare', used: 1, reason: 'Solar Flare' });
    scene(c, { type: 'sun.flared', creatureId: who.id, cost: inFight ? 'bonus' : 'none' });
    const b = board(c);
    const foes = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter((x): x is Creature => !!x && x.id !== who.id && !x.ethereal && isHostile(who, x) && isAlive(x) && !x.death.dead && withinFt(who, x, 15));
    if (!foes.length) return;
    feedRage(c, who.id);
    const r = rollDice('2d8', c.rng);
    const damage: RolledDamage[] = [{ type: 'radiant', dice: '2d8', rolls: keptRolls(r), bonus: 0, raw: r.total }];
    for (const x of foes) {
      const fight = !!c.w.scene.combat && x.inCombat;
      const effect: CreatureEffect = {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-flare-${x.id}`,
        spellId: 'solar-flare',
        name: 'Solar Flare',
        caster: refOf(c, who.id),
        concentration: false,
        conditions: ['blinded'],
        mods: {},
        repeatSave: null,
        endsOnDamage: false,
        endsAt: fight ? null : c.w.scene.clock + 6,
        tickOn: null,
        untilTurnEnd: fight ? turnMark(c) : null,
      };
      requestSave(c, x, 'con', flare.dc, 'Solar Flare', who.id, { op: 'spell', damage, half: true, effect });
    }
  },

  /* A marked shaft on the string, for the next bow shot this turn: a use, once a turn; nocked again, it changes the shot. The Fated Shaft takes two. */
  'shaft.nock'(c, i) {
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'marked shafts are for a fight');
    const a = acting(c, i.creatureId);
    const fw = a.traits?.fletchwarden ?? fail('invalid', `${a.name} has no marked shafts`);
    if (a.hp === 0 || isIncapacitated(a)) fail('incapacitated', `${a.name} cannot act`);
    if (i.shot !== undefined && !SHOTS.includes(i.shot)) fail('invalid', `no shot "${String(i.shot).slice(0, 20)}"`);
    const nocked = a.turn.nocked;
    if (i.fated) {
      if (!fw.fated) fail('invalid', `${a.name} has no Fated Shaft`);
      if (nocked?.fated) fail('invalid', 'the Fated Shaft is already on the string');
      if ((a.usesSpent?.['fated-shaft'] ?? 0) >= 1) fail('invalid', `${a.name} has no Fated Shaft left until a short rest`);
      live(c, a.id, { type: 'uses.spent', targetId: a.id, featureId: 'fated-shaft', used: 1, reason: 'Fated Shaft' });
      const shots = [...new Set([...(nocked?.shots ?? []), ...(i.shot ? [i.shot] : [])])].slice(-2);
      scene(c, { type: 'shaft.nocked', creatureId: a.id, shots, fated: true, spent: true });
      return;
    }
    const shot = i.shot ?? fail('invalid', 'pick a shot');
    if (nocked?.fated) {
      const shots = nocked.shots.includes(shot) ? nocked.shots : [...nocked.shots, shot].slice(-2);
      scene(c, { type: 'shaft.nocked', creatureId: a.id, shots, fated: true, spent: false });
      return;
    }
    if (nocked) {
      scene(c, { type: 'shaft.nocked', creatureId: a.id, shots: [shot], spent: false });
      return;
    }
    if ((a.turn.usedOnce ?? []).includes('marked-shaft')) fail('invalid', 'one marked shaft a turn');
    const spent = a.usesSpent?.['marked-shafts'] ?? 0;
    if (spent >= fw.uses) fail('invalid', `${a.name} has no marked shafts left until a short rest`);
    live(c, a.id, { type: 'uses.spent', targetId: a.id, featureId: 'marked-shafts', used: spent + 1, reason: 'Marked Shafts' });
    scene(c, { type: 'shaft.nocked', creatureId: a.id, shots: [shot], spent: true });
  },

  /* Storm of Shafts: the action; one attack roll against every foe within 30 ft of the target (or those picked), with no marked shot. */
  'shaft.storm'(c, i) {
    if (!engineOn(c)) fail('engine_off', 'the rules engine is off: roll to hit and damage instead');
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'attacks happen in combat; ask the GM to start it');
    const a = acting(c, i.creatureId);
    if (!a.traits?.fletchwarden?.storm) fail('invalid', `${a.name} has no Storm of Shafts`);
    if (a.hp === 0 || isIncapacitated(a) || a.lethargic) fail('incapacitated', `${a.name} cannot act`);
    if (a.turn.actionUsed) fail('no_action', `${a.name} has already used their action`);
    const attack =
      (i.attackId ? a.attacks.find((x) => x.id === i.attackId) : a.attacks.find((x) => shaftWeapon(x))) ??
      fail('invalid', `${a.name} has no bow to loose a storm with`);
    if (!shaftWeapon(attack)) fail('invalid', 'Storm of Shafts is loosed from a bow');
    const centre = view(c, i.targetId);
    const b = board(c);
    const near = (x: Creature) => x.id === centre.id || Math.hypot(x.pos.x - centre.pos.x, x.pos.y - centre.pos.y) <= 30 + x.sizeFt / 2;
    const picked = i.targetIds
      ? [...new Set(i.targetIds)].map((id) => {
          const x = view(c, id);
          if (!near(x)) fail('out_of_range', `${x.name} is not within 30 ft of ${centre.name}`);
          return x;
        })
      : c.w.scene.tokenOrder
          .map((id) => b.creatures[id])
          .filter((x): x is Creature => !!x && x.id !== a.id && !x.ethereal && isHostile(a, x) && isAlive(x) && !x.death.dead && near(x));
    const targets = picked.filter((x) => canShoot(c, a.id, x.id, attack.id));
    if (!targets.length) fail('out_of_range', `no one within 30 ft of ${centre.name} is in range`);
    scene(c, { type: 'volley.loosed', creatureId: a.id, targetIds: targets.map((x) => x.id) });
    const n = d20(c, a, 'normal').natural;
    for (const x of targets) {
      if (!canShoot(c, a.id, x.id, attack.id)) continue;
      const { carry } = attackToHit(c, a.id, x.id, attack.id, false, undefined, 'volley', null, undefined, n);
      if (carry) attackDamage(c, carry);
    }
  },

  /* Waymarks: a bonus action links the waymarks nearest two points, within 30 ft of each other, as a tripwire or (from a staked creature's) a tether. */
  'waymark.link'(c, i) {
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'waymarks are linked in a fight');
    const a = acting(c, i.creatureId);
    const fw = a.traits?.fletchwarden;
    if (!fw?.waymarks) fail('invalid', `${a.name} cannot link waymarks`);
    if (a.hp === 0 || isIncapacitated(a)) fail('incapacitated', `${a.name} cannot act`);
    if (a.turn.bonusUsed) fail('no_action', `${a.name} has already used their bonus action`);
    if (i.as !== 'tripwire' && i.as !== 'tether') fail('invalid', 'a link is a tripwire or a tether');
    const marks = (c.w.scene.zones ?? []).filter((z) => z.shaft?.kind === 'waymark' && z.casterId === a.id && z.at);
    const nearest = (p: Cell, not?: SpellZone) => {
      if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') fail('invalid', 'pick two waymarks');
      const z = marks.filter((m) => m !== not).sort((u, v) => Math.hypot(u.at!.x - p.x, u.at!.y - p.y) - Math.hypot(v.at!.x - p.x, v.at!.y - p.y))[0];
      if (!z || Math.hypot(z.at!.x - p.x, z.at!.y - p.y) > 7.5) fail('invalid', 'no waymark of yours there');
      return z!;
    };
    const from = nearest(i.from);
    const to = nearest(i.to, from);
    const dc = fw!.dc;
    const endsAt = Math.min(from.endsAt ?? c.w.scene.clock + 60, to.endsAt ?? c.w.scene.clock + 60);
    if (Math.hypot(from.at!.x - to.at!.x, from.at!.y - to.at!.y) > 30) fail('out_of_range', 'the waymarks are more than 30 ft apart');
    if (i.as === 'tripwire') {
      scene(c, { type: 'waymark.linked', creatureId: a.id, as: 'tripwire', zoneId: `${c.w.scene.id}/${c.w.scene.version + 2}-tripwire` });
      shaftZone(c, a.id, 'Tripwire', from.at!, 0, dc, { kind: 'tripwire', to: { ...to.at! } }, { endsAt });
      return;
    }
    /* A tether: from the waymark whose stake pins a creature, to the other, which holds it within 15 ft. */
    const pinnedBy = (z: SpellZone) => {
      const x = z.shaft?.pinnedId ? creatureOf(c.w, z.shaft.pinnedId) : null;
      return x && x.pinned && isAlive(x) && !x.death.dead ? x : null;
    };
    const [stake, anchor] = pinnedBy(from)
      ? [from, to]
      : pinnedBy(to)
        ? [to, from]
        : fail('invalid', 'a tether needs a waymark whose stake still pins a creature');
    const held = pinnedBy(stake)!;
    for (const z of c.w.scene.zones ?? [])
      if (z.shaft?.kind === 'tether' && z.shaft.creatureId === held.id) scene(c, { type: 'zone.removed', id: z.id, reason: 'tethered anew' });
    scene(c, { type: 'waymark.linked', creatureId: a.id, as: 'tether', zoneId: `${c.w.scene.id}/${c.w.scene.version + 2}-tether` });
    shaftZone(c, a.id, 'Tether', anchor.at!, 15, dc, { kind: 'tether', to: { ...stake.at! }, creatureId: held.id }, { endsAt });
  },

  /* A staked creature pulls free: its action and a Strength check against the stake's DC. */
  'pin.pull'(c, i) {
    const fight = c.w.scene.mode === 'combat';
    const who = fight ? acting(c, i.creatureId) : view(c, i.creatureId);
    if (!fight) control(c, who);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (fight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    const stakes = who.effects.filter((fx) => fx.mods.pinned);
    if (!stakes.length) fail('invalid', `${who.name} is not staked`);
    const dc = Math.max(...stakes.map((fx) => fx.mods.pinned!));
    const { bonus } = checkBonus(c, who, 'ability', 'str');
    const total = d20(c, who, 'normal').natural + bonus;
    const success = total >= dc;
    scene(c, { type: 'pin.pulled', creatureId: who.id, total, dc, success });
    if (success) for (const fx of stakes) loseEffect(c, who.id, fx.id, 'pulled free');
  },

  /* Kindle a sigil: a bonus action in a fight. Past its slots the oldest lit one goes dark, in a burst. */
  'sigil.kindle'(c, i) {
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) {
      noPending(c);
      control(c, who);
    }
    const k = who.traits?.sigilKnight ?? fail('invalid', `${who.name} has no sigils`);
    if (!SIGILS.includes(i.sigil)) fail('invalid', 'the sigils are ember, rime, storm and quake');
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    const lit = who.effects.filter((fx) => fx.mods.sigil);
    if (lit.some((fx) => fx.mods.sigil === i.sigil)) fail('invalid', `the ${SIGIL_NAME[i.sigil]} sigil is already lit`);
    scene(c, { type: 'sigil.kindled', creatureId: who.id, sigil: i.sigil, cost: inFight ? 'bonus' : 'none' });
    for (const fx of lit.slice(0, Math.max(0, lit.length - k.slots + 1))) {
      loseEffect(c, who.id, fx.id, 'went dark', true);
      releaseSigil(c, view(c, who.id), fx.mods.sigil!);
    }
    gainEffect(c, who.id, sigilEffect(c, view(c, who.id), i.sigil));
  },

  /* Shield Bash: a bonus action in a fight; a foe within 5 ft makes a Strength save or is driven 10 ft back and knocked prone. */
  'shield.bash'(c, i) {
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'a shield bash is for a fight');
    const who = paladinActs(c, i.creatureId, 'bonus');
    const bash = who.traits?.defender?.bash ?? fail('invalid', `${who.name} has no Shield Bash`);
    const t = view(c, i.targetId);
    if (t.id === who.id) fail('invalid', `${who.name} cannot bash themselves`);
    if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is dead`);
    if (!isHostile(who, t)) fail('invalid', `${t.name} is not a foe`);
    if (!withinFt(who, t, 5)) fail('out_of_reach', `${t.name} must be within 5 ft of ${who.name}`);
    const holder = standingFor(board(c), who, t.id);
    if (holder) fail('invalid', `${holder.name} makes a last stand: ${who.name} can strike no one else`);
    scene(c, { type: 'bash.struck', creatureId: who.id, targetId: t.id });
    requestSave(c, t, 'str', bash.dc, 'Shield Bash', who.id, {
      op: 'spell',
      damage: [],
      half: false,
      effect: null,
      push: { from: { ...who.pos }, ft: 10 },
      prone: true,
    });
  },

  /* Binding Chain: a bonus action and a Channel Divinity use; a Strength save or dragged 15 ft closer and restrained until the end of its next turn. */
  'chain.bind'(c, i) {
    const who = paladinActs(c, i.creatureId, 'bonus');
    if (!who.traits?.bindingChain) fail('invalid', `${who.name} has no Binding Chain`);
    const t = view(c, i.targetId);
    if (t.id === who.id) fail('invalid', 'the chain is cast at someone else');
    if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is down`);
    if (!withinFt(who, t, 30)) fail('out_of_range', `${t.name} is more than 30 ft away`);
    const spent = divinitySpent(who);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Binding Chain' });
    scene(c, { type: 'chain.bound', creatureId: who.id, targetId: t.id });
    const inFight = !!c.w.scene.combat && t.inCombat;
    const effect: CreatureEffect = {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-chain`,
      spellId: 'binding-chain',
      name: 'Binding Chain',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: ['restrained'],
      mods: {},
      repeatSave: null,
      endsOnDamage: false,
      endsAt: inFight ? null : c.w.scene.clock + 6,
      tickOn: null,
      untilTurnEnd: inFight ? turnMark(c) : null,
    };
    const dc = who.spellcasting?.saveDc ?? 8 + who.profBonus + abilityMod(who.abilities.cha);
    requestSave(c, t, 'str', dc, 'Binding Chain', who.id, { op: 'spell', damage: [], half: false, effect, push: { from: { ...who.pos }, ft: 15, pull: true } });
  },

  /* Forsworn Strength: an action and a Channel Divinity use; 1d8 more necrotic on weapon hits for a minute, and temporary hit points. */
  'forsworn.strength'(c, i) {
    const who = paladinActs(c, i.creatureId);
    const strength = who.traits?.forswornStrength ?? fail('invalid', `${who.name} has no Forsworn Strength`);
    const spent = divinitySpent(who);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Forsworn Strength' });
    scene(c, { type: 'divinity.channeled', creatureId: who.id, name: 'Forsworn Strength' });
    for (const fx of who.effects) if (fx.spellId === 'forsworn-strength') loseEffect(c, who.id, fx.id, 'channeled anew');
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-forsworn`,
      spellId: 'forsworn-strength',
      name: 'Forsworn Strength',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { hitDice: { dice: '1d8', type: 'necrotic' } },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 60,
      tickOn: who.id,
    });
    if (strength.tempHp > who.tempHp)
      live(c, who.id, { type: 'tempHp.gained', targetId: who.id, before: who.tempHp, after: strength.tempHp, source: 'Forsworn Strength' });
  },

  'turn.unholy'(c, i) {
    const who = paladinActs(c, i.creatureId);
    const turning = who.traits?.turning ?? fail('invalid', `${who.name} cannot turn the unholy`);
    const spent = divinitySpent(who);
    const b = board(c);
    const targets = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter(
        (x): x is Creature =>
          !!x && x.id !== who.id && isHostile(x, who) && isAlive(x) && !x.death.dead && turning.types.includes(x.creatureType) && withinFt(who, x, 30),
      );
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: turning.name });
    scene(c, { type: 'unholy.turned', creatureId: who.id, name: turning.name, targets: targets.map((x) => x.id) });
    const dc = who.spellcasting?.saveDc ?? 8 + who.profBonus + abilityMod(who.abilities.cha);
    for (const x of targets) {
      const cr = x.kind === 'monster' ? crValue(monsterDef(c.w.scene.monsters[x.id]?.sourceRef ?? '')?.cr) : null;
      const destroy = turning.destroyCr !== null && x.creatureType === 'undead' && cr !== null && cr <= turning.destroyCr;
      const effect: CreatureEffect = {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-turned-${x.id}`,
        spellId: 'turned',
        name: 'Turned',
        caster: refOf(c, who.id),
        concentration: false,
        conditions: ['frightened'],
        mods: { stifled: true },
        repeatSave: null,
        endsOnDamage: true,
        endsAt: c.w.scene.clock + 60,
        tickOn: who.id,
      };
      requestSave(c, x, 'wis', dc, turning.name, who.id, { op: 'turn', effect, destroy });
    }
  },

  'offering.give'(c, i) {
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) {
      noPending(c);
      control(c, who);
    }
    const gift = who.traits?.offering ?? fail('invalid', `${who.name} has no Offering of Blood`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    const spent = who.usesSpent?.['channel-divinity'] ?? 0;
    if (spent >= (who.divinityMax ?? 0)) fail('invalid', `${who.name} has no Channel Divinity left until a rest`);
    const amount = Math.min(gift.amount, who.hp + who.tempHp - 1);
    if (amount < 1) fail('invalid', `${who.name} has no blood left to offer`);
    const b = board(c);
    const healed = c.w.scene.tokenOrder
      .map((id) => b.creatures[id])
      .filter(
        (x): x is Creature =>
          !!x && x.id !== who.id && !isHostile(x, who) && isAlive(x) && !x.death.dead && withinFt(x, who, 30) && !x.summon && !x.bond?.familiar,
      )
      .map((x) => x.id);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Offering of Blood' });
    scene(c, { type: 'offering.given', creatureId: who.id, amount, healed });
    dealDamage(c, who.id, who.id, [{ type: 'piercing', dice: '0', rolls: [], bonus: amount, raw: amount, applied: amount, modifier: 'none' }], false);
    for (const id of healed) {
      const x = creatureOf(c.w, id);
      if (x && isAlive(x) && !x.death.dead && x.hp < x.maxHp) heal(c, x, amount);
    }
  },

  'shadows.merge'(c, i) {
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) {
      noPending(c);
      control(c, who);
    }
    if (!who.traits?.shadowMerge) fail('invalid', `${who.name} cannot become one with the shadows`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    const b = board(c);
    const base = { bright: 2, dim: 1, dark: 0 }[c.w.scene.light ?? 'bright'];
    const lit = Math.max(base, lightCells(b)[who.pos.y * b.map.width + who.pos.x] ?? 0);
    if (lit >= 2) fail('invalid', `${who.name} stands in bright light: only dim light or darkness hides them`);
    if (who.effects.some((fx) => fx.spellId === 'one-with-shadows')) fail('invalid', `${who.name} is already hidden in the shadows`);
    scene(c, { type: 'shadows.merged', creatureId: who.id, cost: inFight ? 'action' : 'none' });
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}`,
      spellId: 'one-with-shadows',
      name: 'One with Shadows',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: ['invisible'],
      mods: { untilActs: true, untilMoves: true },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: null,
      tickOn: null,
      untilTurnEnd: null,
    });
  },

  /* Hide in Plain Sight: a minute's camouflage, so never in a fight; it holds until the ranger moves of its own accord. */
  camouflage(c, i) {
    const who = view(c, i.creatureId);
    noPending(c);
    control(c, who);
    if (!who.traits?.camouflage) fail('invalid', `${who.name} has no Hide in Plain Sight`);
    const on = who.effects.find((fx) => fx.mods.stealthBonus && fx.spellId === 'hide-in-plain-sight');
    if (on) {
      loseEffect(c, who.id, on.id, 'stood down');
      return;
    }
    if (c.w.scene.mode === 'combat' && who.inCombat) fail('wrong_mode', 'camouflage takes a minute: not in the middle of a fight');
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    gainEffect(c, who.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-camo`,
      spellId: 'hide-in-plain-sight',
      name: 'Camouflaged',
      caster: refOf(c, who.id),
      concentration: false,
      conditions: [],
      mods: { untilMoves: true, stealthBonus: 10 },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: null,
      tickOn: null,
      untilTurnEnd: null,
    });
  },

  'mask.don'(c, i) {
    /* An action on its own turn in a fight; out of one, any time. */
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) noPending(c);
    control(c, who);
    const masks = who.traits?.masks ?? fail('invalid', `${who.name} has no masks`);
    if (!MASKS.includes(i.mask)) fail('invalid', 'no such mask');
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    if (inspirationLeft(who) <= 0) fail('invalid', `${who.name} has no Bardic Inspiration left until a rest`);
    if (who.concentration) endConcentration(c, who.id, 'a new mask');
    const name = MASK_NAMES[i.mask];
    const id = `${c.w.scene.id}/${c.w.scene.version + 1}`;
    spendInspiration(c, view(c, who.id), name);
    scene(c, { type: 'mask.donned', creatureId: who.id, mask: i.mask, cost: inFight ? 'action' : 'none' });
    live(c, who.id, {
      type: 'concentration.started',
      targetId: who.id,
      concentration: { effectId: id, spellId: `mask-${i.mask}`, name, targets: [], endsAt: c.w.scene.clock + 60 },
    });
    const dc = (who.spellcasting?.saveDc ?? 8 + who.profBonus + abilityMod(who.abilities.cha)) + masks.dcBonus;
    const zone: SpellZone = {
      id,
      spellId: `mask-${i.mask}`,
      name,
      casterId: who.id,
      kind: 'aura',
      at: null,
      radiusFt: MASK_FT,
      reachFt: 0,
      save: { ability: 'wis', dc },
      damage: [],
      half: false,
      enemiesOnly: i.mask !== 'myrmidon',
      slows: false,
      struck: {},
      mask: i.mask,
      ...(i.mask === 'myrmidon'
        ? { rally: masks.rally }
        : { fails: i.mask === 'devil' ? ['frightened' as const] : ['prone' as const, 'incapacitated' as const] }),
    };
    scene(c, { type: 'zone.added', zone });
    /* Those already in the aura meet it now. */
    const placed = (c.w.scene.zones ?? []).find((z) => z.id === id)!;
    for (const x of c.w.scene.tokenOrder) {
      const cr = creatureOf(c.w, x);
      if (cr && inZone(c, placed, cr)) zoneTouch(c, placed, x);
    }
  },

  'second.wind'(c, i) {
    /* A bonus action on its own turn in a fight; out of one, any time. */
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    control(c, who);
    const wind = who.traits?.secondWind ?? fail('invalid', `${who.name} has no Second Wind`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    const spent = who.usesSpent?.['second-wind'] ?? 0;
    if (spent >= wind.uses) fail('invalid', `${who.name} has no Second Wind left until a rest`);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'second-wind', used: spent + 1, reason: 'Second Wind' });
    scene(c, { type: 'wind.caught', creatureId: who.id, cost: inFight ? 'bonus' : 'none' });
    const r = rollDice('1d10', c.rng);
    heal(c, view(c, who.id), r.total + wind.level, { dice: '1d10', rolls: keptRolls(r), bonus: wind.level });
  },

  'primeval.awareness'(c, i) {
    /* The action on its own turn in a fight; out of one, any time. */
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    control(c, who);
    if (!who.traits?.primevalAwareness) fail('invalid', `${who.name} has no Primeval Awareness`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    const slots = who.spellcasting?.slots ?? [];
    const free = (k: number) => k > 0 && (slots[k] ?? 0) - (who.slotsUsed[k] ?? 0) > 0;
    const level = i.level === undefined ? slots.findIndex((_, k) => free(k)) : i.level;
    if (!Number.isInteger(level) || level < 1 || level > 9)
      fail(i.level === undefined ? 'no_slot' : 'invalid', i.level === undefined ? `${who.name} has no spell slot left` : 'level is 1 to 9');
    if (!free(level)) fail('no_slot', `${who.name} has no level ${level} slot left`);
    live(c, who.id, { type: 'slot.used', targetId: who.id, level });
    /* The whole map lies well inside the mile it reaches: every living creature of those kinds on it, seen or not. */
    const types = new Set<string>();
    for (const x of Object.values(board(c).creatures)) {
      const kind = String(x.creatureType ?? '').split(' ')[0]!;
      if (x.id !== who.id && isAlive(x) && PRIMEVAL_TYPES.includes(kind)) types.add(kind);
    }
    scene(c, { type: 'awareness.sensed', creatureId: who.id, level, types: PRIMEVAL_TYPES.filter((k) => types.has(k)), cost: inFight ? 'action' : 'none' });
  },

  'wild.shape'(c, i) {
    /* Into a beast: the action on its own turn in a fight. Back again: a bonus action. Out of a fight, any time. */
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    control(c, who);
    const ws = who.traits?.wildShape ?? fail('invalid', `${who.name} has no Wild Shape`);
    if (who.hp === 0 || isIncapacitated(who)) fail('incapacitated', `${who.name} cannot act`);
    if (i.monsterId === null) {
      if (!who.form) fail('invalid', `${who.name} is already in their own shape`);
      if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
      return leaveShape(c, who.id, null, inFight ? 'bonus' : 'none');
    }
    if (who.form) fail('invalid', `${who.name} is a ${who.form.name.toLowerCase()} already: change back first`);
    if (inFight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    const def = typeof i.monsterId === 'string' ? wildShapeBeasts(ws).find((m) => m.id === i.monsterId) : undefined;
    if (!def) return fail('invalid', `${who.name} cannot take that shape yet`);
    const spent = who.usesSpent?.['wild-shape'] ?? 0;
    if (spent >= ws.uses) fail('invalid', `${who.name} has no Wild Shape left until a rest`);
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'wild-shape', used: spent + 1, reason: 'Wild Shape' });
    live(c, who.id, {
      type: 'form.taken',
      targetId: who.id,
      form: { monsterId: def.id, name: def.name, hp: def.hp, maxHp: def.hp, endsAt: c.w.scene.clock + ws.hours * 3600 },
    });
    scene(c, { type: 'shape.changed', creatureId: who.id, into: def.name, cost: inFight ? 'action' : 'none' });
  },

  help(c, i) {
    const fight = c.w.scene.mode === 'combat';
    const who = fight ? acting(c, i.creatureId) : view(c, i.creatureId);
    if (!fight) control(c, who);
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    if (fight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    if (who.singer) fail('invalid', `${who.name} only moves and sings`);
    const t = view(c, i.targetId);
    if (t.id === who.id) fail('invalid', `${who.name} cannot help themselves`);
    if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is dead`);
    const kind = isHostile(who, t) ? 'attack' : 'check';
    if (kind === 'attack') {
      if (!fight) fail('wrong_mode', 'helping an attack is for a fight');
      if (!withinFt(who, t, 5)) fail('out_of_reach', `${t.name} must be within 5 ft of ${who.name}`);
    }
    /* One help at a time: a new one replaces what this creature gave before. */
    for (const h of c.w.scene.helps ?? []) if (h.helperId === who.id) scene(c, { type: 'help.ended', helpId: h.id, reason: 'replaced' });
    scene(c, { type: 'help.given', help: { id: `h${c.w.scene.version + 1}`, helperId: who.id, kind, targetId: t.id }, action: fight });
  },

  attack(c, i) {
    if (!engineOn(c)) fail('engine_off', 'the rules engine is off: roll to hit and damage instead');
    const mode = i.mode === undefined ? null : isRollMode(i.mode) ? i.mode : fail('invalid', 'mode is normal, advantage, disadvantage or double either');
    if (mode) gmOnly(c);
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'attacks happen in combat; ask the GM to start it');
    const a = acting(c, i.attackerId);
    if (a.hp === 0 || isIncapacitated(a) || a.lethargic) fail('incapacitated', `${a.name} cannot act`);
    if (a.talents) joltStops(a, a.turn.movementUsedFt > 0);
    if (a.bond?.familiar) fail('invalid', `${a.name} is a familiar and cannot attack`);
    /* Last Stand: a Defender holding the line near the attacker draws every attack. */
    const holder = standingFor(board(c), a, i.targetId);
    if (holder) fail('invalid', `${holder.name} makes a last stand: ${a.name} can attack no one else`);
    /* Sanctuary: a Wisdom save to bring itself to attack a warded creature; a failure spends nothing, but that one is off limits this turn. */
    if (balks(c, a, [i.targetId])) return;
    const spent = (a.turn.attacksMade === 0 && a.turn.actionUsed) || a.turn.attacksMade >= a.attacksPerAction;
    /* Haste's extra action: one weapon attack, once the creature's own action is spent. */
    if (i.followThrough) return followThrough(c, a, i.targetId, i.attackId, spent);
    if (i.offHand) {
      /* Two-weapon fighting: the other hand's light weapon, a bonus action after the Attack action. */
      const off = a.traits?.offHand ?? fail('invalid', `${a.name} holds no light weapon in each hand`);
      if (a.turn.attacksMade === 0) fail('invalid', `${a.name} strikes with the off hand only after attacking with the Attack action`);
      if (a.turn.bonusUsed) fail('no_action', `${a.name} has already used their bonus action`);
      const attack = a.attacks.find((x) => x.id === off.attackId) ?? fail('unknown_attack', `${a.name} has no attack "${off.attackId}"`);
      const cut = off.fullDamage || !attack.ability ? 0 : Math.max(0, abilityMod(a.abilities[attack.ability]));
      /* The talents ruleset: the second weapon's own die, unless Master Stance grows it too. */
      const plain = attack.talent?.own && !a.talents?.taken.includes('grip/master-stance') ? attack.talent.own : null;
      const weak = { ...attack, damage: attack.damage.map((d, k) => (k === 0 ? { ...d, ...(plain ? { dice: plain } : {}), bonus: d.bonus - cut } : d)) };
      view(c, i.targetId);
      if (waitForAttack(c, a, i.targetId, weak, 'offHand', mode)) return;
      resolveAttack(c, a.id, i.targetId, weak, false, undefined, 'offHand', mode);
      return;
    }
    if (i.nock) {
      /* Nock and Loose: one more bow shot, a bonus action after the Attack action, without the ability modifier on its damage. */
      if (!a.traits?.fletchwarden?.nockAndLoose) fail('invalid', `${a.name} cannot nock and loose`);
      if (a.turn.attacksMade === 0) fail('invalid', `${a.name} nocks and looses only after attacking with the Attack action`);
      if (a.turn.bonusUsed) fail('no_action', `${a.name} has already used their bonus action`);
      const attack = a.attacks.find((x) => x.id === i.attackId) ?? fail('unknown_attack', `${a.name} has no attack "${i.attackId}"`);
      if (!bowShot(attack)) fail('invalid', 'Nock and Loose is a bow shot');
      const cut = attack.ability === undefined ? Math.max(0, abilityMod(a.abilities.dex)) : Math.max(0, abilityMod(a.abilities[attack.ability]));
      const quick = { ...attack, damage: attack.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus - cut } : d)) };
      view(c, i.targetId);
      if (waitForAttack(c, a, i.targetId, quick, 'nock', mode)) return;
      resolveAttack(c, a.id, i.targetId, quick, false, undefined, 'nock', mode);
      return;
    }
    if (i.martial || i.flurry) {
      /* Martial Arts and Flurry of Blows: unarmed strikes, a bonus action after the Attack action. */
      const monk = a.traits?.monk ?? fail('invalid', `${a.name} knows no martial arts`);
      const strike = a.attacks.find((x) => x.id === 'unarmed') ?? fail('unknown_attack', `${a.name} has no unarmed strike`);
      const going = i.flurry && (a.turn.flurry ?? 0) > 0;
      if (!going) {
        if (i.martial ? !monk.martialArts : !monk.ki) fail('invalid', `${a.name} cannot ${i.martial ? 'strike with Martial Arts' : 'use Flurry of Blows'}`);
        if (a.turn.attacksMade === 0) fail('invalid', `${a.name} strikes as a bonus action only after attacking with the Attack action`);
        if (a.turn.bonusUsed) fail('no_action', `${a.name} has already used their bonus action`);
      }
      view(c, i.targetId);
      attackContext(board(c), a.id, i.targetId, strike.id);
      if (i.flurry && !going) {
        spendKi(c, a, 1, 'Flurry of Blows');
        scene(c, { type: 'flurry.begun', creatureId: a.id });
      }
      if (i.flurry && i.technique !== undefined) {
        if (!monk.openHand) fail('invalid', `${a.name} knows no Open Hand Technique`);
        if (!TECHNIQUES.includes(i.technique)) fail('invalid', 'technique is topple, push or stifle');
        if (view(c, a.id).turn.technique !== i.technique) scene(c, { type: 'technique.set', creatureId: a.id, technique: i.technique });
      }
      const how = i.flurry ? 'flurry' : 'bonus';
      if (waitForAttack(c, view(c, a.id), i.targetId, strike.id, how, mode)) return;
      resolveAttack(c, a.id, i.targetId, strike.id, false, undefined, how, mode);
      return;
    }
    /* Quick Throw: a bonus-action weapon effect thrown at a target, without the ability modifier on its damage. */
    if (i.effect !== undefined && weaponEffect(i.effect)?.cost === 'bonus') {
      if (a.turn.bonusUsed) fail('no_action', `${a.name} has already used their bonus action`);
      if (!weaponEffect(i.effect)!.throw) fail('invalid', `${weaponEffect(i.effect)!.name} is a bonus action, not an attack`);
      view(c, i.targetId);
      const thrown = throwOf(a, i.attackId);
      /* Checked before the use is spent: out of range, nothing is lost. */
      attackContext(board(c), a.id, i.targetId, thrown);
      const { fx } = effectReady(c, a, i.attackId, i.effect, 'bonus');
      const quick: Attack = { ...thrown, name: `${thrown.name}: ${fx.name}`, weaponFx: fx.id };
      if (waitForAttack(c, a, i.targetId, quick, 'bonus', mode)) return;
      resolveAttack(c, a.id, i.targetId, quick, false, undefined, 'bonus', mode);
      return;
    }
    /* An attack the body makes as a bonus action (a brackan's bite): not part of the Attack action. */
    const chosen = a.attacks.find((x) => x.id === i.attackId);
    if (chosen?.bonusAction) {
      if (a.turn.bonusUsed) fail('no_action', `${a.name} has already used their bonus action`);
      view(c, i.targetId);
      if (waitForAttack(c, a, i.targetId, chosen.id, 'bonus', mode)) return;
      resolveAttack(c, a.id, i.targetId, chosen.id, false, undefined, 'bonus', mode);
      return;
    }
    const hasted = spent && a.hasted && !a.turn.hasteUsed;
    if (!hasted && a.turn.attacksMade === 0 && a.turn.actionUsed) fail('no_action', `${a.name} has already used their action`);
    if (!hasted && a.turn.attacksMade >= a.attacksPerAction) fail('no_attacks_left', `${a.name} has no attacks left this action`);
    view(c, i.targetId);
    /* A weapon effect (Overdraw): one attack of the Attack action, changed as the effect says, its use spent as it goes. */
    /* Cleave: a second creature, next to the first and in reach too; checked before the use is spent. */
    const twin = i.effect !== undefined && weaponEffect(i.effect)?.second ? cleaveTarget(c, a, i.targetId, i.alsoId, i.attackId) : null;
    const made: string | Attack = i.effect === undefined ? i.attackId : effectAttack(c, a, i.attackId, i.effect);
    /* The second strike: the same swing, its use already spent (calling it off gives nothing back). */
    const next = twin && typeof made === 'object' ? { targetId: twin, attack: { ...made, weaponFx: undefined } } : undefined;
    if (waitForAttack(c, a, i.targetId, made, hasted ? 'hasted' : null, mode, next)) return;
    resolveAttack(c, a.id, i.targetId, made, false, undefined, hasted ? 'hasted' : null, mode);
    if (next) followOn(c, a.id, next, mode);
  },

  'attack.hit'(c, i) {
    const w = attackWaiting(c, 'hit', i.natural);
    const { carry } = attackToHit(c, w.attackerId, w.targetId, w.attack, false, undefined, w.how, w.ruled, i.natural);
    if (!carry) {
      scene(c, { type: 'attack.settled', attackerId: w.attackerId, by: null });
      if (w.next) followOn(c, w.attackerId, w.next, w.ruled);
    } else scene(c, { type: 'attack.waiting', wait: { ...w, stage: 'damage', deadline: deadlineFrom(c), carry, parts: partsToRoll(c, carry) } });
  },

  'attack.damage'(c, i) {
    const w = attackWaiting(c, 'damage', i.dice);
    let dice: number[][] | undefined;
    if (i.dice !== undefined) {
      const parts = w.parts!;
      if (!Array.isArray(i.dice) || i.dice.length !== parts.length) fail('invalid', `enter the dice for each part: ${parts.map((p) => p.dice).join(', ')}`);
      dice = parts.map((p, k) => enteredDice(p, (i.dice as unknown[])[k]));
    }
    scene(c, { type: 'attack.settled', attackerId: w.attackerId, by: null });
    attackDamage(c, w.carry!, dice);
    if (w.next) followOn(c, w.attackerId, w.next, w.ruled);
  },

  'attack.cancel'(c) {
    const w = c.w.scene.attackWait ?? fail('invalid', 'no attack is waiting');
    control(c, view(c, w.attackerId));
    if (w.stage !== 'hit') fail('invalid', 'the attack hit: roll its damage');
    scene(c, { type: 'attack.settled', attackerId: w.attackerId, by: 'cancel' });
    /* A weapon effect called off before it was loosed gives its use back. */
    const fx = typeof w.attack === 'object' ? w.attack.weaponFx : undefined;
    if (fx) {
      const key = weaponEffectKey(fx);
      const used = view(c, w.attackerId).usesSpent?.[key] ?? 0;
      if (used > 0) live(c, w.attackerId, { type: 'uses.spent', targetId: w.attackerId, featureId: key, used: used - 1, reason: `${w.name}: called off` });
    }
  },

  'attack.expire'(c) {
    const w = c.w.scene.attackWait ?? fail('invalid', 'no attack is waiting');
    const late = w.deadline !== null && c.now >= w.deadline;
    if (c.actor.role !== 'gm' && !late) fail('invalid', 'the attack has not timed out yet');
    scene(c, { type: 'attack.settled', attackerId: w.attackerId, by: late ? 'timeout' : 'gm' });
    const carry = w.stage === 'damage' ? w.carry! : attackToHit(c, w.attackerId, w.targetId, w.attack, false, undefined, w.how, w.ruled).carry;
    if (carry) attackDamage(c, carry);
    if (w.next) followOn(c, w.attackerId, w.next, w.ruled);
  },

  'attack.roll'(c, i) {
    const { who, attack } = handAttack(c, i.creatureId, i.attackId);
    const mode = i.mode ?? 'normal';
    if (!isRollMode(mode)) fail('invalid', 'mode is normal, advantage, disadvantage or double either');
    const d20 = d20Expr(mode);
    const toHit = attack.toHit + (who.weaponBonus ?? 0);
    handRoll(c, who, `${d20}${toHit < 0 ? '-' : '+'}${Math.abs(toHit)}`, `${attack.name}: to hit${mode === 'normal' ? '' : ` (${modeName(mode)})`}`);
    /* Stealth: spent by this roll; its damage roll adds what stealth earns. A miss rolls no damage, and the mark goes at the end of the turn. */
    const hiding = who.effects.find((fx) => fx.mods.stealth);
    for (const fx of who.effects) if (fx.mods.stealthStruck) loseEffect(c, who.id, fx.id, 'a new attack', true);
    if (hiding) {
      loseEffect(c, who.id, hiding.id, 'attacked from stealth', true);
      const fight = !!c.w.scene.combat && who.inCombat;
      gainEffect(c, who.id, {
        id: `${c.w.scene.id}/${c.w.scene.version + 1}-struck`,
        spellId: 'stealth',
        name: 'Struck from stealth',
        caster: refOf(c, who.id),
        concentration: false,
        conditions: [],
        mods: { stealthStruck: true },
        repeatSave: null,
        endsOnDamage: false,
        endsAt: fight ? null : c.w.scene.clock + 6,
        tickOn: null,
        untilTurnEnd: fight ? turnMark(c) : null,
        ...(fight ? { untilTurnEndOf: who.id } : {}),
      });
    }
    /* It spends the attack, as advice: nothing is refused for it. */
    if (!engineOn(c) && c.w.scene.combat?.turns[who.id]) scene(c, { type: 'attack.made', creatureId: who.id, attackId: attack.id });
  },

  'damage.roll'(c, i) {
    const { who, attack } = handAttack(c, i.creatureId, i.attackId);
    if (i.crit !== undefined && typeof i.crit !== 'boolean') fail('invalid', 'crit is true or false');
    if (!attack.damage.length) fail('invalid', `${attack.name} does no damage`);
    /*
     * Each part on its own line, a second of the same type too, so the table can apply what holds. A
     * brand that turns on the target (Holy Avenger, Bane) is taken to hold, and named so; one that needs
     * a natural 20 (Vicious) comes with a critical. Features' extras (Sneak Attack) are the player's to add.
     */
    const parts = attack.damage.map((d, k) => ({ ...d, bonus: d.bonus + (k === 0 ? (who.weaponBonus ?? 0) : 0) }));
    const sign = (n: number) => (n ? `${n < 0 ? '-' : '+'}${Math.abs(n)}` : '');
    const crit = i.crit ? ' (critical)' : '';
    parts.forEach((d, k) =>
      handRoll(
        c,
        who,
        `${d.dice}${sign(d.bonus)}`,
        `${attack.name}: ${d.type} damage${crit}`,
        i.crit ? { doubleDice: true, ...(k === 0 ? { extraDice: attack.critExtraDice } : {}) } : {},
      ),
    );
    const base = parts[0]!.type;
    /* Struck from stealth: what stealth earns (Sneak Attack) comes with it, unless the player leaves it out. */
    const struck = who.effects.find((fx) => fx.mods.stealthStruck);
    if (struck) {
      loseEffect(c, who.id, struck.id, 'its damage was rolled', true);
      if (i.sneak !== false)
        for (const x of (attack.conditional ?? []).filter(stealthEarns))
          handRoll(c, who, x.dice, `${attack.name}: ${x.name} (from stealth), ${x.type ?? base} damage${crit}`, i.crit ? { doubleDice: true } : {});
    }
    /* A Nightshade's coating: spent by the damage roll; Nightshade Oil's poison on a line of its own, and the save to call for. */
    const coat = who.effects.find((fx) => fx.mods.coating);
    if (coat) {
      loseEffect(c, who.id, coat.id, 'it went into the wound', true);
      const dc = who.traits?.nightshade?.dc ?? 10;
      if (coat.mods.coating === 'oil')
        handRoll(c, who, '2d6', `${attack.name}: Nightshade Oil, poison damage${crit}; Con save DC ${dc} or poisoned`, i.crit ? { doubleDice: true } : {});
      else scene(c, { type: 'substance.used', creatureId: who.id, substance: coat.mods.coating!, cost: 'none', struck: true });
    }
    for (const x of attack.conditional ?? []) {
      if (x.wound || x.oncePerTurn || x.when || !/[1-9]/.test(x.dice)) continue;
      if (x.natural20 ? !i.crit : !x.vs?.length && !x.not?.length) continue;
      const only = x.vs?.length ? `, only against ${x.vs.join(' or ')}` : x.not?.length ? `, not against ${x.not.join(' or ')}` : '';
      const nat = x.natural20 ? ', on a natural 20' : '';
      handRoll(c, who, x.dice, `${attack.name}: ${x.name}, ${x.type ?? base} damage${only}${nat}${crit}`, i.crit ? { doubleDice: true } : {});
    }
    /* Divine Smite, readied: a melee weapon's damage spends the slot; the die more on undead and fiends on a line of its own. */
    const fx = attack.kind === 'melee' ? who.effects.find((x) => x.mods.divineSmite) : undefined;
    const level = fx?.mods.divineSmite ?? 0;
    if (fx && (who.spellcasting?.slots[level] ?? 0) - (who.slotsUsed[level] ?? 0) > 0) {
      live(c, who.id, { type: 'slot.used', targetId: who.id, level });
      loseEffect(c, who.id, fx.id, 'the smite struck', true);
      const dbl = i.crit ? { doubleDice: true } : {};
      handRoll(c, who, `${Math.min(5, level + 1)}d8`, `${attack.name}: Divine Smite (level ${level}), radiant damage${crit}`, dbl);
      handRoll(c, who, '1d8', `${attack.name}: Divine Smite, radiant damage, only against fiend or undead${crit}`, dbl);
    }
  },

  brace(c, i) {
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'Bracing Shot is for a turn in combat');
    const a = acting(c, i.creatureId);
    if (!a.traits?.kengo?.bracingShot) fail('invalid', `${a.name} has no Bracing Shot`);
    if (a.hp === 0 || isIncapacitated(a) || a.lethargic) fail('incapacitated', `${a.name} cannot act`);
    if (a.turn.braced) fail('invalid', `${a.name} is already braced`);
    if (a.turn.movementUsedFt > 0) fail('invalid', `${a.name} has already moved this turn`);
    scene(c, { type: 'braced', creatureId: a.id });
  },

  whirlwind(c, i) {
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'Whirlwind is for a turn in combat');
    const a = acting(c, i.creatureId);
    /* The Kengo's (2 attacks each, 1 ki, a monk weapon) or the Hunter's Whirlwind Attack (1 each, any melee weapon). */
    const kengo = !!a.traits?.kengo?.whirlwind;
    if (!kengo && !a.traits?.hunt?.whirlwind) fail('invalid', `${a.name} has no Whirlwind`);
    if (a.hp === 0 || isIncapacitated(a) || a.lethargic) fail('incapacitated', `${a.name} cannot act`);
    if (a.turn.actionUsed || (!kengo && a.turn.attacksMade > 0)) fail('no_action', `${a.name} has already used their action`);
    const attack = a.attacks.find((x) => x.id === i.attackId) ?? fail('unknown_attack', 'no such attack');
    if (attack.kind !== 'melee' || (kengo && !attack.monk))
      fail('invalid', kengo ? 'Whirlwind takes a melee monk weapon (or an unarmed strike)' : 'Whirlwind Attack takes a melee weapon');
    /* Every enemy it could attack with it now: within reach, and seen or not, as an attack would allow. */
    const targets = c.w.scene.tokenOrder.filter((id) => {
      if (id === a.id) return false;
      const t = creatureOf(c.w, id);
      if (!t || t.ethereal || !isAlive(t) || t.death.dead || !isHostile(a, t)) return false;
      try {
        attackContext(board(c), a.id, id, attack.id);
        return true;
      } catch {
        return false;
      }
    });
    if (!targets.length) fail('out_of_reach', `no enemy is within ${a.name}'s reach`);
    if (kengo) spendKi(c, a, 1, 'Whirlwind');
    scene(c, { type: 'whirlwind.started', creatureId: a.id, attackId: attack.id, targets });
    for (const id of targets)
      for (let k = 0; k < (kengo ? 2 : 1); k++) {
        const t = creatureOf(c.w, id);
        if (!t || !isAlive(t) || t.death.dead) break;
        resolveAttack(c, a.id, id, attack.id, false, undefined, 'whirlwind');
      }
  },

  timeflux(c, i) {
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'Time Flux is for a turn in combat');
    const a = acting(c, i.creatureId);
    const flux = a.traits?.timeFlux ?? fail('invalid', `${a.name} cannot channel Time Flux`);
    if (a.hp === 0 || isIncapacitated(a) || a.lethargic) fail('incapacitated', `${a.name} cannot act`);
    if (a.turn.actionUsed) fail('no_action', `${a.name} has already used their action`);
    const spent = a.usesSpent?.['channel-divinity'] ?? 0;
    if (spent >= (a.divinityMax ?? 0)) fail('invalid', `${a.name} has no Channel Divinity left until a rest`);
    const near = c.w.scene.tokenOrder
      .map((id) => creatureOf(c.w, id))
      .filter((x): x is Creature => !!x && !x.ethereal && isAlive(x) && !x.death.dead && (x.id === a.id || withinFt(a, x, flux.rangeFt)));
    const foes = near.filter((x) => isHostile(a, x)).map((x) => x.id);
    const allies = near.filter((x) => !isHostile(a, x) && x.side === a.side).map((x) => x.id);
    live(c, a.id, { type: 'uses.spent', targetId: a.id, featureId: 'channel-divinity', used: spent + 1, reason: 'Time Flux' });
    scene(c, { type: 'timeflux.started', creatureId: a.id, foes, allies });
    /* For a round: until each ends its next turn (two rounds on the clock, as a backstop). */
    const effect = (n: number, name: string, mods: EffectMods): CreatureEffect => ({
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-${n}`,
      spellId: 'time-flux',
      name,
      caster: refOf(c, a.id),
      concentration: false,
      conditions: [],
      mods,
      repeatSave: null,
      endsOnDamage: false,
      endsAt: c.w.scene.clock + 12,
      tickOn: null,
      untilTurnEnd: turnMark(c),
    });
    allies.forEach((id, n) => gainEffect(c, id, effect(n, 'Time Flux (hasted)', { hasted: true, speedTimes: 2, acBonus: 2, saveAdvantage: ['dex'] })));
    foes.forEach((id, n) => {
      const t = creatureOf(c.w, id);
      if (!t || t.traits?.timeless) return;
      requestSave(c, view(c, id), 'wis', flux.dc, 'Time Flux', a.id, {
        op: 'spell',
        damage: [],
        half: false,
        effect: effect(allies.length + n, 'Time Flux (slowed)', { slowed: true, acBonus: -2 }),
      });
    });
  },

  'dryad.summon'(c, i) {
    const inFight = c.w.scene.mode === 'combat' && view(c, i.creatureId).inCombat;
    const who = inFight ? acting(c, i.creatureId) : view(c, i.creatureId);
    if (!inFight) {
      noPending(c);
      control(c, who);
    }
    const song = who.traits?.dryadSong ?? fail('invalid', `${who.name} cannot call a dryad`);
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    if (inFight && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    const spent = who.usesSpent?.['song-of-the-dryad'] ?? 0;
    if (spent >= song.uses) fail('invalid', `${who.name} has no Song of the Dryad left until a rest`);
    if (!Array.isArray(i.points) || i.points.length !== song.count) fail('invalid', `place ${song.count === 1 ? 'the dryad' : `${song.count} dryads`}`);
    for (const p of i.points) {
      if (!isCell(p) || !onMap(c, p)) fail('invalid', 'that point is off the map');
      if (!withinFt(who, { pos: p, sizeFt: 5 }, DRYAD_RANGE_FT)) fail('out_of_range', `a dryad appears within ${DRYAD_RANGE_FT} ft of ${who.name}`);
    }
    live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: 'song-of-the-dryad', used: spent + 1, reason: 'Song of the Dryad' });
    const base = `m${c.w.scene.version + 1}`;
    const ids = (k: string) => {
      let id = `${base}${k}`;
      while (c.w.scene.tokens[id] || c.w.characters[id]) id += 'x';
      return id;
    };
    const dryads: string[] = [];
    const wolves: string[] = [];
    /* In the order they join the fight: a dryad, its wolf, the next dryad, its wolf. */
    const joiners: string[] = [];
    const bonded = (id: string, n: string): { casterId: string; effectId: string } => {
      const fx: CreatureEffect = {
        id: `${c.w.scene.id}/${base}-${n}`,
        spellId: 'song-of-the-dryad',
        name: 'Song of the Dryad',
        caster: refOf(c, who.id),
        concentration: false,
        conditions: [],
        mods: { summon: id },
        repeatSave: null,
        endsOnDamage: false,
        endsAt: c.w.scene.clock + 60,
        tickOn: null,
        untilTurnEnd: null,
      };
      gainEffect(c, who.id, fx);
      return { casterId: who.id, effectId: fx.id };
    };
    i.points.forEach((p, k) => {
      const id = ids(`d${k}`);
      const init: MonsterInit = {
        id,
        name: 'Dryad',
        sourceRef: null,
        controller: who.controller,
        creatureType: 'fey',
        sizeFt: 5,
        ac: 10,
        maxHp: 10,
        speedFt: 30,
        abilities: { str: 10, dex: 12, con: 10, int: 14, wis: 15, cha: 18 },
        profBonus: who.profBonus,
        saveProfs: [],
        initiativeBonus: 1,
        attacksPerAction: 0,
        attacks: [],
        resist: [],
        immune: [...DAMAGE_TYPES],
        vulnerable: [],
        conditionImmune: [...CONDITIONS],
        spellcasting: null,
        ethereal: true,
        singer: true,
      };
      const bond = bonded(id, `d${k}`);
      scene(c, {
        type: 'token.placed',
        token: { id, kind: 'monster', pos: { x: p.x, y: p.y }, side: who.side, hidden: false, art: 'builtin/dryad.svg' },
        monster: bondedMonster(c, init, bond),
      });
      dryads.push(id);
      joiners.push(id);
      if (!song.wolves) return;
      const def = monsterDef('dire-wolf');
      const at = def && openNear(c, p, SIZE_FT[def.size]);
      if (!def || !at) return;
      const wid = ids(`w${k}`);
      const wb = bonded(wid, `w${k}`);
      scene(c, {
        type: 'token.placed',
        token: { id: wid, kind: 'monster', pos: at, side: who.side, hidden: false, art: MONSTER_ART[def.id] ?? null },
        monster: bondedMonster(c, monsterInit(def, { id: wid, controller: who.controller }), wb),
      });
      wolves.push(wid);
      joiners.push(wid);
    });
    scene(c, { type: 'dryads.summoned', creatureId: who.id, dryads, wolves });
    /* They join the fight right after the druid. */
    if (inFight) joinAfter(c, who.id, joiners);
  },

  'pet.call'(c, i) {
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const who = inFight ? acting(c, seen.id) : seen;
    if (!inFight) {
      noPending(c);
      control(c, who);
    }
    if (who.hp === 0 || isIncapacitated(who) || who.lethargic) fail('incapacitated', `${who.name} cannot act`);
    const ch = c.w.characters[who.id];
    if (!ch?.live) fail('invalid', `${who.name} has no familiar or companion`);
    const key = String(i.key);
    if (key === FAMILIAR) {
      /* A familiar back from its pocket of elsewhere: an action, within 30 ft. */
      const rec = ch!.live!.pets?.[FAMILIAR] ?? fail('invalid', `${who.name} has no familiar: cast find familiar`);
      if (petsOf(c.w, who.id, FAMILIAR).length) fail('invalid', `${rec.name} is already here`);
      const def = monsterDef(rec.form ?? '') ?? fail('invalid', `${rec.name}'s form is unknown`);
      if (inFight && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
      const at = petSpot(c, who, i.point, SIZE_FT[def.size], rec.name);
      placePet(c, who, FAMILIAR, rec, familiarInit(def, who), at, {
        made: false,
        cost: inFight ? 'action' : 'none',
        lasts: null,
        art: MONSTER_ART[def.id] ?? null,
        familiar: true,
      });
      return;
    }
    /* An uploaded class's companion: made at a rest, or by using its feature; rebuilt once destroyed. */
    const comp = ch!.sheet?.companions?.find((x) => x.id === key) ?? fail('invalid', `${who.name} has no companion "${key.slice(0, 40)}"`);
    if (petsOf(c.w, who.id, key).length >= comp.limit)
      fail('invalid', comp.limit === 1 ? `${comp.name} is already here` : `${who.name} already has ${comp.limit} of ${comp.name} here`);
    const rec = ch!.live!.pets?.[key];
    let cost: 'action' | 'bonus' | 'none' = comp.summon.cost;
    let spend: { what: string; amount: number } | null = null;
    let fresh = true;
    if (comp.summon.when === 'use') {
      if (comp.summon.spends) spend = { what: comp.summon.spends, amount: comp.summon.amount ?? 1 };
    } else if (rec?.gone) {
      const rb = comp.rebuild ?? fail('invalid', `${comp.name} was destroyed: it comes back after a long rest`);
      cost = rb.cost;
      spend = { what: rb.spends, amount: 1 };
    } else fresh = !rec;
    if (!inFight) cost = 'none';
    if (cost === 'action' && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    if (cost === 'bonus' && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    const mode = comp.modes?.length
      ? (comp.modes.find((m) => m.id === i.mode) ?? fail('invalid', `${comp.name}: choose ${comp.modes.map((m) => m.name).join(', ')}`))
      : null;
    const at = petSpot(c, who, i.point, comp.stats.sizeFt, comp.name);
    if (spend) spendFor(c, who, spend.what, spend.amount, comp.name);
    const init: MonsterInit = {
      ...structuredClone(comp.stats),
      id: key,
      sourceRef: null,
      attacks: [...structuredClone(mode?.attacks ?? []), ...structuredClone(comp.stats.attacks)],
    };
    const pet: PetRecord = { name: comp.name, hp: fresh ? comp.stats.maxHp : Math.max(1, rec!.hp), ...(mode ? { form: mode.id } : {}) };
    placePet(c, who, key, pet, init, at, {
      made: fresh,
      cost,
      lasts: comp.lasts,
      art: null,
      ...(comp.turn === 'owner-turn' ? { ownerTurn: { moveFt: comp.stats.speedFt, cost: comp.actCost } } : {}),
    });
  },

  'pet.dismiss'(c, i) {
    const seen = view(c, i.creatureId);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const key = String(i.key);
    /* Sending a familiar away is an action; a companion is let go freely. */
    const cost = inFight && key === FAMILIAR ? 'action' : 'none';
    const who = cost === 'action' ? acting(c, seen.id) : seen;
    if (cost === 'none') control(c, who);
    if (cost === 'action' && (who.hp === 0 || isIncapacitated(who))) fail('incapacitated', `${who.name} cannot act`);
    if (cost === 'action' && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    const pet = petsOf(c.w, who.id, key)[0] ?? fail('invalid', `${who.name} has no ${key === FAMILIAR ? 'familiar' : 'such companion'} here`);
    scene(c, { type: 'pet.dismissed', creatureId: who.id, key, petId: pet.id, cost });
    loseEffect(c, who.id, (pet.bond ?? pet.summon)!.effectId, 'sent away');
  },

  'familiar.strike'(c, i) {
    if (!engineOn(c)) fail('engine_off', "the rules engine is off: roll the familiar's attack instead");
    if (c.w.scene.mode !== 'combat') fail('wrong_mode', 'attacks happen in combat; ask the GM to start it');
    const a = acting(c, i.creatureId);
    if (a.hp === 0 || isIncapacitated(a) || a.lethargic) fail('incapacitated', `${a.name} cannot act`);
    if (!a.traits?.pactChain) fail('invalid', `${a.name} has no Pact of the Chain`);
    if (a.turn.attacksMade === 0 && a.turn.actionUsed) fail('no_action', `${a.name} has already used their action`);
    if (a.turn.attacksMade >= a.attacksPerAction) fail('no_attacks_left', `${a.name} has no attacks left this action`);
    const f = petsOf(c.w, a.id, FAMILIAR)[0] ?? fail('invalid', `${a.name}'s familiar is not here`);
    const fam = view(c, f.id);
    if (fam.turn.reactionUsed || fam.hp === 0 || isIncapacitated(fam)) fail('no_action', `${fam.name} cannot take a reaction now`);
    const attack = (i.attackId ? fam.attacks.find((x) => x.id === i.attackId) : fam.attacks[0]) ?? fail('unknown_attack', `${fam.name} has no such attack`);
    const t = view(c, i.targetId);
    if (!isAlive(t) || t.death.dead) fail('target_dead', `${t.name} is dead`);
    attackContext(board(c), fam.id, t.id, attack.id);
    scene(c, { type: 'familiar.struck', creatureId: a.id, familiarId: fam.id, targetId: t.id });
    resolveAttack(c, fam.id, t.id, attack.id, true);
  },

  'dryad.sing'(c, i) {
    const inFight = c.w.scene.mode === 'combat' && view(c, i.creatureId).inCombat;
    const d = inFight ? acting(c, i.creatureId) : view(c, i.creatureId);
    if (!inFight) {
      noPending(c);
      control(c, d);
    }
    if (!d.singer) fail('invalid', `${d.name} does not sing`);
    if (!SONGS.includes(i.song)) fail('invalid', 'the songs are wolf, eagle and spring');
    if (inFight && d.turn.actionUsed) fail('no_action', `${d.name} has already used their action`);
    const old = d.effects.filter((fx) => fx.mods.song);
    if (old.some((fx) => fx.mods.song === i.song)) fail('invalid', `${d.name} is already singing that song`);
    /* The song lasts as long as the dryad does. */
    const caster = d.bond ? local(c, refOf(c, d.bond.casterId)) : null;
    const held = caster ? vitalsOf(c, caster)?.effects.find((x) => x.id === d.bond!.effectId) : undefined;
    for (const fx of old) loseEffect(c, d.id, fx.id, 'a new song');
    scene(c, { type: 'song.sung', creatureId: d.id, song: i.song });
    gainEffect(c, d.id, {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}-song`,
      spellId: 'song-of-the-dryad',
      name: SONG_NAMES[i.song]!,
      caster: refOf(c, d.id),
      concentration: false,
      conditions: [],
      mods: { song: i.song },
      repeatSave: null,
      endsOnDamage: false,
      endsAt: held?.endsAt ?? c.w.scene.clock + 60,
      tickOn: null,
      untilTurnEnd: null,
    });
  },

  'reaction.respond'(c, i) {
    const p = c.w.scene.pending ?? fail('invalid', 'no reaction is waiting');
    if (p.id !== i.reactionId) fail('invalid', 'that reaction prompt is closed');
    if (!p.reactors.includes(i.creatureId)) fail('invalid', 'that creature was not asked');
    if (p.answers[i.creatureId]) fail('invalid', 'already answered');
    const who = view(c, i.creatureId);
    control(c, who);
    let attackId: string | null = null;
    if (i.take === true) {
      attackId = i.attackId ?? reactionAttack(c, who.id, p.moverId);
      const attack = who.attacks.find((x) => x.id === attackId);
      if (!attackId || !attack) fail('out_of_reach', `${who.name} has no attack that can reach`);
      if (attack!.kind !== 'melee') fail('invalid', 'an opportunity attack is a melee attack');
      attackContext(board(c), who.id, p.moverId, attackId!);
    } else if (i.take !== false) fail('invalid', 'take is true or false');
    answer(c, p.id, who.id, { take: attackId !== null, attackId, by: who.controller === c.actor.userId ? 'controller' : 'gm' });
    maybeResolve(c);
  },

  'reaction.expire'(c, i) {
    const p = c.w.scene.pending ?? fail('invalid', 'no reaction is waiting');
    if (p.id !== i.reactionId) fail('invalid', 'that reaction prompt is closed');
    if (c.actor.role !== 'gm' && (p.deadline === null || c.now < p.deadline)) fail('invalid', 'the reaction prompt has not timed out yet');
    for (const r of p.reactors) if (!p.answers[r]) answer(c, p.id, r, { take: false, attackId: null, by: 'timeout' });
    maybeResolve(c);
  },

  'turn.end'(c, i) {
    const who = acting(c, i.creatureId);
    if (!engineOn(c)) {
      const cb = c.w.scene.combat!;
      startTurnFrom(c, cb.turnIndex + 1, cb.round);
      return;
    }
    /* Effects that last until after this creature's next turn (Haste's lethargy). */
    for (const fx of [...who.effects])
      if (fx.untilTurnEnd != null && !fx.untilTurnEndOf && turnMark(c) > fx.untilTurnEnd) loseEffect(c, who.id, fx.id, 'its turn ended');
    /* And those this creature's turn ending takes off others (Stunning Strike). */
    for (const id of loadedIds(c))
      for (const fx of [...(vitalsOf(c, id)?.effects ?? [])])
        if (fx.untilTurnEndOf === who.id && fx.untilTurnEnd != null && turnMark(c) > fx.untilTurnEnd) loseEffect(c, id, fx.id, `${who.name}'s turn ended`);
    rageAtTurnEnd(c, who.id);
    areasLetGo(c, who.id);
    if (c.w.scene.ruleset === 'talents') talents.turnEnds(table(c), who.id);
    /* End-of-turn saves against effects holding this creature (Hold Person). */
    for (const fx of [...view(c, who.id).effects])
      if (fx.repeatSave) requestSave(c, view(c, who.id), fx.repeatSave.ability, fx.repeatSave.dc, fx.name, fx.caster.id, { op: 'repeat', effectId: fx.id });
    zonesAtTurnEnd(c, who.id);
    const cb = c.w.scene.combat!;
    startTurnFrom(c, cb.turnIndex + 1, cb.round);
  },

  cast(c, i) {
    if (!engineOn(c)) return castByHand(c, i);
    const plan = planCast(c, i);
    if (balks(c, plan.caster, plan.targets)) return;
    /* Casting at a foe ends the caster's own Sanctuary (and Tranquility). */
    if ([...plan.targets, ...(plan.area ?? [])].some((id) => id !== plan.caster.id && isHostile(plan.caster, view(c, id)))) breakWard(c, plan.caster.id);
    if (waitForSpellDamage(c, plan, i)) return;
    castSpell(c, plan);
  },

  'cast.roll'(c, i) {
    const w = c.w.scene.castWait ?? fail('invalid', 'no spell is waiting');
    const caster = view(c, w.casterId);
    control(c, caster);
    /* The GM never types dice in: rolling for a player's creature, the server rolls. */
    if (i.dice !== undefined && !mayType(c, caster.controller, 'spellDamage')) fail('invalid', 'this damage is rolled on the server');
    let rng: Rng | undefined;
    if (i.dice !== undefined) {
      if (!Array.isArray(i.dice) || i.dice.length !== w.parts.length) fail('invalid', `enter the dice for each part: ${w.parts.map((p) => p.dice).join(', ')}`);
      const flat = w.parts.flatMap((p, k) => enteredDice(p, (i.dice as unknown[])[k]));
      let k = 0;
      rng = {
        int: (sides) => {
          const n = flat[k++];
          if (n === undefined || !Number.isInteger(n) || n < 1 || n > sides) fail('invalid', `each die is a whole number from 1 to its sides (d${sides})`);
          return n!;
        },
      };
    }
    scene(c, { type: 'cast.settled', casterId: w.casterId, by: null });
    castSpell(rng ? { ...c, spellDice: rng } : c, planCast(c, w.intent));
  },

  'cast.cancel'(c) {
    const w = c.w.scene.castWait ?? fail('invalid', 'no spell is waiting');
    control(c, view(c, w.casterId));
    scene(c, { type: 'cast.settled', casterId: w.casterId, by: 'cancel' });
  },

  'cast.expire'(c) {
    const w = c.w.scene.castWait ?? fail('invalid', 'no spell is waiting');
    const late = w.deadline !== null && c.now >= w.deadline;
    if (c.actor.role !== 'gm' && !late) fail('invalid', 'the spell has not timed out yet');
    scene(c, { type: 'cast.settled', casterId: w.casterId, by: late ? 'timeout' : 'gm' });
    /* Cast as its caster's player would have: whoever closes it out. */
    const as: Ctx = { ...c, actor: { userId: view(c, w.casterId).controller ?? c.actor.userId, role: 'player' } };
    castSpell(as, planCast(as, w.intent));
  },

  'save.roll'(c, i) {
    const p = c.w.scene.prompts.find((x) => x.id === i.promptId) ?? fail('invalid', 'that save is not waiting');
    control(c, view(c, p.creatureId));
    /* The GM never types dice in: rolling for a player's creature, the server rolls. */
    if (i.natural !== undefined && !mayType(c, view(c, p.creatureId).controller, 'saves')) fail('invalid', 'this save is rolled on the server');
    answerPrompt(
      c,
      p,
      i.natural !== undefined ? 'entered' : c.actor.role === 'gm' && view(c, p.creatureId).controller !== c.actor.userId ? 'server' : 'player',
      i.natural,
    );
  },

  'save.expire'(c, i) {
    const p = c.w.scene.prompts.find((x) => x.id === i.promptId) ?? fail('invalid', 'that save is not waiting');
    if (c.actor.role !== 'gm' && (p.deadline === null || c.now < p.deadline)) fail('invalid', 'the save has not timed out yet');
    answerPrompt(c, p, 'timeout');
  },

  'effect.end'(c, i) {
    const id = typeof i.effectId === 'string' ? i.effectId : fail('invalid', 'which effect?');
    const holders = loadedIds(c).filter((x) => vitalsOf(c, x)?.effects.some((fx) => fx.id === id));
    const caster = loadedIds(c).find((x) => vitalsOf(c, x)?.concentration?.effectId === id);
    if (!holders.length && !caster) fail('invalid', 'no such effect');
    if (i.targetId !== undefined) {
      /* Freeing one creature (shaking a sleeper awake, a ruling): the GM, or whoever controls it. */
      if (!holders.includes(i.targetId)) fail('invalid', 'that creature is not affected');
      const who = view(c, i.targetId);
      control(c, who);
      loseEffect(c, who.id, id, c.actor.role === 'gm' ? 'ended by the GM' : `ended by hand on ${who.name}`);
      return;
    }
    if (c.actor.role === 'gm') {
      endEffect(c, id, 'ended by the GM');
      return;
    }
    /* A caster can drop their own concentration. */
    const who = caster ? creatureOf(c.w, caster) : null;
    if (!who || !controls(c, who)) fail('forbidden', 'only the GM, or the caster ending their own concentration');
    endConcentration(c, who!.id, 'concentration dropped');
  },

  'effect.add'(c, i) {
    gmOnly(c);
    const who = view(c, i.creatureId);
    const conditions = Array.isArray(i.conditions) ? [...new Set(i.conditions)] : fail('invalid', 'conditions is a list');
    for (const k of conditions) if (!CONDITIONS.includes(k)) fail('invalid', `no condition ${String(k)}`);
    const name = typeof i.name === 'string' ? i.name.trim().slice(0, 60) : '';
    const note = typeof i.note === 'string' ? i.note.trim().slice(0, 300) : '';
    const seconds = i.seconds ?? null;
    if (seconds !== null && (!Number.isInteger(seconds) || seconds < 1 || seconds > 365 * 86400)) fail('invalid', 'seconds is a whole number from 1, or none');
    if (!name && !conditions.length) fail('invalid', 'give it a name or a condition');
    if (conditions.includes('prone') && !fighting(c, who.id)) fail('invalid', 'prone is for combat only');
    const by = i.by == null ? null : typeof i.by === 'string' && i.by !== who.id ? view(c, i.by) : fail('invalid', 'by is another creature in this scene');
    /* A condition alone, with nothing else said about it: the plain condition. */
    if (!name && !note && seconds === null && !by && conditions.length === 1) {
      if (who.conditions.includes(conditions[0]!)) fail('invalid', `${who.name} is already ${conditions[0]}`);
      if (who.conditionImmune.includes(conditions[0]!)) fail('invalid', `${who.name} cannot be ${conditions[0]}`);
      addCondition(c, who, conditions[0]!, null);
      return;
    }
    const fx: CreatureEffect = {
      id: `${c.w.scene.id}/${c.w.scene.version + 1}`,
      spellId: 'gm',
      name: name || conditions.map((k) => k[0]!.toUpperCase() + k.slice(1)).join(', '),
      caster: refOf(c, who.id),
      concentration: false,
      conditions,
      mods: {},
      repeatSave: null,
      endsOnDamage: false,
      endsAt: seconds === null ? null : c.w.scene.clock + seconds,
      tickOn: seconds === null ? null : who.id,
      gm: { note, bad: typeof i.bad === 'boolean' ? i.bad : conditions.length > 0, ...(by ? { by: refOf(c, by.id) } : {}) },
    };
    gainEffect(c, who.id, fx);
  },

  'condition.remove'(c, i) {
    const who = view(c, i.creatureId);
    control(c, who);
    if (!CONDITIONS.includes(i.condition)) fail('invalid', `no condition ${String(i.condition)}`);
    if (!who.conditions.includes(i.condition)) fail('invalid', `${who.name} is not ${i.condition}`);
    if (imposedByEffect(c, who.id, i.condition, null)) fail('invalid', `an effect holds ${who.name} ${i.condition}: end the effect`);
    if (i.condition === 'unconscious' && who.hp === 0) fail('invalid', `${who.name} is at 0 hit points: heal them first`);
    /* In a fight, getting up is the Stand up action (half its speed); only the GM lifts prone for free. */
    if (i.condition === 'prone' && fighting(c, who.id) && c.actor.role !== 'gm') fail('forbidden', 'stand up instead (half your speed, on your turn)');
    removeCondition(c, who, i.condition);
  },

  'time.advance'(c, i) {
    gmOnly(c);
    inMode(c, 'free');
    noPending(c);
    if (!Number.isInteger(i.seconds) || i.seconds < 1 || i.seconds > 10 * 365 * 86400) fail('invalid', 'seconds must be a whole number from 1');
    scene(c, { type: 'time.advanced', seconds: i.seconds, clock: c.w.scene.clock + i.seconds, reason: 'gm' });
    expire(c, null);
  },

  heal(c, i) {
    gmOnly(c);
    const t = view(c, i.targetId);
    if (!Number.isInteger(i.amount) || i.amount < 1 || i.amount > 10000) fail('invalid', 'amount must be a positive whole number');
    heal(c, t, i.amount, undefined, true);
  },

  'gm.set'(c, i) {
    gmOnly(c);
    gmSet(c, view(c, i.targetId), i.set, typeof i.reason === 'string' ? i.reason.slice(0, 500) : null);
  },

  'gm.mass'(c, i) {
    gmOnly(c);
    noPending(c);
    if (!['heal', 'damage', 'one', 'down'].includes(i.op)) fail('invalid', 'op is heal, damage, one or down');
    const ids = Array.isArray(i.creatureIds) ? [...new Set(i.creatureIds)] : [];
    if (!ids.length || ids.length > 200) fail('invalid', 'name 1 to 200 creatures');
    const amount = i.op === 'heal' || i.op === 'damage' ? i.amount : 0;
    if ((i.op === 'heal' || i.op === 'damage') && (!Number.isInteger(amount) || amount! < 1 || amount! > 10000))
      fail('invalid', 'amount must be a positive whole number');
    const label = typeof i.label === 'string' ? i.label.trim().slice(0, 120) || null : null;
    const who = ids.map((id) => view(c, id));
    scene(c, { type: 'gm.massed', op: i.op, creatureIds: who.map((x) => x.id), amount: amount ?? 0, label });
    const gmDamage = (n: number): DamageRecord[] => [{ type: 'force', dice: 'gm', rolls: [], bonus: n, raw: n, applied: n, modifier: 'none' }];
    for (const w0 of who) {
      const t = creatureOf(c.w, w0.id);
      /* Set to 1 HP is the GM's hand: it raises a dead character too, at 1 hit point and awake. */
      if (t && i.op === 'one' && t.kind === 'character' && t.death.dead) {
        gmSet(c, t, { hp: 1, tempHp: 0, conditions: t.conditions.filter((k) => k !== 'unconscious') }, label ?? 'raised at 1 HP');
        continue;
      }
      if (!t || t.death.dead || (t.kind === 'monster' && t.hp === 0)) continue;
      if (i.op === 'heal') {
        if (t.hp < t.maxHp) heal(c, t, Math.min(amount!, t.maxHp - t.hp), undefined, true);
      } else if (i.op === 'damage') dealDamage(c, null, t.id, gmDamage(amount!), false);
      else if (i.op === 'one') {
        if (t.hp === 0) heal(c, t, 1, undefined, true);
        else if (t.hp > 1 || t.tempHp > 0) gmSet(c, t, { hp: 1, tempHp: 0 }, label ?? 'set to 1 HP');
      } else if (t.hp > 0) dealDamage(c, null, t.id, gmDamage(t.hp + t.tempHp), false);
    }
  },

  'gm.scale'(c, i) {
    gmOnly(c);
    if (i.step !== 1 && i.step !== -1) fail('invalid', 'step is 1 or -1');
    const ids = Array.isArray(i.creatureIds) ? [...new Set(i.creatureIds)] : [];
    if (!ids.length || ids.length > 200) fail('invalid', 'name 1 to 200 monsters');
    for (const id of ids) {
      const who = view(c, id);
      if (who.kind !== 'monster') fail('invalid', `${who.name} is a character: only monsters scale`);
      const m = c.w.scene.monsters[id]!;
      const steps = (m.scaled?.steps ?? 0) + i.step;
      if (Math.abs(steps) > MAX_SCALE_STEPS) fail('invalid', `${who.name} is already ${MAX_SCALE_STEPS} steps ${steps > 0 ? 'up' : 'down'}`);
      const base: ScaleBase = m.scaled
        ? structuredClone(m.scaled.base)
        : { ac: m.ac, maxHp: m.maxHp, attacks: structuredClone(m.attacks), spellcasting: structuredClone(m.spellcasting) };
      const next = scaleMonster(base, steps);
      /* Its wounds keep their share of its hit points; the living stay standing. */
      const hp = m.hp === 0 ? 0 : Math.max(1, Math.min(next.maxHp, Math.round((m.hp * next.maxHp) / Math.max(1, m.maxHp))));
      scene(c, { type: 'monster.scaled', targetId: id, steps, base, ...next, hp });
    }
  },

  'timer.set'(c, i) {
    gmOnly(c);
    const name = typeof i.name === 'string' ? i.name.trim().slice(0, 80) : '';
    if (!name) fail('invalid', 'a timer has a name');
    if (!Number.isInteger(i.seconds) || i.seconds < 1 || i.seconds > 24 * 3600) fail('invalid', 'seconds is 1 to 86400');
    if (typeof i.shown !== 'boolean') fail('invalid', 'shown is true or false');
    scene(c, { type: 'timer.set', timer: { name, startedAt: c.now, endsAt: c.now + i.seconds * 1000, shown: i.shown } });
  },

  'timer.clear'(c) {
    gmOnly(c);
    if (!c.w.scene.timer) fail('invalid', 'there is no timer');
    scene(c, { type: 'timer.cleared' });
  },

  'screen.fx'(c, i) {
    gmOnly(c);
    if (!SCREEN_FX.includes(i.kind)) fail('invalid', 'kind is shake, flash, fall or return');
    scene(c, { type: 'screen.fx', kind: i.kind });
  },

  'screen.dark'(c, i) {
    gmOnly(c);
    if (typeof i.on !== 'boolean') fail('invalid', 'on is true or false');
    if (!!c.w.scene.dark === i.on) fail('invalid', i.on ? 'the screen is dark already' : 'the screen is not dark');
    scene(c, { type: 'screen.dark', on: i.on });
  },

  /* The GM's walking speed: how fast walks play out of combat here, pct percent (100: as ever). No rule reads it. */
  'scene.pace'(c, i) {
    gmOnly(c);
    if (!(PACE_STEPS as readonly number[]).includes(i.pct)) fail('invalid', `pace is one of ${PACE_STEPS.join(', ')} (percent)`);
    const was = c.w.scene.pace ?? 100;
    if (was === i.pct) fail('invalid', `speeds are at ${i.pct}% already`);
    scene(c, { type: 'scene.paced', pct: i.pct, was });
  },

  /* Dark and windy: the light falls to dim (if it was bright) for as long as it lasts, and comes back after. */
  'screen.gloom'(c, i) {
    gmOnly(c);
    if (typeof i.on !== 'boolean') fail('invalid', 'on is true or false');
    const g = c.w.scene.gloom;
    if (!!g === i.on) fail('invalid', i.on ? 'it is dark and windy already' : 'it is not dark and windy');
    const light = c.w.scene.light ?? 'bright';
    if (i.on) {
      if (light === 'bright') scene(c, { type: 'scene.lit', level: 'dim' });
      scene(c, { type: 'screen.gloom', on: true, was: light });
    } else {
      scene(c, { type: 'screen.gloom', on: false });
      if (g!.was === 'bright' && light === 'dim') scene(c, { type: 'scene.lit', level: 'bright' });
    }
  },

  'combat.reorder'(c, i) {
    gmOnly(c);
    inMode(c, 'combat');
    const cb = c.w.scene.combat!;
    const who = view(c, i.creatureId);
    const from = cb.order.indexOf(who.id);
    if (from < 0) fail('invalid', `${who.name} is not in the fight`);
    if (!Number.isInteger(i.index) || i.index < 0 || i.index >= cb.order.length) fail('invalid', `index is 0 to ${cb.order.length - 1}`);
    if (i.index === from) fail('invalid', `${who.name} is already there`);
    const rest = cb.order.filter((x) => x !== who.id);
    const order = [...rest.slice(0, i.index), who.id, ...rest.slice(i.index)];
    /* Whose turn it is stays put; the moved creature's turn comes when the order reaches its new place. */
    const current = cb.order[cb.turnIndex]!;
    scene(c, { type: 'combat.reordered', creatureId: who.id, order, turnIndex: order.indexOf(current) });
  },

  'gm.turn'(c, i) {
    gmOnly(c);
    inMode(c, 'combat');
    noPending(c);
    const cb = c.w.scene.combat!;
    const idx = cb.order.indexOf(i.creatureId);
    if (idx === -1) fail('unknown_creature', 'that creature is not in the fight');
    lapseHelps(c, i.creatureId);
    scene(c, { type: 'turn.started', creatureId: i.creatureId, round: cb.round, turnIndex: idx });
  },

  roll(c, i) {
    const secret = i.secret === true;
    if (secret) gmOnly(c);
    let expr: string;
    let label = typeof i.label === 'string' ? i.label.trim().slice(0, 80) || null : null;
    let creatureId: string | null = null;
    let mode: RollMode = i.mode ?? 'normal';
    if (!isRollMode(mode)) fail('invalid', 'mode is normal, advantage, disadvantage or double either');
    if (i.check) {
      const who = view(c, i.check.creatureId);
      control(c, who);
      creatureId = who.id;
      const own = checkBonus(c, who, i.check.kind, i.check.key);
      const { name, ability } = own;
      /* Hide in Plain Sight: +10 to Stealth while camouflaged. */
      const camo = i.check.kind === 'skill' && i.check.key === 'stealth' ? Math.max(0, ...who.effects.map((fx) => fx.mods.stealthBonus ?? 0)) : 0;
      const bonus = own.bonus + camo;
      if (camo) label ??= `${name} (camouflaged, +${camo})`;
      /* A feature's advantage on checks with this ability (Stubborn: Charisma) adds to the mode asked for. */
      if (i.check.kind !== 'save' && (who.traits?.checkAdvantage ?? []).some((x) => x.abilities.includes(ability)))
        /* Any advantage and any disadvantage cancel; advantage on a double stays double. */
        mode = hindered(mode) ? 'normal' : mode === 'normal' ? 'advantage' : mode;
      /* A frenzy's toll: ability checks with disadvantage. */
      if (i.check.kind !== 'save' && who.effects.some((fx) => fx.mods.checkDisadvantage))
        mode = favoured(mode) ? (mode === 'advantage' ? 'normal' : mode) : mode === 'normal' ? 'disadvantage' : mode;
      const d20 = d20Expr(mode);
      expr = `${d20}${bonus < 0 ? '-' : '+'}${Math.abs(bonus)}`;
      label ??= name;
    } else {
      if (typeof i.dice !== 'string') fail('invalid', 'give dice (like 2d6+3) or a check');
      expr = i.dice!.trim();
    }
    /* A check the player rolls by hand: their d20s (two with advantage or disadvantage) stand in for the server's. */
    let rng = c.rng;
    let entered = false;
    if (i.check && i.natural !== undefined && mayType(c, view(c, i.check.creatureId).controller, i.check.kind === 'save' ? 'saves' : 'checks')) {
      const dice = typedD20s(i.natural, d20Count(mode));
      let k = 0;
      rng = { int: () => dice[k++]! };
      entered = true;
    } else if (i.natural !== undefined) fail('invalid', 'this roll is made on the server');
    let r: ReturnType<typeof rollDice>;
    try {
      r = rollDice(expr, rng);
    } catch (err) {
      if (err instanceof DiceError) fail('invalid', err.message);
      throw err;
    }
    /* Reliable Talent: a skill it is proficient in, and the d20 kept came up 9 or lower: it counts as a 10. */
    if (i.check?.kind === 'skill' && creatureId) {
      const who = view(c, creatureId);
      const d = r.terms[0];
      if (who.traits?.reliableTalent && c.w.characters[who.id]?.sheet?.skills[i.check.key]?.proficient && d && 'rolls' in d && d.sides === 20) {
        const kept = d.rolls[d.kept[0]!]!;
        if (kept < 10) {
          r.total += 10 - kept;
          label = `${label} (Reliable Talent: ${kept} counts as 10)`;
        }
      }
    }
    scene(c, {
      type: 'dice.rolled',
      rollId: `r${c.w.scene.version + 1}`,
      by: c.actor.userId,
      creatureId,
      label,
      expr: r!.expr,
      terms: r!.terms,
      total: r!.total,
      secret,
      ...(entered ? { entered } : {}),
    });
    /* A helped ability check (not a save) uses the help, whatever mode it was rolled in. */
    if (i.check && i.check.kind !== 'save')
      for (const h of c.w.scene.helps ?? [])
        if (h.kind === 'check' && h.targetId === creatureId) scene(c, { type: 'help.ended', helpId: h.id, reason: 'used' });
  },

  'roll.reveal'(c, i) {
    gmOnly(c);
    const roll = (c.w.scene.secretRolls ?? []).find((r) => r.rollId === i.rollId) ?? fail('invalid', 'no such secret roll (only the last 20 are kept)');
    scene(c, { type: 'roll.revealed', roll: { ...structuredClone(roll), secret: false } });
  },

  chat(c, i) {
    const text = typeof i.text === 'string' ? i.text.trim() : '';
    if (!text) fail('invalid', 'say something');
    if (text.length > 1000) fail('invalid', 'at most 1000 characters');
    scene(c, { type: 'chat.said', by: c.actor.userId, text });
  },

  'lore.share'(c, i) {
    gmOnly(c);
    const title = typeof i.title === 'string' ? i.title.trim() : '';
    if (!title || title.length > 120) fail('invalid', 'lore has a title of at most 120 characters');
    if (typeof i.loreId !== 'string' || !/^\d{1,9}$/.test(i.loreId)) fail('invalid', 'no such lore');
    scene(c, { type: 'lore.shared', loreId: i.loreId, title });
  },

  'spell.share'(c, i) {
    const who = i.creatureId ? view(c, i.creatureId) : null;
    if (who) control(c, who);
    const entry = (typeof i.spellId === 'string' && spellEntry(i.spellId)) || fail('invalid', 'no such spell');
    scene(c, { type: 'spell.shared', by: c.actor.userId, creatureId: who?.id ?? null, spellId: entry.id });
  },

  'feature.share'(c, i) {
    const who = view(c, i.creatureId);
    control(c, who);
    const f = c.w.characters[who.id]?.sheet?.features.find((x) => x.id === i.featureId) ?? fail('invalid', `${who.name} has no such feature`);
    scene(c, { type: 'feature.shared', by: c.actor.userId, creatureId: who.id, featureId: f.id, name: f.name, summary: f.summary });
  },

  'attack.share'(c, i) {
    const who = view(c, i.creatureId);
    control(c, who);
    const a = c.w.characters[who.id]?.sheet?.attacks.find((x) => x.id === i.attackId) ?? fail('invalid', `${who.name} has no such attack`);
    const sign = (n: number) => (n < 0 ? `${n}` : `+${n}`);
    const damage = a.damage.map((d) => `${d.dice}${d.bonus ? sign(d.bonus) : ''} ${d.type}`).join(' + ');
    const reach = a.kind === 'ranged' && a.rangeFt ? `range ${a.rangeFt[0]}/${a.rangeFt[1]} ft` : `reach ${a.reachFt ?? 5} ft`;
    /* What it does beyond its numbers (a brand, a weapon effect), each by name. */
    const notes = attackNotes(a, c.w.characters[who.id]?.sheet?.items)
      .map((n) => (n.text ? `${n.name}: ${n.text}` : `${n.name}.`))
      .join(' ');
    /* Told as a feature is: its name and, for a summary, how it hits. */
    scene(c, {
      type: 'feature.shared',
      by: c.actor.userId,
      creatureId: who.id,
      featureId: `attack:${a.id}`,
      name: a.name,
      summary: `${sign(a.toHit)} to hit · ${damage} · ${reach}${notes ? `. ${notes}` : ''}`,
    });
  },

  'feature.use'(c, i) {
    const seen = view(c, i.creatureId);
    const features = c.w.characters[seen.id]?.sheet?.features ?? [];
    const f = features.find((x) => x.id === i.featureId) ?? fail('invalid', `${seen.name} has no such feature`);
    const gm = f.gm ?? fail('invalid', `${f.name} is not used from the sheet`);
    const inFight = c.w.scene.mode === 'combat' && seen.inCombat;
    const cost = inFight ? (gm.cost ?? 'none') : 'none';
    /* An action or bonus action on its own turn; a reaction, or no cost, any time. */
    const who = cost === 'action' || cost === 'bonus' ? acting(c, seen.id) : seen;
    control(c, who);
    if (cost !== 'none' && (who.hp === 0 || isIncapacitated(who))) fail('incapacitated', `${who.name} cannot act`);
    if (cost === 'action' && who.turn.actionUsed) fail('no_action', `${who.name} has already used their action`);
    if (cost === 'bonus' && who.turn.bonusUsed) fail('no_action', `${who.name} has already used their bonus action`);
    if (cost === 'reaction' && who.turn.reactionUsed) fail('no_action', `${who.name} has already used their reaction`);
    if (cost === 'reaction' && who.effects.some((fx) => fx.mods.slowed)) fail('no_action', `${who.name} is slowed and cannot take reactions`);
    if (cost === 'reaction' && who.stifled) fail('no_action', `${who.name} cannot take reactions right now`);
    /* What it draws on: the resource it names, else its own uses. */
    const pool = gm.spends ? features.find((x) => x.id === gm.spends) : f.uses ? f : undefined;
    if (gm.spends && !pool?.uses) fail('invalid', `${f.name} draws on something ${who.name} does not have`);
    let spent: { amount: number; of: string } | undefined;
    if (pool?.uses) {
      const amount = Math.max(1, gm.amount ?? 1);
      const used = who.usesSpent?.[pool.id] ?? 0;
      const left = pool.uses.max - used;
      if (left < amount) fail('invalid', `${who.name} has ${left > 0 ? `only ${left}` : 'no'} ${pool.name} left`);
      live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: pool.id, used: used + amount, reason: f.name });
      spent = { amount, of: pool.name };
    }
    let rolled: { dice: string; rolls: number[]; total: number; text: string } | undefined;
    if (gm.roll) {
      const r = rollDice(gm.roll.dice, c.rng);
      const row = gm.roll.table.find((x) => x.from <= r.total && r.total <= x.to);
      rolled = { dice: gm.roll.dice, rolls: keptRolls(r), total: r.total, text: row?.text ?? '' };
      /* Divine Intervention: answered at or under the cleric's level; then no call again for seven days. */
      const di = f.data?.divineIntervention as FeatureData['divineIntervention'];
      if (di) {
        const sheet = c.w.characters[who.id]!.sheet!;
        const level = sheet.classes?.find((k) => k.classId === di.classId)?.level ?? (sheet.classId === di.classId ? sheet.level : 0);
        const answered = r.total <= level;
        rolled.text = answered
          ? `the deity answers (${level} or lower): the GM says how. No calling again for seven days.`
          : `no answer (it needed ${level} or lower). ${who.name} may call again after a long rest.`;
        if (answered && pool === f)
          live(c, who.id, { type: 'uses.spent', targetId: who.id, featureId: f.id, used: f.uses!.max + 1, reason: `${f.name}: answered` });
      }
    }
    scene(c, {
      type: 'feature.used',
      by: c.actor.userId,
      creatureId: who.id,
      featureId: f.id,
      name: f.name,
      summary: f.summary,
      cost,
      ...(spent ? { spent } : {}),
      ...(rolled ? { rolled } : {}),
    });
  },

  'action.undo'(c) {
    gmOnly(c);
    const entry = c.w.scene.undo.at(-1) ?? fail('invalid', 'nothing to undo this turn');
    scene(c, { type: 'action.undone', label: entry.label, restore: structuredClone(entry.restore) });
    for (const id of sortIds(Object.keys(entry.characters))) {
      const ch = c.w.characters[id];
      if (!ch?.live) continue;
      const after = structuredClone(entry.characters[id]!);
      c.emit({
        stream: 'character',
        id,
        event: { type: 'vitals.set', targetId: id, before: pickVitals(ch.live), after, cause: 'undo', reason: `undo ${entry.label}` },
      });
    }
  },
};
