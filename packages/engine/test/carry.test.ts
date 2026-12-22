import { describe, expect, it } from 'vitest';
import { checkCarry, monster, monsterInit, onPiece, planCarry, RuleError, shapeFromSolid, type MapImage } from '../src';
import { GM, player, Table } from './helpers';

const goblin = (id: string) => monsterInit(monster('goblin')!, { id });

/* A room with a wall in its middle, open above and (narrowly) below it. */
const WALLED = ['############', '#..........#', '#..........#', '#....#.....#', '#....#.....#', '#....#.....#', '#..........#', '############'];
/* Two rooms joined by a gap 5 ft wide. */
const GAP = ['############', '#....#.....#', '#....#.....#', '#..........#', '#....#.....#', '#....#.....#', '############'];

const boat = (t: Table, x: number, y: number, w: number, h: number, more: Partial<MapImage> = {}) => {
  t.do({ type: 'image.add', art: 'builtin/props/rowboat.svg', x, y, w, h, ...more });
  return t.w.scene.images!.at(-1)!;
};
const refusal = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    if (e instanceof RuleError) return e.code;
    throw e;
  }
  return null;
};

describe('carried pieces', () => {
  it('know their shape: drawn cells and what they wall in', () => {
    /* A ring, hollow inside: all of it. */
    const ring = shapeFromSolid(4, 4, [1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1]);
    expect(ring).toBe('4x4:ffff');
    /* Only the top left drawn: the rest is not the piece. */
    const corner = shapeFromSolid(2, 2, [1, 0, 0, 0]);
    const m = { x: 10, y: 10, w: 4, h: 4, shape: corner };
    expect([onPiece(m, 9, 9), onPiece(m, 11, 11), onPiece({ ...m, rot: 180 }, 11, 11)]).toEqual([true, false, true]);
  });

  it('go round what is in the way, facing the way they go, with their riders', () => {
    const t = new Table({ rows: WALLED });
    t.hero('ana', 3, 4);
    const piece = boat(t, 17.5, 25, 5, 10);
    /* Straight east, the wall is in the way. */
    expect(refusal(() => checkCarry(t.board, t.w.scene.images!, piece.id, [{ x: 42.5, y: 25 }]))).toBe('blocked');
    const plan = planCarry(t.board, t.w.scene.images!, piece.id, { x: 42.5, y: 25 })!;
    expect(plan.path.length).toBeGreaterThan(1);
    const was = t.c('ana').pos;
    const at = t.log.length;
    t.do({ type: 'piece.carry', id: piece.id, path: plan.path });
    const carried = t.log[at]!.event;
    expect(carried).toMatchObject({ type: 'piece.carried', id: piece.id, from: { x: 17.5, y: 25, rot: 0 }, creatures: [{ id: 'ana', from: was }] });
    const moved = t.w.scene.images!.find((m) => m.id === piece.id)!;
    expect([moved.x, moved.y]).toEqual([42.5, 25]);
    const last = (carried as { path: { rot: number }[] }).path.at(-1)!;
    expect(moved.rot ?? 0).toBe(last.rot);
    /* Ana rides it there. */
    const ana = t.c('ana').pos;
    expect(onPiece(moved, ana.x + 0.5, ana.y + 0.5)).toBe(true);
  });

  it('pass a gap only if they fit through it', () => {
    const t = new Table({ rows: GAP });
    const narrow = boat(t, 12.5, 17.5, 5, 10);
    expect(planCarry(t.board, t.w.scene.images!, narrow.id, { x: 42.5, y: 17.5 })).not.toBeNull();
    const raft = boat(t, 12.5, 10, 10, 10);
    expect(planCarry(t.board, t.w.scene.images!, raft.id, { x: 42.5, y: 10 })).toBeNull();
  });

  it('get out of where they were put down over a wall', () => {
    const t = new Table({ rows: WALLED });
    const stuck = boat(t, 27.5, 22.5, 5, 5);
    expect(planCarry(t.board, t.w.scene.images!, stuck.id, { x: 17.5, y: 15 })).not.toBeNull();
  });

  it("pass their riders' friends, not others, and not over a ledge", () => {
    const t = new Table();
    t.hero('ana', 1, 2);
    /* Facing east already: a square turning by a wall would catch on it. */
    const piece = boat(t, 7.5, 12.5, 5, 5, { rot: 90 });
    t.hero('bo', 4, 2);
    const east = [{ x: 37.5, y: 12.5 }];
    expect(refusal(() => checkCarry(t.board, t.w.scene.images!, piece.id, east))).toBeNull();
    /* Not to end on him. */
    expect(refusal(() => checkCarry(t.board, t.w.scene.images!, piece.id, [{ x: 22.5, y: 12.5 }]))).toBe('blocked');
    t.monster(goblin('g'), 6, 2);
    expect(refusal(() => checkCarry(t.board, t.w.scene.images!, piece.id, east))).toBe('blocked');
    const u = new Table();
    const raft = boat(u, 7.5, 7.5, 5, 5, { rot: 90 });
    u.do({ type: 'scene.height', from: { x: 25, y: 0 }, to: { x: 34, y: 29 }, level: 'high' });
    expect(refusal(() => checkCarry(u.board, u.w.scene.images!, raft.id, [{ x: 42.5, y: 7.5 }]))).toBe('blocked');
  });

  it('are for the GM, outside combat', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    const piece = boat(t, 7.5, 7.5, 5, 5, { rot: 90 });
    expect(refusal(() => checkCarry(t.board, t.w.scene.images!, piece.id, [{ x: 7.5, y: 17.5 }]))).toBe('blocked');
    expect(t.refuse({ type: 'piece.carry', id: piece.id, path: [{ x: 17.5, y: 7.5 }] }, player('ana'))).toBe('forbidden');
    t.do({ type: 'piece.carry', id: piece.id, path: [{ x: 17.5, y: 7.5 }] }, [], GM);
    t.monster(goblin('g'), 7, 4);
    t.do({ type: 'combat.start' }, [15, 1000, 10, 999]);
    expect(t.refuse({ type: 'piece.carry', id: piece.id, path: [{ x: 27.5, y: 7.5 }] })).toBe('wrong_mode');
    /* Shapes the GM's client works out. */
    t.do({ type: 'pieces.shape', shapes: { [piece.id]: '2x2:8' } });
    expect(t.w.scene.images![0]!.shape).toBe('2x2:8');
    expect(t.refuse({ type: 'pieces.shape', shapes: { [piece.id]: 'nonsense' } })).toBe('invalid');
  });
});
