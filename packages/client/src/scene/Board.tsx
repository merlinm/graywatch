/*
 * The map: terrain on a canvas, a 5 ft grid, tokens in SVG, zoom and pan.
 * What a left click does depends on the tool (inspect, ping, ruler, pan) or
 * on the action chosen on the sheet; the parent decides, the board reports.
 * The wheel zooms and the middle button pans whatever the tool.
 */

import type { Board as RulesBoard, Cell, Creature, GridMap } from '@graywatch/engine';
import { useEffect, useRef, useState } from 'react';
import type { Mark } from '../socket';

/** Screen pixels per foot at zoom 1. */
export const PX = 10;

export type Tool = 'inspect' | 'ping' | 'ruler' | 'pan';

const COLORS: Record<string, string> = {
  '.': '#d9d2c3',
  '#': '#3b3a40',
  ',': '#b9a77e',
  '~': '#7fa6c4',
  '+': '#7a5230',
  '/': '#c49a6c',
  o: '#6d6a63',
  '^': '#c46a5a',
};
const SIDE_COLORS = { party: '#2f6fd6', foe: '#c23b3b', neutral: '#8a8a8a' };

/** Players see a monster's health as a band, not a number. */
export function hpBand(c: Creature): { label: string; frac: number } {
  if (c.hp <= 0) return { label: 'down', frac: 0 };
  if (c.hp >= c.maxHp) return { label: 'unhurt', frac: 1 };
  return c.hp * 2 > c.maxHp ? { label: 'hurt', frac: 0.75 } : { label: 'bloodied', frac: 0.35 };
}

export interface BoardProps {
  map: GridMap;
  board: RulesBoard;
  tool: Tool;
  /** An action is waiting for a target: clicks go to it, dragging is off. */
  aiming: boolean;
  selectedId: string | null;
  activeId: string | null;
  inspectId: string | null;
  targets: string[];
  path: Cell[] | null;
  area: Set<number> | null;
  marks: (Mark & { color: string })[];
  exactHp(c: Creature): boolean;
  canDrag(id: string): boolean;
  planPath(id: string, to: Cell): Cell[] | null;
  onHover(p: Cell | null): void;
  onPoint(p: Cell): void;
  onToken(id: string): void;
  onDrop(id: string, path: Cell[]): void;
  onMark(p: Cell): void;
}

type Gesture =
  | { kind: 'pan'; x: number; y: number; ox: number; oy: number }
  | { kind: 'ruler' }
  | { kind: 'press'; id: string | null; x: number; y: number; dragging: boolean; path: Cell[] | null; to: Cell | null };

export function Board(props: BoardProps) {
  const { map, board } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [ruler, setRuler] = useState<{ from: Cell; to: Cell } | null>(null);
  const [drag, setDrag] = useState<{ id: string; to: Cell; path: Cell[] | null } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < map.width; x++) {
        ctx.fillStyle = COLORS[map.terrain[y * map.width + x]!] ?? '#f0f';
        ctx.fillRect(x * PX, y * PX, PX, PX);
      }
    ctx.strokeStyle = 'rgba(0,0,0,0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= map.width; x += 5) (ctx.moveTo(x * PX + 0.5, 0), ctx.lineTo(x * PX + 0.5, map.height * PX));
    for (let y = 0; y <= map.height; y += 5) (ctx.moveTo(0, y * PX + 0.5), ctx.lineTo(map.width * PX, y * PX + 0.5));
    ctx.stroke();
  }, [map]);

  /* Fit the map to the viewport once; again on "fit". */
  const fit = () => {
    const v = viewport.current;
    if (!v) return;
    const z = Math.min(2.5, Math.max(0.3, Math.min((v.clientWidth - 40) / (map.width * PX), (v.clientHeight - 80) / (map.height * PX))));
    setZoom(z);
    setOffset({ x: (v.clientWidth - map.width * PX * z) / 2, y: Math.max(56, (v.clientHeight - map.height * PX * z) / 2) });
  };
  useEffect(() => {
    if (!fitted.current) {
      fit();
      fitted.current = true;
    }
  });

  /* Wheel zoom around the cursor (a non-passive listener, so the page does not scroll). */
  useEffect(() => {
    const v = viewport.current;
    if (!v) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = v.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setZoom((z) => {
        const nz = Math.min(4, Math.max(0.25, z * Math.exp(-e.deltaY * 0.0015)));
        setOffset((o) => ({ x: mx - ((mx - o.x) * nz) / z, y: my - ((my - o.y) * nz) / z }));
        return nz;
      });
    };
    v.addEventListener('wheel', onWheel, { passive: false });
    return () => v.removeEventListener('wheel', onWheel);
  }, []);

  /* Escape clears the ruler. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRuler(null);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (props.tool !== 'ruler') setRuler(null);
  }, [props.tool]);

  /** The foot under the pointer. */
  const feet = (e: { clientX: number; clientY: number }): Cell => {
    const r = svg.current!.getBoundingClientRect();
    return {
      x: Math.min(map.width - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * map.width))),
      y: Math.min(map.height - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * map.height))),
    };
  };
  const tokenAt = (target: EventTarget | null) => ((target as Element | null)?.closest?.('[data-token]') as Element | null)?.getAttribute('data-token') ?? null;

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (e.button === 1 || (e.button === 0 && props.tool === 'pan' && !props.aiming)) {
      gesture.current = { kind: 'pan', x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
      return;
    }
    if (e.button !== 0) return;
    if (props.tool === 'ruler' && !props.aiming) {
      const p = feet(e);
      setRuler({ from: p, to: p });
      gesture.current = { kind: 'ruler' };
      return;
    }
    gesture.current = { kind: 'press', id: tokenAt(e.target), x: e.clientX, y: e.clientY, dragging: false, path: null, to: null };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    const p = feet(e);
    props.onHover(p);
    if (!g) return;
    if (g.kind === 'pan') setOffset({ x: g.ox + e.clientX - g.x, y: g.oy + e.clientY - g.y });
    else if (g.kind === 'ruler') setRuler((r) => r && { from: r.from, to: p });
    else if (g.id && !props.aiming && props.tool === 'inspect' && props.canDrag(g.id)) {
      if (!g.dragging && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      g.dragging = true;
      g.to = p;
      g.path = props.planPath(g.id, p);
      setDrag({ id: g.id, to: p, path: g.path });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g || g.kind !== 'press') return;
    if (g.dragging) {
      setDrag(null);
      if (g.id && g.path) props.onDrop(g.id, g.path);
      return;
    }
    if (props.tool === 'ping' && !props.aiming) props.onMark(feet(e));
    else if (g.id) props.onToken(g.id);
    else props.onPoint(feet(e));
  };

  const areaRects: Cell[] = [];
  if (props.area) for (const i of props.area) areaRects.push({ x: i % map.width, y: Math.floor(i / map.width) });
  const w = map.width * PX;
  const h = map.height * PX;
  const showPath = drag?.path ?? props.path;
  const pathFrom = drag ? board.creatures[drag.id]?.pos : props.selectedId ? board.creatures[props.selectedId]?.pos : null;
  const cursor = props.aiming ? 'crosshair' : props.tool === 'pan' ? 'grab' : props.tool === 'ruler' || props.tool === 'ping' ? 'crosshair' : 'default';
  const c = (v: number) => (v + 0.5) * PX;
  const dist = ruler ? Math.round(Math.hypot(ruler.to.x - ruler.from.x, ruler.to.y - ruler.from.y)) : 0;
  const now = Date.now();

  return (
    <div
      ref={viewport}
      className="viewport"
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => props.onHover(null)}
      onAuxClick={(e) => e.preventDefault()}
    >
      <div className="zoomer" style={{ width: w, height: h, transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}>
        <canvas ref={canvas} width={w} height={h} />
        <svg ref={svg} width={w} height={h} data-testid="board">
          {areaRects.map((r) => (
            <rect key={`${r.x},${r.y}`} x={r.x * PX} y={r.y * PX} width={PX} height={PX} fill="rgba(230,120,20,0.35)" />
          ))}
          {showPath && pathFrom && (
            <polyline
              points={[pathFrom, ...showPath].map((p) => `${c(p.x)},${c(p.y)}`).join(' ')}
              fill="none"
              stroke="#1b4fa8"
              strokeWidth={3}
              strokeDasharray="6 4"
            />
          )}
          {drag && !drag.path && <circle cx={c(drag.to.x)} cy={c(drag.to.y)} r={12} fill="none" stroke="#c23b3b" strokeWidth={3} />}
          {Object.values(board.creatures).map((cr) => {
            const r = (cr.sizeFt / 2) * PX - 2;
            const cx = c(cr.pos.x);
            const cy = c(cr.pos.y);
            const exact = props.exactHp(cr);
            const frac = exact ? Math.max(0, cr.hp / cr.maxHp) : hpBand(cr).frac;
            return (
              <g
                key={cr.id}
                data-token={cr.id}
                opacity={cr.hidden ? 0.45 : drag?.id === cr.id ? 0.6 : 1}
                style={{ cursor: props.aiming ? 'crosshair' : 'pointer' }}
              >
                {props.activeId === cr.id && <circle cx={cx} cy={cy} r={r + 5} fill="none" stroke="#e8b923" strokeWidth={3} />}
                {(props.selectedId === cr.id || props.inspectId === cr.id) && <circle cx={cx} cy={cy} r={r + 2} fill="none" stroke="#111" strokeWidth={2} />}
                <circle cx={cx} cy={cy} r={r} fill={cr.hp <= 0 ? '#555' : SIDE_COLORS[cr.side]} stroke="#fff" strokeWidth={1.5} />
                {props.targets.includes(cr.id) && <circle cx={cx} cy={cy} r={r / 2} fill="none" stroke="#fff" strokeWidth={2} />}
                <text x={cx} y={cy + 4} textAnchor="middle" fontSize={11} fill="#fff" fontWeight={700} pointerEvents="none">
                  {cr.name.slice(0, 2)}
                </text>
                <rect x={cx - r} y={cy + r + 2} width={2 * r} height={3} fill="#0006" />
                <rect x={cx - r} y={cy + r + 2} width={2 * r * frac} height={3} fill={frac > 0.5 ? '#3c3' : '#e8a923'} />
                <title>{`${cr.name}: ${exact ? `${cr.hp}/${cr.maxHp} HP, AC ${cr.ac}` : hpBand(cr).label}${cr.conditions.length ? `, ${cr.conditions.join(', ')}` : ''}${cr.hidden ? ' (hidden)' : ''}`}</title>
              </g>
            );
          })}
          {ruler && (
            <g pointerEvents="none">
              <line x1={c(ruler.from.x)} y1={c(ruler.from.y)} x2={c(ruler.to.x)} y2={c(ruler.to.y)} stroke="#111" strokeWidth={2.5} strokeDasharray="8 4" />
              <rect x={c(ruler.to.x) + 8} y={c(ruler.to.y) - 26} width={58} height={22} rx={4} fill="#111" />
              <text x={c(ruler.to.x) + 37} y={c(ruler.to.y) - 10} textAnchor="middle" fontSize={13} fontWeight={700} fill="#fff">
                {dist} ft
              </text>
            </g>
          )}
          {props.marks
            .filter((m) => now - m.at < 3000)
            .map((m) => (
              <g key={`${m.at}-${m.accountId}`} pointerEvents="none" className="mark">
                <circle cx={c(m.pos.x)} cy={c(m.pos.y)} r={6} fill={m.color} />
                <circle cx={c(m.pos.x)} cy={c(m.pos.y)} r={20} fill="none" stroke={m.color} strokeWidth={3} className="ripple" />
              </g>
            ))}
        </svg>
      </div>
      <div className="zoom-controls" onPointerDown={(e) => e.stopPropagation()}>
        <button aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(4, z * 1.25))}>
          +
        </button>
        <button aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))}>
          −
        </button>
        <button aria-label="Fit the map" onClick={fit}>
          Fit
        </button>
      </div>
    </div>
  );
}
