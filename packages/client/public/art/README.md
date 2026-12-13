# Built-in art

Pictures served at `/art/<file>` and referred to by tokens and maps as
`builtin/<file>`. List each monster's token picture in the engine's `MONSTER_ART`
(`packages/engine/src/tokenArt.ts`).

Only art Graywatch may redistribute goes here: our own, or openly licensed
(CC0, CC-BY, CC-BY-SA), with its credit recorded below. No art copied from
sources that are not open.

Token files: square, at least 256 × 256, WebP, PNG or SVG; names in lower
case (`goblin.svg`). An SVG here is drawn as vector, sharp at any zoom: keep
it self-contained (no scripts, no outside links, fonts or pictures), as it is
served as is. SVGs a GM uploads are different: the server draws them into a
WebP and keeps only that. Map pictures: `map-<name>.webp`, any shape, 8 to 16 px to a
foot, each with a small copy for lists (`map-<name>.thumb.webp`, 480 px).

## Credits

- `map-crypt-hall.webp`, `map-flooded-ossuary.webp`, `map-millbrook.webp`:
  Graywatch's own, painted from the demo maps' terrain by
  `packages/server/scripts/paint-maps.ts` (the village by `paint-village.ts`).
- Every other `map-*.webp` (and its `.thumb.webp`): Graywatch's own, painted
  from the library's map plans (`packages/server/src/maps`) by
  `packages/server/scripts/paint-library.ts`.
- `goblin.svg`, `wolf.svg`, `skeleton.svg`, `zombie.svg`, `ogre.svg`,
  `acolyte.svg`, `mage.svg`, `bandit.svg`, `guard.svg`, `cultist.svg`,
  `thug.svg`, `veteran.svg`, `orc.svg`, `kobold.svg`, `gnoll.svg`,
  `giant-rat.svg`, `giant-spider.svg`, `dire-wolf.svg`, `ghoul.svg`: Graywatch's own (CC0), drawn for the library's
  monster tokens (listed in the engine's `MONSTER_ART`).
