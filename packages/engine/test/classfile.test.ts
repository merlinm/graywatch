/* Classes uploaded to an account (docs/class-format.md): read, checked, reported, and played by the character rules. */

import { describe, expect, it } from 'vitest';
import {
  compileClassFile,
  decideCharacter,
  deriveSheet,
  emptyCharacter,
  SRD_CONTENT,
  withClasses,
  type CharacterBuild,
  type CharacterEvent,
  type CharacterIntent,
  type CharacterState,
  type ClassDef,
} from '../src';
import { scriptedRng } from '../src/rng';
import { ev, player, Table } from './helpers';

const LANTERN = {
  format: 'graywatch-class',
  version: 1,
  id: 'lanternbearer',
  name: 'Lanternbearer',
  summary: 'A warrior with a lantern of holy fire.',
  hitDie: 10,
  saves: ['wis', 'cha'],
  armor: ['light', 'medium', 'shield'],
  weapons: ['simple', 'martial'],
  tools: [],
  skills: { count: 2, from: ['athletics', 'insight', 'medicine', 'perception', 'religion', 'survival'] },
  equipment: [
    {
      choose: [
        { name: 'A longsword', items: ['srd51:weapon:longsword'] },
        { name: 'Any martial melee weapon', pick: 'weapons:martial-melee' },
      ],
    },
    { items: ['srd51:armor:chain-mail', { id: 'srd51:weapon:javelin', qty: 4 }] },
  ],
  resources: [{ id: 'lantern-charge', name: 'Lantern charges', per: 'long', max: { byLevel: { '1': 2, '5': 3 } } }],
  spellcasting: {
    ability: 'wis',
    progression: 'half-up',
    prepares: 'list',
    spells: ['srd51:spell:bless', 'srd51:spell:cure-wounds', 'srd51:spell:shield-of-faith', 'srd51:spell:lesser-restoration'],
  },
  levels: {
    '1': [
      {
        id: 'ward-strike',
        name: 'Ward Strike',
        text: 'Once on each of your turns, a melee weapon hit deals an extra 1d8 radiant.',
        auto: { weapon: { kind: 'melee', extra: { dice: '1d8', type: 'radiant', oncePerTurn: true } } },
      },
      {
        id: 'lantern-flare',
        name: 'Lantern Flare',
        text: 'Spend a charge: foes within 15 ft save or are blinded.',
        gm: { cost: 'action', spends: 'lantern-charge' },
      },
      {
        id: 'steady',
        name: 'Steady',
        text: 'Advantage on saves against being frightened.',
        auto: { saveAdvantage: { vs: 'frightened' }, skills: ['religion'] },
      },
    ],
    '2': [
      {
        id: 'lantern-style',
        name: 'Fighting style',
        text: 'Choose a fighting style.',
        choose: {
          count: 1,
          options: [
            { id: 'defense', name: 'Defense', text: '+1 AC in armor.', builtin: 'style-defense' },
            { id: 'beacon', name: 'Beacon', text: 'Allies near you are braver.', gm: {} },
          ],
        },
      },
    ],
    '5': [{ id: 'extra', name: 'Extra Attack', text: 'Two attacks.', builtin: 'extra-attack' }],
  },
  subclass: {
    level: 3,
    label: 'Lantern oath',
    options: [
      {
        id: 'embers',
        name: 'Oath of Embers',
        levels: { '3': [{ id: 'ember-ward', name: 'Ember Ward', text: 'Resistance to fire.', auto: { resist: ['fire'] } }] },
        spellcasting: { alwaysPrepared: { '3': ['srd51:spell:burning-hands'] } },
      },
    ],
  },
};

const compiled = () => {
  const r = compileClassFile(LANTERN, { accountId: 7 });
  if (!r.ok) throw new Error(JSON.stringify(r.report.problems));
  return r;
};

const build = (def: ClassDef): CharacterBuild => ({
  race: 'srd51:race:human',
  subrace: null,
  classId: def.id,
  background: 'srd51:background:acolyte',
  abilities: { method: 'standard-array', base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 } },
  choices: {
    'class/skills': ['athletics', 'perception'],
    'class/equip-1': ['o1'],
    'class@2/lantern-style': ['defense'],
    'class@3/subclass': ['embers'],
    'class@4/asi': ['abilities'],
    'class@4/asi=abilities/scores': ['wis', 'wis'],
  },
  details: { name: 'Ash' },
});

describe('an uploaded class', () => {
  it('reads the file, and reports what it plays and what goes to the GM', () => {
    const r = compiled();
    expect(r.key).toBe('lanternbearer');
    expect(r.def.id).toBe('home:7:lanternbearer');
    expect(r.report.problems).toEqual([]);
    expect(r.report.automated.map((a) => a.name)).toEqual(['Ward Strike', 'Steady', 'Defense', 'Extra Attack', 'Ember Ward']);
    expect(r.report.gm.map((a) => a.name)).toEqual(['Lantern Flare', 'Beacon']);
    expect(r.report.warnings).toEqual([]);
  });

  it('plays as a class: hit points, skills, gear, riders, resources, picks, subclass and half-up spellcasting', () => {
    const { def } = compiled();
    const content = withClasses(SRD_CONTENT, [def]);
    const one = deriveSheet(build(def), { levels: [{ classId: def.id, hp: 10 }], content });
    expect(one.errors).toEqual([]);
    const s1 = one.sheet;
    expect(s1.maxHp).toBe(12);
    expect(s1.skills.religion?.proficient).toBe(true);
    expect(s1.features.find((f) => f.id === 'lantern-charge')?.uses).toMatchObject({ max: 2, per: 'long' });
    expect(s1.features.find((f) => f.id === 'lantern-flare')).toMatchObject({ automated: false, gm: { cost: 'action', spends: 'lantern-charge' } });
    /* Half, rounded up: slots from 1st level. */
    expect(s1.spellcasting?.slots.slice(1, 3)).toEqual([2, 0]);
    expect(s1.attacks.find((a) => a.id === 'longsword')?.conditional).toEqual([expect.objectContaining({ dice: '1d8', type: 'radiant' })]);

    const five = Array.from({ length: 5 }, () => ({ classId: def.id, hp: 6 }));
    const r5 = deriveSheet(build(def), { levels: five, content });
    expect(r5.errors).toEqual([]);
    const s5 = r5.sheet;
    expect(s5.features.find((f) => f.id === 'lantern-charge')?.uses?.max).toBe(3);
    expect(s5.features.some((f) => f.id === 'style-defense')).toBe(true);
    expect(s5.resist).toContain('fire');
    expect(s5.spellcasting?.slots.slice(1, 4)).toEqual([4, 2, 0]);
    expect(s5.spellcasting?.spells).toContain('srd51:spell:burning-hands');
    expect(s5.attacksPerAction).toBe(2);
  });

  it('lists every problem with where it is, and makes no class', () => {
    const broken = {
      ...LANTERN,
      id: 'Bad Id',
      hitDie: 7,
      skills: { count: 2, from: ['athletics', 'juggling'] },
      levels: {
        '1': [
          { id: 'x', name: 'X', text: 'y', auto: { flying: true } },
          { id: 'z', name: 'Z', text: 'q', gm: { spends: 'nothing' } },
        ],
      },
    };
    const r = compileClassFile(broken, { accountId: 7 });
    expect(r.ok).toBe(false);
    expect(r.report.problems.map((p) => p.path)).toEqual(['id', 'hitDie', 'skills.from[1]', 'levels.1[0].auto.flying', 'levels.1[1].gm.spends']);
  });

  it('treats a built-in it does not know as With GM, with a warning', () => {
    const r = compileClassFile({ ...LANTERN, levels: { ...LANTERN.levels, '6': [{ id: 'q', name: 'Q', text: 'q', builtin: 'teleport' }] } }, { accountId: 7 });
    expect(r.ok).toBe(true);
    expect(r.report.warnings).toEqual([{ path: 'levels.6[0].builtin', message: 'Graywatch has no built-in "teleport": it is With GM' }]);
    expect(r.report.gm.map((g) => g.name)).toContain('Q');
  });

  it("is kept with the character as a snapshot, the owner's own only, and updated when the owner asks", () => {
    const { def } = compiled();
    let s: CharacterState = emptyCharacter('ch-1');
    const log: CharacterEvent[] = [];
    const go = (intent: CharacterIntent, homeClass?: ClassDef | null, actor = '7') => {
      const r = decideCharacter(s, intent, { actor: { userId: actor }, rng: scriptedRng([]), ...(homeClass !== undefined ? { homeClass } : {}) });
      if (!r.ok) return r.error;
      s = r.state;
      log.push(...r.events);
      return null;
    };
    go({ type: 'character.create', name: 'Ash' });
    expect(go({ type: 'character.useClass', classId: 'home:8:lanternbearer' }, { ...def, id: 'home:8:lanternbearer' })?.code).toBe('forbidden');
    expect(go({ type: 'character.useClass', classId: def.id }, null)?.code).toBe('invalid');
    expect(go({ type: 'character.useClass', classId: def.id }, def)).toBeNull();
    expect(go({ type: 'character.useClass', classId: def.id }, def)?.message).toMatch(/already has this version/);
    /* The draft save neither carries the class nor loses it, whatever the client sends. */
    const b = build(def);
    for (const c of deriveSheet({ ...b, classes: [def] }).choices)
      if (c.picked.length < c.count) {
        const had = new Set(Object.values(b.choices).flat());
        b.choices[c.id] = c.options
          .map((o) => (typeof o === 'string' ? o : o.id))
          .filter((o) => !had.has(o) && o !== 'common' && o !== 'religion' && o !== 'insight')
          .slice(0, c.count);
      }
    expect(go({ type: 'character.saveDraft', build: { ...b, classes: [] } })).toBeNull();
    expect(deriveSheet({ ...b, classes: [def] }).errors).toEqual([]);
    expect(log.at(-1)).toMatchObject({ type: 'draft.saved', errors: 0 });
    expect('classes' in (log.at(-1) as { build: CharacterBuild }).build).toBe(false);
    expect(s.build.classes?.map((c) => c.id)).toEqual([def.id]);
    expect(go({ type: 'character.finalize' })).toBeNull();
    expect(s.sheet!.maxHp).toBe(12);

    /* A newer version: the sheet follows. */
    const v2: ClassDef = { ...def, hitDie: 12 };
    expect(go({ type: 'character.useClass', classId: def.id }, v2)).toBeNull();
    expect(log.slice(-2).map((e) => e.type)).toEqual(['class.snapshot', 'character.edited']);
    expect(s.sheet!.maxHp).toBe(14);
    expect(s.build.classes).toEqual([v2]);

    /* A backup carries it back, for its owner only. */
    const backup = { status: s.status, build: s.build, rolled: s.rolled, sheet: s.sheet, levels: s.levels, live: s.live, reactionOrders: s.reactionOrders };
    s = emptyCharacter('ch-2');
    go({ type: 'character.create', name: 'Copy' }, undefined, '9');
    expect(go({ type: 'character.restore', character: backup }, undefined, '9')?.code).toBe('forbidden');
    s = emptyCharacter('ch-3');
    go({ type: 'character.create', name: 'Copy' });
    expect(go({ type: 'character.restore', character: backup })).toBeNull();
    expect(s.build.classes?.[0]?.hitDie).toBe(12);
  });

  it('uses a With GM feature at the table: its cost in combat, the uses it draws on, and a line in the log', () => {
    const { def } = compiled();
    const sheet = deriveSheet({ ...build(def), classes: [def] }, { levels: [{ classId: def.id, hp: 10 }] }).sheet;
    const t = new Table();
    t.hero('ana', 1, 1);
    t.w.characters.ana!.sheet!.features = sheet.features;
    const ana = player('ana');
    const flare = { type: 'feature.use', creatureId: 'ana', featureId: 'lantern-flare' } as const;
    expect(ev(t.do(flare, [], ana), 'feature.used')).toMatchObject({
      name: 'Lantern Flare',
      cost: 'none',
      spent: { amount: 1, of: 'Lantern charges' },
    });
    expect(t.c('ana').usesSpent?.['lantern-charge']).toBe(1);
    expect(t.refuse(flare, player('bob'))).toBe('forbidden');
    expect(t.refuse({ ...flare, featureId: 'ward-strike' }, ana)).toBe('invalid');

    t.start([15]);
    expect(ev(t.do(flare, [], ana), 'feature.used').cost).toBe('action');
    expect(t.c('ana').turn.actionUsed).toBe(true);
    expect(t.c('ana').usesSpent?.['lantern-charge']).toBe(2);
    expect(t.refuse(flare, ana)).toBe('no_action');
  });
});
