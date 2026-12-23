/*
 * The demo battle a newcomer is offered in the welcome window: one map (the
 * broken lookout), five ready-made 3rd-level characters of the Hearth
 * peoples, and a Fang raiding party holding the ruin. Graywatch's own
 * content; the monsters are our own stat blocks.
 */

import type { Ability, CharacterBuild, LevelHp } from '@graywatch/engine';

export const DEMO_TITLE = 'Demo: The Broken Lookout';
export const DEMO_MAP = 'broken-lookout';
export const DEMO_SCENE = 'The broken lookout';
export const DEMO_ENCOUNTER = 'Raiders at the lookout';
export const DEMO_ABOUT =
  'A Fang raiding party has taken the old stone lookout at the edge of the Lantern Vale, and lights its fire there to call more. Five of the Hearth’s folk come up the track to drive them out.';

export interface DemoCharacter {
  /** Its role in a few words, for choosing one to play. */
  role: string;
  build: CharacterBuild;
  /** The choices of levels 2 and 3, in order. */
  levels: { choices: Record<string, string[]>; hp: LevelHp }[];
  /** Where it stands when the battle starts: square (5 ft) column and row. */
  at: [number, number];
  /** Its picture, on its sheet and token: a built-in one (public/art). */
  art: string;
  /** What it has in hand when the battle starts; missing: its melee weapon. */
  hand?: 'ranged';
}

const sp = (...ids: string[]) => ids.map((id) => `srd51:spell:${id}`);
const hearthling = (race: string, subrace: string, classId: string, base: Record<Ability, number>, name: string): CharacterBuild => ({
  race: `original:race:${race}`,
  subrace: `original:subrace:${subrace}`,
  classId: `srd51:class:${classId}`,
  background: 'srd51:background:acolyte',
  abilities: { method: 'standard-array', base },
  choices: {},
  details: { name },
});
const build = (b: CharacterBuild, choices: Record<string, string[]>, prepared?: string[]): CharacterBuild => ({
  ...b,
  choices,
  ...(prepared ? { prepared } : {}),
});

export const DEMO_PARTY: DemoCharacter[] = [
  {
    role: 'Fighter: sword and shield, in the thick of it',
    art: 'builtin/brackan-shieldguard.svg',
    at: [9, 17],
    build: build(hearthling('brackan', 'shepherd-brackan', 'fighter', { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 }, 'Garrick Thornfield'), {
      'race/language': ['elvish'],
      'class/skills': ['athletics', 'intimidation'],
      'class/style': ['defense'],
      'class/equip-1': ['chain'],
      'class/equip-2': ['weapon-shield'],
      'class/equip-2=weapon-shield/weapon': ['srd51:weapon:longsword'],
      'class/equip-3': ['crossbow'],
      'class/equip-4': ['explorers'],
      'background/languages': ['giant', 'sylvan'],
    }),
    levels: [
      { choices: {}, hp: 'average' },
      { choices: { 'class@3/archetype': ['champion'] }, hp: 'average' },
    ],
  },
  {
    role: 'Rogue: quick blade and bow, strikes where it hurts',
    art: 'builtin/whisken-scamp.svg',
    hand: 'ranged',
    at: [11, 17],
    build: build(hearthling('whisken', 'field-whisken', 'rogue', { str: 8, dex: 15, con: 14, int: 12, wis: 13, cha: 10 }, 'Nell Brightwhisker'), {
      'race/language': ['halfling'],
      'class/skills': ['stealth', 'acrobatics', 'perception', 'sleight-of-hand'],
      'class/equip-1': ['shortsword'],
      'class/equip-2': ['shortbow'],
      'class/equip-3': ['burglars'],
      'class/expertise': ['stealth', 'perception'],
      'background/languages': ['elvish', 'sylvan'],
    }),
    levels: [
      { choices: {}, hp: 'average' },
      { choices: { 'class@3/archetype': ['thief'] }, hp: 'average' },
    ],
  },
  {
    role: 'Cleric: heals the hurt, and calls down holy fire',
    art: 'builtin/felari-temple-seer.svg',
    at: [9, 18],
    build: build(
      hearthling('felari', 'temple-felari', 'cleric', { str: 13, dex: 12, con: 14, int: 8, wis: 15, cha: 10 }, 'Sister Maren Ashby'),
      {
        'race/language': ['elvish'],
        'class/skills': ['medicine', 'persuasion'],
        'background/same-skill-insight': ['history'],
        'class/cantrips': sp('sacred-flame', 'guidance', 'spare-the-dying'),
        'class/domain': ['life'],
        'class/equip-1': ['mace'],
        'class/equip-2': ['chain-mail'],
        'class/equip-3': ['crossbow'],
        'class/equip-4': ['priests'],
        'background/languages': ['giant', 'sylvan'],
      },
      sp('healing-word', 'guiding-bolt', 'shield-of-faith', 'sanctuary', 'aid'),
    ),
    levels: [
      { choices: {}, hp: 'average' },
      { choices: {}, hp: 'average' },
    ],
  },
  {
    role: 'Wizard: frail, but strikes from afar with fire and force',
    art: 'builtin/bramblin-thistle-druid.svg',
    at: [11, 18],
    build: build(
      hearthling('bramblin', 'meadow-bramblin', 'wizard', { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 }, 'Tansy Longleap'),
      {
        'race/language': ['elvish'],
        'class/skills': ['arcana', 'investigation'],
        'class/cantrips': sp('fire-bolt', 'ray-of-frost', 'light'),
        'class/spellbook': sp('magic-missile', 'shield', 'sleep', 'burning-hands', 'mage-armor', 'thunderwave'),
        'class/equip-1': ['quarterstaff'],
        'class/equip-2': ['focus'],
        'class/equip-3': ['scholars'],
        'background/languages': ['giant', 'sylvan'],
      },
      sp('magic-missile', 'shield', 'burning-hands', 'thunderwave', 'scorching-ray', 'misty-step'),
    ),
    levels: [
      { choices: { 'class@2/tradition': ['evocation'], 'class@2/spellbook': sp('detect-magic', 'feather-fall') }, hp: 'average' },
      { choices: { 'class@3/spellbook': sp('scorching-ray', 'misty-step') }, hp: 'average' },
    ],
  },
  {
    role: 'Ranger: an archer who marks the quarry',
    art: 'builtin/felari-lynx-ranger.svg',
    hand: 'ranged',
    at: [10, 19],
    build: build(hearthling('felari', 'lynx-felari', 'ranger', { str: 12, dex: 15, con: 13, int: 10, wis: 14, cha: 8 }, 'Ash Redfern'), {
      'race/language': ['elvish'],
      'class/skills': ['survival', 'athletics', 'nature'],
      'class/favored-enemy': ['beasts'],
      'class/favored-enemy=beasts/language': ['dwarvish'],
      'class/favored-terrain': ['forest'],
      'class/equip-1': ['leather'],
      'class/equip-2': ['shortswords'],
      'class/equip-3': ['explorers'],
      'background/languages': ['giant', 'sylvan'],
    }),
    levels: [
      { choices: { 'class@2/style': ['archery'], 'class@2/spells': sp('hunters-mark', 'cure-wounds') }, hp: 'average' },
      { choices: { 'class@3/spells': sp('goodberry'), 'class@3/archetype': ['hunter'], 'class@3/archetype=hunter/prey': ['colossus-slayer'] }, hp: 'average' },
    ],
  },
];

export interface DemoMonster {
  monster: string;
  name?: string;
  at: [number, number];
}

/** The raiders: a howler leading lupren raiders and whelps, with a pardin scout. */
export const DEMO_MONSTERS: DemoMonster[] = [
  { monster: 'original:monster:lupren-howler', name: 'Grask the Howler', at: [9, 7] },
  { monster: 'original:monster:lupren-raider', at: [10, 8] },
  { monster: 'original:monster:lupren-whelp', at: [7, 6] },
  { monster: 'original:monster:lupren-whelp', at: [11, 5] },
  { monster: 'original:monster:lupren-whelp', at: [13, 6] },
  { monster: 'original:monster:pardin-prowler', name: 'Pardin scout', at: [16, 12] },
  /* Lying in wait behind the fallen tree, close to where the party comes in. */
  { monster: 'original:monster:lupren-raider', at: [6, 12] },
  /* Guards before the ruin, one at each side of the gap in its wall. */
  { monster: 'original:monster:lupren-raider', at: [8, 9] },
  { monster: 'original:monster:lupren-raider', at: [12, 9] },
];
