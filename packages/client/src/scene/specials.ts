/*
 * The rarer things a creature can do, beyond its attacks and spells: standing up, a feature's own action, moving a
 * spell left on the map, a mark moved, a touch made again. One list, read by the sheet and the start menu alike, so
 * that each new one shows in both.
 */
import {
  ASPECT_NAMES,
  charmedBy,
  FAMILIAR,
  isAlive,
  isHostile,
  MIRROR_REFLECTION,
  SHIFT_FORMS,
  SHOT_NAME,
  SHOTS,
  SIGIL_NAME,
  SIGILS,
  spell,
  TECHNIQUES,
  wildShapeBeasts,
  weaveCharge,
  withinFt,
  type Aspect,
  type Creature,
  type SheetCompanion,
  type Shot,
  type Sigil,
  type Song,
  type Technique,
  type SpellZone,
  type Substance,
  SUBSTANCE_NAMES,
  usesStealth,
} from '@graywatch/engine';
import type { Action } from './actions';
import { talentActs } from './talentActs';

export interface Special {
  key: string;
  name: string;
  /** What it takes in a fight: the action, the bonus action, or neither (free). */
  cost: 'action' | 'bonus' | 'free';
  title: string;
  /** Why it cannot be done now; null when it can. */
  why: string | null;
  /** Picked: a way of aiming it on the map (a creature or a place to click next). */
  pick?: Action;
  /** Or sent at once. */
  intent?: object;
  /** It is on (a stance taken, a song sung). */
  lit?: boolean;
  /** Or one of these is picked, each sent at once (the beasts of a Wild Shape): a submenu in the start menu, a list on the sheet. */
  choices?: { key: string; name: string; title: string; intent: object }[];
}

/** A Fletchwarden's marked shots: what each does, at its DC. */
const SHOT_GIFT: Record<Shot, (dc: number) => string> = {
  ricochet: () => 'the arrow bounces, hit or miss, to the nearest other foe within 20 ft, with a new attack roll',
  skewer: () => 'the arrow flies on as a 60-ft line, the same roll against every other creature along it',
  stake: (dc) => `a hit pins the target (speed 0 until it pulls free, DC ${dc} Strength); a miss makes its square difficult ground`,
  flare: (dc) => `the d8 is radiant; foes within 10 ft of the arrow make a DC ${dc} Constitution save or are blinded, and its light shows the unseen`,
};

/** Open Hand Technique: each, and what a flurry hit then does. */
const TECHNIQUE_NAME: Record<Technique, string> = { topple: 'Topple', push: 'Push', stifle: 'Stifle' };
const TECHNIQUE_GIFT: Record<Technique, (dc: number) => string> = {
  topple: (dc) => `knocks the target prone unless it makes a DC ${dc} Dexterity save`,
  push: (dc) => `shoves the target 15 ft away unless it makes a DC ${dc} Strength save`,
  stifle: () => 'leaves the target unable to take reactions until the end of your next turn',
};

/** A dryad's songs: what each does for friends within 30 ft of it. */
export const SONGS: [Song, string, string][] = [
  ['wolf', 'Song of the Wolf', '+2 to hit and damage for one with a friend beside it'],
  ['eagle', 'Song of the Eagle', '+10 ft of speed and 5 temporary hit points as each starts its turn'],
  ['spring', 'Song of the Spring', '3 hit points back as each starts its turn, enough to get the dying up'],
];

/** The masks, with what each does at this bard's strength. */
const MASKS_SHOWN = (m: { dcBonus: number; rally: number }): ['devil' | 'jester' | 'myrmidon', string, string][] => [
  [
    'devil',
    'Mask of the Devil',
    `each foe that starts its turn in it, or first enters it, saves (Wisdom${m.dcBonus ? `, at -${m.dcBonus}` : ''}) or is frightened until its next turn`,
  ],
  [
    'jester',
    'Mask of the Jester',
    `each foe that starts its turn in it, or first enters it, saves (Wisdom${m.dcBonus ? `, at -${m.dcBonus}` : ''}) or falls prone, helpless with laughter, until its next turn`,
  ],
  ['myrmidon', 'Mask of the Myrmidon', `you and your allies in it add 1d4 to attack rolls and saves, and deal ${m.rally} more damage with each attack hit`],
];

/** The verses, with what each does. */
const VERSES_SHOWN: ['valor' | 'swiftness' | 'resolve', string, string][] = [
  ['valor', 'Verse of Valor', 'weapon hits deal 1d4 more thunder damage'],
  ['swiftness', 'Verse of Swiftness', '+10 ft of speed'],
  [
    'resolve',
    'Verse of Resolve',
    'temporary hit points equal to your Charisma modifier at the start of each turn, and advantage on saves against fear and charm',
  ],
];

/** The dances, with what each does. */
const DANCES_SHOWN: ['ballet' | 'waltz' | 'tarantella' | 'pas-de-deux', string, string][] = [
  [
    'ballet',
    'Ballet of the Warrior',
    'until the end of your turn you provoke no opportunity attacks, and you strike each enemy that starts within your reach or that you come within reach of, once each',
  ],
  ['waltz', 'Waltz of the Mirror', 'until your next turn, attacks against you have disadvantage, and you riposte each melee attack that misses you'],
  ['tarantella', 'Tarantella', 'this turn, +15 ft of speed and you move through enemies; each one you pass makes a Dexterity save or falls prone'],
  [
    'pas-de-deux',
    'Pas de Deux',
    'swap places with an ally of your size within 30 ft; for a minute its next attack adds your inspiration die to the roll and to the damage',
  ],
];

export interface SpecialContext {
  inCombat: boolean;
  isTurn: boolean;
  engineOff: boolean;
  /** Its spells left on the map that it moves (Moonbeam, Flaming Sphere, Call Lightning). */
  zones: SpellZone[];
  /** The creatures on the map, for a mark's creature. */
  creatures?: Record<string, Creature>;
  /** A character's companions (an uploaded class's), from its sheet. */
  companions?: SheetCompanion[];
  /** Whose turn it is in the fight (Giant Killer answers on it). */
  turnId?: string | null;
}

/** The ranger archetypes: the Hunter's Giant Killer, Horde Breaker, Volley and Whirlwind Attack; Bring It Down; Mistwalk. */
function huntActs(c: Creature, o: SpecialContext, action: string | null, bonus: string | null, offTurn: string | null): Special[] {
  const h = c.traits?.hunt;
  if (!h) return [];
  const out: Special[] = [];
  const t = c.turn;
  const used = t.usedOnce ?? [];
  if (h.giantKiller && o.inCombat) {
    const big = o.turnId ? o.creatures?.[o.turnId] : undefined;
    const ok = !!big && big.id !== c.id && big.sizeFt >= 10 && isHostile(c, big) && withinFt(c, big, 5) && (big.turn.targets ?? []).includes(c.id);
    out.push({
      key: 'giant-killer',
      name: 'Giant Killer',
      cost: 'free',
      title: 'Your reaction: when a Large or larger creature within 5 ft has attacked you on its turn, strike it back with a melee weapon',
      why: !o.isTurn && ok ? (t.reactionUsed ? 'reaction used' : null) : 'after a Large creature next to you attacks you',
      ...(ok ? { intent: { type: 'giant.kill', creatureId: c.id, targetId: big!.id } } : {}),
    });
  }
  if (h.hordeBreaker && o.inCombat) {
    const picked = new Set<string>();
    for (const a of c.attacks) {
      if (picked.has(a.kind)) continue;
      picked.add(a.kind);
      out.push({
        key: `horde-${a.id}`,
        name: `Horde Breaker (${a.name})`,
        cost: 'free',
        title: `Once a turn, after a weapon attack: one more ${a.name} attack at a second creature within 5 ft of one you attacked. Click it`,
        why: offTurn ?? (used.includes('horde') ? 'once a turn' : (t.targets ?? []).length ? null : 'after a weapon attack'),
        pick: { kind: 'target', intent: 'horde.break', name: 'Horde Breaker', send: { type: 'horde.break', creatureId: c.id, attackId: a.id } },
      });
    }
  }
  if (h.volley && o.inCombat && c.attacks.some((a) => a.kind === 'ranged'))
    out.push({
      key: 'volley',
      name: 'Volley',
      cost: 'action',
      title: 'Your action: a ranged weapon attack at the creature you click and at every other creature within 10 ft of it, each with its own roll',
      why: action ?? (t.attacksMade > 0 ? 'before your first attack' : null),
      pick: { kind: 'target', intent: 'hunt.volley', name: 'Volley', send: { type: 'hunt.volley', creatureId: c.id } },
    });
  const melee = c.attacks.find((a) => a.kind === 'melee');
  if (h.whirlwind && o.inCombat && melee && !c.traits?.kengo?.whirlwind)
    out.push({
      key: 'whirlwind-attack',
      name: 'Whirlwind Attack',
      cost: 'action',
      title: `Your action: a ${melee.name} attack at every enemy within your reach, each with its own roll`,
      why: action ?? (t.attacksMade > 0 ? 'before your first attack' : null),
      intent: { type: 'whirlwind', creatureId: c.id, attackId: melee.id },
    });
  if (h.bringDown) {
    const readied = c.effects.some((fx) => fx.mods.bringDown);
    const spent = (c.usesSpent?.['bring-it-down'] ?? 0) >= 1;
    out.push({
      key: 'bring-it-down',
      name: 'Bring It Down',
      cost: 'free',
      title: readied
        ? 'Readied: your next weapon hit deals 2d8 more and may knock the creature prone with speed 0. Click to stand it down'
        : `Ready it for your next weapon hit: 2d8 more, and a DC ${h.dc} Strength save or prone with speed 0 (flying too) until the end of its next turn; once a short rest`,
      why: readied ? null : spent ? 'used: back after a short or long rest' : null,
      intent: { type: 'bring.ready', creatureId: c.id, on: !readied },
      lit: readied,
    });
  }
  if (h.mistwalk) {
    const left = h.mistwalk - (c.usesSpent?.['mistwalk'] ?? 0);
    out.push({
      key: 'mistwalk',
      name: 'Mistwalk',
      cost: 'bonus',
      title: `${left} left until a long rest: into the mist and out up to 30 ft away, provoking nothing; your next weapon attack this turn has advantage and deals 1d6 more. Click where`,
      why: (o.inCombat ? bonus : null) ?? (left < 1 ? 'none left until a long rest' : null),
      pick: { kind: 'spot', name: 'Mistwalk', rangeFt: 30, send: { type: 'mistwalk', creatureId: c.id } },
    });
  }
  return out;
}

/** Everything rarer it can do now, or could on its turn (with why not). */
/** The paladin's own. Divine Smite: a slot readied, spent by the next melee weapon hit (free; click again to stand it down). */
function smiteActs(c: Creature): Special[] {
  const out: Special[] = [];
  if (c.traits?.divineSmite) {
    const slots = c.spellcasting?.slots ?? [];
    const readied = c.effects.find((fx) => fx.mods.divineSmite)?.mods.divineSmite ?? null;
    for (let level = 1; level <= 5; level++) {
      const left = (slots[level] ?? 0) - (c.slotsUsed[level] ?? 0);
      if (!(slots[level] ?? 0)) continue;
      const dice = Math.min(5, level + 1);
      out.push({
        key: `smite-${level}`,
        name: `Divine Smite (level ${level})`,
        cost: 'free',
        title:
          readied === level
            ? `Readied: your next melee weapon hit spends a level ${level} slot for ${dice}d8 radiant (1d8 more on undead and fiends). Click to stand it down`
            : `Ready a level ${level} slot (${left} left): your next melee weapon hit deals ${dice}d8 more radiant, 1d8 more on undead and fiends. Nothing is spent on a miss`,
        why: readied === level ? null : left < 1 ? 'no slots of that level left' : null,
        intent: { type: 'smite.ready', creatureId: c.id, level: readied === level ? null : level },
        lit: readied === level,
      });
    }
  }
  return out;
}

/*
 * Stealth (house rule): the table's call, not the engine's. On, the next attack has advantage and earns
 * Sneak Attack (and whatever else waits on stealth); that attack turns it off, hit or miss. Free, any time;
 * shown only to a creature with something that stealth earns.
 */
/** Stealth's icon on the turn's bar: an eye struck through. */
export const STEALTH_ICON = 'M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6zM12 9.2a2.8 2.8 0 1 1 0 5.6a2.8 2.8 0 1 1 0-5.6M4 4l16 16';

function stealthActs(c: Creature): Special[] {
  if (!usesStealth(c)) return [];
  const on = c.effects.some((fx) => fx.mods.stealth);
  return [
    {
      key: 'stealth',
      name: 'Stealth',
      cost: 'free',
      title: on
        ? 'In stealth: the next effect that calls for it uses it (the next attack has advantage and earns Sneak Attack), then it ends. Click to drop it'
        : "Use stealth in the next effect that calls for it: the next attack has advantage and earns Sneak Attack (a Nightshade's substance is saved against with disadvantage). That attack ends it",
      why: null,
      intent: { type: 'stealth.set', creatureId: c.id, on: !on },
      lit: on,
    },
  ];
}

/* A Nightshade's substances and a Glimmerhand's Vanishing Trick: bonus actions, tracked with the engine off too. */
const SUBSTANCE_GIFT: Record<Substance, (dc: number, level: number) => string> = {
  oil: (dc) => `Coat your weapon: the next hit deals 2d6 more poison, and the target makes a DC ${dc} Con save or is poisoned until the end of its next turn`,
  blackroot: (dc) =>
    `Coat your weapon: the next hit calls for a DC ${dc} Con save, or the target has half speed and no reactions until the end of its next turn`,
  quickwater: () => 'Drink: 15 ft more speed this turn',
  steelblood: (_dc, level) => `Drink: ${level} temporary hit points`,
  dreamless: (dc) =>
    `Coat your weapon (once a long rest): the next hit calls for a DC ${dc} Con save, or the target is incapacitated until the end of its next turn`,
};

function rogueActs(c: Creature, bonus: string | null): Special[] {
  const out: Special[] = [];
  const ns = c.traits?.nightshade;
  if (ns) {
    const left = ns.doses - (c.usesSpent?.['vials-and-tinctures'] ?? 0);
    const coated = c.effects.find((fx) => fx.mods.coating)?.mods.coating;
    for (const s of ['oil', 'blackroot', 'quickwater', 'steelblood', 'dreamless'] as const) {
      if (s === 'dreamless' && !ns.lethal) continue;
      const spent = s === 'dreamless' ? (c.usesSpent?.['lethal-dose'] ?? 0) >= 1 : left < 1;
      out.push({
        key: `substance-${s}`,
        name: SUBSTANCE_NAMES[s],
        cost: 'bonus',
        title: `${SUBSTANCE_GIFT[s](ns.dc, ns.level)}${s === 'dreamless' ? '' : ` (a dose; ${Math.max(0, left)} of ${ns.doses} left)`}. From stealth, the save is made with disadvantage`,
        why: spent ? (s === 'dreamless' ? 'used: back on a long rest' : 'no doses left: back on a short rest') : bonus,
        intent: { type: 'substance.use', creatureId: c.id, substance: s },
        lit: coated === s,
      });
    }
  }
  if (c.traits?.vanishing) {
    const invisible = c.conditions.includes('invisible');
    out.push({
      key: 'vanish',
      name: 'Vanishing Trick',
      cost: 'bonus',
      title: 'Invisible until the end of your next turn, and in stealth. Your first attack ends both. Once a short rest',
      why: (c.usesSpent?.['vanishing-trick'] ?? 0) >= 1 ? 'used: back on a short rest' : bonus,
      intent: { type: 'vanish', creatureId: c.id },
      lit: invisible,
    });
  }
  return out;
}

export function specialActs(c: Creature, o: SpecialContext): Special[] {
  const { inCombat, isTurn, engineOff } = o;
  const t = c.turn;
  const offTurn = inCombat && !isTurn ? 'on its turn' : null;
  const action = offTurn ?? (inCombat && t.actionUsed ? 'Action used' : null);
  const bonus = offTurn ?? (inCombat && t.bonusUsed ? 'Bonus action used' : null);
  const out: Special[] = [];
  if (c.conditions.includes('prone'))
    out.push({ key: 'stand', name: 'Stand up', cost: 'free', title: 'Stand up: half your movement', why: null, intent: { type: 'stand', creatureId: c.id } });
  /* With the rules engine off, Divine Smite still readies: the damage roll spends the slot and rolls its dice. */
  out.push(...stealthActs(c), ...rogueActs(c, bonus));
  if (engineOff) return [...out, ...smiteActs(c), ...zoneActs(c, o)];
  out.push(...talentActs(c, offTurn));

  /* A Defending weapon in hand: once a turn, some of its bonus moved to AC until the next turn. */
  const defending = c.traits?.defending;
  if (defending) {
    const shifted = c.effects.find((fx) => fx.mods.defending);
    out.push({
      key: 'defending',
      name: shifted ? `Defending (+${shifted.mods.defending} AC)` : 'Defending',
      cost: 'free',
      title: `Move up to ${defending.bonus} of your weapon's bonus from its attacks to your AC until the start of your next turn`,
      why: offTurn ?? ((t.usedOnce ?? []).includes('defending') ? 'once a turn' : null),
      lit: !!shifted,
      choices: Array.from({ length: defending.bonus }, (_, k) => ({
        key: `${k + 1}`,
        name: `+${k + 1} AC`,
        title: `+${k + 1} AC, -${k + 1} to hit and damage with the weapon`,
        intent: { type: 'defend.shift', creatureId: c.id, amount: k + 1 },
      })),
    });
  }
  const kengo = c.traits?.kengo;
  if (kengo?.bracingShot && inCombat)
    out.push({
      key: 'brace',
      name: t.braced ? 'Braced' : 'Bracing Shot',
      cost: 'free',
      title: `Give up your movement this turn: ranged weapon attacks +${kengo.bracingShot.toHit} to hit, +${kengo.bracingShot.damage} damage`,
      why: offTurn ?? (t.braced ? 'already braced' : t.movementUsedFt > 0 ? 'only before moving' : null),
      intent: { type: 'brace', creatureId: c.id },
      lit: !!t.braced,
    });
  const divinityLeft = (c.divinityMax ?? 0) - (c.usesSpent?.['channel-divinity'] ?? 0);
  /* The ranger's sense: a slot spent (the lowest left) to know which uncanny kinds are near. */
  if (c.traits?.primevalAwareness) {
    const slots = c.spellcasting?.slots ?? [];
    const lowest = slots.findIndex((n, k) => k > 0 && n - (c.slotsUsed[k] ?? 0) > 0);
    out.push({
      key: 'primeval-awareness',
      name: 'Primeval Awareness',
      cost: 'action',
      title: `Spend a spell slot${lowest > 0 ? ` (level ${lowest})` : ''}: sense whether aberrations, celestials, dragons, elementals, fey, fiends or undead are near, not where or how many`,
      why: action ?? (lowest < 1 ? 'no spell slot left' : null),
      intent: { type: 'primeval.awareness', creatureId: c.id },
    });
  }
  /* Guarded Stance (Sellsword): a fight's bonus action, a melee weapon in hand, +2 AC until the start of its next turn. */
  if (c.traits?.guardedStance && inCombat) {
    const guarded = c.effects.some((fx) => fx.spellId === 'guarded-stance');
    const armed = c.attacks.some((a) => a.kind === 'melee' && !a.id.startsWith('unarmed'));
    if (armed)
      out.push({
        key: 'guarded-stance',
        name: 'Guarded Stance',
        cost: 'bonus',
        title: '+2 AC until the start of your next turn',
        why: guarded ? 'on guard now' : bonus,
        intent: { type: 'guard.stance', creatureId: c.id },
        lit: guarded,
      });
  }
  /* The druid's Wild Shape: a beast to become, as an action; or, in one, its own shape again, as a bonus action. */
  const ws = c.traits?.wildShape;
  if (ws && c.form)
    out.push({
      key: 'wild-shape-end',
      name: `Leave ${c.form.name.toLowerCase()} shape`,
      cost: 'bonus',
      title: 'Your own shape again, with the hit points you had when you changed',
      why: bonus,
      intent: { type: 'wild.shape', creatureId: c.id, monsterId: null },
    });
  else if (ws) {
    const left = ws.uses - (c.usesSpent?.['wild-shape'] ?? 0);
    out.push({
      key: 'wild-shape',
      name: 'Wild Shape',
      cost: 'action',
      title: `Become a beast for up to ${ws.hours} hour${ws.hours === 1 ? '' : 's'}: its body, hit points and attacks, your own mind; no spells. ${left} of ${ws.uses} left`,
      why: action ?? (left <= 0 ? 'none left until a rest' : null),
      choices: wildShapeBeasts(ws)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((m) => ({
          key: m.id,
          name: m.name,
          title: `Challenge ${m.cr} · AC ${m.ac} · ${m.hp} HP · speed ${m.speedFt} ft${m.speedNote ? `, ${m.speedNote}` : ''} · ${m.attacks.map((a) => a.name).join(', ') || 'no attacks'}`,
          intent: { type: 'wild.shape', creatureId: c.id, monsterId: m.id },
        })),
    });
  }
  /* The druid circles: Stonefall (Stone), Aspect of the Wild (Wild Heart) and Call the Swarm (Hive), each a Wild Shape use. */
  const circle = c.traits?.circle;
  if (circle && ws) {
    const left = ws.uses - (c.usesSpent?.['wild-shape'] ?? 0);
    const noUse = c.form ? 'in your own shape only' : left < 1 ? 'no Wild Shape left until a rest' : null;
    if (circle.stonefall)
      out.push({
        key: 'stonefall',
        name: 'Stonefall',
        cost: 'action',
        title: `A Wild Shape use (${left} left): every enemy within 10 ft makes a DC ${circle.dc} Strength save or takes 2d8 bludgeoning and falls prone (half and stays up on a success)`,
        why: action ?? noUse,
        intent: { type: 'stonefall', creatureId: c.id },
      });
    if (circle.aspects) {
      const sets: Aspect[][] =
        circle.aspects >= 2
          ? [
              ['talons', 'hide'],
              ['talons', 'legs'],
              ['hide', 'legs'],
            ]
          : [['talons'], ['hide'], ['legs']];
      const what: Record<Aspect, string> = { talons: `a claw attack, +${circle.hit} to hit, 1d8+${circle.wis} slashing`, hide: '+2 AC', legs: '+15 ft speed' };
      out.push({
        key: 'aspect',
        name: 'Aspect of the Wild',
        cost: 'bonus',
        title: `A Wild Shape use (${left} left): ${circle.aspects >= 2 ? "two beasts' gifts" : "a beast's gift"} for a minute${circle.roar ? `; Primal Roar: enemies within 15 ft make a DC ${circle.dc} Wisdom save or are frightened until the end of your next turn` : ''}`,
        why: bonus ?? noUse,
        choices: sets.map((set) => ({
          key: set.join('-'),
          name: set.map((a) => ASPECT_NAMES[a]).join(' + '),
          title: set.map((a) => `${ASPECT_NAMES[a]}: ${what[a]}`).join('; '),
          intent: { type: 'aspect', creatureId: c.id, aspects: set },
        })),
      });
    }
    if (circle.swarms)
      out.push({
        key: 'swarm-call',
        name: 'Call the Swarm',
        cost: 'bonus',
        title: `A Wild Shape use (${left} left): ${circle.swarms === 1 ? 'a bee swarm comes' : `${circle.swarms} bee swarms come`} within 30 ft for a minute, ending any you called before. Click where.`,
        why: (inCombat ? bonus : null) ?? noUse,
        pick: { kind: 'dryad', points: [], count: circle.swarms, swarm: true },
      });
  }
  out.push(...huntActs(c, o, action, bonus, offTurn));
  /* The cleric's call: percentile dice, answered at or under the cleric's level (the GM says how). */
  if (c.traits?.divineIntervention) {
    const called = c.usesSpent?.['divine-intervention'] ?? 0;
    out.push({
      key: 'divine-intervention',
      name: 'Divine Intervention',
      cost: 'action',
      title: 'Call on your deity: percentile dice, answered at or under your cleric level, and the GM says how it helps',
      why: action ?? (called > 1 ? 'answered: seven days before calling again' : called ? 'called already: again after a long rest' : null),
      intent: { type: 'feature.use', creatureId: c.id, featureId: 'divine-intervention' },
    });
  }
  const flux = c.traits?.timeFlux;
  if (flux && inCombat)
    out.push({
      key: 'timeflux',
      name: 'Time Flux',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): enemies within ${flux.rangeFt} ft make a DC ${flux.dc} Wisdom save or are slowed for a round; allies within it, you too, are hasted for a round`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : null),
      intent: { type: 'timeflux', creatureId: c.id },
    });
  out.push(...smiteActs(c));
  const hands = c.traits?.layOnHands;
  if (hands) {
    const left = hands.uses - (c.usesSpent?.['lay-on-hands'] ?? 0);
    out.push({
      key: 'lay-hands',
      name: 'Lay on Hands',
      cost: 'action',
      title: `Touch a creature (or yourself) to heal up to ${hands.heal} hit points (${left} of ${hands.uses} uses left); not undead or constructs`,
      why: action ?? (left < 1 ? 'none left until a long rest' : null),
      pick: { kind: 'target', intent: 'lay.hands', name: 'Lay on Hands', send: { type: 'lay.hands', creatureId: c.id } },
    });
    out.push({
      key: 'lay-hands-cure',
      name: 'Lay on Hands: cure poison',
      cost: 'action',
      title: `Touch a poisoned creature to end its poison, for one use (${left} left)`,
      why: action ?? (left < 1 ? 'none left until a long rest' : null),
      pick: { kind: 'target', intent: 'lay.hands', name: 'Lay on Hands: cure', send: { type: 'lay.hands', creatureId: c.id, cure: true } },
    });
  }
  const sense = c.traits?.divineSense;
  if (sense) {
    const left = sense.uses - (c.usesSpent?.['divine-sense'] ?? 0);
    out.push({
      key: 'divine-sense',
      name: 'Divine Sense',
      cost: 'action',
      title: `Feel for celestials, fiends and undead within 60 ft (${left} left until a long rest): the log says how many of each`,
      why: action ?? (left < 1 ? 'none left until a long rest' : null),
      intent: { type: 'divine.sense', creatureId: c.id },
    });
  }
  /* The Tide Domain: Riptide takes every foe within 30 ft, pulled in or pushed out; Storm Surge everyone within 10 ft. */
  const tide = c.traits?.tide;
  if (tide?.riptide) {
    const foes = Object.values(o.creatures ?? {}).filter((x) => x.id !== c.id && isHostile(c, x) && isAlive(x) && !x.death.dead && withinFt(c, x, 30));
    const why = action ?? (divinityLeft < 1 ? 'none left until a rest' : !foes.length ? 'no foe within 30 ft' : null);
    const send = (pull: boolean) => ({ type: 'riptide', creatureId: c.id, targetIds: foes.map((x) => x.id), pull });
    out.push({
      key: 'riptide',
      name: 'Riptide',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): every foe within 30 ft makes a DC ${tide.dc} Strength save or takes ${tide.riptide} cold and is dragged 15 ft (half and stays on a success)`,
      why,
      choices: [
        { key: 'pull', name: 'Pull them in', title: '15 ft toward you', intent: send(true) },
        { key: 'push', name: 'Push them out', title: '15 ft away from you', intent: send(false) },
      ],
    });
  }
  if (tide?.surge) {
    const used = (c.usesSpent?.['storm-surge'] ?? 0) >= 1;
    out.push({
      key: 'storm-surge',
      name: 'Storm Surge',
      cost: 'action',
      title: `Every other creature within 10 ft, friend or foe, makes a DC ${tide.dc} Strength save or takes 3d6 bludgeoning and is thrown 10 ft back (half and stays on a success); once a short rest`,
      why: action ?? (used ? 'used: back after a short or long rest' : null),
      intent: { type: 'storm.surge', creatureId: c.id },
    });
  }
  /* The Hearth Domain: Hearthfire takes every enemy within 15 ft. */
  const hearth = c.traits?.hearth;
  if (hearth?.fire) {
    const foes = Object.values(o.creatures ?? {}).filter((x) => x.id !== c.id && isHostile(c, x) && isAlive(x) && !x.death.dead && withinFt(c, x, 15));
    out.push({
      key: 'hearthfire',
      name: 'Hearthfire',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): every enemy within 15 ft makes a DC ${hearth.dc} Dexterity save or takes ${hearth.fire} fire (half on a success)`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : !foes.length ? 'no enemy within 15 ft' : null),
      intent: { type: 'hearthfire', creatureId: c.id },
    });
  }
  /* The Crossroads Domain: Wrong Turn takes every enemy within 30 ft; Crossing swaps places with an ally clicked. */
  const way = c.traits?.crossroads;
  if (way?.turn) {
    const foes = Object.values(o.creatures ?? {}).filter((x) => x.id !== c.id && isHostile(c, x) && isAlive(x) && !x.death.dead && withinFt(c, x, 30));
    out.push({
      key: 'wrong-turn',
      name: 'Wrong Turn',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): every enemy within 30 ft makes a DC ${way.dc} Wisdom save or takes ${way.turn} psychic and moves at half speed until the end of its next turn (half the damage on a success)`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : !foes.length ? 'no enemy within 30 ft' : null),
      intent: { type: 'wrong.turn', creatureId: c.id },
    });
  }
  if (way?.crossing && (c.usesSpent?.['crossing'] ?? 0) < 1)
    out.push({
      key: 'crossing',
      name: 'Crossing',
      cost: 'bonus',
      title: 'Swap places with a willing ally you can see within 30 ft; once a short rest. Click the ally.',
      why: bonus,
      pick: { kind: 'target', intent: 'crossing', name: 'Crossing', send: { type: 'crossing', creatureId: c.id } },
    });
  const preserve = c.traits?.preserveLife;
  if (preserve)
    out.push({
      key: 'preserve-life',
      name: 'Preserve Life',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): share ${preserve.pool} hit points among your side within 30 ft, the most hurt first, none past half its maximum (not undead or constructs)`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : null),
      intent: { type: 'preserve.life', creatureId: c.id },
    });
  const sacred = c.traits?.sacredWeapon;
  if (sacred)
    out.push({
      key: 'sacred-weapon',
      name: 'Sacred Weapon',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): for a minute, +${sacred.bonus} to your weapon attack rolls, and your weapon shines`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : null),
      intent: { type: 'sacred.weapon', creatureId: c.id },
      lit: c.effects.some((fx) => fx.spellId === 'sacred-weapon'),
    });
  const turning = c.traits?.turning;
  if (turning)
    out.push({
      key: 'turn-unholy',
      name: turning.name,
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): each hostile ${turning.types.join(' or ')} within 30 ft makes a Wisdom save or is turned for a minute (frightened, no reactions) until it takes damage${turning.destroyCr !== null ? `; undead of challenge ${turning.destroyCr} or less are destroyed` : ''}`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : null),
      intent: { type: 'turn.unholy', creatureId: c.id },
    });
  /* Oath of the Radiant Star: starlight bursts over the foes within 10 ft. */
  const nova = c.traits?.nova;
  if (nova && inCombat)
    out.push({
      key: 'nova',
      name: 'Nova',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): each foe within 10 ft makes a Constitution save, 2d8 + ${nova.bonus} radiant and blinded until the end of your next turn, half and not blinded on a success`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : null),
      intent: { type: 'nova', creatureId: c.id },
    });
  /* Oath of Thorns: bleed your paladin level, capped to leave you standing, as healing for every ally within 30 ft. */
  const offering = c.traits?.offering;
  if (offering && inCombat) {
    const give = Math.min(offering.amount, c.hp + c.tempHp - 1);
    out.push({
      key: 'offering',
      name: 'Offering of Blood',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): take ${offering.amount} piercing damage, never below 1 hit point, and each ally within 30 ft regains that much`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : give < 1 ? 'no blood left to give' : null),
      intent: { type: 'offering.give', creatureId: c.id },
    });
  }
  /* The barbarian's own. Rage: a bonus action; lit while raging, and a click then lets it go. */
  const rage = c.traits?.rage;
  if (rage) {
    const left = rage.uses - (c.usesSpent?.rage ?? 0);
    const raging = c.raging !== undefined;
    const why = bonus ?? (raging ? null : rage.heavy ? 'not in heavy armor' : left < 1 ? 'no rage left until a long rest' : null);
    out.push({
      key: 'rage',
      name: raging ? 'End rage' : 'Rage',
      cost: 'bonus',
      title: raging
        ? 'Let the rage go'
        : `Rage for a minute (${left} left until a long rest): +${rage.damage} damage on Strength melee weapon hits, resistance to bludgeoning, piercing and slashing, advantage on Strength checks and saves; no spells. It dies down at the end of a turn in which you neither attacked a foe nor took damage`,
      why,
      intent: raging ? { type: 'rage.end', creatureId: c.id } : { type: 'rage', creatureId: c.id },
      lit: raging,
    });
    if (c.traits?.frenzy && !raging)
      out.push({
        key: 'rage-frenzy',
        name: 'Frenzied rage',
        cost: 'bonus',
        title: `Rage in a frenzy (${left} left): a melee weapon attack as a bonus action on each of your turns while it lasts; when it ends, disadvantage on ability checks until a long rest`,
        why,
        intent: { type: 'rage', creatureId: c.id, frenzy: true },
      });
  }
  if (c.traits?.reckless && inCombat)
    out.push({
      key: 'reckless',
      name: 'Reckless Attack',
      cost: 'free',
      title:
        'Before your first attack this turn: advantage on your Strength melee attacks this turn, but attacks against you have advantage until your next turn',
      why: offTurn ?? (c.reckless ? 'already attacking recklessly' : t.attacksMade > 0 || t.actionUsed ? 'only before your first attack' : null),
      intent: { type: 'reckless', creatureId: c.id },
      lit: !!c.reckless,
    });
  const frenzyWith = c.attacks.find((a) => a.kind === 'melee' && !a.bonusAction);
  if (c.frenzied && frenzyWith)
    out.push({
      key: 'frenzy-strike',
      name: 'Frenzied strike',
      cost: 'bonus',
      title: `A melee attack with your ${frenzyWith.name} as a bonus action`,
      why: bonus,
      pick: { kind: 'target', intent: 'frenzy.strike', name: 'Frenzied strike', send: { type: 'frenzy.strike', attackerId: c.id, attackId: frenzyWith.id } },
    });
  /* The Stormborn: a flash across the field, and a bolt called down, while raging. */
  const ride = c.traits?.rideLightning;
  if (ride) {
    const left = ride.uses - (c.usesSpent?.['ride-the-lightning'] ?? 0);
    out.push({
      key: 'ride-lightning',
      name: 'Ride the Lightning',
      cost: 'bonus',
      title: `Flash up to 15 ft to a space you can see, with no opportunity attacks (${left} left until a long rest); foes beside where you land make a DC ${ride.dc} Dexterity save or take 1d6 lightning, half on a success`,
      why: bonus ?? (c.raging === undefined ? 'only while raging' : left < 1 ? 'none left until a long rest' : null),
      pick: { kind: 'spot', name: 'Ride the Lightning', rangeFt: 15, send: { type: 'storm.ride', creatureId: c.id } },
    });
  }
  const eye = c.traits?.eyeOfStorm;
  if (eye && inCombat)
    out.push({
      key: 'eye-storm',
      name: 'Eye of the Storm',
      cost: 'free',
      title: `Once a turn while raging: a bolt on a creature within 30 ft, a DC ${eye.dc} Dexterity save, 2d8 lightning or half on a success`,
      why: offTurn ?? (c.raging === undefined ? 'only while raging' : (t.usedOnce ?? []).includes('eye-of-the-storm') ? 'once a turn' : null),
      pick: { kind: 'target', intent: 'storm.bolt', name: 'Eye of the Storm', send: { type: 'storm.bolt', creatureId: c.id } },
    });
  /* The Sigil Knight: a sigil kindled, the oldest lit one going dark in a burst past its slots. */
  const knight = c.traits?.sigilKnight;
  if (knight) {
    const on = c.sigils ?? [];
    const SIGIL_GIFT: Record<Sigil, string> = {
      ember: '1d4 fire on your weapon hits; melee attackers that hit you take 1d4 fire',
      rime: '1d4 cold on your weapon hits, which cut 10 ft off the target’s speed; enemies within 5 ft of you move at half speed',
      storm: '1d4 lightning on your weapon hits, and the target takes no reactions until its turn; +10 ft speed',
      quake: '1d4 thunder on your weapon hits, which shove the target 5 ft; +1 AC and nothing moves you',
    };
    for (const g of SIGILS) {
      const goes = on.length >= knight.slots ? on[0] : undefined;
      out.push({
        key: `sigil-${g}`,
        name: `${SIGIL_NAME[g]} Sigil`,
        cost: inCombat ? 'bonus' : 'free',
        title: `Kindle the ${SIGIL_NAME[g]} sigil: ${SIGIL_GIFT[g]}.${goes ? ` The ${SIGIL_NAME[goes]} sigil goes dark, bursting within ${knight.burstFt} ft (DC ${knight.dc} Dexterity save, 2d6, half on a success).` : ''}`,
        why: on.includes(g) ? 'lit' : inCombat ? bonus : null,
        intent: { type: 'sigil.kindle', creatureId: c.id, sigil: g },
      });
    }
  }
  /* The Defender: a foe beside it slammed back and down. */
  const bash = c.traits?.defender?.bash;
  if (bash && inCombat)
    out.push({
      key: 'shield-bash',
      name: 'Shield Bash',
      cost: 'bonus',
      title: `Slam a foe within 5 ft: a DC ${bash.dc} Strength save, or it is driven 10 ft back and knocked prone`,
      why: bonus,
      pick: { kind: 'target', intent: 'shield.bash', name: 'Shield Bash', send: { type: 'shield.bash', creatureId: c.id } },
    });
  /* The Fletchwarden: a marked shaft nocked for the next bow shot, the Fated Shaft, a quick second shot, a storm of arrows, waymarks linked. */
  const fw = c.traits?.fletchwarden;
  if (fw && inCombat) {
    const left = fw.uses - (c.usesSpent?.['marked-shafts'] ?? 0);
    const nocked = t.nocked;
    const marked = (t.usedOnce ?? []).includes('marked-shaft');
    for (const s of SHOTS)
      out.push({
        key: `shaft-${s}`,
        name: `${SHOT_NAME[s]} Shaft`,
        cost: 'free',
        title: `Nock a marked shaft for your next bow shot this turn (${left} left until a short rest): +1d8 and ${SHOT_GIFT[s](fw.dc)}.${nocked && !nocked.fated ? ' Nocked again, it changes the shot.' : ''}`,
        why: offTurn ?? (nocked?.shots.includes(s) ? 'nocked' : nocked ? null : marked ? 'one a turn' : left < 1 ? 'none left until a short rest' : null),
        lit: !!nocked?.shots.includes(s),
        intent: { type: 'shaft.nock', creatureId: c.id, shot: s },
      });
    if (fw.fated)
      out.push({
        key: 'fated-shaft',
        name: 'Fated Shaft',
        cost: 'free',
        title:
          'Once a short rest: your next bow shot cannot miss, strikes as a critical hit, and carries two marked shots (nock each after this), spending no marked shafts',
        why: offTurn ?? (nocked?.fated ? 'nocked' : (c.usesSpent?.['fated-shaft'] ?? 0) > 0 ? 'none left until a short rest' : null),
        lit: !!nocked?.fated,
        intent: { type: 'shaft.nock', creatureId: c.id, fated: true },
      });
    const bow = c.attacks.find((a) => a.kind === 'ranged' && /bow/i.test(a.id) && !/crossbow/i.test(a.id) && !a.id.endsWith('-thrown'));
    if (fw.nockAndLoose && bow)
      out.push({
        key: 'nock-and-loose',
        name: 'Nock and Loose',
        cost: 'bonus',
        title: `After the Attack action, one more ${bow.name} shot, without your ability modifier on its damage`,
        why: bonus ?? (t.attacksMade === 0 ? 'after the Attack action' : null),
        pick: { kind: 'target', intent: 'attack', name: 'Nock and Loose', send: { type: 'attack', attackerId: c.id, attackId: bow.id, nock: true } },
      });
    if (fw.storm)
      out.push({
        key: 'storm-of-shafts',
        name: 'Storm of Shafts',
        cost: 'action',
        title: 'Your action: one attack roll against every foe within 30 ft of the creature you pick (no marked shot rides on it)',
        why: action,
        pick: { kind: 'target', intent: 'shaft.storm', name: 'Storm of Shafts', send: { type: 'shaft.storm', creatureId: c.id } },
      });
    if (fw.waymarks) {
      out.push({
        key: 'tripwire',
        name: 'Tripwire',
        cost: 'bonus',
        title: 'Link two of your waymarks within 30 ft of each other: a foe crossing the line takes 2d6 piercing and makes a Dexterity save or falls prone',
        why: bonus,
        pick: { kind: 'link', name: 'Tripwire', as: 'tripwire', from: null },
      });
      out.push({
        key: 'tether',
        name: 'Tether',
        cost: 'bonus',
        title:
          'Link a waymark whose stake pins a creature to another within 30 ft: the creature cannot move more than 15 ft from the other, even once it pulls free',
        why: bonus,
        pick: { kind: 'link', name: 'Tether', as: 'tether', from: null },
      });
    }
  }
  /* Staked: pull free, with the action and a Strength check. */
  if (c.pinned)
    out.push({
      key: 'pull-free',
      name: 'Pull free',
      cost: 'action',
      title: `Tear loose the stake that pins you: a DC ${c.pinned} Strength check`,
      why: action,
      intent: { type: 'pin.pull', creatureId: c.id },
    });
  /* The Sunforged: the noon sun let loose, once a rage. */
  const flare = c.traits?.solarFlare;
  if (flare && inCombat)
    out.push({
      key: 'solar-flare',
      name: 'Solar Flare',
      cost: 'bonus',
      title: `Once a rage: every enemy within 15 ft makes a DC ${flare.dc} Constitution save, 2d8 radiant and blinded until the end of its next turn, or half and not blinded`,
      why: bonus ?? (c.raging === undefined ? 'only while raging' : (c.usesSpent?.['solar-flare'] ?? 0) > 0 ? 'once a rage' : null),
      intent: { type: 'sun.flare', creatureId: c.id },
    });
  /* The Siegebreaker: the ground broken under everyone near, while raging. */
  const quake = c.traits?.earthshaker;
  if (quake) {
    const left = quake.uses - (c.usesSpent?.['earthshaker'] ?? 0);
    out.push({
      key: 'earthshaker',
      name: 'Earthshaker',
      cost: 'action',
      title: `Slam the ground (${left} left until a long rest): every other creature within 10 ft makes a DC ${quake.dc} Strength save, 2d8 thunder and knocked prone, or half on a success; the ground there is difficult terrain until your next turn`,
      why: action ?? (c.raging === undefined ? 'only while raging' : left < 1 ? 'none left until a long rest' : null),
      intent: { type: 'earth.shake', creatureId: c.id },
    });
  }
  const dread = c.traits?.intimidating;
  if (dread && inCombat)
    out.push({
      key: 'intimidate',
      name: 'Intimidating Presence',
      cost: 'action',
      title: `A creature within 30 ft makes a DC ${dread.dc} Wisdom save or is frightened until your next turn`,
      why: action,
      pick: { kind: 'target', intent: 'intimidate', name: 'Intimidating Presence', send: { type: 'intimidate', creatureId: c.id } },
    });
  /* Shackled Knight: a chain cast to drag a creature in and hold it; the broken oath's strength in the knight's weapon. */
  if (c.traits?.bindingChain && inCombat)
    out.push({
      key: 'binding-chain',
      name: 'Binding Chain',
      cost: 'bonus',
      title: `Channel Divinity (${divinityLeft} left): a creature within 30 ft makes a Strength save or is dragged up to 15 ft toward you and restrained until the end of its next turn`,
      why: bonus ?? (divinityLeft < 1 ? 'none left until a rest' : null),
      pick: { kind: 'target', intent: 'chain.bind', name: 'Binding Chain', send: { type: 'chain.bind', creatureId: c.id } },
    });
  const forsworn = c.traits?.forswornStrength;
  if (forsworn)
    out.push({
      key: 'forsworn-strength',
      name: 'Forsworn Strength',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): for a minute your weapon hits deal 1d8 more necrotic, and you gain ${forsworn.tempHp} temporary hit points`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : null),
      intent: { type: 'forsworn.strength', creatureId: c.id },
      lit: c.effects.some((fx) => fx.spellId === 'forsworn-strength'),
    });
  /* The College of Masks: a mask is an action and an inspiration die; a new one takes the old one's place. */
  const masks = c.traits?.masks;
  if (masks) {
    const left = (c.inspirationMax ?? 0) - (c.usesSpent?.['bardic-inspiration'] ?? 0);
    const worn = c.concentration?.spellId.startsWith('mask-') ? c.concentration.spellId.slice(5) : null;
    for (const [mask, name, what] of MASKS_SHOWN(masks))
      out.push({
        key: `mask-${mask}`,
        name,
        cost: 'action',
        title: `Bardic Inspiration (${left} left), concentration up to a minute, a 30-ft aura around you: ${what}`,
        why: action ?? (left < 1 ? 'no Bardic Inspiration left until a rest' : null),
        intent: { type: 'mask.don', creatureId: c.id, mask },
        lit: worn === mask,
      });
  }
  /* Channel Weaver: Siphon turns the staff's Charge into a spell slot instead of loosing it (Discharge is a spell). */
  const weaver = c.traits?.weaver;
  if (weaver?.siphon) {
    const charge = weaveCharge(c);
    const level = Math.min(3, Math.floor(charge / 2));
    out.push({
      key: 'siphon',
      name: 'Siphon',
      cost: 'bonus',
      title: `Once per long rest: the staff's Charge (${charge}) becomes a spell slot of half its level, at most 3rd${level ? ` (level ${level})` : ''}; Gather the Weave ends`,
      why: bonus ?? ((c.usesSpent?.['weave-siphon'] ?? 0) >= weaver.siphon ? 'used until a long rest' : level < 1 ? 'the staff needs 2 Charge' : null),
      intent: { type: 'siphon', creatureId: c.id },
    });
  }
  /* Mirrorsoul: Glass Step trades places with the reflection. */
  if (c.traits?.mirrorsoul?.step) {
    const out_ = c.effects.some((f) => f.spellId === MIRROR_REFLECTION && f.mods.summon);
    out.push({
      key: 'glass-step',
      name: 'Glass Step',
      cost: 'bonus',
      title: 'Trade places with your reflection, a teleport: no opportunity attacks',
      why: bonus ?? (out_ ? null : 'no reflection out: cast Reflection first'),
      intent: { type: 'glass.step', creatureId: c.id },
    });
  }
  /* One with Shadows: invisible in dim light or darkness, till it moves, attacks or casts. */
  if (c.traits?.shadowMerge) {
    const hidden = c.effects.some((f) => f.spellId === 'one-with-shadows');
    out.push({
      key: 'shadows',
      name: 'One with Shadows',
      cost: 'action',
      title: 'In dim light or darkness: become invisible until you move, attack or cast a spell',
      why: hidden ? 'hidden now' : inCombat ? action : null,
      intent: { type: 'shadows.merge', creatureId: c.id },
      lit: hidden,
    });
  }
  /* Hide in Plain Sight: a minute's camouflage out of a fight; +10 to Stealth until it moves. */
  if (c.traits?.camouflage) {
    const on = c.effects.some((f) => f.spellId === 'hide-in-plain-sight');
    out.push({
      key: 'camouflage',
      name: on ? 'Camouflaged' : 'Hide in Plain Sight',
      cost: 'free',
      title: on
        ? 'Camouflaged: +10 to Stealth checks until you move. Click to stand it down'
        : 'Spend a minute camouflaging yourself against the ground or a wall: +10 to Stealth checks until you move',
      why: on ? null : c.inCombat ? 'takes a minute: not in a fight' : null,
      intent: { type: 'camouflage', creatureId: c.id },
      lit: on,
    });
  }
  /* The College of Song: a verse is a bonus action and an inspiration die, three rounds, no concentration. */
  const verses = c.traits?.verses;
  if (verses) {
    const left = (c.inspirationMax ?? 0) - (c.usesSpent?.['bardic-inspiration'] ?? 0);
    /* Lit: a verse it stands in (its own, or another bard's of its side). */
    const sung = new Set(c.verses ?? []);
    for (const [verse, name, what] of VERSES_SHOWN)
      out.push({
        key: `verse-${verse}`,
        name,
        cost: 'bonus',
        title: `Bardic Inspiration (${left} left), 3 rounds, no concentration; you and allies within ${verses.radiusFt} ft: ${what}${verses.max > 1 ? ' (two verses at once)' : ''}`,
        why: bonus ?? (left < 1 ? 'no Bardic Inspiration left until a rest' : null),
        intent: { type: 'verse.sing', creatureId: c.id, verse },
        lit: sung.has(verse),
      });
  }
  /* The College of Dance: a dance is a bonus action and an inspiration die, on its own turn, not in medium or heavy armor. */
  const dances = c.traits?.dances;
  if (dances && inCombat) {
    const left = (c.inspirationMax ?? 0) - (c.usesSpent?.['bardic-inspiration'] ?? 0);
    const lit = new Set([c.waltzing && 'waltz', c.tumbling && 'tarantella', t.ballet && 'ballet']);
    for (const [dance, name, what] of DANCES_SHOWN) {
      const intent = { type: 'dance', creatureId: c.id, dance };
      out.push({
        key: `dance-${dance}`,
        name,
        cost: 'bonus',
        title: `Bardic Inspiration (${left} left): ${what}`,
        why: bonus ?? (dances.armored ? 'not in medium or heavy armor' : left < 1 ? 'no Bardic Inspiration left until a rest' : null),
        ...(dance === 'pas-de-deux' ? { pick: { kind: 'target', intent: 'dance', name, send: intent } as const } : { intent }),
        lit: lit.has(dance),
      });
    }
  }
  const song = c.traits?.dryadSong;
  if (song) {
    const left = (song.uses ?? 0) - (c.usesSpent?.['song-of-the-dryad'] ?? 0);
    out.push({
      key: 'dryad',
      name: 'Song of the Dryad',
      cost: 'bonus',
      title: `Song of the Dryad (${left} left until a short rest): ${song.count === 1 ? 'a dryad appears' : `${song.count} dryads appear`} within 60 ft for a minute${song.wolves ? ', each with a dire wolf' : ''}. Click where.`,
      why: (inCombat ? bonus : null) ?? (left < 1 ? 'none left until a short rest' : null),
      pick: { kind: 'dryad', points: [], count: song.count },
    });
  }
  if (c.singer)
    for (const [k, label, what] of SONGS) {
      const singing = c.effects.some((fx) => fx.mods.song === k);
      out.push({
        key: `song-${k}`,
        name: label,
        cost: 'action',
        title: `${label}: ${what} (friends within 30 ft of it)`,
        why: singing ? 'sung now' : inCombat ? action : null,
        intent: { type: 'dryad.sing', creatureId: c.id, song: k },
        lit: singing,
      });
    }
  /* The monk's own: Martial Arts and Flurry of Blows after the Attack action, ki for Patient Defense and Step of the Wind, Stunning Strike readied, Stillness of Mind. */
  const monk = c.traits?.monk;
  if (monk) {
    const kiLeft = (c.kiMax ?? 0) - (c.usesSpent?.ki ?? 0);
    const noKi = kiLeft < 1 ? 'no ki left' : null;
    const fist = c.attacks.find((a) => a.id === 'unarmed');
    const afterAttack = inCombat && t.attacksMade === 0 ? 'after the Attack action' : null;
    if (monk.martialArts && fist && inCombat)
      out.push({
        key: 'martial-arts',
        name: 'Martial Arts strike',
        cost: 'bonus',
        title: 'After the Attack action: one unarmed strike as your bonus action',
        why: bonus ?? afterAttack,
        pick: { kind: 'target', intent: 'attack', name: 'Martial Arts strike', send: { type: 'attack', attackerId: c.id, attackId: 'unarmed', martial: true } },
      });
    if (monk.ki && fist && inCombat) {
      const going = (t.flurry ?? 0) > 0;
      /* Open Hand Technique: a Flurry tile for each technique, which holds for the strikes after it. */
      const ways: (Technique | null)[] = monk.openHand ? [...TECHNIQUES] : [null];
      for (const way of ways) {
        const named = way ? `Flurry of Blows: ${TECHNIQUE_NAME[way]}` : 'Flurry of Blows';
        out.push({
          key: way ? `flurry-${way}` : 'flurry',
          name: going ? `${named} (${t.flurry} left)` : named,
          cost: going ? 'free' : 'bonus',
          title:
            (going
              ? `Your flurry's next unarmed strike (${t.flurry} left this turn)`
              : `1 ki (${kiLeft} left), after the Attack action: two unarmed strikes as your bonus action`) +
            (way ? `. A hit ${TECHNIQUE_GIFT[way](monk.dc)}` : ''),
          why: going ? offTurn : (bonus ?? afterAttack ?? noKi),
          lit: going && (!way || (t.technique ?? 'topple') === way),
          pick: {
            kind: 'target',
            intent: 'attack',
            name: named,
            send: { type: 'attack', attackerId: c.id, attackId: 'unarmed', flurry: true, ...(way ? { technique: way } : {}) },
          },
        });
      }
    }
    if (monk.wholeness) {
      const used = (c.usesSpent?.['wholeness-of-body'] ?? 0) > 0;
      out.push({
        key: 'wholeness',
        name: 'Wholeness of Body',
        cost: 'action',
        title: `Your action: regain ${monk.wholeness.amount} hit points (once a long rest)`,
        why: used ? 'used until a long rest' : inCombat ? action : null,
        intent: { type: 'wholeness', creatureId: c.id },
      });
    }
    if (monk.ki && inCombat) {
      const kiAct = (key: string, name: string, act: 'dodge' | 'dash' | 'disengage', what: string) =>
        out.push({
          key,
          name,
          cost: 'bonus',
          title: `1 ki (${kiLeft} left): ${what} as your bonus action`,
          why: bonus ?? noKi,
          intent: { type: 'action', creatureId: c.id, action: act, bonus: true, ki: true },
        });
      kiAct('patient-defense', 'Patient Defense', 'dodge', 'the Dodge action');
      kiAct('step-dash', 'Step of the Wind: Dash', 'dash', 'the Dash action');
      kiAct('step-disengage', 'Step of the Wind: Disengage', 'disengage', 'the Disengage action');
    }
    if (monk.stun) {
      const readied = c.effects.some((fx) => fx.mods.stunningStrike);
      out.push({
        key: 'stunning-strike',
        name: 'Stunning Strike',
        cost: 'free',
        title: readied
          ? `Readied: your next melee weapon hit spends 1 ki, and the target makes a DC ${monk.dc} Constitution save or is stunned until the end of your next turn. Click to stand it down`
          : `Ready it (${kiLeft} ki left): your next melee weapon hit spends 1 ki, and the target makes a DC ${monk.dc} Constitution save or is stunned until the end of your next turn. A miss spends nothing`,
        why: readied ? null : noKi,
        lit: readied,
        intent: { type: 'stun.ready', creatureId: c.id, on: !readied },
      });
    }
    /* The Iron Bell: Toll the foes its strikes left ringing (free, once a turn), and the Great Bell. */
    const bell = c.traits?.ironBell;
    if (bell?.resonance && inCombat) {
      const rung = Object.values(o.creatures ?? {}).flatMap((x) => {
        const fx = x.effects.find((e) => e.mods.rings && e.caster.id === c.id);
        return fx && isAlive(x) && !x.death.dead && isHostile(c, x) && withinFt(c, x, 30) ? [fx.mods.rings!] : [];
      });
      const rings = rung.reduce((a, b) => a + b, 0);
      out.push({
        key: 'bell-toll',
        name: rung.length ? `Toll (${rung.length} ringing)` : 'Toll',
        cost: 'free',
        title: `1 ki (${kiLeft} left), once a turn: each ringing foe within 30 ft takes 1d8 thunder a ring (${rings} in all), then makes a DC ${monk.dc} Constitution save or is deafened and loses its reactions until your next turn`,
        why: offTurn ?? (t.tolled ? 'once a turn' : null) ?? noKi ?? (rung.length ? null : 'no ringing foe within 30 ft'),
        intent: { type: 'bell.toll', creatureId: c.id },
      });
    }
    if (bell?.greatBell) {
      const left = bell.greatBell.uses - (c.usesSpent?.['great-bell'] ?? 0);
      out.push({
        key: 'bell-great',
        name: 'Great Bell',
        cost: 'action',
        title: `Your action and 3 ki (${kiLeft} left; ${left} use left until a short rest): each foe within 20 ft takes 4d8 thunder, a DC ${monk.dc} Constitution save for half; failing, it is driven 10 ft and knocked prone`,
        why: (inCombat ? action : null) ?? (left < 1 ? 'used until a short rest' : kiLeft < 3 ? 'needs 3 ki' : null),
        intent: { type: 'bell.great', creatureId: c.id },
      });
    }
    /* The Lantern Moth: the Inner Lantern opened or shuttered, and the Flare. */
    const moth = c.traits?.lanternMoth;
    if (moth?.lantern) {
      const open = !!c.lanternLit;
      out.push({
        key: 'lantern',
        name: open ? 'Shutter the lantern' : 'Open the lantern',
        cost: 'bonus',
        title: open
          ? 'Shutter your inner lantern: no light, and no lure'
          : 'Open your inner lantern: bright light 15 ft, dim 15 ft more; foes in the bright light have disadvantage attacking anyone but you',
        why: inCombat ? bonus : null,
        lit: open,
        intent: { type: 'lantern', creatureId: c.id, open: !open },
      });
    }
    if (moth?.flare) {
      const left = moth.flare.uses - (c.usesSpent?.flare ?? 0);
      out.push({
        key: 'flare',
        name: 'Flare',
        cost: 'action',
        title: `Your action and 3 ki (${kiLeft} left; ${left} use left until a short rest): each foe within 30 ft that can see you makes a DC ${monk.dc} Wisdom save or is pulled 15 ft toward you, blinded until the end of your next turn, and drawn to you for a minute`,
        why: (inCombat ? action : null) ?? (left < 1 ? 'used until a short rest' : kiLeft < 3 ? 'needs 3 ki' : null),
        intent: { type: 'lantern.flare', creatureId: c.id },
      });
    }
    /* The Serpent: Venom Fang readied for the next unarmed hit (once a turn), and Thousand Fangs. */
    const serpent = c.traits?.serpent;
    if (serpent?.venom) {
      const readied = c.effects.some((fx) => fx.mods.venomReady);
      out.push({
        key: 'venom-fang',
        name: 'Venom Fang',
        cost: 'free',
        title: readied
          ? `Readied: your next unarmed hit (once a turn) spends 1 ki for 2d6 more poison, and the target makes a DC ${monk.dc} Constitution save or is poisoned until the end of your next turn. Click to stand it down`
          : `Ready it (${kiLeft} ki left): your next unarmed hit (once a turn) spends 1 ki for 2d6 more poison, and the target makes a DC ${monk.dc} Constitution save or is poisoned until the end of your next turn. A miss spends nothing`,
        why: readied ? null : noKi,
        lit: readied,
        intent: { type: 'venom.ready', creatureId: c.id, on: !readied },
      });
    }
    if (serpent?.fangs) {
      const left = serpent.fangs.uses - (c.usesSpent?.['thousand-fangs'] ?? 0);
      const reach = c.attacks.find((a) => a.id === 'unarmed')?.reachFt ?? 5;
      const near = Object.values(o.creatures ?? {}).filter((x) => x.id !== c.id && isAlive(x) && !x.death.dead && isHostile(c, x) && withinFt(c, x, reach));
      out.push({
        key: 'thousand-fangs',
        name: near.length ? `Thousand Fangs (${near.length})` : 'Thousand Fangs',
        cost: 'action',
        title: `Your action and 3 ki (${kiLeft} left; ${left} use left until a short rest): an unarmed strike at every foe within your ${reach} ft reach, each hit carrying Venom Fang for no ki`,
        why: (inCombat ? action : null) ?? (left < 1 ? 'used until a short rest' : kiLeft < 3 ? 'needs 3 ki' : near.length ? null : 'no foe within reach'),
        intent: { type: 'fangs', creatureId: c.id },
      });
    }
    if (monk.stillness && (c.conditions.includes('charmed') || c.conditions.includes('frightened')))
      out.push({
        key: 'stillness',
        name: 'Stillness of Mind',
        cost: 'action',
        title: 'Your action: end being charmed or frightened',
        why: inCombat ? action : null,
        intent: { type: 'stillness', creatureId: c.id },
      });
  }
  const whirlWith = c.attacks
    .filter((a) => a.kind === 'melee' && a.monk)
    .sort((a, b) => (a.id === 'unarmed' ? 1 : 0) - (b.id === 'unarmed' ? 1 : 0) || b.toHit - a.toHit)[0];
  if (kengo?.whirlwind && inCombat && whirlWith) {
    const kiLeft = (c.kiMax ?? 0) - (c.usesSpent?.ki ?? 0);
    out.push({
      key: 'whirlwind',
      name: 'Whirlwind',
      cost: 'action',
      title: `1 ki (${kiLeft} left): two ${whirlWith.name} attacks against every enemy within reach`,
      why: action ?? (kiLeft < 1 ? 'no ki left' : null),
      intent: { type: 'whirlwind', creatureId: c.id, attackId: whirlWith.id },
    });
  }
  out.push(...petActs(c, o, action, bonus));
  /* A spell's weapon, or a companion acting in its owner's turn (creatures with turns of their own act on them). */
  for (const fx of c.effects.filter((x) => x.mods.summon && x.spellId !== 'song-of-the-dryad' && !o.creatures?.[x.mods.summon]?.bond)) {
    const it = o.creatures?.[fx.mods.summon!];
    const link = it?.summon;
    /* A bee swarm: once the hive has answered this turn, the next swarm's command is free; each acts once a turn. */
    const used = t.usedOnce ?? [];
    const cost = link?.pet ? (link.cost ?? 'none') : it?.swarm && used.includes('hive') ? 'none' : 'bonus';
    out.push({
      key: `summon-${fx.id}`,
      name: `Use ${fx.name}`,
      cost: cost === 'none' ? 'free' : cost,
      title: it?.swarm
        ? `Click an enemy to sting it, ${c.traits?.circle?.jelly ? 'a friend to feed it (Royal Jelly), ' : ''}or a place to move it (up to ${link?.moveFt ?? 30} ft)`
        : link?.pet
          ? `Click a creature to strike it${cost === 'none' ? '' : ` (your ${cost === 'bonus' ? 'bonus action' : 'action'})`}, or a place to move it (up to ${link.moveFt} ft)`
          : 'Click a creature to strike it (the weapon flies up to 20 ft to reach it), or a place to move it',
      why:
        it?.swarm && inCombat && used.includes(`hive:${it.id}`)
          ? 'it has acted this turn'
          : inCombat
            ? cost === 'bonus'
              ? bonus
              : cost === 'action'
                ? action
                : offTurn
            : null,
      pick: { kind: 'summon', summonId: fx.mods.summon! },
    });
  }
  out.push(...zoneActs(c, o));

  /* Held in concentration: a mark to move once its creature drops, a touch to make again. */
  const conc = c.concentration;
  if (conc && spell(conc.spellId)?.steps.some((st) => st.op === 'apply' && st.mods?.mark)) {
    const standing = conc.targets.map((r) => o.creatures?.[r.id]).find((x) => x && x.hp > 0 && !x.death.dead);
    out.push({
      key: 'mark',
      name: `Move ${conc.name}`,
      cost: 'bonus',
      title: `Once its creature drops to 0 hit points, move ${conc.name} to another: click it`,
      why: standing ? `once ${standing.name} drops` : inCombat ? bonus : null,
      pick: { kind: 'target', intent: 'mark.move', name: `Move ${conc.name}` },
    });
  }
  if (conc && c.effects.some((fx) => fx.id === conc.effectId && fx.mods.touch))
    out.push({
      key: 'touch',
      name: `${conc.name}: touch`,
      cost: 'action',
      title: `${conc.name} again: a melee spell attack on a creature within reach. Click it`,
      why: inCombat ? action : null,
      pick: { kind: 'target', intent: 'spell.repeat', name: `${conc.name}: touch` },
    });
  return out;
}

/** A familiar and companions: calling them, sending them away; Pact of the Chain's strike. */
function petActs(c: Creature, o: SpecialContext, action: string | null, bonus: string | null): Special[] {
  const out: Special[] = [];
  const here = (key: string) => Object.values(o.creatures ?? {}).filter((x) => (x.bond ?? x.summon)?.casterId === c.id && (x.bond ?? x.summon)?.pet === key);
  const fam = c.pets?.[FAMILIAR];
  if (fam) {
    const out_ = here(FAMILIAR)[0];
    if (!out_)
      out.push({
        key: 'familiar-call',
        name: `Call ${fam.name}`,
        cost: 'action',
        title: `${fam.name} comes back from its pocket of elsewhere, within 30 ft of you: click where`,
        why: o.inCombat ? action : null,
        pick: { kind: 'pet', key: FAMILIAR, name: fam.name },
      });
    else {
      out.push({
        key: 'familiar-dismiss',
        name: `Dismiss ${out_.name}`,
        cost: 'action',
        title: `Send ${out_.name} to its pocket of elsewhere; it keeps its hit points till you call it back`,
        why: o.inCombat ? action : null,
        intent: { type: 'pet.dismiss', creatureId: c.id, key: FAMILIAR },
      });
      if (c.traits?.pactChain && o.inCombat) {
        const t = c.turn;
        const spent = (t.attacksMade === 0 && t.actionUsed) || t.attacksMade >= c.attacksPerAction;
        out.push({
          key: 'familiar-strike',
          name: `${out_.name} strikes`,
          cost: 'action',
          title: `Pact of the Chain: give up one attack of your Attack action; ${out_.name} attacks with its reaction. Click a creature`,
          why:
            (o.isTurn ? null : 'on its turn') ?? (spent ? 'no attack left to give up' : out_.turn.reactionUsed ? `${out_.name} has used its reaction` : null),
          pick: { kind: 'target', intent: 'familiar.strike', name: `${out_.name} strikes`, send: { type: 'familiar.strike', creatureId: c.id } },
        });
      }
    }
  }
  out.push(...schoolActs(c, o, { action, bonus }));
  for (const comp of o.companions ?? []) {
    const standing = here(comp.id);
    const rec = c.pets?.[comp.id];
    const rebuild = comp.summon.when === 'rest' && rec?.gone;
    if (standing.length < comp.limit) {
      const cost = rebuild ? (comp.rebuild?.cost ?? 'action') : comp.summon.cost;
      const why = o.inCombat ? (cost === 'action' ? action : cost === 'bonus' ? bonus : null) : null;
      const spends = rebuild ? comp.rebuild?.spends : comp.summon.when === 'use' ? comp.summon.spends : undefined;
      const what = spends ? ` (spends ${spends === 'spell-slot' ? 'a spell slot' : spends})` : '';
      for (const m of comp.modes?.length ? comp.modes : [null])
        out.push({
          key: `companion-${comp.id}${m ? `-${m.id}` : ''}`,
          name: `${rebuild ? 'Rebuild' : 'Call'} ${comp.name}${m ? `: ${m.name}` : ''}`,
          cost: cost === 'none' ? 'free' : cost,
          title: `${m?.text ?? comp.text}${what}. Click where, within 30 ft`,
          why: why ?? (rebuild && !comp.rebuild ? 'destroyed: back after a long rest' : null),
          pick: { kind: 'pet', key: comp.id, name: comp.name, ...(m ? { mode: m.id } : {}) },
        });
    }
    if (standing.length)
      out.push({
        key: `companion-${comp.id}-dismiss`,
        name: `Dismiss ${comp.name}`,
        cost: 'free',
        title: `Send ${comp.name} away; it keeps its hit points`,
        why: null,
        intent: { type: 'pet.dismiss', creatureId: c.id, key: comp.id },
      });
  }
  return out;
}

/** Its spells left on the map: where to roll or move them, or where a bolt falls. */
function zoneActs(c: Creature, o: SpecialContext): Special[] {
  const t = c.turn;
  const off = o.inCombat && !o.isTurn ? 'on its turn' : null;
  return o.zones.map((z) => {
    const cost = z.kind === 'orb' ? 'bonus' : 'action';
    const used = o.inCombat && (cost === 'bonus' ? t.bonusUsed : t.actionUsed) ? (cost === 'bonus' ? 'Bonus action used' : 'Action used') : null;
    return {
      key: `zone-${z.id}`,
      name: z.kind === 'orb' ? `Roll ${z.name}` : z.kind === 'beam' ? `Move ${z.name}` : 'Call a bolt',
      cost,
      title:
        z.kind === 'orb'
          ? `Roll it up to ${z.reachFt} ft; it stops against a creature it rams, which saves`
          : z.kind === 'beam'
            ? `Move it up to ${z.reachFt} ft`
            : `Within ${z.reachFt} ft of the cloud`,
      why: o.engineOff ? null : (off ?? used),
      pick: { kind: 'zone', zoneId: z.id },
    };
  });
}

/** Alchemic Shift's three changes. */
const SHIFT_SHOWN: Record<(typeof SHIFT_FORMS)[number], [string, string]> = {
  swim: ['Gills and grip', 'swim and climb at your walking speed, and breathe water'],
  sight: ['Eyes for the dark', 'darkvision to 60 ft'],
  speed: ['Quick legs', '+10 ft of walking speed'],
};

/** A wizard's arcane school: what it does by its own hand. */
function schoolActs(c: Creature, o: SpecialContext, busy: { action: string | null; bonus: string | null }): Special[] {
  const w = c.traits?.wizard;
  if (!w) return [];
  const out: Special[] = [];
  const spent = (key: string, rest: 'short' | 'long') =>
    (c.usesSpent?.[key] ?? 0) >= 1 ? `used: back after a ${rest === 'short' ? 'short or long' : 'long'} rest` : null;
  const send = (act: string, more: object = {}) => ({ type: 'school', creatureId: c.id, act, ...more });
  if (w.flicker)
    out.push({
      key: 'school-flicker',
      name: 'Flicker',
      cost: 'bonus',
      title: 'Your outline smears: attacks against you have disadvantage until the start of your next turn (once a short rest)',
      why: busy.bonus ?? spent('flicker', 'short'),
      intent: send('flicker'),
    });
  if (w.read)
    out.push({
      key: 'school-read',
      name: 'Read the Foe',
      cost: 'bonus',
      title:
        'A creature within 60 ft that you can see: until the start of your next turn its attacks on you, or on a friend within 5 ft of you, have disadvantage (once a short rest). Click it',
      why: busy.bonus ?? spent('read-the-foe', 'short'),
      pick: { kind: 'target', intent: 'school', name: 'Read the Foe', send: send('read') },
    });
  if (w.shift) {
    const why = busy.bonus ?? spent('alchemic-shift', 'short');
    out.push({
      key: 'school-shift',
      name: 'Alchemic Shift',
      cost: 'bonus',
      title: 'Change your body for a minute (once a short rest): pick one',
      why,
      choices: SHIFT_FORMS.map((f) => ({ key: f, name: SHIFT_SHOWN[f][0], title: SHIFT_SHOWN[f][1], intent: send('shift', { form: f }) })),
    });
  }
  if (w.unravel)
    out.push({
      key: 'school-unravel',
      name: 'Unravel',
      cost: 'action',
      title:
        'End one spell of 3rd level or lower on a creature within 30 ft: a blessing on a foe, a curse on a friend, the highest first (once a long rest). Click the creature',
      why: busy.action ?? spent('unravel', 'long'),
      pick: { kind: 'target', intent: 'school', name: 'Unravel', send: send('unravel') },
    });
  if (w.doorstep && c.effects.some((fx) => fx.mods.doorstep))
    out.push({
      key: 'school-doorstep',
      name: 'Doorstep',
      cost: 'free',
      title: 'Your conjuration leaves a door ajar: step up to 10 ft to a space you can see, this turn, provoking nothing',
      why: o.inCombat && !o.isTurn ? 'on its turn' : null,
      pick: { kind: 'spot', name: 'Doorstep', rangeFt: 10, send: send('doorstep') },
    });
  for (const fx of w.compel ? c.effects.filter((x) => x.mods.compel) : []) {
    const t = o.creatures?.[fx.mods.compel!];
    if (!t) continue;
    out.push({
      key: `school-compel-${t.id}`,
      name: `Compelled Step: ${t.name}`,
      cost: 'free',
      title: `${t.name} failed against your enchantment: walk it up to 10 ft in a straight line, this turn; it provokes no attacks. Click where`,
      why: null,
      pick: { kind: 'spot', name: `Compelled Step (${t.name})`, rangeFt: 10, from: t.pos, send: send('compel', { targetId: t.id }) },
    });
  }
  if (w.puppet && o.inCombat)
    for (const t of Object.values(o.creatures ?? {}).filter((x) => x.id !== c.id && charmedBy(x).includes(c.id)))
      out.push({
        key: `school-puppet-${t.id}`,
        name: `Puppet's String: ${t.name}`,
        cost: 'bonus',
        title: `${t.name}, charmed by you, spends its reaction on an attack against the creature you click (once a long rest)`,
        why: busy.bonus ?? spent('puppets-string', 'long') ?? (t.turn.reactionUsed ? `${t.name} has used its reaction` : null),
        pick: { kind: 'target', intent: 'school', name: `Puppet's String (${t.name})`, send: send('puppet', { targetId: t.id }), as: 'victimId' },
      });
  if (w.decoy)
    out.push({
      key: 'school-decoy',
      name: 'Decoy',
      cost: 'bonus',
      title: `An illusory double of you within 30 ft for a minute: AC ${w.dc}, 1 hit point; it moves 30 ft as you bid (once a short rest). Click where`,
      why: busy.bonus ?? spent('decoy', 'short'),
      pick: { kind: 'spot', name: 'Decoy', rangeFt: 30, send: send('decoy') },
    });
  if (w.bone)
    out.push({
      key: 'school-bone',
      name: 'Bone Servant',
      cost: 'bonus',
      title: 'A humanoid fallen within 30 ft rises as a skeleton that fights at your side for a minute (once a long rest). Click the body',
      why: busy.bonus ?? spent('bone-servant', 'long'),
      pick: { kind: 'target', intent: 'school', name: 'Bone Servant', send: send('bone') },
    });
  return out;
}
