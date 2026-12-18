/*
 * The GM's help over the map screen, in two steps. First the screen dims and
 * its four areas (the top bar, the left side, the right side, the map's foot)
 * are outlined, each with a card: pick one. Then that area alone is opened:
 * each control or panel in it outlined, and a card says what it is and why
 * you would reach for it. The top bar's controls sit too close together for
 * lines, so each has a numbered badge and its card goes in a grid below; the
 * rest get a line to their card. Whatever is not on screen just now (the
 * turn bar outside a fight) has no card. Back (or Escape, or a click on the
 * dimmed screen) returns to the areas; from there it closes.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { helpHref } from '../help/guides';

interface Card {
  key: string;
  title: string;
  what: string;
  why: string;
}

/* The top bar's controls, in the order they sit there. */
const CONTROLS: Card[] = [
  {
    key: 'maps',
    title: 'Maps',
    what: 'every map in the campaign; open one to prepare it.',
    why: 'get the next place ready while the players are still in this one, and show it as they arrive.',
  },
  {
    key: 'show',
    title: 'Show',
    what: 'moves the players to the map you are looking at (shown only while they are on another).',
    why: 'set up the next place in peace, then bring everyone there in one click.',
  },
  {
    key: '3d',
    title: '3D view',
    what: 'tilts the map, stands the figures up and raises the walls.',
    why: 'height, cover and line of sight read at a glance when someone wants to jump, climb or shoot.',
  },
  {
    key: 'undo',
    title: 'Undo',
    what: 'takes back the last action: a move, an attack, even a kill.',
    why: "a slip of the mouse shouldn't cost a character, or ten minutes of argument.",
  },
  { key: 'lock', title: 'Lock', what: "players can't move their tokens.", why: 'hold the table still while you describe a scene or set up a fight.' },
  {
    key: 'engine',
    title: 'Rules engine',
    what: "turns Graywatch's rules on or off.",
    why: "when the rules don't fit the moment (a chase, a collapsing bridge), you rule; turn it back on and play picks up from the map.",
  },
  {
    key: 'pathfinding',
    title: 'Pathfinding',
    what: 'off, tokens go straight where dropped, through walls, the engine on or off; on, they walk round them.',
    why: 'for flying, climbing, or a map whose walls are drawn wrong.',
  },
  {
    key: 'free-hand',
    title: 'Free hand',
    what: 'you move any token anywhere, outside the rules and pathfinding, at no cost; players still follow them.',
    why: 'set up a scene, put a creature where a shove sent it, or fix a mistake.',
  },
  { key: 'fog', title: 'Fog of war', what: "hides what the party hasn't seen; lift it or bring it back.", why: 'exploring should feel like exploring.' },
  { key: 'light', title: 'Light', what: "the scene's light: bright, dim or dark.", why: 'darkness makes torches and darkvision real choices.' },
  {
    key: 'rolls',
    title: 'Who rolls',
    what: "for this scene: players' own rolls, typed dice, or the server for all.",
    why: 'speed up a big fight, or put the dice back in hands for the moment that matters.',
  },
  { key: 'time', title: 'Time', what: 'passes minutes, hours or a rest.', why: 'torches burn down, spells end, rests cost hours: time is a resource.' },
  {
    key: 'hud',
    title: 'GM HUD (C)',
    what: "your board over the map: sweeping changes to a fight, every creature's card, a timer, and the campaign's guide.",
    why: 'tip a fight that has gone wrong, check everyone at a glance, and keep your notes where you play.',
  },
];

/* A part of the screen with a line to its card: found by its data-help key, or by a selector. */
interface Part extends Card {
  sel?: string;
}

type AreaKey = 'top' | 'left' | 'right' | 'bottom';
interface Area {
  key: AreaKey;
  title: string;
  what: string;
  /** What outlines it, picking: each that is on screen (a side panel, folded away: its button in the top bar). */
  sels: string[];
  /** The side panel it opens, picked. */
  panel?: 'left' | 'right';
  /** The top bar's controls, badged (the top only). */
  controls?: Card[];
  parts: Part[];
}

const AREAS: Area[] = [
  {
    key: 'top',
    title: 'The top bar',
    what: "the table's switches: maps, 3D, undo, the rules, fog, light, who rolls and time; in a fight, the turn order under it.",
    sels: ['.topbar', '.initiative'],
    controls: CONTROLS,
    parts: [
      {
        key: 'order',
        sel: '.initiative',
        title: 'The turn order',
        what: 'everyone in the fight, in turn; click a face to find it on the map.',
        why: 'who is next, at a glance, without asking.',
      },
    ],
  },
  {
    key: 'left',
    title: 'The left panel',
    what: 'encounters, tokens and sheets, folded away behind this button; and the map tools.',
    sels: ['[aria-label="Show the sheet panel"]', '.toolbar[aria-label="Map tools"]'],
    panel: 'left',
    parts: [
      {
        key: 'left-tabs',
        sel: '.panel.left .tabs',
        title: 'Encounter, Tokens, a sheet',
        what: "the fight in hand; every token to put on the map; and the picked creature's sheet.",
        why: 'what you need mid-scene is one click away, never a page away.',
      },
      {
        key: 'enc-pick',
        sel: '.panel.left .enc-pick',
        title: 'Encounters',
        what: 'your prepared fights for this map: pick one, or make a new one.',
        why: 'set up the ambush before the session, and spring it with a click.',
      },
      {
        key: 'enc-card',
        sel: '.panel.left .enc-card',
        title: 'The fight',
        what: 'start or end it, the round, and who is in it.',
        why: 'initiative rolled and the order set without a word.',
      },
      {
        key: 'enc-row',
        sel: '.panel.left .enc-row',
        title: 'A creature',
        what: 'its hit points and AC (click to change), its side, hide or reveal it, give it the turn, take it out of the fight; its name opens its sheet.',
        why: "any creature's numbers change mid-fight without hunting for its token.",
      },
      {
        key: 'sheet',
        sel: '.panel.left .sheet',
        title: 'The sheet',
        what: 'the creature in full: abilities, attacks, spells, features and gear.',
        why: 'everything it can do, with its dice.',
      },
      {
        key: 'tools',
        sel: '.toolbar[aria-label="Map tools"]',
        title: 'Map tools',
        what: 'inspect, ping, ruler, drag the map, shapes and painting heights; each has a key (I, P, R, H, B, G).',
        why: 'point the table at something, measure a jump, or reshape the ground mid-scene.',
      },
    ],
  },
  {
    key: 'right',
    title: 'The right panel',
    what: 'the log and chat, dice and lore, folded away behind this button; and the view rail.',
    sels: ['[aria-label="Show the log panel"]', '[data-help="view"]'],
    panel: 'right',
    parts: [
      {
        key: 'right-tabs',
        sel: '.panel.right .tabs',
        title: 'Log, Dice, Lore',
        what: 'what has happened; dice to roll by hand; the handouts you have shared.',
        why: "the table's memory, and its dice, beside the map.",
      },
      {
        key: 'chat-toggle',
        sel: '.panel.right .log-chat-toggle',
        title: 'Show chat',
        what: "chat goes to the campaign's Discord channel; tick to see it in the log too.",
        why: 'one place to read everything, or a quiet log of the game alone.',
      },
      {
        key: 'log',
        sel: '.panel.right .log',
        title: 'The log',
        what: 'every roll, hit and spell, and what came of it, newest at the foot.',
        why: 'settle "what did I roll?" in a glance.',
      },
      {
        key: 'chatbox',
        sel: '.panel.right .chatbox',
        title: 'Say something',
        what: 'chat to the table, or roll with /r (/r 1d20+3).',
        why: 'a quick roll nobody asked for, or a word to everyone.',
      },
      { key: 'view', title: 'Your view', what: 'zoom, fit and turn the map.', why: 'match the map to how the table pictures it.' },
    ],
  },
  {
    key: 'bottom',
    title: "The map's foot",
    what: 'the turn in hand: what it has left, and End turn.',
    sels: ['[data-help="turn"]', '.start-menu', '.float-chat-button'],
    parts: [
      {
        key: 'turn',
        title: 'The turn in hand',
        what: 'what the creature still has, and the button to end its turn (in a fight).',
        why: "on a monster's turn it is yours to play, so the fight never stalls.",
      },
      {
        key: 'start',
        sel: '.start-menu',
        title: 'Start menu',
        what: 'everything the selected creature can do: spells, attacks, features, reactions.',
        why: 'play a turn with the side panel folded away and the map at its biggest.',
      },
      {
        key: 'chat',
        sel: '.float-chat-button',
        title: 'Chat over the map',
        what: 'the log and chat in a window over the map, small, medium or large.',
        why: 'keep talking with the side panel folded away.',
      },
    ],
  },
];

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PAD = 4;

/** Where a part of the screen is, outlined with a little room; null when it is not showing. */
function boxOfEl(el: Element | null | undefined): Box | null {
  const r = el?.getBoundingClientRect();
  if (!r || !r.width || !r.height) return null;
  return { x: r.left - PAD, y: r.top - PAD, w: r.width + 2 * PAD, h: r.height + 2 * PAD };
}
const boxOf = (c: Part) => boxOfEl(document.querySelector(c.sel ?? `[data-help="${c.key}"]`));

/** The box round several. */
const union = (bs: Box[]): Box | null => {
  if (!bs.length) return null;
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
};

/** The nearest point of a box to a point. */
const nearest = (b: Box, x: number, y: number) => ({ x: Math.max(b.x, Math.min(x, b.x + b.w)), y: Math.max(b.y, Math.min(y, b.y + b.h)) });

const rounded = (b: Box, k = 6) =>
  `M${b.x + k} ${b.y}h${b.w - 2 * k}a${k} ${k} 0 0 1 ${k} ${k}v${b.h - 2 * k}a${k} ${k} 0 0 1 -${k} ${k}h-${b.w - 2 * k}a${k} ${k} 0 0 1 -${k} -${k}v-${b.h - 2 * k}a${k} ${k} 0 0 1 ${k} -${k}z`;

function CardBody({ n, card }: { n: number; card: Card }) {
  return (
    <>
      <span className="map-help-n">{n}</span>
      <b className="map-help-title">{card.title}</b>
      <span className="map-help-text">
        <b>What:</b> {card.what}
        <br />
        <b>Why:</b> {card.why}
      </span>
    </>
  );
}

type Measured = { size: { w: number; h: number }; boxes: Record<string, Box | null>; rings: Record<AreaKey, Box[]> };

function measure(): Measured {
  const boxes: Record<string, Box | null> = {};
  for (const c of CONTROLS) boxes[c.key] = boxOf(c);
  for (const a of AREAS) for (const p of a.parts) boxes[p.key] = boxOf(p);
  const rings = Object.fromEntries(
    AREAS.map((a) => [a.key, a.sels.flatMap((sel) => [...document.querySelectorAll(sel)].map(boxOfEl).filter((b): b is Box => !!b))]),
  ) as Record<AreaKey, Box[]>;
  return { size: { w: innerWidth, h: innerHeight }, boxes, rings };
}

export function MapHelp({
  onClose,
  onPanel,
}: {
  onClose(): void;
  /** Opens one side panel (folding the other), or folds both. */ onPanel(side: 'left' | 'right' | null): void;
}) {
  const [m, setM] = useState<Measured>(() => ({ size: { w: innerWidth, h: innerHeight }, boxes: {}, rings: { top: [], left: [], right: [], bottom: [] } }));
  const [area, setArea] = useState<AreaKey | null>(null);
  const [lines, setLines] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } }[]>([]);
  const partRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pickRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const gridRef = useRef<HTMLDivElement | null>(null);
  /* When the top bar's cards would not all fit: 1 smaller cards, 2 also over the left panel, 3 also more columns. */
  const [squeeze, setSqueeze] = useState(0);
  const compact = squeeze > 0;

  /* Measure the screen as it is, and again whenever the window changes size. */
  useLayoutEffect(() => {
    const again = () => {
      setSqueeze(0);
      setM(measure());
    };
    again();
    addEventListener('resize', again);
    return () => removeEventListener('resize', again);
  }, []);

  const pick = (k: AreaKey | null) => {
    onPanel(AREAS.find((a) => a.key === k)?.panel ?? null);
    setSqueeze(0);
    setArea(k);
  };
  const back = () => (area ? pick(null) : onClose());
  /* Measured again once a pick has opened or folded a panel. */
  useLayoutEffect(() => {
    setM(measure());
  }, [area]);
  useEffect(() => {
    /* Before the map screen's own keys (its Escape cancels what is being aimed). */
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      back();
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }); /* eslint-disable-line react-hooks/exhaustive-deps */

  const { size, boxes, rings } = m;
  const areas = AREAS.filter((a) => rings[a.key].length > 0);
  const open = area ? AREAS.find((a) => a.key === area)! : null;
  const controls = (open?.controls ?? []).filter((c) => boxes[c.key]);
  const parts = (open?.parts ?? []).filter((c) => boxes[c.key]);

  /* Where the opened area's cards go: the top's in a grid below it; a side's in a column beside it; the foot's in a row above it. */
  const areaBox = open ? union(rings[open.key]) : null;
  const cardsAt = ((): { left: number; top: number; width: number; height: number; kind: 'grid' | 'column' | 'row' } | null => {
    if (!open || !areaBox) return null;
    if (open.key === 'left') return { left: areaBox.x + areaBox.w + 56, top: 64, width: 300, height: size.h - 128, kind: 'column' };
    if (open.key === 'right') return { left: areaBox.x - 56 - 300, top: 64, width: 300, height: size.h - 128, kind: 'column' };
    if (open.key === 'bottom') {
      const width = Math.min(size.w - 40, 960);
      return { left: (size.w - width) / 2, top: 128, width, height: areaBox.y - 40 - 128, kind: 'row' };
    }
    /* The top: as before, clear of the view rail, and of the left panel while there is room. */
    const right = (boxes.view ? boxes.view.x : size.w) - 14;
    const besidePanel = (boxes.encounters ? boxes.encounters.x + boxes.encounters.w : 0) + 66;
    const left = squeeze < 2 && right - besidePanel >= 640 ? besidePanel : 14;
    const badges = Math.max(0, ...controls.map((c) => boxes[c.key]!.y + boxes[c.key]!.h + 24));
    const order = boxes.order ? boxes.order.y + boxes.order.h + 16 : 0;
    const top = Math.max(squeeze > 2 ? badges : Math.max(128, badges), order);
    return { left, top, width: right - left, height: size.h - 56 - top, kind: 'grid' };
  })();
  const cols = cardsAt?.kind === 'grid' ? Math.max(1, Math.min(squeeze > 2 ? 6 : 4, Math.floor((cardsAt.width + 10) / (squeeze > 2 ? 190 : 240)))) : 1;

  /* Lines from each part's card to the part, once the cards are laid out; and the top's cards squeezed until they fit. */
  useLayoutEffect(() => {
    const out: typeof lines = [];
    for (const p of parts) {
      const el = partRefs.current[p.key];
      const target = boxes[p.key];
      if (!el || !target) continue;
      const r = el.getBoundingClientRect();
      const card = { x: r.left, y: r.top, w: r.width, h: r.height };
      const a = nearest(card, target.x + target.w / 2, target.y + target.h / 2);
      const b = nearest(target, a.x, a.y);
      if (Math.hypot(a.x - b.x, a.y - b.y) > 3) out.push({ a, b });
    }
    /* Picking: a line from a side's card to the button its panel folded away behind. */
    if (!open)
      for (const ar of AREAS) {
        const el = pickRefs.current[ar.key];
        const target = ar.panel ? rings[ar.key][0] : null;
        if (!el || !target) continue;
        const r = el.getBoundingClientRect();
        const a = nearest({ x: r.left, y: r.top, w: r.width, h: r.height }, target.x + target.w / 2, target.y + target.h / 2);
        out.push({ a, b: nearest(target, a.x, a.y) });
      }
    setLines(out);
    const g = gridRef.current;
    if (g && open?.key === 'top' && squeeze < 3 && g.scrollHeight > g.clientHeight + 1) setSqueeze(squeeze + 1);
  }, [m, area, squeeze]); /* eslint-disable-line react-hooks/exhaustive-deps */

  const shown = open ? [...controls, ...parts].map((c) => boxes[c.key]!) : areas.flatMap((a) => rings[a.key]);
  const partCards = parts.map((c, i) => (
    <div
      key={c.key}
      ref={(el) => {
        partRefs.current[c.key] = el;
      }}
      className="map-help-card"
    >
      <CardBody n={controls.length + i + 1} card={c} />
    </div>
  ));

  /* Where an area's card sits in the first step: inside or beside the area, toward the middle of the screen. */
  const pickAt = (a: Area): { left: number; top: number } => {
    const b = union(rings[a.key])!;
    const w = 260;
    if (a.key === 'top') return { left: Math.max(14, Math.min(size.w - w - 14, b.x + b.w / 2 - w / 2)), top: Math.min(size.h / 2 - 120, b.y + b.h + 16) };
    if (a.key === 'left') return { left: Math.min(b.x + b.w + 24, size.w / 2 - w - 20), top: size.h / 2 - 40 };
    if (a.key === 'right') return { left: Math.max(b.x - w - 24, size.w / 2 + 20), top: size.h / 2 - 40 };
    return { left: Math.max(14, Math.min(size.w - w - 14, b.x + b.w / 2 - w / 2)), top: Math.max(size.h / 2 + 70, b.y - 120) };
  };

  return (
    <div className={`map-help ${open ? 'opened' : 'picking'}`} role="dialog" aria-label="Help: the map screen" onClick={back}>
      <svg className="map-help-svg" width={size.w} height={size.h} aria-hidden="true">
        <path className="map-help-dim" fillRule="evenodd" d={`M0 0H${size.w}V${size.h}H0z ${shown.map((b) => rounded(b)).join(' ')}`} />
        {shown.map((b, i) => (
          <path key={i} className="map-help-ring" d={rounded(b)} />
        ))}
        {lines.map(({ a, b }, i) => (
          <g key={i}>
            <line className="map-help-line-under" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <line className="map-help-line" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <circle className="map-help-dot" cx={b.x} cy={b.y} r={3.5} />
          </g>
        ))}
        {controls.map((c, i) => {
          const b = boxes[c.key]!;
          return (
            <g key={c.key} className="map-help-badge">
              <circle cx={b.x + b.w / 2} cy={b.y + b.h + 9} r={9} />
              <text x={b.x + b.w / 2} y={b.y + b.h + 13}>
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>
      {/* The first step: each area clickable where it stands, and its card. */}
      {!open &&
        areas.map((a) => (
          <div key={a.key}>
            {rings[a.key].map((b, i) => (
              <button
                key={i}
                className="map-help-area"
                style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                aria-label={a.title}
                onClick={(e) => {
                  e.stopPropagation();
                  pick(a.key);
                }}
              />
            ))}
            <button
              ref={(el) => {
                pickRefs.current[a.key] = el;
              }}
              className="map-help-card map-help-pick"
              style={pickAt(a)}
              onClick={(e) => {
                e.stopPropagation();
                pick(a.key);
              }}
            >
              <b className="map-help-title">{a.title}</b>
              <span className="map-help-text">{a.what}</span>
              <span className="map-help-more">
                {a.panel
                  ? 'Open the panel ▸'
                  : `${(a.controls ?? []).filter((c) => boxes[c.key]).length + a.parts.filter((c) => boxes[c.key]).length} to see ▸`}
              </span>
            </button>
          </div>
        ))}
      <div className="map-help-head" onClick={(e) => e.stopPropagation()}>
        {open && (
          <button className="map-help-back" onClick={() => pick(null)}>
            ◂ Back
          </button>
        )}
        <span>
          Help · <b>{open ? open.title : 'The map screen: pick an area'}</b>
        </span>
        <a href={helpHref('gm', 'toolbar')} target="_blank" rel="noopener">
          The GM guide ↗
        </a>
        <button className="map-help-close" onClick={onClose}>
          Close ✕
        </button>
      </div>
      {open && cardsAt && (
        <div
          className={`map-help-cards ${cardsAt.kind} ${compact ? 'compact' : ''}`}
          onClick={(e) => e.stopPropagation()}
          style={{ left: cardsAt.left, top: cardsAt.top, width: cardsAt.width, height: cardsAt.height }}
        >
          {cardsAt.kind === 'grid' ? (
            <>
              <div ref={gridRef} className="map-help-grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
                {controls.map((c, i) => (
                  <div key={c.key} className="map-help-card">
                    <CardBody n={i + 1} card={c} />
                  </div>
                ))}
                {squeeze >= 2 && partCards}
              </div>
              {squeeze < 2 && <div className="map-help-row">{partCards}</div>}
            </>
          ) : (
            <div className="map-help-list">{partCards}</div>
          )}
        </div>
      )}
    </div>
  );
}
