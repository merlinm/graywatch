/* The map: terrain on a canvas, a 5 ft grid, and tokens drawn in SVG over it. */

import type { Board as RulesBoard, Cell, GridMap } from '@graywatch/engine';
import { useEffect, useRef } from 'react';

/** Screen pixels per foot. */
export const PX = 10;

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

export interface BoardProps {
  map: GridMap;
  board: RulesBoard;
  selectedId: string | null;
  activeId: string | null;
  targets: string[];
  path: Cell[] | null;
  area: Set<number> | null;
  onPoint(p: Cell): void;
  onHover(p: Cell | null): void;
  onToken(id: string): void;
}

export function Board(props: BoardProps) {
  const { map, board } = props;
  const canvas = useRef<HTMLCanvasElement>(null);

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

  const point = (e: React.MouseEvent): Cell => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    return {
      x: Math.min(map.width - 1, Math.max(0, Math.floor((e.clientX - r.left) / PX))),
      y: Math.min(map.height - 1, Math.max(0, Math.floor((e.clientY - r.top) / PX))),
    };
  };

  const areaRects: Cell[] = [];
  if (props.area) for (const i of props.area) areaRects.push({ x: i % map.width, y: Math.floor(i / map.width) });

  const w = map.width * PX;
  const h = map.height * PX;
  return (
    <div className="board" style={{ width: w, height: h }}>
      <canvas ref={canvas} width={w} height={h} />
      <svg
        width={w}
        height={h}
        data-testid="board"
        onClick={(e) => props.onPoint(point(e))}
        onMouseMove={(e) => props.onHover(point(e))}
        onMouseLeave={() => props.onHover(null)}
      >
        {areaRects.map((c) => (
          <rect key={`${c.x},${c.y}`} x={c.x * PX} y={c.y * PX} width={PX} height={PX} fill="rgba(230,120,20,0.35)" />
        ))}
        {props.path && props.selectedId && board.creatures[props.selectedId] && (
          <polyline
            points={[board.creatures[props.selectedId]!.pos, ...props.path].map((c) => `${(c.x + 0.5) * PX},${(c.y + 0.5) * PX}`).join(' ')}
            fill="none"
            stroke="#1b4fa8"
            strokeWidth={3}
            strokeDasharray="6 4"
          />
        )}
        {Object.values(board.creatures).map((c) => {
          const r = (c.sizeFt / 2) * PX - 2;
          const cx = (c.pos.x + 0.5) * PX;
          const cy = (c.pos.y + 0.5) * PX;
          const down = c.hp <= 0;
          return (
            <g
              key={c.id}
              data-token={c.id}
              opacity={c.hidden ? 0.45 : 1}
              onClick={(e) => {
                e.stopPropagation();
                props.onToken(c.id);
              }}
              style={{ cursor: 'pointer' }}
            >
              {props.activeId === c.id && <circle cx={cx} cy={cy} r={r + 5} fill="none" stroke="#e8b923" strokeWidth={3} />}
              {props.selectedId === c.id && <circle cx={cx} cy={cy} r={r + 2} fill="none" stroke="#111" strokeWidth={2} />}
              <circle cx={cx} cy={cy} r={r} fill={down ? '#555' : SIDE_COLORS[c.side]} stroke="#fff" strokeWidth={1.5} />
              {props.targets.includes(c.id) && <circle cx={cx} cy={cy} r={r / 2} fill="none" stroke="#fff" strokeWidth={2} />}
              <text x={cx} y={cy + 4} textAnchor="middle" fontSize={11} fill="#fff" fontWeight={700} pointerEvents="none">
                {c.name.slice(0, 2)}
              </text>
              <rect x={cx - r} y={cy + r + 2} width={2 * r} height={3} fill="#0006" />
              <rect x={cx - r} y={cy + r + 2} width={Math.max(0, (2 * r * c.hp) / c.maxHp)} height={3} fill="#3c3" />
              <title>{`${c.name}: ${c.hp}/${c.maxHp} HP, AC ${c.ac}${c.conditions.length ? `, ${c.conditions.join(', ')}` : ''}${c.hidden ? ' (hidden)' : ''}`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
