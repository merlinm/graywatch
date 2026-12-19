# Graywatch homebrew content: the class format (draft 2)

Homebrew content is what a player adds to Graywatch for their own use. For
now that is classes; races come later. A player can upload a class of their
own as homebrew: a favourite from another book, one they made up, or one
carried over from another game. They then
build characters with it like any built-in class. This page says what such a
file holds. It is written to be handed, with the class's own text, to an AI
(Claude, say) to do the converting: the conversion happens outside Graywatch,
and Graywatch only reads, checks and plays the finished file.

## Ground rules

- **The class is the uploader's own.** Only the account that uploaded it can
  see it or build characters with it. It is never listed, shared or published
  by Graywatch. Whoever uploads a class is responsible for having the right to
  use what it contains.
- What a character does in play is seen by the table as usual: its sheet, its
  features' names and text, and the log. A GM approving a character into their
  campaign sees which features it has, so they can rule on them.
- **As much as possible plays itself; the rest is "With GM".** Each feature is
  either automated (the engine plays it) or With GM (it is on the sheet, its
  uses are counted, and using it posts a line in the log for the GM to rule
  on). Nothing has to be automated for the class to be playable.
- **A character keeps the version it was built with.** Uploading a changed
  file makes a new version; each character moves to it only when its owner
  says so (and, in a campaign, the GM approves the change, as with a level).

## The file

One JSON file, one class (with its subclasses).

```json
{
  "format": "graywatch-class",
  "version": 1,
  "id": "lanternbearer",
  "name": "Lanternbearer",
  "summary": "A warrior who carries a lantern of holy fire into the dark.",
  "origin": "Homebrew by our table, 2026",
  "hitDie": 10,
  "saves": ["wis", "cha"],
  "armor": ["light", "medium", "shield"],
  "weapons": ["simple", "martial"],
  "tools": [],
  "skills": { "count": 2, "from": ["athletics", "insight", "medicine", "perception", "religion", "survival"] },
  "equipment": [ … ],
  "multiclass": { … },
  "spellcasting": { … },
  "resources": [ … ],
  "levels": { "1": [ … ], "2": [ … ], … },
  "asiLevels": [4, 8, 12, 16, 19],
  "subclass": { "level": 3, "label": "Lantern oath", "options": [ … ] }
}
```

| Field               | Required | What it is                                                                                                                                                               |
| ------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `format`, `version` | yes      | Always `"graywatch-class"` and `1`.                                                                                                                                      |
| `id`                | yes      | Lower case letters, digits and hyphens: `lanternbearer`. Unique among the uploader's own classes; uploading a file with the same `id` makes a new version of that class. |
| `name`              | yes      | As shown: `Lanternbearer`. At most 40 characters.                                                                                                                        |
| `summary`           | no       | A line shown when picking a class.                                                                                                                                       |
| `origin`            | no       | Where it comes from, for the owner's own reference.                                                                                                                      |
| `hitDie`            | yes      | 6, 8, 10 or 12. Hit points follow the usual rules (the full die at 1st level, then the average or a roll).                                                               |
| `saves`             | yes      | The two saving throws it is proficient in. Abilities are written `str`, `dex`, `con`, `int`, `wis`, `cha`.                                                               |
| `armor`             | yes      | Any of `light`, `medium`, `heavy`, `shield`.                                                                                                                             |
| `weapons`           | yes      | `simple`, `martial`, and/or weapons by id (see Names).                                                                                                                   |
| `tools`             | no       | Tools it is proficient in, by id.                                                                                                                                        |
| `skills`            | yes      | How many skills a character picks at 1st level, and from which (or `"from": "any"`).                                                                                     |
| `equipment`         | no       | Starting equipment (below). Without it, the character buys or is given gear.                                                                                             |
| `multiclass`        | no       | What taking it as a second class needs and brings (below). Without it, it cannot be multiclassed into.                                                                   |
| `spellcasting`      | no       | How it casts spells (below).                                                                                                                                             |
| `resources`         | no       | Pools its features spend: rages, ki, charges (below).                                                                                                                    |
| `levels`            | yes      | Its features, level by level, `"1"` to `"20"` (below). Levels with nothing new can be left out.                                                                          |
| `asiLevels`         | no       | Levels that give an ability score improvement or a feat. Default `[4, 8, 12, 16, 19]`.                                                                                   |
| `subclass`          | no       | The level a subclass is chosen, what it is called, and the subclasses (below).                                                                                           |

## Amounts

Many numbers grow with the character: a pool of charges, a feature's uses, a
companion's hit points. Wherever this page says **amount**, write a plain
number or an object adding up any of these:

| Key        | Adds                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------- |
| `base`     | This number.                                                                                      |
| `byLevel`  | A table of class level to number: the highest level reached counts. `{ "1": 2, "5": 3, "11": 4 }` |
| `mod`      | This ability's modifier.                                                                          |
| `pb`       | The proficiency bonus, times this (`1` for once, `2` for twice).                                  |
| `perLevel` | This many per class level (`characterLevel: true` beside it for character level).                 |
| `atLeast`  | Never fewer than this.                                                                            |

`{ "mod": "int", "atLeast": 1 }` is the Intelligence modifier, at least 1;
`{ "pb": 1 }` is the proficiency bonus; `{ "base": 2, "perLevel": 1 }` is 2 + the
class level.

## Features

A feature is one entry in a level's list. Every feature has an `id` (lower
case and hyphens, unique in the class), a `name`, and a `text`: what it does,
in a few sentences, as the player will read it on their sheet. Then one of
three things decides how it plays.

### 1. Automated by its mechanics: `"auto"`

The engine plays it from a description made of the pieces below. Only use
`auto` when the pieces say all that the feature does; when they say only
part of it, use `gm` (and say the rest in `text`).

```json
{
  "id": "ward-strike",
  "name": "Ward Strike",
  "text": "Once on each of your turns, when you hit with a melee weapon, the target takes an extra 1d8 radiant damage.",
  "auto": { "weapon": { "kind": "melee", "extra": { "dice": "1d8", "type": "radiant", "oncePerTurn": true } } }
}
```

The pieces (any number of them together):

| Piece                                                       | Does                                                                                                                                                                                                                                           | Example                                                                                  |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `attacksPerAction`                                          | Attacks per Attack action (Extra Attack).                                                                                                                                                                                                      | `2`                                                                                      |
| `acFormula`                                                 | Armor class without armor: `base` + the listed abilities' modifiers; `noShield`: not with a shield either. The best formula the character has counts.                                                                                          | `{ "base": 10, "add": ["dex", "wis"], "noShield": true }`                                |
| `acBonus`                                                   | Added to AC: always, or only `armored` / `unarmored`.                                                                                                                                                                                          | `{ "value": 1, "when": "armored" }`                                                      |
| `weapon`                                                    | A rider on weapon attacks (and the unarmed strike), below.                                                                                                                                                                                     |                                                                                          |
| `initiative`                                                | Added to initiative: a number or an ability's modifier.                                                                                                                                                                                        | `"wis"`                                                                                  |
| `initiativeAdvantage`                                       | Advantage on initiative.                                                                                                                                                                                                                       | `true`                                                                                   |
| `saveAdvantage`                                             | Advantage on saves: of these abilities (all if left out), against `magic`, `poison`, `charmed` or `frightened` (anything if left out).                                                                                                         | `{ "vs": "frightened" }`                                                                 |
| `resist`, `immune`                                          | Damage types resisted / ignored.                                                                                                                                                                                                               | `["necrotic"]`                                                                           |
| `conditionImmune`                                           | Conditions it cannot have.                                                                                                                                                                                                                     | `["frightened"]`                                                                         |
| `evasion`                                                   | Dexterity saves for half damage: none on a success, half on a failure.                                                                                                                                                                         | `true`                                                                                   |
| `lucky`                                                     | Rerolls a natural 1 on attacks, checks and saves.                                                                                                                                                                                              | `true`                                                                                   |
| `healBonus`                                                 | Healing spells of 1st level or higher heal this much more (an amount), plus the spell's level when `plusSpellLevel`. With `spells` or `school`: only those.                                                                                    | `{ "amount": { "mod": "int", "atLeast": 1 } }`                                           |
| `spellDamage`                                               | Added to the damage of some spells, picked by `school`, damage `types` or `spells` (ids): an ability's modifier (`add`) and/or more `dice` (once per spell, or `eachHit` for every target).                                                    | `{ "types": ["fire", "acid"], "add": "int" }`, `{ "dice": "1d8" }`                       |
| `potentCantrip`                                             | Cantrips that miss or are saved against still do half damage.                                                                                                                                                                                  | `true`                                                                                   |
| `tempHpOnKill`                                              | Temporary HP on dropping a hostile creature: the ability's modifier + character level.                                                                                                                                                         | `"cha"`                                                                                  |
| `natural`                                                   | A weapon the body (or a worn device) gives: one more attack, always proficient. `finesse`: Strength or Dexterity, the better; `ability`: attacks with that ability instead; `rangeFt` for a ranged one; `riders`: a `weapon` rider of its own. | `{ "id": "claws", "name": "Claws", "dice": "1d6", "type": "slashing", "finesse": true }` |
| `packTactics`                                               | Advantage on attacks against a creature an ally stands within 5 ft of.                                                                                                                                                                         | `true`                                                                                   |
| `noMagicSleep`                                              | Magic cannot put it to sleep.                                                                                                                                                                                                                  | `true`                                                                                   |
| `darkvisionFt`                                              | Darkvision, in feet.                                                                                                                                                                                                                           | `60`                                                                                     |
| `speedFt`                                                   | Added to speed.                                                                                                                                                                                                                                | `10`                                                                                     |
| `skills`, `tools`, `languages`, `weapons`, `armor`, `saves` | More proficiencies.                                                                                                                                                                                                                            | `["stealth"]`                                                                            |
| `expertise`                                                 | Doubled proficiency in these skills and/or tools (or a choice: below). `"tools": "proficient"` doubles it in every tool it is proficient with.                                                                                                 | `["perception", "thieves-tools"]`                                                        |
| `abilityBonus`                                              | Raises scores (still at most 20).                                                                                                                                                                                                              | `{ "wis": 1 }`                                                                           |
| `hpPerLevel`                                                | Hit point maximum up by this per character level.                                                                                                                                                                                              | `1`                                                                                      |

The `weapon` rider:

| Key        | Does                                                                                                                                                                                                                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`     | `melee` or `ranged` only.                                                                                                                                                                                                                                                                     |
| `needs`    | Only weapons with one of these: a property (`finesse`, `heavy`, `thrown`, `light`, `reach`, `versatile`, `two-handed`, `ammunition`), `simple`, `martial`, `magic`, or `unarmed`. Graywatch does not yet mark which weapons are magic, so `magic` counts for every weapon (the report warns). |
| `not`      | Not with weapons that have one of these.                                                                                                                                                                                                                                                      |
| `toHit`    | Added to attack rolls.                                                                                                                                                                                                                                                                        |
| `damage`   | Added to damage: a number or an ability's modifier.                                                                                                                                                                                                                                           |
| `extra`    | Extra damage dice: `dice`, a `type` (the weapon's if left out), `oncePerTurn`, and `when`: `advantage-or-ally` (as Sneak Attack) or `wounded` (the target is below its maximum HP).                                                                                                           |
| `critOn`   | The lowest natural d20 that crits (19).                                                                                                                                                                                                                                                       |
| `critDice` | More weapon dice on a critical hit.                                                                                                                                                                                                                                                           |
| `reroll`   | Damage dice this low are rolled again once (2).                                                                                                                                                                                                                                               |
| `reachFt`  | More melee reach, in feet.                                                                                                                                                                                                                                                                    |
| `ability`  | Attack and damage with this ability instead of Strength or Dexterity (only when it is higher, with `ifHigher`). `needs: ["magic"]` is meant for magic weapons only, but counts for every weapon for now (above).                                                                              |

A feature that grows is written again, with the same `id`, at the level it
grows: the later one takes the place of the earlier (Ward Strike at 1d8 at
2nd level, written again at 11th as 2d8).

### 2. A built-in feature: `"builtin"`

The engine already knows some features by name. A class can use one as it is,
with its own name and text:

```json
{ "id": "lantern-step", "name": "Lantern Step", "text": "Dash, Disengage or Hide as a bonus action.", "builtin": "cunning-action" }
```

| `builtin`                                                                                 | What the engine does                                                                                                                                                      |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extra-attack`                                                                            | Two attacks per Attack action (three: use `attacksPerAction`).                                                                                                            |
| `cunning-action`                                                                          | Dash, Disengage and Hide as a bonus action.                                                                                                                               |
| `uncanny-dodge`                                                                           | Halve an attack's damage as a reaction.                                                                                                                                   |
| `martial-arts`                                                                            | Unarmed strikes and light simple weapons use Dex, deal at least the martial-arts die (`"die": "1d6"` beside it), and give a bonus unarmed strike after the Attack action. |
| `unarmored-defense-barbarian`                                                             | AC 10 + Dex + Con without armor (shield allowed).                                                                                                                         |
| `unarmored-defense-monk`                                                                  | AC 10 + Dex + Wis without armor or shield.                                                                                                                                |
| `style-archery`, `style-defense`, `style-dueling`, `style-two-weapon`, `style-protection` | The fighting styles. As a choice: see Choices.                                                                                                                            |

(This list grows as the engine learns more; a name it does not know is
reported on upload and the feature is treated as With GM.)

### 3. With GM: `"gm"`

The engine shows it, counts its uses, and when the player uses it, spends
what it costs and writes a line in the log ("Ash uses Lantern Flare: …") for
the GM to rule on what happens.

```json
{
  "id": "lantern-flare",
  "name": "Lantern Flare",
  "text": "As an action, spend 1 lantern charge: each creature of your choice within 15 ft makes a Constitution save against your spell save DC or is blinded until the end of your next turn.",
  "gm": { "cost": "action", "spends": "lantern-charge" }
}
```

| Key      | What it is                                                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cost`   | `action`, `bonus`, `reaction`, or `none` (free, or out of combat). In combat the button uses it up, as any other action.                                                                    |
| `spends` | A resource's id (below), or `self` for the feature's own `uses`. Spends 1; `"spendsAmount": 2` for more.                                                                                    |
| `uses`   | Its own uses, when it has no shared resource: an amount, with `per` (as for resources). An option of a pick (below) keeps the uses it has when picked: the report warns if they would grow. |
| `roll`   | Dice the button rolls, and a `table` of results: the line rolled goes in the log with the feature. `{ "dice": "1d6", "table": { "1": "Healing: …", "2": "Swiftness: …", "3-4": "…" } }`     |

`"gm": {}` is a feature with nothing to spend: shown on the sheet, and the
player can still post it to the log.

Passive features the engine cannot play (a bonus to some checks, a feature
that matters only outside combat) are `"gm": {}` too, with their whole rule
in `text`.

## Resources

Pools that features spend: rages, charges, points.

```json
"resources": [
  { "id": "lantern-charge", "name": "Lantern charges", "per": "long", "max": { "byLevel": { "1": 2, "5": 3, "11": 4, "17": 5 } } },
  { "id": "kindle", "name": "Kindling", "per": "short", "max": { "mod": "wis", "atLeast": 1 } },
  { "id": "sparks", "name": "Sparks", "per": "long", "max": { "pb": 1 } }
]
```

| Key    | What it is                                                          |
| ------ | ------------------------------------------------------------------- |
| `per`  | `short` (back after a short or long rest) or `long`.                |
| `max`  | An amount (see Amounts).                                            |
| `from` | The level it starts (the first level of `max.byLevel` if left out). |

A feature's own `uses` take the same keys.

## Choices

Some features are a pick: a fighting style, a skill to gain expertise in.

```json
{
  "id": "lantern-style",
  "name": "Fighting style",
  "text": "Choose a fighting style.",
  "choose": {
    "count": 1,
    "options": [
      { "id": "defense", "name": "Defense", "text": "+1 AC while wearing armor.", "builtin": "style-defense" },
      { "id": "beacon", "name": "Beacon", "text": "Allies within 10 ft of you have advantage on saves against being frightened.", "gm": {} }
    ]
  }
}
```

Each option is a feature of its own (`auto`, `builtin` or `gm`), and may
carry `minLevel`: it can be picked only from that class level.

A pick that grows (a set of known techniques, tricks or invocations) gives its
`count` by level, and may let one be swapped as the character levels:

```json
"choose": {
  "count": { "byLevel": { "2": 4, "6": 6, "10": 8, "14": 10, "18": 12 } },
  "swap": "on-level",
  "options": [ { "id": "keen-edge", "name": "Keen Edge", "minLevel": 2, … }, { "id": "far-sight", "name": "Far Sight", "minLevel": 10, … } ]
}
```

`swap`: `on-level` (one may be traded for another each time the class gains
a level: the level-up panel offers it, as "Trade a pick") or `never` (the default). For a pick
of skills, tools or languages, `"choose": { "count": 2, "skills": "proficient" }`
(expertise in two skills the character is proficient in),
`"skills": ["stealth", "perception"]`, `"tools": "any"` or `"languages": "any"`.

## Spellcasting

```json
"spellcasting": {
  "ability": "wis",
  "progression": "half",
  "prepares": "list",
  "list": "paladin",
  "addSpells": ["srd51:spell:guiding-bolt"],
  "cantrips": { "1": 0 }
}
```

| Key              | What it is                                                                                                                                                                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ability`        | Its spellcasting ability.                                                                                                                                                                                                                                                                                                                        |
| `progression`    | `full` (as a wizard), `half` (as a paladin: from 2nd level), `half-up` (half, rounded up: slots from 1st level), `third` (as an arcane fighter: from 3rd level; `half` and `third` round up, as those classes' own tables do), `pact` (as a warlock: few slots, all of one level, back on a short rest), or `slots`: a table of its own (below). |
| `multiclass`     | How its levels count toward a multiclassed character's slots: `full`, `half`, `half-up`, `third` or `none`. Default: as its `progression` (`slots` and `pact`: `none`, as a warlock).                                                                                                                                                            |
| `prepares`       | `list`: prepares each day from its whole list (ability modifier + level, or half its level, rounded down, for `half` and `third`; rounded up for `half-up`). `known`: learns a set of spells as it levels (`known` table, below). `spellbook`: as a wizard.                                                                                      |
| `list`           | A built-in class list to draw from: `bard`, `cleric`, `druid`, `paladin`, `ranger`, `sorcerer`, `warlock`, `wizard`. Or left out, and every spell given in `spells`.                                                                                                                                                                             |
| `spells`         | Its own list, by spell id, if it has one (or with `list`, `addSpells` adds to it).                                                                                                                                                                                                                                                               |
| `alwaysPrepared` | Spells always prepared at a level, not counted: `{ "3": ["srd51:spell:bless"] }`. Subclasses use this too.                                                                                                                                                                                                                                       |
| `cantrips`       | Cantrips known by level: `{ "1": 2, "4": 3, "10": 4 }`.                                                                                                                                                                                                                                                                                          |
| `known`          | For `known`: spells known by level, `{ "1": 2, "2": 3, … }`.                                                                                                                                                                                                                                                                                     |
| `slots`          | For `"progression": "slots"`: per class level, slots of each spell level from 1st: `{ "1": [2], "2": [3], "3": [4, 2], … }`.                                                                                                                                                                                                                     |

Spells must be ones Graywatch has (the upload report lists any it does not).
A spell the class has that Graywatch lacks can be written as a With GM
feature, so it is still on the sheet.

## What this format does not do

- **Items it changes for others.** A feature that makes an item magical and
  hands it to an ally (a +1 weapon, a ring) is With GM: the GM adjusts the
  ally's weapon (the gear on its inventory row), or gives the matching magic
  item from Graywatch's catalogue.
- **Attunement.** Features about how many items can be attuned are With GM.
- **Rules that need a choice in the moment** (spend a die on this hit, or
  not; turn this hit into healing) are With GM, as uses: Graywatch does not
  stop play to ask.
- **New reactions** are With GM: a button that spends the reaction and posts
  it, never a prompt.
- **New spells** belong in a spell file of their own (to come), not a class.

## Equipment

```json
"equipment": [
  { "choose": [
    { "name": "A longsword and a shield", "items": ["srd51:weapon:longsword", "srd51:armor:shield"] },
    { "name": "Any martial melee weapon", "pick": "weapons:martial-melee" }
  ] },
  { "items": ["srd51:armor:chain-mail", { "id": "srd51:weapon:javelin", "qty": 4 }] }
]
```

Each entry is either `items` (given), or `choose` between options (each
`items` and/or `pick`: `weapons:simple`, `weapons:simple-melee`,
`weapons:martial`, `weapons:martial-melee`).

## Multiclassing

```json
"multiclass": {
  "requires": { "str": 13, "wis": 13 },
  "armor": ["light", "medium", "shield"],
  "weapons": ["simple", "martial"],
  "skills": { "count": 1, "from": ["insight", "medicine", "religion"] }
}
```

`"requiresAny": true` when one of the scores is enough.

## Subclasses

```json
"subclass": {
  "level": 3,
  "label": "Lantern oath",
  "options": [
    {
      "id": "oath-of-embers",
      "name": "Oath of Embers",
      "summary": "Fire answers your lantern.",
      "levels": {
        "3": [ { "id": "ember-ward", "name": "Ember Ward", "text": "Resistance to fire damage.", "auto": { "resist": ["fire"] } } ],
        "7": [ … ]
      },
      "spellcasting": { "alwaysPrepared": { "3": ["srd51:spell:burning-hands"] } }
    }
  ]
}
```

A subclass's `levels` are added to the class's at those levels, its features
written like the class's. A subclass can add to the class's spellcasting
(`alwaysPrepared`, `addSpells`), or give spellcasting to a class without any
(as an arcane fighter) with a whole `spellcasting` of its own: once the
subclass is chosen, it casts as a class would, with its `cantrips` and
`known` tables read from the subclass's level on.

## Companions

A creature or construct a feature brings: a mechanical servant, a cannon, an
animal partner. It stands on the map as a token of its own, which the
character's player moves and commands.

```json
{
  "id": "forge-hound",
  "name": "Forge Hound",
  "text": "You build a loyal hound of brass. It moves on your turn; having it bite costs your bonus action.",
  "companion": {
    "id": "forge-hound",
    "name": "Forge hound",
    "size": "medium",
    "kind": "construct",
    "ac": { "base": 15 },
    "hp": { "base": 2, "mod": "int", "perLevel": 5 },
    "speedFt": 40,
    "abilities": { "str": 14, "dex": 12, "con": 14, "int": 4, "wis": 10, "cha": 6 },
    "saves": ["dex", "con"],
    "skills": ["perception"],
    "immune": ["poison"],
    "conditionImmune": ["charmed", "poisoned"],
    "darkvisionFt": 60,
    "attacks": [{ "id": "bite", "name": "Bite", "kind": "melee", "reachFt": 5, "toHit": "spell", "dice": "1d8", "plus": { "pb": 1 }, "type": "piercing" }],
    "turn": "owner-turn",
    "actCost": "bonus",
    "summon": { "cost": "none", "when": "rest" },
    "lasts": "until-dead",
    "rebuild": { "cost": "action", "spends": "spell-slot" }
  }
}
```

| Key                                                   | What it is                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`, `kind`                                        | `tiny` to `huge`; `beast`, `construct`, `elemental`, `fey`, `object`, … (as monsters).                                                                                                                                                                                                                                                                                                                  |
| `ac`, `hp`                                            | Amounts, worked out from the character (its modifiers, level, proficiency bonus).                                                                                                                                                                                                                                                                                                                       |
| `speedFt`, `flyFt`, `swimFt`                          | Speeds.                                                                                                                                                                                                                                                                                                                                                                                                 |
| `abilities`, `saves`, `skills`                        | Its own scores; its saves and skills use the **character's** proficiency bonus.                                                                                                                                                                                                                                                                                                                         |
| `resist`, `immune`, `conditionImmune`, `darkvisionFt` | As for features.                                                                                                                                                                                                                                                                                                                                                                                        |
| `attacks`                                             | Each: `kind` (`melee`/`ranged`), `reachFt` or `rangeFt`, `toHit` (`spell`: the character's spell attack; or an amount), `dice`, `plus` (an amount added to the damage), `type`; or `save`: `{ "ability": "dex", "dc": "spell", "half": true }` for an area or a save in place of an attack roll, with `area`: `{ "shape": "cone", "ft": 15 }`.                                                          |
| `turn`                                                | `own-turn`: it rolls initiative, has its own place in the turn order, and its player runs it on its own turn (as creatures a spell calls up). `owner-turn`: it has no place in the turn order; its player moves it and acts with it during the owner's turn (as a spiritual weapon). Default `own-turn`.                                                                                                |
| `actCost`                                             | `owner-turn` only: what its action (an attack, a feature) costs the owner, spent when the player has it act: `bonus`, `action` or `none` (default). Moving it is free. If the owner has already spent it, it can still move, but not act. A companion that is commanded on one turn and acts on its next is written as `owner-turn` with `"actCost": "bonus"`; say the exact rule in `text` for the GM. |
| `summon`                                              | How it comes: `cost` and `spends` as a With GM feature; `when`: `rest` (made at the end of a rest) or `use` (each time the feature is used).                                                                                                                                                                                                                                                            |
| `lasts`                                               | `until-dead`, or a time: `"1 hour"`, `"10 minutes"`, `"1 minute"`.                                                                                                                                                                                                                                                                                                                                      |
| `limit`                                               | How many at once (default 1).                                                                                                                                                                                                                                                                                                                                                                           |
| `rebuild`                                             | Bringing it back after it is destroyed: cost and what it spends (`spell-slot` for any slot).                                                                                                                                                                                                                                                                                                            |
| `modes`                                               | A choice made each time it is summoned (a cannon's flamethrower or ballista): options, each with its own `attacks` and `text`.                                                                                                                                                                                                                                                                          |

A companion's features beyond these are With GM, in its `text`.

## Names

The things a file names are Graywatch's own ids:

- **Skills:** `acrobatics`, `animal-handling`, `arcana`, `athletics`,
  `deception`, `history`, `insight`, `intimidation`, `investigation`,
  `medicine`, `nature`, `perception`, `performance`, `persuasion`, `religion`,
  `sleight-of-hand`, `stealth`, `survival`.
- **Tools:** `thieves-tools`, `herbalism-kit`, `smiths-tools`, … (the full
  list is on the upload page).
- **Damage types:** `acid`, `bludgeoning`, `cold`, `fire`, `force`,
  `lightning`, `necrotic`, `piercing`, `poison`, `psychic`, `radiant`,
  `slashing`, `thunder`.
- **Conditions:** `blinded`, `charmed`, `deafened`, `frightened`, `grappled`,
  `incapacitated`, `invisible`, `paralyzed`, `petrified`, `poisoned`, `prone`,
  `restrained`, `stunned`, `unconscious`.
- **Weapons, armor, gear:** `srd51:weapon:longsword`, `srd51:armor:chain-mail`,
  `srd51:pack:explorers`, … **Spells:** `srd51:spell:cure-wounds`, … (both
  lists are on the upload page).

## Uploading

In the library's **Homebrew** page, drop the file on the upload box (or
**Choose a file…**). Graywatch checks the file and
shows a report before saving it:

- **Automated:** each feature it will play, and how.
- **With GM:** each feature the GM rules on.
- **Problems:** anything it cannot read (an unknown spell, skill or built-in
  name; a resource no feature has; a missing level), each with where it is in
  the file. A file with problems is not saved; mend it and upload again.

The class then shows among the classes when that account builds a character,
marked as homebrew.

## Writing one with an AI

Give the AI this page and the class's text, and ask for a Graywatch homebrew
class file. Ask it to:

1. Keep every feature, at its level, in the class's own words or close to
   them, in `text`.
2. Make a feature `auto` only when the pieces above say _all_ it does;
   `builtin` when it is one of the built-in features; otherwise `gm`, with its
   cost and what it spends.
3. Put every counted thing (charges, points, uses per rest) in `resources`
   or a feature's `uses`, with numbers that grow written as amounts.
4. Write a summoned creature or object as a `companion`, with its stat block
   worked out from the character as the class says.
5. Use only the names listed here; for a spell Graywatch may not have, still
   name it by id, and the upload report will say.
6. Check the file is valid JSON.

Then upload it and read the report: anything it lists, ask the AI to mend.
