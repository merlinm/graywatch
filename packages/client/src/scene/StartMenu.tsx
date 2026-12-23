/*
 * The start menu: with the sheet panel folded away, a square button at the
 * map's foot that pops up what the selected creature can do now (attacks,
 * spells, features, reactions), each a click as on the sheet. Off its turn
 * in a fight, the button turns to a reaction and the menu lists only those.
 * With the rules engine off it is a dice roller: always its turn, attacks
 * roll to hit, damage or a critical to the log, as on the sheet; the rest
 * (advantage, features, saves) stays on the sheet.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  slotCap,
  defaultSlot,
  playable,
  spellEntry,
  actionUseKey,
  actionUses,
  weaponEffectKey,
  weaponEffectsOf,
  type Attack,
  type CharacterState,
  type Creature,
  type RollMode,
  type SpellEntry,
  attackNotes,
  stealthEarns,
  type ReactionKind,
  type StandingOrder,
} from '@graywatch/engine';
import { castStart, castable } from './MetaChips';
import { guardPick, type Action } from './actions';
import type { Special } from './specials';
import { NamedBook } from '../AttackBook';
import { ATK_ICONS, AtkIcon, damage, fmt, fxAttack, fxInstant, fxLine, RollBar } from './Sheet';

/** A roll button on an attack's row, the engine off: to hit, damage, a critical. */
type Roll = { label: string; icon: string; crit?: true; go: () => void };
type Tile = {
  cascade?: true;
  key: string;
  name: string;
  tag?: string;
  why: string | null;
  on?: boolean;
  go: () => void;
  title?: string;
  rolls?: Roll[];
  /** A line under the name: an attack's to hit and damage. */
  detail?: string;
  /** An attack that does more than its numbers: the book beside its name, and what to post from it. */
  book?: { notes: { name: string; text: string }[]; share(): void };
};
type Group = { name: string; kind: 'action' | 'bonus' | 'spell' | 'feature' | 'reaction'; tiles: Tile[] };

interface StartMenuProps {
  creature: Creature;
  character: CharacterState | null;
  inCombat: boolean;
  isTurn: boolean;
  action: Action | null;
  onAction: (a: Action | null) => void;
  submit: (intent: object) => unknown;
  /** Switching its automatic reactions on and off (missing: not this viewer's to do). */
  onOrders?: (orders: Partial<Record<ReactionKind, StandingOrder>>) => void;
  /** The rules engine is off: a dice roller, always its turn. */
  engineOff?: boolean;
  /** At the menu's foot, shown and hidden with it: what is in hand. */
  footer?: ReactNode;
  /** The rarer things it can do (as its sheet lists them): each in the row of what it costs. */
  specials?: Special[];
  /** Held open (help telling of it), whatever its button last said. */
  forceOpen?: boolean;
}

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
const LEVEL = ['C', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** Whether the start menu is open (localStorage). */
export const START_OPEN = 'gw.startOpen';

export function StartMenu({
  creature: c,
  character,
  inCombat: fighting,
  isTurn: itsTurn,
  action,
  onAction,
  submit,
  onOrders,
  engineOff = false,
  footer,
  specials = [],
  forceOpen = false,
}: StartMenuProps) {
  /* The engine off, nothing is counted: as out of a fight, every row open. */
  const inCombat = fighting && !engineOff;
  const isTurn = itsTurn || engineOff;
  /*
   * Open or shut by its button alone (and shut by the sheet panel opening, which ScenePage sees to): picks,
   * clicks elsewhere and Escape leave it be. Kept between visits.
   */
  const [openState, setOpenState] = useState(() => localStorage.getItem(START_OPEN) === '1');
  const open = openState || forceOpen;
  const setOpen = (on: boolean) => {
    setOpenState(on);
    localStorage.setItem(START_OPEN, on ? '1' : '0');
  };
  /* The spell level whose spells stand in the submenu beside it. */
  const [level, setLevel] = useState<number | null>(null);
  /* Where the submenu stands: beside its row, growing down from it in the menu's upper half, up from it in the lower. */
  /* The row under the pointer, told beside the menu in the table's own style (no plain browser tooltip). */
  const [tip, setTip] = useState<{ name: string; text: string; why: string | null; at: { top: number } | { bottom: number }; sub: boolean } | null>(null);
  const [subAt, setSubAt] = useState<{ top: number } | { bottom: number }>({ bottom: 0 });
  const place = (row: HTMLElement) => {
    const b = box.current!.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    setSubAt(r.top < window.innerHeight / 2 ? { top: r.top - b.top } : { bottom: b.bottom - r.bottom });
  };
  /* Or the special whose choices stand there (the beasts of a Wild Shape). */
  const [branch, setBranch] = useState<string | null>(null);
  const shut = () => {
    setLevel(null);
    setBranch(null);
  };
  useEffect(() => {
    if (!open) {
      setLevel(null);
      setBranch(null);
    }
  }, [open]);
  const box = useRef<HTMLDivElement>(null);
  /* The engine off: the next roll to hit's edge, as on the sheet; back to normal once rolled. */
  const [hitMode, setHitMode] = useState<RollMode>('normal');
  /* Stealth on: advantage chosen for the next roll to hit (the player may change it); struck from it, the damage roll adds Sneak Attack. */
  const hidden = c.effects.some((fx) => fx.mods.stealth);
  const struck = c.effects.some((fx) => fx.mods.stealthStruck);
  useEffect(() => {
    if (hidden && engineOff) setHitMode('advantage');
  }, [hidden, engineOff]);

  const t = c.turn;
  const offTurn = inCombat && !isTurn;
  const slotsLeft = (l: number) => (c.spellcasting?.slots[l] ?? 0) - (c.slotsUsed[l] ?? 0);
  const castableLevel = (l: number, id?: string) => castable(c, l, id);
  const gone = (castingTime: string): string | null => {
    if (!inCombat) return castingTime === 'reaction' ? 'only as a reaction' : null;
    if (castingTime === 'reaction') return t.reactionUsed ? 'Reaction used' : null;
    if (castingTime === 'longer') return 'too long to cast in a fight';
    if (!isTurn) return 'on its turn';
    if (castingTime === 'action' && t.actionUsed) return 'Action used';
    if (castingTime === 'bonus' && t.bonusUsed) return 'Bonus action used';
    return null;
  };
  const attackGone = (a: Attack): string | null => {
    if (!inCombat) return null;
    if (!isTurn) return 'on its turn';
    if (a.bonusAction) return t.bonusUsed ? 'Bonus action used' : null;
    const spent = (t.attacksMade === 0 && t.actionUsed) || t.attacksMade >= c.attacksPerAction;
    return spent && !(c.hasted && !t.hasteUsed) ? (t.attacksMade === 0 ? 'Action used' : 'No attacks left') : null;
  };
  const same = (a: Action) =>
    !!action && JSON.stringify({ ...action, targets: undefined, mode: undefined }) === JSON.stringify({ ...a, targets: undefined, mode: undefined });
  const pick = (a: Action) => {
    onAction(same(a) ? null : a);
  };
  const cast = (s: SpellEntry) => pick({ kind: 'cast', spellId: s.id, ...castStart(c, s.level, s.id), targets: [] });

  /* Out of a fight, a wizard's rituals in the spellbook too, prepared or not (Ritual Casting). */
  const known = [...new Set([...(c.spellcasting?.spells ?? []), ...(c.inCombat ? [] : (c.spellcasting?.rituals ?? []))])]
    .map((id) => spellEntry(id))
    .filter((s): s is SpellEntry => !!s && playable(s) && castableLevel(s.level, s.id))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const left = (s: SpellEntry) => (actionUses(s) || 1) - (c.usesSpent?.[actionUseKey(s.id)] ?? 0);
  const spellTile = (s: SpellEntry): Tile => ({
    key: s.id,
    name: s.name,
    ...(s.castingTime === 'bonus' ? { tag: 'bonus' } : s.castingTime === 'reaction' ? { tag: LEVEL[s.level] } : {}),
    why: gone(s.castingTime),
    on: same({ kind: 'cast', spellId: s.id, ...castStart(c, s.level, s.id), targets: [] }),
    go: () => cast(s),
    title: s.summary,
  });
  /* An attack that does more than its numbers (a brand, a weapon effect): its book, and posting it to chat. */
  const bookOf = (a: Attack): Pick<Tile, 'book'> => {
    const notes = attackNotes(a, character?.sheet?.items);
    return notes.length ? { book: { notes, share: () => void submit({ type: 'attack.share', creatureId: c.id, attackId: a.id }) } } : {};
  };
  const sneaks = (a: Attack) =>
    (a.conditional ?? [])
      .filter(stealthEarns)
      .map((x) => x.name)
      .join(', ');
  const attackTile = (a: Attack): Tile =>
    engineOff
      ? {
          key: a.id,
          name: a.name,
          ...bookOf(a),
          why: null,
          go: () => {},
          title: `${fmt(a.toHit)} to hit · ${damage(a)}`,
          detail: `${fmt(a.toHit)} to hit · ${damage(a)}`,
          rolls: [
            {
              label: hitMode === 'normal' ? 'Roll to hit' : `Roll to hit with ${hitMode}`,
              icon: ATK_ICONS.hit,
              go: () => {
                void submit({ type: 'attack.roll', creatureId: c.id, attackId: a.id, mode: hitMode });
                setHitMode('normal');
              },
            },
            ...(a.damage.length
              ? [
                  {
                    label: struck && sneaks(a) ? `Roll damage, with ${sneaks(a)} (from stealth)` : 'Roll damage',
                    icon: ATK_ICONS.damage,
                    go: () => void submit({ type: 'damage.roll', creatureId: c.id, attackId: a.id }),
                  },
                  ...(struck && sneaks(a)
                    ? [
                        {
                          label: `Roll damage, leaving out ${sneaks(a)}`,
                          icon: ATK_ICONS.damage,
                          go: () => void submit({ type: 'damage.roll', creatureId: c.id, attackId: a.id, sneak: false }),
                        },
                      ]
                    : []),
                  {
                    label: 'Roll critical damage: every damage die twice',
                    icon: ATK_ICONS.crit,
                    crit: true as const,
                    go: () => void submit({ type: 'damage.roll', creatureId: c.id, attackId: a.id, crit: true }),
                  },
                ]
              : []),
          ],
        }
      : {
          key: a.id,
          name: a.name,
          ...bookOf(a),
          detail: `${fmt(a.toHit)} to hit · ${damage(a)}`,
          why: attackGone(a),
          on: same({ kind: 'attack', attackId: a.id }),
          go: () => pick({ kind: 'attack', attackId: a.id }),
        };
  /*
   * A weapon's effects, once between short rests: an attack one (Overdraw on a bow) is one attack of the Attack action;
   * a bonus-action one (Parry on a rapier) goes off at once, in a fight on its own turn.
   */
  const effectTiles = (a: Attack, cost: 'attack' | 'bonus'): Tile[] =>
    engineOff
      ? []
      : weaponEffectsOf(a.source)
          .filter((fx) => fx.cost === cost && (c.usesSpent?.[weaponEffectKey(fx.id)] ?? 0) < 1)
          .map((fx) => {
            const made = fxAttack(fx, a, c.abilities);
            const bonusWhy = !inCombat ? 'in a fight' : !isTurn ? 'on its turn' : t.bonusUsed ? 'Bonus action used' : null;
            const why = a.notProficient ? `not proficient with a ${a.name}` : fx.cost === 'bonus' ? bonusWhy : attackGone(a);
            const use = 'once a short rest';
            if (fxInstant(fx))
              return {
                key: `${a.id}:${fx.id}`,
                name: `${fx.name} (${a.name})`,
                detail: `${fxLine(fx)} · ${use}`,
                why,
                title: fx.summary,
                go: () => void submit({ type: 'weapon.effect', creatureId: c.id, attackId: a.id, effect: fx.id }),
              };
            return {
              key: `${a.id}:${fx.id}`,
              name: `${fx.name} (${a.name})`,
              detail: `${fmt(made.toHit)} to hit · ${damage(made)} · ${use}`,
              why,
              title: fx.summary,
              on: same({ kind: 'attack', attackId: a.id, effect: fx.id }),
              go: () => pick({ kind: 'attack', attackId: a.id, effect: fx.id }),
            };
          });
  /* The features the engine runs: Second Wind, Action Surge. */
  const used = (id: string) => character?.live?.usesSpent?.[id] ?? 0;
  /* The engine off, they are ticked by hand on the sheet. */
  const features = (engineOff ? [] : (character?.sheet?.features ?? [])).flatMap((f): Tile[] => {
    const none = f.uses && f.uses.max - used(f.id) <= 0 ? 'none left until a rest' : null;
    const fire = (intent: object) => () => {
      void submit(intent);
    };
    if (f.id === 'second-wind')
      return [
        {
          key: f.id,
          name: f.name,
          tag: 'bonus',
          why: none ?? (c.hp >= c.maxHp ? 'already at full hit points' : offTurn ? 'on its turn' : inCombat && t.bonusUsed ? 'Bonus action used' : null),
          go: fire({ type: 'second.wind', creatureId: c.id }),
          title: f.summary,
        },
      ];
    if (f.id === c.traits?.actionSurge?.featureId)
      return [
        {
          key: f.id,
          name: f.name,
          why:
            none ??
            (!inCombat || !isTurn ? 'on its turn in a fight' : t.surged ? 'another action already taken this turn' : !t.actionUsed ? 'its action first' : null),
          go: fire({ type: 'action.surge', creatureId: c.id }),
          title: f.summary,
        },
      ];
    return [];
  });
  const orders: Partial<Record<ReactionKind, StandingOrder>> = character?.reactionOrders ?? {};
  const titleOf = (name: string) => (character?.sheet?.features ?? []).find((f) => f.name === name || f.name.endsWith(`: ${name}`))?.summary ?? name;
  /* Guardian's Instinct, Protection: picked, then the ally to guard; its row says who that is. */
  const guard = engineOff ? null : guardPick(c);
  const guardTiles: Tile[] = guard
    ? [
        {
          key: 'guard',
          name: c.traits!.guard!.name,
          tag: c.guarding ? `guarding ${c.guarding.name}` : 'pick an ally',
          why: !inCombat ? 'in a fight' : null,
          on: same(guard),
          go: () => pick(guard),
          title: titleOf(c.traits!.guard!.name),
        },
      ]
    : [];
  const autoReactions = (
    engineOff
      ? []
      : [
          ...(c.traits?.uncannyDodge ? [{ kind: 'uncanny-dodge', name: 'Uncanny Dodge' }] : []),
          ...(c.traits?.cuttingWords ? [{ kind: 'cutting-words', name: 'Cutting Words' }] : []),
          ...(c.traits?.dances ? [{ kind: 'riposte', name: 'Riposte' }] : []),
          ...(c.traits?.bearWounds ? [{ kind: 'bear-wounds', name: 'Bear Their Wounds' }] : []),
          ...(c.traits?.guidingStar ? [{ kind: 'guiding-star', name: 'Guiding Star' }] : []),
          ...(c.traits?.batteringRam ? [{ kind: 'battering-ram', name: 'Battering Ram' }] : []),
          ...(c.traits?.indomitable ? [{ kind: 'indomitable', name: 'Indomitable' }] : []),
          ...(c.traits?.monk?.deflect ? [{ kind: 'deflect-missiles', name: 'Deflect Missiles' }] : []),
          ...(c.traits?.monk?.slowFall ? [{ kind: 'slow-fall', name: 'Slow Fall' }] : []),
          ...(c.traits?.ironBell?.bronze ? [{ kind: 'bronze-body', name: 'Bronze Body' }] : []),
          ...(c.traits?.lanternMoth?.moth ? [{ kind: 'moth-flame', name: 'Moth to the Flame' }] : []),
        ]
  ).map((r): Tile => ({
    key: r.kind,
    name: r.name,
    tag: orders[r.kind as ReactionKind] === 'never' ? 'off' : 'auto',
    /* Battering Ram rides on a hit and Indomitable on a failed save, not on the reaction. */
    why:
      orders.auto === 'never'
        ? 'automatic reactions are switched off on the sheet'
        : t.reactionUsed && r.kind !== 'battering-ram' && r.kind !== 'indomitable'
          ? 'Reaction used'
          : null,
    /* A switch: on, it happens by itself. */
    go: () => {
      const next = { ...orders };
      if (next[r.kind as ReactionKind] === 'never') delete next[r.kind as ReactionKind];
      else next[r.kind as ReactionKind] = 'never';
      onOrders?.(next);
    },
    /* What it does, as the sheet tells it. */
    title: `${titleOf(r.name)}${onOrders ? ` (Click to switch it ${orders[r.kind as ReactionKind] === 'never' ? 'on' : 'off'}.)` : ''}`,
  }));

  /* Spells by level: a tile a level (its slots left), its spells in a submenu. */
  const spellsAt = (l: number) => known.filter((s) => !s.monsterAction && s.castingTime !== 'reaction' && s.level === l);
  const spellLevels = [...new Set(known.filter((s) => !s.monsterAction && s.castingTime !== 'reaction').map((s) => s.level))];
  const levelTiles = spellLevels.map((l): Tile => {
    const tiles = spellsAt(l).map(spellTile);
    const max = slotCap(c, l);
    return {
      key: `level-${l}`,
      name: l === 0 ? 'Cantrips' : `${ORDINAL[l]} level`,
      ...(l > 0 ? { tag: max > 0 ? `${slotsLeft(l)}/${max}` : 'higher slot' } : {}),
      why: tiles.every((x) => x.why) ? (tiles[0]?.why ?? null) : null,
      cascade: true,
      on: level === l,
      /* No note on hover: its spells open beside it at once. */
      go: () => {
        setBranch(null);
        setLevel(level === l ? null : l);
      },
    };
  });
  const specialTile = (x: Special): Tile =>
    x.choices
      ? {
          key: `special-${x.key}`,
          name: x.name,
          why: x.why ?? (x.choices.length ? null : 'nothing to pick'),
          cascade: true,
          on: branch === x.key,
          go: () => {
            setLevel(null);
            setBranch(branch === x.key ? null : x.key);
          },
          title: x.title,
        }
      : {
          key: `special-${x.key}`,
          name: x.name,
          ...(x.cost === 'free' ? { tag: 'free' } : {}),
          why: x.why,
          on: !!x.lit || (!!x.pick && same(x.pick)),
          go: () => (x.pick ? pick(x.pick) : x.intent && void submit(x.intent)),
          title: x.title,
        };
  const specialsBy = (cost: Special['cost']) => specials.filter((x) => x.cost === cost).map(specialTile);
  /* Unlike the sheet, which greys out what cannot be used now, the menu leaves it out. */
  const branched = branch !== null && !offTurn ? specials.find((x) => x.key === branch && x.choices && !x.why) : undefined;
  const sub: Tile[] = branched
    ? branched.choices!.map((o) => ({ key: o.key, name: o.name, why: null, title: o.title, go: () => void submit(o.intent) }))
    : level !== null && !offTurn
      ? spellsAt(level)
          .map(spellTile)
          .filter((x) => !x.why)
      : [];
  const reactions = [...known.filter((s) => s.castingTime === 'reaction').map(spellTile), ...guardTiles, ...autoReactions];
  const groups: Group[] = offTurn
    ? [{ name: 'Reactions', kind: 'reaction', tiles: reactions }]
    : [
        /* Spells first, at the menu's head: their submenus open well clear of the map's foot. */
        { name: 'Spells', kind: 'spell', tiles: levelTiles },
        {
          name: 'Action',
          kind: 'action',
          tiles: [
            ...c.attacks.filter((a) => !a.bonusAction).flatMap((a) => [attackTile(a), ...effectTiles(a, 'attack')]),
            ...known.filter((s) => s.monsterAction && s.castingTime === 'action' && left(s) > 0).map(spellTile),
            ...specialsBy('action'),
            ...specialsBy('free'),
          ],
        },
        {
          name: 'Bonus action',
          kind: 'bonus',
          tiles: [
            ...c.attacks.filter((a) => a.bonusAction).map(attackTile),
            ...c.attacks.flatMap((a) => effectTiles(a, 'bonus')),
            ...known.filter((s) => s.monsterAction && s.castingTime === 'bonus' && left(s) > 0).map(spellTile),
            ...specialsBy('bonus'),
          ],
        },
        { name: 'Features', kind: 'feature', tiles: features },
        { name: 'Reactions', kind: 'reaction', tiles: reactions },
      ];
  const shownGroups = groups.map((g) => ({ ...g, tiles: g.tiles.filter((x) => !x.why) })).filter((g) => g.tiles.length > 0);
  const ready = shownGroups.length > 0;

  /* A row: in the menu, a cascading one (a spell level) opens its submenu on hover or click; any other row hovered closes it. */
  const tip_ = (x: Tile, inSub: boolean, row: HTMLElement) => {
    const b = box.current!.getBoundingClientRect();
    const text = x.title && x.title !== x.name ? x.title : '';
    const r = row.getBoundingClientRect();
    /* Beside its row: down from it in the upper half of the screen, up from it in the lower. */
    const at = r.top < window.innerHeight / 2 ? { top: r.top - b.top } : { bottom: b.bottom - r.bottom };
    setTip(text || x.why ? { name: x.name, text, why: x.why, at, sub: inSub } : null);
  };
  /* An attack's row, the engine off: its roll buttons, then its name. */
  const rollRow = (x: Tile) => (
    <div
      key={x.key}
      className="start-tile rolls"
      role="group"
      aria-label={`${x.name}: roll`}
      onMouseEnter={(e) => {
        tip_(x, false, e.currentTarget);
        shut();
      }}
    >
      <span className="start-rolls">
        {x.rolls!.map((r, i) => (
          <button key={i} role="menuitem" className={r.crit ? 'crit' : ''} aria-label={r.label} title={r.label} onClick={r.go}>
            <AtkIcon d={r.icon} />
          </button>
        ))}
      </span>
      <span className="start-name">{x.book ? <NamedBook name={x.name} notes={x.book.notes} onShare={x.book.share} /> : x.name}</span>
      {x.detail && <span className="start-detail">{x.detail}</span>}
    </div>
  );
  const tile = (x: Tile, inSub = false) =>
    x.rolls ? (
      rollRow(x)
    ) : (
      <button
        key={x.key}
        role="menuitem"
        aria-haspopup={x.cascade ? 'menu' : undefined}
        aria-expanded={x.cascade ? !!x.on : undefined}
        className={`start-tile ${x.on ? 'on' : ''} ${x.why ? 'spent' : ''} ${x.cascade ? 'cascade' : ''}`}
        /* Not disabled outright: a spent row still tells why on hover. */
        aria-disabled={!!x.why}
        onMouseEnter={(e) => {
          tip_(x, inSub, e.currentTarget);
          if (inSub) return;
          if (x.cascade && !x.why) {
            place(e.currentTarget);
            if (!x.on) x.go();
          } else if (!x.cascade) shut();
        }}
        onClick={(e) => {
          if (x.why) return;
          if (x.cascade) place(e.currentTarget);
          x.go();
        }}
      >
        <span className="start-name">{x.book ? <NamedBook name={x.name} notes={x.book.notes} onShare={x.book.share} /> : x.name}</span>
        {x.tag && <span className="start-tag">{x.tag}</span>}
        {x.cascade && <span className="start-more">▸</span>}
        {x.detail && <span className="start-detail">{x.detail}</span>}
        {x.why && <span className="start-why">{x.why}</span>}
      </button>
    );

  return (
    <div className={`start-menu ${offTurn ? 'off-turn' : ''}`} ref={box} onMouseLeave={() => setTip(null)}>
      {open && (
        <div className="start-pop" role="menu" aria-label={`${c.name}: what it can do`}>
          <div className="start-head">
            <b>{c.name}</b>
            {inCombat && <span className="muted">{offTurn ? 'not its turn: reactions only' : 'its turn'}</span>}
          </div>
          {shownGroups.length === 0 && <p className="muted">Nothing to do just now.</p>}
          {shownGroups.map((g) => (
            <section key={g.name} className={`start-group ${g.kind}`}>
              <h4>{g.name}</h4>
              <div className="start-tiles">{g.tiles.map((x) => tile(x))}</div>
              {/* The engine off: under the attacks, the next roll to hit's edge. */}
              {engineOff && g.kind === 'action' && g.tiles.some((x) => x.rolls) && (
                <div className="start-edge">
                  <RollBar label="Roll to hit with" title="The next roll to hit: with advantage or disadvantage" value={hitMode} onPick={setHitMode} />
                </div>
              )}
            </section>
          ))}
          {footer && <div className="start-foot">{footer}</div>}
        </div>
      )}
      {open && sub.length > 0 && (
        <div
          className={`start-sub start-group ${branched ? 'action' : 'spell'}`}
          style={subAt}
          role="menu"
          aria-label={branched ? branched.name : `${level === 0 ? 'Cantrips' : `${ORDINAL[level!]} level spells`}`}
        >
          <div className="start-tiles">{sub.map((x) => tile(x, true))}</div>
        </div>
      )}
      {open && tip && (
        <div className={`start-tip ${tip.sub ? 'sub' : ''}`} style={tip.at} role="tooltip">
          <b>{tip.name}</b>
          {tip.text && <p>{tip.text}</p>}
          {tip.why && <p className="start-tip-why">{tip.why}</p>}
        </div>
      )}
      <button
        className={`start-button ${open ? 'open' : ''} ${ready ? '' : 'idle'}`}
        aria-label={offTurn ? 'Reactions' : 'What it can do'}
        aria-expanded={open}
        title={offTurn ? `${c.name}: reactions` : `${c.name}: actions, spells and features`}
        onClick={() => setOpen(!open)}
      >
        {offTurn ? (
          /* A reaction: a bolt in a ring, the reaction gem's blue. */
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M13 5 8 13h4l-1 6 5-8h-4z" />
          </svg>
        ) : (
          /* The menu: a two-by-two of squares. */
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4" y="4" width="7" height="7" rx="1.5" />
            <rect x="13" y="4" width="7" height="7" rx="1.5" />
            <rect x="4" y="13" width="7" height="7" rx="1.5" />
            <rect x="13" y="13" width="7" height="7" rx="1.5" />
          </svg>
        )}
      </button>
    </div>
  );
}
