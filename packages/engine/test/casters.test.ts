/* Bard, druid, paladin, ranger, sorcerer and warlock: spells known, half casters, pact magic. */

import { describe, expect, it } from 'vitest';
import { classIntro, deriveSheet, maxClassLevel, progression, SRD_CONTENT, type CharacterBuild, type OriginalSubclass } from '../src/character';
import originalSubclasses from '../src/content/original/subclasses.json';
import { decideCharacter, emptyCharacter, monster, monsterInit, type CharacterEvent, type CharacterIntent, type CharacterState } from '../src';
import { scriptedRng } from '../src/rng';
import { ev, Table, WIZARD } from './helpers';

const levels = (classId: string, n: number) => Array.from({ length: n }, () => ({ classId, hp: 5 }));
const sp = (...ids: string[]) => ids.map((id) => `srd51:spell:${id}`);
const C = (name: string) => `srd51:class:${name}`;

const build = (classId: string, choices: Record<string, string[]> = {}, base?: CharacterBuild['abilities']): CharacterBuild => ({
  race: 'srd51:race:human',
  subrace: null,
  classId,
  background: 'srd51:background:acolyte',
  abilities: base ?? { method: 'standard-array', base: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 } },
  choices: { 'background/languages': ['elvish', 'giant'], 'race/language': ['dwarvish'], ...choices },
  details: { name: 'Wren' },
});

/*
 * Makes every choice a class offers up to `level`, taking the first options
 * that don't repeat a pick or a proficiency already held, until nothing is
 * pending. Proves each class can be built to 12th level as the content stands.
 */
function autoBuild(
  classId: string,
  level: number,
  subclass?: string,
  base?: CharacterBuild['abilities'],
  more: Partial<CharacterBuild> = {},
): ReturnType<typeof deriveSheet> {
  const b = { ...build(classId, {}, base), ...more };
  const opts = { levels: levels(classId, level) };
  const shun = new Set<string>();
  for (let round = 0; round < 60; round++) {
    const r = deriveSheet(b, opts);
    /* A pick whose own grants clash (an invocation's skill already held): drop it and pick again without it. */
    for (const e of r.errors) {
      /* The pick itself (a metamagic a subclass already gave), or the pick a nested choice hangs from. */
      const m = b.choices[e.path]?.includes(e.option ?? '') ? ['', e.path, e.option!] : /^(.*)=([^=/]+)\/?[^=]*$/.exec(e.path);
      if (!e.option || !m || !b.choices[m[1]!]?.includes(m[2]!)) continue;
      shun.add(`${m[1]}:${m[2]}`);
      b.choices[m[1]!] = b.choices[m[1]!]!.filter((x) => x !== m[2]);
    }
    const open = r.pending.filter((p) => p.options.length);
    if (!open.length) return r;
    const used = new Set([
      ...Object.values(b.choices).flat(),
      ...Object.keys(r.sheet.skills).filter((s) => r.sheet.skills[s]!.proficient),
      ...r.sheet.languages,
      ...r.sheet.tools,
    ]);
    /* Features had, or picked this round: an invocation or metamagic is not taken twice. */
    const feats = new Set(r.sheet.features.map((f) => f.id));
    for (const p of open) {
      /* Expertise picks among skills already held: only another expertise pick rules one out. */
      const taken =
        p.kind === 'expertise'
          ? new Set(
              Object.entries(b.choices)
                .filter(([k]) => k.endsWith('/expertise'))
                .flatMap(([, v]) => v),
            )
          : used;
      const fresh = ['skill', 'language', 'tool', 'tool-or-language', 'cantrip', 'spell', 'expertise'].includes(p.kind);
      if (subclass && p.options.some((o) => o.id === subclass)) {
        b.choices[p.id] = [subclass];
        continue;
      }
      b.choices[p.id] = p.options
        .filter((o) => (!fresh || !taken.has(o.id)) && !(o.feature && feats.has(o.feature)) && !shun.has(`${p.id}:${o.id}`))
        .slice(0, p.count)
        .map((o) => o.id);
      for (const id of b.choices[p.id]!) {
        const f = p.options.find((o) => o.id === id)?.feature;
        if (f) feats.add(f);
      }
      for (const id of b.choices[p.id]!) used.add(id);
    }
  }
  throw new Error(`${classId}: choices never settle: ${JSON.stringify(deriveSheet(b, opts).pending.map((p) => [p.id, p.picked, p.options.length]))}`);
}

describe('the SRD classes', () => {
  it('has all twelve', () => {
    expect(SRD_CONTENT.classes.map((c) => c.name)).toEqual([
      'Barbarian',
      'Bard',
      'Cleric',
      'Druid',
      'Fighter',
      'Monk',
      'Paladin',
      'Ranger',
      'Rogue',
      'Sorcerer',
      'Warlock',
      'Wizard',
    ]);
  });

  for (const name of ['bard', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock'])
    it(`builds a ${name} from 1st to 12th level`, () => {
      for (const n of [1, 2, 3, 5, 11, 12]) {
        const r = autoBuild(C(name), n);
        expect(r.errors, `${name} ${n}`).toEqual([]);
        expect(r.complete, `${name} ${n}`).toBe(true);
      }
    });
});

describe('spells known', () => {
  it('a bard casts what it knows, learns more each level, and takes Magical Secrets from any list', () => {
    const one = autoBuild(C('bard'), 1).sheet;
    expect(one.casting).toMatchObject({ prepares: 'known', maxSpellLevel: 1, preparable: [], preparedMax: 4 });
    expect(one.casting!.prepared).toHaveLength(4);
    expect(one.spellcasting!.spells).toEqual(expect.arrayContaining(one.casting!.prepared));
    /* Bardic Inspiration: Charisma 16 (+3) uses. */
    expect(one.features.find((f) => f.id === 'bardic-inspiration')?.uses).toEqual({ max: 3, per: 'long' });

    const ten = autoBuild(C('bard'), 10);
    const secrets = ten.choices.find((c) => c.id === 'class@10/secrets')!;
    expect(secrets.options.map((o) => o.id)).toEqual(expect.arrayContaining(sp('fireball', 'cure-wounds', 'eldritch-blast')));
    /* 12 from the table, 2 Magical Secrets, and the College of Lore's 2 more. */
    expect(ten.sheet.casting!.prepared).toHaveLength(16);
    expect(ten.sheet.features.find((f) => f.id === 'bardic-inspiration')?.uses).toEqual({ max: 3, per: 'short' });
  });

  it('Jack of All Trades adds half proficiency to checks without it, initiative included', () => {
    const two = autoBuild(C('bard'), 2).sheet;
    /* Dex 15 (+2), proficiency 2: +1 more. */
    expect(two.initiative).toBe(3);
    const untrained = Object.values(two.skills).find((s) => !s.proficient && s.ability === 'int')!;
    expect(untrained.bonus).toBe(0 + 1);
  });

  it('Remarkable Athlete: half proficiency, rounded up, on Strength, Dexterity and Constitution checks without it', () => {
    const six = autoBuild(C('fighter'), 6).sheet;
    const seven = autoBuild(C('fighter'), 7).sheet;
    expect(seven.features.some((f) => f.id === 'remarkable-athlete')).toBe(true);
    /* Proficiency 3 at both levels: +2 (rounded up) from 7th, initiative included; not on Intelligence checks. */
    expect(seven.initiative - six.initiative).toBe(2);
    const untrained = (sh: typeof six, a: string) => Object.entries(sh.skills).find(([, s]) => !s.proficient && s.ability === a)!;
    const [athletic] = untrained(seven, 'str');
    expect(seven.skills[athletic]!.bonus - six.skills[athletic]!.bonus).toBe(2);
    const [learned] = untrained(seven, 'int');
    expect(seven.skills[learned]!.bonus - six.skills[learned]!.bonus).toBe(0);
  });

  it('a repeated spell is refused, in words for a class that knows its spells', () => {
    const b = build(C('sorcerer'), {
      'class/origin': ['draconic'],
      'class/origin=draconic/ancestor': ['red'],
      'class/spells': sp('magic-missile', 'shield'),
      'class@2/spells': sp('shield'),
    });
    const r = deriveSheet(b, { levels: levels(C('sorcerer'), 2) });
    expect(r.errors.map((e) => e.message)).toContain('you already know Shield: pick another spell');
  });

  it('a ranger has no spells at 1st level and learns two at 2nd', () => {
    expect(autoBuild(C('ranger'), 1).sheet.casting).toBeNull();
    const two = autoBuild(C('ranger'), 2).sheet;
    expect(two.casting).toMatchObject({ prepares: 'known', maxSpellLevel: 1 });
    expect(two.casting!.prepared).toHaveLength(2);
    expect(two.spellcasting!.slots.slice(0, 3)).toEqual([0, 2, 0]);
    expect(autoBuild(C('ranger'), 5).sheet.attacksPerAction).toBe(2);
  });
});

describe('half casters that prepare', () => {
  it('a paladin prepares Charisma + half its level, keeps its oath spells prepared, and lays on hands', () => {
    expect(autoBuild(C('paladin'), 1).sheet.casting).toBeNull();
    const five = autoBuild(C('paladin'), 5).sheet;
    expect(five.spellcasting!.slots.slice(0, 4)).toEqual([0, 4, 2, 0]);
    /* Cha 16 (+3) + 2. */
    expect(five.casting).toMatchObject({ prepares: 'list', maxSpellLevel: 2, preparedMax: 5 });
    expect(five.casting!.always).toEqual(sp('protection-from-evil-and-good', 'sanctuary', 'lesser-restoration', 'zone-of-truth'));
    expect(five.features.find((f) => f.id === 'lay-on-hands')?.uses).toEqual({ max: 5, per: 'long' });
    /* House rule: a touch a paladin level, healing the level and twice the Wisdom modifier. */
    expect(five.traits?.layOnHands).toEqual({
      uses: 5,
      heal: Math.max(1, 5 + Math.floor((five.abilities.wis - 10) / 2) + Math.floor((five.abilities.cha - 10) / 2)),
    });
    expect(five.features.find((f) => f.id === 'divine-sense')?.uses).toEqual({ max: 4, per: 'long' });
    expect(five.attacksPerAction).toBe(2);
  });
});

describe('druid circles', () => {
  it('a Circle of the Land druid has its land’s spells always prepared', () => {
    const b = build(
      C('druid'),
      {
        'class/skills': ['nature', 'survival'],
        'class/cantrips': sp('druidcraft', 'produce-flame'),
        'class/equip-1': ['shield'],
        'class/equip-2': ['scimitar'],
        'class@2/circle': ['land-forest'],
        'class@2/circle=land-forest/cantrips': sp('shillelagh'),
      },
      { method: 'standard-array', base: { str: 8, dex: 14, con: 13, int: 10, wis: 15, cha: 12 } },
    );
    const r = deriveSheet(b, { levels: levels(C('druid'), 3) });
    expect(r.errors).toEqual([]);
    expect(r.complete).toBe(true);
    expect(r.sheet.subclass).toBe('Circle of the Land (Forest)');
    expect(r.sheet.casting!.always).toEqual(sp('barkskin', 'spider-climb'));
    expect(r.sheet.casting!.preparable).toContain('srd51:spell:moonbeam');
    expect(r.sheet.features.find((f) => f.id === 'wild-shape')?.uses).toEqual({ max: 2, per: 'short' });
  });
});

describe('sorcerer', () => {
  it('a draconic sorcerer has AC 13 + Dex unarmored and an extra hit point a level', () => {
    const plain = autoBuild(C('sorcerer'), 3).sheet;
    expect(plain.subclass).toBe('Draconic Bloodline');
    /* Dex 15 (+2). */
    expect(plain.ac).toMatchObject({ value: 15 });
    expect(plain.ac.breakdown).toMatch(/Draconic Resilience/);
    /* d6 6 + 2 levels of 5, + (Con 14 +2, +1) x 3. */
    expect(plain.maxHp).toBe(6 + 10 + 9);
    expect(plain.features.find((f) => f.id === 'font-of-magic')?.uses).toEqual({ max: 3, per: 'long' });
  });
});

describe('warlock', () => {
  it('pact slots are all one level, and the patron adds spells to learn', () => {
    const one = autoBuild(C('warlock'), 1);
    expect(one.sheet.spellcasting!.slots.slice(0, 2)).toEqual([0, 1]);
    const known = one.choices.find((c) => c.id === 'class/spells')!;
    expect(known.options.map((o) => o.id)).toEqual(expect.arrayContaining(sp('burning-hands', 'command', 'hellish-rebuke')));
    const five = autoBuild(C('warlock'), 5).sheet;
    expect(five.spellcasting!.slots).toEqual([0, 0, 0, 2, 0, 0, 0, 0, 0, 0]);
    expect(five.casting).toMatchObject({ pact: true, maxSpellLevel: 3 });
    const eleven = autoBuild(C('warlock'), 11).sheet;
    /* The Mystic Arcanum spell is known though there is no 6th-level slot. */
    const arcanum = eleven.casting!.prepared.filter((id) => SRD_CONTENT.spells.find((s) => s.id === id)!.level === 6);
    expect(arcanum).toHaveLength(1);
  });

  it('each pact boon reads as what its feature does', () => {
    const pact = autoBuild(C('warlock'), 3).choices.find((c) => c.id.endsWith('/pact'))!;
    expect(pact.options.map((o) => o.id)).toEqual(['chain', 'blade', 'tome']);
    for (const o of pact.options) expect(o.note?.length).toBeGreaterThan(40);
  });

  it('Pact of the Blade and its invocations, spells features grant, and Mystic Arcanum read as what they do', () => {
    const twelve = autoBuild(C('warlock'), 12, 'fiend');
    const choices = Object.fromEntries(twelve.choices.map((c) => [c.id, c.picked]));
    Object.assign(choices, {
      'class@3/pact': ['blade'],
      'class@2/invocations': ['armor-of-shadows', 'eldritch-spear'],
      'class@5/invocations': ['thirsting-blade'],
      'class@7/invocations': ['repelling-blast'],
      'class@9/invocations': ['one-with-shadows'],
      'class@12/invocations': ['lifedrinker'],
    });
    const d = deriveSheet({ ...build(C('warlock')), choices }, { levels: levels(C('warlock'), 12) });
    expect(d.errors).toEqual([]);
    const sh = d.sheet;
    /* The Blade: every martial melee weapon; two attacks; Charisma in necrotic on each melee weapon hit. */
    expect(sh.weaponProf).toEqual(expect.arrayContaining(['srd51:weapon:longsword', 'srd51:weapon:greatsword']));
    expect(sh.features.find((f) => f.id === 'invocation-thirsting-blade')?.data).toMatchObject({ attacksPerAction: 2 });
    expect(sh.features.find((f) => f.id === 'invocation-lifedrinker')?.data).toMatchObject({ weapon: { kind: 'melee', damage: 'cha' } });
    /* Armor of Shadows: Mage Armor at will, on itself; Mystic Arcanum once a long rest; both with no slot. */
    expect(sh.spellcasting!.grants![sp('mage-armor')[0]!]).toMatchObject({ free: true, per: null, self: true });
    expect(sh.spellcasting!.grants![sp('circle-of-death')[0]!]).toMatchObject({ source: 'Mystic Arcanum', free: true, per: 'long' });
    expect(sh.traits).toMatchObject({
      spellRange: { spells: sp('eldritch-blast'), ft: 300 },
      repel: { spells: sp('eldritch-blast'), ft: 10 },
      shadowMerge: true,
    });
    /* Pact of the Tome: three cantrips from any class's list. */
    const t3 = autoBuild(C('warlock'), 3, 'fiend', undefined, {
      choices: { 'background/languages': ['elvish', 'giant'], 'race/language': ['dwarvish'], 'class@3/pact': ['tome'] },
    });
    const book = t3.choices.find((c) => c.id.startsWith('class@3/pact=tome'))!;
    expect(book).toMatchObject({ count: 3 });
    expect(book.options.map((o) => o.id)).toEqual(expect.arrayContaining(sp('sacred-flame', 'fire-bolt', 'druidcraft')));
    expect(t3.sheet.cantrips).toEqual(expect.arrayContaining(book.picked));
  });

  it('an invocation already picked at an earlier level is marked and refused when picked again', () => {
    const five = autoBuild(C('warlock'), 5);
    const inv = five.choices.filter((c) => c.kind === 'option' && c.options.some((o) => o.feature === 'invocation-beast-speech'));
    expect(inv.length).toBeGreaterThan(1);
    const [first, later] = [inv[0]!, inv[inv.length - 1]!];
    const choices = Object.fromEntries(five.choices.map((c) => [c.id, c.picked]));
    choices[first.id] = ['beast-speech', ...first.picked.filter((x) => x !== 'beast-speech')].slice(0, first.count);
    choices[later.id] = ['beast-speech', ...later.picked.filter((x) => x !== 'beast-speech')].slice(0, later.count);
    const d = deriveSheet({ ...build(C('warlock')), choices }, { levels: levels(C('warlock'), 5) });
    expect(d.errors).toContainEqual(
      expect.objectContaining({ path: later.id, option: 'beast-speech', message: expect.stringMatching(/already have Beast Speech/) }),
    );
  });

  it('pact slots come back on a short rest', () => {
    let s: CharacterState = emptyCharacter('ch-1');
    const log: CharacterEvent[] = [];
    const go = (intent: CharacterIntent) => {
      const r = decideCharacter(s, intent, { actor: { userId: 'u-owner' }, rng: scriptedRng([]) });
      if (!r.ok) throw new Error(r.error.message);
      s = r.state;
      log.push(...r.events);
    };
    go({ type: 'character.create', name: 'Wren' });
    const one = autoBuild(C('warlock'), 1);
    go({ type: 'character.saveDraft', build: { ...build(C('warlock')), choices: Object.fromEntries(one.choices.map((c) => [c.id, c.picked])) } });
    go({ type: 'character.finalize' });
    go({ type: 'character.resource', resource: 'slot:1', used: 1 });
    expect(s.live!.slotsUsed![1]).toBe(1);
    go({ type: 'character.rest', kind: 'short' });
    expect(s.live!.slotsUsed![1]).toBe(0);
  });

  it('known spells can be changed at any time, for anything the slots reach now', () => {
    let s: CharacterState = emptyCharacter('ch-1');
    const go = (intent: CharacterIntent) => {
      const r = decideCharacter(s, intent, { actor: { userId: 'u-owner' }, rng: scriptedRng([]) });
      if (!r.ok) return r.error.message;
      s = r.state;
      return null;
    };
    go({ type: 'character.create', name: 'Wren' });
    const one = autoBuild(C('warlock'), 1);
    go({ type: 'character.saveDraft', build: { ...build(C('warlock')), choices: Object.fromEntries(one.choices.map((c) => [c.id, c.picked])) } });
    go({ type: 'character.finalize' });
    const [first, second] = s.sheet!.casting!.prepared;
    const swap = (to: string[]) => go({ type: 'character.chooseSpells', choices: { 'class/spells': to } });
    expect(swap(['srd51:spell:hellish-rebuke', second!])).toBeNull();
    expect(s.sheet!.casting!.prepared).toEqual(expect.arrayContaining(['srd51:spell:hellish-rebuke', second!]));
    expect(s.sheet!.casting!.prepared).not.toContain(first);
    expect(swap([second!, second!])).toMatch(/chosen twice|already know/);
    expect(swap([second!])).toMatch(/choose 2/);
    expect(go({ type: 'character.chooseSpells', choices: { 'class/cantrips': [] } })).toMatch(/not a spell choice/);
    /* 2nd-level spells are beyond a 1st-level warlock's slots. */
    expect(swap(['srd51:spell:hold-person', second!])).toMatch(/is not an option/);
    expect(swap(['srd51:spell:hellish-rebuke', second!])).toMatch(/nothing changes/);
    expect(swap([first!, second!])).toBeNull();

    /* A 1st-level pick, seen at 5th level, may become a 3rd-level spell (the Fiend's Fireball). */
    const five = deriveSheet(
      { ...build(C('warlock')), choices: Object.fromEntries(one.choices.map((c) => [c.id, c.picked])) },
      { levels: levels(C('warlock'), 5) },
    );
    expect(five.choices.find((c) => c.id === 'class/spells')!.options.map((o) => o.id)).toContain('srd51:spell:fireball');
  });

  it('a class that prepares its spells does not change them that way', () => {
    let s: CharacterState = emptyCharacter('ch-1');
    const go = (intent: CharacterIntent) => {
      const r = decideCharacter(s, intent, { actor: { userId: 'u-owner' }, rng: scriptedRng([]) });
      if (r.ok) s = r.state;
      return r.ok ? null : r.error.message;
    };
    go({ type: 'character.create', name: 'Moss' });
    const one = autoBuild(C('druid'), 1);
    go({ type: 'character.saveDraft', build: { ...build(C('druid')), choices: Object.fromEntries(one.choices.map((c) => [c.id, c.picked])) } });
    go({ type: 'character.finalize' });
    expect(go({ type: 'character.chooseSpells', choices: { 'class/spells': ['srd51:spell:goodberry'] } })).toMatch(/only a class that knows its spells/);
  });

  it('casting with pact slots uses the pact slot level unless told otherwise', () => {
    const t = new Table();
    t.hero('wl', 1, 1, { spellcasting: { ...WIZARD, spells: sp('magic-missile'), slots: [0, 0, 0, 2, 0, 0, 0, 0, 0, 0] } });
    t.monster(monsterInit(monster('goblin')!, { id: 'g', hp: 50 }), 3, 1);
    t.start([15, 10]);
    /* A 3rd-level slot: five darts. */
    const r = t.do({ type: 'cast', casterId: 'wl', spellId: 'magic-missile', targets: ['g', 'g', 'g', 'g', 'g'] }, [1, 1, 1, 1, 1]);
    expect(ev(r, 'spell.cast')).toMatchObject({ slot: 3 });
    expect(t.c('wl').slotsUsed[3]).toBe(1);
  });
});

describe("Graywatch's own subclasses", () => {
  const all = Object.entries(originalSubclasses as unknown as Record<string, OriginalSubclass[]>);

  it('offers two or three for every class, beside the SRD one, marked as original (wizards: every school, and Glass; monks, clerics, druids and fighters: four)', () => {
    expect(all.map(([c]) => c).sort()).toEqual(SRD_CONTENT.classes.map((c) => c.id).sort());
    for (const [classId, subs] of all) {
      if (classId === C('wizard')) {
        expect(subs.map((s) => s.id)).toEqual(['glass', 'abjuration', 'conjuration', 'divination', 'enchantment', 'illusion', 'necromancy', 'transmutation']);
      } else if (classId === C('monk')) {
        expect(subs.map((s) => s.id)).toEqual(['iron-bell', 'lantern-moth', 'serpent', 'kengo']);
      } else if (classId === C('cleric')) {
        expect(subs.map((s) => s.id)).toEqual(['tide', 'hearth', 'crossroads', 'fate']);
      } else if (classId === C('druid')) {
        expect(subs.map((s) => s.id)).toEqual(['ash', 'stone', 'hive', 'wild-heart', 'primeval-forest']);
      } else if (classId === C('fighter')) {
        expect(subs.map((s) => s.id)).toEqual(['executioner', 'defender', 'sigil-knight', 'fletchwarden']);
      } else {
        expect(subs.length).toBeGreaterThanOrEqual(2);
        expect(subs.length).toBeLessThanOrEqual(3);
      }
      const cls = SRD_CONTENT.classes.find((c) => c.id === classId)!;
      const pick = Object.values(cls.levels)
        .flatMap((l) => l.choices)
        .find((c) => c.subclass)!;
      expect(pick.options!.filter((o) => o.source === 'original').map((o) => o.id)).toEqual(subs.map((s) => s.id));
    }
  });

  it('each builds to 12th level with every feature it has by then', () => {
    for (const [classId, subs] of all)
      for (const sc of subs) {
        const r = autoBuild(classId, 12, sc.id);
        expect(
          r.errors.map((e) => e.message),
          `${classId} ${sc.id}`,
        ).toEqual([]);
        expect(r.sheet.subclass).toBe(sc.label);
        const want = new Set(
          Object.entries(sc.levels)
            .filter(([n]) => Number(n) <= 12)
            .flatMap(([, l]) => (l.grants?.features ?? []).map((f) => f.id)),
        );
        const have = new Set(r.sheet.features.map((f) => f.id));
        for (const id of want) expect(have.has(id), `${sc.id}: ${id}`).toBe(true);
      }
  });

  it('automates what it can: extra damage, reach, critical range, armor class, initiative', () => {
    const atk = (r: ReturnType<typeof deriveSheet>, name: string) => r.sheet.attacks.find((a) => a.name === name)!;
    /* A Stormborn barbarian's lightning comes from Arc Strike, not a weapon rider. */
    const storm3 = autoBuild(C('barbarian'), 3, 'stormborn');
    expect(atk(storm3, 'Greataxe').damage.map((d) => [d.dice, d.type])).toEqual([['1d12', 'slashing']]);
    /* House rule: with a weapon at hand there is no unarmed strike. */
    expect(atk(storm3, 'Unarmed strike')).toBeUndefined();
    expect(storm3.sheet.resist).not.toContain('lightning');
    /* A Siegebreaker reaches 10 ft with a greataxe, a heavy weapon for its Battering Ram; the rest is in its traits. */
    const siege = autoBuild(C('barbarian'), 10, 'siegebreaker');
    expect(atk(siege, 'Greataxe')).toMatchObject({ reachFt: 10, heavy: true });
    expect(atk(siege, 'Greataxe').critOn).toBeUndefined();
    expect(atk(siege, 'Greataxe').damage[0]!.bonus).toBe(atk(autoBuild(C('barbarian'), 10), 'Greataxe').damage[0]!.bonus);
    expect(siege.sheet.traits).toMatchObject({
      batteringRam: { dc: 8 + 4 + siege.sheet.mods.str },
      holdBreach: true,
      earthshaker: { uses: Math.max(1, siege.sheet.mods.con), dc: 8 + 4 + siege.sheet.mods.str },
    });
    /* A Sunforged at 10th: all its sun in its traits, no weapon rider. */
    const sun = autoBuild(C('barbarian'), 10, 'sunforged');
    expect(sun.sheet.traits).toMatchObject({ noonHeat: true, sunstrike: true, dawnbreak: { amount: 10 }, solarFlare: { dc: 8 + 4 + sun.sheet.mods.con } });
    expect(atk(sun, 'Greataxe').damage).toHaveLength(1);
    expect(sun.sheet.resist).not.toContain('fire');
    /* A monk's base: ki techniques by level, its DC 8 + proficiency + Wisdom; wall-running from 9th. */
    const m5 = autoBuild(C('monk'), 5).sheet;
    expect(m5.traits?.monk).toMatchObject({ level: 5, dc: 8 + 3 + m5.mods.wis, martialArts: true, ki: true, stun: true, slowFall: true });
    expect(m5.traits?.monk?.deflect).toEqual({ amount: m5.mods.dex + 5 });
    expect(m5.traits?.monk?.wallRun).toBeUndefined();
    expect(autoBuild(C('monk'), 9).sheet.traits?.monk).toMatchObject({ stillness: true, empowered: true, wallRun: true });
    /* A Kengo Disciple: +2 AC holding a monk weapon (no armor, no shield); Whirlwind from 6th level. */
    const kengo3 = autoBuild(C('monk'), 3, 'kengo').sheet;
    expect(kengo3.attacks.some((a) => a.monk && a.name !== 'Unarmed strike')).toBe(true);
    expect(kengo3.ac.value).toBe(autoBuild(C('monk'), 3).sheet.ac.value + 2);
    expect(kengo3.traits?.kengo).toEqual({ followThrough: true, bracingShot: { toHit: 2, damage: 5 } });
    expect(autoBuild(C('monk'), 6, 'kengo').sheet.traits?.kengo).toMatchObject({ whirlwind: true });
    expect(atk(autoBuild(C('monk'), 3, 'kengo'), 'Unarmed strike').monk).toBe(true);
    /* Longsword and longbow: proficient, and monk weapons (Martial Arts' Dexterity, Whirlwind, Kengo Guard). */
    const blade = autoBuild(C('monk'), 3, 'kengo', undefined, {
      inventory: [
        { id: 'srd51:weapon:longsword', qty: 1 },
        { id: 'srd51:weapon:longbow', qty: 1 },
      ],
      equipped: { armor: null, weapons: ['srd51:weapon:longsword', 'srd51:weapon:longbow'] },
    });
    expect(blade.sheet.weaponProf).toEqual(expect.arrayContaining(['srd51:weapon:longsword', 'srd51:weapon:longbow']));
    /* Dex 15 (+2) and proficiency (+2), for both: the longsword swung with Dexterity, the longbow not counted twice. */
    expect(atk(blade, 'Longsword (two-handed)')).toMatchObject({ monk: true, ability: 'dex', toHit: 4 });
    /* The longbow takes both hands, so it is readied on its own. */
    expect(atk(blade, 'Longbow')).toBeUndefined();
    const archer = autoBuild(C('monk'), 3, 'kengo', undefined, {
      inventory: [{ id: 'srd51:weapon:longbow', qty: 1 }],
      equipped: { armor: null, weapons: ['srd51:weapon:longbow'] },
    });
    expect(atk(archer, 'Longbow')).toMatchObject({ toHit: 4, damage: [{ dice: '1d8', bonus: 2 }] });
    expect(atk(archer, 'Longbow').monk).toBe(true);
    /* Without Kengo Weapons a monk is not proficient with a longsword: no proficiency bonus, and the attack says so. */
    const plain = autoBuild(C('monk'), 3, 'serpent', undefined, { inventory: [{ id: 'srd51:weapon:longsword', qty: 1 }] });
    expect(atk(plain, 'Longsword (two-handed)')).toMatchObject({ notProficient: true, toHit: -1 });
    expect(atk(blade, 'Longsword (two-handed)').notProficient).toBeUndefined();
    expect(atk(blade, 'Longsword (two-handed)')).toMatchObject({ monk: true, ability: 'dex', toHit: 4, damage: [{ dice: '1d10', bonus: 2 }] });
    expect(blade.sheet.ac.breakdown).toContain('Kengo Guard');
    expect(
      atk(autoBuild(C('monk'), 3, 'serpent', undefined, { inventory: [{ id: 'srd51:weapon:longsword', qty: 1 }] }), 'Longsword (two-handed)').monk,
    ).toBeUndefined();
    /* A Serpent monk's unarmed strikes reach 10 ft. */
    expect(atk(autoBuild(C('monk'), 3, 'serpent'), 'Unarmed strike').reachFt).toBe(10);
    /* Initiative: plus Charisma +3 (15, +1 for a human) for a Masks bard's Spotlight. */
    expect(autoBuild(C('bard'), 6, 'masks').sheet.initiative).toBe(autoBuild(C('bard'), 6).sheet.initiative + 3);
    /* A Draconic sorcerer: its Metamagic picks and Elemental Affinity's type on the traits; sorcery points on Font of Magic. */
    const drac = autoBuild(C('sorcerer'), 6, 'draconic').sheet;
    expect(drac.traits?.metamagic).toHaveLength(2);
    expect(drac.traits?.affinity).toBe(drac.features.find((f) => f.id === 'dragon-ancestor')!.data!.damageType);
    expect(drac.features.find((f) => f.id === 'font-of-magic')?.uses).toEqual({ max: 6, per: 'long' });
    /* A Channel Weaver: the staff and its spells, and at 6th the static, Siphon and Steady Hand. */
    const weaver = autoBuild(C('sorcerer'), 6, 'weaver').sheet;
    expect(weaver.traits?.weaver).toEqual({ level: 6, static: true, siphon: 1, steady: true });
    expect(weaver.spellcasting?.spells).toEqual(
      expect.arrayContaining(['original:spell:gather-the-weave', 'original:spell:weave-discharge', 'original:spell:shimmery-barbs', 'srd51:spell:slow']),
    );
    expect(autoBuild(C('sorcerer'), 1, 'weaver').sheet.traits?.weaver).toEqual({ level: 1, static: false, siphon: 0, steady: false });
    /* Bloodbound: Empowered Spell from 1st level, paid in blood; Crimson Rite and Iron in the Blood at 6th. */
    const blood1 = autoBuild(C('sorcerer'), 1, 'bloodbound').sheet;
    expect(blood1.traits).toMatchObject({ bloodbound: { rite: 0, iron: false }, metamagic: ['empowered'] });
    expect(autoBuild(C('sorcerer'), 6, 'bloodbound').sheet.traits?.bloodbound).toEqual({ rite: 1, iron: true });
    /* Mirrorsoul: Reflection and Shield at 1st; Glass Step and Shatterpoint at 6th. */
    const mirror = autoBuild(C('sorcerer'), 6, 'mirrorsoul').sheet;
    expect(mirror.traits?.mirrorsoul).toEqual({ step: true, shatter: true });
    expect(mirror.spellcasting?.spells).toEqual(
      expect.arrayContaining(['original:spell:reflection', 'srd51:spell:shield', 'srd51:spell:blur', 'srd51:spell:haste']),
    );
    /* A Dance bard: a fighting style and the dances at 3rd, Extra Attack at 6th; the dances know when it wears medium armor. */
    /* Rogue archetypes: a Nightshade's doses and Lethal Dose; a Glimmerhand's cantrips, tricks and Vanishing Trick; a Sellsword's style and two attacks. */
    const night = autoBuild(C('rogue'), 9, 'nightshade').sheet;
    expect(night.traits?.nightshade).toMatchObject({ doses: 4, level: 9, lethal: true });
    expect(night.traits?.pierceResist).toContain('poison');
    expect(night.features.find((f) => f.id === 'vials-and-tinctures')!.uses).toMatchObject({ per: 'short' });
    const glim = autoBuild(C('rogue'), 9, 'glimmerhand').sheet;
    expect(glim.traits?.vanishing).toBe(true);
    expect(glim.cantrips).toHaveLength(2);
    const grants = Object.values(glim.spellcasting?.grants ?? {});
    expect(grants.filter((g) => g.per === 'short')).toHaveLength(3);
    expect(grants.filter((g) => g.per === 'long')).toHaveLength(1);
    const sell = autoBuild(C('rogue'), 6, 'sellsword').sheet;
    expect(sell.attacksPerAction).toBe(2);
    expect(sell.traits?.guardedStance).toBe(true);
    /* Action Surge from 4th level, once a short rest. */
    expect(autoBuild(C('rogue'), 3, 'sellsword').sheet.traits?.actionSurge).toBeUndefined();
    expect(autoBuild(C('rogue'), 4, 'sellsword').sheet.traits?.actionSurge).toMatchObject({ featureId: 'action-surge', uses: 1 });
    const dancer = autoBuild(C('bard'), 6, 'starlight').sheet;
    expect(dancer.features.map((f) => f.id)).toEqual(expect.arrayContaining(['dances', 'extra-attack']));
    expect(dancer.features.some((f) => f.id === 'style-dueling' || f.id === 'style-two-weapon')).toBe(true);
    expect(dancer.attacksPerAction).toBe(2);
    expect(dancer.traits?.dances).toEqual({ armored: false });
    /* The Hive circle: two swarms at 10th, fed from by Royal Jelly; a Wild Heart holds two aspects from 6th and roars at 10th. */
    expect(autoBuild(C('druid'), 10, 'hive').sheet.traits?.circle).toMatchObject({ swarms: 2, jelly: true, level: 10 });
    expect(autoBuild(C('druid'), 10, 'wild-heart').sheet.traits?.circle).toMatchObject({ aspects: 2, roar: true });
    /* Wizard schools: a necromancer resists necrotic and adds Intelligence to necrotic spell damage; a diviner is never surprised; an illusionist knows Minor Illusion. */
    const necro = autoBuild(C('wizard'), 2, 'necromancy');
    expect(necro.sheet.resist).toContain('necrotic');
    expect(necro.sheet.features.find((f) => f.id === 'bone-deep')!.data).toMatchObject({ spellDamage: { types: ['necrotic'], add: 'int' } });
    const seer = autoBuild(C('wizard'), 10, 'divination').sheet;
    expect(seer.traits?.wizard).toMatchObject({ read: true, unblinking: true, seen: true });
    expect(seer.passivePerception).toBe(autoBuild(C('wizard'), 10, 'evocation').sheet.passivePerception + 5);
    expect(autoBuild(C('wizard'), 2, 'illusion').sheet.cantrips).toContain('srd51:spell:minor-illusion');
    expect(autoBuild(C('wizard'), 2, 'divination').sheet.features.find((f) => f.id === 'read-the-foe')!.uses!.max).toBe(1);
    /* Granted spells: a Tide cleric always has Undertow prepared. */
    expect(autoBuild(C('cleric'), 1, 'tide').sheet.casting!.always).toContain('original:spell:undertow');
    /* Fate Domain: untouched by time, a bonus-action Dash, martial weapons; Time Flux; its spells as it reaches their levels; Distortion at 6th. */
    const fate1 = autoBuild(C('cleric'), 1, 'fate').sheet;
    expect(fate1.traits).toMatchObject({ timeless: true, bonusDash: true });
    expect(fate1.conditionImmune).toContain('paralyzed');
    expect(fate1.weaponProf).toContain('martial');
    const fate6 = autoBuild(C('cleric'), 6, 'fate').sheet;
    expect(fate6.traits?.timeFlux).toEqual({ dc: 15, rangeFt: 60 });
    expect(fate6.casting!.always).toEqual(expect.arrayContaining(['srd51:spell:hold-person', 'srd51:spell:slow', 'srd51:spell:haste']));
    expect(fate6.features.find((f) => f.id === 'distortion')!.data).toMatchObject({ weapon: { kind: 'melee', extra: { dice: '1d8', type: 'force' } } });
    expect(autoBuild(C('cleric'), 11, 'fate').sheet.casting!.always).toEqual(expect.arrayContaining(['srd51:spell:hold-monster', 'srd51:spell:disintegrate']));
    /* Circle of the Primeval Forest: one dryad at 2nd level, two at 6th, each with a dire wolf at 10th; once a short rest. */
    expect(autoBuild(C('druid'), 2, 'primeval-forest').sheet.traits?.dryadSong).toEqual({ count: 1, wolves: false, uses: 1 });
    expect(autoBuild(C('druid'), 6, 'primeval-forest').sheet.traits?.dryadSong).toEqual({ count: 2, wolves: false, uses: 1 });
    expect(autoBuild(C('druid'), 10, 'primeval-forest').sheet.traits?.dryadSong).toEqual({ count: 2, wolves: true, uses: 1 });
    /* The patrons: each feature's trait, at 10th level. */
    const orchard10 = autoBuild(C('warlock'), 10, 'bone-orchard').sheet;
    expect(orchard10.traits).toMatchObject({ tempHpOnKillSource: 'Grave Harvest', pierceResist: ['necrotic'], thrallDrain: true });
    expect(orchard10.companions?.[0]).toMatchObject({ id: 'orchard-thrall', turn: 'own-turn', summon: { when: 'rest' }, rebuild: { spends: 'spell-slot' } });
    expect(orchard10.companions?.[0]!.stats).toMatchObject({ ac: 13, maxHp: 5 + 3 * 10, immune: ['poison'] });
    const fiend10 = autoBuild(C('warlock'), 10, 'hourglass-fiend').sheet;
    expect(fiend10.traits).toMatchObject({
      actionSurge: { featureId: 'borrowed-moment', uses: 1, debt: true },
      rewind: { featureId: 'rewind', uses: 1 },
    });
    expect(fiend10.spellcasting!.grants!['original:spell:stopped-clock']).toMatchObject({ free: true, per: 'long' });
    const wyrm10 = autoBuild(C('warlock'), 10, 'emberwyrm').sheet;
    expect(wyrm10.spellcasting!.grants!['original:spell:wyrms-breath']).toMatchObject({ free: true, per: 'short' });
    expect(wyrm10.resist).toContain('fire');
    expect(wyrm10.traits).toMatchObject({ fireHunger: { source: "Hoard's Hunger" }, retaliate: { type: 'fire', source: 'Scales of the Wyrm' } });
    /* The Oath of Thorns: its traits at 7th level, and a paladin's Channel Divinity pool (Cha 16 by the auto build). */
    const thorns7 = autoBuild(C('paladin'), 7, 'thorns').sheet;
    expect(thorns7.traits).toMatchObject({ scourgedZeal: '1d6', offering: { amount: 7 }, bearWounds: true, vigil: { amount: thorns7.mods.cha } });
    expect(autoBuild(C('paladin'), 6, 'thorns').sheet.traits?.vigil).toBeUndefined();
    /* The Oath of the Radiant Star: Nova grows with the paladin's level, Guiding Star is Cha + proficiency. */
    const star7 = autoBuild(C('paladin'), 7, 'radiant-star').sheet;
    expect(star7.traits).toMatchObject({
      illuminatedBulwark: true,
      nova: { bonus: 7 },
      guidingStar: { bonus: Math.max(1, star7.mods.cha) + 3, dice: '1d8' },
      gravity: { rangeFt: 10 },
    });
    expect(autoBuild(C('paladin'), 9, 'radiant-star').sheet.casting!.always).toEqual(
      expect.arrayContaining(['srd51:spell:daylight', 'srd51:spell:dispel-magic']),
    );
    /* The Shackled Knight: the vow rides its melee weapons, Forsworn Strength grows with the paladin's level, the aura from 7th. */
    const knight7 = autoBuild(C('paladin'), 7, 'shackled-knight').sheet;
    expect(knight7.traits).toMatchObject({ bindingChain: true, forswornStrength: { tempHp: 7 }, shackles: { rangeFt: 10 } });
    expect(
      knight7.attacks.filter((x) => x.kind === 'melee' && x.source !== 'natural').every((x) => x.conditional?.some((d) => d.id === 'weight-of-the-vow')),
    ).toBe(true);
    expect(autoBuild(C('paladin'), 6, 'shackled-knight').sheet.traits?.shackles).toBeUndefined();
    expect(autoBuild(C('paladin'), 9, 'shackled-knight').sheet.casting!.always).toEqual(
      expect.arrayContaining(['srd51:spell:command', 'srd51:spell:hold-person', 'srd51:spell:slow']),
    );
    /* The barbarian: Rage grows with level; the Berserker's features ride on it. */
    expect(autoBuild(C('barbarian'), 1).sheet.traits?.rage).toMatchObject({ damage: 2, uses: 2, heavy: false });
    const zerk = autoBuild(C('barbarian'), 11, 'berserker').sheet;
    expect(zerk.traits).toMatchObject({
      rage: { damage: 3, uses: 4 },
      reckless: true,
      relentless: true,
      feralInstinct: true,
      frenzy: true,
      mindlessRage: true,
    });
    expect(zerk.traits?.intimidating?.dc).toBe(8 + 4 + zerk.mods.cha);
    /* The Stormborn: the arc grows at 10th, and so do the rides. */
    const stormy3 = autoBuild(C('barbarian'), 3, 'stormborn').sheet;
    expect(stormy3.traits).toMatchObject({ livingConductor: true, arcStrike: { dice: '1d6' } });
    expect(stormy3.resist).not.toContain('lightning');
    const storm10 = autoBuild(C('barbarian'), 10, 'stormborn').sheet;
    expect(storm10.traits).toMatchObject({
      arcStrike: { dice: '1d8' },
      rideLightning: { uses: 4, dc: 8 + 4 + storm10.mods.con },
      eyeOfStorm: { dc: 8 + 4 + storm10.mods.con },
    });
    /* A Bone Orchard warlock may learn Inflict Wounds, which no other warlock can. */
    const orchard = autoBuild(C('warlock'), 5, 'bone-orchard');
    expect(orchard.choices.find((c) => c.id === 'class@5/spells')!.options.map((o) => o.id)).toContain('srd51:spell:inflict-wounds');
    expect(
      autoBuild(C('warlock'), 5, 'hourglass-fiend')
        .choices.find((c) => c.id === 'class@5/spells')!
        .options.map((o) => o.id),
    ).not.toContain('srd51:spell:inflict-wounds');
  });
});

describe('the class guide', () => {
  it('has an intro for every class and a summary for every subclass', () => {
    for (const c of SRD_CONTENT.classes) {
      expect(classIntro(c.id)?.intro, c.id).toBeTruthy();
      const pick = Object.values(c.levels)
        .flatMap((l) => l.choices)
        .find((ch) => ch.subclass)!;
      for (const o of pick.options!) expect(o.summary, `${c.id} ${o.id}`).toBeTruthy();
    }
  });

  it("lists each level's features and milestones, and a subclass's own levels", () => {
    const fighter = SRD_CONTENT.classes.find((c) => c.id === 'srd51:class:fighter')!;
    const rows = progression(fighter);
    expect(rows).toHaveLength(maxClassLevel(fighter));
    expect(rows[0]!.features.map((f) => f.name)).toContain('Second Wind');
    expect(rows[0]!.choices).toEqual(['Fighting style']);
    expect(rows[2]!.subclass).toBe('Martial archetype');
    expect(rows[3]!.choices.join()).toMatch(/ability score/i);
    const champion = progression(fighter, 'champion');
    expect(champion[0]).toMatchObject({ level: 3, features: [expect.objectContaining({ name: 'Improved Critical' })] });

    const cleric = SRD_CONTENT.classes.find((c) => c.id === 'srd51:class:cleric')!;
    expect(progression(cleric)[4]!.slotLevel).toBe(3);
    const hearth = progression(cleric, 'hearth');
    expect(hearth[0]!.level).toBe(1);
    expect(hearth[0]!.spells).toContain('original:spell:kindled-welcome');
  });
});
