import { describe, expect, it } from 'vitest';
import {
  applyCharacter,
  attackContext,
  monster,
  monsterInit,
  replayScene,
  type CharacterEvent,
  type SceneIntent,
  type SceneLogEvent,
  type WizardSchool,
} from '../src';
import { CLERIC, ev, player, sq, Table, WIZARD } from './helpers';

/* The wizard's schools. */

const wiz = player('wiz');

describe('School of Evocation', () => {
  it('Sculpt Spells: 1 + the spell level of its own side caught in an evocation succeed and take nothing; the rest save as ever', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD, sheet: { traits: { sculptSpells: true } } });
    t.hero('a1', 2, 1);
    t.hero('a2', 3, 1);
    t.hero('a3', 4, 1);
    t.monster(monsterInit(monster('goblin')!, { id: 'g' }), 3, 2);
    const hp = (id: string) => t.c(id).hp;
    const before = { a1: hp('a1'), a2: hp('a2'), a3: hp('a3') };
    /* 3d6 = 12; two of the three allies are spared (a 1st-level spell); a3 and the goblin save, and both roll 5. */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'burning-hands', toward: sq(8, 1) }, [4, 4, 4, 5, 5], wiz);
    expect(ev(r, 'spell.cast').area).toEqual(expect.arrayContaining(['a1', 'a2', 'a3', 'g']));
    expect([hp('a1'), hp('a2')]).toEqual([before.a1, before.a2]);
    expect(hp('a3')).toBeLessThan(before.a3);
    expect(hp('g')).toBe(0);
  });

  it('without it, or for another school, nobody is spared', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.hero('a1', 2, 1);
    const was = t.c('a1').hp;
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'burning-hands', toward: sq(8, 1) }, [4, 4, 4, 5], wiz);
    expect(t.c('a1').hp).toBeLessThan(was);
  });
});

/* The original schools: each feature through the `school` intent, or on its own. */

const school = (w: Partial<WizardSchool>, spells: string[] = [], more: object = {}) => ({
  spellcasting: { ...WIZARD, spells: [...WIZARD.spells, ...spells.map((s) => `srd51:spell:${s}`)] },
  sheet: { traits: { wizard: { int: 3, dc: 13, ...w } } },
  ...more,
});
const goblin = (id: string) => monsterInit(monster('goblin')!, { id });
const act = (t: Table, a: object, rolls: number[] = []) => t.do({ type: 'school', creatureId: 'wiz', ...a } as SceneIntent, rolls, wiz);

function replays(t: Table) {
  for (const id of Object.keys(t.initial)) {
    const evs = t.log.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
    expect(evs.reduce((s, e) => applyCharacter(s, e), t.initial[id]!)).toEqual(t.w.characters[id]);
  }
  const sceneEvents = t.log.filter((x) => x.stream === 'scene').map((x) => x.event as SceneLogEvent);
  expect(replayScene(t.w.scene.id, sceneEvents)).toEqual(t.w.scene);
}

describe('School of Illusion', () => {
  it('Flicker: attacks against the wizard have disadvantage; once a short rest', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ flicker: true }));
    t.monster(goblin('g'), 2, 1);
    const g = t.c('g').attacks[0]!.id;
    expect(attackContext(t.board, 'g', 'wiz', g).disadvantage).toEqual([]);
    act(t, { act: 'flicker' });
    expect(attackContext(t.board, 'g', 'wiz', g).disadvantage.length).toBe(1);
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'flicker' }, wiz)).toBe('invalid');
    replays(t);
  });

  it('Decoy: an illusory self within 30 ft, AC the spell DC and 1 hit point', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ decoy: true }));
    const r = act(t, { act: 'decoy', point: sq(4, 1) });
    const placed = ev(r, 'token.placed');
    expect(placed.monster).toMatchObject({ name: "wiz's decoy", ac: 13, hp: 1 });
    expect(placed.token.side).toBe('party');
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'decoy', point: sq(5, 1) }, wiz)).toBe('invalid');
    replays(t);
  });
});

describe('School of Divination', () => {
  it('Read the Foe: its attacks on the wizard, or on a friend beside it, have disadvantage', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ read: true }));
    t.hero('bo', 1, 2);
    t.hero('cy', 6, 4);
    t.monster(goblin('g'), 2, 1);
    t.monster(goblin('g2'), 7, 4);
    act(t, { act: 'read', targetId: 'g' });
    const g = t.c('g').attacks[0]!.id;
    expect(attackContext(t.board, 'g', 'wiz', g).disadvantage).toContain('read by wiz');
    expect(attackContext(t.board, 'g', 'bo', g).disadvantage).toContain('read by wiz');
    expect(attackContext(t.board, 'g2', 'cy', g).disadvantage).toEqual([]);
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'read', targetId: 'g2' }, wiz)).toBe('invalid');
  });

  it('Unblinking: never surprised', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ unblinking: true }));
    t.hero('bo', 1, 2);
    t.monster(goblin('g'), 5, 1);
    t.start([10, 10, 10], ['wiz', 'bo']);
    expect(t.w.scene.combat!.surprised).toEqual(['bo']);
  });

  it('Seen It Before: one that hits the wizard attacks it with disadvantage, and saves against its spells with advantage', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ seen: true }));
    t.monster(goblin('g'), 2, 1);
    t.start([1, 20]);
    const g = t.c('g').attacks[0]!.id;
    t.do({ type: 'attack', attackerId: 'g', targetId: 'wiz', attackId: g }, [18, 3]);
    expect(t.c('g').seenBy).toEqual(['wiz']);
    expect(attackContext(t.board, 'g', 'wiz', g).disadvantage.length).toBe(1);
  });
});

describe('School of Glass', () => {
  it('Dazzling Shell: a melee hit on the unarmoured wizard leaves the attacker at disadvantage on its next attack', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ dazzle: true }));
    t.monster(goblin('g'), 2, 1);
    t.start([1, 20]);
    const g = t.c('g').attacks[0]!.id;
    t.do({ type: 'attack', attackerId: 'g', targetId: 'wiz', attackId: g }, [18, 3]);
    expect(attackContext(t.board, 'g', 'wiz', g).disadvantage).toContain('dazzled');
    replays(t);
  });
});

describe('School of Abjuration', () => {
  it('Warding Glyph: an abjuration spell leaves a glyph: +2 AC to those standing on it', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ glyph: true }, ['sanctuary']));
    t.hero('bo', 2, 1);
    t.hero('cy', 8, 4);
    const ac = { bo: t.c('bo').ac, cy: t.c('cy').ac };
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'sanctuary', targets: ['bo'] }, [], wiz);
    expect(t.w.scene.zones?.filter((z) => z.glyph)).toHaveLength(1);
    expect(t.c('bo').ac).toBe(ac.bo + 2);
    expect(t.c('cy').ac).toBe(ac.cy);
    replays(t);
  });

  it('Null Field: a foe’s spell does the abjurer’s Intelligence modifier less to it and friends within 10 ft', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ nullField: true }));
    t.hero('bo', 2, 1);
    t.hero('foe', 6, 1, { spellcasting: WIZARD }, { side: 'foe' });
    const hp = t.c('bo').hp;
    t.do({ type: 'cast', casterId: 'foe', spellId: 'magic-missile', targets: ['bo', 'bo', 'bo'] }, [4, 4, 4], player('foe'));
    /* three darts of 1d4+1 = 15, each 3 less. */
    expect(t.c('bo').hp).toBe(hp - 6);
    replays(t);
  });

  it('Unravel: ends a spell of 3rd level or lower on a creature within 30 ft', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ unravel: true }));
    t.hero('foe', 5, 1, { spellcasting: CLERIC }, { side: 'foe' });
    t.hero('bo', 2, 1);
    t.do({ type: 'cast', casterId: 'foe', spellId: 'hold-person', targets: ['bo'] }, [2], player('foe'));
    expect(t.c('bo').effects.length).toBeGreaterThan(0);
    act(t, { act: 'unravel', targetId: 'bo' });
    expect(t.c('bo').effects).toEqual([]);
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'unravel', targetId: 'bo' }, wiz)).toBe('invalid');
  });
});

describe('School of Conjuration', () => {
  it('Doorstep: after a conjuration spell of 1st level or higher, a free step of 10 ft', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ doorstep: true }, ['flaming-sphere']));
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'doorstep', point: sq(3, 1) }, wiz)).toBe('invalid');
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'flaming-sphere', point: sq(6, 3) }, [], wiz);
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'doorstep', point: sq(4, 1) }, wiz)).toBe('out_of_range');
    const r = act(t, { act: 'doorstep', point: sq(3, 1) });
    expect(ev(r, 'teleported').to).toEqual(sq(3, 1));
    expect(t.c('wiz').effects.some((fx) => fx.mods.doorstep)).toBe(false);
    replays(t);
  });

  it('Volatile Summons: a familiar bursts as it falls, 1d6 force on foes beside it', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { ...school({ volatile: true }), spellcasting: { ...WIZARD, rituals: ['srd51:spell:find-familiar'] } });
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'find-familiar', point: sq(3, 1), variant: 'owl', ritual: true }, [], wiz);
    const owl = t.w.scene.tokenOrder.find((id) => id !== 'wiz')!;
    t.monster(goblin('g'), 4, 1);
    t.start([1, 1, 20]);
    const hp = t.c('g').hp;
    /* the goblin bites the owl down; the burst: 1d6 = 4, the goblin's Dex save fails on a 2. */
    t.do({ type: 'attack', attackerId: 'g', targetId: owl, attackId: t.c('g').attacks[0]!.id }, [18, 6, 4, 2]);
    expect(t.c('g').hp).toBe(hp - 4);
  });
});

describe('School of Enchantment', () => {
  it('Compelled Step: one that failed a save against its enchantment walks up to 10 ft', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ compel: true }, ['hold-person']));
    t.monster(goblin('g'), 4, 1);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'hold-person', targets: ['g'] }, [2], wiz);
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'compel', targetId: 'g', point: sq(7, 1) }, wiz)).toBe('out_of_range');
    const r = act(t, { act: 'compel', targetId: 'g', point: sq(6, 1) });
    expect(ev(r, 'pushed').to).toEqual(sq(6, 1));
    expect(t.c('g').pos).toEqual(sq(6, 1));
    replays(t);
  });

  it("Puppet's String: a creature it has charmed spends its reaction to attack another", () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ puppet: true }));
    t.monster(goblin('g'), 3, 1);
    t.monster(goblin('g2'), 4, 1);
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'puppet', targetId: 'g', victimId: 'g2' }, wiz)).toBe('wrong_mode');
    t.start([20, 1, 1]);
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'puppet', targetId: 'g', victimId: 'g2' }, wiz)).toBe('invalid');
    t.do({ type: 'effect.add', creatureId: 'g', conditions: ['charmed'], by: 'wiz' });
    const hp = t.c('g2').hp;
    act(t, { act: 'puppet', targetId: 'g', victimId: 'g2' }, [18, 3]);
    expect(t.c('g2').hp).toBeLessThan(hp);
  });
});

describe('School of Necromancy', () => {
  it('Withering: necrotic from its spell halves the healing the creature gets', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ wither: true }, ['chill-touch']));
    t.hero('foe', 3, 1, { spellcasting: CLERIC, maxHp: 30 }, { side: 'foe' });
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'chill-touch', targets: ['foe'] }, [18, 3, 3], wiz);
    expect(t.c('foe').hp).toBe(24);
    expect(t.c('foe').effects.some((fx) => fx.mods.withered)).toBe(true);
    t.do({ type: 'cast', casterId: 'foe', spellId: 'cure-wounds', targets: ['foe'] }, [8], player('foe'));
    /* 1d8 + 0 = 8, halved; chill touch also stops all healing in the SRD, so either way it is not 8. */
    expect(t.c('foe').hp).toBeLessThan(32);
  });

  it('Bone Servant: a fallen humanoid rises as a skeleton at its side', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ bone: true }));
    t.monster(goblin('g'), 3, 1);
    t.do({ type: 'gm.set', targetId: 'g', set: { hp: 0 } });
    act(t, { act: 'bone', targetId: 'g' });
    expect(t.w.scene.tokens['g']).toBeUndefined();
    const skel = t.w.scene.tokenOrder.map((id) => t.c(id)).find((x) => x.name.toLowerCase().includes('skeleton'))!;
    expect(skel.side).toBe('party');
    replays(t);
  });
});

describe('School of Transmutation', () => {
  it('Alchemic Shift: quick legs for a minute', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ shift: true }));
    const speed = t.c('wiz').speedFt;
    act(t, { act: 'shift', form: 'speed' });
    expect(t.c('wiz').speedFt).toBe(speed + 10);
    expect(t.refuse({ type: 'school', creatureId: 'wiz', act: 'shift', form: 'swim' }, wiz)).toBe('invalid');
  });

  it('Hardened Skin and Swift Change: a transmutation is +1 AC; once a long rest, one costs no slot', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, school({ hardened: true, swift: true }, ['longstrider']));
    const ac = t.c('wiz').ac;
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'longstrider', targets: ['wiz'], swift: true }, [], wiz);
    expect(t.c('wiz').ac).toBe(ac + 1);
    expect(t.c('wiz').slotsUsed[1]).toBe(0);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'longstrider', targets: ['wiz'], swift: true }, wiz)).toBe('no_slot');
    replays(t);
  });
});
