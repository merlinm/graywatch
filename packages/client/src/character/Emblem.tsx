/*
 * A class's or subclass's emblem: a lit roundel with a gilt rim and a motif,
 * drawn here as SVG so it is sharp at any size and needs no image files.
 * Motifs are drawn in a 100 × 100 box, mostly as strokes in the ink colour.
 */

import { useId, type ReactNode } from 'react';

type Palette = { light: string; dark: string; ink: string };

const P = (light: string, dark: string, ink = '#f6e7c1'): Palette => ({ light, dark, ink });

/* Each class's colours; a subclass may bring its own. */
const CLASS: Record<string, { motif: string; palette: Palette }> = {
  barbarian: { motif: 'axe', palette: P('#b4462a', '#2a0b06') },
  bard: { motif: 'lyre', palette: P('#a3437f', '#25081d') },
  cleric: { motif: 'holy', palette: P('#c9a23f', '#2e2006', '#fff6dc') },
  druid: { motif: 'leaf', palette: P('#4f8a3a', '#0d2109') },
  fighter: { motif: 'sword', palette: P('#7d8794', '#15191f') },
  monk: { motif: 'fist', palette: P('#c47a2c', '#2b1503') },
  paladin: { motif: 'shield', palette: P('#d0b45c', '#1f2450', '#fffbe8') },
  ranger: { motif: 'bow', palette: P('#5f7f3b', '#14200a') },
  rogue: { motif: 'dagger', palette: P('#4b4f63', '#0c0d14', '#d8dbe8') },
  sorcerer: { motif: 'spark', palette: P('#c2413f', '#2a0618', '#ffe3c4') },
  warlock: { motif: 'eye', palette: P('#6a3fa0', '#12061f', '#e9d6ff') },
  wizard: { motif: 'staff', palette: P('#3e63b3', '#070f2a', '#dfe9ff') },
};

/* The classes of the Graywatch ruleset. */
const TALENT_CLASS: typeof CLASS = {
  warden: { motif: 'shield', palette: P('#6d7b8a', '#121820') },
  breaker: { motif: 'hammer', palette: P('#b4462a', '#2a0b06') },
  duelist: { motif: 'sword', palette: P('#8a8f99', '#14161a', '#f4f4f6') },
  captain: { motif: 'spears', palette: P('#c9a23f', '#2e2006', '#fff6dc') },
  stalker: { motif: 'bow', palette: P('#5f7f3b', '#14200a') },
  trickster: { motif: 'mask', palette: P('#4b4f63', '#0c0d14', '#d8dbe8') },
  tinker: { motif: 'cog', palette: P('#b07a3a', '#1f1206', '#fff0d8') },
  mender: { motif: 'ankh', palette: P('#4a9a7a', '#06201a', '#eafff4') },
  elementalist: { motif: 'bolt', palette: P('#3e63b3', '#070f2a', '#dfe9ff') },
  caller: { motif: 'wolf', palette: P('#4f8a3a', '#0d2109') },
  spellguard: { motif: 'burst', palette: P('#c06a2a', '#1e0c06', '#fff0d8') },
  enchanter: { motif: 'eye', palette: P('#7a5ab0', '#120a24', '#efe6ff') },
};

const SUB: Record<string, { motif: string; palette?: Palette }> = {
  /* The SRD's */
  berserker: { motif: 'claws', palette: P('#c0392b', '#1f0404') },
  lore: { motif: 'book' },
  life: { motif: 'ankh', palette: P('#e2c46a', '#3a2a08', '#fffbea') },
  champion: { motif: 'crown' },
  'open-hand': { motif: 'enso' },
  devotion: { motif: 'chalice' },
  hunter: { motif: 'target' },
  thief: { motif: 'key' },
  draconic: { motif: 'eyeslit', palette: P('#c8662a', '#2a0b02', '#ffe0a8') },
  fiend: { motif: 'horns', palette: P('#a82a1e', '#1a0303', '#ffd2b0') },
  evocation: { motif: 'burst', palette: P('#e0772b', '#241005', '#fff0d0') },
  /* Graywatch's own */
  stormborn: { motif: 'bolt', palette: P('#4a6fb0', '#0a1226', '#e8f2ff') },
  siegebreaker: { motif: 'hammer', palette: P('#8a6a4a', '#1d1208') },
  sunforged: { motif: 'sun', palette: P('#e0a030', '#3a1a02', '#fff4d6') },
  masks: { motif: 'mask', palette: P('#7a3fa0', '#1a0828') },
  'iron-chorus': { motif: 'notes', palette: P('#7c8590', '#16191d') },
  starlight: { motif: 'star', palette: P('#3e4fa8', '#070a24', '#eef0ff') },
  tide: { motif: 'wave', palette: P('#2f8a9a', '#04191e', '#e4fbff') },
  hearth: { motif: 'hearth', palette: P('#d0742c', '#2a1004', '#ffe9c8') },
  crossroads: { motif: 'signpost', palette: P('#8f8a4a', '#1c1a08') },
  fate: { motif: 'scale', palette: P('#6a5a8a', '#0e0a18', '#efe6d8') },
  ash: { motif: 'feather', palette: P('#b85a2a', '#1e0d08', '#ffd9b0') },
  stone: { motif: 'mountain', palette: P('#7d7468', '#17140f') },
  hive: { motif: 'hexes', palette: P('#d6a22a', '#2a1a02', '#fff3c6') },
  executioner: { motif: 'axe', palette: P('#8a2a22', '#1c0606', '#f2d6c8') },
  defender: { motif: 'wall', palette: P('#6d7b8a', '#121820') },
  'sigil-knight': { motif: 'burst', palette: P('#c06a2a', '#1e0c06', '#fff0d8') },
  fletchwarden: { motif: 'bow', palette: P('#4f8a5a', '#08200e', '#eef6e0') },
  'iron-bell': { motif: 'bell', palette: P('#8a7c5c', '#1c170c') },
  'lantern-moth': { motif: 'moth', palette: P('#c8a040', '#1a1404', '#fff7d6') },
  serpent: { motif: 'serpent', palette: P('#3f8a4f', '#06200c', '#e8ffd8') },
  kengo: { motif: 'sword', palette: P('#7d8fa8', '#0e1420', '#eef4ff') },
  'radiant-star': { motif: 'star', palette: P('#3f6ab0', '#081428', '#fff7dc') },
  thorns: { motif: 'thorn', palette: P('#4f7a3a', '#0e1a08', '#f2e6c8') },
  'shackled-knight': { motif: 'chain', palette: P('#6e6a78', '#141218') },
  wyrmstalker: { motif: 'claws', palette: P('#9a3a2a', '#1a0804') },
  fogwalker: { motif: 'cloud', palette: P('#6f8494', '#10161c', '#eef4f8') },
  glimmerhand: { motif: 'spark', palette: P('#8a6ad0', '#120a24', '#f6f0ff') },
  nightshade: { motif: 'drop', palette: P('#5a2a7a', '#0e0414', '#e8d8f4') },
  sellsword: { motif: 'sword', palette: P('#8a8f99', '#14161a', '#f4f4f6') },
  weaver: { motif: 'staff', palette: P('#7a5ad0', '#0e0824', '#efe6ff') },
  bloodbound: { motif: 'drop', palette: P('#a82a3a', '#1c0408', '#ffe0e0') },
  mirrorsoul: { motif: 'mirror', palette: P('#6aa0c0', '#08161f', '#f0fbff') },
  'pearl-queen': { motif: 'pearl', palette: P('#3a8aa0', '#04151c', '#f4fbff') },
  'hourglass-sage': { motif: 'hourglass', palette: P('#b0904a', '#1c1406') },
  emberwyrm: { motif: 'flame', palette: P('#d0502a', '#240602', '#ffe4b8') },
  glass: { motif: 'prism', palette: P('#4aa0b0', '#061a22', '#f0feff') },
  abjuration: { motif: 'shield', palette: P('#5a8ac0', '#0a1628', '#f2f8ff') },
  conjuration: { motif: 'key', palette: P('#4a9a7a', '#06201a', '#eafff4') },
  divination: { motif: 'eye', palette: P('#c0a03a', '#1f1804', '#fff6d0') },
  enchantment: { motif: 'chain', palette: P('#b04a8a', '#22061a', '#ffe0f2') },
  illusion: { motif: 'mask', palette: P('#7a5ab0', '#120a24', '#efe6ff') },
  necromancy: { motif: 'hourglass', palette: P('#5a6a4a', '#0c100a', '#e4f0d8') },
  transmutation: { motif: 'cog', palette: P('#b07a3a', '#1f1206', '#fff0d8') },
};

/* Races and their subraces (by the last part of the id). */
const RACE: Record<string, { motif: string; palette: Palette }> = {
  dwarf: { motif: 'anvil', palette: P('#9a6a3a', '#1f1208') },
  elf: { motif: 'moon', palette: P('#5a7fb0', '#08122a', '#eef4ff') },
  halfling: { motif: 'acorn', palette: P('#8a9a3a', '#1a1f06') },
  human: { motif: 'crown', palette: P('#a07a4a', '#1f150a') },
  dragonborn: { motif: 'eyeslit', palette: P('#c89a2a', '#2a1a02', '#fff0c0') },
  gnome: { motif: 'cog', palette: P('#4a9a8a', '#06201c') },
  'half-elf': { motif: 'leaf', palette: P('#6a8ab0', '#0c1628') },
  'half-orc': { motif: 'tusks', palette: P('#6a8a3a', '#121c06') },
  tiefling: { motif: 'horns', palette: P('#a82a3e', '#1c0408', '#ffd8c0') },
  /* Beast-folk, Graywatch's own */
  reynar: { motif: 'fox', palette: P('#d0702a', '#2a1004', '#fff0dc') },
  brackan: { motif: 'dog', palette: P('#a07a4a', '#1f150a') },
  felari: { motif: 'cat', palette: P('#c09a3a', '#241a04') },
  lupren: { motif: 'wolf', palette: P('#7d8794', '#15191f') },
  pardin: { motif: 'panther', palette: P('#3a3a4a', '#050508', '#e8d070') },
  whisken: { motif: 'mouse', palette: P('#b0907a', '#20160e') },
  cervan: { motif: 'elk', palette: P('#8a5a2a', '#1c0e04') },
  bramblin: { motif: 'rabbit', palette: P('#b0a090', '#201a14') },
};
const SUBRACE: Record<string, { motif: string; palette?: Palette }> = {
  'hill-dwarf': { motif: 'mountain' },
  'ironhold-dwarf': { motif: 'shield', palette: P('#7d8794', '#15191f') },
  'deepdelver-dwarf': { motif: 'hammer', palette: P('#5a4a7a', '#0e0a18') },
  'high-elf': { motif: 'book', palette: P('#4a5ab0', '#080c2a', '#eef0ff') },
  'greenwood-elf': { motif: 'tree', palette: P('#3f8a4f', '#06200c') },
  'starsong-elf': { motif: 'star', palette: P('#3e4fa8', '#070a24', '#fff6d8') },
  lightfoot: { motif: 'key' },
  'hearthstead-halfling': { motif: 'hearth', palette: P('#c0742c', '#2a1004') },
  'thistledown-halfling': { motif: 'feather', palette: P('#8aa0b0', '#121a20') },
  'rock-gnome': { motif: 'cog', palette: P('#9a7a4a', '#1f150a') },
  'thicket-gnome': { motif: 'leaf', palette: P('#4f8a3a', '#0d2109') },
  'glimmer-gnome': { motif: 'prism', palette: P('#4aa0b0', '#061a22', '#f0feff') },
  'brasshorn-tiefling': { motif: 'flame', palette: P('#c8902a', '#2a1802', '#fff0c8') },
  'stormhorn-tiefling': { motif: 'bolt', palette: P('#4a6fb0', '#0a1226', '#e8f2ff') },
  'frostmantle-tiefling': { motif: 'spark', palette: P('#6aa8c8', '#081a26', '#f0fbff') },
  'wyrmguard-dragonborn': { motif: 'shield', palette: P('#b2532c', '#260c04') },
  'skyborn-dragonborn': { motif: 'wing', palette: P('#5a8ac0', '#0a1628', '#f2f8ff') },
  'hoardsworn-dragonborn': { motif: 'crown', palette: P('#d6a22a', '#2a1a02', '#fff3c6') },
  'wildborn-half-elf': { motif: 'tree', palette: P('#5f7f3b', '#14200a') },
  'twilight-half-elf': { motif: 'moon', palette: P('#6a3fa0', '#12061f', '#e9d6ff') },
  'tidekin-half-elf': { motif: 'wave', palette: P('#2f8a9a', '#04191e', '#e4fbff') },
  'steppe-rider-half-orc': { motif: 'spears', palette: P('#a08a3a', '#1f1a06') },
  'forgeborn-half-orc': { motif: 'hammer', palette: P('#c0582a', '#240a02') },
  'moonhunter-half-orc': { motif: 'moon', palette: P('#4a5a8a', '#080c1c', '#eef2ff') },
  'ember-reynar': { motif: 'fox', palette: P('#d8582a', '#2a0a04', '#ffe8c8') },
  'frost-reynar': { motif: 'fox', palette: P('#8ab8d0', '#0a1a26', '#ffffff') },
  'dusk-reynar': { motif: 'fox', palette: P('#7a7088', '#14101c', '#eee8ff') },
  'shepherd-brackan': { motif: 'dog', palette: P('#6a8a3a', '#121c06') },
  'tracker-brackan': { motif: 'dog', palette: P('#8a5a3a', '#1c0e06') },
  'courser-brackan': { motif: 'dog', palette: P('#9aa0b0', '#14161c') },
  'alley-felari': { motif: 'cat', palette: P('#7a5aa0', '#140a20') },
  'temple-felari': { motif: 'cat', palette: P('#d0b45c', '#1f2450', '#fffbe8') },
  'lynx-felari': { motif: 'cat', palette: P('#9a7a5a', '#1c140c') },
  'timber-lupren': { motif: 'wolf', palette: P('#5f7f3b', '#14200a') },
  'tundra-lupren': { motif: 'wolf', palette: P('#a8c8d8', '#0c1c26', '#ffffff') },
  'howler-lupren': { motif: 'moon', palette: P('#4a5a8a', '#080c1c', '#eef2ff') },
  'shadow-pardin': { motif: 'panther', palette: P('#2a2a3a', '#030306', '#d0e070') },
  'rosette-pardin': { motif: 'panther', palette: P('#c8902a', '#2a1802') },
  'snow-pardin': { motif: 'panther', palette: P('#a0a8b0', '#121820', '#ffffff') },
  'field-whisken': { motif: 'mouse', palette: P('#8a9a3a', '#1a1f06') },
  'house-whisken': { motif: 'key', palette: P('#8a7c5c', '#1c170c') },
  'hazel-whisken': { motif: 'acorn', palette: P('#c8a040', '#2a1a02', '#fff7d6') },
  'highland-cervan': { motif: 'elk', palette: P('#a0482a', '#220a04') },
  'greenwood-cervan': { motif: 'elk', palette: P('#3f8a4f', '#06200c') },
  'fen-cervan': { motif: 'elk', palette: P('#5a6a4a', '#10140a') },
  'meadow-bramblin': { motif: 'rabbit', palette: P('#8aa04a', '#141f06') },
  'longleap-bramblin': { motif: 'rabbit', palette: P('#c8a060', '#2a1a06') },
  'snowshoe-bramblin': { motif: 'rabbit', palette: P('#a8c0d0', '#0c1820', '#ffffff') },
};

/* Stroke-drawn motifs; `f` marks a shape filled with the ink rather than outlined. */
const MOTIFS: Record<string, ReactNode> = {
  fox: (
    <>
      <path d="M26 24 L40 40 L60 40 L74 24 L70 50 L50 78 L30 50 Z" />
      <circle className="f" cx="42" cy="52" r="2.5" />
      <circle className="f" cx="58" cy="52" r="2.5" />
      <circle className="f" cx="50" cy="72" r="3" />
    </>
  ),
  dog: (
    <>
      <ellipse cx="50" cy="52" rx="17" ry="21" />
      <path d="M34 38 C22 40 20 60 26 68 C32 64 34 54 34 46 M66 38 C78 40 80 60 74 68 C68 64 66 54 66 46" />
      <circle className="f" cx="43" cy="48" r="2.5" />
      <circle className="f" cx="57" cy="48" r="2.5" />
      <ellipse className="f" cx="50" cy="62" rx="5" ry="3.5" />
    </>
  ),
  cat: (
    <>
      <circle cx="50" cy="54" r="19" />
      <path d="M35 43 L33 22 L48 36 M65 43 L67 22 L52 36" />
      <path d="M28 58 L41 60 M28 65 L41 63 M72 58 L59 60 M72 65 L59 63" />
      <circle className="f" cx="43" cy="50" r="2.5" />
      <circle className="f" cx="57" cy="50" r="2.5" />
      <path className="f" d="M46 58 L54 58 L50 63 Z" />
    </>
  ),
  wolf: (
    <>
      <path d="M24 20 L38 38 L62 38 L76 20 L74 52 L60 64 L56 78 L44 78 L40 64 L26 52 Z" />
      <path d="M37 49 L45 52 M63 49 L55 52" />
      <circle className="f" cx="50" cy="73" r="3.5" />
    </>
  ),
  panther: (
    <>
      <circle cx="50" cy="54" r="21" />
      <path d="M33 41 C28 30 37 27 42 35 M67 41 C72 30 63 27 58 35" />
      <path className="f" d="M37 51 Q42 46 47 51 Q42 55 37 51 Z M63 51 Q58 46 53 51 Q58 55 63 51 Z" />
      <path d="M50 62 L50 67 M43 70 Q50 75 57 70" />
    </>
  ),
  mouse: (
    <>
      <circle cx="30" cy="32" r="13" />
      <circle cx="70" cy="32" r="13" />
      <path d="M34 46 C34 32 66 32 66 46 C66 60 55 72 50 78 C45 72 34 60 34 46 Z" />
      <path d="M26 66 L44 70 M28 74 L45 73 M74 66 L56 70 M72 74 L55 73" />
      <circle className="f" cx="43" cy="50" r="2.5" />
      <circle className="f" cx="57" cy="50" r="2.5" />
      <circle className="f" cx="50" cy="77" r="3" />
    </>
  ),
  elk: (
    <>
      <path d="M42 46 L58 46 L56 78 L44 78 Z" />
      <path d="M42 44 C34 38 28 30 24 18 M33 36 L20 34 M28 27 L34 16 M58 44 C66 38 72 30 76 18 M67 36 L80 34 M72 27 L66 16" />
      <path d="M42 48 L33 52 M58 48 L67 52" />
      <circle className="f" cx="46" cy="56" r="2" />
      <circle className="f" cx="54" cy="56" r="2" />
    </>
  ),
  rabbit: (
    <>
      <path d="M43 46 C34 32 34 12 40 13 C47 14 48 32 47 45 M57 46 C66 32 66 12 60 13 C53 14 52 32 53 45" />
      <circle cx="50" cy="61" r="16" />
      <circle className="f" cx="44" cy="58" r="2.5" />
      <circle className="f" cx="56" cy="58" r="2.5" />
      <path className="f" d="M47 66 L53 66 L50 69 Z" />
    </>
  ),
  axe: (
    <>
      <path d="M38 76 L62 26" />
      <path className="f" d="M55 24 C68 22 76 32 74 46 C66 40 58 40 52 42 Z" />
      <path className="f" d="M55 24 C46 20 38 24 36 32 C42 32 48 34 52 40 Z" />
    </>
  ),
  claws: (
    <>
      <path d="M32 28 C40 44 42 58 38 74" />
      <path d="M48 24 C56 42 58 58 54 76" />
      <path d="M64 28 C72 44 74 58 70 72" />
    </>
  ),
  bolt: <path className="f" d="M56 20 L34 54 L48 54 L42 80 L68 44 L53 44 L62 20 Z" />,
  hammer: (
    <>
      <path d="M50 42 L50 80" />
      <path className="f" d="M30 26 L70 26 L70 42 L30 42 Z" />
      <path d="M26 30 L26 38 M74 30 L74 38" />
    </>
  ),
  sun: (
    <>
      <circle className="f" cx="50" cy="50" r="12" />
      <path d="M50 22 L50 30 M50 70 L50 78 M22 50 L30 50 M70 50 L78 50 M30 30 L36 36 M64 64 L70 70 M70 30 L64 36 M36 64 L30 70" />
    </>
  ),
  lyre: (
    <>
      <path d="M34 26 C26 40 30 60 40 70 L60 70 C70 60 74 40 66 26" />
      <path d="M36 36 L64 36 M44 36 L44 70 M50 36 L50 70 M56 36 L56 70" />
    </>
  ),
  book: (
    <>
      <path d="M50 32 C42 26 32 26 24 30 L24 70 C32 66 42 66 50 72 C58 66 68 66 76 70 L76 30 C68 26 58 26 50 32 Z" />
      <path d="M50 32 L50 72" />
    </>
  ),
  mask: (
    <>
      <path d="M28 30 C40 26 60 26 72 30 C74 50 66 70 50 76 C34 70 26 50 28 30 Z" />
      <path className="f" d="M36 42 C40 38 44 38 46 44 C42 46 38 46 36 42 Z M64 42 C60 38 56 38 54 44 C58 46 62 46 64 42 Z" />
      <path d="M40 60 C46 56 54 56 60 60" />
    </>
  ),
  notes: (
    <>
      <path d="M40 66 L40 30 L68 24 L68 58" />
      <path d="M40 38 L68 32" />
      <ellipse className="f" cx="34" cy="66" rx="7" ry="5" />
      <ellipse className="f" cx="62" cy="58" rx="7" ry="5" />
    </>
  ),
  star: <path className="f" d="M50 20 L57 41 L79 41 L61 54 L68 76 L50 62 L32 76 L39 54 L21 41 L43 41 Z" />,
  spark: (
    <>
      <path className="f" d="M50 18 C53 40 60 47 82 50 C60 53 53 60 50 82 C47 60 40 53 18 50 C40 47 47 40 50 18 Z" />
      <path className="f" d="M72 24 C73 30 74 31 80 32 C74 33 73 34 72 40 C71 34 70 33 64 32 C70 31 71 30 72 24 Z" />
    </>
  ),
  holy: (
    <>
      <circle cx="50" cy="50" r="14" />
      <path d="M50 20 L50 80 M24 50 L76 50" />
    </>
  ),
  ankh: (
    <>
      <path d="M50 46 C38 40 40 22 50 22 C60 22 62 40 50 46 Z" />
      <path d="M50 46 L50 80 M34 52 L66 52" />
    </>
  ),
  wave: (
    <>
      <path d="M22 58 C30 42 44 42 48 54 C50 62 60 62 62 52 C64 38 52 32 44 38" />
      <path d="M22 70 C32 64 40 76 50 70 C60 64 68 76 78 70" />
    </>
  ),
  hearth: (
    <>
      <path d="M26 48 L50 26 L74 48 L74 76 L26 76 Z" />
      <path className="f" d="M50 72 C40 70 40 60 46 52 C46 58 50 58 50 54 C50 48 54 44 54 40 C62 48 64 58 60 66 C58 70 54 72 50 72 Z" />
    </>
  ),
  signpost: (
    <>
      <path d="M50 22 L50 80" />
      <path className="f" d="M50 30 L72 30 L78 36 L72 42 L50 42 Z" />
      <path className="f" d="M50 50 L28 50 L22 56 L28 62 L50 62 Z" />
    </>
  ),
  leaf: (
    <>
      <path className="f" d="M28 72 C26 44 44 26 74 26 C74 56 56 74 28 72 Z" />
      <path className="dark" d="M30 70 L66 34 M46 54 L46 42 M54 46 L62 46 M40 60 L34 56" />
    </>
  ),
  tree: (
    <>
      <path d="M50 78 L50 44 M50 58 L38 48 M50 52 L62 42" />
      <circle className="f" cx="50" cy="36" r="14" />
      <circle className="f" cx="36" cy="44" r="9" />
      <circle className="f" cx="64" cy="40" r="9" />
      <path d="M36 78 L64 78" />
    </>
  ),
  feather: (
    <>
      <path className="f" d="M66 22 C78 34 70 58 48 70 L40 62 C42 40 52 28 66 22 Z" />
      <path className="dark" d="M64 28 L36 74" />
      <path d="M44 64 L30 78" />
    </>
  ),
  mountain: (
    <>
      <path className="f" d="M20 74 L42 34 L52 50 L60 40 L80 74 Z" />
      <path className="dark" d="M42 34 L36 46 L42 44 L46 48 Z" />
    </>
  ),
  hexes: (
    <>
      <path d="M50 26 L60 32 L60 44 L50 50 L40 44 L40 32 Z" />
      <path d="M40 44 L40 56 L30 62 L20 56 L20 44 L30 38" />
      <path d="M60 44 L70 38 L80 44 L80 56 L70 62 L60 56 L60 44" />
      <path className="f" d="M50 50 L60 56 L60 68 L50 74 L40 68 L40 56 Z" />
    </>
  ),
  sword: (
    <>
      <path className="f" d="M47 22 L53 22 L54 62 L46 62 Z" />
      <path d="M36 62 L64 62 M50 62 L50 76" />
      <circle className="f" cx="50" cy="80" r="3.5" />
    </>
  ),
  crown: (
    <>
      <path className="f" d="M26 66 L24 36 L38 50 L50 30 L62 50 L76 36 L74 66 Z" />
      <path d="M26 74 L74 74" />
    </>
  ),
  trident: <path d="M50 80 L50 26 M36 26 L36 40 C36 48 64 48 64 40 L64 26 M32 30 L36 24 L40 30 M46 30 L50 22 L54 30 M60 30 L64 24 L68 30" />,
  wall: (
    <>
      <path d="M24 34 L76 34 L76 74 L24 74 Z M24 47 L76 47 M24 60 L76 60 M40 34 L40 47 M60 34 L60 47 M50 47 L50 60 M32 47 L32 60 M68 47 L68 60 M40 60 L40 74 M60 60 L60 74" />
      <path d="M24 34 L24 26 L32 26 L32 34 M44 34 L44 26 L56 26 L56 34 M68 34 L68 26 L76 26 L76 34" />
    </>
  ),
  spears: (
    <>
      <path d="M28 76 L70 30 M72 76 L30 30" />
      <path className="f" d="M70 30 L76 22 L74 32 Z M30 30 L24 22 L26 32 Z" />
    </>
  ),
  fist: (
    <>
      <path className="f" d="M32 40 C32 34 68 34 68 40 L68 60 C68 70 60 76 50 76 C40 76 32 70 32 60 Z" />
      <path className="dark" d="M41 36 L41 48 M50 36 L50 48 M59 36 L59 48 M32 50 C40 52 46 56 46 62" />
    </>
  ),
  enso: <path d="M60 26 C40 20 22 36 26 56 C30 74 54 80 68 68 C78 58 76 40 66 32" />,
  bell: (
    <>
      <path className="f" d="M50 24 C38 24 34 34 34 46 C34 58 30 64 24 68 L76 68 C70 64 66 58 66 46 C66 34 62 24 50 24 Z" />
      <circle className="f" cx="50" cy="74" r="5" />
      <path d="M44 20 L56 20" />
    </>
  ),
  moth: (
    <>
      <path className="f" d="M48 40 C38 22 20 24 22 40 C24 52 36 54 48 50 Z M52 40 C62 22 80 24 78 40 C76 52 64 54 52 50 Z" />
      <path className="f" d="M48 52 C40 56 30 64 34 72 C40 76 46 66 48 58 Z M52 52 C60 56 70 64 66 72 C60 76 54 66 52 58 Z" />
      <path d="M50 34 L50 68 M48 34 L42 24 M52 34 L58 24" />
    </>
  ),
  serpent: (
    <>
      <path d="M64 26 C52 22 36 28 40 40 C44 52 64 48 64 60 C64 72 46 78 34 70" />
      <circle className="f" cx="66" cy="26" r="5" />
    </>
  ),
  shield: (
    <>
      <path d="M50 22 L74 30 C74 52 66 68 50 78 C34 68 26 52 26 30 Z" />
      <path d="M50 30 L50 70 M36 44 L64 44" />
    </>
  ),
  chalice: (
    <>
      <path className="f" d="M32 28 L68 28 C68 44 60 52 50 52 C40 52 32 44 32 28 Z" />
      <path d="M50 52 L50 68 M38 74 L62 74 M42 68 L58 68" />
      <path d="M50 14 L50 20 M38 18 L41 23 M62 18 L59 23" />
    </>
  ),
  tower: (
    <>
      <path className="f" d="M42 40 L58 40 L62 78 L38 78 Z" />
      <path d="M40 40 L60 40 M44 40 L44 30 L56 30 L56 40 M42 30 L50 22 L58 30" />
      <path d="M62 32 L80 26 M62 36 L80 42 M38 32 L20 26 M38 36 L20 42" />
    </>
  ),
  thorn: (
    <>
      <path d="M26 74 C40 66 36 50 50 44 C64 38 60 24 74 22" />
      <path className="f" d="M34 66 L28 58 L38 62 Z M44 50 L46 40 L50 48 Z M56 40 L64 44 L56 46 Z M66 28 L64 18 L70 26 Z" />
    </>
  ),
  chain: (
    <>
      <rect x="22" y="40" width="22" height="14" rx="7" transform="rotate(-30 33 47)" />
      <path d="M48 46 C46 40 52 34 58 36" />
      <rect x="56" y="46" width="22" height="14" rx="7" transform="rotate(-30 67 53)" />
      <path d="M48 58 L44 64 M52 60 L54 68" />
    </>
  ),
  bow: (
    <>
      <path d="M38 22 C64 34 64 66 38 78" />
      <path d="M38 22 L38 78" strokeWidth="2" />
      <path d="M30 50 L76 50" />
      <path className="f" d="M76 50 L68 45 L68 55 Z" />
    </>
  ),
  target: (
    <>
      <circle cx="46" cy="54" r="20" />
      <circle cx="46" cy="54" r="10" />
      <path d="M46 54 L76 24" />
      <path className="f" d="M76 24 L66 26 L74 34 Z" />
    </>
  ),
  cloud: (
    <>
      <path className="f" d="M28 56 C20 56 20 44 30 44 C30 32 46 30 50 38 C56 28 72 32 70 44 C80 44 80 56 72 56 Z" />
      <path d="M26 66 L60 66 M40 74 L74 74" />
    </>
  ),
  dagger: (
    <>
      <path className="f" d="M50 20 L55 30 L54 58 L46 58 L45 30 Z" />
      <path d="M38 58 L62 58 M50 58 L50 74" />
      <circle className="f" cx="50" cy="78" r="3.5" />
    </>
  ),
  key: (
    <>
      <circle cx="40" cy="38" r="12" />
      <path d="M48 46 L72 70 M62 60 L68 54 M68 66 L74 60" />
    </>
  ),
  cards: (
    <>
      <rect x="28" y="28" width="26" height="38" rx="3" transform="rotate(-14 41 47)" />
      <rect className="f" x="46" y="30" width="26" height="38" rx="3" transform="rotate(12 59 49)" />
      <path className="dark f2" d="M59 40 L65 49 L59 58 L53 49 Z" transform="rotate(12 59 49)" />
    </>
  ),
  wing: (
    <>
      <path className="f" d="M22 34 C46 30 66 38 78 62 C66 56 56 56 48 58 C40 52 30 44 22 34 Z" />
      <path d="M30 50 C40 54 46 60 50 68 M38 60 C44 62 48 66 50 72" />
    </>
  ),
  comet: (
    <>
      <circle className="f" cx="64" cy="36" r="10" />
      <path d="M56 44 L24 76 M52 36 L28 56 M64 48 L46 74" />
    </>
  ),
  eye: (
    <>
      <path d="M20 50 C34 30 66 30 80 50 C66 70 34 70 20 50 Z" />
      <circle className="f" cx="50" cy="50" r="10" />
      <path d="M50 22 L50 28 M30 28 L34 33 M70 28 L66 33" />
    </>
  ),
  eyeslit: (
    <>
      <path className="f" d="M20 50 C34 30 66 30 80 50 C66 70 34 70 20 50 Z" />
      <path className="dark f2" d="M50 34 C56 42 56 58 50 66 C44 58 44 42 50 34 Z" />
    </>
  ),
  horns: (
    <>
      <path className="f" d="M40 56 C28 54 22 40 26 22 C30 36 36 42 46 46 Z" />
      <path className="f" d="M60 56 C72 54 78 40 74 22 C70 36 64 42 54 46 Z" />
      <path d="M38 62 C44 74 56 74 62 62" />
    </>
  ),
  pearl: (
    <>
      <path d="M22 62 C24 40 40 28 50 28 C60 28 76 40 78 62 Z M36 62 L42 34 M50 62 L50 28 M64 62 L58 34" />
      <circle className="f" cx="50" cy="70" r="8" />
    </>
  ),
  scale: (
    <>
      <path d="M50 26 L50 74 M36 76 L64 76 M22 36 L78 36" />
      <path strokeWidth="2.5" d="M22 36 L13 56 M22 36 L31 56 M78 36 L69 56 M78 36 L87 56" />
      <path className="f" d="M11 56 Q22 68 33 56 Z M67 56 Q78 68 89 56 Z" />
      <circle className="f" cx="50" cy="22" r="4" />
    </>
  ),
  hourglass: (
    <>
      <path d="M30 22 L70 22 M30 78 L70 78 M36 22 C36 40 64 40 64 50 C64 60 36 60 36 78 M64 22 C64 40 36 40 36 50 C36 60 64 60 64 78" />
      <path className="f" d="M42 72 C44 64 56 64 58 72 Z M44 34 L56 34 L50 42 Z" />
    </>
  ),
  flame: <path className="f" d="M50 80 C34 78 26 64 32 50 C36 42 40 40 40 30 C46 36 48 42 48 48 C52 40 54 30 52 20 C64 30 72 44 70 58 C68 72 60 80 50 80 Z" />,
  staff: (
    <>
      <path d="M38 80 L58 34" />
      <path className="f" d="M62 16 C64 24 66 26 74 28 C66 30 64 32 62 40 C60 32 58 30 50 28 C58 26 60 24 62 16 Z" />
    </>
  ),
  burst: (
    <>
      <path className="f" d="M50 22 L56 40 L76 32 L64 48 L80 58 L60 60 L62 80 L50 64 L38 80 L40 60 L20 58 L36 48 L24 32 L44 40 Z" />
      <circle className="dark f2" cx="50" cy="52" r="6" />
    </>
  ),
  drop: (
    <>
      <path className="f" d="M50 18 C58 34 70 46 70 60 C70 72 61 80 50 80 C39 80 30 72 30 60 C30 46 42 34 50 18 Z" />
      <path className="dark" d="M40 62 C40 68 44 72 49 72" />
    </>
  ),
  mirror: (
    <>
      <ellipse className="f" cx="50" cy="42" rx="18" ry="22" />
      <path d="M50 64 L50 82 M42 82 L58 82" />
      <path className="dark" d="M40 34 L48 26 M40 44 L56 28" />
    </>
  ),
  prism: (
    <>
      <path d="M50 26 L72 66 L28 66 Z" />
      <path d="M18 50 L42 48 M58 46 L82 36 M60 50 L82 50 M58 54 L82 62" />
    </>
  ),
  anvil: (
    <>
      <path className="f" d="M22 36 L72 36 C72 44 64 48 56 48 L56 58 L64 66 L36 66 L44 58 L44 48 C34 48 26 44 22 36 Z" />
      <path d="M30 74 L70 74 M72 36 L80 32" />
    </>
  ),
  moon: (
    <>
      <path className="f" d="M58 22 C40 24 28 38 28 54 C28 70 42 80 58 78 C46 72 40 62 40 50 C40 38 46 28 58 22 Z" />
      <path className="f" d="M68 36 C69 40 70 41 74 42 C70 43 69 44 68 48 C67 44 66 43 62 42 C66 41 67 40 68 36 Z" />
    </>
  ),
  cog: (
    <>
      <circle cx="50" cy="50" r="16" />
      <circle className="f" cx="50" cy="50" r="5" />
      <path d="M50 24 L50 32 M50 68 L50 76 M24 50 L32 50 M68 50 L76 50 M32 32 L37 37 M63 63 L68 68 M68 32 L63 37 M37 63 L32 68" strokeWidth="7" />
    </>
  ),
  acorn: (
    <>
      <path className="f" d="M34 46 C34 64 42 76 50 80 C58 76 66 64 66 46 Z" />
      <path d="M28 46 C28 34 72 34 72 46 Z M50 34 L52 24" />
    </>
  ),
  tusks: (
    <>
      <path className="f" d="M34 30 C24 44 26 62 40 72 C36 60 36 46 42 34 Z" />
      <path className="f" d="M66 30 C76 44 74 62 60 72 C64 60 64 46 58 34 Z" />
      <path d="M40 30 C46 26 54 26 60 30" />
    </>
  ),
  quill: (
    <>
      <path className="f" d="M74 20 C70 40 56 56 38 64 L34 60 C42 42 56 28 74 20 Z" />
      <path d="M36 62 L26 78 M22 78 L48 78" />
    </>
  ),
};

/** The emblem's look: the subclass's when it has one, or its class's. */
function look(classId: string, subclassId?: string) {
  const cls = (classId.startsWith('talents:') ? TALENT_CLASS : CLASS)[classId.split(':').pop()!] ?? { motif: 'star', palette: P('#7d7468', '#17140f') };
  const sub = subclassId ? (SUB[subclassId] ?? (subclassId.startsWith('land-') ? { motif: 'tree' } : undefined)) : undefined;
  return { motif: sub?.motif ?? cls.motif, palette: sub?.palette ?? cls.palette };
}

/** The emblem's light colour: a tile glows in it. */
export const emblemGlow = (classId: string, subclassId?: string) => look(classId, subclassId).palette.light;

export function Emblem({ classId, subclassId, size = 48, title }: { classId: string; subclassId?: string; size?: number; title?: string }) {
  return <EmblemArt {...look(classId, subclassId)} size={size} title={title} />;
}

/** A race's emblem, or its subrace's. */
export function RaceEmblem({ raceId, subraceId, size = 48, title }: { raceId: string; subraceId?: string | null; size?: number; title?: string }) {
  return <EmblemArt {...raceLook(raceId, subraceId)} size={size} title={title} />;
}
export const raceGlow = (raceId: string, subraceId?: string | null) => raceLook(raceId, subraceId).palette.light;
function raceLook(raceId: string, subraceId?: string | null) {
  const r = RACE[raceId.split(':').pop()!] ?? { motif: 'star', palette: P('#7d7468', '#17140f') };
  const sub = subraceId ? SUBRACE[subraceId.split(':').pop()!] : undefined;
  return { motif: sub?.motif ?? r.motif, palette: sub?.palette ?? r.palette };
}

function EmblemArt({ motif, palette, size, title }: { motif: string; palette: Palette; size: number; title?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className="emblem" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <defs>
        <radialGradient id={`bg${id}`} cx="42%" cy="36%" r="70%">
          <stop offset="0" stopColor={palette.light} />
          <stop offset="1" stopColor={palette.dark} />
        </radialGradient>
        <linearGradient id={`rim${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f7e3a4" />
          <stop offset="0.5" stopColor="#9a7430" />
          <stop offset="1" stopColor="#f0d48a" />
        </linearGradient>
        <filter id={`glow${id}`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="0" stdDeviation="2.4" floodColor={palette.light} floodOpacity="0.9" />
          <feDropShadow dx="0" dy="1.5" stdDeviation="1" floodColor="#000" floodOpacity="0.6" />
        </filter>
      </defs>
      <circle cx="50" cy="50" r="47" fill={`url(#bg${id})`} />
      {/* Faint rays behind the motif, for drama. */}
      <g stroke={palette.ink} strokeOpacity="0.08" strokeWidth="3">
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} d="M50 50 L50 6" transform={`rotate(${i * 30} 50 50)`} />
        ))}
      </g>
      <circle cx="50" cy="50" r="46" fill="none" stroke={`url(#rim${id})`} strokeWidth="4" />
      <circle cx="50" cy="50" r="41" fill="none" stroke="#000" strokeOpacity="0.35" strokeWidth="1" />
      <g
        className="emblem-motif"
        filter={`url(#glow${id})`}
        fill="none"
        stroke={palette.ink}
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ ['--ink' as string]: palette.ink, ['--dark' as string]: palette.dark }}
      >
        {MOTIFS[motif]}
      </g>
    </svg>
  );
}
