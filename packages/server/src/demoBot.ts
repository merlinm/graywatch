/*
 * The demo battle's autoplay: simple rules, no cleverness. It plays the
 * side the account does not: as a player, the rest of the party and the
 * raiders; as the GM, the whole party. Every step is one intent, tried on a
 * copy of the scene first (decideScene) so it never sends what the engine
 * would refuse, and the runner sends them one at a time, a beat apart, so a
 * person can follow the play.
 */

import {
  boardOf,
  creatureOf,
  decideScene,
  distanceFt,
  withinFt,
  findPath,
  isAlive,
  isHostile,
  isIncapacitated,
  lightCells,
  lineOfEffect,
  meleeAcross,
  movementBudget,
  occupantsAt,
  partySight,
  rangeOf,
  seededRng,
  seenBoard,
  SPELLS,
  targetCount,
  walkCosts,
  type Actor,
  type Attack,
  type Board,
  type Cell,
  type Creature,
  type SceneIntent,
  type SpellDef,
  type World,
} from '@graywatch/engine';
import type pg from 'pg';
import { backingOff, talentHelp, talentOptions } from './talentBot';
import { loadMap, loadScene, openSession, submitSceneIntent } from './store';

/** Who the bot is on a scene, and which creatures it plays. */
export interface BotSeat {
  actor: Actor;
  /** True for a creature the bot plays. */
  plays(c: Creature): boolean;
}

const SPELL = new Map(SPELLS.map((s) => [s.id, s]));
const spellNamed = (c: Creature, name: string): SpellDef | null => {
  const id = c.spellcasting?.spells.find((s) => s.endsWith(`:${name}`));
  return (id && SPELL.get(id)) || null;
};

/** Average of dice like "2d6" (or "3"). */
export function avgDice(dice: string): number {
  let sum = 0;
  for (const part of dice.split('+')) {
    const m = /^\s*(\d*)d(\d+)\s*$/.exec(part);
    if (m) sum += (Number(m[1] || 1) * (Number(m[2]) + 1)) / 2;
    else if (/^\s*\d+\s*$/.test(part)) sum += Number(part);
  }
  return sum;
}

const hitChance = (toHit: number, ac: number) => Math.min(0.95, Math.max(0.05, (21 - (ac - toHit)) / 20));

/** The lowest slot level of `level` or above with a slot left; 0 for cantrips; null: none left. */
function slotFor(c: Creature, level: number): number | null {
  if (level === 0) return 0;
  const sc = c.spellcasting;
  if (!sc) return null;
  for (let l = level; l < sc.slots.length; l++) if ((sc.slots[l] ?? 0) - (c.slotsUsed?.[l] ?? 0) > 0) return l;
  return null;
}

/** One way to hurt a foe this turn: how far it reaches and what it is worth. */
export interface Option {
  rangeFt: number;
  melee: boolean;
  /** The intent against this target (others, for spells with more targets). */
  intent(target: Creature, foes: Creature[]): SceneIntent;
  value(target: Creature): number;
}

function attackOption(c: Creature, a: Attack): Option {
  const per = a.damage.reduce((s, d) => s + avgDice(d.dice) + d.bonus, 0);
  const left = c.turn.attacksMade > 0 ? c.attacksPerAction - c.turn.attacksMade : c.attacksPerAction;
  return {
    rangeFt: a.kind === 'melee' ? (a.reachFt ?? 5) : (a.rangeFt?.[0] ?? 30),
    melee: a.kind === 'melee',
    intent: (t) => ({ type: 'attack', attackerId: c.id, targetId: t.id, attackId: a.id }),
    value: (t) => per * hitChance(a.toHit, t.ac) * left,
  };
}

function spellOption(c: Creature, sp: SpellDef): Option | null {
  if (sp.castingTime !== 'action' || c.turn.attacksMade > 0) return null;
  const slot = slotFor(c, sp.level);
  if (slot === null) return null;
  const t = sp.target;
  if (t.kind !== 'creatures' && t.kind !== 'darts') return null;
  const step = sp.steps.find((s) => s.op === 'attack' || s.op === 'save' || s.op === 'damage');
  if (!step || !('damage' in step) || !step.damage?.length) return null;
  const n = targetCount(sp, slot || sp.level);
  const dmg = step.damage.reduce((s, d) => s + avgDice(d.dice) + (d.bonus ?? 0), 0);
  const sc = c.spellcasting!;
  /* Slots are worth keeping a little: a cantrip that does nearly as much wins. */
  const thrift = sp.level === 0 ? 1 : 0.85;
  return {
    rangeFt: Math.max(5, rangeOf(sp)),
    melee: rangeOf(sp) <= 5,
    intent: (target, foes) => {
      const others = foes.filter((f) => f.id !== target.id && distanceFt(c, f) <= rangeOf(sp));
      const targets = t.kind === 'darts' || n === 1 ? Array(n).fill(target.id) : [target.id, ...others.map((f) => f.id)].slice(0, n);
      while (targets.length < n && !(t.kind === 'creatures' && t.upTo)) targets.push(target.id);
      return { type: 'cast', casterId: c.id, spellId: sp.id, ...(slot ? { slot } : {}), targets };
    },
    value: (target) => {
      const each = step.op === 'attack' ? hitChance(sc.attackBonus, target.ac) : step.op === 'save' ? 0.6 : 1;
      return dmg * each * (t.kind === 'darts' ? n : 1) * thrift;
    },
  };
}

const foesOf = (board: Board, c: Creature) =>
  Object.values(board.creatures).filter((o) => isHostile(c, o) && isAlive(o) && !o.hidden && o.hp > 0 && o.inCombat !== false);
const alliesOf = (board: Board, c: Creature) => Object.values(board.creatures).filter((o) => o.side === c.side && isAlive(o) && !o.hidden);

/**
 * The bot's next intent on this scene, or null when it has nothing to do
 * (not its turn, or waiting on a person). `refused`: intents the server
 * turned down this turn (by key), not to be tried again.
 */
export function botStep(world: World, seat: BotSeat, refused: ReadonlySet<string> = new Set()): SceneIntent | null {
  const s = world.scene;
  const ctx = { actor: seat.actor, rng: seededRng(7), now: Date.now() };
  const fine = (intent: SceneIntent) => {
    if (refused.has(intentKey(intent))) return false;
    const r = decideScene(world, intent, ctx);
    return r.ok || r.error.code === 'reaction_pending' || r.error.code === 'save_pending';
  };
  const mine = (id: string) => {
    const c = creatureOf(world, id);
    return c && seat.plays(c) ? c : null;
  };

  /* Off-turn: reactions asked of its creatures (always taken), saves and death saves. */
  const p = s.pending;
  if (p)
    for (const id of p.reactors) {
      if (p.answers[id] || !mine(id)) continue;
      const take: SceneIntent = { type: 'reaction.respond', reactionId: p.id, creatureId: id, take: true };
      return fine(take) ? take : { type: 'reaction.respond', reactionId: p.id, creatureId: id, take: false };
    }
  for (const q of s.prompts) if (mine(q.creatureId)) return { type: 'save.roll', promptId: q.id };
  if (s.deathSave && mine(s.deathSave.creatureId)) return { type: 'death.roll', creatureId: s.deathSave.creatureId };
  if (p || s.prompts.length || s.deathSave || s.initiative) return null;

  const cb = s.combat;
  if (s.mode !== 'combat' || !cb) return null;
  const me = mine(cb.order[cb.turnIndex] ?? '');
  if (!me) return null;
  const end: SceneIntent = { type: 'turn.end', creatureId: me.id };
  if (!isAlive(me) || me.hp <= 0 || isIncapacitated(me)) return end;

  const board = boardOf(world);
  /* Under fog the party fights only what one of them can see; the raiders know where everyone is. */
  const light = s.light ?? 'bright';
  const seen = me.side === 'party' && s.fog?.on ? seenBoard(board, partySight(board, light, [], light !== 'bright' ? lightCells(board) : undefined)) : board;
  const everyFoe = foesOf(board, me);
  /* The fight is over: nothing more to play (the end of the demo takes it from here). */
  if (!everyFoe.length) return null;
  const foes = foesOf(seen, me);
  const t = me.turn;
  const budget = movementBudget(me);

  if (me.conditions.includes('prone') && budget >= 5) {
    const stand: SceneIntent = { type: 'stand', creatureId: me.id };
    if (fine(stand)) return stand;
  }

  const allies = alliesOf(board, me);
  const hurt = allies.filter((a) => a.hp === 0 || a.hp <= a.maxHp / 3).sort((a, b) => a.hp - b.hp);

  /* Bonus action: a quick heal for an ally in trouble; else a hunter's mark. */
  if (!t.bonusUsed) {
    const word = spellNamed(me, 'healing-word');
    const slot = word && slotFor(me, word.level);
    if (word && slot)
      for (const a of hurt) {
        const cast: SceneIntent = { type: 'cast', casterId: me.id, spellId: word.id, slot, targets: [a.id] };
        if (fine(cast)) return cast;
      }
    const mark = spellNamed(me, 'hunters-mark');
    const markSlot = mark && slotFor(me, mark.level);
    if (mark && markSlot && !me.concentration) {
      const near = [...foes].sort((a, b) => distanceFt(me, a) - distanceFt(me, b));
      for (const f of near.slice(0, 2)) {
        const cast: SceneIntent = { type: 'cast', casterId: me.id, spellId: mark.id, slot: markSlot, targets: [f.id] };
        if (fine(cast)) return cast;
      }
    }
  }

  /* The talents ruleset: what costs a bonus action or nothing, and the second weapon. */
  if (me.talents) {
    for (const intent of talentHelp(board, me, foes, allies)) if (fine(intent)) return intent;
  }

  const canAct = !t.actionUsed || (t.attacksMade > 0 && t.attacksMade < me.attacksPerAction);

  /* Action: a healing touch for a fallen ally at hand. */
  if (canAct && t.attacksMade === 0) {
    const cure = spellNamed(me, 'cure-wounds');
    const slot = cure && slotFor(me, cure.level);
    if (cure && slot)
      for (const a of hurt.filter((x) => x.hp === 0)) {
        const cast: SceneIntent = { type: 'cast', casterId: me.id, spellId: cure.id, slot, targets: [a.id] };
        if (fine(cast)) return cast;
      }
  }

  /* The talents ruleset: it ran, and still has walking to do. */
  const running = !!me.talents && t.dashed && budget >= 5;
  const options: Option[] =
    !canAct && !running
      ? []
      : me.talents
        ? talentOptions(board, me, foes, allies)
        : [
            ...me.attacks.filter((a) => !a.bonusAction).map((a) => attackOption(me, a)),
            ...(me.spellcasting?.spells ?? []).flatMap((id) => {
              const sp = SPELL.get(id);
              const o = sp && spellOption(me, sp);
              return o ? [o] : [];
            }),
          ];

  /* Strike now: the best thing it can do from where it stands. */
  if (canAct && options.length) {
    const tries = foes.flatMap((f) => options.map((o) => ({ f, o, v: o.value(f) - f.hp / 100 }))).sort((a, b) => b.v - a.v);
    /* The talents ruleset: it has weak things to do from afar; much better worth a walk, it walks first. */
    if (me.talents && budget >= 5 && tries.length) {
      const now = tries.find(({ f, o }) => o.rangeFt >= 500 || strikes(board, me, me.pos, f, o));
      const best = tries[0]!;
      if (!now || now.v < 0.7 * best.v)
        for (const to of placesFor(board, me, best.f, foes, best.o, budget)) {
          const path = findPath(board, me.id, to, budget);
          const move: SceneIntent | null = path && { type: 'move', creatureId: me.id, path: path.path };
          if (move && fine(move)) return move;
        }
    }
    for (const { f, o } of tries) {
      if (distanceFt(me, f) > o.rangeFt + 2) continue;
      const intent = o.intent(f, foes);
      if (fine(intent)) return intent;
    }
  }

  /* An attack that takes the bonus action (a bite), at whoever is at hand. */
  if (!t.bonusUsed)
    for (const a of me.attacks.filter((x) => x.bonusAction))
      for (const f of foes) {
        if (distanceFt(me, f) > (a.reachFt ?? 5) + 2) continue;
        const bite: SceneIntent = { type: 'attack', attackerId: me.id, targetId: f.id, attackId: a.id };
        if (fine(bite)) return bite;
      }

  /* Nothing in reach: close in (melee) or get a clear shot (ranged), then try again. */
  if ((canAct || running) && options.length && budget >= 5) {
    /* None in sight: head for where the trouble is. */
    const near = [...(foes.length ? foes : everyFoe)].sort((a, b) => distanceFt(me, a) - distanceFt(me, b));
    const target = near[0]!;
    const best = [...options].sort((a, b) => b.value(target) - a.value(target))[0]!;
    for (const to of placesFor(board, me, target, foes, best, budget)) {
      const path = findPath(board, me.id, to, budget);
      if (!path) continue;
      const move: SceneIntent = { type: 'move', creatureId: me.id, path: path.path };
      if (fine(move)) return move;
    }
    /* Too far for one move: run. */
    if (!t.actionUsed && !t.dashed && distanceFt(me, target) > budget + best.rangeFt) {
      const dash: SceneIntent = { type: 'action', creatureId: me.id, action: 'dash' };
      if (fine(dash)) return dash;
    }
  }

  /* The talents ruleset: it walked and still can't strike; it runs. */
  if (me.talents && canAct && !t.actionUsed && !t.dashed && foes.length && budget < 5) {
    const dash: SceneIntent = { type: 'action', creatureId: me.id, action: 'dash' };
    if (fine(dash)) return dash;
  }

  /* The talents ruleset: an archer or a caster keeps its distance. */
  if (me.talents && !canAct && !t.dashed && budget >= 5) {
    const worth = backingOff(board, me, foes);
    if (worth)
      for (const to of bestPlaces(board, me, worth, budget)) {
        const path = findPath(board, me.id, to, budget);
        const move: SceneIntent | null = path && { type: 'move', creatureId: me.id, path: path.path };
        if (move && fine(move)) return move;
      }
  }

  /* Its turn done: a guard (Guardian's Instinct, Protection) picks the ally beside it, the worst hurt first; none beside: as before. */
  if (me.traits?.guard) {
    const beside = allies.filter((a) => a.id !== me.id && a.hp > 0 && withinFt(me, a, 5)).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (beside && me.guarding?.id !== beside.id) {
      const guard: SceneIntent = { type: 'guard.set', creatureId: me.id, allyId: beside.id };
      if (fine(guard)) return guard;
    }
  }
  return end;
}

/**
 * Where to stand: a square it can reach this turn from which `option` hits
 * `target` (ranged: with a clear line, away from foes' reach); failing that,
 * the reachable squares nearest the target. Best first, a few of them (the
 * walk there is planned afterwards and may not fit); none: stay put.
 */
function placesFor(board: Board, me: Creature, target: Creature, foes: Creature[], option: Option, budget: number): Cell[] {
  const score = (pos: Cell) => {
    const body = { pos, sizeFt: me.sizeFt };
    const d = distanceFt(body, target);
    if (me.talents ? strikes(board, me, pos, target, option) : d <= option.rangeFt && (option.melee || lineOfEffect(board.map, pos, target.pos))) {
      if (option.melee) return 1000;
      const nearest = Math.min(...foes.map((f) => distanceFt(body, f)));
      return 1000 + Math.min(nearest, 30) - (nearest <= 5 ? 100 : 0);
    }
    return -d;
  };
  const best = bestPlaces(board, me, score, budget);
  const open = lineOfEffect(board.map, me.pos, target.pos) && (!option.melee || meleeAcross(board, me.pos, target.pos));
  if (!me.talents || open || (best.length && score(best[0]!) >= 900)) return best;
  const round = wayRound(board, me, target, option, budget);
  return round.length ? round : best;
}

/** Whether `option` reaches `target` from there: near enough, no wall between, and no ledge in melee. */
const strikes = (board: Board, me: Creature, pos: Cell, target: Creature, option: Option) =>
  distanceFt({ pos, sizeFt: me.sizeFt }, target) <= option.rangeFt &&
  lineOfEffect(board.map, pos, target.pos) &&
  (!option.melee || meleeAcross(board, pos, target.pos));

/** This turn's part of the walk to the nearest square, by foot, from which `option` strikes: round walls, not up against them. */
function wayRound(board: Board, me: Creature, target: Creature, option: Option, budget: number): Cell[] {
  const all = walkCosts(board, me.id, 1000);
  if (!all) return [];
  const { width, height } = board.map;
  let goal: Cell | null = null;
  let least = Infinity;
  for (let y = 2; y < height; y += 5)
    for (let x = 2; x < width; x += 5) {
      const cost = all.costFt[y * width + x]!;
      if (cost < least && strikes(board, me, { x, y }, target, option) && !occupantsAt(board, { x, y }, me.sizeFt, me.id).length) {
        goal = { x, y };
        least = cost;
      }
    }
  if (!goal) return [];
  const back = walkCosts({ ...board, creatures: { ...board.creatures, [me.id]: { ...me, pos: goal } } }, me.id, 1000);
  return back ? bestPlaces(board, me, (pos) => -Math.min(back.costFt[pos.y * width + pos.x]!, 5000), budget) : [];
}

/** The free squares it can walk to that beat where it stands by a step, best first, a few of them. */
function bestPlaces(board: Board, me: Creature, score: (pos: Cell) => number, budget: number): Cell[] {
  const costs = walkCosts(board, me.id, budget);
  if (!costs) return [];
  const { width, height } = board.map;
  const here = score(me.pos);
  const spots: { pos: Cell; v: number }[] = [];
  for (let y = 2; y < height; y += 5)
    for (let x = 2; x < width; x += 5) {
      const cost = costs.costFt[y * width + x]!;
      if (!Number.isFinite(cost) || cost > budget || (x === me.pos.x && y === me.pos.y)) continue;
      const pos = { x, y };
      if (occupantsAt(board, pos, me.sizeFt, me.id).length) continue;
      /* Not worth a step that gains under 5 ft; among equals, the shorter walk. */
      const v = score(pos) - cost / 1000;
      if (v > here + 4) spots.push({ pos, v });
    }
  return spots
    .sort((a, b) => b.v - a.v)
    .slice(0, 8)
    .map((x) => x.pos);
}

/** An intent's identity for "already refused this turn". */
export function intentKey(i: SceneIntent): string {
  const x = i as { type: string; creatureId?: string; casterId?: string; attackerId?: string; spellId?: string; attackId?: string; targetId?: string };
  const talent = i.type === 'talent.use' ? [i.talentId, ...(i.targetIds ?? [])] : [];
  return [i.type, x.creatureId ?? x.casterId ?? x.attackerId ?? '', x.spellId ?? x.attackId ?? '', x.targetId ?? '', ...talent].join('|');
}

/* ------------------------------------------------------------------ */
/* The runner: woken by every change to a demo scene, it plays until   */
/* it is a person's move.                                              */
/* ------------------------------------------------------------------ */

export interface DemoBot {
  /**
   * Something happened on this scene: look whether it is the bot's move.
   * `fresh`: the scene may have just become a demo (a scene found not to be
   * one is not looked up again otherwise).
   */
  poke(campaignId: number, sceneId: number, fresh?: boolean): void;
  /** Resolves once every scene the bot is playing has gone quiet (tests). */
  idle(): Promise<void>;
  /** The fight is decided and the newcomer would look round: the bot, as the GM, ends it (true when it did). */
  endFight(campaignId: number, sceneId: number): Promise<boolean>;
  stop(): void;
}

interface Running {
  busy: Promise<void> | null;
  again: boolean;
}

/** Most intents one wake-up sends, a stop against a loop the rules missed. */
const MAX_STEPS = 400;

/** A scene as the engine sees it: its state, its characters and its map. */
export async function demoWorld(pool: pg.Pool, campaignId: number, sceneId: number): Promise<World | null> {
  const scene = await loadScene(pool, campaignId, sceneId);
  if (!scene) return null;
  const ids = Object.values(scene.tokens)
    .filter((t) => t.kind === 'character')
    .map((t) => Number(t.id));
  const chars = (
    await pool.query<{ character_id: number; state: World['characters'][string] }>(
      'SELECT character_id, state FROM gw.character WHERE character_id = ANY($1)',
      [ids],
    )
  ).rows;
  return { scene, characters: Object.fromEntries(chars.map((r) => [String(r.character_id), r.state])), map: await loadMap(pool, scene.map.id) };
}

export function demoBot(pool: pg.Pool, opts: { pauseMs?: number } = {}): DemoBot {
  const pauseMs = opts.pauseMs ?? 900;
  const scenes = new Map<string, Running>();
  const notDemo = new Set<string>();
  let stopped = false;
  let session: { accountId: number; sessionId: number; n: number } | null = null;

  async function seatOf(campaignId: number, sceneId: number): Promise<{ seat: BotSeat; botId: number } | null> {
    const r = (
      await pool.query<{ side: 'player' | 'gm'; bot: number }>(
        `SELECT d.side, b.account_id AS bot
         FROM gw.demo d
         JOIN gw.account b ON b.bot
         WHERE d.campaign_id = $1 AND d.scene_id = $2`,
        [campaignId, sceneId],
      )
    ).rows[0];
    if (!r) return null;
    const botId = Number(r.bot);
    const me = String(botId);
    return {
      botId,
      seat: {
        actor: { userId: me, role: r.side === 'player' ? 'gm' : 'player' },
        plays: (c) => (c.kind === 'character' ? c.controller === me : r.side === 'player' && (c.controller === null || c.controller === me)),
      },
    };
  }

  async function play(campaignId: number, sceneId: number) {
    const found = await seatOf(campaignId, sceneId);
    if (!found) return void notDemo.add(`${campaignId}.${sceneId}`);
    const { seat, botId } = found;
    let turn = '';
    let refused = new Set<string>();
    for (let n = 0; n < MAX_STEPS && !stopped; n++) {
      const world = await demoWorld(pool, campaignId, sceneId);
      if (!world) return;
      const cb = world.scene.combat;
      const now = cb ? `${cb.round}.${cb.turnIndex}` : '';
      if (now !== turn) ((turn = now), (refused = new Set()));
      const intent = botStep(world, seat, refused);
      if (!intent) return;
      if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
      if (stopped) return;
      if (!session || session.accountId !== botId) session = { accountId: botId, sessionId: await openSession(pool, botId), n: 0 };
      const r = await submitSceneIntent(pool, { accountId: botId, sessionId: session.sessionId, intentNo: ++session.n, campaignId, sceneId, intent });
      if (!r.ok) {
        if (refused.has(intentKey(intent))) return;
        refused.add(intentKey(intent));
        if (r.code !== 'reaction_pending' && r.code !== 'save_pending') console.warn(`demo bot: ${intent.type} refused: ${r.code}: ${r.message}`);
      }
    }
  }

  function poke(campaignId: number, sceneId: number, fresh = false) {
    const key = `${campaignId}.${sceneId}`;
    if (fresh) notDemo.delete(key);
    if (stopped || notDemo.has(key)) return;
    const s = scenes.get(key) ?? { busy: null, again: false };
    scenes.set(key, s);
    if (s.busy) {
      s.again = true;
      return;
    }
    const run = async () => {
      do {
        s.again = false;
        await play(campaignId, sceneId).catch((err) => console.error('demo bot', err));
      } while (s.again && !stopped);
      s.busy = null;
      scenes.delete(key);
    };
    s.busy = run();
  }

  async function endFight(campaignId: number, sceneId: number): Promise<boolean> {
    const found = await seatOf(campaignId, sceneId);
    if (!found || found.seat.actor.role !== 'gm') return false;
    const world = await demoWorld(pool, campaignId, sceneId);
    if (!world?.scene.combat) return false;
    const { botId } = found;
    if (!session || session.accountId !== botId) session = { accountId: botId, sessionId: await openSession(pool, botId), n: 0 };
    const r = await submitSceneIntent(pool, {
      accountId: botId,
      sessionId: session.sessionId,
      intentNo: ++session.n,
      campaignId,
      sceneId,
      intent: { type: 'combat.end' },
    });
    return r.ok;
  }

  return {
    poke,
    endFight,
    async idle() {
      while (scenes.size) await Promise.all([...scenes.values()].map((s) => s.busy));
    },
    stop() {
      stopped = true;
    },
  };
}
