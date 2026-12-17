/* Classes uploaded to an account (docs/homebrew-format.md): read, checked, reported, and played by the character rules. */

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
    expect(s1.attacks.find((a) => a.id === 'longsword-2h')?.conditional).toEqual([expect.objectContaining({ dice: '1d8', type: 'radiant' })]);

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

  it('reads amounts, spell dice, uses that grow and roll tables', () => {
    const file = {
      ...LANTERN,
      levels: {
        ...LANTERN.levels,
        '2': [
          ...(LANTERN.levels['2'] ?? []),
          {
            id: 'kind-light',
            name: 'Kind Light',
            text: 'Healing spells heal more.',
            auto: { healBonus: { amount: { mod: 'wis', atLeast: 1 }, plusSpellLevel: true } },
          },
          { id: 'sear', name: 'Sear', text: 'Fire spells burn hotter.', auto: { spellDamage: { types: ['fire'], dice: '1d6' } } },
          {
            id: 'omen',
            name: 'Omen',
            text: 'Read the lantern smoke.',
            gm: {
              cost: 'bonus',
              spends: 'self',
              uses: { max: { byLevel: { '2': 1, '6': 2 } }, per: 'long' },
              roll: { dice: '1d4', table: { '1': 'Ill luck.', '2-3': 'Nothing clear.', '4': 'Good fortune.' } },
            },
          },
        ],
      },
    };
    const r = compileClassFile(file, { accountId: 7 });
    if (!r.ok) throw new Error(JSON.stringify(r.report.problems));
    expect(r.report.warnings).toEqual([]);
    const content = withClasses(SRD_CONTENT, [r.def]);
    const at = (n: number) => deriveSheet(build(r.def), { levels: Array.from({ length: n }, () => ({ classId: r.def.id, hp: 6 })), content }).sheet;
    const s2 = at(2);
    /* Wis 13 + human 1 = 14: +2. */
    expect(s2.traits?.healBonuses).toEqual([{ bonus: 2, plusSpellLevel: true, source: 'Kind Light' }]);
    expect(s2.traits?.spellDamage).toEqual([expect.objectContaining({ dice: '1d6', types: ['fire'], bonus: 0 })]);
    expect(s2.features.find((f) => f.id === 'omen')?.uses?.max).toBe(1);
    expect(at(6).features.find((f) => f.id === 'omen')?.uses?.max).toBe(2);

    const gaps = compileClassFile(
      {
        ...file,
        levels: { ...file.levels, '2': [{ id: 'x', name: 'X', text: 'x', gm: { roll: { dice: '1d6', table: { '1-2': 'a', '2': 'b', '5': 'c' } } } }] },
      },
      { accountId: 7 },
    );
    expect(gaps.report.problems.map((p) => p.message)).toEqual(['2 is in two rows', 'nothing for 3-4', 'nothing for 6']);

    /* At the table: the heal, the dice, the roll. */
    const t = new Table();
    t.hero('ana', 1, 1, { hp: 3 });
    const ana = t.w.characters.ana!;
    ana.sheet!.features = s2.features;
    ana.sheet!.traits = s2.traits!;
    ana.sheet!.spellcasting = {
      ability: 'wis',
      saveDc: 12,
      attackBonus: 4,
      slots: [0, 2],
      spells: ['srd51:spell:cure-wounds', 'srd51:spell:burning-hands'],
      casterLevel: 1,
    } as never;
    const p = player('ana');
    /* 1d8 + 2 + slot 1. */
    expect(ev(t.do({ type: 'cast', casterId: 'ana', spellId: 'cure-wounds', targets: ['ana'] }, [5], p), 'hp.healed')).toMatchObject({ amount: 5 + 3 });
    const used = ev(t.do({ type: 'feature.use', creatureId: 'ana', featureId: 'omen' }, [4], p), 'feature.used');
    expect(used.rolled).toEqual({ dice: '1d4', rolls: [4], total: 4, text: 'Good fortune.' });
    expect(t.refuse({ type: 'feature.use', creatureId: 'ana', featureId: 'omen' }, p)).toBe('invalid');
  });

  it('attacks with another ability, and gives natural weapons their own ability, range and rider', () => {
    const file = {
      ...LANTERN,
      levels: {
        ...LANTERN.levels,
        '1': [
          ...LANTERN.levels['1'],
          { id: 'wise-hands', name: 'Wise Hands', text: 'Martial weapons with Wisdom.', auto: { weapon: { needs: ['martial'], ability: 'wis' } } },
          {
            id: 'if-clever',
            name: 'If Clever',
            text: 'Melee weapons with Intelligence, if better.',
            auto: { weapon: { kind: 'melee', ability: 'int', ifHigher: true } },
          },
          {
            id: 'spark',
            name: 'Spark',
            text: 'Throw a spark.',
            auto: { natural: { id: 'spark', name: 'Spark', dice: '1d6', type: 'fire', ability: 'wis', rangeFt: 60, riders: { damage: 1 } } },
          },
        ],
      },
    };
    const r = compileClassFile(file, { accountId: 7 });
    if (!r.ok) throw new Error(JSON.stringify(r.report.problems));
    expect(r.report.warnings).toEqual([]);
    const s = deriveSheet(build(r.def), { levels: [{ classId: r.def.id, hp: 10 }], content: withClasses(SRD_CONTENT, [r.def]) }).sheet;
    const att = (id: string) => s.attacks.find((a) => a.id === id)!;
    /* Str 16 (+3), Wis 14 (+2), Int 9 (-1), proficiency +2: Wisdom in place of Strength; Intelligence is not higher. */
    /* The longsword in both hands (the off hand is free). */
    expect(att('longsword-2h')).toMatchObject({ ability: 'wis', toHit: 4 });
    expect(att('longsword-2h').damage[0]!.bonus).toBe(2);
    expect(att('spark')).toMatchObject({ kind: 'ranged', ability: 'wis', toHit: 4, rangeFt: [60, 240] });
    expect(att('spark').damage[0]).toMatchObject({ dice: '1d6', bonus: 3, type: 'fire' });
  });

  it('trades a pick for another as the class levels, from options of the level it has reached', () => {
    const trick = (id: string, minLevel?: number) => ({ id, name: id.toUpperCase(), text: `The ${id} trick.`, gm: {}, ...(minLevel ? { minLevel } : {}) });
    const file = {
      ...LANTERN,
      levels: {
        ...LANTERN.levels,
        '1': [
          ...LANTERN.levels['1'],
          {
            id: 'tricks',
            name: 'Tricks',
            text: 'Learn tricks.',
            choose: { count: { byLevel: { '1': 1, '3': 2 } }, swap: 'on-level', options: [trick('a'), trick('b'), trick('c', 3)] },
          },
        ],
      },
    };
    const r = compileClassFile(file, { accountId: 7 });
    if (!r.ok) throw new Error(JSON.stringify(r.report.problems));
    expect(r.report.warnings).toEqual([]);
    expect(r.report.gm.filter((g) => ['A', 'B', 'C'].includes(g.name)).map((g) => [g.name, g.level])).toEqual([
      ['A', 1],
      ['B', 1],
      ['C', 3],
    ]);
    const def = r.def;
    let s: CharacterState = emptyCharacter('ch-1');
    const go = (intent: CharacterIntent) => {
      const x = decideCharacter(s, intent, { actor: { userId: '7' }, rng: scriptedRng([]), homeClass: def });
      if (!x.ok) return x.error.message;
      s = x.state;
      return null;
    };
    go({ type: 'character.create', name: 'Ash' });
    go({ type: 'character.useClass', classId: def.id });
    const b: CharacterBuild = { ...build(def), choices: { ...build(def).choices, 'class/tricks': ['a'] } };
    for (const c of deriveSheet({ ...b, classes: [def] }).choices)
      if (c.picked.length < c.count) {
        const had = new Set(Object.values(b.choices).flat());
        b.choices[c.id] = c.options
          .map((o) => o.id)
          .filter((o) => !had.has(o) && o !== 'common' && o !== 'religion' && o !== 'insight')
          .slice(0, c.count);
      }
    expect(go({ type: 'character.saveDraft', build: b })).toBeNull();
    expect(go({ type: 'character.finalize' })).toBeNull();
    /* Not yet at 3rd level: C is not offered. */
    const up = (swap: { choice: string; from: string; to: string }) =>
      go({ type: 'character.levelUp', choices: b.choices, hp: 'average', swap } as CharacterIntent);
    expect(up({ choice: 'class/tricks', from: 'a', to: 'c' })).toMatch(/not an option/);
    expect(up({ choice: 'class/skills', from: 'athletics', to: 'insight' })).toMatch(/not one Lanternbearer trades/);
    expect(up({ choice: 'class/tricks', from: 'a', to: 'b' })).toBeNull();
    expect(s.build.choices['class/tricks']).toEqual(['b']);
    expect(s.sheet!.features.some((f) => f.id === 'b')).toBe(true);
    /* At 3rd level, C: a new pick, and a trade of the old one. */
    expect(
      go({ type: 'character.levelUp', choices: { 'class@3/tricks-3': ['c'] }, hp: 'average', swap: { choice: 'class/tricks', from: 'b', to: 'a' } }),
    ).toBeNull();
    expect(
      s
        .sheet!.features.filter((f) => ['a', 'b', 'c'].includes(f.id))
        .map((f) => f.id)
        .sort(),
    ).toEqual(['a', 'c']);
  });
  it("casts with its subclass's own spellcasting, once that subclass is chosen", () => {
    const { spellcasting: _drop, ...plain } = LANTERN; /* eslint-disable-line @typescript-eslint/no-unused-vars */
    const file = {
      ...plain,
      subclass: {
        ...LANTERN.subclass,
        options: [
          {
            id: 'embers',
            name: 'Oath of Embers',
            levels: { '3': [{ id: 'ember-ward', name: 'Ember Ward', text: 'Resistance to fire.', auto: { resist: ['fire'] } }] },
            spellcasting: { ability: 'int', progression: 'third', prepares: 'known', list: 'wizard', cantrips: { '3': 2 }, known: { '3': 3, '4': 4 } },
          },
          { id: 'ash', name: 'Oath of Ash', levels: { '3': [{ id: 'ash-skin', name: 'Ash Skin', text: 'Tough.', gm: {} }] } },
        ],
      },
    };
    const r = compileClassFile(file, { accountId: 7 });
    if (!r.ok) throw new Error(JSON.stringify(r.report.problems));
    expect(r.report.warnings).toEqual([]);
    const def = r.def;
    expect(def.spellcasting).toBeUndefined();
    expect(def.subclassCasting?.embers?.list).toBe('wizard');
    const four = Array.from({ length: 4 }, () => ({ classId: def.id, hp: 6 }));
    const b = build(def);
    const d = deriveSheet({ ...b, classes: [def] }, { levels: four });
    expect(d.choices.map((c) => c.id)).toEqual(
      expect.arrayContaining(['class@3/subclass=embers/cantrips-3', 'class@3/subclass=embers/spells-3', 'class@4/embers-spells-4']),
    );
    b.choices['class@3/subclass=embers/cantrips-3'] = ['srd51:spell:fire-bolt', 'srd51:spell:light'];
    b.choices['class@3/subclass=embers/spells-3'] = ['srd51:spell:shield', 'srd51:spell:sleep', 'srd51:spell:magic-missile'];
    b.choices['class@4/embers-spells-4'] = ['srd51:spell:burning-hands'];
    const got = deriveSheet({ ...b, classes: [def] }, { levels: four });
    expect(got.errors).toEqual([]);
    expect(got.sheet.spellcasting?.slots.slice(1, 3)).toEqual([3, 0]);
    expect(got.sheet.spellcasting?.spells).toEqual(expect.arrayContaining(['srd51:spell:fire-bolt', 'srd51:spell:sleep', 'srd51:spell:burning-hands']));
    /* The other oath casts nothing. */
    const ash = { ...build(def), choices: { ...build(def).choices, 'class@3/subclass': ['ash'] } };
    expect(deriveSheet({ ...ash, classes: [def] }, { levels: four }).sheet.spellcasting ?? null).toBeNull();
  });

  it('brings a companion: its numbers from the owner, its turn and costs, and saves for the GM', () => {
    const hound = {
      id: 'forge-hound',
      name: 'Forge hound',
      size: 'medium',
      kind: 'construct',
      ac: { base: 13, pb: 1 },
      hp: { base: 2, mod: 'int', perLevel: 5 },
      speedFt: 40,
      abilities: { str: 14, dex: 12, con: 14, int: 4, wis: 10, cha: 6 },
      saves: ['dex', 'con'],
      immune: ['poison'],
      conditionImmune: ['charmed'],
      attacks: [
        { id: 'bite', name: 'Bite', kind: 'melee', toHit: 'spell', dice: '1d8', plus: { pb: 1 }, type: 'piercing' },
        { id: 'breath', name: 'Hot breath', kind: 'ranged', rangeFt: 15, dice: '2d6', type: 'fire', save: { ability: 'dex', dc: 'spell', half: true } },
      ],
      turn: 'owner-turn',
      actCost: 'bonus',
      summon: { when: 'rest' },
      rebuild: { cost: 'action', spends: 'spell-slot' },
    };
    const file: { levels: Record<string, unknown[]> } = structuredClone(LANTERN);
    file.levels['1'] = [...file.levels['1']!, { id: 'hound', name: 'Forge Hound', text: 'A metal hound that follows you.', companion: hound }];
    const r = compileClassFile(file, { accountId: 7 });
    if (!r.ok) throw new Error(JSON.stringify(r.report.problems));
    expect(r.report.automated.find((a) => a.name === 'Forge Hound')?.how).toContain("its attacks cost the owner's bonus action");
    expect(r.report.gm.map((a) => a.name)).toContain('Forge hound: Hot breath');
    expect(r.report.companions).toEqual([
      expect.objectContaining({
        level: 1,
        feature: 'Forge Hound',
        name: 'Forge hound',
        kind: 'medium construct',
        ac: '13 + proficiency bonus',
        hp: '2 + Int + 5 per level',
        speed: '40 ft',
        attacks: ['Bite: your spell attack to hit, 1d8 + proficiency bonus piercing', 'Hot breath: Dex save (DC your spell save DC), 2d6 fire, half on a save'],
      }),
    ]);
    expect(r.report.companions![0]!.notes).toContain('You move it in your turn; its attacks spend your bonus action.');
    const content = withClasses(SRD_CONTENT, [r.def]);
    /* Human: Int 9 (-1), Wis 14 (+2); proficiency +2. */
    const s1 = deriveSheet(build(r.def), { levels: [{ classId: r.def.id, hp: 10 }], content }).sheet;
    const c1 = s1.companions![0]!;
    expect(c1).toMatchObject({
      id: 'forge-hound',
      featureId: 'hound',
      turn: 'owner-turn',
      actCost: 'bonus',
      summon: { when: 'rest', cost: 'none' },
      lasts: null,
    });
    expect(c1.stats).toMatchObject({ ac: 15, maxHp: 6, speedFt: 40, sizeFt: 5, initiativeBonus: 1 });
    expect(c1.stats.attacks[0]).toMatchObject({ id: 'bite', toHit: 4 });
    expect(c1.gmAttacks).toEqual([expect.stringContaining('Hot breath')]);
    /* 5th level: Wis 16 after the 4th-level increase (+3), proficiency +3. */
    const five = Array.from({ length: 5 }, () => ({ classId: r.def.id, hp: 6 }));
    const c5 = deriveSheet(build(r.def), { levels: five, content }).sheet.companions![0]!;
    expect(c5.stats).toMatchObject({ ac: 16, maxHp: 26 });
    expect(c5.stats.attacks[0]).toMatchObject({ toHit: 6 });

    const own: { levels: Record<string, unknown[]> } = structuredClone(file);
    own.levels['1'] = [...LANTERN.levels['1'], { id: 'hound', name: 'Forge Hound', text: 'x', companion: { ...hound, turn: 'own-turn' } }];
    const bad = compileClassFile(own, { accountId: 7 });
    expect(bad.ok).toBe(false);
    expect(bad.report.problems.map((p) => p.path)).toContain('levels.1[3].companion.actCost');
  });
});
