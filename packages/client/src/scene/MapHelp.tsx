/*
 * The GM's help over the map screen: the screen dims, each control and
 * panel is outlined, and a card says what it is and why you would reach
 * for it. The top bar's controls sit too close together for lines, so each
 * has a numbered badge and its card goes in a grid below; the bigger parts
 * of the screen get a line to their card. Whatever is not on screen just
 * now (the turn bar outside a fight) has no card. Click or Escape closes it.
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
];

/* The bigger parts of the screen, each with a line to its card. */
const PARTS: Card[] = [
  {
    key: 'encounters',
    title: 'Encounters and creatures',
    what: 'your prepared fights and every creature on the map.',
    why: "starting a fight is a click, and any creature's numbers change mid-fight without hunting for its token.",
  },
  {
    key: 'turn',
    title: 'The turn in hand',
    what: 'what the creature still has, and the button to end its turn.',
    why: "on a monster's turn it is yours to play, so the fight never stalls.",
  },
  { key: 'view', title: 'Your view', what: 'zoom, fit and turn the map.', why: 'match the map to how the table pictures it.' },
];

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PAD = 4;

/** Where a part of the screen is, outlined with a little room; null when it is not showing. */
function boxOf(key: string): Box | null {
  const el = document.querySelector(`[data-help="${key}"]`);
  const r = el?.getBoundingClientRect();
  if (!r || !r.width || !r.height) return null;
  return { x: r.left - PAD, y: r.top - PAD, w: r.width + 2 * PAD, h: r.height + 2 * PAD };
}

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

export function MapHelp({ onClose }: { onClose(): void }) {
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  const [boxes, setBoxes] = useState<Record<string, Box | null>>({});
  const [lines, setLines] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } }[]>([]);
  const partRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const gridRef = useRef<HTMLDivElement | null>(null);
  /* When the cards would not all fit: 1 smaller cards, 2 also over the left panel, 3 also more columns. */
  const [squeeze, setSqueeze] = useState(0);
  const compact = squeeze > 0;

  /* Measure the screen as it is, and again whenever the window changes size. */
  useLayoutEffect(() => {
    const measure = () => {
      setSize({ w: innerWidth, h: innerHeight });
      setSqueeze(0);
      setBoxes(Object.fromEntries([...CONTROLS, ...PARTS].map((c) => [c.key, boxOf(c.key)])));
    };
    measure();
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    /* Before the map screen's own keys (its Escape cancels what is being aimed). */
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [onClose]);

  const controls = CONTROLS.filter((c) => boxes[c.key]);
  const parts = PARTS.filter((c) => boxes[c.key]);

  /* The cards' room: right of the left panel and its tool rail, below the initiative bar, above the bottom row. */
  /* Clear of the view rail on the right, which stands halfway down the screen. */
  const right = (boxes.view ? boxes.view.x : size.w) - 14;
  /* Too narrow beside the left panel (both panels open, a small window): the cards lie over it, dimmed as it is. */
  const besidePanel = (boxes.encounters ? boxes.encounters.x + boxes.encounters.w : 0) + 66;
  const left = squeeze < 2 && right - besidePanel >= 640 ? besidePanel : 14;
  /* Below the controls' number badges; when room is short, over the turn order (dimmed) too. */
  const badges = Math.max(0, ...controls.map((c) => boxes[c.key]!.y + boxes[c.key]!.h + 24));
  const top = squeeze > 2 ? badges : Math.max(128, badges);
  /* Only the parts along the map's foot end the cards' room; the rail and the left panel stand beside it. */
  const bottomTargets = parts.filter((p) => p.key !== 'encounters' && p.key !== 'view' && boxes[p.key]!.y > size.h / 2).map((p) => boxes[p.key]!.y);
  /* With the parts' cards among the rest, the cards may lie over the map's foot too, down to the help bar. */
  const bottom = squeeze >= 2 ? size.h - 56 : Math.min(bottomTargets.length ? Math.min(...bottomTargets) - 14 : size.h, size.h - 56);
  const cols = Math.max(1, Math.min(squeeze > 2 ? 6 : 4, Math.floor((right - left + 10) / (squeeze > 2 ? 190 : 240))));

  /* Lines from each part's card to the part, once the cards are laid out. */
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
    setLines(out);
    const g = gridRef.current;
    if (g && squeeze < 3 && g.scrollHeight > g.clientHeight + 1) setSqueeze(squeeze + 1);
  }, [boxes, size, squeeze]);

  /* The parts' cards: in a row of their own above the map's foot, or with the rest when room is short. */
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
  const shown = [...controls, ...parts].map((c) => boxes[c.key]!);
  return (
    <div className="map-help" role="dialog" aria-label="Help: the map screen" onClick={onClose}>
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
      <div className="map-help-head">
        Help · <b>The map screen</b>
        <a href={helpHref('gm', 'toolbar')} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>
          The GM guide ↗
        </a>
        <span className="map-help-close">Click anywhere to close ✕</span>
      </div>
      <div className={compact ? 'map-help-cards compact' : 'map-help-cards'} style={{ left, top, width: right - left, height: bottom - top }}>
        <div ref={gridRef} className="map-help-grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {controls.map((c, i) => (
            <div key={c.key} className="map-help-card">
              <CardBody n={i + 1} card={c} />
            </div>
          ))}
          {squeeze >= 2 && partCards}
        </div>
        {squeeze < 2 && <div className="map-help-row">{partCards}</div>}
      </div>
    </div>
  );
}
