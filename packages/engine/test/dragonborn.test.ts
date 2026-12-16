import { describe, expect, it } from 'vitest';
import { breathId, characterStats, deriveSheet, monster, monsterInit, spell, type CharacterBuild } from '../src';
import { ev, sq, Table } from './helpers';

const goblin = (id: string) => monsterInit(monster('goblin')!, { id, hp: 30 });
const ANCESTRIES = ['black', 'blue', 'brass', 'bronze', 'copper', 'gold', 'green', 'red', 'silver', 'white'];

const dragonbornFighter = (ancestry: string): CharacterBuild => ({
  race: 'srd51:race:dragonborn',
  subrace: null,
  classId: 'srd51:class:fighter',
  background: 'srd51:background:acolyte',
  abilities: { method: 'standard-array', base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 } },
  choices: {
    'race/ancestry': [ancestry],
    'class/skills': ['athletics', 'perception'],
    'class/style': ['defense'],
    'class/equip-1': ['chain'],
    'class/equip-2': ['weapon-shield'],
    'class/equip-2=weapon-shield/weapon': ['srd51:weapon:battleaxe'],
    'class/equip-3': ['handaxes'],
    'class/equip-4': ['explorers'],
    'background/languages': ['elvish', 'giant'],
  },
  details: { name: 'Vashk' },
});

describe("a dragonborn's breath weapon", () => {
  it('every ancestry has a breath the engine plays, shaped as the race says', () => {
    for (const a of ANCESTRIES) expect(spell(breathId(a)), a).toBeDefined();
    expect(spell(breathId('blue'))!.target).toEqual({ kind: 'line', lengthFt: 30, widthFt: 5 });
    expect(spell(breathId('red'))!.target).toEqual({ kind: 'cone', lengthFt: 15 });
    expect(spell(breathId('green'))!.steps[0]).toMatchObject({ op: 'save', ability: 'con', damage: [{ dice: '2d6', type: 'poison' }] });
  });

  it('a dragonborn fighter breathes by Constitution, with no spells of their own', () => {
    const { sheet, pending } = deriveSheet(dragonbornFighter('black'));
    expect(pending).toEqual([]);
    /* The sheet keeps no spellcasting: only the creature on the map holds the breath. */
    expect(sheet.spellcasting).toBeNull();
    expect(sheet.features.find((f) => f.id === 'breath-weapon')).toMatchObject({ automated: true });
    const sc = characterStats(sheet).spellcasting!;
    expect(sc.spells).toEqual([breathId('black')]);
    /* Con 14: 8 + 2 + 2. */
    expect(sc.bySpell![breathId('black')]).toMatchObject({ ability: 'con', saveDc: 12 });
  });

  it('a line of acid at 6th level: 3d6, half on a save, then spent until a rest', () => {
    const t = new Table();
    const feature = { id: 'breath-weapon', name: 'Breath Weapon', summary: 'Acid', automated: true, source: 'race', data: { action: breathId('black') } };
    t.hero('db', 1, 1, { sheet: { level: 6, profBonus: 3, features: [feature] } }, { side: 'party' });
    t.monster(goblin('g1'), 2, 1);
    t.monster(goblin('g2'), 3, 1);
    t.start([20, 1, 1]);
    /* 3d6 = 12; DC 8 + 3 + Con 2 = 13; Dex saves +2: 5 fails, 15 succeeds. */
    const r = t.do({ type: 'cast', casterId: 'db', spellId: breathId('black'), toward: sq(8, 1) }, [4, 4, 4, 5, 15]);
    expect(ev(r, 'spell.cast')).toMatchObject({ area: ['g1', 'g2'], slot: 0 });
    expect(r.filter((e) => e.event.type === 'save.rolled').map((e) => (e.event as { dc: number }).dc)).toEqual([13, 13]);
    expect([t.c('g1').hp, t.c('g2').hp]).toEqual([18, 24]);
    expect(t.c('db').usesSpent?.['action:' + breathId('black')]).toBe(1);
    t.do({ type: 'turn.end', creatureId: 'db' });
    t.do({ type: 'turn.end', creatureId: 'g1' });
    t.do({ type: 'turn.end', creatureId: 'g2' });
    expect(t.refuse({ type: 'cast', casterId: 'db', spellId: breathId('black'), toward: sq(8, 1) })).toBe('no_slot');
  });
});
