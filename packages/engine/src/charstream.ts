import {
  checkAbilities,
  DEFAULT_RULES,
  deriveSheet,
  emptyBuild,
  levelChoicePrefix,
  maxClassLevel,
  rollAbilityScores,
  SRD_CONTENT,
  type AbilityRoll,
  type CampaignRules,
  type CharacterBuild,
  type CharacterSheet,
  type Content,
} from './character';
import type { Rng } from './rng';
import { LIVE_EVENT_TYPES, REACTION_KINDS, RuleError, type LiveEvent, type ReactionKind, type StandingOrder, type Vitals } from './types';
import { applyLive, freshDeath, freshSlots } from './vitals';

/** One class level taken: which class, and the HP it gave. Multiclassing adds levels of other classes. */
export interface CharacterLevel {
  classId: string;
  hp: number;
  /** 'max' at 1st level; later levels follow the campaign's hpPerLevel setting. */
  hpMethod: 'max' | 'rolled' | 'average' | 'entered';
}

/**
 * A character is its own event stream, owned by a user account. Choices are
 * edited freely as a draft; finalizing freezes the derived sheet into an event.
 * A character is in at most one campaign at a time, and on at most one scene.
 *
 * The character owns its live state: HP, conditions, death saves. Whatever
 * happens to it, in a fight or out of one, is an event on this stream. Scenes
 * never hold a copy; the engine reads the character directly.
 */
export interface CharacterState {
  id: string;
  ownerId: string;
  status: 'new' | 'draft' | 'active' | 'retired';
  build: CharacterBuild;
  rolled: AbilityRoll | null;
  /** Frozen at finalize (and later at level-up). */
  sheet: CharacterSheet | null;
  campaign: { id: string; status: 'pending' | 'approved' } | null;
  levels: CharacterLevel[];
  /** Levels the GM has granted in the current campaign and the player has not yet taken (milestone levelling). */
  levelsGranted: number;
  /** Current vitals plus resources that refresh on rests. Starts at finalize. */
  live: (Vitals & { hitDice: number }) | null;
  /** The scene the character stands in, if any. */
  sceneId: string | null;
  /** Standing orders that answer reaction prompts without asking; missing = ask. */
  reactionOrders: Partial<Record<ReactionKind, StandingOrder>>;
  version: number;
}

export type CharacterIntent =
  | { type: 'character.create'; name: string }
  | { type: 'character.rollAbilities' }
  | { type: 'character.saveDraft'; build: CharacterBuild }
  | { type: 'character.finalize' }
  | { type: 'character.attach'; campaignId: string }
  | { type: 'character.approve' }
  | { type: 'character.detach'; reason?: string }
  | { type: 'character.setReactionOrders'; orders: Partial<Record<ReactionKind, StandingOrder>> }
  /** Take the next level: answers to that level's choices, and how to get its hit points. */
  | { type: 'character.levelUp'; choices: Record<string, string[]>; hp: LevelHp }
  /** Change what can change after finalizing: description and what is worn. */
  | { type: 'character.edit'; details?: Partial<CharacterBuild['details']>; equipped?: CharacterBuild['equipped'] }
  /** GM: grant the next level (milestone levelling). */
  | { type: 'character.grantLevel' };

/** Hit points for a level after 1st: the fixed average, a server roll of the hit die, or a number the player rolled at the table. */
export type LevelHp = 'average' | 'roll' | { entered: number };

export type CharacterEvent =
  | { type: 'character.created'; id: string; ownerId: string; name: string }
  | { type: 'abilities.rolled'; roll: AbilityRoll }
  | { type: 'draft.saved'; build: CharacterBuild; pending: number; errors: number }
  | { type: 'character.finalized'; sheet: CharacterSheet; levels: CharacterLevel[]; live: NonNullable<CharacterState['live']> }
  | { type: 'character.attached'; campaignId: string; status: 'pending' | 'approved'; warnings?: string[] }
  | { type: 'character.levelled'; level: CharacterLevel; choices: Record<string, string[]>; sheet: CharacterSheet; hpGain: number }
  | { type: 'character.edited'; build: CharacterBuild; sheet: CharacterSheet }
  | { type: 'level.granted'; campaignId: string }
  | { type: 'character.approved'; campaignId: string }
  | { type: 'character.detached'; campaignId: string; by: 'owner' | 'gm'; reason: string | null }
  | { type: 'character.placed'; sceneId: string }
  | { type: 'character.left'; sceneId: string }
  | { type: 'reactions.set'; orders: Partial<Record<ReactionKind, StandingOrder>> }
  | LiveEvent;

/**
 * The campaign the intent concerns, looked up by the server (never sent by
 * the client): the target of attach, or the current campaign for approve/detach.
 */
export interface CampaignContext {
  id: string;
  rules: CampaignRules;
  /** The actor's role in that campaign, or null if not a member. */
  actorRole: 'gm' | 'player' | null;
}

export interface CharacterDecideContext {
  actor: { userId: string };
  rng: Rng;
  campaign?: CampaignContext;
  content?: Content;
}

export type CharacterDecideResult =
  { ok: true; events: CharacterEvent[]; state: CharacterState } | { ok: false; error: { code: RuleError['code']; message: string } };

export function emptyCharacter(id: string): CharacterState {
  return {
    id,
    ownerId: '',
    status: 'new',
    build: emptyBuild(),
    rolled: null,
    sheet: null,
    campaign: null,
    levels: [],
    levelsGranted: 0,
    live: null,
    sceneId: null,
    reactionOrders: {},
    version: 0,
  };
}

export function applyCharacter(s: CharacterState, e: CharacterEvent): CharacterState {
  const n = structuredClone(s);
  applyCharacterInPlace(n, e);
  return n;
}

const LIVE = new Set<string>(LIVE_EVENT_TYPES);
const isLive = (e: CharacterEvent): e is LiveEvent => LIVE.has(e.type);

export function applyCharacterInPlace(n: CharacterState, e: CharacterEvent): void {
  if (isLive(e)) {
    if (!n.live) throw new Error(`character ${n.id} has no live state`);
    applyLive(n.live, e);
    n.version += 1;
    return;
  }
  switch (e.type) {
    case 'character.created':
      n.id = e.id;
      n.ownerId = e.ownerId;
      n.status = 'draft';
      n.build = emptyBuild(e.name);
      break;
    case 'abilities.rolled':
      n.rolled = structuredClone(e.roll);
      break;
    case 'draft.saved':
      n.build = structuredClone(e.build);
      break;
    case 'character.finalized':
      n.status = 'active';
      n.sheet = structuredClone(e.sheet);
      n.levels = structuredClone(e.levels);
      n.live = structuredClone(e.live);
      break;
    case 'character.attached':
      n.campaign = { id: e.campaignId, status: e.status };
      break;
    case 'character.approved':
      if (n.campaign) n.campaign.status = 'approved';
      break;
    case 'character.detached':
      n.campaign = null;
      n.levelsGranted = 0;
      break;
    case 'character.levelled':
      n.build = { ...n.build, choices: { ...n.build.choices, ...structuredClone(e.choices) } };
      n.levels = [...n.levels, structuredClone(e.level)];
      n.sheet = structuredClone(e.sheet);
      n.levelsGranted = Math.max(0, n.levelsGranted - 1);
      if (n.live) {
        n.live.hp += e.hpGain;
        n.live.hitDice += 1;
      }
      break;
    case 'character.edited':
      n.build = structuredClone(e.build);
      n.sheet = structuredClone(e.sheet);
      break;
    case 'level.granted':
      n.levelsGranted += 1;
      break;
    case 'character.placed':
      n.sceneId = e.sceneId;
      break;
    case 'character.left':
      n.sceneId = null;
      break;
    case 'reactions.set':
      n.reactionOrders = structuredClone(e.orders);
      break;
    default: {
      const never: never = e;
      throw new Error(`unknown character event ${(never as CharacterEvent).type}`);
    }
  }
  n.version += 1;
}

export function replayCharacter(id: string, events: CharacterEvent[]): CharacterState {
  return events.reduce(applyCharacter, emptyCharacter(id));
}

const fail = (code: RuleError['code'], msg: string): never => {
  throw new RuleError(code, msg);
};

/** Strips a client-sent build down to known fields with sane sizes. */
export function sanitizeBuild(b: unknown): CharacterBuild {
  if (!b || typeof b !== 'object') fail('invalid', 'build must be an object');
  const x = b as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  const id = (v: unknown) => (typeof v === 'string' && v.length <= 80 ? v : null);
  const choices: Record<string, string[]> = {};
  const rawChoices = x.choices && typeof x.choices === 'object' ? (x.choices as Record<string, unknown>) : {};
  const entries = Object.entries(rawChoices);
  if (entries.length > 200) fail('invalid', 'too many choices');
  for (const [k, v] of entries) {
    if (k.length > 200 || !Array.isArray(v) || v.length > 20) fail('invalid', `bad choice "${k.slice(0, 40)}"`);
    choices[k] = (v as unknown[]).map((s) => (typeof s === 'string' && s.length <= 80 ? s : fail('invalid', `bad pick in "${k}"`)));
  }
  let abilities: CharacterBuild['abilities'] = null;
  if (x.abilities && typeof x.abilities === 'object') {
    const a = x.abilities as Record<string, unknown>;
    const method = a.method;
    if (method !== 'standard-array' && method !== 'point-buy' && method !== 'rolled') fail('invalid', 'unknown ability method');
    const base = (a.base ?? {}) as Record<string, unknown>;
    const nums = Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((k) => [k, Number.isInteger(base[k]) ? (base[k] as number) : 0]));
    abilities = { method: method as never, base: nums as never };
  }
  const d = (x.details && typeof x.details === 'object' ? x.details : {}) as Record<string, unknown>;
  const details: CharacterBuild['details'] = { name: str(d.name, 80) ?? '' };
  for (const [k, max] of [
    ['alignment', 40],
    ['appearance', 2000],
    ['backstory', 8000],
    ['backgroundName', 80],
    ['backgroundFeature', 2000],
  ] as const) {
    const v = str(d[k], max);
    if (v !== undefined) details[k] = v;
  }
  const out: CharacterBuild = {
    race: id(x.race),
    subrace: id(x.subrace),
    classId: id(x.classId),
    background: id(x.background),
    abilities,
    choices,
    details,
  };
  if (x.racialBonuses === 'choose' || x.racialBonuses === 'standard') out.racialBonuses = x.racialBonuses;
  if (x.equipped && typeof x.equipped === 'object') {
    const e = x.equipped as Record<string, unknown>;
    out.equipped = {};
    if ('armor' in e) out.equipped.armor = e.armor === null ? null : id(e.armor);
    if (typeof e.shield === 'boolean') out.equipped.shield = e.shield;
  }
  return out;
}

export function decideCharacter(state: CharacterState, intent: CharacterIntent, ctx: CharacterDecideContext): CharacterDecideResult {
  let s = state;
  const events: CharacterEvent[] = [];
  const emit = (e: CharacterEvent) => {
    events.push(e);
    s = applyCharacter(s, e);
  };
  const owner = () => {
    if (s.status === 'new') fail('wrong_status', 'character does not exist');
    if (s.ownerId !== ctx.actor.userId) fail('forbidden', 'not your character');
  };
  const draft = () => {
    if (s.status !== 'draft') fail('wrong_status', 'only a draft can be changed this way');
  };
  try {
    switch (intent?.type) {
      case 'character.create': {
        if (s.status !== 'new') fail('wrong_status', 'character already exists');
        const name = String(intent.name ?? '')
          .trim()
          .slice(0, 80);
        emit({ type: 'character.created', id: s.id, ownerId: ctx.actor.userId, name });
        break;
      }
      case 'character.rollAbilities':
        owner();
        draft();
        if (s.rolled) fail('invalid', 'ability scores were already rolled for this character');
        emit({ type: 'abilities.rolled', roll: rollAbilityScores(ctx.rng) });
        break;
      case 'character.saveDraft': {
        owner();
        draft();
        const build = sanitizeBuild(intent.build);
        const r = deriveSheet(build, { rolled: s.rolled, ...(ctx.content ? { content: ctx.content } : {}) });
        emit({ type: 'draft.saved', build, pending: r.pending.length, errors: r.errors.length });
        break;
      }
      case 'character.finalize': {
        owner();
        draft();
        const r = deriveSheet(s.build, { rolled: s.rolled, ...(ctx.content ? { content: ctx.content } : {}) });
        if (!r.complete) {
          const first = r.errors[0]?.message ?? `still to choose: ${r.pending.map((p) => p.label).join(', ')}`;
          fail('invalid', `not ready to finalize: ${first}`);
        }
        emit({
          type: 'character.finalized',
          sheet: r.sheet,
          levels: [{ classId: r.sheet.classId!, hp: r.sheet.maxHp, hpMethod: 'max' }],
          live: {
            hp: r.sheet.maxHp,
            tempHp: 0,
            conditions: [],
            death: freshDeath(),
            slotsUsed: freshSlots(),
            effects: [],
            concentration: null,
            hitDice: r.sheet.level,
          },
        });
        break;
      }
      case 'character.attach': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'finalize the character before joining a campaign');
        if (s.campaign) fail('invalid', 'this character is already in a campaign; leave it first');
        const c = ctx.campaign;
        if (!c || c.id !== intent.campaignId) fail('invalid', 'unknown campaign');
        if (!c!.actorRole) fail('forbidden', 'you are not a member of that campaign');
        /* Campaign rules are advisory: what does not fit is noted for the GM, who approves or not. */
        const warnings = campaignProblems(s, c!.rules);
        emit({
          type: 'character.attached',
          campaignId: c!.id,
          status: c!.rules.approvalRequired && c!.actorRole !== 'gm' ? 'pending' : 'approved',
          ...(warnings.length ? { warnings } : {}),
        });
        break;
      }
      case 'character.approve': {
        const c = ctx.campaign;
        if (!s.campaign || !c || c.id !== s.campaign.id) fail('invalid', 'character is not in that campaign');
        if (c!.actorRole !== 'gm') fail('forbidden', 'only the GM can approve characters');
        if (s.campaign!.status !== 'pending') fail('invalid', 'character is already approved');
        emit({ type: 'character.approved', campaignId: c!.id });
        break;
      }
      case 'character.detach': {
        if (!s.campaign) fail('invalid', 'character is not in a campaign');
        const isOwner = s.ownerId === ctx.actor.userId;
        const isGm = ctx.campaign?.id === s.campaign!.id && ctx.campaign.actorRole === 'gm';
        if (!isOwner && !isGm) fail('forbidden', 'only the owner or the GM can remove a character');
        if (s.sceneId) fail('invalid', 'the character is on a scene; the GM must remove it first');
        emit({ type: 'character.detached', campaignId: s.campaign!.id, by: isOwner ? 'owner' : 'gm', reason: intent.reason?.slice(0, 500) ?? null });
        break;
      }
      case 'character.setReactionOrders': {
        owner();
        const orders: Partial<Record<ReactionKind, StandingOrder>> = {};
        const given = intent.orders && typeof intent.orders === 'object' ? intent.orders : fail('invalid', 'orders must be an object');
        for (const [k, v] of Object.entries(given)) {
          if (!REACTION_KINDS.includes(k as ReactionKind)) fail('invalid', `unknown reaction "${k.slice(0, 40)}"`);
          if (v !== 'ask' && v !== 'always' && v !== 'never') fail('invalid', 'a standing order is ask, always or never');
          if (v !== 'ask') orders[k as ReactionKind] = v;
        }
        emit({ type: 'reactions.set', orders });
        break;
      }
      case 'character.levelUp': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'finalize the character first');
        if (s.campaign && s.levelsGranted < 1) fail('invalid', 'in a campaign, the GM grants levels; none is waiting');
        const content = ctx.content ?? SRD_CONTENT;
        const cls = content.classes.find((c) => c.id === s.levels[0]?.classId);
        if (!cls) fail('invalid', 'unknown class');
        const n = s.levels.length + 1;
        if (n > maxClassLevel(cls!)) fail('invalid', `${cls!.name} level ${n} is not available yet`);
        const prefix = levelChoicePrefix(n);
        const given = intent.choices && typeof intent.choices === 'object' ? intent.choices : {};
        const choices = sanitizeBuild({ choices: Object.fromEntries(Object.entries(given).filter(([k]) => k.startsWith(prefix))) }).choices;
        const die = cls!.hitDie;
        let hp: number;
        let hpMethod: CharacterLevel['hpMethod'];
        if (intent.hp === 'average') [hp, hpMethod] = [Math.floor(die / 2) + 1, 'average'];
        else if (intent.hp === 'roll') [hp, hpMethod] = [ctx.rng.int(die), 'rolled'];
        else if (intent.hp && typeof intent.hp === 'object' && Number.isInteger(intent.hp.entered) && intent.hp.entered >= 1 && intent.hp.entered <= die)
          [hp, hpMethod] = [intent.hp.entered, 'entered'];
        else fail('invalid', `hit points: average, roll, or a number from 1 to ${die}`);
        const build = { ...s.build, choices: { ...s.build.choices, ...choices } };
        const level: CharacterLevel = { classId: cls!.id, hp: hp!, hpMethod: hpMethod! };
        const r = deriveSheet(build, { rolled: s.rolled, levels: [...s.levels, level], content });
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        if (r.pending.length) fail('invalid', `still to choose: ${r.pending.map((p) => p.label).join(', ')}`);
        emit({ type: 'character.levelled', level, choices, sheet: r.sheet, hpGain: r.sheet.maxHp - s.sheet!.maxHp });
        break;
      }
      case 'character.edit': {
        owner();
        if (s.status !== 'active') fail('wrong_status', 'a draft is changed by saving it');
        const d = intent.details && typeof intent.details === 'object' ? intent.details : {};
        const merged = sanitizeBuild({ ...s.build, details: { ...s.build.details, ...d }, equipped: intent.equipped ?? s.build.equipped });
        const build: CharacterBuild = { ...s.build, details: merged.details, ...(merged.equipped ? { equipped: merged.equipped } : {}) };
        if (!build.details.name.trim()) fail('invalid', 'a character needs a name');
        const r = deriveSheet(build, { rolled: s.rolled, levels: s.levels, ...(ctx.content ? { content: ctx.content } : {}) });
        if (r.errors.length) fail('invalid', r.errors[0]!.message);
        emit({ type: 'character.edited', build, sheet: r.sheet });
        break;
      }
      case 'character.grantLevel': {
        const c = ctx.campaign;
        if (!s.campaign || !c || c.id !== s.campaign.id) fail('invalid', 'character is not in that campaign');
        if (c!.actorRole !== 'gm') fail('forbidden', 'only the GM grants levels');
        if (s.campaign!.status !== 'approved') fail('invalid', 'approve the character first');
        emit({ type: 'level.granted', campaignId: c!.id });
        break;
      }
      default:
        fail('invalid', `unknown intent "${String((intent as { type?: unknown })?.type)}"`);
    }
  } catch (err) {
    if (err instanceof RuleError) return { ok: false, error: { code: err.code, message: err.message } };
    throw err;
  }
  return { ok: true, events, state: s };
}

/** Checks a finalized character against a campaign's rules. */
export function campaignProblems(s: CharacterState, rules: CampaignRules = DEFAULT_RULES): string[] {
  const out: string[] = [];
  if (!s.sheet) return ['character is not finalized'];
  if (s.sheet.level !== rules.startingLevel) out.push(`campaign starts at level ${rules.startingLevel}`);
  if (s.build.abilities) out.push(...checkAbilities(s.build.abilities, s.rolled, rules).map((p) => p.message));
  const r = deriveSheet(s.build, { rolled: s.rolled, rules, levels: s.levels });
  out.push(...r.errors.map((p) => p.message));
  return [...new Set(out)];
}
