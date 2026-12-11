/* Tokens on the map: placing from a stat block, names numbered, pictures. */

import { describe, expect, it } from 'vitest';
import { monster, monsterInit, replayScene, type SceneLogEvent } from '../src';
import { player, sq, Table } from './helpers';

const { id: _id, ...goblin } = monsterInit(monster('goblin')!, { id: 'x' });

describe('placing tokens', () => {
  it('picks an id when none is given, and numbers a second Goblin', () => {
    const t = new Table();
    t.do({ type: 'token.place', monster: goblin, pos: sq(2, 1) });
    t.do({ type: 'token.place', monster: goblin, pos: sq(3, 1) });
    t.do({ type: 'token.place', monster: { ...goblin, name: 'Goblin archer' }, pos: sq(4, 1) });
    const names = () => t.w.scene.tokenOrder.map((id) => t.w.scene.monsters[id]!.name);
    expect(names()).toEqual(['Goblin', 'Goblin #2', 'Goblin archer']);
    expect(t.w.scene.tokenOrder.every((id) => /^m\d+$/.test(id))).toBe(true);
    /* Numbers go on from the highest ever used: removing #2 does not free it. */
    t.do({ type: 'token.remove', tokenId: t.w.scene.tokenOrder[1]! });
    t.do({ type: 'token.place', monster: goblin, pos: sq(3, 1) });
    expect(names()).toEqual(['Goblin', 'Goblin archer', 'Goblin #3']);
    /* A name that already carries a number is still a Goblin: it gets the next one. */
    t.do({ type: 'token.place', monster: { ...goblin, name: 'Goblin #7' }, pos: sq(5, 1) });
    t.do({ type: 'token.place', monster: goblin, pos: sq(6, 1) });
    expect(names().slice(-2)).toEqual(['Goblin #4', 'Goblin #5']);
    expect(t.refuse({ type: 'token.place', monster: { ...goblin, name: '  ' }, pos: sq(7, 1) })).toBe('invalid');
  });

  it('places hidden, with a picture; pictures change one at a time or for all alike', () => {
    const t = new Table();
    t.do({ type: 'token.place', monster: goblin, pos: sq(2, 1), hidden: true, art: 'c4' });
    t.do({ type: 'token.place', monster: goblin, pos: sq(3, 1) });
    t.do({ type: 'token.place', monster: monsterInit(monster('skeleton')!, { id: 'sk' }), pos: sq(4, 1) });
    const [a, b] = t.w.scene.tokenOrder;
    expect(t.w.scene.tokens[a!]).toMatchObject({ hidden: true, art: 'c4' });
    expect(t.c(a!).art).toBe('c4');
    expect(t.refuse({ type: 'token.place', monster: goblin, pos: sq(5, 1), art: '../etc/passwd' })).toBe('invalid');
    expect(t.refuse({ type: 'token.art', tokenId: b!, art: 'c5' }, player('ana'))).toBe('forbidden');
    t.do({ type: 'token.art', tokenId: b!, art: 'c5' });
    expect([t.c(a!).art, t.c(b!).art]).toEqual(['c4', 'c5']);
    /* All alike: the goblins, not the skeleton. */
    const r = t.do({ type: 'token.art', tokenId: b!, art: 'builtin/goblin.webp', alike: true });
    expect(r.map((x) => x.event.type)).toEqual(['token.set', 'token.set']);
    expect([t.c(a!).art, t.c(b!).art, t.c('sk').art]).toEqual(['builtin/goblin.webp', 'builtin/goblin.webp', null]);
    t.do({ type: 'token.art', tokenId: a!, art: null });
    expect(t.c(a!).art).toBeNull();
    expect(t.refuse({ type: 'token.art', tokenId: a!, art: null })).toBe('invalid');
    const events = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });
});

describe('map picture', () => {
  it('is set and cleared by the GM, and replays', () => {
    const t = new Table();
    expect(t.refuse({ type: 'scene.background', art: 'c3' }, player('ana'))).toBe('forbidden');
    t.do({ type: 'scene.background', art: 'c3' });
    expect(t.w.scene.background).toBe('c3');
    expect(t.refuse({ type: 'scene.background', art: 'c3' })).toBe('invalid');
    expect(t.refuse({ type: 'scene.background', art: 'http://x/y.png' })).toBe('invalid');
    t.do({ type: 'scene.background', art: null });
    expect(t.w.scene.background).toBeNull();
    const events = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
    expect(replayScene(t.w.scene.id, events)).toEqual(t.w.scene);
  });
});
