import { describe, expect, it } from 'vitest';
import {
  applyCharacter,
  attackContext,
  decideScene,
  monster,
  monsterInit,
  replayScene,
  scriptedRng,
  type Attack,
  type SceneIntent,
  type SceneLogEvent,
  type World,
  weapon,
  weaponAttack,
} from '../src';
import { ev, GM, player, sq, Table, type HeroOptions } from './helpers';

const goblin = (id: string, hp?: number) => monsterInit(monster('goblin')!, { id, ...(hp ? { hp } : {}) });

/** ana (party, Alice's) at 2,1 next to goblin g at 3,1; ana goes first. */
function duel(o: { hp?: number; ana?: HeroOptions; settings?: ConstructorParameters<typeof Table>[0] } = {}) {
  const t = new Table(o.settings);
  t.hero('ana', 2, 1, o.ana);
  t.monster(goblin('g', o.hp), 3, 1);
  t.start([15, 10]);
  return t;
}

const ana = player('ana');

describe('the scene: everything on the map just is', () => {
  it('places characters by reference, never copying their vitals', () => {
    const t = new Table();
    const placed = t.hero('ana', 2, 1);
    expect(placed.map((r) => [r.stream, r.event.type])).toEqual([
      ['scene', 'token.placed'],
      ['character', 'character.placed'],
    ]);
    expect(t.w.scene.tokens.ana).toEqual({ id: 'ana', kind: 'character', pos: sq(2, 1), side: 'party', hidden: false, art: null });
    expect(t.w.scene.monsters.ana).toBeUndefined();
    expect(t.w.characters.ana!.sceneId).toBe('sc-1');
    expect(t.c('ana')).toMatchObject({ hp: 20, ac: 16, controller: 'u-ana', inCombat: false });
  });

  it('checks the campaign and that a character stands on one scene at a time', () => {
    const t = new Table({ campaignId: 'camp-1' });
    expect(() => t.hero('ana', 2, 1, { campaign: { id: 'camp-1', status: 'pending' } })).toThrow(/forbidden/);
    expect(() => t.hero('bo', 2, 1, { campaign: { id: 'camp-1', status: 'approved' }, sceneId: 'elsewhere' })).toThrow(/another scene/);
    t.hero('cy', 2, 1, { campaign: { id: 'camp-1', status: 'approved' } });
    expect(t.refuse({ type: 'token.place', characterId: 'cy', pos: sq(5, 1) })).toBe('invalid');
    expect(t.refuse({ type: 'token.place', monster: goblin('g'), pos: sq(2, 1) })).toBe('occupied');
    expect(t.refuse({ type: 'token.place', monster: goblin('g'), pos: sq(5, 1) }, ana)).toBe('forbidden');
  });

  it('removing a character from the scene tells the character', () => {
    const t = new Table();
    t.hero('ana', 2, 1);
    const r = t.do({ type: 'token.remove', tokenId: 'ana' });
    expect(r.map((x) => [x.stream, x.event.type])).toEqual([
      ['scene', 'token.removed'],
      ['character', 'character.left'],
    ]);
    expect(t.w.characters.ana!.sceneId).toBeNull();
  });
});

describe('free movement (outside combat)', () => {
  it("marks the GM's moves of a player's token, so they show as a jump", () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.monster(goblin('g'), 6, 1);
    const moved = (r: { event: { type: string } }[]) => r.find((x) => x.event.type === 'moved')!.event as { gm?: true };
    const a = t.c('ana').pos;
    const g = t.c('g').pos;
    expect(moved(t.do({ type: 'move', creatureId: 'ana', path: [{ x: a.x, y: a.y + 5 }] }, [], ana)).gm).toBeUndefined();
    expect(moved(t.do({ type: 'move', creatureId: 'ana', path: [{ x: a.x, y: a.y }] })).gm).toBe(true);
    expect(moved(t.do({ type: 'move', creatureId: 'g', path: [{ x: g.x, y: g.y + 5 }] })).gm).toBeUndefined();
  });

  it('lets friends overlap freely, even on one spot; foes by a foot at most', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.hero('bo', 1, 4);
    t.monster(goblin('g'), 6, 1);
    const at = (x: number, y: number) => ({ x, y });
    const { x: bx, y: by } = t.c('bo').pos;
    /* Friends overlap as much as they like, right onto each other's spot. */
    t.do({ type: 'move', creatureId: 'ana', path: [at(bx + 3, by)] }, [], ana);
    expect(t.c('ana').pos).toEqual(at(bx + 3, by));
    t.do({ type: 'move', creatureId: 'ana', path: [at(bx, by)] }, [], ana);
    expect(t.c('ana').pos).toEqual(at(bx, by));
    /* A goblin's base may be overlapped by a hero's by a foot (4 ft apart), no more (3 ft apart). */
    const g = t.c('g').pos;
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [at(40, by), at(g.x + 3, g.y)] }, ana)).toBe('blocked');
    t.do({ type: 'move', creatureId: 'ana', path: [at(40, by), at(g.x + 4, g.y)] }, [], ana);
    expect(t.c('ana').pos).toEqual(at(g.x + 4, g.y));
    t.do({ type: 'move', creatureId: 'ana', path: [at(g.x + 5, g.y)] }, [], ana);
    /* Placing follows the same rule, by the side the new token takes. */
    t.do({ type: 'token.place', monster: goblin('g2'), pos: at(g.x - 3, g.y) });
    t.do({ type: 'token.place', monster: goblin('g3'), pos: at(g.x, g.y) });
    expect(t.refuse({ type: 'token.place', monster: goblin('g4'), pos: at(g.x + 7, g.y + 2) })).toBe('occupied');
    t.do({ type: 'token.place', monster: goblin('g5'), pos: at(g.x + 9, g.y) });
  });

  it('players move their own tokens with no speed limit; walls and creatures still block', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.hero('bo', 1, 4);
    const far = [2, 3, 4, 5, 6, 7, 8].map((x) => sq(x, 1));
    t.do({ type: 'move', creatureId: 'ana', path: far }, [], ana);
    expect(t.c('ana').pos).toEqual(sq(8, 1));
    expect(t.refuse({ type: 'move', creatureId: 'bo', path: [sq(2, 4)] }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(9, 1)] }, ana)).toBe('blocked');
  });

  it('a group moves together: one that cannot stays put, the rest go; none at all is refused; not in combat', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.hero('bo', 1, 4);
    const before = t.log.length;
    /* The GM moves both, in one intent. */
    t.do({
      type: 'moves',
      moves: [
        { creatureId: 'ana', path: [sq(3, 1)] },
        { creatureId: 'bo', path: [sq(3, 4)] },
      ],
    });
    expect([t.c('ana').pos, t.c('bo').pos]).toEqual([sq(3, 1), sq(3, 4)]);
    expect(t.log.slice(before).filter((r) => r.event.type === 'moved')).toHaveLength(2);
    /* Ana's player: bo is not theirs, so he stays; ana goes. */
    t.do(
      {
        type: 'moves',
        moves: [
          { creatureId: 'ana', path: [sq(4, 1)] },
          { creatureId: 'bo', path: [sq(4, 4)] },
        ],
      },
      [],
      ana,
    );
    expect([t.c('ana').pos, t.c('bo').pos]).toEqual([sq(4, 1), sq(3, 4)]);
    /* Into a wall: that one stays, the other goes. */
    t.do({
      type: 'moves',
      moves: [
        { creatureId: 'ana', path: [sq(9, 1)] },
        { creatureId: 'bo', path: [sq(4, 4)] },
      ],
    });
    expect([t.c('ana').pos, t.c('bo').pos]).toEqual([sq(4, 1), sq(4, 4)]);
    expect(t.refuse({ type: 'moves', moves: [{ creatureId: 'ana', path: [sq(9, 1)] }] }, ana)).toBe('blocked');
    expect(t.refuse({ type: 'moves', moves: [] }, ana)).toBe('invalid');
    const twice: SceneIntent = {
      type: 'moves',
      moves: [
        { creatureId: 'ana', path: [sq(5, 1)] },
        { creatureId: 'ana', path: [sq(6, 1)] },
      ],
    };
    expect(t.refuse(twice, ana)).toBe('invalid');
    /* The GM sets them down where they go, pictures along, all in one intent. */
    t.do({ type: 'image.add', art: 'builtin/props/crate.svg', x: 30, y: 10, w: 4, h: 4 });
    const placed = t.log.length;
    t.do({
      type: 'moves',
      place: true,
      moves: [
        { creatureId: 'ana', path: [sq(4, 1), sq(5, 2)] },
        { creatureId: 'bo', path: [sq(5, 4)] },
      ],
      images: { ids: ['im1'], dx: 5, dy: 0 },
    });
    expect([t.c('ana').pos, t.c('bo').pos, t.w.scene.images![0]!.x]).toEqual([sq(5, 2), sq(5, 4), 35]);
    expect(t.log.slice(placed).filter((r) => r.event.type === 'moved')).toHaveLength(0);
    expect(t.refuse({ type: 'moves', place: true, moves: [{ creatureId: 'ana', path: [sq(6, 2)] }] }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'moves', moves: [], images: { ids: ['im1'], dx: 1, dy: 0 } }, ana)).toBe('forbidden');
    t.do({ type: 'moves', moves: [], images: { ids: ['im1'], cx: 30, cy: 10, deg: 180 } });
    expect(t.w.scene.images![0]!.x).toBe(25);
    /* A piece carried: turned and shifted at once, its rider put down; the table told how they stood first. */
    const was = t.c('bo').pos;
    const carried = t.log.length;
    t.do({
      type: 'moves',
      place: true,
      carry: 'im1',
      moves: [{ creatureId: 'bo', path: [was, { x: was.x + 5, y: was.y }] }],
      images: { ids: ['im1'], cx: 25, cy: 10, deg: 90, dx: 5, dy: 0 },
    });
    const evs = t.log.slice(carried).map((r) => r.event);
    expect(evs[0]).toMatchObject({
      type: 'piece.carried',
      id: 'im1',
      from: { x: 25, y: 10, rot: 180 },
      to: { x: 30, y: 10, rot: 270 },
      creatures: [{ id: 'bo', from: was }],
    });
    expect([t.w.scene.images![0]!.x, t.w.scene.images![0]!.rot, t.c('bo').pos]).toEqual([30, 270, { x: was.x + 5, y: was.y }]);
    expect(t.refuse({ type: 'moves', carry: 'im1', moves: [], images: { ids: ['im1'], dx: 1, dy: 0 } }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'moves', carry: 'im1', moves: [], images: { ids: [], dx: 1, dy: 0 } })).toBe('invalid');
    /* The GM's drag: the same move, put there for the table rather than walked; a player's cannot be. */
    const dragged = t.log.length;
    t.do({ type: 'move', creatureId: 'ana', path: [sq(6, 2)], instant: true });
    expect(t.log.slice(dragged).find((r) => r.event.type === 'moved')?.event).toMatchObject({ instant: true });
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(7, 2)], instant: true }, ana)).toBe('forbidden');
    t.monster(goblin('g'), 7, 4);
    t.do({ type: 'combat.start' }, [15, 1000, 10, 999, 5, 998]);
    expect(t.refuse({ type: 'moves', moves: [{ creatureId: 'ana', path: [sq(5, 1)] }] }, ana)).toBe('wrong_mode');
  });

  it('the GM lock stops players, not the GM', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.do({ type: 'scene.lock', locked: true });
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(2, 1)] }, ana)).toBe('locked');
    t.do({ type: 'move', creatureId: 'ana', path: [sq(2, 1)] }, [], GM);
    expect(t.refuse({ type: 'scene.lock', locked: false }, ana)).toBe('forbidden');
  });

  it('locking stops players caught mid-walk where the GM saw them, on open floor only', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.hero('bo', 1, 4);
    t.monster(goblin('g'), 7, 4);
    t.do({ type: 'move', creatureId: 'ana', path: [sq(6, 1)] }, [], ana);
    const r = t.do({
      type: 'scene.lock',
      locked: true,
      stops: [
        { creatureId: 'ana', pos: sq(3, 1) },
        /* A wall: left where its move ended. */
        { creatureId: 'bo', pos: { x: 0, y: 0 } },
        /* Not a player's: the GM's own tokens are the GM's to stop. */
        { creatureId: 'g', pos: sq(6, 4) },
      ],
    });
    expect(r.map((x) => x.event).find((e) => e.type === 'scene.locked')).toMatchObject({ locked: true, stops: [{ creatureId: 'ana', pos: sq(3, 1) }] });
    expect(t.c('ana').pos).toEqual(sq(3, 1));
    expect(t.c('bo').pos).toEqual(sq(1, 4));
    expect(t.c('g').pos).toEqual(sq(7, 4));
    expect(t.refuse({ type: 'scene.lock', locked: false, stops: [] })).toBe('invalid');
  });

  it('the GM lock stops players in a fight too, on their own turn', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.monster(goblin('g'), 7, 4);
    t.do({ type: 'combat.start' }, [20, 1000, 1, 999]);
    t.do({ type: 'scene.lock', locked: true });
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(2, 1)] }, ana)).toBe('locked');
    t.do({ type: 'scene.lock', locked: false });
    t.do({ type: 'move', creatureId: 'ana', path: [sq(2, 1)] }, [], ana);
  });

  it('attacks need combat, and only the GM starts it', () => {
    const t = new Table();
    t.hero('ana', 2, 1);
    t.monster(goblin('g'), 3, 1);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, ana)).toBe('wrong_mode');
    expect(t.refuse({ type: 'combat.start' }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'turn.end', creatureId: 'ana' }, ana)).toBe('wrong_mode');
  });
});

describe('combat is a mode of the scene', () => {
  it('orders initiative and enforces turns and control', () => {
    const t = duel();
    expect(t.w.scene.mode).toBe('combat');
    expect(t.w.scene.combat!.order).toEqual(['ana', 'g']);
    expect(t.current).toBe('ana');
    expect(t.c('ana').initiative).toBe(16);
    expect(t.refuse({ type: 'move', creatureId: 'g', path: [sq(4, 1)] })).toBe('not_your_turn');
    expect(t.refuse({ type: 'turn.end', creatureId: 'ana' }, player('bo'))).toBe('forbidden');
    expect(t.refuse({ type: 'token.remove', tokenId: 'g' }, ana)).toBe('forbidden');
  });

  it('kills a monster and skips it in the turn order', () => {
    const t = duel();
    const events = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [12, 6], ana);
    expect(t.types(events)).toEqual(['attack.rolled', 'damage.dealt', 'creature.downed', 'death.outcome']);
    expect(ev(events, 'attack.rolled')).toMatchObject({ total: 17, targetAc: 15, outcome: 'hit', reaction: false });
    expect(ev(events, 'damage.dealt')).toMatchObject({ total: 9, hpBefore: 7, hpAfter: 0 });
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, ana)).toBe('no_attacks_left');
    const next = t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    expect(next.map((r) => r.event)).toEqual([
      { type: 'time.advanced', seconds: 6, clock: 6, reason: 'round' },
      { type: 'turn.started', creatureId: 'ana', round: 2, turnIndex: 0 },
    ]);
  });

  it('a creature arriving mid-fight rolls initiative and slots in without changing whose turn it is', () => {
    const t = duel();
    t.do({ type: 'turn.end', creatureId: 'ana' });
    expect(t.current).toBe('g');
    t.monster(goblin('g2'), 6, 1, {}, [19, 500]);
    expect(t.w.scene.combat!.order).toEqual(['g2', 'ana', 'g']);
    expect(t.current).toBe('g');
    t.monster(goblin('g3'), 6, 4, { joinCombat: false });
    expect(t.c('g3').inCombat).toBe(false);
    t.do({ type: 'combat.join', creatureId: 'g3' }, [1, 7]);
    expect(t.w.scene.combat!.order).toEqual(['g2', 'ana', 'g', 'g3']);
  });

  it('removing the current creature starts the next turn', () => {
    const t = duel();
    const events = t.do({ type: 'token.remove', tokenId: 'ana' });
    expect(t.types(events)).toEqual(['token.removed', 'character.left', 'turn.started']);
    expect(t.current).toBe('g');
  });

  it('ending combat keeps positions and the characters as they are', () => {
    const t = duel();
    t.do({ type: 'turn.end', creatureId: 'ana' });
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 3]);
    t.do({ type: 'combat.end' });
    expect(t.w.scene).toMatchObject({ mode: 'free', combat: null });
    expect(t.c('ana')).toMatchObject({ hp: 15, pos: sq(2, 1), inCombat: false });
    expect(t.w.characters.ana!.live!.hp).toBe(15);
    t.start([3, 18]);
    expect(t.c('ana').hp).toBe(15);
    expect(t.current).toBe('g');
  });

  it('surprised creatures lose their first turn and cannot react until it passes', () => {
    const t = new Table();
    t.hero('ana', 2, 1);
    t.monster(goblin('g'), 3, 1);
    t.start([15, 10], ['g']);
    expect(t.c('g').surprised).toBe(true);
    const moved = t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana);
    expect(t.types(moved)).toEqual(['moved']);
    const next = t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    expect(next.map((r) => r.event)).toEqual([
      { type: 'turn.started', creatureId: 'g', round: 1, turnIndex: 1 },
      { type: 'surprise.ended', creatureId: 'g' },
      { type: 'time.advanced', seconds: 6, clock: 6, reason: 'round' },
      { type: 'turn.started', creatureId: 'ana', round: 2, turnIndex: 0 },
    ]);
    expect(t.c('g').surprised).toBe(false);
  });
});

describe('characters own their vitals', () => {
  it('damage to a character is written to the character, not the scene', () => {
    const t = duel();
    t.do({ type: 'turn.end', creatureId: 'ana' });
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 3]);
    expect(hit.filter((r) => r.event.type !== 'action.checkpoint').map((r) => [r.stream, r.event.type])).toEqual([
      ['scene', 'attack.rolled'],
      ['character', 'damage.dealt'],
    ]);
    expect(t.w.characters.ana!.live!.hp).toBe(15);
    expect(JSON.stringify(t.w.scene.tokens.ana)).not.toMatch(/hp/);
  });
});

describe('attacks', () => {
  it('natural 1 misses and natural 20 doubles damage dice', () => {
    const t = duel({ hp: 30 });
    expect(ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [1]), 'attack.rolled').outcome).toBe('miss');
    t.do({ type: 'turn.end', creatureId: 'ana' });
    t.do({ type: 'turn.end', creatureId: 'g' });
    const crit = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [20, 3, 4]);
    expect(ev(crit, 'damage.dealt')).toMatchObject({ crit: true, total: 10, hpAfter: 20 });
  });

  it('gives advantage against a prone target within 5 ft', () => {
    const t = duel({ hp: 30 });
    t.do({ type: 'gm.set', targetId: 'g', set: { conditions: ['prone'] } });
    const e = ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [3, 18, 2]), 'attack.rolled');
    expect(e.roll).toEqual({ mode: 'advantage', rolls: [3, 18], natural: 18 });
    expect(e.advantage).toEqual(['target prone, within 5 ft']);
  });

  it('gives disadvantage to ranged attacks with a hostile adjacent', () => {
    const t = duel();
    const ctx = attackContext(t.board, 'ana', 'g', 'shortbow');
    expect(ctx.mode).toBe('disadvantage');
    expect(ctx.disadvantage).toContain('hostile creature within 5 ft');
    expect(ctx.hitChance).toBeCloseTo(0.45 ** 2);
    const e = ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortbow' }, [18, 4]), 'attack.rolled');
    expect(e).toMatchObject({ outcome: 'miss', total: 7 });
  });

  it('checks reach and range', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.monster(goblin('g'), 5, 1);
    t.start([15, 10]);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' })).toBe('out_of_reach');
    expect(attackContext(t.board, 'ana', 'g', 'shortbow').mode).toBe('normal');
  });

  it('applies vulnerability and immunity per damage type', () => {
    const mace: Attack = {
      id: 'venom-mace',
      name: 'Venom mace',
      kind: 'melee',
      toHit: 5,
      damage: [
        { dice: '1d6', bonus: 3, type: 'bludgeoning' },
        { dice: '1d4', bonus: 0, type: 'poison' },
      ],
    };
    const t = new Table();
    t.hero('ana', 2, 1, { attacks: [mace] });
    t.monster(monsterInit(monster('skeleton')!, { id: 'sk' }), 3, 1);
    t.start([15, 10]);
    const d = ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'sk', attackId: 'venom-mace' }, [15, 4, 3]), 'damage.dealt');
    expect(d.parts.map((p) => [p.raw, p.applied, p.modifier])).toEqual([
      [7, 14, 'vulnerable'],
      [3, 0, 'immune'],
    ]);
    expect(d.hpAfter).toBe(0);
  });

  it('makes a bonus-action attack beside the Attack action (a bite)', () => {
    const sword: Attack = { id: 'sword', name: 'Sword', kind: 'melee', toHit: 5, damage: [{ dice: '1d8', bonus: 3, type: 'slashing' }] };
    const bite: Attack = { id: 'bite', name: 'Bite', kind: 'melee', toHit: 5, bonusAction: true, damage: [{ dice: '1d4', bonus: 3, type: 'piercing' }] };
    const t = new Table();
    t.hero('ana', 2, 1, { attacks: [sword, bite] });
    t.monster(goblin('g', 40), 3, 1);
    t.start([15, 10]);
    /* The bite first: the action is still there for the sword. */
    expect(ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'bite' }, [15, 2]), 'attack.rolled')).toMatchObject({ bonus: true });
    expect(t.c('ana').turn).toMatchObject({ bonusUsed: true, actionUsed: false, attacksMade: 0 });
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'sword' }, [15, 4]);
    expect(t.c('ana').turn).toMatchObject({ bonusUsed: true, actionUsed: true, attacksMade: 1 });
    /* One bonus action a turn. */
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'bite' }, GM, [15, 2])).toBe('no_action');
  });

  it('runs on-hit saving throws (wolf knocks prone)', () => {
    const t = new Table();
    t.hero('ana', 2, 1);
    t.monster(monsterInit(monster('wolf')!, { id: 'w' }), 3, 1);
    t.start([2, 18]);
    const events = t.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 2, 2, 3]);
    expect(t.types(events)).toEqual(['attack.rolled', 'damage.dealt', 'save.rolled', 'condition.added']);
    expect(ev(events, 'save.rolled')).toMatchObject({ ability: 'str', dc: 11, bonus: 5, total: 8, success: false });
    expect(t.c('ana')).toMatchObject({ conditions: ['prone'], hp: 14 });
  });

  it('skips riders the target is immune to', () => {
    const t = new Table();
    t.monster({ ...goblin('ally'), conditionImmune: ['prone'] }, 2, 1, { side: 'party' });
    t.monster(monsterInit(monster('wolf')!, { id: 'w' }), 3, 1);
    t.start([2, 18]);
    const events = t.do({ type: 'attack', attackerId: 'w', targetId: 'ally', attackId: 'bite' }, [15, 2, 2]);
    expect(t.types(events)).toEqual(['attack.rolled', 'damage.dealt']);
  });
});

describe('movement and actions in combat', () => {
  it('spends movement, dashes, and blocks overspending', () => {
    const t = new Table();
    t.hero('ana', 1, 1);
    t.monster(goblin('g'), 8, 4);
    t.start([15, 10]);
    const east = (from: number, n: number) => Array.from({ length: n }, (_, i) => sq(from + i + 1, 1));
    t.do({ type: 'move', creatureId: 'ana', path: east(1, 6) });
    expect(t.c('ana').pos).toEqual(sq(7, 1));
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(8, 1)] })).toBe('not_enough_movement');
    t.do({ type: 'action', creatureId: 'ana', action: 'dash' });
    t.do({ type: 'move', creatureId: 'ana', path: [sq(8, 1)] });
    expect(t.c('ana').turn.movementUsedFt).toBe(35);
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortbow' })).toBe('no_action');
  });

  it('standing up costs half speed, and the prone condition comes off the character', () => {
    const t = new Table();
    t.hero('ana', 1, 1, { conditions: ['prone'] });
    t.start([10]);
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(2, 1), sq(3, 1), sq(4, 1), sq(5, 1)] })).toBe('not_enough_movement');
    const stood = t.do({ type: 'stand', creatureId: 'ana' });
    expect(stood.filter((r) => r.event.type !== 'action.checkpoint').map((r) => [r.stream, r.event.type])).toEqual([
      ['scene', 'stood'],
      ['character', 'condition.removed'],
    ]);
    t.do({ type: 'move', creatureId: 'ana', path: [sq(2, 1), sq(3, 1), sq(4, 1)] });
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(5, 1)] })).toBe('not_enough_movement');
  });

  it('a creature outside the fight moves freely while combat goes on', () => {
    const t = duel();
    t.monster(goblin('bystander'), 6, 4, { joinCombat: false, side: 'neutral' });
    t.do({ type: 'move', creatureId: 'bystander', path: [sq(7, 4), sq(8, 4)] });
    expect(t.c('bystander').pos).toEqual(sq(8, 4));
  });
});

describe('reactions: pause and ask, or standing orders', () => {
  it('a provoking move halts where it leaves reach and waits for the answer', () => {
    const t = duel({ settings: { settings: { reactionTimeoutSec: 30 } } });
    const move = t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1), sq(1, 2)] }, [], ana);
    /* Reach reaches 2.5 ft past touching, so Ana gets 2 ft west before she leaves it. */
    expect(t.types(move)).toEqual(['moved', 'reaction.pending']);
    expect(ev(move, 'moved')).toMatchObject({ path: [{ x: 10, y: 7 }], costFt: 2 });
    expect(t.c('ana').pos).toEqual({ x: 10, y: 7 });
    expect(t.w.scene.pending).toMatchObject({ moverId: 'ana', reactors: ['g'], remaining: [sq(1, 1), sq(1, 2)], deadline: 1_030_000 });

    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, ana)).toBe('reaction_pending');
    expect(t.refuse({ type: 'turn.end', creatureId: 'ana' }, ana)).toBe('reaction_pending');
    /* The goblin is GM-controlled: Alice can't answer for it. */
    const id = t.w.scene.pending!.id;
    expect(t.refuse({ type: 'reaction.respond', reactionId: id, creatureId: 'g', take: true }, ana)).toBe('forbidden');

    const r = t.do({ type: 'reaction.respond', reactionId: id, creatureId: 'g', take: true }, [16, 4]);
    expect(t.types(r)).toEqual(['reaction.answered', 'attack.rolled', 'damage.dealt', 'reaction.resolved', 'moved']);
    expect(ev(r, 'attack.rolled')).toMatchObject({ attackerId: 'g', targetId: 'ana', reaction: true, outcome: 'hit' });
    expect(t.c('ana')).toMatchObject({ pos: sq(1, 2), hp: 14 });
    expect(t.c('ana').turn.movementUsedFt).toBe(10);
    expect(t.c('g').turn).toMatchObject({ reactionUsed: true, actionUsed: false });
  });

  it('declining lets the move go on; disengaging provokes nothing', () => {
    const t = duel();
    t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana);
    const r = t.do({ type: 'reaction.respond', reactionId: t.w.scene.pending!.id, creatureId: 'g', take: false });
    expect(t.types(r)).toEqual(['reaction.answered', 'reaction.resolved', 'moved']);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'move', creatureId: 'ana', path: [sq(2, 1)] }, [], ana);
    t.do({ type: 'action', creatureId: 'ana', action: 'disengage' }, [], ana);
    expect(t.types(t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana))).toEqual(['moved']);
  });

  it("a character's standing order answers without asking", () => {
    const t = new Table();
    t.hero('ana', 2, 1, { reactionOrders: { 'opportunity-attack': 'always' } });
    t.monster(goblin('g'), 3, 1);
    t.start([5, 15]);
    expect(t.current).toBe('g');
    const r = t.do({ type: 'move', creatureId: 'g', path: [sq(4, 1), sq(5, 1)] }, [12, 6]);
    expect(t.types(r)).toEqual([
      'moved',
      'reaction.pending',
      'reaction.answered',
      'attack.rolled',
      'damage.dealt',
      'creature.downed',
      'death.outcome',
      'reaction.resolved',
      'move.stopped',
    ]);
    expect(ev(r, 'reaction.answered').answer).toEqual({ take: true, attackId: 'longsword', by: 'order' });
    expect(t.w.scene.pending).toBeNull();
  });

  it("'never' declines, and monsters follow the scene's standing order", () => {
    const t = new Table({ settings: { monsterReactions: 'never' } });
    t.hero('ana', 2, 1);
    t.monster(goblin('g'), 3, 1);
    t.start([15, 10]);
    const r = t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana);
    expect(t.types(r)).toEqual(['moved', 'reaction.pending', 'reaction.answered', 'reaction.resolved', 'moved']);
    expect(ev(r, 'reaction.answered').answer.by).toBe('order');
  });

  it('after the timeout anyone may close the prompt; unanswered counts as declined', () => {
    const t = duel({ settings: { settings: { reactionTimeoutSec: 30 } } });
    t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana);
    const id = t.w.scene.pending!.id;
    expect(t.refuse({ type: 'reaction.expire', reactionId: id }, ana)).toBe('invalid');
    t.now += 30_000;
    const r = t.do({ type: 'reaction.expire', reactionId: id }, [], ana);
    expect(t.types(r)).toEqual(['reaction.answered', 'reaction.resolved', 'moved']);
    expect(ev(r, 'reaction.answered').answer).toEqual({ take: false, attackId: null, by: 'timeout' });
  });
});

describe('attacks rolled by players', () => {
  const rolls = (attacks: 'engine' | 'player' | 'manual') =>
    ({ saves: 'player', attacks, initiative: 'engine', checks: 'engine', spellDamage: 'engine' }) as const;
  const sword = { type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' } as const;
  const fight = (attacks: 'player' | 'manual', hp = 30) => {
    const t = duel({ hp, settings: { settings: { reactionTimeoutSec: 30, players: { [ana.userId]: rolls(attacks) } } } });
    t.now = 1000;
    return t;
  };

  it('typed dice: the d20 to hit, then the damage, doubled on a critical hit', () => {
    const t = fight('manual');
    const w = t.do(sword, [], ana);
    expect(t.types(w)).toEqual(['attack.waiting']);
    expect(t.w.scene.attackWait).toMatchObject({ stage: 'hit', mode: 'normal', name: 'Longsword', deadline: 31_000 });
    expect(t.refuse({ type: 'turn.end', creatureId: 'ana' }, ana)).toBe('attack_pending');
    expect(t.refuse({ type: 'attack.damage', dice: [[3]] }, ana)).toBe('invalid'); /* to hit first */
    const hit = t.do({ type: 'attack.hit', natural: [20] }, [], ana);
    expect(ev(hit, 'attack.rolled')).toMatchObject({ outcome: 'crit', entered: true, roll: { natural: 20 } });
    expect(t.w.scene.attackWait).toMatchObject({ stage: 'damage', parts: [{ dice: '2d8', count: 2, type: 'slashing', bonus: 3 }] });
    expect(t.refuse({ type: 'attack.cancel' }, ana)).toBe('invalid'); /* it hit */
    expect(t.refuse({ type: 'attack.damage', dice: [[3]] }, ana)).toBe('invalid'); /* two dice */
    expect(t.refuse({ type: 'attack.damage', dice: [[3, 9]] }, ana)).toBe('invalid'); /* a d8 */
    const dmg = t.do({ type: 'attack.damage', dice: [[3, 8]] }, [], ana);
    expect(t.types(dmg)).toEqual(['attack.settled', 'damage.dealt']);
    expect(ev(dmg, 'damage.dealt')).toMatchObject({ total: 14 });
    expect(t.w.scene.attackWait).toBeNull();
    const sceneEvents = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, sceneEvents)).toEqual(t.w.scene);
  });

  it('Roll presses: the server rolls each step; a miss ends it; it may be held back before the roll', () => {
    const t = fight('player');
    t.do(sword, [], ana);
    expect(t.types(t.do({ type: 'attack.cancel' }, [], ana))).toEqual(['attack.settled']);
    t.do(sword, [], ana);
    const miss = t.do({ type: 'attack.hit' }, [2], ana);
    expect(t.types(miss)).toEqual(['attack.rolled', 'attack.settled']);
    expect(t.w.scene.attackWait).toBeNull();
  });

  it('a player gives their own dice or presses Roll, step by step; a part of the damage may be its total', () => {
    const t = fight('player');
    t.do(sword, [], ana);
    t.do({ type: 'attack.hit', natural: [15] }, [], ana);
    expect(t.refuse({ type: 'attack.damage', dice: [9] }, ana)).toBe('invalid'); /* 1d8 */
    expect(t.refuse({ type: 'attack.damage', dice: [0] }, ana)).toBe('invalid');
    expect(ev(t.do({ type: 'attack.damage', dice: [6] }, [], ana), 'damage.dealt')).toMatchObject({ total: 9 });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
  });

  it('with typed dice off, a player only presses Roll', () => {
    const t = duel({ settings: { settings: { manualOff: true, players: { [ana.userId]: rolls('manual') } } } });
    t.do(sword, [], ana);
    expect(t.refuse({ type: 'attack.hit', natural: [12] }, ana)).toBe('invalid');
    expect(t.types(t.do({ type: 'attack.hit' }, [2], ana))).toEqual(['attack.rolled', 'attack.settled']);
  });

  it("the GM or a timeout rolls what is left; the GM's own attacks never wait", () => {
    const t = fight('player');
    t.do(sword, [], ana);
    t.do({ type: 'attack.hit' }, [15], ana);
    t.now = 40_000;
    const late = t.do({ type: 'attack.expire' }, [5], ana);
    expect(ev(late, 'attack.settled')).toMatchObject({ by: 'timeout' });
    expect(ev(late, 'damage.dealt')).toMatchObject({ total: 8 });

    const g = fight('manual');
    expect(g.types(g.do(sword, [15, 5]))).toEqual(['attack.rolled', 'damage.dealt']);
  });
});

describe('death saves and checks rolled by players', () => {
  const rolls = (checks: 'engine' | 'player' | 'manual') =>
    ({ saves: 'player', attacks: 'engine', initiative: 'engine', checks, spellDamage: 'engine' }) as const;
  /** Goblin g acts first and drops ana (5 hp); her death save then waits for her. */
  function dying(checks: 'player' | 'manual') {
    const t = new Table({ settings: { reactionTimeoutSec: 30, players: { [ana.userId]: rolls(checks) } } });
    t.hero('ana', 2, 1, { hp: 5 });
    t.monster(goblin('g'), 3, 1);
    t.start([5, 15]);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    t.now = 1000;
    const turn = t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.types(turn)).toEqual(['turn.started', 'death.prompted']);
    expect(t.w.scene.deathSave).toEqual({ creatureId: 'ana', deadline: 31_000 });
    return t;
  }

  it('the turn waits for the death save the player types in', () => {
    const t = dying('manual');
    expect(t.refuse({ type: 'turn.end', creatureId: 'ana' }, ana)).toBe('death_pending');
    expect(t.refuse({ type: 'death.roll', creatureId: 'ana', natural: [21] }, ana)).toBe('invalid');
    expect(t.refuse({ type: 'death.expire' }, ana)).toBe('invalid'); /* not timed out */
    const r = t.do({ type: 'death.roll', creatureId: 'ana', natural: [14] }, [], ana);
    expect(t.types(r)).toEqual(['death.done', 'death.save']);
    expect(ev(r, 'death.save')).toMatchObject({ roll: { natural: 14 }, entered: true, successes: 1 });
    expect(t.w.scene.deathSave).toBeNull();
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    const sceneEvents = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, sceneEvents)).toEqual(t.w.scene);
  });

  it('Roll has the server roll it; the GM or a timeout rolls it for them', () => {
    const t = dying('player');
    expect(ev(t.do({ type: 'death.roll', creatureId: 'ana' }, [3], ana), 'death.save')).toMatchObject({ failures: 1 });

    const g = dying('player');
    expect(ev(g.do({ type: 'death.expire' }, [12]), 'death.done')).toMatchObject({ by: 'gm' });
    const late = dying('player');
    late.now = 40_000;
    expect(ev(late.do({ type: 'death.expire' }, [12], ana), 'death.done')).toMatchObject({ by: 'timeout' });
  });

  it('a death save waiting on someone healed meanwhile is moot', () => {
    const t = dying('player');
    const r = t.do({ type: 'gm.set', targetId: 'ana', set: { hp: 3 } }, [], GM);
    expect(ev(r, 'death.done')).toMatchObject({ by: 'moot' });
    expect(t.w.scene.deathSave).toBeNull();
  });

  it('Stubborn: Charisma checks (skills too) at advantage; asked-for disadvantage cancels it', () => {
    const t = new Table();
    t.hero('ana', 2, 1, { sheet: { traits: { checkAdvantage: [{ abilities: ['cha'], source: 'Stubborn' }] } } });
    const cha = Math.floor((t.c('ana').abilities.cha - 10) / 2);
    const roll = (check: { creatureId: string; kind: 'ability' | 'skill'; key: string }, d20s: number[], mode?: 'disadvantage') =>
      ev(t.do({ type: 'roll', check, ...(mode ? { mode } : {}) }, d20s, ana), 'dice.rolled');
    expect(roll({ creatureId: 'ana', kind: 'ability', key: 'cha' }, [3, 17])).toMatchObject({ total: 17 + cha });
    expect(roll({ creatureId: 'ana', kind: 'ability', key: 'cha' }, [3], 'disadvantage')).toMatchObject({
      total: 3 + cha,
      expr: expect.stringMatching(/^1d20/),
    });
    expect(roll({ creatureId: 'ana', kind: 'skill', key: 'persuasion' }, [4, 16]).expr).toMatch(/^2d20kh1/);
    /* Not a Charisma check: one d20. */
    expect(roll({ creatureId: 'ana', kind: 'ability', key: 'str' }, [4]).expr).toMatch(/^1d20/);
  });

  it('a check rolled by hand takes the typed d20s', () => {
    const t = new Table({ settings: { players: { [ana.userId]: rolls('manual') } } });
    t.hero('ana', 2, 1);
    const check = { creatureId: 'ana', kind: 'ability', key: 'str' } as const;
    expect(t.refuse({ type: 'roll', check, mode: 'advantage', natural: [12] }, ana)).toBe('invalid');
    const r = t.do({ type: 'roll', check, mode: 'advantage', natural: [12, 5] }, [], ana);
    expect(ev(r, 'dice.rolled')).toMatchObject({ entered: true, total: 12 + Math.floor((t.c('ana').abilities.str - 10) / 2) });
    /* The GM rolls on the server, and a player who rolls on the server types nothing. */
    expect(ev(t.do({ type: 'roll', check }, [7], GM), 'dice.rolled').entered).toBeUndefined();
    const e = new Table();
    e.hero('ana', 2, 1);
    expect(e.refuse({ type: 'roll', check, natural: [7] }, ana)).toBe('invalid');
  });
});

describe('dropping to 0 hit points', () => {
  /** Goblin g at 3,1 acts first against ana (5 hp) at 2,1. */
  function ambush(over: HeroOptions = {}) {
    const t = new Table();
    t.hero('ana', 2, 1, { hp: 5, ...over });
    t.monster(goblin('g'), 3, 1);
    t.start([5, 15]);
    return t;
  }

  it('falls unconscious, rolls death saves, and dies', () => {
    const t = ambush();
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    expect(t.types(hit)).toEqual(['attack.rolled', 'damage.dealt', 'creature.downed', 'condition.added', 'condition.added']);
    expect(t.c('ana').conditions).toEqual(['unconscious', 'prone']);

    const save = t.do({ type: 'turn.end', creatureId: 'g' }, [12]);
    expect(ev(save, 'death.save')).toMatchObject({ cause: 'roll', successes: 1, failures: 0 });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);

    /* Unconscious and adjacent: advantage, and any hit is a critical hit (two failures). */
    const crit = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [4, 14, 1, 1]);
    expect(ev(crit, 'attack.rolled').outcome).toBe('crit');
    expect(ev(crit, 'death.save')).toMatchObject({ cause: 'damage', failures: 2 });

    const last = t.do({ type: 'turn.end', creatureId: 'g' }, [9]);
    expect(t.types(last)).toEqual(['turn.started', 'death.save', 'death.outcome']);
    expect(t.w.characters.ana!.live!.death.dead).toBe(true);
  });

  it('a natural 20 death save brings them back with 1 hp', () => {
    const t = ambush();
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    const back = t.do({ type: 'turn.end', creatureId: 'g' }, [20]);
    expect(t.types(back)).toEqual(['turn.started', 'death.save', 'hp.healed', 'condition.removed']);
    expect(t.c('ana')).toMatchObject({ hp: 1, conditions: ['prone'] });
  });

  it('three successes make them stable', () => {
    const t = ambush();
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    for (const r of [10, 15]) {
      t.do({ type: 'turn.end', creatureId: 'g' }, [r]);
      t.do({ type: 'turn.end', creatureId: 'ana' });
    }
    const last = t.do({ type: 'turn.end', creatureId: 'g' }, [11]);
    expect(ev(last, 'death.outcome').outcome).toBe('stable');
    t.do({ type: 'turn.end', creatureId: 'ana' });
    expect(t.types(t.do({ type: 'turn.end', creatureId: 'g' }))).toEqual(['turn.started']);
  });

  it('massive damage kills outright', () => {
    const t = ambush({ hp: 1, maxHp: 6 });
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    expect(ev(hit, 'death.outcome').outcome).toBe('massive-damage');
  });

  it('healing wakes them up', () => {
    const t = ambush();
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    t.do({ type: 'heal', targetId: 'ana', amount: 7 });
    expect(t.c('ana')).toMatchObject({ hp: 7, conditions: ['prone'], death: { successes: 0, failures: 0 } });
  });
});

describe('GM edits', () => {
  it('writes each change to the stream that owns it, with before and after', () => {
    const t = duel();
    const e = t.do({ type: 'gm.set', targetId: 'g', set: { hp: 3, pos: sq(5, 4) }, reason: 'ruling' });
    expect(e.map((r) => [r.stream, r.event])).toEqual([
      ['scene', { type: 'vitals.set', targetId: 'g', before: { hp: 7 }, after: { hp: 3 }, cause: 'gm', reason: 'ruling' }],
      ['scene', { type: 'token.set', targetId: 'g', before: { pos: sq(3, 1) }, after: { pos: sq(5, 4) }, reason: 'ruling' }],
    ]);
    const c = t.do({ type: 'gm.set', targetId: 'ana', set: { hp: 12, conditions: ['poisoned'] } });
    expect(c.map((r) => [r.stream, r.event.type])).toEqual([['character', 'vitals.set']]);
    expect(t.w.characters.ana!.live).toMatchObject({ hp: 12, conditions: ['poisoned'] });
  });

  it('sets monster stats and turn state, but not a character sheet', () => {
    const t = duel();
    t.do({ type: 'gm.set', targetId: 'g', set: { ac: 18, name: 'Goblin boss' } });
    expect(t.c('g')).toMatchObject({ ac: 18, name: 'Goblin boss' });
    expect(t.refuse({ type: 'gm.set', targetId: 'ana', set: { ac: 20 } })).toBe('invalid');
    t.do({ type: 'gm.set', targetId: 'ana', set: { movementUsedFt: 25, actionUsed: true } });
    expect(t.c('ana').turn).toMatchObject({ movementUsedFt: 25, actionUsed: true });
    expect(t.refuse({ type: 'gm.set', targetId: 'g', set: { hp: 1 } }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'gm.set', targetId: 'g', set: { wings: 2 } as never })).toBe('invalid');
    expect(t.refuse({ type: 'gm.set', targetId: 'g', set: { hp: 99 } })).toBe('invalid');
  });

  it('hands a monster to a player (a summons, a hireling) and takes it back', () => {
    const t = new Table();
    t.hero('ana', 2, 1);
    t.monster(goblin('hound'), 5, 3, { side: 'party' });
    const walk = { type: 'move', creatureId: 'hound', path: [sq(6, 3)] } as SceneIntent;
    expect(t.refuse(walk, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'gm.set', targetId: 'hound', set: { controller: 'u-ana' } }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'gm.set', targetId: 'hound', set: { controller: 'not a user!' } })).toBe('invalid');
    expect(t.refuse({ type: 'gm.set', targetId: 'ana', set: { controller: 'u-bo' } })).toBe('invalid'); /* a character is its owner's */
    const e = t.do({ type: 'gm.set', targetId: 'hound', set: { controller: 'u-ana' } });
    expect(ev(e, 'monster.set')).toMatchObject({ before: { controller: null }, after: { controller: 'u-ana' } });
    t.do(walk, [], ana);
    expect(t.c('hound').controller).toBe('u-ana');
    t.do({ type: 'gm.set', targetId: 'hound', set: { controller: null } });
    expect(t.refuse({ type: 'move', creatureId: 'hound', path: [sq(7, 3)] }, ana)).toBe('forbidden');
  });

  it('a new initiative re-sorts the order without changing whose turn it is', () => {
    const t = duel();
    t.do({ type: 'gm.set', targetId: 'g', set: { initiative: 20 } });
    expect(t.w.scene.combat!.order).toEqual(['g', 'ana']);
    expect(t.current).toBe('ana');
    t.do({ type: 'gm.turn', creatureId: 'g' });
    expect(t.current).toBe('g');
  });

  it('giving the turn to the creature whose turn it is starts it afresh', () => {
    const t = duel();
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [2], ana);
    expect(t.c('ana').turn).toMatchObject({ actionUsed: true, attacksMade: 1 });
    t.do({ type: 'gm.turn', creatureId: 'ana' });
    expect(t.current).toBe('ana');
    expect(t.c('ana').turn).toMatchObject({ actionUsed: false, attacksMade: 0 });
  });
});

describe('GM undo', () => {
  it('takes back the last action, including a kill', () => {
    const t = duel();
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [12, 6], ana);
    expect(t.c('g').death.dead).toBe(true);
    expect(t.refuse({ type: 'action.undo' }, ana)).toBe('forbidden');
    const u = t.do({ type: 'action.undo' });
    expect(t.types(u)).toEqual(['action.undone']);
    expect(t.c('g')).toMatchObject({ hp: 7, death: { dead: false } });
    expect(t.c('ana').turn).toMatchObject({ actionUsed: false, attacksMade: 0 });
    expect(t.refuse({ type: 'action.undo' })).toBe('invalid');
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [2], ana);
  });

  it("puts a character's vitals back on the character's own stream", () => {
    const t = duel();
    t.do({ type: 'turn.end', creatureId: 'ana' });
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 3]);
    const u = t.do({ type: 'action.undo' });
    expect(u.map((r) => [r.stream, r.event.type])).toEqual([
      ['scene', 'action.undone'],
      ['character', 'vitals.set'],
    ]);
    expect(ev(u, 'vitals.set')).toMatchObject({ cause: 'undo', after: { hp: 20 } });
    expect(t.c('ana').hp).toBe(20);
  });

  it('undoes several actions within a turn, but not across turns', () => {
    const t = duel();
    t.do({ type: 'move', creatureId: 'ana', path: [sq(2, 2)] }, [], ana);
    t.do({ type: 'action', creatureId: 'ana', action: 'dodge' }, [], ana);
    t.do({ type: 'action.undo' });
    t.do({ type: 'action.undo' });
    expect(t.c('ana')).toMatchObject({ pos: sq(2, 1), turn: { movementUsedFt: 0, dodging: false } });
    t.do({ type: 'move', creatureId: 'ana', path: [sq(2, 2)] }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    expect(t.refuse({ type: 'action.undo' })).toBe('invalid');
  });

  it('undoing a provoking move closes its reaction prompt', () => {
    const t = duel();
    t.do({ type: 'move', creatureId: 'ana', path: [sq(1, 1)] }, [], ana);
    expect(t.w.scene.pending).not.toBeNull();
    t.do({ type: 'action.undo' });
    expect(t.w.scene.pending).toBeNull();
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
  });
});

describe('event sourcing', () => {
  it('each stream replays on its own to exactly the same state', () => {
    const t = new Table();
    t.hero('ana', 2, 1, { hp: 5 });
    t.monster(goblin('g'), 3, 1);
    t.monster(monsterInit(monster('wolf')!, { id: 'w' }), 6, 4);
    t.start([5, 15, 12]);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 6]);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'move', creatureId: 'w', path: [sq(5, 3), sq(5, 2), sq(4, 2)] });
    t.do({ type: 'turn.end', creatureId: 'w' }, [14]);
    t.do({ type: 'heal', targetId: 'ana', amount: 4 });
    t.do({ type: 'gm.set', targetId: 'w', set: { hp: 5 } });
    t.do({ type: 'action.undo' });
    t.do({ type: 'combat.end' });

    const sceneEvents = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
    expect(t.w.scene.version).toBe(sceneEvents.length);
    expect(replayScene('sc-1', sceneEvents)).toEqual(t.w.scene);

    const charEvents = t.log.filter((r) => r.stream === 'character' && r.id === 'ana').map((r) => r.event);
    const rebuilt = charEvents.reduce((s, e) => applyCharacter(s, e as never), t.initial.ana!);
    expect(rebuilt).toEqual(t.w.characters.ana);
  });

  it('does not depend on the key order of stored state (JSONB reorders keys)', () => {
    const t = new Table();
    t.hero('ana', 2, 1);
    t.monster(goblin('g'), 3, 1);
    const s = t.w.scene;
    const reordered: World = {
      characters: t.w.characters,
      map: t.w.map,
      scene: { ...s, tokens: Object.fromEntries(Object.entries(s.tokens).reverse()), monsters: Object.fromEntries(Object.entries(s.monsters).reverse()) },
    };
    t.start([15, 10]);
    const other = decideScene(reordered, { type: 'combat.start' }, { actor: GM, rng: scriptedRng([15, 1000, 10, 999]) });
    expect(other.ok && other.world.scene.combat!.order).toEqual(t.w.scene.combat!.order);
  });
});

describe('a wider critical range', () => {
  it('an attack with critOn 19 crits on a natural 19, doubling its dice', () => {
    const sword = {
      ...weaponAttack(weapon('longsword')!, { abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 }, profBonus: 2, proficient: true }),
      critOn: 19,
    };
    const t = duel({ hp: 30, ana: { attacks: [sword] } });
    const events = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [19, 3, 4], ana);
    expect(ev(events, 'attack.rolled')).toMatchObject({ outcome: 'crit' });
    expect(ev(events, 'damage.dealt')).toMatchObject({ total: 3 + 4 + 3 });
  });
});
