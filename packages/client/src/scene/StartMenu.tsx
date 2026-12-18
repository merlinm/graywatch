/*
 * The start menu: with the sheet panel folded away, a square button at the
 * map's foot that pops up what the selected creature can do now (attacks,
 * spells, features, reactions), each a click as on the sheet. Off its turn
 * in a fight, the button turns to a reaction and the menu lists only those.
 */

import { useEffect, useRef, useState } from 'react';
import {
  defaultSlot,
  playable,
  spellEntry,
  actionUseKey,
  actionUses,
  type Attack,
  type CharacterState,
  type Creature,
  type SpellEntry,
} from '@graywatch/engine';
import type { Action } from './actions';

type Tile = { cascade?: true; key: string; name: string; tag?: string; why: string | null; on?: boolean; go: () => void; title?: string };
type Group = { name: string; kind: 'action' | 'bonus' | 'spell' | 'feature' | 'reaction'; tiles: Tile[] };

interface StartMenuProps {
  creature: Creature;
  character: CharacterState | null;
  inCombat: boolean;
  isTurn: boolean;
  action: Action | null;
  onAction: (a: Action | null) => void;
  submit: (intent: object) => unknown;
}

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
const LEVEL = ['C', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function StartMenu({ creature: c, character, inCombat, isTurn, action, onAction, submit }: StartMenuProps) {
  /* Pinned: left open, through picks and clicks elsewhere, until its button closes it (kept between visits). */
  const [pinned, setPinned] = useState(() => localStorage.getItem('gw.startPinned') === '1');
  const [open, setOpen] = useState(pinned);
  const pin = (on: boolean) => {
    setPinned(on);
    localStorage.setItem('gw.startPinned', on ? '1' : '0');
  };
  /* Closed after a pick, unless pinned. */
  const done = () => !pinned && setOpen(false);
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
  useEffect(() => {
    if (!open) setLevel(null);
  }, [open]);
  const box = useRef<HTMLDivElement>(null);
  /* Closed by a click elsewhere, Escape, or another creature picked: unless pinned. */
  useEffect(() => {
    done();
  }, [c.id]); /* eslint-disable-line react-hooks/exhaustive-deps */
  useEffect(() => {
    if (!open || pinned) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open, pinned]);

  const t = c.turn;
  const offTurn = inCombat && !isTurn;
  const slotsLeft = (l: number) => (c.spellcasting?.slots[l] ?? 0) - (c.slotsUsed[l] ?? 0);
  const castableLevel = (l: number) => l === 0 || (c.spellcasting?.slots ?? []).some((_, sl) => sl >= l && slotsLeft(sl) > 0);
  const gone = (castingTime: string): string | null => {
    if (!inCombat) return castingTime === 'reaction' ? 'only as a reaction' : null;
    if (castingTime === 'reaction') return t.reactionUsed ? 'Reaction used' : isTurn ? "only on another's turn" : null;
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
    done();
  };
  const cast = (s: SpellEntry) => pick({ kind: 'cast', spellId: s.id, slot: defaultSlot(c.spellcasting?.slots ?? [], s.level), targets: [] });

  const known = (c.spellcasting?.spells ?? [])
    .map((id) => spellEntry(id))
    .filter((s): s is SpellEntry => !!s && playable(s) && castableLevel(s.level))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const left = (s: SpellEntry) => (actionUses(s) || 1) - (c.usesSpent?.[actionUseKey(s.id)] ?? 0);
  const spellTile = (s: SpellEntry): Tile => ({
    key: s.id,
    name: s.name,
    ...(s.castingTime === 'bonus' ? { tag: 'bonus' } : s.castingTime === 'reaction' ? { tag: LEVEL[s.level] } : {}),
    why: gone(s.castingTime),
    on: same({ kind: 'cast', spellId: s.id, slot: defaultSlot(c.spellcasting?.slots ?? [], s.level), targets: [] }),
    go: () => cast(s),
    title: s.summary,
  });
  const attackTile = (a: Attack): Tile => ({
    key: a.id,
    name: a.name,
    why: attackGone(a),
    on: same({ kind: 'attack', attackId: a.id }),
    go: () => pick({ kind: 'attack', attackId: a.id }),
  });
  /* The features the engine runs: Second Wind, Action Surge. */
  const used = (id: string) => character?.live?.usesSpent?.[id] ?? 0;
  const features = (character?.sheet?.features ?? []).flatMap((f): Tile[] => {
    const none = f.uses && f.uses.max - used(f.id) <= 0 ? 'none left until a rest' : null;
    const fire = (intent: object) => () => {
      void submit(intent);
      done();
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
    if (f.id === 'action-surge')
      return [
        {
          key: f.id,
          name: f.name,
          why: none ?? (!inCombat || !isTurn ? 'on its turn in a fight' : t.surged ? 'already surged this turn' : !t.actionUsed ? 'its action first' : null),
          go: fire({ type: 'action.surge', creatureId: c.id }),
          title: f.summary,
        },
      ];
    return [];
  });
  const autoReactions = [
    ...(c.traits?.uncannyDodge ? [{ kind: 'uncanny-dodge', name: 'Uncanny Dodge' }] : []),
    ...(c.traits?.guard ? [{ kind: 'guard', name: c.traits.guard.name }] : []),
  ].map((r): Tile => ({
    key: r.kind,
    name: r.name,
    tag: character?.reactionOrders?.[r.kind as 'guard'] === 'never' ? 'off' : 'any',
    why: t.reactionUsed ? 'Reaction used' : null,
    go: done,
    /* What it does, as the sheet tells it. */
    title: (character?.sheet?.features ?? []).find((f) => f.name === r.name)?.summary ?? r.name,
  }));

  /* Spells by level: a tile a level (its slots left), its spells in a submenu. */
  const spellsAt = (l: number) => known.filter((s) => !s.monsterAction && s.castingTime !== 'reaction' && s.level === l);
  const spellLevels = [...new Set(known.filter((s) => !s.monsterAction && s.castingTime !== 'reaction').map((s) => s.level))];
  const levelTiles = spellLevels.map((l): Tile => {
    const tiles = spellsAt(l).map(spellTile);
    const max = c.spellcasting?.slots[l] ?? 0;
    return {
      key: `level-${l}`,
      name: l === 0 ? 'Cantrips' : `${ORDINAL[l]} level`,
      ...(l > 0 ? { tag: max > 0 ? `${slotsLeft(l)}/${max}` : 'higher slot' } : {}),
      why: tiles.every((x) => x.why) ? (tiles[0]?.why ?? null) : null,
      cascade: true,
      on: level === l,
      go: () => setLevel(level === l ? null : l),
      title: tiles.map((x) => x.name).join(', '),
    };
  });
  const sub = level !== null && !offTurn ? spellsAt(level).map(spellTile) : [];
  const reactions = [...known.filter((s) => s.castingTime === 'reaction').map(spellTile), ...autoReactions];
  const groups: Group[] = offTurn
    ? [{ name: 'Reactions', kind: 'reaction', tiles: reactions }]
    : [
        /* Spells first, at the menu's head: their submenus open well clear of the map's foot. */
        { name: 'Spells', kind: 'spell', tiles: levelTiles },
        {
          name: 'Action',
          kind: 'action',
          tiles: [
            ...c.attacks.filter((a) => !a.bonusAction).map(attackTile),
            ...known.filter((s) => s.monsterAction && s.castingTime === 'action' && left(s) > 0).map(spellTile),
          ],
        },
        {
          name: 'Bonus action',
          kind: 'bonus',
          tiles: [
            ...c.attacks.filter((a) => a.bonusAction).map(attackTile),
            ...known.filter((s) => s.monsterAction && s.castingTime === 'bonus' && left(s) > 0).map(spellTile),
          ],
        },
        { name: 'Features', kind: 'feature', tiles: features },
        { name: 'Reactions', kind: 'reaction', tiles: reactions },
      ];
  const shownGroups = groups.filter((g) => g.tiles.length > 0);
  const ready = shownGroups.some((g) => g.tiles.some((x) => !x.why));

  /* A row: in the menu, a cascading one (a spell level) opens its submenu on hover or click; any other row hovered closes it. */
  const tile = (x: Tile, inSub = false) => (
    <button
      key={x.key}
      role="menuitem"
      aria-haspopup={x.cascade ? 'menu' : undefined}
      aria-expanded={x.cascade ? !!x.on : undefined}
      className={`start-tile ${x.on ? 'on' : ''} ${x.why ? 'spent' : ''} ${x.cascade ? 'cascade' : ''}`}
      /* Not disabled outright: a spent row still tells why on hover. */
      aria-disabled={!!x.why}
      onMouseEnter={(e) => {
        const b = box.current!.getBoundingClientRect();
        const text = x.title && x.title !== x.name ? x.title : '';
        const r = e.currentTarget.getBoundingClientRect();
        /* Beside its row: down from it in the upper half of the screen, up from it in the lower. */
        const at = r.top < window.innerHeight / 2 ? { top: r.top - b.top } : { bottom: b.bottom - r.bottom };
        setTip(text || x.why ? { name: x.name, text, why: x.why, at, sub: inSub } : null);
        if (inSub) return;
        if (x.cascade && !x.why) {
          place(e.currentTarget);
          if (!x.on) x.go();
        } else if (!x.cascade) setLevel(null);
      }}
      onClick={(e) => {
        if (x.why) return;
        if (x.cascade) place(e.currentTarget);
        x.go();
      }}
    >
      <span className="start-name">{x.name}</span>
      {x.tag && <span className="start-tag">{x.tag}</span>}
      {x.cascade && <span className="start-more">▸</span>}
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
            <button
              className={`start-pin ${pinned ? 'on' : ''}`}
              aria-pressed={pinned}
              title={pinned ? 'Pinned open: click to let it close after a pick' : 'Keep this menu open'}
              onClick={() => pin(!pinned)}
            >
              {/* A pushpin. */}
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 3h6l-1 6 3 3v2h-4v6l-1 1-1-1v-6H7v-2l3-3z" />
              </svg>
            </button>
          </div>
          {shownGroups.length === 0 && <p className="muted">Nothing to do just now.</p>}
          {shownGroups.map((g) => (
            <section key={g.name} className={`start-group ${g.kind}`}>
              <h4>{g.name}</h4>
              <div className="start-tiles">{g.tiles.map((x) => tile(x))}</div>
            </section>
          ))}
        </div>
      )}
      {open && sub.length > 0 && (
        <div className="start-sub start-group spell" style={subAt} role="menu" aria-label={`${level === 0 ? 'Cantrips' : `${ORDINAL[level!]} level spells`}`}>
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
