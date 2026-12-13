import { describe, expect, it } from 'vitest';
import { MONSTERS, monster, monsterInit, spell, spellEntry } from '../src';
import { ev, GM, sq, Table } from './helpers';

const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const BREATH = 'srd51:action:fire-breath-wyrmling';
/* Creatures written for the built-in campaigns, not of the beast-folk. */
const CAMPAIGN_CREATURES = ['original:monster:lesser-hollow', 'original:monster:greater-hollow', 'original:monster:collared-wyrm'];

describe('monster content', () => {
  it('every monster action resolves and plays on the map', () => {
    for (const m of MONSTERS) {
      for (const id of m.actions ?? []) {
        expect(spell(id), `${m.id} ${id}`).toBeDefined();
        expect(spellEntry(id)!.monsterAction).toBe(true);
      }
      for (const id of m.spellcasting?.spells ?? []) expect(spellEntry(id), `${m.id} ${id}`).toBeDefined();
      expect(new Set(m.attacks.map((a) => a.id)).size).toBe(m.attacks.length);
      if (m.packTactics) expect(m.traits.find((t) => t.name === 'Pack Tactics')?.automated).toBe(true);
    }
    expect(new Set(MONSTERS.map((m) => m.id)).size).toBe(MONSTERS.length);
  });
});

describe('monster actions', () => {
  it('a breath weapon uses its own DC, then waits for a recharge roll of 5 or 6 at the start of the monster’s turn', () => {
    const t = new Table();
    t.monster(mob('red-dragon-wyrmling', 'wy'), 1, 1, { side: 'party' });
    t.monster(mob('goblin', 'g1', 30), 2, 1);
    t.monster(mob('goblin', 'g2', 30), 3, 1);
    t.start([20, 1, 1]);
    expect(t.c('wy').spellcasting!.spells).toEqual([BREATH]);
    /* 7d6 = 21; Dex saves +2 vs DC 13 (the wyrmling's own, not 8 + prof + Con = 13 by chance: check the event). */
    const r = t.do({ type: 'cast', casterId: 'wy', spellId: BREATH, toward: sq(8, 1) }, [3, 3, 3, 3, 3, 3, 3, 5, 15]);
    expect(ev(r, 'spell.cast')).toMatchObject({ area: ['g1', 'g2'], slot: 0 });
    expect(r.filter((e) => e.event.type === 'save.rolled').map((e) => (e.event as { dc: number }).dc)).toEqual([13, 13]);
    expect([t.c('g1').hp, t.c('g2').hp]).toEqual([9, 20]);
    expect(t.c('wy').usesSpent?.['action:' + BREATH]).toBe(1);

    /* Next round: a 4 does not bring it back. */
    t.do({ type: 'turn.end', creatureId: 'wy' });
    t.do({ type: 'turn.end', creatureId: 'g1' });
    const miss = t.do({ type: 'turn.end', creatureId: 'g2' }, [4]);
    expect(ev(miss, 'dice.rolled')).toMatchObject({ creatureId: 'wy', total: 4 });
    expect(t.refuse({ type: 'cast', casterId: 'wy', spellId: BREATH, toward: sq(8, 1) })).toBe('no_slot');

    /* The round after: a 6 does. */
    t.do({ type: 'turn.end', creatureId: 'wy' });
    t.do({ type: 'turn.end', creatureId: 'g1' });
    t.do({ type: 'turn.end', creatureId: 'g2' }, [6]);
    expect(t.c('wy').usesSpent?.['action:' + BREATH] ?? 0).toBe(0);
    t.do({ type: 'cast', casterId: 'wy', spellId: BREATH, toward: sq(8, 1) }, [1, 1, 1, 1, 1, 1, 1, 20, 20]);
    expect([t.c('g1').hp, t.c('g2').hp]).toEqual([6, 17]);
  });

  it('a venomous bite: poison on a failed Constitution save, half on a success', () => {
    const t = new Table();
    t.monster(mob('giant-spider', 's'), 6, 2, { side: 'party' });
    t.monster(mob('goblin', 'g1', 30), 8, 2);
    t.monster(mob('goblin', 'g2', 30), 8, 3);
    t.start([20, 1, 1]);
    /* Hit, 1d8 = 4 (+3), venom 2d8 = 8, Con save +0 rolls 5: fails. */
    const r = t.do({ type: 'attack', attackerId: 's', targetId: 'g1', attackId: 'bite' }, [15, 4, 4, 4, 5], GM);
    expect(ev(r, 'save.rolled')).toMatchObject({ dc: 11, success: false });
    expect(t.c('g1').hp).toBe(30 - 7 - 8);
  });

  it('venom on a success is halved', () => {
    const t = new Table();
    t.monster(mob('giant-spider', 's'), 6, 2, { side: 'party' });
    t.monster(mob('goblin', 'g1', 30), 8, 2);
    t.start([20, 1]);
    t.do({ type: 'attack', attackerId: 's', targetId: 'g1', attackId: 'bite' }, [15, 4, 4, 4, 18], GM);
    expect(t.c('g1').hp).toBe(30 - 7 - 4);
  });

  it('pack tactics comes from the stat block', () => {
    expect(mob('wolf', 'w').traits).toEqual({ packTactics: true });
    expect(mob('goblin', 'g').traits).toBeUndefined();
  });

  it('a lupren howler’s howl frightens those who fail, and the Fang’s own monsters name their race', () => {
    const t = new Table();
    t.monster(monsterInit(monster('original:monster:lupren-howler')!, { id: 'h' }), 1, 1, { side: 'party' });
    t.monster(mob('goblin', 'g1', 30), 4, 1);
    t.monster(mob('goblin', 'g2', 30), 4, 2);
    t.start([20, 1, 1]);
    /* Wisdom saves (goblins −1) against DC 12: 5 fails, 19 holds. */
    const r = t.do({ type: 'cast', casterId: 'h', spellId: 'original:action:lupren-howl', toward: sq(8, 1) }, [5, 19]);
    expect(r.filter((e) => e.event.type === 'save.rolled').map((e) => (e.event as { dc: number }).dc)).toEqual([12, 12]);
    expect(t.c('g1').conditions).toContain('frightened');
    expect(t.c('g2').conditions).not.toContain('frightened');
    const beastFolk = MONSTERS.filter((m) => m.id.startsWith('original:monster:') && !CAMPAIGN_CREATURES.includes(m.id));
    expect(beastFolk.length).toBeGreaterThanOrEqual(48);
    for (const m of beastFolk) expect(m.type).toMatch(/^humanoid \((reynar|lupren|pardin|cervan|brackan|felari|whisken|bramblin)\)$/);
  });
});

describe('the campaigns’ creatures', () => {
  it('the Hollow are small cold undead whose stare frightens; the collared wyrm is a young white dragon held by a collar', () => {
    const lesser = monster('original:monster:lesser-hollow')!;
    expect([lesser.size, lesser.type, lesser.cr, lesser.immune]).toEqual(['small', 'undead', '1', ['cold', 'poison']]);
    const t = new Table();
    t.monster(monsterInit(monster('original:monster:greater-hollow')!, { id: 'h' }), 1, 1);
    t.monster(mob('goblin', 'g1', 30), 4, 1, { side: 'party' });
    t.start([20, 1]);
    t.do({ type: 'cast', casterId: 'h', spellId: 'original:action:cradle-song', toward: sq(8, 1) }, [5], GM);
    expect(t.c('g1').conditions).toContain('frightened');
    const wyrm = monster('original:monster:collared-wyrm')!;
    expect([wyrm.cr, wyrm.immune, wyrm.traits?.some((x) => x.name === 'The Queen’s Collar')]).toEqual(['6', ['cold'], true]);
    expect(monster('srd51:monster:green-hag')).toMatchObject({ cr: '3', type: 'fey', hp: 82 });
  });
});
