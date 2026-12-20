import { describe, expect, it } from 'vitest';
import {
  abilityMod,
  backupOf,
  campaignProblems,
  decideCharacter,
  DEFAULT_RULES,
  deriveSheet,
  emptyBuild,
  emptyCharacter,
  liveMaxHp,
  resourceMax,
  slotRecoveryOf,
  replayCharacter,
  scriptedRng,
  type CampaignContext,
  type CharacterBuild,
  type CharacterEvent,
  type CharacterIntent,
  type CharacterState,
  type SceneIntent,
  SRD_CONTENT,
  SOURCES,
  sourceOf,
  fromSource,
  itemRarity,
  RARITIES,
  MAX_CLASSES,
  cleanMod,
  withGear,
} from '../src';
import { GM, sq, Table } from './helpers';
import { saveContext } from '../src/rules';

const dwarfFighter = (): CharacterBuild => ({
  race: 'srd51:race:dwarf',
  subrace: 'srd51:subrace:hill-dwarf',
  classId: 'srd51:class:fighter',
  background: 'srd51:background:acolyte',
  abilities: { method: 'standard-array', base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 } },
  choices: {
    'race/tool': ['smiths-tools'],
    'class/skills': ['athletics', 'perception'],
    'class/style': ['defense'],
    'class/equip-1': ['chain'],
    'class/equip-2': ['weapon-shield'],
    'class/equip-2=weapon-shield/weapon': ['srd51:weapon:battleaxe'],
    'class/equip-3': ['handaxes'],
    'class/equip-4': ['explorers'],
    'background/languages': ['elvish', 'giant'],
  },
  details: { name: 'Brannoc' },
});

const halfElfRogue = (): CharacterBuild => ({
  race: 'srd51:race:half-elf',
  subrace: null,
  classId: 'srd51:class:rogue',
  background: 'graywatch:background:custom',
  abilities: { method: 'point-buy', base: { str: 8, dex: 15, con: 14, int: 12, wis: 10, cha: 13 } },
  choices: {
    'race/asi': ['dex', 'con'],
    'race/skills': ['perception', 'insight'],
    'race/language': ['halfling'],
    'class/skills': ['stealth', 'acrobatics', 'deception', 'investigation'],
    'class/expertise': ['stealth', 'thieves-tools'],
    'class/equip-1': ['rapier'],
    'class/equip-2': ['shortbow'],
    'class/equip-3': ['burglars'],
    'background/skills': ['athletics', 'persuasion'],
    'background/proficiencies': ['dice-set', 'dwarvish'],
  },
  details: { name: 'Pip', backgroundName: "Ship's cook", backgroundFeature: 'Knows every galley from here to the coast.' },
});

describe('deriveSheet', () => {
  it('lists what is still to choose for an empty build', () => {
    const r = deriveSheet(emptyBuild());
    expect(r.pending.map((p) => p.id)).toEqual(['race', 'class', 'background', 'abilities', 'name']);
    expect(r.complete).toBe(false);
    expect(r.pending[0]!.options.map((o) => o.label)).toContain('Half-orc');
  });

  it('surfaces nested choices as earlier ones are answered', () => {
    const b = dwarfFighter();
    delete b.choices['class/equip-2=weapon-shield/weapon'];
    const r = deriveSheet(b);
    expect(r.pending.map((p) => p.id)).toEqual(['class/equip-2=weapon-shield/weapon']);
    expect(r.pending[0]!.options.map((o) => o.label)).toContain('Longsword');
    expect(r.pending[0]!.options.map((o) => o.label)).not.toContain('Dagger');
  });

  it('features that run in the engine reach the sheet: Sneak Attack, Dwarven Resilience', () => {
    const rogue = deriveSheet(halfElfRogue()).sheet;
    expect(rogue.attacks.find((a) => a.name === 'Rapier')!.conditional).toEqual([
      expect.objectContaining({ dice: '1d6', oncePerTurn: true, when: 'advantage-or-ally' }),
    ]);
    const archer = halfElfRogue();
    archer.equipped = { weapons: ['srd51:weapon:shortbow'] };
    expect(deriveSheet(archer).sheet.attacks.find((a) => a.name === 'Shortbow')!.conditional).toHaveLength(1);
    /* Half-elf: Fey Ancestry, and (house rule) dark-adapted eyes in place of darkvision. */
    expect(rogue.traits?.saveAdvantage).toEqual([expect.objectContaining({ vs: 'charmed' }), expect.objectContaining({ vs: 'blinded' })]);
    expect(rogue.darkvisionFt).toBe(0);
    expect(rogue.traits?.noMagicSleep).toBe(true);
    const dwarf = deriveSheet(dwarfFighter()).sheet;
    expect(dwarf.traits?.saveAdvantage).toEqual([expect.objectContaining({ vs: 'poison' }), expect.objectContaining({ vs: 'blinded' })]);
  });

  it("Graywatch's own backgrounds are well formed, and each finishes a character", () => {
    const own = SRD_CONTENT.backgrounds.filter((b) => b.id.startsWith('graywatch:background:') && b.id !== 'graywatch:background:custom');
    expect(own).toHaveLength(12);
    const ids = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
    const items = ids(SRD_CONTENT.items);
    const tools = ids(SRD_CONTENT.tools);
    const skills = ids(SRD_CONTENT.skills);
    for (const b of own) {
      expect(b.summary).toBeTruthy();
      for (const i of b.grants.items ?? []) expect(items.has(i.id), `${b.name}: ${i.id}`).toBe(true);
      for (const t of b.grants.tools ?? []) expect(tools.has(t), `${b.name}: ${t}`).toBe(true);
      for (const k of b.grants.skills ?? []) expect(skills.has(k), `${b.name}: ${k}`).toBe(true);
      const build = { ...dwarfFighter(), background: b.id, choices: { ...dwarfFighter().choices } };
      delete build.choices['background/languages'];
      /* The fighter's two skills, around the background's own. */
      const classSkills = deriveSheet(build).choices.find((c) => c.id === 'class/skills')!;
      build.choices['class/skills'] = classSkills.options
        .map((o) => o.id)
        .filter((o) => !(b.grants.skills ?? []).includes(o))
        .slice(0, 2);
      build.choices['race/tool'] = [['smiths-tools', 'brewers-supplies'].find((t) => !(b.grants.tools ?? []).includes(t))!];
      let r = deriveSheet(build);
      for (const c of r.choices.filter((c) => c.id.startsWith('background/'))) {
        const held = new Set([...r.sheet.languages, ...r.sheet.tools]);
        build.choices[c.id] = c.options
          .map((o) => o.id)
          .filter((o) => !held.has(o))
          .slice(0, c.count);
      }
      r = deriveSheet(build);
      expect(r.errors, b.name).toEqual([]);
      expect(r.complete, b.name).toBe(true);
      expect(r.sheet.backgroundName).toBe(b.name);
    }
  });

  it('derives a hill dwarf fighter', () => {
    const r = deriveSheet(dwarfFighter());
    expect(r.errors).toEqual([]);
    expect(r.complete).toBe(true);
    const s = r.sheet;
    expect(s.abilities).toEqual({ str: 15, dex: 12, con: 16, int: 8, wis: 14, cha: 10 });
    expect(s.maxHp).toBe(10 + 3 + 1);
    expect(s.ac).toEqual({ value: 19, breakdown: 'Chain mail 16 + shield 2 + Defense 1' });
    expect(s.speedFt).toBe(25);
    expect(s.saves).toMatchObject({ str: 4, con: 5, dex: 1 });
    expect(s.passivePerception).toBe(14);
    expect(s.resist).toEqual(['poison']);
    expect(s.languages).toEqual(['common', 'dwarvish', 'elvish', 'giant']);
    expect(s.tools).toEqual(['smiths-tools']);
    /* A shield in one hand, the better weapon in the other; no unarmed strike with a weapon at hand. */
    expect(s.attacks.map((a) => `${a.name} +${a.toHit} ${a.damage[0]!.dice}+${a.damage[0]!.bonus}`)).toEqual(['Battleaxe +4 1d8+2']);
    expect(s.items.find((i) => i.id === 'srd51:weapon:handaxe')?.qty).toBe(2);
    expect(s.features.map((f) => f.name)).toEqual(expect.arrayContaining(['Dwarven Toughness', 'Second Wind', 'Defense', 'Shelter of the Faithful']));
  });

  it('derives a half-elf rogue with a custom background, point buy and expertise', () => {
    const r = deriveSheet(halfElfRogue());
    expect(r.errors).toEqual([]);
    expect(r.complete).toBe(true);
    const s = r.sheet;
    expect(s.abilities).toMatchObject({ dex: 16, con: 15, cha: 15 });
    expect(s.skills.stealth).toEqual({ ability: 'dex', proficient: true, expertise: true, bonus: 7 });
    expect(s.skills.athletics!.bonus).toBe(1);
    expect(s.toolExpertise).toEqual(['thieves-tools']);
    expect(s.tools).toEqual(['dice-set', 'thieves-tools']);
    expect(s.languages).toEqual(['common', 'dwarvish', 'elvish', 'halfling']);
    expect(s.ac.value).toBe(14);
    expect(s.maxHp).toBe(10);
    expect(s.backgroundName).toBe("Ship's cook");
    expect(s.attacks.find((a) => a.name === 'Rapier')).toMatchObject({ toHit: 5, damage: [{ dice: '1d8', bonus: 3, type: 'piercing' }] });
  });

  it('derives a barbarian with unarmored defense and versatile, thrown weapons', () => {
    const b: CharacterBuild = {
      race: 'srd51:race:human',
      subrace: null,
      classId: 'srd51:class:barbarian',
      background: 'srd51:background:acolyte',
      abilities: { method: 'standard-array', base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } },
      choices: {
        'race/language': ['orc'],
        'class/skills': ['athletics', 'survival'],
        'class/equip-1': ['greataxe'],
        'class/equip-2': ['simple'],
        'class/equip-2=simple/weapon': ['srd51:weapon:spear'],
        'background/languages': ['elvish', 'dwarvish'],
      },
      details: { name: 'Ysolt' },
    };
    const r = deriveSheet(b);
    expect(r.errors).toEqual([]);
    expect(r.sheet.ac).toEqual({ value: 14, breakdown: '10 + Dex 2 + Con 2 (Unarmored Defense)' });
    expect(r.sheet.maxHp).toBe(14);
    /* With none readied, the best melee weapon is at hand. */
    expect(r.sheet.attacks.map((a) => a.name)).toEqual(['Greataxe']);
    const spear = deriveSheet({ ...b, equipped: { weapons: ['srd51:weapon:spear'] } }).sheet;
    /* Versatile, the off hand free: held in both hands, its only attack. */
    expect(spear.attacks.map((a) => a.name)).toEqual(['Spear (two-handed)']);
    /* Thrown is a set of its own: by default the readied spear, which flies only when the thrown set is in hand. */
    expect(spear.wield?.thrown).toEqual(['srd51:weapon:spear']);
    expect(r.sheet.wield?.thrown).toEqual(['srd51:weapon:javelin']);
    const thrown = deriveSheet({ ...b, equipped: { weapons: ['srd51:weapon:spear'], thrown: ['srd51:weapon:spear'], hand: 'thrown' } }).sheet;
    expect(thrown.attacks.map((a) => [a.name, a.kind, a.rangeFt])).toEqual([['Spear (thrown)', 'ranged', [20, 60]]]);
    expect(spear.attacks.find((a) => a.name === 'Spear (two-handed)')!.damage[0]!.dice).toBe('1d8');
    /* Two weapons at once only if both are light; the greataxe takes both hands. */
    expect(deriveSheet({ ...b, equipped: { weapons: ['srd51:weapon:greataxe', 'srd51:weapon:spear'] } }).sheet.attacks.map((a) => a.name)).toEqual([
      'Greataxe',
    ]);
    expect(deriveSheet({ ...b, equipped: { weapons: [] } }).sheet.attacks.map((a) => a.name)).toEqual(['Unarmed strike']);
  });

  it('grants draconic ancestry resistance and breath weapon', () => {
    const b = dwarfFighter();
    b.race = 'srd51:race:dragonborn';
    b.subrace = null;
    delete b.choices['race/tool'];
    b.choices['race/ancestry'] = ['silver'];
    const r = deriveSheet(b);
    expect(r.errors).toEqual([]);
    expect(r.sheet.resist).toEqual(['cold']);
    expect(r.sheet.features.find((f) => f.id === 'breath-weapon')?.data).toMatchObject({ type: 'cold', shape: 'cone', save: 'con' });
  });

  it('gives a high elf its wizard cantrip, cast with Intelligence', () => {
    const b = dwarfFighter();
    b.race = 'srd51:race:elf';
    b.subrace = 'srd51:subrace:high-elf';
    delete b.choices['race/tool'];
    b.choices['subrace/cantrip'] = ['srd51:spell:fire-bolt'];
    b.choices['subrace/language'] = ['dwarvish'];
    b.choices['class/skills'] = ['athletics', 'intimidation'];
    b.choices['background/languages'] = ['giant', 'orc'];
    b.abilities = { method: 'standard-array', base: { str: 15, dex: 13, con: 14, int: 12, wis: 10, cha: 8 } };
    const r = deriveSheet(b);
    expect(r.errors).toEqual([]);
    /* Int 12 + 1 (high elf) = 13, +1; proficiency +2. */
    expect(r.sheet.spellcasting).toEqual({
      ability: 'int',
      saveDc: 11,
      attackBonus: 3,
      casterLevel: 1,
      spells: ['srd51:spell:fire-bolt'],
      slots: Array(10).fill(0),
    });
    expect(deriveSheet(dwarfFighter()).sheet.spellcasting).toBeNull();
  });

  it('reports duplicate proficiencies, bad picks and bad scores', () => {
    const b = dwarfFighter();
    b.race = 'srd51:race:elf';
    b.subrace = 'srd51:subrace:high-elf';
    delete b.choices['race/tool'];
    b.choices['subrace/cantrip'] = ['srd51:spell:fire-bolt'];
    b.choices['subrace/language'] = ['elvish'];
    b.choices['class/style'] = ['berserk'];
    b.abilities = { method: 'point-buy', base: { str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 } };
    const msgs = deriveSheet(b).errors.map((e) => e.message);
    expect(msgs).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/you already have Perception from your race: pick a different skill/),
        expect.stringMatching(/you already have Elvish from your race.*: pick a different language/),
        expect.stringMatching(/"berserk" is not an option/),
      ]),
    );
  });

  it('turns a proficiency granted outright twice into a pick of another', () => {
    /* A druid hedge healer: the class and the background both give the herbalism kit. */
    const b = dwarfFighter();
    b.classId = 'srd51:class:druid';
    b.background = 'graywatch:background:hedge-healer';
    for (const k of Object.keys(b.choices)) if (k.startsWith('class/') || k.startsWith('background/')) delete b.choices[k];
    const path = 'background/same-tool-herbalism-kit';
    let r = deriveSheet(b);
    expect(r.errors.map((e) => e.message).join('; ')).not.toMatch(/Herbalism kit/);
    expect(r.pending.find((p) => p.id === path)).toMatchObject({
      kind: 'tool',
      count: 1,
      label: expect.stringMatching(/in place of Herbalism kit .*your class/),
    });
    b.choices[path] = ['herbalism-kit'];
    expect(deriveSheet(b).errors).toEqual(expect.arrayContaining([expect.objectContaining({ path, option: 'herbalism-kit' })]));
    b.choices[path] = ['cartographers-tools'];
    r = deriveSheet(b);
    expect(r.pending.some((p) => p.id === path)).toBe(false);
    expect(r.errors.filter((e) => e.path === path)).toEqual([]);
    expect(r.sheet.tools).toEqual(expect.arrayContaining(['herbalism-kit', 'cartographers-tools']));
  });

  it('enforces point buy budget, standard array and rolled assignment', () => {
    const b = dwarfFighter();
    b.abilities = { method: 'point-buy', base: { str: 15, dex: 15, con: 15, int: 10, wis: 8, cha: 8 } };
    expect(deriveSheet(b).errors.map((e) => e.message)).toContain('point buy spends 29 of 27 points');
    b.abilities = { method: 'standard-array', base: { str: 15, dex: 15, con: 13, int: 12, wis: 10, cha: 8 } };
    expect(deriveSheet(b).errors[0]!.message).toMatch(/standard array/);
    b.abilities = { method: 'rolled', base: { str: 15, dex: 15, con: 13, int: 12, wis: 10, cha: 8 } };
    expect(deriveSheet(b).errors[0]!.message).toBe('roll your ability scores first');
  });
});

describe('chosen racial bonuses', () => {
  it("puts the race's +2 and +1 on any abilities, each on a different one", () => {
    const b = { ...dwarfFighter(), racialBonuses: 'choose' as const };
    let r = deriveSheet(b);
    expect(r.choices.filter((c) => c.kind === 'ability').map((c) => [c.id, c.count, c.amount])).toEqual([
      ['race/bonus-2', 1, 2],
      ['race/bonus-1', 1, 1],
    ]);
    expect(r.pending.map((p) => p.id)).toEqual(['race/bonus-2', 'race/bonus-1']);
    const con = deriveSheet(dwarfFighter()).sheet.abilities.con;
    b.choices = { ...b.choices, 'race/bonus-2': ['str'], 'race/bonus-1': ['str'] };
    expect(deriveSheet(b).errors.map((e) => e.message)).toContain('each racial bonus goes on a different ability');
    b.choices['race/bonus-1'] = ['dex'];
    r = deriveSheet(b);
    expect(r.complete).toBe(true);
    expect(r.sheet.abilities).toMatchObject({ str: 17, dex: 13, con: con - 2, wis: 13 - 0 });
  });

  it('offers the bonuses before a lineage is picked, so they never vanish, and keeps the picks once it is', () => {
    const b = { ...dwarfFighter(), subrace: null, racialBonuses: 'choose' as const };
    const r = deriveSheet(b);
    expect(r.choices.filter((c) => c.kind === 'ability').map((c) => [c.id, c.count, c.amount])).toEqual([
      ['race/bonus-2', 1, 2],
      ['race/bonus-1', 1, 1],
    ]);
    expect(r.pending.map((p) => p.id)).toEqual(expect.arrayContaining(['subrace', 'race/bonus-2', 'race/bonus-1']));
    b.choices = { ...b.choices, 'race/bonus-2': ['con'], 'race/bonus-1': ['wis'] };
    expect(deriveSheet(b).sheet.abilityParts?.con.race).toBe(2);
    const picked = deriveSheet({ ...b, subrace: dwarfFighter().subrace });
    expect(picked.sheet.abilityParts?.wis.race).toBe(1);
    expect(picked.pending.map((p) => p.id)).not.toContain('race/bonus-1');
  });

  it("folds a half-elf's own choice in, and leaves a human's +1s alone", () => {
    const half = deriveSheet({ ...dwarfFighter(), race: 'srd51:race:half-elf', subrace: null, racialBonuses: 'choose' });
    expect(half.choices.filter((c) => c.kind === 'ability').map((c) => [c.id, c.count])).toEqual([
      ['race/bonus-2', 1],
      ['race/bonus-1', 2],
    ]);
    const human = deriveSheet({ ...dwarfFighter(), race: 'srd51:race:human', subrace: null, racialBonuses: 'choose' });
    expect(human.choices.some((c) => c.kind === 'ability')).toBe(false);
    expect(human.sheet.abilities.str).toBe(16);
  });

  it('lets a human trade +1 on every ability for +2 and +1 where they like', () => {
    const b = { ...dwarfFighter(), race: 'srd51:race:human', subrace: null, racialBonuses: 'two-one' as const };
    expect(
      deriveSheet(b)
        .choices.filter((c) => c.kind === 'ability')
        .map((c) => [c.id, c.count]),
    ).toEqual([
      ['race/bonus-2', 1],
      ['race/bonus-1', 1],
    ]);
    const r = deriveSheet({ ...b, choices: { ...b.choices, 'race/bonus-2': ['str'], 'race/bonus-1': ['con'] } });
    const as = deriveSheet({ ...b, racialBonuses: 'standard' }).sheet.abilities;
    expect(r.sheet.abilities.str).toBe(as.str + 1);
    expect(r.sheet.abilities.con).toBe(as.con);
    expect(r.sheet.abilities.dex).toBe(as.dex - 1);
    expect(deriveSheet({ ...b, choices: { ...b.choices, 'race/bonus-2': ['str'], 'race/bonus-1': ['str'] } }).errors.map((e) => e.message)).toContain(
      'each racial bonus goes on a different ability',
    );
  });
});

/* ---------------- the character stream ---------------- */

const OWNER = { userId: 'u-owner' };
const campaign = (over: Partial<CampaignContext> = {}): CampaignContext => ({ id: 'camp-1', rules: DEFAULT_RULES, actorRole: 'player', ...over });

class Sheet {
  s: CharacterState = emptyCharacter('ch-1');
  log: CharacterEvent[] = [];
  do(intent: CharacterIntent, opts: { actor?: { userId: string }; rolls?: number[]; campaign?: CampaignContext } = {}) {
    const r = decideCharacter(this.s, intent, {
      actor: opts.actor ?? OWNER,
      rng: scriptedRng(opts.rolls ?? []),
      ...(opts.campaign ? { campaign: opts.campaign } : {}),
    });
    if (!r.ok) return r.error.code + ': ' + r.error.message;
    this.s = r.state;
    this.log.push(...r.events);
    return r.events;
  }
}

describe('magic items', () => {
  const magic = SRD_CONTENT.items.filter((i) => i.magic);
  it('lists the SRD magic items, each with a type, rarity and summary', () => {
    expect(magic.length).toBeGreaterThan(250);
    for (const i of magic) {
      expect(['common', 'uncommon', 'rare', 'very rare', 'legendary']).toContain(i.magic!.rarity);
      expect(i.magic!.type).toBeTruthy();
      expect(i.magic!.summary.length).toBeGreaterThan(10);
    }
    const ids = SRD_CONTENT.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    const names = SRD_CONTENT.items.map((i) => i.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(SRD_CONTENT.items.find((i) => i.id === 'srd51:magic:bag-of-holding')!.magic).toMatchObject({ type: 'wondrous item', rarity: 'uncommon' });
    expect(SRD_CONTENT.items.find((i) => i.id === 'srd51:magic:dwarven-thrower')!.magic!.attunement).toBe('by a dwarf');
  });
});

describe('content sources', () => {
  it('files every weapon, armor and item under a known source, matching its id', () => {
    const known = new Set(SOURCES.map((x) => x.id));
    for (const d of [...SRD_CONTENT.weapons, ...SRD_CONTENT.armor, ...SRD_CONTENT.items]) {
      expect(known.has(d.source!), d.id).toBe(true);
      expect(sourceOf(d.id)).toBe(d.source);
    }
    expect(SRD_CONTENT.items.find((i) => i.id === 'srd51:magic:bag-of-holding')!.source).toBe('srd51');
  });

  it('refuses content filed under the wrong source or an unknown one', () => {
    expect(fromSource('original', [{ id: 'original:item:lantern-of-graywatch' }])).toEqual([{ id: 'original:item:lantern-of-graywatch', source: 'original' }]);
    expect(() => fromSource('original', [{ id: 'srd51:item:rope' }])).toThrow(/filed under the source "original"/);
    expect(() => fromSource('elsewhere', [])).toThrow(/unknown content source/);
  });

  it('gives each item a rarity to filter by, "none" when it is not magic', () => {
    const find = (id: string) => SRD_CONTENT.items.find((i) => i.id === id)!;
    expect(itemRarity(find('srd51:magic:vorpal-sword'))).toBe('legendary');
    expect(itemRarity(find('srd51:item:potion-of-healing'))).toBe('common');
    expect(itemRarity(find('srd51:item:rope-hempen-50-feet'))).toBe('none');
    for (const r of RARITIES)
      expect(
        SRD_CONTENT.items.some((i) => itemRarity(i) === r),
        r,
      ).toBe(true);
  });
});

describe('character stream', () => {
  it('rolls once, assigns rolled scores, finalizes and joins a campaign', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    /* Six sets of 4d6: totals 15, 14, 13, 12, 10, 8 after dropping the lowest die. */
    const rolls = [6, 5, 4, 1, 5, 5, 4, 2, 6, 4, 3, 1, 4, 4, 4, 1, 3, 3, 4, 2, 2, 3, 3, 1];
    const rolled = c.do({ type: 'character.rollAbilities' }, { rolls }) as CharacterEvent[];
    expect(rolled[0]).toMatchObject({ type: 'abilities.rolled' });
    expect(c.s.rolled!.sets.map((x) => x.total)).toEqual([15, 14, 13, 12, 10, 8]);
    expect(c.do({ type: 'character.rollAbilities' }, { rolls })).toMatch(/already rolled/);

    expect(c.do({ type: 'character.finalize' })).toMatch(/not ready to finalize/);
    const build = { ...dwarfFighter(), abilities: { method: 'rolled' as const, base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 } } };
    expect(c.do({ type: 'character.saveDraft', build }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    c.do({ type: 'character.saveDraft', build });
    c.do({ type: 'character.finalize' });
    expect(c.s).toMatchObject({ status: 'active', live: { hp: 14, tempHp: 0, conditions: [], hitDice: 1 } });
    expect(c.s.levels).toEqual([{ classId: 'srd51:class:fighter', hp: 14, hpMethod: 'max' }]);
    expect(c.do({ type: 'character.saveDraft', build })).toMatch(/wrong_status/);

    const noRolls = campaign({ rules: { ...DEFAULT_RULES, abilityMethods: ['point-buy'] } });
    /* Campaign rules are advisory: a mismatch is a warning for the GM, not a refusal. */
    const warned = decideCharacter(c.s, { type: 'character.attach', campaignId: 'camp-1' }, { actor: OWNER, rng: scriptedRng([]), campaign: noRolls });
    expect(warned.ok && warned.events[0]).toMatchObject({
      type: 'character.attached',
      status: 'pending',
      warnings: ['rolled is not allowed in this campaign'],
    });
    expect(c.do({ type: 'character.attach', campaignId: 'camp-1' }, { campaign: campaign({ actorRole: null }) })).toMatch(/forbidden/);

    c.do({ type: 'character.attach', campaignId: 'camp-1' }, { campaign: campaign() });
    expect(c.s.campaign).toEqual({ id: 'camp-1', status: 'pending' });
    expect(c.do({ type: 'character.attach', campaignId: 'camp-2' }, { campaign: campaign({ id: 'camp-2' }) })).toMatch(/already in a campaign/);
    expect(c.do({ type: 'character.approve' }, { actor: { userId: 'u-p2' }, campaign: campaign() })).toMatch(/forbidden/);
    c.do({ type: 'character.approve' }, { actor: { userId: 'u-gm' }, campaign: campaign({ actorRole: 'gm' }) });
    expect(c.s.campaign!.status).toBe('approved');
    c.do({ type: 'character.detach', reason: 'moving on' });
    expect(c.s.campaign).toBeNull();

    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('levels up and down freely, in a campaign too', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    expect(c.do({ type: 'character.levelUp', choices: {}, hp: 'average' })).toMatch(/finalize the character first/);
    c.do({ type: 'character.finalize' });
    const maxHp1 = c.s.sheet!.maxHp;
    const conPerLevel = c.s.sheet!.mods.con + 1; /* hill dwarf toughness */

    /* 2nd level: Action Surge, average hit points (d10 gives 6). */
    expect(c.do({ type: 'character.levelUp', choices: {}, hp: { entered: 11 } })).toMatch(/1 to 10/);
    c.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    expect(c.s.sheet).toMatchObject({ level: 2, maxHp: maxHp1 + 6 + conPerLevel });
    expect(c.s.live).toMatchObject({ hp: maxHp1 + 6 + conPerLevel, hitDice: 2 });
    expect(c.s.sheet!.features.map((f) => f.id)).toContain('action-surge');

    /* 3rd level needs an archetype; the server rolls the die. */
    expect(c.do({ type: 'character.levelUp', choices: {}, hp: 'roll' }, { rolls: [7] })).toMatch(/still to choose: Martial archetype/);
    c.do({ type: 'character.levelUp', choices: { 'class@3/archetype': ['champion'], 'class/skills': ['history', 'insight'] }, hp: 'roll' }, { rolls: [7] });
    expect(c.s.levels.at(-1)).toEqual({ classId: 'srd51:class:fighter', hp: 7, hpMethod: 'rolled' });
    expect(c.s.build.choices['class/skills']).not.toEqual(['history', 'insight']); /* only this level's choices are taken */
    expect(c.s.sheet!.features.map((f) => f.id)).toContain('improved-critical');

    /* 4th: +2 Strength. 5th: Extra Attack. */
    const str = c.s.sheet!.abilities.str;
    c.do({ type: 'character.levelUp', choices: { 'class@4/asi': ['str', 'str'] }, hp: 'average' });
    expect(c.s.sheet!.abilities.str).toBe(Math.min(20, str + 2));
    c.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    expect(c.s.sheet).toMatchObject({ level: 5, profBonus: 3, attacksPerAction: 2 });

    /* 6th: the improvement, picked the new way (4th above used the old one). 7th: the Champion's Remarkable Athlete. */
    expect(c.do({ type: 'character.levelUp', choices: {}, hp: 'average' })).toMatch(/still to choose: Ability score improvement or a feat/);
    const con = c.s.sheet!.abilities.con;
    c.do({ type: 'character.levelUp', choices: { 'class@6/asi': ['abilities'], 'class@6/asi=abilities/scores': ['con', 'con'] }, hp: 'average' });
    expect(c.s.sheet!.abilities.con).toBe(Math.min(20, con + 2));
    c.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    expect(c.s.sheet!.features.map((f) => f.id)).toContain('remarkable-athlete');
    /* 8th: the Grappler feat (Strength 13 or more). 9th: Indomitable. */
    c.do({ type: 'character.levelUp', choices: { 'class@8/asi': ['srd51:feat:grappler'] }, hp: 'average' });
    expect(c.s.sheet!.features.find((f) => f.id === 'grappler')?.data).toMatchObject({ feat: true });
    c.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    expect(c.s.sheet!.features.find((f) => f.id === 'indomitable')?.uses).toEqual({ max: 1, per: 'long' });
    /* 10th: the Champion's second fighting style. 11th: three attacks. 12th: another improvement. */
    expect(c.do({ type: 'character.levelUp', choices: {}, hp: 'average' })).toMatch(/still to choose: Additional fighting style/);
    c.do({ type: 'character.levelUp', choices: { 'class@10/champion-style': ['archery'] }, hp: 'average' });
    expect(c.s.sheet!.features.map((f) => f.id)).toEqual(expect.arrayContaining(['style-defense', 'style-archery']));
    c.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    expect(c.s.sheet).toMatchObject({ level: 11, attacksPerAction: 3, subclass: 'Champion' });
    c.do({ type: 'character.levelUp', choices: { 'class@12/asi': ['abilities'], 'class@12/asi=abilities/scores': ['dex', 'wis'] }, hp: 'average' });
    expect(c.s.sheet!.level).toBe(12);
    expect(c.do({ type: 'character.levelUp', choices: {}, hp: 'average' })).toMatch(/level 13 is not available yet/);

    /* Any improvement can be picked again from the sheet: 4th level's +2 Strength becomes Hardy Frame. */
    const before = c.s.sheet!;
    expect(c.do({ type: 'character.rechoose', path: 'class@3/archetype', choices: { 'class@3/archetype': ['champion'] } })).toMatch(
      /not an ability score improvement/,
    );
    expect(c.do({ type: 'character.rechoose', path: 'class@4/asi', choices: { 'class/skills': ['history'] } })).toMatch(/not part of that choice/);
    expect(c.do({ type: 'character.rechoose', path: 'class@4/asi', choices: { 'class@4/asi': ['graywatch:feat:ready-for-anything'] } })).toMatch(
      /Raise by 1: choose 1/,
    );
    c.do({ type: 'character.rechoose', path: 'class@4/asi', choices: { 'class@4/asi': ['graywatch:feat:hardy-frame'] } });
    expect(c.s.sheet!.abilities.str).toBe(before.abilities.str - 2);
    expect(c.s.sheet!.maxHp).toBe(before.maxHp + 12 + (Math.floor((before.abilities.con + 1 - 10) / 2) - before.mods.con) * 12);
    expect(c.s.sheet!.features.find((f) => f.id === 'hardy-frame')?.data).toMatchObject({ feat: true });
    /* And back, the new way; a feat's own pick goes with it. */
    c.do({
      type: 'character.rechoose',
      path: 'class@4/asi',
      choices: { 'class@4/asi': ['graywatch:feat:ready-for-anything'], 'class@4/asi=graywatch:feat:ready-for-anything/ability': ['dex'] },
    });
    expect(c.s.sheet!.traits?.initiativeAdvantage).toBe(true);
    c.do({ type: 'character.rechoose', path: 'class@4/asi', choices: { 'class@4/asi': ['abilities'], 'class@4/asi=abilities/scores': ['str', 'str'] } });
    expect(Object.keys(c.s.build.choices).filter((k) => k.startsWith('class@4/'))).toEqual(['class@4/asi', 'class@4/asi=abilities/scores']);
    expect(c.s.sheet!.abilities).toEqual(before.abilities);
    expect(
      c.do({ type: 'character.rechoose', path: 'class@4/asi', choices: { 'class@4/asi': ['abilities'], 'class@4/asi=abilities/scores': ['str', 'str'] } }),
    ).toMatch(/nothing changes/);

    /* Each score's parts; and a final adjustment for what play does to it, which may pass 20. */
    const parts = c.s.sheet!.abilityParts!;
    expect(parts.str.levels).toBe(Math.min(2, 20 - parts.str.base - parts.str.race));
    expect(parts.con).toMatchObject({ race: 2, adjust: 0 });
    expect(c.do({ type: 'character.edit', adjust: { str: 11 } })).toMatch(/-10 to \+10/);
    c.do({ type: 'character.edit', adjust: { str: 4, dex: -2 } });
    expect(c.s.sheet!.abilities.str).toBe(before.abilities.str + 4);
    expect(c.s.sheet!.abilities.dex).toBe(before.abilities.dex - 2);
    expect(c.s.sheet!.abilityParts!.str.adjust).toBe(4);
    c.do({ type: 'character.edit', adjust: {} });
    expect(c.s.build.adjust).toBeUndefined();
    expect(c.s.sheet!.abilities).toEqual(before.abilities);

    /* Down again: the level's hit points, hit die and choices go; hit points stay within the new maximum. */
    const at12 = c.s.sheet!.maxHp;
    c.do({ type: 'character.levelDown' });
    expect(c.s.sheet!.level).toBe(11);
    expect(c.s.build.choices['class@12/asi']).toBeUndefined();
    expect(c.s.live!.hp).toBeLessThan(at12);
    expect(c.s.live!.hitDice).toBe(11);
    for (let i = 11; i > 1; i--) c.do({ type: 'character.levelDown' });
    expect(c.s.sheet).toMatchObject({ level: 1, maxHp: maxHp1 });
    expect(Object.keys(c.s.build.choices).some((k) => k.startsWith('class@'))).toBe(false);
    expect(c.do({ type: 'character.levelDown' })).toMatch(/already at 1st level/);
    c.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    expect(c.s.sheet!.level).toBe(2);

    /* In a campaign the GM can still grant levels, but a level up does not wait for one. */
    const d = new Sheet();
    d.do({ type: 'character.create', name: 'Sylvaine' });
    d.do({ type: 'character.saveDraft', build: dwarfFighter() });
    d.do({ type: 'character.finalize' });
    d.do({ type: 'character.attach', campaignId: 'camp-1' }, { campaign: campaign() });
    const gm = { actor: { userId: 'u-gm' }, campaign: campaign({ actorRole: 'gm' }) };
    expect(d.do({ type: 'character.grantLevel' }, gm)).toMatch(/approve the character first/);
    d.do({ type: 'character.approve' }, gm);
    expect(d.do({ type: 'character.grantLevel' }, { campaign: campaign() })).toMatch(/forbidden/);
    d.do({ type: 'character.grantLevel' }, gm);
    expect(d.s.levelsGranted).toBe(1);
    d.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    expect(d.s).toMatchObject({ levelsGranted: 0, sheet: { level: 2 } });

    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
    expect(replayCharacter('ch-1', d.log)).toEqual(d.s);
  });

  it('edits the description and what is worn after finalizing', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const ac = c.s.sheet!.ac.value;
    c.do({ type: 'character.edit', details: { name: 'Brannoc Stonefist', backstory: 'Left the mines.' }, equipped: { shield: false } });
    expect(c.s.sheet).toMatchObject({ name: 'Brannoc Stonefist', ac: { value: ac - 2 }, shield: false });
    expect(c.s.build.details.backstory).toBe('Left the mines.');
    expect(c.do({ type: 'character.edit', details: { name: ' ' } })).toMatch(/needs a name/);
    expect(c.do({ type: 'character.edit', details: { name: 'X' } }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('adjusts hit points by hand: damage, healing, temporary hit points, a bonus to the maximum', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    expect(c.do({ type: 'character.hp', op: 'heal', amount: 1 })).toMatch(/finalize the character first/);
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const live = () => c.s.live!;
    expect(live().hp).toBe(14);
    expect(c.do({ type: 'character.hp', op: 'heal', amount: 1 }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    c.do({ type: 'character.attach', campaignId: 'camp-1' }, { campaign: campaign() });
    const gm = { actor: { userId: 'u-gm' }, campaign: campaign({ actorRole: 'gm' }) };

    c.do({ type: 'character.hp', op: 'temp', amount: 5 }, gm);
    expect(live().tempHp).toBe(5);
    c.do({ type: 'character.hp', op: 'damage', amount: 8 });
    expect(live()).toMatchObject({ tempHp: 0, hp: 11 });

    /* Aid: the maximum and current hit points rise together; when it ends, only the cap falls. */
    c.do({ type: 'character.hp', op: 'maxBonus', amount: 5 });
    expect([liveMaxHp(c.s), live().hp]).toEqual([19, 16]);
    c.do({ type: 'character.hp', op: 'heal', amount: 10 });
    expect(live().hp).toBe(19);
    c.do({ type: 'character.hp', op: 'maxBonus', amount: 0 });
    expect([liveMaxHp(c.s), live().hp]).toEqual([14, 14]);
    expect(c.do({ type: 'character.hp', op: 'maxBonus', amount: -14 })).toMatch(/from -13 to 1000/);

    c.do({ type: 'character.hp', op: 'set', amount: 3 });
    expect(live().hp).toBe(3);
    expect(c.do({ type: 'character.hp', op: 'set', amount: 15 })).toMatch(/from 0 to 14/);
    expect(c.do({ type: 'character.hp', op: 'damage', amount: 0 })).toMatch(/from 1 to 10000/);
    expect(c.do({ type: 'character.hp', op: 'poison' as never, amount: 1 })).toMatch(/op is damage/);

    /* Down, dying, a failed save from more damage, then back on their feet. */
    const down = c.do({ type: 'character.hp', op: 'damage', amount: 5 }) as CharacterEvent[];
    /* Away from a fight, no prone: only unconscious. */
    expect(down.map((e) => e.type)).toEqual(['damage.dealt', 'creature.downed', 'condition.added']);
    expect(live()).toMatchObject({ hp: 0, conditions: ['unconscious'] });
    c.do({ type: 'character.hp', op: 'damage', amount: 2 });
    expect(live().death.failures).toBe(1);
    c.do({ type: 'character.hp', op: 'heal', amount: 4 });
    /* Healed out of a fight: back on their feet, not left prone. */
    expect(live()).toMatchObject({ hp: 4, conditions: [], death: { failures: 0 } });

    /* Damage left over at 0 that reaches the maximum kills outright. */
    c.do({ type: 'character.hp', op: 'damage', amount: 18 });
    expect(live().death.dead).toBe(true);
    expect(c.do({ type: 'character.hp', op: 'heal', amount: 1 })).toMatch(/is dead/);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('damage by hand may say its types, a part each: resistance applies to each', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    expect(c.s.sheet!.resist).toContain('poison');
    const evs = c.do({
      type: 'character.hp',
      op: 'damage',
      amount: 0,
      parts: [
        { type: 'slashing', amount: 4 },
        { type: 'poison', amount: 7 },
      ],
    }) as CharacterEvent[];
    const dealt = evs.find((e) => e.type === 'damage.dealt') as Extract<CharacterEvent, { type: 'damage.dealt' }>;
    expect(dealt.total).toBe(7);
    expect(dealt.parts.map((p) => [p.type, p.raw, p.applied, p.modifier])).toEqual([
      ['slashing', 4, 4, 'none'],
      ['poison', 7, 3, 'resisted'],
    ]);
    expect(c.s.live!.hp).toBe(7);
    expect(c.do({ type: 'character.hp', op: 'damage', amount: 0, parts: [{ type: 'sonic' as never, amount: 2 }] })).toMatch(/no damage type/);
    expect(c.do({ type: 'character.hp', op: 'damage', amount: 0, parts: [{ type: 'fire', amount: 0 }] })).toMatch(/whole number from 1/);
    expect(c.do({ type: 'character.hp', op: 'damage', amount: 0, parts: [] })).toMatch(/1 to 6 parts/);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('ticks resources off and back by hand, and rests', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const live = () => c.s.live!;
    expect(resourceMax(c.s, 'feature:second-wind')).toBe(1);
    c.do({ type: 'character.resource', resource: 'feature:second-wind', used: 1 });
    expect(live().usesSpent).toEqual({ 'second-wind': 1 });
    expect(c.do({ type: 'character.resource', resource: 'feature:second-wind', used: 2 })).toMatch(/from 0 to 1/);
    expect(c.do({ type: 'character.resource', resource: 'feature:rage', used: 1 })).toMatch(/has no "feature:rage"/);
    expect(c.do({ type: 'character.resource', resource: 'slot:1', used: 1 })).toMatch(/has no "slot:1"/);
    expect(c.do({ type: 'character.resource', resource: 'feature:second-wind', used: 1 }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    c.do({ type: 'character.resource', resource: 'hit-dice', used: 1 });
    expect(live().hitDice).toBe(0);

    c.do({ type: 'character.hp', op: 'damage', amount: 5 });
    c.do({ type: 'character.rest', kind: 'short' });
    expect(live()).toMatchObject({ usesSpent: {}, hp: 9, hitDice: 0 });
    c.do({ type: 'character.rest', kind: 'long' });
    expect(live()).toMatchObject({ hp: 14, hitDice: 1 });
    /* A short rest spends hit dice: d10 + Con 3 each, up to the maximum. */
    c.do({ type: 'character.hp', op: 'damage', amount: 12 });
    expect(c.do({ type: 'character.rest', kind: 'short', hitDice: 2 })).toMatch(/from 0 to 1/);
    const r = c.do({ type: 'character.rest', kind: 'short', hitDice: 1 }, { rolls: [4] });
    expect(r).toEqual([expect.objectContaining({ type: 'character.rested', spent: { die: 10, rolls: [4], healed: 7 } })]);
    expect(live()).toMatchObject({ hp: 9, hitDice: 0 });
    c.do({ type: 'character.rest', kind: 'long' });
    c.do({ type: 'character.hp', op: 'set', amount: 0 });
    expect(c.do({ type: 'character.rest', kind: 'long' })).toMatch(/at least 1 hit point/);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('Arcane Recovery: spent slots won back on a short rest, up to half the wizard level, once a day', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    /* A 5th-level wizard's sheet, by hand: slots and the feature. */
    const sh = c.s.sheet!;
    sh.classes = [{ classId: 'srd51:class:wizard', level: 5, subclass: null }];
    sh.spellcasting = { ...(sh.spellcasting ?? {}), slots: [0, 4, 3, 2, 0, 0, 0, 0, 0, 0] } as never;
    const wizard = SRD_CONTENT.classes.find((k) => k.id === 'srd51:class:wizard')!;
    const feature = wizard.levels['1']!.grants.features!.find((f) => f.id === 'arcane-recovery')!;
    sh.features.push({ ...feature, source: 'srd51:class:wizard' });
    expect(slotRecoveryOf(c.s)).toEqual({ featureId: 'arcane-recovery', name: 'Arcane Recovery', budget: 3, maxLevel: 5 });
    c.do({ type: 'character.resource', resource: 'slot:1', used: 3 });
    c.do({ type: 'character.resource', resource: 'slot:2', used: 2 });
    /* No more than 3 slot levels, and only slots that were spent. */
    expect(c.do({ type: 'character.rest', kind: 'short', recover: [2, 2] })).toMatch(/adding up to 3 at most/);
    expect(c.do({ type: 'character.rest', kind: 'short', recover: [3] })).toMatch(/no spent level 3 slot/);
    const r = c.do({ type: 'character.rest', kind: 'short', recover: [2, 1] });
    expect(r).toEqual([
      expect.objectContaining({ type: 'character.rested', recovered: { featureId: 'arcane-recovery', name: 'Arcane Recovery', levels: [2, 1] } }),
    ]);
    expect(c.s.live!.slotsUsed!.slice(1, 3)).toEqual([2, 1]);
    /* Once a day: a long rest gives it back. */
    expect(slotRecoveryOf(c.s)).toBeNull();
    expect(c.do({ type: 'character.rest', kind: 'short', recover: [1] })).toMatch(/nothing that wins back/);
    c.do({ type: 'character.rest', kind: 'long' });
    expect(slotRecoveryOf(c.s)).not.toBeNull();
  });

  it('Natural Recovery (Circle of the Land): the same short-rest pick, on half the druid level', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const sh = c.s.sheet!;
    sh.classes = [{ classId: 'srd51:class:druid', level: 3, subclass: 'land-forest' }];
    const druid = SRD_CONTENT.classes.find((k) => k.id === 'srd51:class:druid')!;
    const land = druid.levels['2']!.choices!.find((x) => x.id === 'circle')!.options!.find((o) => o.id === 'land-forest')!;
    const feature = land.grants!.features!.find((f) => f.id === 'natural-recovery')!;
    sh.features.push({ ...feature, source: 'srd51:class:druid' });
    expect(slotRecoveryOf(c.s)).toEqual({ featureId: 'natural-recovery', name: 'Natural Recovery', budget: 2, maxLevel: 5 });
  });

  it('prepares spells after finalizing: only what the class allows, no more than its limit', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Mira' });
    const sp = (...ids: string[]) => ids.map((id) => `srd51:spell:${id}`);
    c.do({
      type: 'character.saveDraft',
      build: {
        race: 'srd51:race:human',
        subrace: null,
        classId: 'srd51:class:cleric',
        background: 'srd51:background:acolyte',
        abilities: { method: 'standard-array', base: { str: 12, dex: 13, con: 14, int: 10, wis: 15, cha: 8 } },
        choices: {
          'background/languages': ['elvish', 'giant'],
          'race/language': ['dwarvish'],
          'class/skills': ['history', 'medicine'],
          'class/cantrips': sp('sacred-flame', 'guidance', 'light'),
          'class/domain': ['life'],
          'class/equip-1': ['mace'],
          'class/equip-2': ['scale-mail'],
          'class/equip-3': ['crossbow'],
          'class/equip-4': ['priests'],
        },
        details: { name: 'Mira' },
      },
    });
    expect(c.do({ type: 'character.finalize' })).not.toBeTypeOf('string');
    expect(c.s.sheet!.spellcasting!.slots[1]).toBe(2);
    c.do({ type: 'character.prepare', spells: sp('healing-word', 'bless', 'guiding-bolt') });
    /* Bless is a domain spell: always prepared, not counted. */
    expect(c.s.sheet!.casting!.prepared).toEqual(sp('healing-word', 'guiding-bolt'));
    expect(c.s.sheet!.spellcasting!.spells).toEqual(expect.arrayContaining(sp('guiding-bolt', 'bless', 'cure-wounds', 'light')));
    expect(c.do({ type: 'character.prepare', spells: sp('spiritual-weapon') })).toMatch(/Spiritual Weapon is not a spell you can prepare/);
    expect(c.do({ type: 'character.prepare', spells: sp('shield-of-faith', 'sanctuary', 'command', 'detect-magic', 'guiding-bolt') })).toMatch(
      /prepare 4 spells/,
    );
    expect(c.do({ type: 'character.prepare', spells: [] }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('refreshes a stored sheet to the rules as they now read, and only then', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    expect(c.do({ type: 'character.refresh' })).toMatch(/only a finished character/);
    c.do({ type: 'character.finalize' });
    expect(c.do({ type: 'character.refresh' })).toMatch(/up to date/);
    /* A sheet stored under older rules: every weapon at hand. */
    c.s = { ...c.s, sheet: { ...c.s.sheet!, attacks: [...c.s.sheet!.attacks, { ...c.s.sheet!.attacks[0]!, id: 'old' }] } };
    expect(c.do({ type: 'character.refresh' })).toHaveLength(1);
    expect(c.s.sheet!.attacks.some((a) => a.id === 'old')).toBe(false);
    expect(c.do({ type: 'character.refresh' }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
  });

  it('lets armor be worn without proficiency or the Strength for it, and says so', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Pip' });
    c.do({ type: 'character.saveDraft', build: halfElfRogue() });
    c.do({ type: 'character.finalize' });
    const sheet = () => c.s.sheet!;
    expect(sheet().armorAlerts).toBeUndefined();
    /* A rogue in plate: allowed, with Strength 8 against plate's 15. */
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:armor:plate' });
    expect(c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:plate', on: true })).toHaveLength(1);
    expect(sheet().armorWorn).toBe('srd51:armor:plate');
    expect(sheet().ac.value).toBe(18);
    expect(sheet().armorAlerts).toEqual([
      { item: 'srd51:armor:plate', name: 'Plate armor', kind: 'proficiency' },
      { item: 'srd51:armor:plate', name: 'Plate armor', kind: 'strength', need: 15 },
    ]);
    /* A shield is left aside unless put on by hand; then it counts, and is said too. */
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:armor:shield' });
    expect(sheet().shield).toBe(false);
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:shield', on: true });
    expect(sheet().shield).toBe(true);
    expect(sheet().ac.value).toBe(20);
    expect(sheet().armorAlerts?.map((x) => x.item)).toContain('srd51:armor:shield');
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:plate', on: false });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:shield', on: false });
    expect(sheet().armorAlerts).toBeUndefined();
  });

  it('makes one of a weapon, armor or shield one of a kind: a bonus, brands, a name, and back to plain', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const sheet = () => c.s.sheet!;
    const axe = 'srd51:weapon:battleaxe';
    const was = sheet().attacks.find((a) => a.source === axe)!;
    const ac = sheet().ac.value;
    const adjust = (item: string, mod: unknown, actor?: { userId: string }) =>
      c.do({ type: 'character.inventory', op: 'adjust', item, mod } as never, actor ? { actor } : undefined);
    /* A +1 battleaxe of holy wrath: taken off its stack, at hand in its place, its numbers on every attack with it. */
    expect(adjust(axe, { hit: 1, dmg: 1, brands: [{ id: 'holy-avenger' }, { id: 'elemental', element: 'fire', dice: '1d6' }] })).toHaveLength(1);
    const own = `${axe}#1`;
    expect(sheet().items.find((x) => x.id === own)).toMatchObject({ name: 'Battleaxe +1 (Holy Avenger)', qty: 1, equipped: true, base: axe });
    expect(sheet().items.some((x) => x.id === axe)).toBe(false);
    const now = sheet().attacks.find((a) => a.source === own)!;
    expect(now.toHit).toBe(was.toHit + 1);
    expect(now.damage[0]!.bonus).toBe(was.damage[0]!.bonus + 1);
    expect(now.damage[1]).toEqual({ dice: '1d6', bonus: 0, type: 'fire' });
    expect(now.conditional).toContainEqual({ id: 'holy-avenger', name: 'Holy Avenger', dice: '2d10', type: 'radiant', vs: ['fiend', 'undead'] });
    expect(sheet().traits?.holyAura).toEqual({ rangeFt: 10 });
    /* Changed again, with a name of its own; a bad one refused. */
    adjust(own, { name: 'Oathkeeper', hit: 2, dmg: 2, brands: [{ id: 'bane', types: ['giant'], dice: '2d6', type: 'slashing' }] });
    expect(sheet().items.find((x) => x.id === own)?.name).toBe('Oathkeeper');
    expect(sheet().traits?.holyAura).toBeUndefined();
    expect(adjust(own, { hit: 9 })).toMatch(/-5 to \+5/);
    expect(adjust(own, { ac: 1 })).toMatch(/no AC bonus/);
    expect(adjust(own, { brands: [{ id: 'bane', types: ['kobold'], dice: '2d6', type: 'fire' }] })).toMatch(/kinds of creature/);
    expect(c.do({ type: 'character.inventory', op: 'add', item: own })).toMatch(/one of a kind/);
    /* The GM may too; someone else may not. */
    expect(adjust(own, { hit: 3, dmg: 3 }, { userId: 'u-other' })).toMatch(/forbidden/);
    /* Plain again: back on its stack, still at hand. */
    adjust(own, null);
    expect(sheet().items.find((x) => x.id === axe)).toMatchObject({ qty: 1, equipped: true });
    expect(sheet().attacks.find((a) => a.source === axe)).toEqual(was);
    /* Armor and a shield: their bonus to AC. */
    const armor = sheet().armorWorn!;
    adjust(armor, { ac: 2 });
    expect(sheet().armorWorn).toBe(`${armor}#1`);
    expect(sheet().ac.value).toBe(ac + 2);
    expect(adjust(`${armor}#1`, { hit: 1 })).toMatch(/no bonus to hit/);
    /* A shield made +1 out of three: the better one carried. */
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:armor:shield', qty: 3 - (sheet().items.find((x) => x.id === 'srd51:armor:shield')?.qty ?? 0) });
    c.do({ type: 'character.inventory', op: 'wield', hand: 'unarmed' });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:shield', on: true });
    const shielded = sheet().ac.value;
    adjust('srd51:armor:shield', { ac: 1 });
    expect(sheet().ac.value).toBe(shielded + 1);
    expect(
      sheet()
        .items.filter((x) => x.kind === 'shield')
        .map((x) => [x.qty, x.equipped]),
    ).toEqual([
      [2, false],
      [1, true],
    ]);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('turns brands into what the scene uses: Swift, Defending, Vicious, Resistance, Adamantine, Mithral, Arrow-catching', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const sheet = () => c.s.sheet!;
    const adjust = (item: string, mod: unknown) => c.do({ type: 'character.inventory', op: 'adjust', item, mod } as never);
    const axe = 'srd51:weapon:battleaxe';
    /* A +2 vicious, swift, defending battleaxe: a bonus-action copy of its attack, and 2 to move to AC. */
    adjust(axe, { hit: 2, dmg: 2, brands: [{ id: 'vicious' }, { id: 'swift' }, { id: 'defending' }] });
    const own = sheet().attacks.find((a) => a.source === `${axe}#1`)!;
    expect(own.conditional).toContainEqual({ id: 'vicious', name: 'Vicious', dice: '7', natural20: true });
    expect(sheet().attacks.find((a) => a.id === `${own.id}-swift`)).toMatchObject({ bonusAction: true, toHit: own.toHit });
    expect(sheet().traits?.defending).toEqual({ bonus: 2, attackIds: expect.arrayContaining([own.id]) });
    expect(adjust(`${axe}#1`, { brands: [{ id: 'swift' }, { id: 'swift' }] })).toMatch(/one swift brand/);
    expect(adjust(`${axe}#1`, { brands: [{ id: 'mithral' }] })).toMatch(/not a brand for a weapon/);
    /* Armor of fire resistance, adamantine. */
    const armor = sheet().armorWorn!;
    expect(adjust(armor, { brands: [{ id: 'arrow-catching' }] })).toMatch(/not a brand for armor/);
    adjust(armor, { brands: [{ id: 'resistance', type: 'fire' }, { id: 'adamantine' }] });
    expect(sheet().resist).toContain('fire');
    expect(sheet().traits?.adamantine).toBe(true);
    /* Told on the map as standing effects: the armor worn, with what it does. */
    expect(sheet().traits?.gear).toContainEqual({ name: expect.any(String), kind: 'armor', detail: expect.stringMatching(/Resistance: fire.*Adamantine/) });
    /* An arrow-catching shield counts only in use. */
    const shield = 'srd51:armor:shield';
    if (!sheet().items.some((x) => x.id === shield)) c.do({ type: 'character.inventory', op: 'add', item: shield });
    adjust(shield, { brands: [{ id: 'arrow-catching' }] });
    c.do({ type: 'character.inventory', op: 'wield', hand: 'unarmed' });
    c.do({ type: 'character.inventory', op: 'equip', item: `${shield}#1`, on: true });
    expect(sheet().traits?.arrowCatching).toBe(true);
    c.do({ type: 'character.inventory', op: 'equip', item: `${shield}#1`, on: false });
    expect(sheet().traits?.arrowCatching).toBeUndefined();
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
    /* Mithral: no Strength needed, no stealth lost. */
    const plate = withGear(SRD_CONTENT, [{ id: 'srd51:armor:plate#1', mod: { brands: [{ id: 'mithral' }] } }]).armor.find(
      (a) => a.id === 'srd51:armor:plate#1',
    );
    expect(plate).toMatchObject({ strength: 0, stealthDisadvantage: false });
    expect(cleanMod({ brands: [{ id: 'resistance', type: 'fire' }] }, 'shield')).toMatch(/not a brand for a shield/);
  });

  it('makes custom items: a weapon or armor of its own straight in, or a named thing with notes and no powers', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const sheet = () => c.s.sheet!;
    const custom = (item: string, mod: unknown) => c.do({ type: 'character.inventory', op: 'custom', item, mod } as never);
    /* A weapon made one of a kind as it is added: its own name, a bonus, notes. */
    custom('srd51:weapon:rapier', { name: 'Needle', hit: 1, dmg: 1, notes: 'Taken from the duke.' });
    const needle = sheet().items.find((x) => x.id === 'srd51:weapon:rapier#1')!;
    expect(needle).toMatchObject({ name: 'Needle', kind: 'weapon', base: 'srd51:weapon:rapier', mod: { notes: 'Taken from the duke.' } });
    /* A custom item: a name and notes, carried as gear; no bonuses or brands, and never nameless. */
    custom('custom', { name: 'Locket of Ilse', notes: 'Warm to the touch.' });
    expect(sheet().items.find((x) => x.id === 'custom#1')).toMatchObject({ name: 'Locket of Ilse', kind: 'gear', mod: { notes: 'Warm to the touch.' } });
    expect(custom('custom', { notes: 'no name' })).toMatch(/needs a name/);
    expect(custom('custom', { name: 'Charm', hit: 1 })).toMatch(/no bonuses/);
    expect(custom('srd51:gear:rope-hempen-50-feet', { name: 'Rope' })).toMatch(/made from a weapon/);
    /* Adjusted again: notes change, the name stays; it is taken away like anything else. */
    c.do({ type: 'character.inventory', op: 'adjust', item: 'custom#1', mod: { name: 'Locket of Ilse', notes: 'Cold now.' } });
    expect(sheet().items.find((x) => x.id === 'custom#1')!.mod).toEqual({ name: 'Locket of Ilse', notes: 'Cold now.' });
    expect(c.do({ type: 'character.inventory', op: 'adjust', item: 'custom#1', mod: null })).toMatch(/needs a name/);
    /* Notes alone make a plain item one of a kind. */
    c.do({ type: 'character.inventory', op: 'adjust', item: 'srd51:weapon:battleaxe', mod: { notes: 'Notched.' } });
    expect(sheet().items.find((x) => x.id === 'srd51:weapon:battleaxe#1')!.mod).toEqual({ notes: 'Notched.' });
    expect(cleanMod({ notes: 'x'.repeat(501) })).toMatch(/up to 500/);
    c.do({ type: 'character.inventory', op: 'remove', item: 'custom#1' });
    expect(sheet().items.some((x) => x.id === 'custom#1')).toBe(false);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('keeps a thrown set apart: darts go there, a dagger readied to throw, and slots for wondrous items', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const sheet = () => c.s.sheet!;
    const add = (item: string, qty = 1) => c.do({ type: 'character.inventory', op: 'add', item, qty });
    add('srd51:weapon:dart', 10);
    add('srd51:weapon:dagger');
    /* A dart is thrown, never shot: equipping it readies the thrown set, not the ranged one. */
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:dart', on: true });
    expect(sheet().wield).toMatchObject({ hand: 'thrown', ranged: [], thrown: ['srd51:weapon:dart'] });
    expect(sheet().attacks.map((a) => a.id)).toEqual(['dart']);
    /* A dagger readied to throw takes the dart's place there; the battleaxe stays in the melee set. */
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:dagger', on: true, as: 'thrown' });
    expect(sheet().wield).toMatchObject({ hand: 'thrown', melee: ['srd51:weapon:battleaxe'], thrown: ['srd51:weapon:dagger'] });
    c.do({ type: 'character.inventory', op: 'wield', hand: 'melee' });
    expect(sheet().attacks.some((a) => a.id.endsWith('-thrown'))).toBe(false);
    expect(c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:battleaxe', on: true, as: 'thrown' })).toMatch(/not thrown/);
    /* A dart is only thrown; a handaxe may be swung or thrown, and stand in both sets at once. */
    expect(c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:dart', on: true, as: 'melee' })).toMatch(/not a melee weapon/);
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:handaxe', on: true, as: 'thrown' });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:handaxe', on: true, as: 'melee' });
    expect(sheet().wield).toMatchObject({ melee: ['srd51:weapon:handaxe'], thrown: ['srd51:weapon:dagger', 'srd51:weapon:handaxe'] });

    /* Rings: two at once, the oldest making room for a third; a cloak in its own slot. */
    add('srd51:magic:ring-of-protection');
    add('srd51:magic:ring-of-warmth');
    add('srd51:magic:ring-of-swimming');
    add('srd51:magic:cloak-of-protection');
    const on = () =>
      sheet()
        .items.filter((x) => x.slot && x.equipped)
        .map((x) => x.id.split(':').pop());
    expect(sheet().items.find((x) => x.id === 'srd51:magic:cloak-of-protection')).toMatchObject({ kind: 'gear', slot: 'shoulders', equipped: false });
    for (const r of ['ring-of-protection', 'ring-of-warmth', 'ring-of-swimming', 'cloak-of-protection'])
      c.do({ type: 'character.inventory', op: 'equip', item: `srd51:magic:${r}`, on: true });
    expect(on()).toEqual(['ring-of-warmth', 'ring-of-swimming', 'cloak-of-protection']);
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:magic:ring-of-warmth', on: false });
    c.do({ type: 'character.inventory', op: 'remove', item: 'srd51:magic:cloak-of-protection' });
    expect(on()).toEqual(['ring-of-swimming']);
    expect(c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:item:holy-symbol', on: true })).toMatch(/not worn/);
  });

  it('changes what is carried after finalizing: add, remove, equip and unequip', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const sheet = () => c.s.sheet!;
    const item = (id: string) => sheet().items.find((x) => x.id === `srd51:${id}`);
    const attacks = () => sheet().attacks.map((a) => a.id);
    expect(item('weapon:battleaxe')).toMatchObject({ kind: 'weapon', equipped: true });
    expect(item('armor:chain-mail')).toMatchObject({ kind: 'armor', equipped: true });
    expect(item('armor:shield')).toMatchObject({ kind: 'shield', equipped: true });
    expect(item('item:holy-symbol')).toMatchObject({ kind: 'gear', equipped: false });
    expect(sheet().ac.value).toBe(19);

    c.do({ type: 'character.inventory', op: 'remove', item: 'srd51:weapon:handaxe', qty: 1 });
    expect(item('weapon:handaxe')!.qty).toBe(1);
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:battleaxe', on: false });
    expect(item('weapon:battleaxe')!.equipped).toBe(false);
    expect(attacks().some((a) => a.startsWith('battleaxe'))).toBe(false);
    /* The melee hand empty: the thrown set (a handaxe) is taken up. */
    expect(attacks()).toEqual(['handaxe-thrown']);
    c.do({ type: 'character.inventory', op: 'wield', hand: 'unarmed' });
    expect(attacks()).toEqual(['unarmed']);
    /* A weapon added once some are put away is not at hand until equipped. */
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:weapon:longsword' });
    expect(item('weapon:longsword')).toMatchObject({ qty: 1, equipped: false });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:longsword', on: true });
    expect(attacks().some((a) => a.startsWith('longsword'))).toBe(true);
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:item:rope-hempen-50-feet', qty: 2 });
    expect(item('item:rope-hempen-50-feet')).toMatchObject({ name: 'Rope, hempen (50 feet)', qty: 2 });

    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:shield', on: false });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:chain-mail', on: false });
    expect(sheet().ac.value).toBe(11);
    expect(sheet().attacks.some((a) => a.id === 'longsword-2h')).toBe(true);
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:chain-mail', on: true });
    expect(sheet().ac.value).toBe(17);
    c.do({ type: 'character.inventory', op: 'remove', item: 'srd51:armor:chain-mail' });
    expect(item('armor:chain-mail')).toBeUndefined();
    expect(sheet().ac.value).toBe(11);

    /* Two light weapons fill both hands, and the shield is set aside; so does any two-handed weapon. */
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:weapon:dagger' });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:dagger', on: true });
    expect(item('weapon:longsword')!.equipped).toBe(false);
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:handaxe', on: true });
    expect([item('weapon:dagger')!.equipped, item('weapon:handaxe')!.equipped]).toEqual([true, true]);
    expect(attacks()).not.toContain('unarmed');
    /* A light weapon in each hand: the off hand's strike, brought along by the Attack action unless turned off. */
    expect(sheet().traits?.offHand).toEqual({ attackId: 'handaxe' });
    expect(sheet().wield?.dual).toBe(true);
    c.do({ type: 'character.inventory', op: 'dual', on: false });
    expect(sheet().wield?.dual).toBe(false);
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:shield', on: true });
    expect(sheet().ac.value).toBe(11);
    expect(sheet().wield).toMatchObject({ melee: ['srd51:weapon:dagger', 'srd51:weapon:handaxe'], shieldIdle: true });
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:weapon:greataxe' });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:greataxe', on: true });
    expect(sheet().wield).toMatchObject({ hand: 'melee', melee: ['srd51:weapon:greataxe'], shieldIdle: true });
    expect(sheet().ac.value).toBe(11);

    /* A ranged set beside the melee one; the wield picks which is in hand, or none, and empty hands take up the shield. */
    expect(c.do({ type: 'character.inventory', op: 'wield', hand: 'ranged' })).toMatch(/no ranged weapon readied/);
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:weapon:shortbow' });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:shortbow', on: true });
    expect(sheet().wield).toEqual({
      hand: 'ranged',
      melee: ['srd51:weapon:greataxe'],
      ranged: ['srd51:weapon:shortbow'],
      thrown: ['srd51:weapon:handaxe'],
      shieldIdle: true,
    });
    expect(attacks()).toEqual(['shortbow']);
    c.do({ type: 'character.inventory', op: 'wield', hand: 'melee' });
    expect(attacks()).toEqual(['greataxe']);
    c.do({ type: 'character.inventory', op: 'wield', hand: 'unarmed' });
    expect(attacks()).toEqual(['unarmed']);
    expect(sheet().ac.value).toBe(13);
    expect(item('weapon:greataxe')!.equipped).toBe(true);

    /* Two hand crossbows: a ranged pair, readied at once without a shield. */
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:armor:shield', on: false });
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:weapon:hand-crossbow', qty: 2 });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:hand-crossbow', on: true });
    expect(sheet().wield).toMatchObject({ hand: 'ranged', ranged: ['srd51:weapon:hand-crossbow', 'srd51:weapon:hand-crossbow'] });
    expect(attacks()).toEqual(['hand-crossbow']);

    /* Magic items are carried like gear; the GM plays their magic. */
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:magic:ring-of-protection' });
    expect(item('magic:ring-of-protection')).toMatchObject({ name: 'Ring of protection', kind: 'gear', qty: 1 });
    expect(sheet().ac.value).toBe(11);

    expect(c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:item:rope-hempen-50-feet', on: true })).toMatch(/is not worn or wielded/);
    expect(c.do({ type: 'character.inventory', op: 'add', item: 'srd51:item:vorpal-anything' })).toMatch(/unknown item/);
    expect(c.do({ type: 'character.inventory', op: 'remove', item: 'srd51:weapon:handaxe', qty: 2 })).toMatch(/remove 1 to 1/);
    expect(c.do({ type: 'character.inventory', op: 'add', item: 'srd51:weapon:dagger' }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('sets the gold in the purse, and only counted things', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const gold = () => c.s.sheet!.items.find((x) => x.id === 'srd51:item:gp')?.qty;
    c.do({ type: 'character.inventory', op: 'set', item: 'srd51:item:gp', qty: 2500 });
    expect(gold()).toBe(2500);
    c.do({ type: 'character.inventory', op: 'set', item: 'srd51:item:gp', qty: 0 });
    expect(gold()).toBeUndefined();
    c.do({ type: 'character.inventory', op: 'set', item: 'srd51:item:gp', qty: 7 });
    expect(gold()).toBe(7);
    expect(c.do({ type: 'character.inventory', op: 'set', item: 'srd51:item:gp', qty: -1 })).toMatch(/0 to 999,999/);
    expect(c.do({ type: 'character.inventory', op: 'set', item: 'srd51:weapon:handaxe', qty: 5 })).toMatch(/not set/);
  });

  it('takes conditions and effects off by hand, and keeps the player’s notes', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    /* As a map would leave him: prone, and held by a net that restrains. */
    const net = {
      id: 'sc-1/9',
      spellId: 'gm',
      name: 'Net',
      caster: { id: 'ch-1', sceneId: null },
      concentration: false,
      conditions: ['restrained' as const],
      mods: {},
      repeatSave: null,
      endsOnDamage: false,
      endsAt: null,
      tickOn: null,
    };
    c.s = { ...c.s, live: { ...c.s.live!, conditions: ['prone', 'restrained'], effects: [net] } };
    expect(c.do({ type: 'character.condition.remove', condition: 'restrained' })).toMatch(/end the effect/);
    expect(c.do({ type: 'character.condition.remove', condition: 'prone' }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    c.do({ type: 'character.condition.remove', condition: 'prone' });
    expect(c.s.live!.conditions).toEqual(['restrained']);
    c.do({ type: 'character.effect.end', effectId: 'sc-1/9' }, { campaign: undefined });
    expect(c.s.live!.effects).toEqual([]);
    expect(c.s.live!.conditions).toEqual([]);
    expect(c.do({ type: 'character.effect.end', effectId: 'sc-1/9' })).toMatch(/no such effect/);

    c.do({ type: 'character.notes', notes: 'Owes Pip three silver.\n' });
    expect(c.s.notes).toBe('Owes Pip three silver.');
    expect(c.do({ type: 'character.notes', notes: 'x' }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
  });

  it('gives and spends inspiration', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    expect(c.s.live!.inspiration).toBeUndefined();
    c.do({ type: 'character.inspiration', on: true });
    expect(c.s.live!.inspiration).toBe(true);
    expect(c.do({ type: 'character.inspiration', on: true })).toMatch(/already inspired/);
    c.do({ type: 'character.inspiration', on: false });
    expect(c.s.live!.inspiration).toBe(false);
    expect(c.do({ type: 'character.inspiration', on: true }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('has a picture of its own, set by the owner or the GM, which its token shows on any map', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.portrait', art: 'p1' });
    expect(c.s.portrait).toBe('p1');
    expect(c.do({ type: 'character.portrait', art: 'p1' })).toMatch(/already has that picture/);
    expect(c.do({ type: 'character.portrait', art: 'c3' })).toMatch(/p<number> or builtin/);
    expect(c.do({ type: 'character.portrait', art: 'p2' }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    c.s = { ...c.s, campaign: { id: 'camp-1', status: 'approved' } };
    expect(c.do({ type: 'character.portrait', art: 'p2' }, { actor: { userId: 'u-other' }, campaign: campaign() })).toMatch(/forbidden/);
    c.do({ type: 'character.portrait', art: 'p2' }, { actor: { userId: 'u-gm' }, campaign: campaign({ actorRole: 'gm' }) });
    expect(c.s.portrait).toBe('p2');

    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const t = new Table();
    t.w.characters['ch-1'] = c.s;
    t.do({ type: 'token.place', characterId: 'ch-1', pos: sq(2, 1), art: 'builtin/x.webp' });
    expect(t.c('ch-1').art).toBe('p2');
    expect(() => t.do({ type: 'token.art', tokenId: 'ch-1', art: 'c1' })).toThrow(/belongs to the character/);
    t.w.characters['ch-1'] = { ...t.w.characters['ch-1']!, portrait: null };
    expect(t.c('ch-1').art).toBeNull();
  });

  it('sanitizes drafts sent by clients', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'X' });
    c.do({ type: 'character.saveDraft', build: { race: 'srd51:race:human', hack: 1, details: { name: 'Y'.repeat(500) } } as never });
    expect(c.s.build.race).toBe('srd51:race:human');
    expect(c.s.build.details.name).toHaveLength(80);
    expect(Object.keys(c.s.build)).not.toContain('hack');
  });

  it('stands on a scene as itself: stats from the sheet, vitals from the character', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    const t = new Table();
    t.w.characters['ch-1'] = c.s;
    const place: SceneIntent = { type: 'token.place', characterId: 'ch-1', pos: sq(2, 1) };
    t.do(place);
    t.start([10]);
    expect(t.c('ch-1')).toMatchObject({ ac: 19, hp: 14, speedFt: 25, initiative: 11, resist: ['poison'], controller: OWNER.userId });
    expect(t.types(t.do({ type: 'turn.end', creatureId: 'ch-1' }, [], GM))).toEqual(['time.advanced', 'turn.started']);
    expect(t.w.characters['ch-1']!.sceneId).toBe('sc-1');
  });

  it('sets standing orders for reactions, and cannot leave a campaign while on a scene', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.setReactionOrders', orders: { 'opportunity-attack': 'always' } });
    expect(c.s.reactionOrders).toEqual({ 'opportunity-attack': 'always' });
    expect(c.do({ type: 'character.setReactionOrders', orders: { 'opportunity-attack': 'sometimes' } as never })).toMatch(/invalid/);
    expect(c.do({ type: 'character.setReactionOrders', orders: { shield: 'always' } as never })).toMatch(/unknown reaction/);
    c.do({ type: 'character.setReactionOrders', orders: { 'opportunity-attack': 'ask' } });
    expect(c.s.reactionOrders).toEqual({});

    c.s = { ...c.s, campaign: { id: 'camp-1', status: 'approved' }, sceneId: 'sc-1' };
    expect(c.do({ type: 'character.detach' })).toMatch(/remove it first/);
  });
});

describe('Beast-folk races', () => {
  const ours = SRD_CONTENT.races.filter((r) => r.source === 'original');
  const build = (race: string, subrace: string): CharacterBuild => {
    const b = dwarfFighter();
    b.race = race;
    b.subrace = subrace;
    delete b.choices['race/tool'];
    /* Skills no animal gives, so the class picks never clash. */
    b.choices['class/skills'] = ['history', 'acrobatics'];
    b.background = 'graywatch:background:custom';
    delete b.choices['background/languages'];
    b.choices['background/skills'] = ['arcana', 'medicine'];
    b.choices['background/proficiencies'] = ['dice-set', 'dwarvish'];
    b.details = { name: 'Tamsin', backgroundName: 'Wanderer', backgroundFeature: 'Knows the back roads.' };
    b.choices['race/language'] = ['sylvan'];
    return b;
  };

  it('eight of them, each with two or three subraces, all marked as ours', () => {
    expect(ours.map((r) => r.name)).toEqual(['Reynar', 'Brackan', 'Felari', 'Lupren', 'Pardin', 'Whisken', 'Cervan', 'Bramblin']);
    for (const r of ours) {
      expect(r.subraces.length, r.id).toBeGreaterThanOrEqual(2);
      expect(r.subraces.length, r.id).toBeLessThanOrEqual(3);
      for (const s of r.subraces) expect(s.source, s.id).toBe('original');
    }
  });

  it('every subrace builds cleanly', () => {
    for (const race of ours)
      for (const sub of race.subraces) {
        const r = deriveSheet(build(race.id, sub.id));
        expect(r.errors, sub.id).toEqual([]);
        expect(r.pending, sub.id).toEqual([]);
        expect(r.sheet.subrace, sub.id).toBe(sub.name);
      }
  });

  it('natural weapons, pack tactics and the rest land on the sheet', () => {
    const wolf = deriveSheet(build('original:race:lupren', 'original:subrace:timber-lupren')).sheet;
    expect(wolf.traits?.packTactics).toBe(true);
    /* Str 15 + 0: +2 Con, +1 Wis; bite with Str +2 and proficiency +2. */
    expect(wolf.attacks.find((a) => a.id === 'bite')).toMatchObject({ toHit: 4, damage: [{ dice: '1d6', bonus: 2, type: 'piercing' }] });

    const cat = deriveSheet(build('original:race:felari', 'original:subrace:alley-felari')).sheet;
    /* Claws are finesse: Dex 12 + 2 = 14, but Str 15 is still better. */
    expect(cat.attacks.find((a) => a.id === 'claws')).toMatchObject({ damage: [{ dice: '1d4', bonus: 2, type: 'slashing' }] });
    expect(cat.traits?.lucky).toBe(true);

    const mouse = deriveSheet(build('original:race:whisken', 'original:subrace:hazel-whisken')).sheet;
    expect(mouse.size).toBe('small');
    expect(mouse.speedFt).toBe(25);
    expect(mouse.traits?.noMagicSleep).toBe(true);

    const dog = deriveSheet(build('original:race:brackan', 'original:subrace:courser-brackan')).sheet;
    expect(dog.speedFt).toBe(35);
    /* The bite is a bonus action of its own. */
    expect(dog.attacks.find((a) => a.id === 'bite')).toMatchObject({ bonusAction: true, damage: [{ dice: '1d8', type: 'piercing' }] });
    expect(deriveSheet(build('original:race:reynar', 'original:subrace:frost-reynar')).sheet.resist).toContain('cold');
    expect(deriveSheet(build('original:race:reynar', 'original:subrace:ember-reynar')).sheet.spellcasting?.spells).toContain('srd51:spell:minor-illusion');
  });
});

describe("Graywatch's own subraces", () => {
  const as = (race: string, subrace: string | null) => {
    const b = dwarfFighter();
    b.race = `srd51:race:${race}`;
    b.subrace = subrace && `original:subrace:${subrace}`;
    if (race !== 'dwarf') delete b.choices['race/tool'];
    return b;
  };
  /* Any choice still open (a half-elf's +1s, a lineage's skill) takes its first free option. */
  const settle = (b: CharacterBuild) => {
    for (let i = 0; i < 5; i += 1) {
      const r = deriveSheet(b);
      /* A pick the race now gives already is dropped and chosen again. */
      for (const e of r.errors) if (e.option) b.choices[e.path] = (b.choices[e.path] ?? []).filter((x) => x !== e.option);
      if (!r.pending.length && !r.errors.length) break;
      for (const p of r.pending) {
        const have = new Set(Object.keys(r.sheet.skills).filter((k) => r.sheet.skills[k]!.proficient));
        b.choices[p.id] = p.options
          .map((o) => o.id)
          .filter((id) => !have.has(id) && !r.sheet.languages.includes(id))
          .slice(0, p.count);
      }
    }
    return deriveSheet(b);
  };

  it('every one builds cleanly and is marked as ours', () => {
    const races = SRD_CONTENT.races.filter((r) => r.source !== 'original' && r.subraces.some((x) => x.source === 'original'));
    expect(races.length).toBeGreaterThanOrEqual(8);
    for (const race of races)
      for (const sub of race.subraces.filter((x) => x.source === 'original')) {
        expect(sub.summary, sub.id).toBeTruthy();
        const r = settle(as(race.id.split(':')[2]!, sub.id.split(':')[2]!));
        expect(r.errors, sub.id).toEqual([]);
        expect(r.pending, sub.id).toEqual([]);
        expect(r.sheet.subrace).toBe(sub.name);
      }
  });

  it('is optional for a race the SRD gives none, which stays as it was', () => {
    const r = deriveSheet(as('tiefling', null));
    expect(r.pending.map((p) => p.id)).not.toContain('subrace');
    expect(r.sheet.resist).toEqual(['fire']);
    expect(SRD_CONTENT.races.find((x) => x.id === 'srd51:race:dwarf')!.subraceOptional).toBeUndefined();
  });

  it('a lineage trades the race traits it replaces', () => {
    const r = deriveSheet(as('tiefling', 'stormhorn-tiefling'));
    expect(r.errors).toEqual([]);
    expect(r.sheet.resist).toEqual(['lightning']);
    expect(r.sheet.features.map((f) => f.id)).not.toContain('infernal-legacy');
    expect(r.sheet.speedFt).toBe(35);
    /* Cast with Charisma: standard array Cha 10 + 2 = 12, +1. */
    expect(r.sheet.spellcasting).toMatchObject({ ability: 'cha', attackBonus: 3, spells: ['srd51:spell:shocking-grasp'] });

    const tide = deriveSheet(as('half-elf', 'tidekin-half-elf'));
    expect(tide.choices.map((c) => c.id)).not.toContain('race/skills');
    expect(tide.sheet.resist).toContain('cold');
  });

  it('mechanics land on the sheet', () => {
    const leather = (b: CharacterBuild) => ((b.choices['class/equip-1'] = ['leather-bow']), b);
    const bare = (b: CharacterBuild) => ((b.choices['class/equip-1'] = ['leather-bow']), (b.equipped = { armor: null }), b);
    /* In armor the rime does nothing; without it, +1. */
    expect(deriveSheet(leather(as('tiefling', 'frostmantle-tiefling'))).sheet.ac.value).toBe(deriveSheet(leather(as('tiefling', null))).sheet.ac.value);
    expect(deriveSheet(bare(as('tiefling', 'frostmantle-tiefling'))).sheet.ac.value).toBe(deriveSheet(bare(as('tiefling', null))).sheet.ac.value + 1);
    /* House rule: no darkvision from race or lineage; once dark-adapted eyes, however many grants spoke of it. */
    const delver = deriveSheet(as('dwarf', 'deepdelver-dwarf')).sheet;
    expect(delver.darkvisionFt).toBe(0);
    expect(delver.features.filter((f) => f.id === 'dark-eyes')).toHaveLength(1);
    expect(deriveSheet(as('human', null)).sheet.features.some((f) => f.id === 'dark-eyes')).toBe(false);
    expect(deriveSheet(as('dragonborn', 'hoardsworn-dragonborn')).sheet.initiative).toBe(deriveSheet(as('dragonborn', null)).sheet.initiative + 2);
  });
});

describe('character backups', () => {
  const finished = () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    c.do({ type: 'character.attach', campaignId: 'camp-1' }, { campaign: campaign() });
    c.do({ type: 'character.hp', op: 'damage', amount: 3 });
    c.do({ type: 'character.portrait', art: 'p2' });
    return c;
  };

  it('restores a finished character as it was, out of its campaign and off the map, without the spells of its last fight', () => {
    const from = finished();
    expect(from.s.status).toBe('active');
    const live = from.s.live!;
    live.conditions = ['prone', 'paralyzed'];
    live.effects = [
      { id: 's1/1', spellId: 'hold', name: 'Hold Person', caster: { id: 'm1', sceneId: 's1' }, concentration: true, conditions: ['paralyzed'] } as never,
    ];
    live.concentration = { effectId: 's1/2' } as never;
    const backup = JSON.parse(JSON.stringify(backupOf(from.s)));
    expect(backup.live.conditions).toEqual(['prone']);
    expect([backup.live.effects, backup.live.concentration, backup.campaign, backup.sceneId]).toEqual([[], null, undefined, undefined]);

    const to = new Sheet();
    to.s = emptyCharacter('ch-2');
    to.do({ type: 'character.create', name: 'Brannoc' }, { actor: { userId: 'u-new' } });
    expect(to.do({ type: 'character.restore', character: backup }, { actor: { userId: 'u-other' } })).toMatch(/forbidden/);
    to.do({ type: 'character.restore', character: backup }, { actor: { userId: 'u-new' } });
    expect(to.s).toMatchObject({ id: 'ch-2', ownerId: 'u-new', status: 'active', campaign: null, sceneId: null, levelsGranted: 0, portrait: 'p2' });
    expect([to.s.sheet, to.s.levels, to.s.build, to.s.live!.hp]).toEqual([from.s.sheet, from.s.levels, from.s.build, from.s.live!.hp]);
    expect(replayCharacter('ch-2', to.log)).toEqual(to.s);
    /* Only into a character just made for it. */
    expect(to.do({ type: 'character.restore', character: backup }, { actor: { userId: 'u-new' } })).toMatch(/just created/);
  });

  it('restores a draft, and refuses a backup that is not whole', () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Half done' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    const draft = backupOf(c.s);
    const fresh = () => {
      const t = new Sheet();
      t.do({ type: 'character.create', name: '' });
      return t;
    };
    const t = fresh();
    t.do({ type: 'character.restore', character: draft });
    expect([t.s.status, t.s.build]).toEqual(['draft', c.s.build]);

    const good = backupOf(finished().s);
    expect(fresh().do({ type: 'character.restore', character: { ...good, status: 'new' } as never })).toMatch(/status/);
    expect(fresh().do({ type: 'character.restore', character: { ...good, sheet: null } })).toMatch(/sheet/);
    expect(fresh().do({ type: 'character.restore', character: { ...good, live: null } })).toMatch(/hit points/);
    expect(fresh().do({ type: 'character.restore', character: { ...good, portrait: 'https://x' } })).toMatch(/picture/);
    expect(fresh().do({ type: 'character.restore', character: null as never })).toMatch(/no character/);
  });
});

describe('free feats', () => {
  const rules = (freeFeats: number[]) => ({ ...DEFAULT_RULES, freeFeats });
  const joined = (freeFeats: number[]) => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    c.do({ type: 'character.attach', campaignId: 'camp-1' }, { campaign: campaign({ rules: rules(freeFeats) }) });
    return c;
  };
  const ids = (c: Sheet) => c.s.sheet!.features.map((f) => f.id);

  it('offers a feat, and only a feat, at each level the campaign names', () => {
    const c = joined([1, 3]);
    expect(c.s.build.freeFeats).toEqual([1, 3]);
    const d = deriveSheet(c.s.build, { rolled: c.s.rolled, levels: c.s.levels });
    expect(d.pending.map((p) => p.id)).toEqual(['free@1/feat']);
    const point = d.choices.find((p) => p.id === 'free@1/feat')!;
    expect(point).toMatchObject({ label: 'Free feat (level 1)', asi: true });
    expect(point.options.some((o) => o.id === 'abilities')).toBe(false);
    expect(point.options.some((o) => o.id === 'srd51:feat:grappler')).toBe(true);
  });

  it('is picked on the sheet, does not hold up a level, and comes with the level it is given at', () => {
    const c = joined([1, 2]);
    /* The 1st-level feat came with joining: it waits on the sheet, not on the next level. */
    expect(c.do({ type: 'character.levelUp', choices: {}, hp: 'average' })).toMatch(/still to choose: Free feat \(level 2\)/);
    c.do({ type: 'character.levelUp', choices: { 'free@2/feat': ['graywatch:feat:ambidextrous'] }, hp: 'average' });
    expect(ids(c)).toContain('ambidextrous');
    expect(c.do({ type: 'character.rechoose', path: 'free@1/feat', choices: { 'free@1/feat': ['srd51:feat:grappler'] } })).toBeInstanceOf(Array);
    expect(ids(c)).toEqual(expect.arrayContaining(['grappler', 'ambidextrous']));
    expect(deriveSheet(c.s.build, { rolled: c.s.rolled, levels: c.s.levels }).pending).toEqual([]);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('Crossbow Mechanic (taken as one): two bolts in each crossbow and +1 Dexterity, other weapons as they were', () => {
    const c = joined([1]);
    const dex = c.s.sheet!.abilities.dex;
    c.do({ type: 'character.rechoose', path: 'free@1/feat', choices: { 'free@1/feat': ['graywatch:feat:crossbow-mechanic'] } });
    expect(c.s.sheet!.abilities.dex).toBe(dex + 1);
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:weapon:light-crossbow' });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:light-crossbow', on: true });
    const flagged = c.s.sheet!.attacks.filter((a) => a.doubleLoad).map((a) => a.source);
    expect(flagged).toEqual(['srd51:weapon:light-crossbow']);
  });

  it("critical ranges that widen stack: Improved Critical and Hawk's Eye make 18-20 with a crossbow", () => {
    const c = joined([1]);
    c.do({ type: 'character.rechoose', path: 'free@1/feat', choices: { 'free@1/feat': ['graywatch:feat:hawks-eye'] } });
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:weapon:light-crossbow' });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:light-crossbow', on: true });
    const crit = () => c.s.sheet!.attacks.find((a) => a.source === 'srd51:weapon:light-crossbow')!.critOn;
    expect(crit()).toBe(19);
    c.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    c.do({ type: 'character.levelUp', choices: { 'class@3/archetype': ['champion'] }, hp: 'average' });
    expect(crit()).toBe(18);
  });

  it('Fleet Footed: +10 ft speed, +2 initiative and +1 Dexterity', () => {
    const c = joined([1]);
    const { speedFt, initiative, abilities } = c.s.sheet!;
    c.do({ type: 'character.rechoose', path: 'free@1/feat', choices: { 'free@1/feat': ['graywatch:feat:fleet-footed'] } });
    const dexUp = abilityMod(abilities.dex + 1) - abilityMod(abilities.dex);
    expect(c.s.sheet).toMatchObject({ speedFt: speedFt + 10, initiative: initiative + 2 + dexUp, abilities: { dex: abilities.dex + 1 } });
  });

  it('follows the campaign: changed by the GM, gone on leaving, the picks kept for coming back', () => {
    const c = joined([]);
    expect(c.s.build.freeFeats).toBeUndefined();
    const gm = { actor: { userId: 'u-gm' }, campaign: campaign({ actorRole: 'gm', rules: rules([1]) }) };
    expect(c.do({ type: 'character.syncCampaign' }, { actor: { userId: 'u-p2' }, campaign: campaign({ rules: rules([1]) }) })).toMatch(/forbidden/);
    c.do({ type: 'character.syncCampaign' }, gm);
    expect(c.do({ type: 'character.syncCampaign' }, gm)).toMatch(/nothing changes/);
    c.do({ type: 'character.rechoose', path: 'free@1/feat', choices: { 'free@1/feat': ['srd51:feat:grappler'] } });
    expect(ids(c)).toContain('grappler');

    c.do({ type: 'character.detach' });
    expect(c.s.build.freeFeats).toBeUndefined();
    expect(ids(c)).not.toContain('grappler');
    expect(c.s.build.choices['free@1/feat']).toEqual(['srd51:feat:grappler']);

    c.do({ type: 'character.attach', campaignId: 'camp-1' }, { campaign: campaign({ rules: rules([1]) }) });
    expect(ids(c)).toContain('grappler');
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });
});

describe('Ambidextrous', () => {
  /* A dwarf fighter of 4th level with the given style, a dagger and a handaxe in hand, and the given pick at 4th level. */
  const dual = (style: string, at4: string) => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    const b = dwarfFighter();
    c.do({ type: 'character.saveDraft', build: { ...b, choices: { ...b.choices, 'class/style': [style] } } });
    c.do({ type: 'character.finalize' });
    c.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    c.do({ type: 'character.levelUp', choices: { 'class@3/archetype': ['champion'] }, hp: 'average' });
    expect(Array.isArray(c.do({ type: 'character.levelUp', choices: { 'class@4/asi': [at4] }, hp: 'average' }))).toBe(true);
    c.do({ type: 'character.inventory', op: 'add', item: 'srd51:weapon:dagger' });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:dagger', on: true });
    c.do({ type: 'character.inventory', op: 'equip', item: 'srd51:weapon:handaxe', on: true });
    const sh = c.s.sheet!;
    const hit = (id: string) => sh.attacks.find((a) => a.id === id)!;
    return { sh, dagger: hit('dagger'), handaxe: hit('handaxe') };
  };
  const AMBI = 'graywatch:feat:ambidextrous';
  const HARDY = 'graywatch:feat:hardy-frame';

  it('gives the Two-Weapon Fighting style, and +1 Dexterity', () => {
    const without = dual('defense', HARDY);
    expect(without.sh.traits?.offHand).toEqual({ attackId: 'handaxe' });
    const ambi = dual('defense', AMBI);
    expect(ambi.sh.traits?.offHand).toEqual({ attackId: 'handaxe', fullDamage: true });
    expect(ambi.sh.abilities.dex).toBe(without.sh.abilities.dex + 1);
    expect([ambi.dagger.toHit, ambi.dagger.damage[0]!.bonus]).toEqual([without.dagger.toHit, without.dagger.damage[0]!.bonus]);
  });

  it('with the style already had: +1 to hit and damage with each weapon while one is held in each hand', () => {
    const without = dual('two-weapon', HARDY);
    const ambi = dual('two-weapon', AMBI);
    expect(ambi.sh.traits?.offHand).toEqual({ attackId: 'handaxe', fullDamage: true });
    for (const k of ['dagger', 'handaxe'] as const) {
      expect(ambi[k].toHit).toBe(without[k].toHit + 1);
      expect(ambi[k].damage[0]!.bonus).toBe(without[k].damage[0]!.bonus + 1);
    }
  });
});

describe('multiclassing', () => {
  const CLERIC = 'srd51:class:cleric';
  const WIZARD = 'srd51:class:wizard';
  const fighter = () => {
    const c = new Sheet();
    c.do({ type: 'character.create', name: 'Brannoc' });
    c.do({ type: 'character.saveDraft', build: dwarfFighter() });
    c.do({ type: 'character.finalize' });
    return c;
  };

  it('a level of another class starts it at its own 1st level, with its multiclassing proficiencies only', () => {
    const c = fighter();
    const hp1 = c.s.sheet!.maxHp;
    const con = c.s.sheet!.mods.con + 1; /* hill dwarf toughness */
    expect(c.do({ type: 'character.levelUp', classId: CLERIC, choices: {}, hp: 'average' })).toMatch(/still to choose: .*cantrips.*Divine domain/i);
    const r = c.do({
      type: 'character.levelUp',
      classId: CLERIC,
      choices: {
        'cleric@1/cantrips': ['srd51:spell:sacred-flame', 'srd51:spell:light', 'srd51:spell:guidance'],
        'cleric@1/domain': ['life'],
        'class@2/x': ['y'],
      },
      hp: 'average',
    });
    expect(Array.isArray(r)).toBe(true);
    const sh = c.s.sheet!;
    expect(sh).toMatchObject({ level: 2, classId: 'srd51:class:fighter', profBonus: 2, maxHp: hp1 + 5 + con, hitDice: [10, 8] });
    expect(sh.classes).toEqual([
      { classId: 'srd51:class:fighter', level: 1, subclass: null },
      { classId: CLERIC, level: 1, subclass: 'Life Domain' },
    ]);
    /* No cleric saves, skills or gear; its features and spells, by Wisdom. */
    expect(sh.saveProfs).toEqual(['str', 'con']);
    expect(c.s.build.choices['class@2/x']).toBeUndefined();
    expect(sh.features.map((f) => f.id)).toEqual(expect.arrayContaining(['second-wind', 'spellcasting-cleric']));
    expect(sh.spellcasting).toMatchObject({ ability: 'wis', casterLevel: 2, slots: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0] });
    expect(sh.spellcasting!.spells).toEqual(expect.arrayContaining(['srd51:spell:sacred-flame', 'srd51:spell:bless', 'srd51:spell:cure-wounds']));
    expect(sh.casting).toMatchObject({ list: 'cleric', preparedMax: Math.max(1, sh.mods.wis + 1) });

    /* The next level back in the first class: Fighter 2's Action Surge, keyed as before. */
    c.do({ type: 'character.levelUp', choices: {}, hp: 'average' });
    expect(c.s.sheet!.classes!.map((x) => x.level)).toEqual([2, 1]);
    expect(c.s.sheet!.features.map((f) => f.id)).toContain('action-surge');

    /* A short rest spends the largest hit dice first. */
    c.do({ type: 'character.hp', op: 'damage', amount: 10 });
    const rest = c.do({ type: 'character.rest', kind: 'short', hitDice: 3 }, { rolls: [10, 10, 8] });
    expect(Array.isArray(rest) && rest.find((e) => e.type === 'character.rested')).toMatchObject({ spent: { die: 10, rolls: [10, 10, 8] } });

    /* Down again: the fighter level, then the cleric's with its choices. */
    c.do({ type: 'character.levelDown' });
    c.do({ type: 'character.levelDown' });
    expect(c.s.sheet!.classes).toBeUndefined();
    expect(Object.keys(c.s.build.choices).some((k) => k.startsWith('cleric@'))).toBe(false);
    expect(replayCharacter('ch-1', c.log)).toEqual(c.s);
  });

  it('a second class that casts from its 2nd level (paladin) has slots and something to prepare', () => {
    const r = deriveSheet(dwarfFighter(), {
      levels: [
        { classId: 'srd51:class:fighter', hp: 10 },
        { classId: 'srd51:class:paladin', hp: 6 },
        { classId: 'srd51:class:paladin', hp: 6 },
      ],
    });
    expect(r.sheet.spellcasting).toMatchObject({ ability: 'cha', slots: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0] });
    expect(r.sheet.castings ?? [r.sheet.casting]).toHaveLength(1);
    expect(r.sheet.casting).toMatchObject({ list: 'paladin', maxSpellLevel: 1, preparedMax: Math.max(1, r.sheet.mods.cha + 1) });
    expect(r.sheet.casting!.preparable).toContain('srd51:spell:bless');
    expect(r.sheet.traits?.divineSmite).toBe(true);
  });

  it('takes at most four classes', () => {
    const c = fighter();
    for (const id of ['barbarian', 'monk', 'paladin'])
      expect(Array.isArray(c.do({ type: 'character.levelUp', classId: `srd51:class:${id}`, choices: {}, hp: 'average' }))).toBe(true);
    expect(c.s.sheet!.classes).toHaveLength(MAX_CLASSES);
    expect(c.do({ type: 'character.levelUp', classId: 'srd51:class:sorcerer', choices: {}, hp: 'average' })).toBe('invalid: a character has at most 4 classes');
    /* One of the four, again, is fine. */
    expect(Array.isArray(c.do({ type: 'character.levelUp', classId: 'srd51:class:monk', choices: {}, hp: 'average' }))).toBe(true);
  });

  it('the scores multiclassing asks for only warn; the campaign may turn it off', () => {
    const c = fighter();
    c.do({
      type: 'character.levelUp',
      classId: WIZARD,
      choices: {
        'wizard@1/cantrips': ['srd51:spell:fire-bolt', 'srd51:spell:light', 'srd51:spell:mage-hand'],
        'wizard@1/spellbook': [
          'srd51:spell:magic-missile',
          'srd51:spell:shield',
          'srd51:spell:sleep',
          'srd51:spell:burning-hands',
          'srd51:spell:mage-armor',
          'srd51:spell:detect-magic',
        ],
      },
      hp: 'average',
    });
    expect(c.s.sheet!.classes!.map((x) => x.classId)).toEqual(['srd51:class:fighter', WIZARD]);
    expect(campaignProblems(c.s)).toContain('Wizard needs Intelligence 13 to multiclass (you have Intelligence 8)');
    expect(campaignProblems(c.s, { ...DEFAULT_RULES, startingLevel: 2, multiclassing: false })).toContain('this campaign does not allow multiclassing');
  });

  it('two casting classes pool their slots; each casts by its own ability', () => {
    const build: CharacterBuild = {
      ...dwarfFighter(),
      classId: CLERIC,
      abilities: { method: 'standard-array', base: { str: 10, dex: 12, con: 14, int: 13, wis: 15, cha: 8 } },
      choices: {
        'race/tool': ['smiths-tools'],
        'class/skills': ['history', 'medicine'],
        'class/cantrips': ['srd51:spell:sacred-flame', 'srd51:spell:light', 'srd51:spell:guidance'],
        'class/domain': ['life'],
        'class/equip-1': ['mace'],
        'class/equip-2': ['scale-mail'],
        'class/equip-3': ['simple'],
        'class/equip-3=simple/weapon': ['srd51:weapon:club'],
        'class/equip-4': ['priests'],
        'background/languages': ['elvish', 'giant'],
        'wizard@1/cantrips': ['srd51:spell:fire-bolt', 'srd51:spell:mage-hand', 'srd51:spell:ray-of-frost'],
        'wizard@1/spellbook': [
          'srd51:spell:magic-missile',
          'srd51:spell:shield',
          'srd51:spell:sleep',
          'srd51:spell:burning-hands',
          'srd51:spell:mage-armor',
          'srd51:spell:detect-magic',
        ],
      },
      prepared: ['srd51:spell:magic-missile', 'srd51:spell:shield', 'srd51:spell:guiding-bolt'],
    };
    const levels = [
      { classId: CLERIC, hp: 8 },
      { classId: WIZARD, hp: 4 },
      { classId: WIZARD, hp: 4 },
    ];
    const r = deriveSheet(build, { levels });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    const sc = r.sheet.spellcasting!;
    /* Cleric 1 + wizard 2: a 3rd-level caster's slots. */
    expect(sc.slots.slice(1, 3)).toEqual([4, 2]);
    expect(sc.ability).toBe('wis');
    const int = 8 + r.sheet.profBonus + r.sheet.mods.int;
    expect(sc.bySpell?.['srd51:spell:fire-bolt']).toEqual({ ability: 'int', saveDc: int, attackBonus: r.sheet.profBonus + r.sheet.mods.int });
    expect(sc.bySpell?.['srd51:spell:magic-missile']?.ability).toBe('int');
    expect(sc.bySpell?.['srd51:spell:sacred-flame']).toBeUndefined();
    expect(r.sheet.castings!.map((x) => [x.classId, x.prepared])).toEqual([
      [CLERIC, ['srd51:spell:guiding-bolt']],
      [WIZARD, ['srd51:spell:magic-missile', 'srd51:spell:shield']],
    ]);
  });
});

describe('house rule: no racial darkvision', () => {
  it('dark-adapted eyes give advantage on a save against being blinded, and only that', () => {
    const dwarf = deriveSheet(dwarfFighter()).sheet;
    const c = { traits: dwarf.traits, conditions: [], effects: [], abilities: dwarf.abilities, saveProfs: [], profBonus: 2 } as unknown as Parameters<
      typeof saveContext
    >[0];
    expect(saveContext(c, 'con', ['blinded']).mode).toBe('advantage');
    expect(saveContext(c, 'con', ['magic']).mode).not.toBe('advantage');
  });
});
