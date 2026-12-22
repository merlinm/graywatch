/*
 * The condensed sheet a player (or the GM, for a monster) acts from: click
 * an attack, spell or action to use it; click an ability, save or skill to
 * roll it.
 */

import { specialActs } from './specials';
import {
  slotCap,
  ABILITIES,
  defaultSlot,
  movementBudget,
  paced,
  playable,
  spellEntry,
  actionUseKey,
  actionUses,
  weaponEffectKey,
  weaponEffectsOf,
  type Ability,
  type Attack,
  toolUse,
  SRD_CONTENT,
  type CharacterState,
  type Wield,
  type ReactionKind,
  type StandingOrder,
  type Condition,
  type Creature,
  type CreatureRef,
  type ResourceKey,
  type RollMode,
  d20Count,
  modeName,
  ROLL_MODES,
  type SpellEntry,
  type SpellZone,
  type CharacterSheet,
  type WeaponEffectDef,
  attackNotes,
  stealthEarns,
} from '@graywatch/engine';
import { castStart, castable } from './MetaChips';
import { useEffect, useState, type ReactNode } from 'react';
import { Pips } from '../character/Pips';
import { PortraitFx } from '../character/PortraitFx';
import { StatShape } from '../character/StatShape';
import { artUrl } from '../art';
import { ConcBadge, ShareFeature, ShareSpell } from '../spellText';
import { NamedBook } from '../AttackBook';
import type { Action } from './actions';
import { NoProf } from '../character/NoProf';
import { GLYPH } from '../character/EquipSlots';

export const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const mod = (score: number) => Math.floor((score - 10) / 2);
/** A weapon effect's attack as the engine makes it: its to hit and damage (Quick Throw, Cleave: without the ability modifier). */
export function fxAttack(fx: WeaponEffectDef, a: Attack, abilities: Record<Ability, number>): Attack {
  const add = fx.weapons[a.source?.split('#')[0] ?? '']?.damage ?? 0;
  const cut = fx.throw || fx.diceOnly ? Math.max(0, mod(abilities[a.ability ?? (a.kind === 'melee' ? 'str' : 'dex')])) : 0;
  return {
    ...a,
    toHit: a.toHit + (fx.toHit ?? 0),
    damage: [
      ...a.damage.map((d, k) => (k === 0 ? { ...d, bonus: d.bonus + add - cut } : d)),
      ...(fx.dice ? [{ dice: fx.dice, bonus: 0, type: a.damage[0]?.type ?? ('bludgeoning' as const) }] : []),
    ],
  };
}
/** A weapon effect that goes off at once, with no target (Parry, Flourish). */
export const fxInstant = (fx: WeaponEffectDef) => fx.cost === 'bonus' && !fx.throw;
/** What one that goes off at once does, in a line. */
export const fxLine = (fx: WeaponEffectDef) =>
  [
    fx.ac ? `+${fx.ac} AC until your next turn` : '',
    fx.slipFt ? `${fx.slipFt} ft free of opportunity attacks` : '',
    fx.poised ? `+${fx.poised} on your next attack` : '',
    fx.brace ? 'foes moving into reach take its damage, until your next turn' : '',
  ]
    .filter(Boolean)
    .join(', ');
export const damage = (a: Attack) => a.damage.map((d) => `${d.dice}${d.bonus ? fmt(d.bonus) : ''} ${d.type}`).join(' + ');
const reach = (a: Attack) => (a.kind === 'ranged' && a.rangeFt ? `${a.rangeFt[0]}/${a.rangeFt[1]}'` : `${a.reachFt ?? 5}'`);

/*
 * The roll's mode, as five buttons: double disadvantage, disadvantage,
 * normal, advantage, double advantage (a double's two signs on a diagonal,
 * as wide as one). Each sign is drawn (strokes centre exactly, where a
 * font's glyphs sit wherever the font puts them).
 */
const MINUS = (x: number, y = 12, h = 4) => `M${x - h} ${y}h${2 * h}`;
const PLUS = (x: number, y = 12, h = 4) => `M${x - h} ${y}h${2 * h}M${x} ${y - h}v${2 * h}`;
const ROLL_SIGNS: Record<RollMode, { w: number; d: string; tone: string; title: string }> = {
  'double-disadvantage': { w: 16, d: MINUS(5, 8, 3.5) + MINUS(11, 16, 3.5), tone: 'dis', title: 'Double disadvantage: three d20s, the lowest' },
  disadvantage: { w: 16, d: MINUS(8), tone: 'dis', title: 'Disadvantage: two d20s, the lower' },
  normal: { w: 34, d: PLUS(8) + 'M15 17l4-10' + MINUS(26), tone: 'mid', title: 'Normal: one d20' },
  advantage: { w: 16, d: PLUS(8), tone: 'adv', title: 'Advantage: two d20s, the higher' },
  'double-advantage': { w: 16, d: PLUS(4.5, 7.5, 3.5) + PLUS(11.5, 16.5, 3.5), tone: 'adv', title: 'Double advantage: three d20s, the highest' },
};
export function RollBar({
  label,
  title,
  value,
  onPick,
  hints,
}: {
  label: string;
  title?: string;
  value: RollMode;
  onPick(m: RollMode): void;
  /** Why the rules would have it so (a feature, a condition): the button is marked, and says so. */
  hints?: { advantage: string | null; disadvantage: string | null };
}) {
  return (
    <span className="rollbar" role="group" aria-label={label} title={title}>
      {ROLL_MODES.map((m) => {
        const sign = ROLL_SIGNS[m];
        const hint = m === 'advantage' ? hints?.advantage : m === 'disadvantage' ? hints?.disadvantage : null;
        return (
          <button
            key={m}
            type="button"
            className={`${sign.tone} ${value === m ? 'on' : ''} ${hint ? 'hint' : ''}`}
            aria-pressed={value === m}
            aria-label={modeName(m)}
            title={hint ? `${sign.title}. ${hint}` : sign.title}
            onClick={() => onPick(m)}
          >
            <svg viewBox={`0 0 ${sign.w} 24`} width={sign.w * 0.75} height={18} aria-hidden="true">
              <path d={sign.d} />
            </svg>
          </button>
        );
      })}
    </span>
  );
}

/* The attack card's buttons: the attack or to hit (a target's rings), damage (a burst), a critical (the burst bigger, filled). */
export const ATK_ICONS = {
  hit: 'M12 4.5a7.5 7.5 0 1 1 0 15a7.5 7.5 0 1 1 0-15M12 9a3 3 0 1 1 0 6a3 3 0 1 1 0-6M12 2v4M12 18v4M2 12h4M18 12h4',
  damage: 'M12 3.5l1.7 5 4.8-2-2 4.8 4.9 1.6-4.9 1.7 2 4.8-4.8-2L12 20.5l-1.7-4.9-4.8 2 2-4.8-4.9-1.7 4.9-1.6-2-4.8 4.8 2z',
  crit: 'M12 2.5l1.9 5.6 5.4-2.3-2.3 5.4 5.5 1.8-5.5 1.9 2.3 5.4-5.4-2.3L12 21.5l-1.9-5.5-5.4 2.3 2.3-5.4-5.5-1.9 5.5-1.8-2.3-5.4 5.4 2.3z',
} as const;
export const AtkIcon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);
/* A section's fold: a chevron that hides its rows, remembered on this browser. */
const FOLD_KEY = 'gw.sheet.folded';
const readFolds = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(FOLD_KEY) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
};
function FoldButton({ id, open, onToggle }: { id: string; open: boolean; onToggle: (id: string) => void }) {
  return (
    <button
      type="button"
      className={`fold-btn ${open ? 'open' : ''}`}
      aria-expanded={open}
      aria-label={open ? 'Fold away' : 'Unfold'}
      onClick={() => onToggle(id)}
    >
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d="M3 4.5l3 3 3-3" />
      </svg>
    </button>
  );
}
function FoldHead({ id, open, onToggle, children }: { id: string; open: boolean; onToggle: (id: string) => void; children: ReactNode }) {
  return (
    <h3>
      <span className="fold-label">
        <FoldButton id={id} open={open} onToggle={onToggle} />
        {children}
      </span>
    </h3>
  );
}
const titleCase = (s: string) => s.replace(/(^|[-\s])(\w)/g, (_, p, ch) => (p === '-' ? ' ' : p) + ch.toUpperCase());
const tail = (id: string | null) => (id ? titleCase(id.split(':').pop()!) : '');

export interface SheetProps {
  creature: Creature;
  character: CharacterState | null;
  canAct: boolean;
  inCombat: boolean;
  /** Crossbow Mechanic: the crossbows that have fired their two bolts this fight. */
  spentLoads?: string[];
  isTurn: boolean;
  action: Action | null;
  gm: boolean;
  onAction(a: Action | null): void;
  /** Spells this creature left on the map that it can steer: a beam to move, a storm to call a bolt from. */
  zones?: SpellZone[];
  /** The GM's speed effect here (percent; missing: 100). */
  pace?: number;
  /** The creatures on the map (a mark's creature). */
  creatures?: Record<string, Creature>;
  submit(intent: object): Promise<boolean>;
  /** Opens the hit point window, for a character this person may change. */
  onHp?(): void;
  /** Ticks a character's slot, feature use or hit die off or back by hand. */
  onResource?(resource: ResourceKey, used: number): void;
  /** Takes the readied melee weapons, the ranged one, or none in hand. */
  onWield?(hand: Wield): void;
  /** Both weapons of a pair in hand swing with the Attack action (the off hand's with the bonus action), or only the first. */
  onDual?(on: boolean): void;
  /** A character's standing orders for its reactions (opportunity attacks; automatic ones on or off). */
  onOrders?(orders: Partial<Record<ReactionKind, StandingOrder>>): void;
  /** The game clock, in seconds: for the time effects have left. */
  clock: number;
  /** A creature's name, for who caused an effect and whom concentration holds. */
  nameOf(ref: CreatureRef): string;
  /** The GM has the rules engine off: attacks are dice by hand, the pips advice, and nothing waits on the turn. */
  engineOff?: boolean;
  /** The GM may change this monster's stats: clicking the name, HP, AC or speed edits it in place. */
  editable?: boolean;
  /** The player rolls these by hand: a click asks for the d20 rather than rolling it. */
  typed?(kind: 'checks' | 'saves'): boolean;
}

/** The ways to hold: the readied melee weapons, the ranged one, the thrown one, or empty hands. */
const WIELDS: { id: Wield; name: string; path: string }[] = [
  { id: 'melee', name: 'Melee weapon', path: 'M20 4l-1 4.5-8 8-3.5-3.5 8-8zM5.5 13.5l5 5M8 16l-4 4' },
  { id: 'ranged', name: 'Ranged weapon', path: 'M6 3c8 1 14 7 15 15M6 3l15 15M3 21l11-11M10 10h4v4' },
  /* A thrown set of its own, so the Attack action never has to ask which. */
  { id: 'thrown', name: 'Thrown weapon', path: GLYPH.thrown },
  {
    id: 'unarmed',
    name: 'Unarmed',
    path: 'M7 12V8a1.5 1.5 0 0 1 3 0v3M10 11V6.5a1.5 1.5 0 0 1 3 0V11M13 11V7.5a1.5 1.5 0 0 1 3 0V12M16 12v-2a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-1.5A5.5 5.5 0 0 1 6 14.5V13a1.5 1.5 0 0 1 3 0',
  },
];

/** A value the GM clicks to change in place: Enter or leaving the field saves, Escape cancels. */
function Editable({
  value,
  shown = value,
  onSave,
  kind = 'number',
  label,
}: {
  value: string | number;
  /** What shows until clicked, where it differs from the value edited (movement left, against the speed). */
  shown?: string | number;
  onSave(v: string): void;
  kind?: 'number' | 'text';
  label: string;
}) {
  const [on, setOn] = useState(false);
  if (!on)
    return (
      <span
        className="editable"
        role="button"
        tabIndex={0}
        title={`Change ${label}`}
        onClick={() => setOn(true)}
        onKeyDown={(e) => e.key === 'Enter' && setOn(true)}
      >
        {shown}
      </span>
    );
  const done = (el: HTMLInputElement, keep: boolean) => {
    setOn(false);
    const v = el.value.trim();
    if (keep && v !== '' && v !== String(value)) onSave(v);
  };
  return (
    <input
      className={`edit-in ${kind}`}
      aria-label={label}
      type={kind}
      defaultValue={value}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => done(e.currentTarget, true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') done(e.currentTarget, false);
      }}
    />
  );
}

export function Sheet({
  creature: c,
  character,
  canAct,
  inCombat,
  spentLoads = [],
  isTurn,
  action,
  gm,
  onAction,
  zones = [],
  pace,
  creatures,
  submit,
  onHp,
  onResource,
  onWield,
  onDual,
  onOrders,
  nameOf,
  engineOff = false,
  editable = false,
  typed = () => false,
}: SheetProps) {
  /* The open spell level, one at a time: all closed each time the sheet comes back to the panel. */
  const [reactOpen, setReactOpen] = useState(false);
  const [openLevel, setOpenLevel] = useState<number | null>(null);
  useEffect(() => {
    setOpenLevel(null);
    setReactOpen(false);
  }, [c.id]);
  const [rollMode, setRollMode] = useState<RollMode>('normal');
  /* Advantage on an attack: the player's to choose with the engine off; the GM's ruling with it on. */
  const [hitMode, setHitMode] = useState<RollMode>('normal');
  const chooseHit = (m: RollMode) => {
    setHitMode(m);
    if (action?.kind === 'attack') onAction({ kind: 'attack', attackId: action.attackId, ...(m !== 'normal' ? { mode: m } : {}) });
  };
  /* The GM's ruling is for one attack: it goes once the attack is made (or put down). */
  const attacking = action?.kind === 'attack';
  useEffect(() => {
    if (!attacking && !engineOff) setHitMode('normal');
  }, [attacking, engineOff]);
  /* Stealth on, engine off: advantage chosen for the next roll to hit; struck from it, the damage roll adds Sneak Attack unless left out. */
  const hidden = c.effects.some((fx) => fx.mods.stealth);
  const struck = c.effects.some((fx) => fx.mods.stealthStruck);
  useEffect(() => {
    if (hidden && engineOff) setHitMode('advantage');
  }, [hidden, engineOff]);
  const sneaks = (a: Attack) =>
    (a.conditional ?? [])
      .filter(stealthEarns)
      .map((x) => x.name)
      .join(', ');
  const rollHit = (a: Attack) => {
    void submit({ type: 'attack.roll', creatureId: c.id, attackId: a.id, mode: hitMode });
    setHitMode('normal');
  };
  const sheet = character?.sheet ?? null;
  const t = c.turn;
  /* Every spell, castable here or not: those settled with the GM are listed so their slots can be ticked by hand. */
  const known = [...new Set([...(c.spellcasting?.spells ?? []), ...(c.inCombat ? [] : (c.spellcasting?.rituals ?? []))])]
    .map((id) => spellEntry(id))
    .filter((s): s is SpellEntry => !!s)
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  /* A monster's own actions (a breath weapon) are listed apart from its spells. */
  const spells = known.filter((s) => !s.monsterAction);
  const actions = known.filter((s) => s.monsterAction);
  const actionLeft = (s: SpellEntry) => (actionUses(s) || 1) - (c.usesSpent?.[actionUseKey(s.id)] ?? 0);
  const slotLevels = (c.spellcasting?.slots ?? []).map((_, l) => (l > 0 && slotCap(c, l) > 0 ? l : 0)).filter((l) => l > 0);
  const levels = [...new Set([...spells.map((s) => s.level), ...slotLevels])].sort((a, b) => a - b);
  /* Post a spell's description to the log: for whoever controls the creature, or the GM. */
  const share = (s: { id: string }) => (canAct || gm ? () => void submit({ type: 'spell.share', creatureId: c.id, spellId: s.id }) : undefined);
  const slotsLeft = (l: number) => (c.spellcasting?.slots[l] ?? 0) - (c.slotsUsed[l] ?? 0);
  /* Conditions that call for disadvantage on some rolls here: the player still picks, the button is outlined and says why. */
  const disWhy = [
    c.conditions.includes('poisoned') && 'Poisoned: disadvantage on ability checks (skills and tools too), not on saves.',
    c.conditions.includes('frightened') && 'Frightened: disadvantage on ability checks while the source of its fear is in sight.',
    c.conditions.includes('restrained') && 'Restrained: disadvantage on Dexterity saves.',
    c.resize === 'reduce' && 'Reduced: disadvantage on Strength checks and saves.',
  ].filter((x): x is string => !!x);
  /* Help waiting for its next check: the advantage button is outlined; a check uses it, a save does not. */
  const advWhy = [
    ...(c.resize === 'enlarge' ? ['Enlarged: advantage on Strength checks and saves.'] : []),
    ...(c.helps ?? [])
      .filter((h) => h.kind === 'check')
      .map(
        (h) => `Helped by ${nameOf({ id: h.helperId, sceneId: null })}: advantage on your next ability check (skills and tools too). Rolling a check uses it.`,
      ),
  ];
  /* A check or save the player may give their own dice for: which, and the d20s given so far (Roll while there are none). */
  const [typing, setTyping] = useState<{ kind: 'ability' | 'save' | 'skill' | 'tool'; key: string; mode: RollMode } | null>(null);
  const [typedText, setTypedText] = useState<string[]>([]);
  useEffect(() => setTyping(null), [c.id]);
  const roll = (kind: 'ability' | 'save' | 'skill' | 'tool', key: string) => {
    if (!canAct) return;
    if (typed(kind === 'save' ? 'saves' : 'checks')) {
      setTyping({ kind, key, mode: rollMode });
      setTypedText([]);
      return;
    }
    submit({ type: 'roll', check: { creatureId: c.id, kind, key }, mode: rollMode, ...(gm && c.kind === 'monster' ? { secret: true } : {}) });
    setRollMode('normal');
  };
  /* Send the check: with the player's own d20s (all of them), or the game's dice. */
  const enterTyped = (own = true) => {
    if (!typing) return;
    const n = d20Count(typing.mode);
    const given = Array.from({ length: n }, (_, i) => typedText[i] ?? '').filter(Boolean);
    if (own && given.length < n) return;
    const natural = own ? given.map(Number) : [];
    void submit({
      type: 'roll',
      check: { creatureId: c.id, kind: typing.kind, key: typing.key },
      mode: typing.mode,
      ...(natural.length ? { natural } : {}),
    }).then((ok) => {
      if (ok === false) return;
      setTyping(null);
      setRollMode('normal');
    });
  };
  /* In combat a spell needs its turn and the action it takes still unspent: no aiming one that cannot be cast. */
  const cantCast = (s: { name: string; castingTime: string }): string | null => {
    if (engineOff || !inCombat) return null;
    if (s.castingTime === 'reaction') return t.reactionUsed ? `${c.name} has already used their reaction` : null;
    if (s.castingTime === 'longer') return `${s.name} takes too long to cast in combat`;
    if (!isTurn) return `Not ${c.name}'s turn`;
    if (s.castingTime === 'action' && t.actionUsed) return `${c.name} has already used their action`;
    if (s.castingTime === 'bonus' && t.bonusUsed) return `${c.name} has already used their bonus action`;
    return null;
  };
  /*
   * A feature the engine runs from its gold diamonds (Action Surge, Second Wind), for whoever plays it: what a click does, and, greyed
   * out, why not now.
   */
  const diamondUse = (f: { id: string; uses?: { max: number } }): { intent: object; why: string | null } | null => {
    if (engineOff || !canAct || gm || !f.uses) return null;
    const none = f.uses.max - (character?.live?.usesSpent?.[f.id] ?? 0) <= 0 ? 'none left until a rest' : null;
    if (f.id === c.traits?.actionSurge?.featureId)
      return {
        intent: { type: 'action.surge', creatureId: c.id },
        why:
          none ??
          (!inCombat || !isTurn
            ? 'on its turn in a fight'
            : t.surged
              ? 'another action already taken this turn'
              : !t.actionUsed
                ? 'its action first: a surge brings it back'
                : null),
      };
    if (f.id === 'second-wind')
      return {
        intent: { type: 'second.wind', creatureId: c.id },
        why:
          none ?? (c.hp >= c.maxHp ? 'already at full hit points' : inCombat && !isTurn ? 'on its turn' : inCombat && t.bonusUsed ? 'bonus action used' : null),
      };
    return null;
  };
  /* An attack with none of its action left: the Attack action's swings all made (Haste's one more counted), or the bonus action spent. */
  const attackGone = (a: Attack): string | null => {
    if (engineOff || !inCombat || !isTurn) return null;
    if (a.bonusAction) return t.bonusUsed ? 'Bonus action used' : null;
    const spent = (t.attacksMade === 0 && t.actionUsed) || t.attacksMade >= c.attacksPerAction;
    return spent && !(c.hasted && !t.hasteUsed) ? (t.attacksMade === 0 ? 'Action used' : 'No attacks left') : null;
  };
  /* Only spells that can be cast now are listed: a slot left for them, and in combat the action they take (spent: greyed). */
  const castableLevel = (l: number, id?: string) => castable(c, l, id);
  /*
   * Off its turn in a fight, the reaction spells it could cast now (house rule: at any moment) sit in
   * their own list above the levels, to be cast in a click; the levels then leave them out.
   */
  const reactionSpells =
    inCombat && !isTurn ? spells.filter((s) => s.castingTime === 'reaction' && playable(s) && castableLevel(s.level, s.id) && !cantCast(s)) : [];
  /* Its automatic reactions, each switched on or off by a standing order (missing: on). */
  const orders = character?.reactionOrders ?? {};
  const setOrder = (k: ReactionKind, v: StandingOrder | null) => {
    const next = { ...orders };
    if (v === null) delete next[k];
    else next[k] = v;
    onOrders?.(next);
  };
  const autoReactions: { kind: ReactionKind; name: string; title: string }[] = [
    ...(c.traits?.uncannyDodge ? [{ kind: 'uncanny-dodge' as const, name: 'Uncanny Dodge', title: 'Halves the damage of a hit, for your reaction' }] : []),
    ...(c.traits?.guard
      ? [
          {
            kind: 'guard' as const,
            name: c.traits.guard.name,
            title:
              c.traits.guard.near === 'target'
                ? 'An attack on an ally within 5 ft of you has disadvantage, for your reaction'
                : 'An attack by a creature within 5 ft of you on an ally has disadvantage, for your reaction',
          },
        ]
      : []),
    ...(c.traits?.cuttingWords
      ? [
          {
            kind: 'cutting-words' as const,
            name: 'Cutting Words',
            title: "Takes your inspiration die off a foe's attack roll within 60 ft when that could turn its hit into a miss, for your reaction and a use",
          },
        ]
      : []),
    ...(c.traits?.dances
      ? [
          {
            kind: 'riposte' as const,
            name: 'Riposte',
            title: 'While you dance the Waltz of the Mirror, a melee attack that misses you draws a weapon attack back, for your reaction',
          },
        ]
      : []),
    ...(c.traits?.bearWounds
      ? [
          {
            kind: 'bear-wounds' as const,
            name: 'Bear Their Wounds',
            title:
              'When an ally within 30 ft takes damage, you take it in their place, your own resistances applying, for your reaction and a Channel Divinity use',
          },
        ]
      : []),
    ...(c.traits?.guidingStar
      ? [
          {
            kind: 'guiding-star' as const,
            name: 'Guiding Star',
            title: `When an ally within 30 ft misses an attack that +${c.traits.guidingStar.bonus} would turn into a hit, the attack hits and deals ${c.traits.guidingStar.dice} more radiant, for your reaction and a Channel Divinity use`,
          },
        ]
      : []),
    ...(c.traits?.batteringRam
      ? [
          {
            kind: 'battering-ram' as const,
            name: 'Battering Ram',
            title: `Once a turn while raging, a heavy melee weapon hit drives the target 10 ft away on a failed DC ${c.traits.batteringRam.dc} Strength save; switch it off to keep foes in reach (no reaction spent)`,
          },
        ]
      : []),
    ...(c.traits?.indomitable
      ? [
          {
            kind: 'indomitable' as const,
            name: 'Indomitable',
            title: `A failed saving throw is rolled again and the new roll stands, ${c.traits.indomitable.uses === 1 ? 'once' : `${c.traits.indomitable.uses} times`} a long rest; switch it off to keep it for a save that matters more (no reaction spent)`,
          },
        ]
      : []),
    ...(c.traits?.monk?.deflect
      ? [
          {
            kind: 'deflect-missiles' as const,
            name: 'Deflect Missiles',
            title: `When a ranged weapon attack hits you, your reaction takes 1d10 + ${c.traits.monk.deflect.amount} off its damage; caught whole, 1 ki throws it back`,
          },
        ]
      : []),
    ...(c.traits?.monk?.slowFall
      ? [
          {
            kind: 'slow-fall' as const,
            name: 'Slow Fall',
            title: 'When a foe would knock you prone, your reaction keeps you on your feet',
          },
        ]
      : []),
    ...(c.traits?.lanternMoth?.moth
      ? [
          {
            kind: 'moth-flame' as const,
            name: 'Moth to the Flame',
            title:
              'When a foe in your bright light hits someone else, your reaction and 1 ki dart you up to half your speed at it, provoking nothing, and strike it if you get within reach',
          },
        ]
      : []),
    ...(c.traits?.ironBell?.bronze
      ? [
          {
            kind: 'bronze-body' as const,
            name: 'Bronze Body',
            title: `When a foe's melee attack hits you, your reaction and 1 ki take 1d10 + ${c.traits.ironBell.bronze.amount} off its damage, and the attacker takes that much thunder`,
          },
        ]
      : []),
  ];
  const shown = (s: { id: string; name: string; level: number; castingTime: string }) =>
    castableLevel(s.level, s.id) && !cantCast(s) && !reactionSpells.some((r) => r.id === s.id);
  const on = (a: Action) =>
    action && JSON.stringify({ ...action, targets: undefined, mode: undefined }) === JSON.stringify({ ...a, targets: undefined, mode: undefined });
  const pick = (a: Action) => onAction(on(a) ? null : a);
  /* The rarer things it can do: the start menu lists the same. */
  const [folded, setFolded] = useState<Record<string, boolean>>(readFolds);
  const toggleFold = (id: string) =>
    setFolded((f) => {
      const next = { ...f, [id]: !f[id] };
      try {
        localStorage.setItem(FOLD_KEY, JSON.stringify(next));
      } catch {
        /* Private mode: folds last for the page only. */
      }
      return next;
    });
  /* Stealth is on the turn's bar at the map's foot (and the start menu), not here. */
  const specials = specialActs(c, { inCombat, isTurn, engineOff, zones, creatures, companions: sheet?.companions }).filter((x) => x.key !== 'stealth');
  const subtitle = sheet
    ? sheet.classes && sheet.classes.length > 1
      ? `${tail(sheet.subrace ?? sheet.race)} ${sheet.classes.map((k) => `${tail(k.classId)} ${k.level}`).join(' / ')}`
      : `${tail(sheet.subrace ?? sheet.race)} ${tail(sheet.classId)} ${sheet.level}`
    : `${titleCase(c.creatureType)}${c.kind === 'monster' ? ' · monster' : ''}`;

  /* A character's class and level, beside its name: "Warlock 3", or "Fighter 2 / Wizard 1". */
  const classLine = sheet
    ? sheet.classes && sheet.classes.length > 1
      ? sheet.classes.map((k) => `${tail(k.classId)} ${k.level}`).join(' / ')
      : `${tail(sheet.classId)} ${sheet.level}`
    : null;

  /* What is readied, and in hand: the toggle between melee, ranged and unarmed. */
  const wield = sheet?.wield;

  /* The GM's in-place edits of a monster: a name, or a whole number. */
  const edit =
    editable && c.kind === 'monster'
      ? (k: 'name' | 'hp' | 'maxHp' | 'ac' | 'speedFt', v: string) => {
          if (k === 'name') return void submit({ type: 'gm.set', targetId: c.id, set: { name: v.slice(0, 120) } });
          const n = Number(v);
          if (Number.isInteger(n) && n >= 0) void submit({ type: 'gm.set', targetId: c.id, set: { [k]: n } });
        }
      : null;

  return (
    <div className="sheet">
      <div className={character ? 'sheet-hero' : undefined}>
        {/*
         * A character's portrait, in its effect: the way to its whole sheet (a new tab), and the turn
         * badge on it. Its name is on the tab above, so no head line; a monster keeps its name and kind.
         */}
        {character && (
          <a
            className="sheet-portrait"
            href={`#/character/${character.id}/sheet`}
            target="_blank"
            rel="noreferrer"
            title={`${c.name}${classLine ? `, ${classLine}` : ''}: the whole sheet, in a new tab${canAct || gm ? '' : ' (to read)'}`}
          >
            <PortraitFx fx={character.build.details.portraitFx}>
              <span className="sheet-face">
                {character.portrait ? (
                  <img src={artUrl(character.portrait, null, character.id)} alt="" draggable={false} />
                ) : (
                  <b>
                    {c.name
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((w) => w[0]!.toUpperCase())
                      .join('')}
                  </b>
                )}
              </span>
            </PortraitFx>
            {inCombat && isTurn && <span className="turn-badge">{canAct ? 'Your turn' : 'Its turn'}</span>}
          </a>
        )}
        <div className="sheet-hero-main">
          {!character && (
            <div className="sheet-head">
              <h2>
                {edit ? <Editable label="name" kind="text" value={c.name} onSave={(v) => edit('name', v)} /> : c.name}
                {/* Whose turn it is: a badge on the one taking it, nothing on the rest. */}
                {inCombat && isTurn && <span className="turn-badge">{canAct ? 'Your turn' : 'Its turn'}</span>}
              </h2>
              <div className="muted">{subtitle}</div>
            </div>
          )}

          <div className="vitals">
            {onHp ? (
              <button type="button" className="stat hp-stat" onClick={onHp} title="Take damage, heal, or change hit points">
                <b>
                  {c.hp}/{c.maxHp}
                  {c.tempHp ? <small> +{c.tempHp}</small> : null}
                </b>
                <span>HP ✎</span>
                {character && <StatShape shape="heart" />}
              </button>
            ) : edit ? (
              <div className="stat">
                <b>
                  <Editable label="hit points" value={c.hp} onSave={(v) => edit('hp', v)} />/
                  <Editable label="max hit points" value={c.maxHp} onSave={(v) => edit('maxHp', v)} />
                  {c.tempHp ? <small> +{c.tempHp}</small> : null}
                </b>
                <span>HP</span>
                {character && <StatShape shape="heart" />}
              </div>
            ) : (
              <div className="stat">
                <b>
                  {c.hp}/{c.maxHp}
                  {c.tempHp ? <small> +{c.tempHp}</small> : null}
                </b>
                <span>HP</span>
                {character && <StatShape shape="heart" />}
              </div>
            )}
            <div className="stat">
              <b>{edit ? <Editable label="armor class" value={c.ac} onSave={(v) => edit('ac', v)} /> : c.ac}</b>
              <span>AC</span>
              {character && <StatShape shape="shield" />}
            </div>
            {/* A character's movement left is on the map's bar; a monster's speed stays (the GM edits it here). */}
            {!character && (
              <div className="stat">
                <b>
                  {edit ? (
                    <Editable
                      label="speed in feet"
                      value={c.speedFt}
                      shown={inCombat ? movementBudget(c, pace) : paced(c.speedFt, pace)}
                      onSave={(v) => edit('speedFt', v)}
                    />
                  ) : inCombat ? (
                    movementBudget(c, pace)
                  ) : (
                    paced(c.speedFt, pace)
                  )}{' '}
                  ft
                </b>
                <span>{inCombat ? 'move left' : 'speed'}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/*
       * Reactions: what it does off its own turn. The head is always there, with the master
       * switch for the automatic ones (off: all skipped, each keeping its own setting).
       */}
      {inCombat && (character || reactionSpells.length > 0) && (
        <section className="reactions">
          <div
            className={`spell-level reactions-head ${reactOpen ? 'open' : ''}`}
            role="button"
            tabIndex={0}
            aria-expanded={reactOpen}
            onClick={() => setReactOpen(!reactOpen)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setReactOpen(!reactOpen))}
          >
            <span className="spell-level-name">
              <i className="caret" aria-hidden="true">
                ▸
              </i>
              Reactions
            </span>
            <span className={`react-state ${t.reactionUsed ? 'spent' : ''}`}>{t.reactionUsed ? 'used' : 'ready'}</span>
            {character && autoReactions.length > 0 && (
              <label className="switch" title="Automatic reactions: off skips them all (each keeps its own setting)" onClick={(e) => e.stopPropagation()}>
                <input
                  type="checkbox"
                  checked={orders.auto !== 'never'}
                  disabled={!onOrders}
                  onChange={(e) => setOrder('auto', e.target.checked ? null : 'never')}
                />
                <span>auto</span>
              </label>
            )}
          </div>
          {reactOpen && (
            <>
              {character && (
                <ul className="react-list">
                  <li>
                    <span>Opportunity attacks</span>
                    <select
                      aria-label="Opportunity attacks"
                      value={orders['opportunity-attack'] ?? 'ask'}
                      disabled={!onOrders}
                      onChange={(e) => setOrder('opportunity-attack', e.target.value === 'ask' ? null : (e.target.value as StandingOrder))}
                    >
                      <option value="ask">ask</option>
                      <option value="always">always</option>
                      <option value="never">never</option>
                    </select>
                  </li>
                  {autoReactions.map((r) => (
                    <li key={r.kind} className={orders.auto === 'never' ? 'muted' : ''} title={r.title}>
                      <span>{r.name}</span>
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={orders[r.kind] !== 'never'}
                          disabled={!onOrders}
                          onChange={(e) => setOrder(r.kind, e.target.checked ? null : 'never')}
                        />
                        <span>{orders[r.kind] !== 'never' ? 'on' : 'off'}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <ul className="rows">
                {reactionSpells.map((s) => (
                  <li key={s.id}>
                    <button
                      className="row"
                      disabled={!canAct}
                      title={s.summary}
                      onClick={() => onAction({ kind: 'cast', spellId: s.id, ...castStart(c, s.level, s.id), targets: [] })}
                    >
                      <span className="row-name">{s.name}</span>
                      <span className="row-num">{s.level > 0 ? `level ${defaultSlot(c.spellcasting?.slots ?? [], s.level)}` : 'cantrip'}</span>
                      <span className="row-sub">{s.summary}</span>
                    </button>
                    <ShareSpell spell={s} onShare={share(s)} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {/* The rarer actions (Help is on the map bar), as the start menu has them, carded like attacks: the section only when one applies; none that cannot be played now. */}
      {canAct && specials.some((x) => !x.why) && (
        <section>
          <FoldHead id="actions" open={!folded.actions} onToggle={toggleFold}>
            Actions
          </FoldHead>
          {!folded.actions && (
            <ul className="rows">
              {specials
                .filter((x) => !x.why)
                .map((x) => {
                  const lit = !!x.lit || (!!x.pick && !!on(x.pick));
                  const cost = x.cost === 'free' ? 'free' : x.cost === 'bonus' ? 'bonus action' : 'action';
                  return (
                    <li key={x.key} className="atk-li">
                      <div className={`row atk-card act-card ${lit ? 'on' : ''}`} title={x.title}>
                        <span className="row-name">{x.name}</span>
                        <span className="atk-acts" role="group" aria-label={x.name}>
                          {x.choices ? (
                            /* A pick of many (the beasts of a Wild Shape): a list, sent as one is chosen. */
                            <select
                              value=""
                              aria-label={x.name}
                              onChange={(e) => {
                                const o = x.choices!.find((y) => y.key === e.target.value);
                                if (o) void submit(o.intent);
                              }}
                            >
                              <option value="">Pick…</option>
                              {x.choices.map((o) => (
                                <option key={o.key} value={o.key} title={o.title}>
                                  {o.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <button
                              className={lit ? 'on' : ''}
                              aria-pressed={lit}
                              aria-label={x.name}
                              title={x.pick ? `${x.title}. Then click the target.` : x.title}
                              onClick={() => (x.pick ? pick(x.pick) : x.intent && submit(x.intent))}
                            >
                              {x.pick ? <AtkIcon d={ATK_ICONS.hit} /> : '✦'}
                            </button>
                          )}
                        </span>
                        <span className="row-sub">
                          <b>{cost}</b> · {x.title}
                        </span>
                      </div>
                    </li>
                  );
                })}
            </ul>
          )}
        </section>
      )}

      <section>
        <h3>
          <span className="fold-label">
            <FoldButton id="attacks" open={!folded.attacks} onToggle={toggleFold} />
            Attacks{c.attacksPerAction > 1 ? ` (${c.attacksPerAction} per action)` : ''}
          </span>
          {canAct && (engineOff || gm) && (
            <RollBar
              label="Attack with"
              title={engineOff ? 'Roll to hit with advantage or disadvantage' : "Your ruling on the next attack's advantage, over the rules'"}
              value={hitMode}
              onPick={chooseHit}
            />
          )}
        </h3>
        {!folded.attacks && wield && sheet && <WieldBar wield={wield} items={sheet.items} onWield={onWield} onDual={onDual} />}
        {!folded.attacks && (
          <ul className="rows">
            {c.attacks
              .filter((a) => !attackGone(a))
              .map((a) => {
                const picked = !engineOff && !!on({ kind: 'attack', attackId: a.id });
                const gone = attackGone(a);
                const attack = () => pick({ kind: 'attack', attackId: a.id, ...(gm && hitMode !== 'normal' ? { mode: hitMode } : {}) });
                /*
                 * One card, engine on or off: the name, then to hit, damage and reach. At its right, with the engine on,
                 * the attack (picked, then its target clicked, or dragged to); with it off, rolls to the log of to hit, damage and a critical.
                 */
                return (
                  <li key={a.id} className="atk-li">
                    <div className={`row atk-card ${picked ? 'on' : ''} ${gone ? 'spent' : ''}`}>
                      <span className="row-name">
                        <NamedBook
                          name={a.name}
                          notes={attackNotes(a, sheet?.items)}
                          onShare={canAct || gm ? () => void submit({ type: 'attack.share', creatureId: c.id, attackId: a.id }) : undefined}
                        >
                          {a.notProficient && <NoProf />}
                        </NamedBook>
                      </span>
                      <span className="atk-acts" role="group" aria-label={`${a.name}: roll`}>
                        {engineOff ? (
                          <>
                            <button
                              disabled={!canAct}
                              aria-label="Roll to hit"
                              title={`Roll to hit${hitMode === 'normal' ? '' : ` with ${hitMode}`}`}
                              onClick={() => rollHit(a)}
                            >
                              <AtkIcon d={ATK_ICONS.hit} />
                            </button>
                            <button
                              disabled={!canAct || !a.damage.length}
                              aria-label="Roll damage"
                              title={struck && sneaks(a) ? `Roll damage, with ${sneaks(a)} (from stealth)` : 'Roll damage'}
                              onClick={() => void submit({ type: 'damage.roll', creatureId: c.id, attackId: a.id })}
                            >
                              <AtkIcon d={ATK_ICONS.damage} />
                            </button>
                            {struck && !!sneaks(a) && (
                              <button
                                disabled={!canAct}
                                aria-label={`Roll damage without ${sneaks(a)}`}
                                title={`Roll damage, leaving out ${sneaks(a)} (struck from stealth, but the table rules it out)`}
                                onClick={() => void submit({ type: 'damage.roll', creatureId: c.id, attackId: a.id, sneak: false })}
                              >
                                <AtkIcon d={ATK_ICONS.damage} />
                              </button>
                            )}
                            <button
                              disabled={!canAct || !a.damage.length}
                              aria-label="Roll critical damage"
                              title="Roll critical damage: every damage die twice"
                              className="crit"
                              onClick={() => void submit({ type: 'damage.roll', creatureId: c.id, attackId: a.id, crit: true })}
                            >
                              <AtkIcon d={ATK_ICONS.crit} />
                            </button>
                          </>
                        ) : (
                          <button
                            className={picked ? 'on' : ''}
                            disabled={!canAct || !!gone}
                            aria-pressed={picked}
                            aria-label={`Attack with ${a.name}`}
                            title={gone ? `${gone}: no attack with ${a.name} this turn` : `Attack with ${a.name}: then click the target, or drag to it`}
                            onClick={attack}
                          >
                            <AtkIcon d={ATK_ICONS.hit} />
                          </button>
                        )}
                      </span>
                      <span className="row-sub">
                        <b>{fmt(a.toHit)}</b> to hit · {damage(a)} · {reach(a)}
                        {a.bonusAction && ' · bonus action'}
                        {!engineOff && inCombat && a.doubleLoad && !spentLoads.includes(a.id) && (
                          <span title="Crossbow Mechanic: this shot fires both bolts, -2 to hit and the damage dice once more on a hit"> · two bolts, −2</span>
                        )}
                      </span>
                    </div>
                    {/* Its weapon effects (Overdraw), stacked under it: once between short rests, gone from the list once used. */}
                    {!engineOff &&
                      weaponEffectsOf(a.source)
                        .filter((fx) => (c.usesSpent?.[weaponEffectKey(fx.id)] ?? 0) < 1)
                        .map((fx) => {
                          const bonus = fx.cost === 'bonus';
                          const why = a.notProficient
                            ? `not proficient with a ${a.name}`
                            : bonus
                              ? !inCombat
                                ? 'in a fight'
                                : !isTurn
                                  ? 'on its turn'
                                  : t.bonusUsed
                                    ? 'Bonus action used'
                                    : null
                              : gone;
                          if (why) return null;
                          const instant = fxInstant(fx);
                          const fxOn = !instant && !!on({ kind: 'attack', attackId: a.id, effect: fx.id });
                          const made = fxAttack(fx, a, c.abilities);
                          return (
                            <div key={fx.id} className={`row atk-card atk-fx ${fxOn ? 'on' : ''} ${why ? 'spent' : ''}`}>
                              <span className="row-name">{fx.name}</span>
                              <span className="atk-acts" role="group" aria-label={`${fx.name} with ${a.name}`}>
                                <button
                                  className={fxOn ? 'on' : ''}
                                  disabled={!canAct || !!why}
                                  aria-pressed={fxOn}
                                  aria-label={`${fx.name} with ${a.name}`}
                                  title={why ? `${fx.name}: ${why}` : instant ? fx.summary : `${fx.summary} Then click the target.`}
                                  onClick={() =>
                                    instant
                                      ? void submit({ type: 'weapon.effect', creatureId: c.id, attackId: a.id, effect: fx.id })
                                      : pick({ kind: 'attack', attackId: a.id, effect: fx.id })
                                  }
                                >
                                  {instant ? fx.ac ? `+${fx.ac}` : '✦' : <AtkIcon d={ATK_ICONS.hit} />}
                                </button>
                              </span>
                              <span className="row-sub">
                                {instant ? (
                                  <>{fxLine(fx)} · bonus action · once a short rest</>
                                ) : (
                                  <>
                                    <b>{fmt(made.toHit)}</b> to hit · {damage(made)}
                                    {bonus ? ' · bonus action' : ''} · once a short rest
                                  </>
                                )}
                              </span>
                            </div>
                          );
                        })}
                  </li>
                );
              })}
          </ul>
        )}
      </section>

      {actions.some((s) => actionLeft(s) > 0 && !cantCast(s)) && (
        <section>
          <h3>Special actions</h3>
          <ul className="rows">
            {actions
              .filter((s) => actionLeft(s) > 0 && !cantCast(s))
              .map((s) => {
                const active = action?.kind === 'cast' && action.spellId === s.id;
                const left = actionLeft(s);
                /* A character's own (a dragonborn's breath) shows its DC: 8 + Constitution modifier + proficiency bonus. */
                const dc = s.dc ? null : c.spellcasting?.bySpell?.[s.id]?.saveDc;
                const state = s.recharge
                  ? left > 0
                    ? 'ready'
                    : `recharge ${s.recharge}–6`
                  : s.perRest
                    ? `ready${dc ? ` · DC ${dc}` : ''}`
                    : `${left}/${s.perDay ?? 1} a day`;
                /* Not the viewer's to use: greyed out, not just inert (one whose action is spent is not listed). */
                const off = !canAct || !playable(s);
                return (
                  <li key={s.id}>
                    <button
                      className={`row ${active ? 'on' : ''} ${off ? 'spent' : ''}`}
                      disabled={off}
                      title={s.summary}
                      onClick={() => onAction(active ? null : { kind: 'cast', spellId: s.id, slot: 0, targets: [] })}
                    >
                      <span className="row-name">
                        {s.name} <ConcBadge spell={s} size={13} />
                      </span>
                      <span className="row-num">{state}</span>
                      <span className="row-sub">{s.summary}</span>
                    </button>
                    <ShareSpell spell={s} onShare={share(s)} />
                  </li>
                );
              })}
          </ul>
        </section>
      )}

      {spells.length > 0 && (
        <section>
          <h3>
            Spells
            {c.spellcasting && (
              <span className="spell-stats">
                <span className="stat-chip" title="Spell save DC">
                  <small>DC</small>
                  <b>{c.spellcasting.saveDc}</b>
                </span>
                <span className="stat-chip" title="Spell attack bonus">
                  <small>Atk</small>
                  <b>{fmt(c.spellcasting.attackBonus)}</b>
                </span>
              </span>
            )}
          </h3>
          {levels
            .filter((l) => (l > 0 && slotCap(c, l) > 0) || spells.some((s) => s.level === l && shown(s)))
            .map((l) => (
              <div key={l}>
                <div
                  className={`spell-level ${openLevel === l ? 'open' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-expanded={openLevel === l}
                  onClick={() => setOpenLevel(openLevel === l ? null : l)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpenLevel(openLevel === l ? null : l))}
                >
                  <span className="spell-level-name">
                    <i className="caret" aria-hidden="true">
                      ▸
                    </i>
                    {l === 0 ? 'Cantrips' : `Level ${l}`}
                  </span>
                  {l > 0 && (
                    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      <Pips
                        className="pips"
                        max={slotCap(c, l)}
                        used={Math.max(0, c.slotsUsed[l] ?? 0)}
                        label={`Level ${l} slots`}
                        {...(onResource ? { onSet: (u: number) => onResource(`slot:${l}`, u) } : {})}
                      />
                    </span>
                  )}
                </div>
                {openLevel === l && (
                  <ul className="rows">
                    {spells
                      .filter((s) => s.level === l && shown(s))
                      .map((s) => {
                        const active = action?.kind === 'cast' && action.spellId === s.id;
                        if (!playable(s))
                          return (
                            <li key={s.id}>
                              <div
                                className="row gm"
                                title={`Played with the GM: tick its slot off by hand${c.spellcasting?.rituals?.includes(s.id) ? ', or cast it as a ritual out of a fight: no slot, ten minutes more' : ''}. ${s.summary}`}
                              >
                                <span className="row-name">
                                  {s.name} <ConcBadge spell={s} size={13} />
                                </span>
                                <span className="row-num">{c.spellcasting?.rituals?.includes(s.id) ? 'ritual · with GM' : 'with GM'}</span>
                                <span className="row-sub">{s.summary}</span>
                              </div>
                              <ShareSpell spell={s} onShare={share(s)} />
                            </li>
                          );
                        const slot = defaultSlot(c.spellcasting?.slots ?? [], l);
                        /* A spell with forms to pick (Protection from Energy's damage type): a button for each. */
                        if (s.variants?.length)
                          return (
                            <li key={s.id}>
                              <div className={`row ${active ? 'on' : ''}`} title={s.summary}>
                                <span className="row-name">
                                  {s.name} <ConcBadge spell={s} size={13} />
                                </span>
                                <span className="row-num">{s.rangeFt === 'self' ? 'self' : s.rangeFt === 'touch' ? 'touch' : `${s.rangeFt} ft`}</span>
                                <span className="row-sub">{s.summary}</span>
                                <span className="row-forms" role="group" aria-label={`${s.name}: which`}>
                                  {s.variants.map((v) => {
                                    const on = active && action.variant === v.id;
                                    return (
                                      <button
                                        key={v.id}
                                        className={on ? 'on' : ''}
                                        disabled={!canAct}
                                        onClick={() => onAction(on ? null : { kind: 'cast', spellId: s.id, slot, targets: [], variant: v.id })}
                                      >
                                        {v.label}
                                      </button>
                                    );
                                  })}
                                </span>
                              </div>
                              <ShareSpell spell={s} onShare={share(s)} />
                            </li>
                          );
                        return (
                          <li key={s.id}>
                            <button
                              className={`row ${active ? 'on' : ''}`}
                              disabled={!canAct}
                              title={s.summary}
                              onClick={() => onAction(active ? null : { kind: 'cast', spellId: s.id, slot, targets: [] })}
                            >
                              <span className="row-name">
                                {s.name} <ConcBadge spell={s} size={13} />
                              </span>
                              <span className="row-num">{s.rangeFt === 'self' ? 'self' : s.rangeFt === 'touch' ? 'touch' : `${s.rangeFt} ft`}</span>
                              <span className="row-sub">{s.summary}</span>
                            </button>
                            <ShareSpell spell={s} onShare={share(s)} />
                          </li>
                        );
                      })}
                  </ul>
                )}
              </div>
            ))}
        </section>
      )}

      <section>
        <h3>
          Checks and saves
          {canAct && (
            <RollBar
              label="Roll with"
              value={rollMode}
              onPick={setRollMode}
              hints={{
                advantage: advWhy.length ? `Choose this for a check:\n${advWhy.join('\n')}` : null,
                disadvantage: disWhy.length ? `Choose this for:\n${disWhy.join('\n')}` : null,
              }}
            />
          )}
        </h3>
        {typing && (
          <form
            className="typed-check"
            onSubmit={(e) => {
              e.preventDefault();
              enterTyped();
            }}
          >
            <span>
              {typing.kind === 'skill'
                ? `${SRD_CONTENT.skills.find((s) => s.id === typing.key)?.name ?? typing.key} check`
                : typing.kind === 'tool'
                  ? `${SRD_CONTENT.tools.find((x) => x.id === typing.key.split('/')[0])?.name ?? 'Tool'} check`
                  : `${typing.key.toUpperCase()} ${typing.kind === 'save' ? 'save' : 'check'}`}
              {typing.mode !== 'normal' ? ` (${modeName(typing.mode)}: ${d20Count(typing.mode) === 2 ? 'both dice' : 'all three dice'})` : ''}
            </span>
            <span className="dice-boxes">
              {Array.from({ length: d20Count(typing.mode) }, (_, i) => (
                <input
                  key={i}
                  autoFocus={i === 0}
                  className="die-box"
                  inputMode="numeric"
                  aria-label="d20"
                  placeholder="d20"
                  value={typedText[i] ?? ''}
                  onChange={(e) => {
                    const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 2);
                    setTypedText((t) => Object.assign([...t], { [i]: v }));
                  }}
                />
              ))}
            </span>
            {(() => {
              const ready = typedText.filter(Boolean).length >= d20Count(typing.mode);
              return (
                <>
                  <button type="submit" className={ready ? 'primary' : undefined} disabled={!ready} title={ready ? undefined : 'Enter every die'}>
                    Use my dice
                  </button>
                  <button type="button" className={ready ? undefined : 'primary'} onClick={() => enterTyped(false)}>
                    Use game dice
                  </button>
                </>
              );
            })()}
            <button type="button" onClick={() => setTyping(null)}>
              Cancel
            </button>
          </form>
        )}
        <div className="abilities">
          {ABILITIES.map((a: Ability) => {
            const save = sheet ? sheet.saves[a] : mod(c.abilities[a]) + (c.saveProfs.includes(a) ? c.profBonus : 0);
            return (
              <div key={a} className="ability">
                <button disabled={!canAct} onClick={() => roll('ability', a)} title={`Roll a ${a.toUpperCase()} check (score ${c.abilities[a]})`}>
                  <span className="ab-name">{a.toUpperCase()}</span>
                  <span className="ab-mod">{fmt(mod(c.abilities[a]))}</span>
                </button>
                <button
                  className={`save ${c.saveProfs.includes(a) ? 'prof' : ''}`}
                  disabled={!canAct}
                  onClick={() => roll('save', a)}
                  title={`Roll a ${a.toUpperCase()} save`}
                >
                  <span>save</span>
                  <small>{fmt(save)}</small>
                </button>
              </div>
            );
          })}
        </div>
        {sheet && (
          <ul className="skills">
            {Object.entries(sheet.skills)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([id, s]) => (
                <li key={id}>
                  <button disabled={!canAct} onClick={() => roll('skill', id)} className={s.proficient ? 'prof' : ''}>
                    <span>{titleCase(id)}</span>
                    <span>{fmt(s.bonus)}</span>
                  </button>
                </li>
              ))}
          </ul>
        )}
        {sheet && sheet.tools.length > 0 && (
          <ul className="skills tool-checks" aria-label="Tool checks">
            {sheet.tools.map((id) => (
              <ToolCheck
                key={id}
                id={id}
                mods={sheet.mods}
                prof={(sheet.toolExpertise?.includes(id) ? 2 : 1) * sheet.profBonus}
                canAct={canAct}
                onRoll={(ability) => roll('tool', `${id}/${ability}`)}
              />
            ))}
          </ul>
        )}
      </section>

      {sheet && sheet.features.length > 0 && (
        <section>
          <h3>Features</h3>
          <ul className="features">
            {/* Those with something to do (uses to tick, a Use button) first, each group in the sheet's order. */}
            {[...sheet.features.filter((f) => f.uses || f.gm), ...sheet.features.filter((f) => !f.uses && !f.gm)].map((f, i) => (
              <li key={i} title={f.summary}>
                {f.uses && diamondUse(f) && (
                  <button
                    type="button"
                    className={`feature-pips diamond-use ${diamondUse(f)!.why ? 'spent' : ''}`}
                    disabled={!!diamondUse(f)!.why}
                    title={`${f.name}: ${diamondUse(f)!.why ?? 'use it now'}`}
                    onClick={() => void submit(diamondUse(f)!.intent)}
                  >
                    <Pips className="pips acts" max={f.uses.max} used={character?.live?.usesSpent?.[f.id] ?? 0} label={f.name} />
                  </button>
                )}
                {f.uses && !diamondUse(f) && (
                  /* With the engine on, a feature it plays spends its own uses: gold diamonds, set by hand by the GM alone (to put things right). */
                  <span className="feature-pips" {...(!engineOff && f.automated ? { title: `${f.name}: spent in play; the engine keeps count` } : {})}>
                    <Pips
                      className={!engineOff && f.automated ? 'pips acts' : 'pips'}
                      max={f.uses.max}
                      used={character?.live?.usesSpent?.[f.id] ?? 0}
                      label={f.name}
                      {...(onResource && (engineOff || !f.automated || gm) ? { onSet: (u: number) => onResource(`feature:${f.id}`, u) } : {})}
                    />
                  </span>
                )}
                {f.name}
                {!plainFeature(f.id) && (canAct || gm) && (
                  <ShareFeature name={f.name} onShare={() => void submit({ type: 'feature.share', creatureId: c.id, featureId: f.id })} />
                )}
                {f.gm && (canAct || gm) && (
                  <button
                    type="button"
                    className="use-feature"
                    title={useTitle(f.name, f.gm)}
                    onClick={() => void submit({ type: 'feature.use', creatureId: c.id, featureId: f.id })}
                  >
                    Use
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Features with nothing to tell the table (spellcasting itself: its spells are shared one by one). */
const plainFeature = (id: string) => /^spellcasting|^spells$|^spellbook$|^pact-magic/.test(id);

/** A tool one is proficient with: its check, with the ability it usually takes; the GM may ask for another. */
function ToolCheck({
  id,
  mods,
  prof,
  canAct,
  onRoll,
}: {
  id: string;
  mods: Record<Ability, number>;
  prof: number;
  canAct: boolean;
  onRoll(ability: Ability): void;
}) {
  const tool = SRD_CONTENT.tools.find((t) => t.id === id);
  const use = toolUse(id, tool?.group);
  const [ability, setAbility] = useState<Ability>(use.ability);
  const name = tool?.name ?? titleCase(id);
  return (
    <li className="tool-check">
      <button disabled={!canAct} onClick={() => onRoll(ability)} className="prof" title={`${name}: ${use.use}`}>
        <span>{name}</span>
        <span>{fmt(mods[ability] + prof)}</span>
      </button>
      <select
        aria-label={`${name}: which ability`}
        title="The ability the GM asks for"
        value={ability}
        disabled={!canAct}
        onChange={(e) => setAbility(e.currentTarget.value as Ability)}
      >
        {ABILITIES.map((a) => (
          <option key={a} value={a}>
            {a.toUpperCase()}
          </option>
        ))}
      </select>
    </li>
  );
}

/* What a With GM feature's Use button does, in words. */
function useTitle(name: string, g: { cost?: string; spends?: string; amount?: number }): string {
  const cost = g.cost && g.cost !== 'none' ? ` (${g.cost === 'bonus' ? 'a bonus action' : `your ${g.cost}`} in a fight)` : '';
  const spends = g.spends ? `, spending ${g.amount ?? 1}` : '';
  return `Use ${name}${cost}${spends}, and tell the table; the GM rules on the rest`;
}

/**
 * What is in hand, and the switch between the weapons readied: melee, ranged
 * and unarmed, and, with a weapon in each hand, whether the off hand strikes
 * too. On the sheet, and on the map's turn bar.
 */
export function WieldBar({
  wield,
  items,
  onWield,
  onDual,
  className = '',
}: {
  wield: NonNullable<CharacterSheet['wield']>;
  items: CharacterSheet['items'];
  onWield?(hand: Wield): void;
  onDual?(on: boolean): void;
  className?: string;
}) {
  const itemName = (id: string) => items.find((x) => x.id === id)?.name ?? id;
  /* A pair of the same weapon reads "Dagger ×2"; two different ones "Dagger & Handaxe". */
  const pairName = (ids: string[]) => (ids.length === 2 && ids[0] === ids[1] ? `${itemName(ids[0]!)} ×2` : ids.map(itemName).join(' & '));
  const wieldName = (h: Wield) => (h === 'unarmed' ? 'Unarmed' : pairName(wield[h] ?? []));
  return (
    <div className={`wield ${className}`} role="group" aria-label="In hand">
      {WIELDS.filter((w) => w.id === 'unarmed' || wield[w.id]?.length).map((w) => (
        <button
          key={w.id}
          type="button"
          className={wield.hand === w.id ? 'on' : ''}
          aria-pressed={wield.hand === w.id}
          aria-label={w.name}
          title={`${w.name}: ${wieldName(w.id)}`}
          disabled={!onWield}
          onClick={() => wield.hand !== w.id && onWield?.(w.id)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={w.path} />
          </svg>
        </button>
      ))}
      {wield.dual !== undefined && (
        <button
          type="button"
          className={`dual ${wield.dual ? 'on' : ''}`}
          aria-pressed={wield.dual}
          aria-label="Strike with both hands"
          title={
            wield.dual
              ? 'Both hands: the off hand strikes too, with the bonus action, once the Attack action is done. Click to strike with one hand only.'
              : 'One hand only: click so the off hand strikes too, with the bonus action, after the Attack action'
          }
          disabled={!onDual}
          onClick={() => onDual?.(!wield.dual)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 4l-1 4.5-8 8-3.5-3.5 8-8zM4 4l1 4.5 8 8 3.5-3.5-8-8zM5.5 13.5l5 5M18.5 13.5l-5 5M8 16l-4 4M16 16l4 4" />
          </svg>
        </button>
      )}
      {wield.shieldIdle && (
        <span className="muted small" title="Both hands are full: the shield is set aside, and adds nothing to AC">
          · shield aside
        </span>
      )}
    </div>
  );
}
