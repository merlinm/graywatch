import { applyFogPatch, applyFogRuns } from './fog';
import type { CharacterSheet } from './character';
import { applyCharacterInPlace, type CharacterEvent, type CharacterState } from './charstream';
import {
  LIVE_EVENT_TYPES,
  type BeastForm,
  type Board,
  type Creature,
  type CreatureRef,
  type Vitals,
  type CreatureStats,
  type GridMap,
  type LiveEvent,
  type SceneLogEvent,
  type SceneState,
  type SpellZone,
  type Spellcasting,
  type Token,
} from './types';
import { abilityMod } from './rules';
import { talentSaves } from './talents/context';
import { SHIELD } from './talents/numbers';
import type { TalentStats } from './talents/types';
import type { CreatureEffect } from './types';
import { monster, otherSpeeds, weaponEffectsOf } from './content';
import { MONSTER_ART } from './tokenArt';
import { pieceLights } from './pieces';
import { spellEntry } from './spells';
import { applyLive, effectMaxHp, freshSlots, freshTurn, liveTarget } from './vitals';
import { HEIGHT_CODE, heightCode, heightGrid, LEGACY_HEIGHT_SQUARE, SIZE_FT, upgradeHeights, withDoors, withinFt } from './grid';

/**
 * Everything an intent on a scene can read and change: the scene, and the
 * characters standing in it (loaded and locked by the server). Characters are
 * not copied into the scene; their vitals live on their own streams.
 */
export interface World {
  scene: SceneState;
  characters: Record<string, CharacterState>;
  /** The scene's map (immutable version, loaded by id), or the map being set up by scene.create. */
  map: GridMap | null;
}

/** An event and the stream it belongs to. */
export type Routed = { stream: 'scene'; id: string; event: SceneLogEvent } | { stream: 'character'; id: string; event: CharacterEvent };

/** "Goblin #3" is Goblin number 3; "Goblin" is number 1. */
export function numbered(name: string): { base: string; n: number } {
  const m = /^(.*\S) #(\d{1,6})$/.exec(name);
  return m ? { base: m[1]!, n: Number(m[2]) } : { base: name, n: 1 };
}

export function emptyScene(id: string): SceneState {
  return {
    id,
    campaignId: null,
    name: '',
    status: 'new',
    map: { id: '', width: 0, height: 0 },
    locked: false,
    mode: 'free',
    tokens: {},
    tokenOrder: [],
    monsters: {},
    combat: null,
    pending: null,
    clock: 0,
    prompts: [],
    undo: [],
    settings: { reactionTimeoutSec: null, monsterReactions: 'ask', saveRolls: 'auto' },
    version: 0,
  };
}

/** Undo history kept per scene. */
export const UNDO_DEPTH = 10;

const LIVE = new Set<string>(LIVE_EVENT_TYPES);
const isLive = (e: SceneLogEvent): e is LiveEvent => LIVE.has(e.type);

/** A creature gone from the fight guards no one, and no one guards it. */
function unguard(c: NonNullable<SceneState['combat']>, id: string) {
  if (!c.guarding) return;
  c.guarding = Object.fromEntries(Object.entries(c.guarding).filter(([g, a]) => g !== id && a !== id));
}

export function applyScene(state: SceneState, event: SceneLogEvent): SceneState {
  const next = structuredClone(state);
  applySceneInPlace(next, event);
  return next;
}

export function replayScene(id: string, events: SceneLogEvent[]): SceneState {
  const s = emptyScene(id);
  for (const e of events) applySceneInPlace(s, e);
  return s;
}

/** Applies a routed event to the world, in place. */
export function applyRouted(w: World, r: Routed): void {
  if (r.stream === 'scene') applySceneInPlace(w.scene, r.event);
  else {
    const ch = w.characters[r.id];
    if (!ch) throw new Error(`event for character ${r.id}, which is not loaded`);
    applyCharacterInPlace(ch, r.event);
  }
}

/** apply: the only way a scene changes. Pure, no rules, no randomness. */
export function applySceneInPlace(s: SceneState, e: SceneLogEvent): void {
  if (isLive(e)) {
    const m = s.monsters[liveTarget(e)];
    if (!m) throw new Error(`vitals event for unknown monster ${liveTarget(e)}`);
    applyLive(m, e);
    s.version += 1;
    return;
  }
  const combat = () => {
    if (!s.combat) throw new Error(`${e.type} outside combat`);
    return s.combat;
  };
  switch (e.type) {
    case 'scene.created':
      s.id = e.id;
      s.campaignId = e.campaignId;
      s.name = e.name;
      s.map = structuredClone(e.map);
      s.settings = structuredClone(e.settings);
      s.clock = e.clock;
      if (e.ruleset) s.ruleset = e.ruleset;
      s.status = 'open';
      break;
    case 'time.advanced':
      s.clock = e.clock;
      break;
    case 'scene.locked':
      s.locked = e.locked;
      for (const x of e.stops ?? []) {
        const t = s.tokens[x.creatureId];
        if (t) t.pos = { ...x.pos };
      }
      break;
    case 'scene.pathfinding':
      s.pathfinding = e.on;
      break;
    case 'scene.rolls':
      s.settings = { ...s.settings, rolls: { ...e.rolls }, manualRolls: e.manual };
      break;
    case 'scene.rollsOff':
      s.settings = { ...s.settings, playerRollsOff: e.player, manualOff: e.manual };
      break;
    case 'rolls.chosen': {
      const rollAs = { ...s.settings.rollAs };
      if (e.by === null) delete rollAs[e.userId];
      else rollAs[e.userId] = e.by;
      s.settings = { ...s.settings, rollAs };
      break;
    }
    case 'rolls.picked': {
      const rollIn = { ...s.settings.rollIn };
      if (e.by === null) delete rollIn[e.userId];
      else rollIn[e.userId] = e.by;
      s.settings = { ...s.settings, rollIn };
      break;
    }
    case 'rolls.manual': {
      const manualIn = { ...s.settings.manualIn };
      if (e.on === null) delete manualIn[e.userId];
      else manualIn[e.userId] = e.on;
      s.settings = { ...s.settings, manualIn };
      break;
    }
    case 'rolls.set':
      s.settings = { ...s.settings, players: { ...s.settings.players, [e.userId]: { ...e.rolls } } };
      break;
    case 'scene.engine':
      s.engine = e.on;
      break;
    case 'attack.made': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) {
        turn.actionUsed = true;
        turn.attacksMade += 1;
      }
      break;
    }
    case 'scene.backgrounded':
      s.background = e.art;
      break;
    case 'scene.heightPainted': {
      const { cols, rows } = heightGrid(s.map);
      const cells = (upgradeHeights(s.map, s.heights) ?? HEIGHT_CODE.middle.repeat(cols * rows)).split('');
      /* Events from before three levels name heights the old way (see heightCode). */
      const code = heightCode(e.level, e.levels !== 3) ?? HEIGHT_CODE.middle;
      /* Events from before heights went to 1 ft count in 5 ft squares. */
      const k = e.ft ?? LEGACY_HEIGHT_SQUARE;
      for (let y = e.y * k; y < Math.min(rows, (e.y + e.h) * k); y++)
        for (let x = e.x * k; x < Math.min(cols, (e.x + e.w) * k); x++) cells[y * cols + x] = code;
      s.heights = cells.join('');
      break;
    }
    case 'scene.flattened':
      s.heights = null;
      break;
    case 'fog.set':
      s.fog = { ...(s.fog ?? { paused: false, revealed: null }), on: e.on };
      break;
    case 'fog.paused':
      s.fog = { ...(s.fog ?? { on: false, revealed: null }), paused: e.paused };
      break;
    case 'fog.reset':
      if (s.fog) s.fog = { ...s.fog, revealed: null, epoch: (s.fog.epoch ?? 0) + 1 };
      break;
    case 'fog.revealed': {
      const f = s.fog ?? { on: true, paused: false, revealed: null };
      const revealed = e.z ? applyFogPatch(f.revealed, s.map, e.z) : applyFogRuns(f.revealed, s.map, e.runs ?? []);
      s.fog = { ...f, revealed };
      break;
    }
    case 'scene.lit':
      s.light = e.level;
      break;
    case 'timer.set':
      s.timer = structuredClone(e.timer);
      break;
    case 'timer.cleared':
      s.timer = null;
      break;
    case 'screen.fx':
    case 'piece.carried':
      break;
    case 'screen.dark':
      if (e.on) s.dark = true;
      else delete s.dark;
      break;
    case 'screen.gloom':
      if (e.on) s.gloom = { was: e.was ?? 'bright' };
      else delete s.gloom;
      break;
    case 'scene.paced':
      if (e.pct === 100) delete s.pace;
      else s.pace = e.pct;
      break;
    case 'gm.massed':
      break;
    case 'monster.scaled': {
      const m = s.monsters[e.targetId]!;
      Object.assign(m, structuredClone({ ac: e.ac, maxHp: e.maxHp, hp: e.hp, attacks: e.attacks, spellcasting: e.spellcasting }));
      if (e.steps) m.scaled = { steps: e.steps, base: structuredClone(e.base) };
      else delete m.scaled;
      break;
    }
    case 'shape.added':
      s.shapes = [...(s.shapes ?? []), structuredClone(e.shape)];
      s.shapeSeq = Math.max(s.shapeSeq ?? 0, Number(e.shape.id.slice(2)) || 0);
      break;
    case 'object.added':
      s.objects = [...(s.objects ?? []), structuredClone(e.object)];
      s.objectSeq = Math.max(s.objectSeq ?? 0, Number(e.object.id.slice(2)) || 0);
      break;
    case 'object.removed':
      s.objects = (s.objects ?? []).filter((x) => x.id !== e.id);
      break;
    case 'label.added':
      s.labels = [...(s.labels ?? []), structuredClone(e.label)];
      s.labelSeq = Math.max(s.labelSeq ?? 0, Number(e.label.id.slice(2)) || 0);
      break;
    case 'label.set':
      s.labels = (s.labels ?? []).map((x) => (x.id === e.id ? structuredClone(e.label) : x));
      break;
    case 'label.removed':
      s.labels = (s.labels ?? []).filter((x) => x.id !== e.id);
      break;
    case 'image.added':
      s.images = [...(s.images ?? [])];
      s.images.splice(e.at === undefined ? s.images.length : Math.min(e.at, s.images.length), 0, structuredClone(e.image));
      s.imageSeq = Math.max(s.imageSeq ?? 0, Number(e.image.id.slice(2)) || 0);
      break;
    case 'image.set': {
      const rest = (s.images ?? []).filter((x) => x.id !== e.id);
      const at = e.at === undefined ? (s.images ?? []).findIndex((x) => x.id === e.id) : e.at;
      rest.splice(at < 0 ? rest.length : Math.min(at, rest.length), 0, structuredClone(e.image));
      s.images = rest;
      break;
    }
    case 'image.removed':
      s.images = (s.images ?? []).filter((x) => x.id !== e.id);
      break;
    case 'area.struck': {
      /* Only this turn's marks matter. */
      const was = Object.entries(s.areaStruck?.[e.creatureId] ?? {}).filter(([, m]) => m === e.mark);
      s.areaStruck = { ...s.areaStruck, [e.creatureId]: { ...Object.fromEntries(was), [e.name]: e.mark } };
      break;
    }
    case 'zone.added':
      s.zones = [...(s.zones ?? []), structuredClone(e.zone)];
      break;
    case 'help.given': {
      s.helps = [...(s.helps ?? []), { ...e.help }];
      const turn = e.action ? s.combat?.turns[e.help.helperId] : undefined;
      if (turn) turn.actionUsed = true;
      break;
    }
    case 'help.ended':
      s.helps = (s.helps ?? []).filter((h) => h.id !== e.helpId);
      break;
    case 'braced': {
      const turn = combat().turns[e.creatureId]!;
      turn.braced = true;
      break;
    }
    case 'shape.changed': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'awareness.sensed': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      break;
    }
    case 'wind.caught': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'bonus.regained': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) {
        turn.bonusUsed = false;
        turn.fastHanded = true;
      }
      break;
    }
    case 'action.surged': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) {
        turn.actionUsed = false;
        turn.attacksMade = 0;
        turn.surged = true;
      }
      break;
    }
    case 'timeflux.started': {
      combat().turns[e.creatureId]!.actionUsed = true;
      break;
    }
    case 'dryads.summoned': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.bonusUsed = true;
      break;
    }
    case 'song.sung': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.actionUsed = true;
      break;
    }
    case 'whirlwind.started': {
      const turn = combat().turns[e.creatureId]!;
      /* The action is spent on it, with no attacks made by the Attack action: no Attack after it. */
      turn.actionUsed = true;
      break;
    }
    case 'zone.acted': {
      const turn = s.combat?.turns[e.casterId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'summon.acted': {
      const turn = s.combat?.turns[e.casterId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      if (turn && e.cost === 'action') turn.actionUsed = true;
      const t = s.tokens[e.summonId];
      if (!t) throw new Error(`summon.acted: unknown token ${e.summonId}`);
      t.pos = { ...e.to };
      break;
    }
    case 'zone.moved':
      s.zones = (s.zones ?? []).map((z) => (z.id === e.id ? { ...z, at: { ...e.at } } : z));
      break;
    case 'action.lost': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.actionUsed = true;
      break;
    }
    case 'zone.struck':
      s.zones = (s.zones ?? []).map((z) => (z.id === e.id ? { ...z, struck: { ...z.struck, [e.creatureId]: e.mark } } : z));
      break;
    case 'zone.removed':
      s.zones = (s.zones ?? []).filter((z) => z.id !== e.id);
      break;
    case 'object.set':
      s.objects = (s.objects ?? []).map((x) => (x.id === e.id ? { ...x, ...structuredClone(e.after) } : x));
      break;
    case 'shape.moved':
      s.shapes = (s.shapes ?? []).map((x) => (x.id === e.id ? { ...x, x: e.x, y: e.y } : x));
      break;
    case 'shape.removed':
      s.shapes = (s.shapes ?? []).filter((x) => x.id !== e.id);
      break;
    case 'scene.doorSet':
      s.doors = { ...(s.doors ?? {}), [e.door]: e.open };
      break;
    case 'token.placed':
      s.tokens[e.token.id] = structuredClone(e.token);
      s.tokenOrder = [...s.tokenOrder, e.token.id];
      if (e.monster) {
        s.monsters[e.token.id] = structuredClone(e.monster);
        const { base, n } = numbered(e.monster.name);
        s.nameCounts = { ...s.nameCounts, [base]: Math.max(s.nameCounts?.[base] ?? 0, n) };
      }
      break;
    case 'token.removed':
      delete s.tokens[e.tokenId];
      delete s.monsters[e.tokenId];
      s.tokenOrder = s.tokenOrder.filter((id) => id !== e.tokenId);
      if (s.areaStruck?.[e.tokenId] !== undefined) s.areaStruck = Object.fromEntries(Object.entries(s.areaStruck).filter(([id]) => id !== e.tokenId));
      if (s.helps?.some((h) => h.helperId === e.tokenId || h.targetId === e.tokenId))
        s.helps = s.helps.filter((h) => h.helperId !== e.tokenId && h.targetId !== e.tokenId);
      if (s.combat && e.combat) {
        s.combat.order = [...e.combat.order];
        s.combat.turnIndex = e.combat.turnIndex;
        delete s.combat.initiative[e.tokenId];
        delete s.combat.turns[e.tokenId];
        s.combat.surprised = s.combat.surprised.filter((id) => id !== e.tokenId);
      }
      if (s.combat) unguard(s.combat, e.tokenId);
      if (s.encounters)
        s.encounters = s.encounters.map((x) => ({
          ...x,
          monsters: x.monsters.filter((id) => id !== e.tokenId),
          characters: x.characters.filter((id) => id !== e.tokenId),
        }));
      break;
    case 'death.prompted':
      s.deathSave = { creatureId: e.creatureId, deadline: e.deadline };
      break;
    case 'death.done':
      s.deathSave = null;
      break;
    case 'attack.waiting':
      s.attackWait = structuredClone(e.wait);
      break;
    case 'attack.settled':
      s.attackWait = null;
      break;
    case 'cast.waiting':
      s.castWait = structuredClone(e.wait);
      break;
    case 'cast.settled':
      s.castWait = null;
      break;
    case 'initiative.prompted':
      s.initiative = structuredClone(e.wait);
      break;
    case 'initiative.rolled':
      if (s.initiative)
        s.initiative = {
          ...s.initiative,
          rolls: [...s.initiative.rolls, structuredClone(e.roll)],
          waiting: s.initiative.waiting.filter((id) => id !== e.roll.creatureId),
        };
      break;
    case 'combat.started':
      s.initiative = null;
      s.mode = 'combat';
      s.combat = {
        encounterId: e.encounterId ?? null,
        round: 1,
        turnIndex: 0,
        order: [...e.order],
        initiative: Object.fromEntries(e.rolls.map((r) => [r.creatureId, r.total])),
        turns: Object.fromEntries(e.order.map((id) => [id, freshTurn()])),
        surprised: [...e.surprised],
      };
      s.undo = [];
      break;
    case 'combat.joined': {
      const c = combat();
      c.order = [...e.order];
      c.turnIndex = e.turnIndex;
      c.initiative[e.creatureId] = e.total;
      c.turns[e.creatureId] = freshTurn();
      break;
    }
    case 'combat.left': {
      const c = combat();
      c.order = [...e.order];
      c.turnIndex = e.turnIndex;
      delete c.initiative[e.creatureId];
      delete c.turns[e.creatureId];
      c.surprised = c.surprised.filter((id) => id !== e.creatureId);
      unguard(c, e.creatureId);
      break;
    }
    case 'combat.reordered': {
      const c = combat();
      c.order = [...e.order];
      c.turnIndex = e.turnIndex;
      break;
    }
    case 'encounter.created':
      s.encounters = [...(s.encounters ?? []), structuredClone(e.encounter)];
      s.encounterSeq = Math.max(s.encounterSeq ?? 0, Number(e.encounter.id.slice(1)) || 0);
      break;
    case 'encounter.updated':
      s.encounters = (s.encounters ?? []).map((x) => (x.id === e.encounter.id ? structuredClone(e.encounter) : x));
      break;
    case 'encounter.deleted':
      s.encounters = (s.encounters ?? []).filter((x) => x.id !== e.encounterId);
      break;
    case 'combat.ended':
      s.mode = 'free';
      s.combat = null;
      s.pending = null;
      s.deathSave = null;
      s.attackWait = null;
      s.castWait = null;
      s.undo = [];
      break;
    case 'spell.repeated': {
      const turn = s.combat?.turns[e.casterId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      break;
    }
    case 'dance.started': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) {
        turn.bonusUsed = true;
        if (e.dance === 'ballet') turn.ballet = true;
      }
      break;
    }
    case 'dance.passed': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.dance === 'ballet') turn.danced = [...(turn.danced ?? []), e.targetId];
      if (turn && e.dance === 'tarantella') turn.tumbled = [...(turn.tumbled ?? []), e.targetId];
      break;
    }
    case 'verse.sung': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'mask.donned': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      break;
    }
    case 'font.used':
    case 'pet.called':
    case 'pet.dismissed': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'familiar.struck': {
      /* The master's attack, given up: as one made with the Attack action. */
      const turn = s.combat?.turns[e.creatureId];
      if (turn) {
        turn.actionUsed = true;
        turn.attacksMade += 1;
      }
      break;
    }
    case 'rewound':
    case 'wounds.borne':
    case 'healing.denied':
      break;
    case 'nova.burst':
    case 'hands.laid':
    case 'divine.sensed':
    case 'unholy.turned':
    case 'divinity.channeled':
    case 'offering.given': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.actionUsed = true;
      break;
    }
    case 'shadows.merged': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      break;
    }
    case 'raged': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'rage.stopped': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'rage.fed':
      if (s.combat) {
        const rest = (s.combat.fury ?? []).filter((id) => id !== e.creatureId);
        s.combat.fury = e.fed ? [...rest, e.creatureId] : rest;
      }
      break;
    case 'reckless.struck':
    case 'frenzy.struck':
      break;
    case 'weapon.effected': {
      const turn = s.combat?.turns[e.creatureId];
      if (!turn) break;
      turn.bonusUsed = true;
      if (e.slipFt) turn.slipFt = turn.movementUsedFt + e.slipFt;
      if (e.poised) turn.poised = e.poised;
      if (e.brace) turn.bracing = e.brace;
      break;
    }
    case 'brace.struck': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.braceHit = [...(turn.braceHit ?? []), e.targetId];
      break;
    }
    case 'defend.shifted': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.usedOnce = [...(turn.usedOnce ?? []), 'defending'];
      break;
    }
    case 'wounds.bled':
      break;
    case 'arc.leapt':
    case 'storm.called': {
      const turn = s.combat?.turns[e.creatureId];
      const key = e.type === 'arc.leapt' ? 'arc-strike' : 'eye-of-the-storm';
      if (turn) turn.usedOnce = [...(turn.usedOnce ?? []), key];
      break;
    }
    case 'storm.ridden': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'ram.struck': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.usedOnce = [...(turn.usedOnce ?? []), 'battering-ram'];
      break;
    }
    case 'sun.struck': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.usedOnce = [...(turn.usedOnce ?? []), 'sunstrike'];
      break;
    }
    case 'crossing.taken':
    case 'mist.walked':
    case 'stance.taken':
    case 'substance.used':
    case 'vanished':
    case 'aspect.taken':
    case 'swarm.called':
    case 'sun.flared': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'green.grown': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.usedOnce = [...(turn.usedOnce ?? []), 'green'];
      break;
    }
    case 'ghost.shot': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.usedOnce = [...(turn.usedOnce ?? []), 'ghost-shot'];
      break;
    }
    /* Multiattack Defense: marked on the attacker's turn, so it is gone when that turn ends. */
    case 'defense.braced': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.usedOnce = [...(turn.usedOnce ?? []), `braced:${e.targetId}`];
      break;
    }
    case 'swarm.commanded': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.usedOnce = [...(turn.usedOnce ?? []), 'hive', `hive:${e.swarmId}`];
      break;
    }
    case 'cleave.struck':
    case 'reap.struck': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.usedOnce = [...(turn.usedOnce ?? []), e.type === 'cleave.struck' ? 'cleave' : 'reap'];
      break;
    }
    case 'bash.struck': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.bonusUsed = true;
      break;
    }
    case 'sigil.kindled': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'shaft.nocked': {
      const turn = s.combat?.turns[e.creatureId];
      if (!turn) break;
      turn.nocked = { shots: [...e.shots], ...(e.fated ? { fated: true } : {}) };
      if (e.spent) turn.usedOnce = [...(turn.usedOnce ?? []), e.fated ? 'fated-shaft' : 'marked-shaft'];
      break;
    }
    case 'volley.loosed':
    case 'pin.pulled': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.actionUsed = true;
      break;
    }
    case 'waymark.linked': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.bonusUsed = true;
      break;
    }
    case 'sigil.released':
    case 'phoenix.rose':
    case 'stand.taken':
    case 'wounds.shared':
      break;
    case 'momentum.gained': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) {
        turn.movementUsedFt -= e.ft;
        turn.disengaged = true;
      }
      break;
    }
    case 'storm.surged':
    case 'stone.fell':
    case 'earth.shaken': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      break;
    }
    case 'intimidated': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.actionUsed = true;
      break;
    }
    case 'chain.bound': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.bonusUsed = true;
      break;
    }
    case 'glass.stepped':
    case 'weave.siphoned': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'reflection.shattered':
    case 'weave.charged':
    case 'weave.overflow':
    case 'weave.discharged':
      break;
    case 'mark.moved':
    case 'inspired': {
      const turn = s.combat?.turns[e.casterId];
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'reaction.used': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.reactionUsed = true;
      break;
    }
    case 'guard.set': {
      if (!s.combat) break;
      const guarding = { ...s.combat.guarding };
      if (e.allyId === null) delete guarding[e.creatureId];
      else guarding[e.creatureId] = e.allyId;
      s.combat.guarding = guarding;
      break;
    }
    case 'spell.cast': {
      const turn = s.combat?.turns[e.casterId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      if (turn && e.cost === 'reaction') turn.reactionUsed = true;
      break;
    }
    case 'save.prompted':
      s.prompts = [...s.prompts, structuredClone(e.prompt)];
      break;
    case 'dice.rolled':
      if (e.secret) {
        const { type: _t, ...roll } = e;
        s.secretRolls = [...(s.secretRolls ?? []), roll].slice(-20);
      }
      break;
    case 'roll.revealed':
      s.secretRolls = (s.secretRolls ?? []).filter((r) => r.rollId !== e.roll.rollId);
      break;
    case 'chat.said':
    case 'spell.shared':
    case 'feature.shared':
    case 'lore.shared':
      break;
    case 'feature.used': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      if (turn && e.cost === 'reaction') turn.reactionUsed = true;
      break;
    }
    case 'save.closed':
      s.prompts = s.prompts.filter((p) => p.id !== e.promptId);
      break;
    case 'turn.started': {
      const c = combat();
      c.round = e.round;
      c.turnIndex = e.turnIndex;
      c.turns[e.creatureId] = freshTurn();
      s.undo = [];
      break;
    }
    case 'surprise.ended':
      combat().surprised = combat().surprised.filter((id) => id !== e.creatureId);
      break;
    case 'moved': {
      const t = s.tokens[e.creatureId];
      if (!t) throw new Error(`moved: unknown token ${e.creatureId}`);
      t.pos = { ...e.path[e.path.length - 1]! };
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.movementUsedFt += e.costFt;
      break;
    }
    case 'teleported':
    case 'pushed': {
      const t = s.tokens[e.creatureId];
      if (!t) throw new Error(`${e.type}: unknown token ${e.creatureId}`);
      t.pos = { ...e.to };
      break;
    }
    case 'move.stopped':
      break;
    case 'stood': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.movementUsedFt += e.costFt;
      break;
    }
    case 'action.taken': {
      const turn = combat().turns[e.creatureId]!;
      if (e.free) {
        if (e.action === 'dash') turn.bonusDashed = true;
        if (e.action === 'disengage') turn.disengaged = true;
        break;
      }
      if (e.bonus) {
        turn.bonusUsed = true;
        if (e.action === 'dash') turn.bonusDashed = true;
        if (e.action === 'disengage') turn.disengaged = true;
        if (e.action === 'dodge') turn.dodging = true;
        break;
      }
      if (e.hasted) {
        turn.hasteUsed = true;
        if (e.action === 'dash') turn.hasteDashed = true;
        if (e.action === 'disengage') turn.disengaged = true;
        break;
      }
      turn.actionUsed = true;
      if (e.action === 'reload' && combat().singleLoaded) delete combat().singleLoaded![e.creatureId];
      if (e.action === 'dash') turn.dashed = true;
      if (e.action === 'dodge') turn.dodging = true;
      if (e.action === 'disengage') turn.disengaged = true;
      break;
    }
    case 'mind.stilled':
      if (e.action) combat().turns[e.creatureId]!.actionUsed = true;
      break;
    case 'missile.deflected':
    case 'fall.slowed':
      break;
    case 'bell.tolled':
      combat().turns[e.creatureId]!.tolled = true;
      break;
    case 'bell.pealed':
    case 'fangs.struck':
      if (e.action) combat().turns[e.creatureId]!.actionUsed = true;
      break;
    case 'venom.bit':
      if (!e.free && s.combat?.turns[e.creatureId]) s.combat.turns[e.creatureId]!.venomed = true;
      break;
    case 'bronze.rang':
    case 'moth.darted':
      break;
    case 'lantern.set':
      if (e.bonus) combat().turns[e.creatureId]!.bonusUsed = true;
      break;
    case 'lantern.flared':
      if (e.action) combat().turns[e.creatureId]!.actionUsed = true;
      break;
    case 'school.used': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      break;
    }
    case 'technique.set':
      combat().turns[e.creatureId]!.technique = e.technique;
      break;
    case 'sanctuary.balked': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn) turn.balked = [...(turn.balked ?? []), e.targetId];
      break;
    }
    case 'talent.used': {
      const turn = s.combat?.turns[e.creatureId];
      if (turn && e.cost === 'action') turn.actionUsed = true;
      if (turn && e.cost === 'bonus') turn.bonusUsed = true;
      if (turn && e.still) turn.braced = true;
      break;
    }
    case 'body.mended':
      if (e.action) combat().turns[e.creatureId]!.actionUsed = true;
      break;
    case 'flurry.begun': {
      const turn = combat().turns[e.creatureId]!;
      turn.bonusUsed = true;
      turn.flurry = 2;
      break;
    }
    case 'attack.rolled': {
      if (e.spellId) break;
      if (e.doubleLoaded) {
        const loads = (combat().singleLoaded ??= {});
        loads[e.attackerId] = [...(loads[e.attackerId] ?? []), e.doubleLoaded];
      }
      /* A summon (a bee swarm) has no turn of its own: its strikes spend nothing here. */
      const turn = combat().turns[e.attackerId];
      if (!turn) break;
      if (e.extras?.length) turn.usedOnce = [...(turn.usedOnce ?? []), ...e.extras];
      if (!e.reaction && !(turn.targets ?? []).includes(e.targetId)) turn.targets = [...(turn.targets ?? []), e.targetId];
      if (e.shots) delete turn.nocked;
      /* Flourish: the next attack roll took its bonus. */
      if (!e.reaction) delete turn.poised;
      if (e.reaction) turn.reactionUsed = true;
      else if (e.horde) turn.usedOnce = [...(turn.usedOnce ?? []), 'horde'];
      else if (e.whirlwind || e.ballet || e.cleave || e.ricochet || e.skewer || e.volley || e.talent) break;
      else if (e.followThrough) turn.followThrough = true;
      else if (e.flurry) turn.flurry = Math.max(0, (turn.flurry ?? 0) - 1);
      else if (e.hasted) turn.hasteUsed = true;
      else if (e.offHand || e.bonus || e.nock) turn.bonusUsed = true;
      else {
        turn.actionUsed = true;
        turn.attacksMade += 1;
      }
      break;
    }
    case 'save.rolled':
      break;
    case 'reaction.pending':
      s.pending = structuredClone(e.reaction);
      break;
    case 'reaction.answered':
      if (!s.pending || s.pending.id !== e.reactionId) throw new Error('answer for a closed reaction');
      s.pending.answers[e.creatureId] = structuredClone(e.answer);
      break;
    case 'reaction.resolved':
      s.pending = null;
      break;
    case 'token.set':
      Object.assign(s.tokens[e.targetId]!, structuredClone(e.after));
      break;
    case 'monster.set':
      Object.assign(s.monsters[e.targetId]!, structuredClone(e.after));
      break;
    case 'combat.set': {
      const c = combat();
      if (e.after.initiative !== undefined) c.initiative[e.targetId] = e.after.initiative;
      if (e.after.turn) Object.assign(c.turns[e.targetId]!, e.after.turn);
      c.order = [...e.order];
      c.turnIndex = e.turnIndex;
      break;
    }
    case 'action.checkpoint':
      s.undo = [...s.undo, structuredClone(e.entry)].slice(-UNDO_DEPTH);
      break;
    case 'action.undone': {
      const r = e.restore;
      for (const [id, t] of Object.entries(r.tokens)) {
        if (t) s.tokens[id] = structuredClone(t);
        else delete s.tokens[id];
      }
      for (const [id, m] of Object.entries(r.monsters)) {
        if (m) s.monsters[id] = structuredClone(m);
        else delete s.monsters[id];
      }
      if (r.tokenOrder) s.tokenOrder = [...r.tokenOrder];
      if ('combat' in r) s.combat = structuredClone(r.combat ?? null);
      if ('pending' in r) s.pending = structuredClone(r.pending ?? null);
      if (r.prompts) s.prompts = structuredClone(r.prompts);
      if (r.helps) s.helps = structuredClone(r.helps);
      s.undo = s.undo.slice(0, -1);
      break;
    }
    default: {
      const never: never = e;
      throw new Error(`unknown scene event ${(never as SceneLogEvent).type}`);
    }
  }
  s.version += 1;
}

/* ================================================================== */
/* Views: what the rules see.                                          */
/* ================================================================== */

/**
 * The actions a character's features give, played like spells (a
 * dragonborn's breath): held with its spells, each at DC 8 + Constitution
 * modifier + proficiency bonus. A character with no spells gets them alone.
 */
function withActions(sheet: CharacterSheet): Spellcasting | null {
  const sc = sheet.spellcasting ? structuredClone(sheet.spellcasting) : null;
  /* Ritual Casting (bard, cleric, druid, wizard): the ritual spells it knows or has prepared; a wizard's, all those in its spellbook. */
  if (sc) {
    const rituals = (sheet.castings ?? (sheet.casting ? [sheet.casting] : []))
      .filter((x) => RITUAL_LISTS.includes(x.list))
      .flatMap((x) => (x.prepares === 'spellbook' ? x.spellbook : [...x.prepared, ...x.always]))
      .filter((id) => spellEntry(id)?.ritual);
    if (rituals.length) sc.rituals = [...new Set(rituals)];
  }
  const actions = [...new Set(sheet.features.flatMap((f) => (f.data?.action ? [f.data.action] : [])))];
  if (!actions.length) return sc;
  const con = abilityMod(sheet.abilities.con);
  const own = { ability: 'con' as const, saveDc: 8 + sheet.profBonus + con, attackBonus: sheet.profBonus + con };
  const out: Spellcasting = sc ?? { ...own, casterLevel: sheet.level, spells: [], slots: Array(10).fill(0) };
  out.spells = [...new Set([...out.spells, ...actions])];
  out.bySpell = { ...out.bySpell, ...Object.fromEntries(actions.map((id) => [id, own])) };
  return out;
}

/** The class lists that cast rituals (Ritual Casting). */
const RITUAL_LISTS = ['bard', 'cleric', 'druid', 'wizard'];

/** A character's combat stats, straight from its sheet. */
export function characterStats(sheet: CharacterSheet): CreatureStats {
  return {
    name: sheet.name,
    creatureType: 'humanoid',
    sizeFt: SIZE_FT[sheet.size],
    ac: sheet.ac.value,
    armored: !!sheet.armorWorn,
    shielded: !!sheet.shield,
    maxHp: sheet.maxHp,
    speedFt: sheet.speedFt,
    abilities: sheet.abilities,
    profBonus: sheet.profBonus,
    saveProfs: sheet.saveProfs,
    initiativeBonus: sheet.initiative,
    attacksPerAction: sheet.attacksPerAction ?? 1,
    /* The weapon an attack is made with stays only where it has weapon effects (Overdraw), which go by it. */
    /* The weapon effects are 5e's: the Graywatch ruleset has talents in their place. */
    attacks: sheet.attacks.map(({ source, ...a }) => (!sheet.talents && weaponEffectsOf(source).length ? { ...a, source } : a)),
    resist: sheet.resist,
    immune: sheet.immune ?? [],
    vulnerable: [],
    conditionImmune: sheet.conditionImmune ?? [],
    spellcasting: withActions(sheet),
    ...(sheet.traits ? { traits: structuredClone(sheet.traits) } : {}),
    ...(sheet.talents ? { talents: sheet.talents } : {}),
    ...(sheet.darkvisionFt ? { darkvisionFt: sheet.darkvisionFt } : {}),
    ...(sheet.features.some((f) => f.id === 'ki' && f.uses) ? { kiMax: sheet.features.find((f) => f.id === 'ki')!.uses!.max } : {}),
    /* A cleric's or a paladin's Channel Divinity: one pool (Vitals.usesSpent['channel-divinity']). */
    ...(sheet.features.some((f) => (f.id === 'channel-divinity' || f.id === 'channel-divinity-paladin') && f.uses)
      ? {
          divinityMax: Math.max(
            ...sheet.features.filter((f) => (f.id === 'channel-divinity' || f.id === 'channel-divinity-paladin') && f.uses).map((f) => f.uses!.max),
          ),
        }
      : {}),
    ...(sheet.features.some((f) => f.id === 'bardic-inspiration' && f.uses)
      ? { inspirationMax: sheet.features.find((f) => f.id === 'bardic-inspiration' && f.uses)!.uses!.max }
      : {}),
    ...(sheet.features.some((f) => f.id === 'font-of-magic' && f.uses)
      ? { sorceryMax: sheet.features.find((f) => f.id === 'font-of-magic' && f.uses)!.uses!.max }
      : {}),
  };
}

/** A Fletchwarden's flare burns over this token: nothing in its light is hidden. */
function flareLit(w: World, t: Token, sizeFt: number): boolean {
  return (w.scene.zones ?? []).some((z) => z.shaft?.kind === 'flare' && z.at && Math.hypot(t.pos.x - z.at.x, t.pos.y - z.at.y) <= z.radiusFt + sizeFt / 2);
}

/** Does a slowing zone (Spirit Guardians) hold this token, an enemy of its caster? */
function zoneSlows(w: World, z: SpellZone, t: Token, sizeFt: number): boolean {
  return z.slows && zoneOpposes(w, z, t, sizeFt);
}

/** An aura of the other side holds this token: an enemy of its caster, within its radius. */
function zoneOpposes(w: World, z: SpellZone, t: Token, sizeFt: number): boolean {
  const caster = w.scene.tokens[z.casterId];
  if (!caster || caster === t || caster.side === t.side || caster.side === 'neutral' || t.side === 'neutral') return false;
  const o = z.at ?? caster.pos;
  return Math.hypot(t.pos.x - o.x, t.pos.y - o.y) <= z.radiusFt + sizeFt / 2;
}

/** A friendly aura (Mask of the Myrmidon) holds this token: on the caster's side, within its radius. */
function zoneHolds(w: World, z: SpellZone, t: Token, sizeFt: number): boolean {
  const caster = w.scene.tokens[z.casterId];
  if (!caster || caster.side !== t.side) return false;
  const o = z.at ?? caster.pos;
  return Math.hypot(t.pos.x - o.x, t.pos.y - o.y) <= z.radiusFt + sizeFt / 2;
}

/**
 * Wild Shape: a druid in a beast's body. The beast's Strength, Dexterity,
 * Constitution, size, AC, speed, attacks and hit points; the druid's mind,
 * features and proficiencies; the defences and senses of both.
 */
function beastBody<B extends CreatureStats & Vitals>(body: B, form: BeastForm): B {
  const def = monster(form.monsterId);
  if (!def) return body;
  const fly = otherSpeeds(def).flyFt;
  const union = <T>(a: readonly T[], b: readonly T[]) => [...new Set([...a, ...b])];
  return {
    ...body,
    creatureType: 'beast',
    sizeFt: SIZE_FT[def.size],
    ac: def.ac,
    armored: false,
    shielded: false,
    hp: form.hp,
    maxHp: form.maxHp,
    /* A flier goes the faster way, and over heights as a climber does. */
    speedFt: Math.max(def.speedFt, fly),
    abilities: { ...body.abilities, str: def.abilities.str, dex: def.abilities.dex, con: def.abilities.con },
    saveProfs: union(body.saveProfs, def.saveProfs),
    initiativeBonus: abilityMod(def.abilities.dex),
    attacksPerAction: def.attacksPerAction,
    attacks: structuredClone(def.attacks),
    resist: union(body.resist, def.resist),
    immune: union(body.immune, def.immune),
    vulnerable: union(body.vulnerable, def.vulnerable),
    conditionImmune: union(body.conditionImmune, def.conditionImmune),
    ...(def.darkvisionFt && def.darkvisionFt > (body.darkvisionFt ?? 0) ? { darkvisionFt: def.darkvisionFt } : {}),
    traits: { ...(body.traits ?? {}), ...(def.packTactics ? { packTactics: true } : {}), ...(fly ? { beastFlier: true } : {}) },
  };
}

/** The talents ruleset: what the effects on a creature, and those near it, do to its body (creatureOf adds it). */
function talentBody(w: World, t: Token, body: CreatureStats, active: CreatureEffect[]) {
  const mods = active.flatMap((fx) => (fx.mods.talent ? [fx.mods.talent] : []));
  const near: { talents?: TalentStats; ft: number }[] = [];
  let halved = false;
  for (const o of Object.values(w.scene.tokens)) {
    const ch = o === t || o.kind !== 'character' ? undefined : w.characters[o.id];
    if (!ch?.live || !ch.sheet || ch.live.hp <= 0 || ch.live.death.dead) continue;
    const gap = Math.hypot(t.pos.x - o.pos.x, t.pos.y - o.pos.y) - (body.sizeFt + SIZE_FT[ch.sheet.size]) / 2 + 2.5;
    if (o.side === t.side) near.push({ talents: ch.sheet.talents, ft: gap });
    /* Hedge of Points: no way through but slowly. */
    else if (gap <= Math.max(5, ...ch.sheet.attacks.map((a) => (a.kind === 'melee' ? (a.reachFt ?? 5) : 0)))) {
      const held = (ch.live.effects ?? []).some((fx) => fx.mods.talent?.hedge && (fx.endsAt === null || fx.endsAt > w.scene.clock));
      if (held && o.side !== 'neutral' && t.side !== 'neutral') halved = true;
    }
  }
  const reach = Math.max(0, ...mods.map((m) => m.reach ?? 0));
  return {
    ac: body.shielded && mods.some((m) => m.unshielded) ? -SHIELD.ac : 0,
    speed: mods.some((m) => m.nimble) ? (body.talents?.slowFt ?? 0) : 0,
    halved,
    saves: talentSaves(near, { talents: body.talents, effects: active }).bonus,
    attacks: reach ? body.attacks.map((a) => (a.kind === 'melee' ? { ...a, reachFt: (a.reachFt ?? 5) + reach } : a)) : null,
  };
}

/**
 * The creature standing on token `id`: the token joined with its monster or
 * character and its turn state. Read-only; never mutate the result.
 */
export function creatureOf(w: World, id: string): Creature | null {
  const t = w.scene.tokens[id];
  if (!t) return null;
  let body: Omit<
    Creature,
    | 'id'
    | 'kind'
    | 'side'
    | 'pos'
    | 'hidden'
    | 'art'
    | 'light'
    | 'inCombat'
    | 'initiative'
    | 'surprised'
    | 'turn'
    | 'concentratingOn'
    | 'attackDice'
    | 'saveDice'
    | 'outlined'
    | 'glowing'
    | 'slowed'
    | 'climbing'
    | 'guided'
    | 'resize'
    | 'weakened'
    | 'hasted'
    | 'lethargic'
  >;
  if (t.kind === 'monster') {
    const m = w.scene.monsters[id];
    if (!m) throw new Error(`token ${id} has no monster`);
    const { id: _id, sourceRef: _ref, ...rest } = m;
    body = {
      ...rest,
      maxHp: rest.maxHp + effectMaxHp(rest.effects),
      slotsUsed: rest.slotsUsed ?? freshSlots(),
      effects: rest.effects ?? [],
      concentration: rest.concentration ?? null,
    };
  } else {
    const ch = w.characters[id];
    if (!ch?.sheet || !ch.live) throw new Error(`character ${id} is on the scene but not loaded`);
    const { hitDice: _hd, ...vitals } = ch.live;
    body = {
      ...characterStats(ch.sheet),
      ...vitals,
      slotsUsed: vitals.slotsUsed ?? freshSlots(),
      effects: vitals.effects ?? [],
      concentration: vitals.concentration ?? null,
      maxHp: ch.sheet.maxHp + (vitals.maxHpBonus ?? 0) + effectMaxHp(vitals.effects),
      controller: ch.ownerId,
    };
    if (vitals.form) body = beastBody(body, vitals.form);
  }
  const c = w.scene.combat;
  const inCombat = !!c && c.order.includes(id);
  /* Effects that have run out but not yet been taken away (the creature was elsewhere when time passed) no longer count. */
  const active = body.effects.filter((fx) => fx.endsAt === null || fx.endsAt > w.scene.clock);
  const mods = active.map((fx) => fx.mods);
  const has = (k: 'outlined' | 'glowing' | 'slowed' | 'climbing' | 'guided' | 'weakened' | 'hasted' | 'lethargic' | 'stifled') => mods.some((m) => m[k]);
  /* Mage Armor: a better unarmored base, never over armor. Then flat bonuses (Haste). */
  const talonMod = mods.find((m) => m.talons)?.talons;
  const talons: Creature['attacks'][number] | null = talonMod
    ? {
        id: 'talons',
        name: "Hawk's Talons",
        kind: 'melee',
        toHit: talonMod.toHit,
        reachFt: 5,
        damage: [{ dice: '1d8', bonus: talonMod.bonus, type: 'slashing' }],
      }
    : null;
  /* A paladin's auras (and a Hearth cleric's Banked Coals), over its own side within reach, while it is conscious. */
  const aura = paladinAuras(w, t, body.sizeFt);
  let ac = body.ac;
  const base = Math.max(0, ...mods.map((m) => m.acBase ?? 0));
  if (base && !body.armored) ac = Math.max(ac, base + Math.floor((body.abilities.dex - 10) / 2) + (body.shielded ? 2 : 0));
  ac += mods.reduce((n, m) => n + (m.acBonus ?? 0), 0);
  /* Shieldwall: a Defender beside it (or itself one), +2. */
  const guarded = defenders(w, t, body.sizeFt);
  if (guarded.wall) ac += 2;
  /* A Warding Glyph (an Abjurer's): its side standing in it, more AC and on saves. */
  const glyph = Math.max(0, ...(w.scene.zones ?? []).filter((z) => z.glyph && zoneHolds(w, z, t, body.sizeFt)).map((z) => z.glyph!));
  ac += glyph;
  if (aura.hearth) ac += 2;
  /* Barkskin: a floor, whatever else it wears. */
  ac = Math.max(ac, ...mods.map((m) => m.acMin ?? 0));
  /* Longstrider adds first, so Haste doubles it too. */
  /* Fly: its flying speed, when that is the faster way to go. */
  const walk = Math.max(body.speedFt, ...mods.map((m) => m.flyFt ?? 0)) + mods.reduce((n, m) => n + (m.speedBonus ?? 0), 0);
  let speedFt = has('lethargic') ? 0 : mods.reduce((n, m) => n * (m.speedTimes ?? 1), walk);
  /* The talents ruleset: what talents and conditions do to its shield, its speed, its reach and its saves. */
  const gw = w.scene.ruleset === 'talents' ? talentBody(w, t, body, active) : null;
  if (gw) {
    ac += gw.ac;
    speedFt = gw.halved ? Math.floor((speedFt + gw.speed) / 2) : speedFt > 0 ? Math.max(0, speedFt + gw.speed) : speedFt;
  }
  const darkvisionFt = Math.max(body.darkvisionFt ?? 0, ...mods.map((m) => m.darkvisionFt ?? 0));
  let resist = mods.some((m) => m.resist?.length) ? [...new Set([...body.resist, ...mods.flatMap((m) => m.resist ?? [])])] : body.resist;
  /* Spirit Guardians: an enemy standing among the spirits moves at half speed. */
  /* Hold the Breach: an enemy near a raging Siegebreaker, too. */
  /* Anchor: an enemy beside a Defender, too. */
  if ((w.scene.zones ?? []).some((z) => zoneSlows(w, z, t, body.sizeFt)) || breachHolds(w, t, body.sizeFt) || guarded.anchored)
    speedFt = Math.floor(speedFt / 2);
  /* Staked: nowhere to go until it pulls free. */
  const pinned = Math.max(0, ...mods.map((m) => m.pinned ?? 0));
  if (pinned) speedFt = 0;
  /* A Channel Weaver's static: enemies inside take no reactions and hold concentration less surely. */
  const stifles = (w.scene.zones ?? []).filter((z) => z.stifles && zoneOpposes(w, z, t, body.sizeFt));
  /* Mask of the Myrmidon: the bard's side, standing in it, blessed and hitting harder. */
  const rallies = (w.scene.zones ?? []).filter((z) => z.rally && zoneHolds(w, z, t, body.sizeFt));
  const rallyDice = rallies.map((z) => ({ effectId: z.id, dice: '1d4' }));
  /* College of Song: the verses its side's bards sing around it. */
  const verses = [...new Set((w.scene.zones ?? []).filter((z) => z.verse && zoneHolds(w, z, t, body.sizeFt)).map((z) => z.verse!))];
  if (verses.includes('swiftness') && speedFt > 0) speedFt += 10;
  const advSaves = mods.flatMap((m) => m.saveAdvantage ?? []);
  const wards = [...(mods.some((m) => m.heroism) || aura.courage ? (['frightened'] as const) : []), ...(aura.devotion ? (['charmed'] as const) : [])].filter(
    (k) => !body.conditionImmune.includes(k),
  );
  const resolve = verses.includes('resolve');
  /* Rage: Strength checks with advantage (its saves come with saveAdvantage). Mindless Rage: no charm or fear, and what there is waits. */
  const advChecks = mods.flatMap((m) => m.checkAdvantage ?? []);
  const rage = mods.find((m) => m.rage !== undefined)?.rage;
  const mindless = rage !== undefined && !!body.traits?.mindlessRage;
  if (aura.shackled && !resist.includes('necrotic')) resist = [...resist, 'necrotic'];
  if (aura.hearth && !resist.includes('fire')) resist = [...resist, 'fire'];
  /* Living Conductor: raging, the storm runs through it. */
  if (rage !== undefined && body.traits?.livingConductor) resist = [...new Set([...resist, 'lightning' as const, 'thunder' as const])];
  /* Noon Heat: raging, fire does not burn it. */
  if (rage !== undefined && body.traits?.noonHeat && !resist.includes('fire')) resist = [...resist, 'fire'];
  const traits =
    advSaves.length || resolve || advChecks.length || aura.holy
      ? {
          ...(body.traits ?? {}),
          ...(advChecks.length ? { checkAdvantage: [...(body.traits?.checkAdvantage ?? []), { abilities: advChecks, source: 'Rage' }] } : {}),
          saveAdvantage: [
            ...(body.traits?.saveAdvantage ?? []),
            ...(advSaves.length ? [{ abilities: advSaves, source: 'spell' }] : []),
            ...(aura.holy ? [{ vs: 'magic' as const, source: 'Holy Avenger' }] : []),
            ...(resolve
              ? [
                  { vs: 'frightened' as const, source: 'Verse of Resolve' },
                  { vs: 'charmed' as const, source: 'Verse of Resolve' },
                ]
              : []),
          ],
        }
      : body.traits;
  return {
    ...body,
    ac,
    speedFt,
    resist,
    ...(darkvisionFt ? { darkvisionFt } : {}),
    ...(traits ? { traits } : {}),
    outlined: has('outlined'),
    glowing: has('glowing') || flareLit(w, t, body.sizeFt),
    slowed: has('slowed'),
    ...(has('stifled') || stifles.length ? { stifled: true } : {}),
    ...(stifles.length ? { frayed: true } : {}),
    /* A flier goes over ledges and heights as a climber does. */
    climbing: has('climbing') || mods.some((m) => m.flyFt) || !!traits?.monk?.wallRun || !!traits?.beastFlier,
    guided: has('guided'),
    resize: mods.find((m) => m.resize)?.resize ?? null,
    /* Enlarged: twice the size; reduced: half, though nothing goes under a 5 ft square. */
    sizeFt: mods.some((m) => m.resize === 'enlarge')
      ? body.sizeFt * 2
      : mods.some((m) => m.resize === 'reduce') && body.sizeFt > 5
        ? body.sizeFt / 2
        : body.sizeFt,
    /* Heroism, Aura of Courage: no fear. Aura of Devotion: no charm. Mindless Rage: neither, and those it has are held off. */
    ...(wards.length || mindless
      ? { conditionImmune: [...new Set([...body.conditionImmune, ...wards, ...(mindless ? (['charmed', 'frightened'] as const) : [])])] }
      : {}),
    ...(mindless ? { conditions: body.conditions.filter((k) => k !== 'charmed' && k !== 'frightened') } : {}),
    ...(rage !== undefined ? { raging: rage } : {}),
    ...(mods.some((m) => m.frenzied) ? { frenzied: true } : {}),
    ...(mods.some((m) => m.reckless) ? { reckless: true } : {}),
    ...(mods.some((m) => m.exposed) ? { exposed: true } : {}),
    ...(aura.save || glyph || gw?.saves ? { auraSave: aura.save + glyph + (gw?.saves ?? 0) } : {}),
    weakened: has('weakened'),
    hasted: has('hasted'),
    lethargic: has('lethargic'),
    ...(mods.some((m) => m.blurred) ? { blurred: true } : {}),
    ...(mods.some((m) => m.swimming) ? { swimming: true } : {}),
    ...(mods.some((m) => m.dazzled) ? { dazzled: true } : {}),
    ...(mods.some((m) => m.readBy) ? { readBy: mods.flatMap((m) => (m.readBy ? [m.readBy] : [])) } : {}),
    ...(mods.some((m) => m.seenBy) ? { seenBy: mods.flatMap((m) => (m.seenBy ? [m.seenBy] : [])) } : {}),
    ...(mods.some((m) => m.edge) ? { edge: true } : {}),
    ...(mods.some((m) => m.ward) ? { warded: true } : {}),
    ...(mods.some((m) => m.rattled) ? { rattled: true } : {}),
    ...(mods.some((m) => m.lastStand) ? { lastStand: true } : {}),
    /* Hawk's Talons: a talon attack beside its own. */
    ...(talons ? { attacks: [...body.attacks, talons] } : {}),
    ...(gw?.attacks ? { attacks: gw.attacks } : {}),
    ...(pinned ? { pinned } : {}),
    ...(mods.some((m) => m.sigil) ? { sigils: mods.filter((m) => m.sigil).map((m) => m.sigil!) } : {}),
    ...(mods.some((m) => m.retaliate) ? { fireShield: mods.find((m) => m.retaliate)!.retaliate!.type } : {}),
    ...(mods.some((m) => m.weaponBonus) ? { weaponBonus: Math.max(...mods.map((m) => m.weaponBonus ?? 0)) } : {}),
    ...(mods.some((m) => m.weaponToHit) ? { weaponToHit: Math.max(...mods.map((m) => m.weaponToHit ?? 0)) } : {}),
    ...(mods.some((m) => m.defending) ? { defending: Math.max(...mods.map((m) => m.defending ?? 0)) } : {}),
    id,
    kind: t.kind,
    side: t.side,
    pos: t.pos,
    hidden: t.hidden,
    /* A character's token shows the character's own picture, whatever map it is on. */
    /* In a beast's shape (Wild Shape), the beast's picture. */
    art: (body.form ? MONSTER_ART[body.form.monsterId] : undefined) ?? (t.kind === 'character' ? w.characters[id]?.portrait : t.art) ?? null,
    /* Noon Heat: raging, it blazes like a torch. */
    light: t.light ?? (rage !== undefined && body.traits?.noonHeat ? 'torch' : null) ?? (mods.some((m) => m.lantern) ? 'inner-lantern' : null),
    inCombat,
    initiative: c?.initiative[id] ?? null,
    surprised: c?.surprised.includes(id) ?? false,
    turn: (inCombat && c!.turns[id]) || freshTurn(),
    concentratingOn: body.concentration?.effectId ?? null,
    attackDice: [...active.filter((fx) => fx.mods.attackDice).map((fx) => ({ effectId: fx.id, dice: fx.mods.attackDice! })), ...rallyDice],
    saveDice: [...active.filter((fx) => fx.mods.saveDice).map((fx) => ({ effectId: fx.id, dice: fx.mods.saveDice! })), ...rallyDice],
    ...(rallies.length ? { rallied: Math.max(...rallies.map((z) => z.rally!)) } : {}),
    ...(verses.length ? { verses } : {}),
    ...(mods.some((m) => m.waltz) ? { waltzing: true } : {}),
    ...(mods.some((m) => m.lantern) ? { lanternLit: true } : {}),
    ...(mods.some((m) => m.drawnTo) ? { drawnTo: mods.find((m) => m.drawnTo)!.drawnTo } : {}),
    ...(mods.some((m) => m.tumbling) ? { tumbling: true } : {}),
    ...guards(w, id),
    ...((w.scene.helps ?? []).some((h) => h.targetId === id) ? { helps: (w.scene.helps ?? []).filter((h) => h.targetId === id) } : {}),
  };
}

/** Hold the Breach: a raging, conscious Siegebreaker of the other side stands within 10 ft of this token. */
function breachHolds(w: World, t: Token, sizeFt: number): boolean {
  if (t.side === 'neutral') return false;
  return w.scene.tokenOrder.some((id) => {
    const p = w.scene.tokens[id];
    const ch = p?.kind === 'character' ? w.characters[id] : undefined;
    if (!p || p === t || !ch?.sheet?.traits?.holdBreach || !ch.live || p.side === t.side || p.side === 'neutral') return false;
    if (ch.live.hp <= 0 || ch.live.conditions.includes('unconscious') || !ch.live.effects.some((fx) => fx.mods.rage !== undefined)) return false;
    return withinFt({ pos: p.pos, sizeFt: SIZE_FT[ch.sheet.size] }, { pos: t.pos, sizeFt }, 10);
  });
}

/** Whom it guards, and who guards it (guard.set), each with whether the guard stands close enough to step in. */
function guards(w: World, id: string): Pick<Creature, 'guarding' | 'guardedBy'> {
  const picks = w.scene.combat?.guarding;
  if (!picks) return {};
  const at = (who: string) => {
    const t = w.scene.tokens[who];
    if (!t) return null;
    const ch = t.kind === 'character' ? w.characters[who] : undefined;
    return { pos: t.pos, sizeFt: ch?.sheet ? SIZE_FT[ch.sheet.size] : (w.scene.monsters[who]?.sizeFt ?? 5), ch };
  };
  const near = (guard: string, ally: string) => {
    const g = at(guard);
    const a = at(ally);
    return !!g && !!a && !!g.ch?.live && g.ch.live.hp > 0 && withinFt(g, a, 5);
  };
  const by = Object.keys(picks)
    .filter((g) => picks[g] === id && !!w.scene.tokens[g])
    .map((g) => ({ id: g, name: w.characters[g]?.sheet?.traits?.guard?.name ?? 'Guard', near: near(g, id) }));
  const ally = picks[id];
  const kept = ally !== undefined ? w.scene.tokens[ally] : undefined;
  return {
    ...(kept && ally !== undefined
      ? { guarding: { id: ally, name: w.characters[ally]?.sheet?.name ?? w.scene.monsters[ally]?.name ?? 'an ally', near: near(id, ally) } }
      : {}),
    ...(by.length ? { guardedBy: by } : {}),
  };
}

/**
 * The conscious Defenders by a token: `wall`, it is one or stands within 5 ft
 * of one on its side (Shieldwall); `anchored`, it stands within 5 ft of one
 * of the other side (Anchor), or of a Sigil Knight with Rime lit.
 */
function defenders(w: World, t: Token, sizeFt: number): { wall: boolean; anchored: boolean } {
  const out = { wall: false, anchored: false };
  if (t.side === 'neutral') return out;
  for (const id of w.scene.tokenOrder) {
    const p = w.scene.tokens[id];
    const ch = p?.kind === 'character' ? w.characters[id] : undefined;
    const d = ch?.sheet?.traits?.defender;
    /* The Rime sigil: a Sigil Knight's ground goes hard for its foes, as a Defender's does. */
    const rime = !!ch?.sheet?.traits?.sigilKnight && !!ch.live?.effects.some((fx) => fx.mods.sigil === 'rime');
    if (!p || !(d || rime) || !ch?.live || p.side === 'neutral' || ch.live.hp <= 0 || ch.live.conditions.includes('unconscious')) continue;
    const near = p === t || withinFt({ pos: p.pos, sizeFt: SIZE_FT[ch.sheet!.size] }, { pos: t.pos, sizeFt }, 5);
    if (!near) continue;
    if (p.side === t.side) out.wall ||= !!d;
    else out.anchored = true;
  }
  return out;
}

/** The auras of the paladins on a token's side whose reach it stands in: the best Aura of Protection, and whether Courage or Devotion covers it. */
function paladinAuras(
  w: World,
  t: Token,
  sizeFt: number,
): { save: number; courage: boolean; devotion: boolean; shackled: boolean; holy: boolean; hearth: boolean } {
  const out = { save: 0, courage: false, devotion: false, shackled: false, holy: false, hearth: false };
  if (t.side === 'neutral') return out;
  for (const id of w.scene.tokenOrder) {
    const p = w.scene.tokens[id];
    const ch = p?.kind === 'character' ? w.characters[id] : undefined;
    const tr = ch?.sheet?.traits;
    if (!p || !tr || !ch?.live || p.side !== t.side || ch.live.hp <= 0 || ch.live.conditions.includes('unconscious')) continue;
    const from = { pos: p.pos, sizeFt: SIZE_FT[ch.sheet!.size] };
    const a = tr.auras;
    if (a && withinFt(from, { pos: t.pos, sizeFt }, a.rangeFt)) {
      out.save = Math.max(out.save, a.protection ?? 0);
      out.courage ||= !!a.courage;
      out.devotion ||= !!a.devotion;
    }
    /* A Holy Avenger drawn: its bearer and its side within it save against magic with advantage. */
    if (tr.holyAura && withinFt(from, { pos: t.pos, sizeFt }, tr.holyAura.rangeFt)) out.holy = true;
    /* Aura of Shackles: the knight and its side within it resist necrotic. */
    if (tr.shackles && withinFt(from, { pos: t.pos, sizeFt }, tr.shackles.rangeFt)) out.shackled = true;
    /* Banked Coals (Hearth Domain): the cleric and its side within 10 ft resist fire and have +2 AC. */
    if (tr.hearth?.guard && withinFt(from, { pos: t.pos, sizeFt }, 10)) out.hearth = true;
  }
  return out;
}

export function boardOf(w: World): Board {
  if (!w.map || w.map.id !== w.scene.map.id) throw new Error(`map ${w.scene.map.id} is not loaded`);
  const creatures: Record<string, Creature> = {};
  for (const id of w.scene.tokenOrder) creatures[id] = creatureOf(w, id)!;
  const map = withDoors(w.map, w.scene.doors);
  return {
    map,
    creatures,
    heights: upgradeHeights(w.map, w.scene.heights),
    /* Lights placed of old, and the pieces that give light. */
    objects: w.scene.images?.some((m) => m.light) ? [...(w.scene.objects ?? []), ...pieceLights(map, w.scene.images)] : (w.scene.objects ?? []),
    zones: w.scene.zones ?? [],
    areas: (w.scene.images ?? []).filter((m) => m.effect),
  };
}

/** Character ids standing in the scene. */
export function sceneCharacterIds(s: SceneState): string[] {
  return s.tokenOrder.filter((id) => s.tokens[id]?.kind === 'character');
}

/**
 * Characters off this scene that an effect links to it: targets of a
 * concentration held here, casters of effects held here, and so on through
 * the characters already given (those not given cannot be followed yet). A
 * command can reach any of them, so the server loads them with the scene,
 * repeating until the set stops growing.
 */
export function linkedCharacterIds(s: SceneState, characters: Record<string, CharacterState>): string[] {
  const here = new Set(sceneCharacterIds(s));
  const out = new Set<string>();
  const queue: Vitals[] = [...Object.values(s.monsters)];
  for (const id of here) if (characters[id]?.live) queue.push(characters[id]!.live!);
  const add = (r: CreatureRef) => {
    if (r.sceneId !== null || here.has(r.id) || out.has(r.id)) return;
    out.add(r.id);
    const v = characters[r.id]?.live;
    if (v) queue.push(v);
  };
  while (queue.length) {
    const v = queue.pop()!;
    for (const t of v.concentration?.targets ?? []) add(t);
    for (const fx of v.effects ?? []) if (fx.concentration) add(fx.caster);
  }
  return [...out].sort();
}
