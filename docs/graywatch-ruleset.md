# The Graywatch ruleset

A second ruleset for Graywatch beside 5e, with its own classes, talents and
combat numbers. **A first version is built**, for testing: characters,
campaigns, fights on maps and most talents. What was settled on the way is
under [Built so far](#built-so-far), and what the first battles showed is under
[Test battles](#test-battles). The 208 talents are listed in
[graywatch-talents.md](graywatch-talents.md).

Every rule here has a status:

- **Decided**: agreed. Change it only on purpose.
- **Proposed**: a working suggestion or number, not agreed yet.
- **Open**: needs an answer. All of them are gathered under
  [Open questions](#open-questions).

## Goals

Decided.

1. **Power grows ever more slowly**, not ever faster. A veteran is better and
   broader than a beginner, not in another league.
2. **Levelling up is a real choice**, from trees any character may use.
3. **Magic is useful** before it is destructive.

Principles that came out of the design, all decided:

- **Stay with 5e wherever it already works.** Saves, skills and other simple
  mechanics don't need fixing.
- **The character sheet stays more or less as it is.**
- **Offence beats defence**, except across a large gap in skill. At equal
  skill about half of all damage is blocked, counting misses and armour.
- **No straight cancels.** Nothing "ignores armour"; it moves the armour die
  down the ladder instead.
- **Few and careful passives**, and restraint with anything that adds damage.
- **Limits refresh between fights.** The main limit on strong talents is a
  short rest, so the length of the day matters less.
- **More situational effects**, in the spirit of rock, paper, scissors.
- **Extra rules must earn their place.** If more talents solve a problem, add
  talents. An energy pool and a cooldown were both tried and dropped.

## Characters

### Classes and focuses

- Decided: a class gives **three focuses**, two set by the class and one picked
  by the player, and its save and skill proficiencies as in 5e. Nothing else.
  A focus is a talent tree whose talents cost less.
- Decided: there is no multiclassing. Any character may take talents from any
  tree, at the higher price.
- Open: which classes there are, and their focuses.

### Points and prices

Decided: talents and spells are the same thing, with one format, one price
table and one shared pool of points. At level 12 a character can fill **two
trees** along one branch each, in focus.

| Tier | Price in focus | Price outside | Total in focus | Earliest level, if rushed |
|---|---|---|---|---|
| 1 | 1 | 3 | 1 | 1 |
| 2 | 2 | 5 | 3 | 1 |
| 3 | 4 | 6 | 7 | 3 |
| 4 | 5 | 7 | 12 | 4 |
| 5 | 5 | 7 | 17 | 6 |

- Decided: **price is the only limit.** No tier has a minimum level. A talent
  does need the tier above it in its branch.
- Decided, for testing: the prices in focus. Those of tiers 4 and 5 outside a
  focus are proposed.
- Proposed: 3 points a level up to a cap of level 12, so 36 in all. Two trees
  to tier 5 cost 34, with one talent of each shared pair.
- Known effect: a specialist can finish one tree at level 6, with almost
  nothing else. Growth is quick at first and then goes into breadth.

Decided: power in a tree is a **hump**. Early talents are minor but set the
theme, the strongest sit in the middle, and the end is for those going all in.

### Hit points

Decided: hit points come from **race, then CON, then level**, in that order of
weight, with some way to buy more.

Proposed: race (16 to 32) + 3 × CON modifier + 1 for each level after the
first. The way to buy more was "+3 for each Toughness rank"; since then it has
become talents in Endurance, which now give temporary hit points and better
Recoveries instead. Whether any talent raises the maximum is open.

### Stats

- Decided: each talent has at most one stat. Its modifier is added to a
  **roll**: an attack, a spell's save difficulty, or damage. It never sets a
  count, such as rounds, feet or number of foes.
- Decided: it is the stat's modifier alone. Training is added separately, as
  Mastery.
- Decided: magic trees use INT, WIS and CHA only, and nearly always the same
  one through a tree.
- Proposed: "damage" includes making a hit do less. Healing, temporary hit
  points, the hit points of walls and constructs, and three checks (*Bind Your
  Own*, *Surgery*, *Unravel*) use the stat as well.
- Decided: attacks in the martial trees are plain **melee or ranged attacks**,
  which use the weapon's own stat. Those talents name a stat only for a save or
  an amount.
- 80 of the 208 talents name no stat: mostly those attacks, passives, movement
  and flat bonuses.

### Mastery

Mastery takes the place of 5e's proficiency bonus in **attacks and save
difficulties**. The proficiency bonus itself stays for saves and skills.

- Decided: there is **one for each tree**, and it comes from the talents taken
  there. Character level itself adds nothing to it.
- Decided: an attack is **d20 + stat + Mastery**, against AC.
- Decided: a weapon attack always uses the **weapon's own tree**, even when
  the talent that makes it is in another tree, such as Grip. Every fighter
  therefore wants a weapon tree.
- Decided: Mastery is the **highest tier taken in the tree**, 1 to 5. Without a
  talent there it is 0, so an untrained attack adds only the stat.

| Highest tier | none | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| Mastery | 0 | 1 | 2 | 3 | 4 | 5 |

- Decided: it is **not added to damage**. Damage has its own rule, below.
- A save's difficulty also uses it, see below.
- Proposed: magic uses its school's Mastery, including weapon attacks made by
  a spell, such as *Firebrand*. The Burden penalty comes off.
- Proposed: daggers belong to Swords and maces to Heavy Weapons. Fists have no
  tree yet.

### Saves and skills

Decided: both work **as in 5e**.

- A save is d20 + the target's stat, plus the proficiency bonus if proficient,
  against a fixed difficulty.
- The target saves with the stat 5e would use for that kind of effect. Each
  talent names it; the cards still have to be filled in.
- Proposed: the difficulty is 8 + stat + Mastery of the **talent's own tree**.
  *Shield Bash* gets harder to resist with Grip.
- Skills are 5e's list with its proficiency bonus (Athletics, Stealth,
  Perception and so on), in and out of combat.
- Proficiencies come from class and background, as in 5e.

### Damage by tier

- Decided: weapons keep their normal 5e dice.
- Decided, for testing: each tier reached in a weapon's tree moves its die **up
  one step** on the dice ladder, and the last tier **two steps**. What a talent
  does itself comes on top.

| Highest tier | none | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| Longsword | 1d8 | 2d4 | 1d10 | 1d12 | 2d6 | 4d4 |
| Greataxe | 1d12 | 2d6 | 2d8 | 4d4 | 2d10 | 4d6 |
| Greatsword | 2d6 | 2d8 | 4d4 | 2d10 | 2d12 | 3d10 |

A fighter at tier 5 with a stat of +4, against 30 hit points in plate with
an AC of 10, needs about 3.2 rounds with a greatsword, 3.9 with a greataxe and
6.3 with a longsword, using plain attacks. Three to four rounds for the
specialist is about right.

- Decided: a critical hit works **as in 5e**, doubling the damage dice. Armour
  is rolled as usual.
- Proposed: spells grow the same way with their school's tier.

### Defence

- Decided: **nothing raises AC or saves automatically.** Defence is DEX plus
  what specific talents give.
- Decided: **Motion is the main tree that raises your own AC.** Grip adds
  to it through a shield, by +1 at most, or at its last tier through an empty
  hand, by +2.
- Decided: **plain passives, not Mastery.** Motion's Evasion branch gives +2 AC
  at tier 2 (*Evasive*), and tier 5 gives +2 more to those who have it
  (*Never Still*), in light or no armour.
- An equal attacker then hits 55 to 65% of the time at every tier, with +4 DEX
  on both sides. The most that lasts is AC 18, or 20 with an empty hand (Grip
  tier 5) and 21 with a shield (Grip tier 2).
- Decided: **Motion's at will attacks add damage on a hit** instead of costing
  it, and their effect needs the hit too. This is special to Motion; at will
  attacks in other trees keep their costs.
- Decided: **no talent raises the armour die for good.** The armour is the
  boost. The Armour tree makes it easier to carry, which gives back DEX, and
  keeps its short bursts.
- Proposed: *Second Skin*, its tier 5 passive, lowers Burden by 4, on top of the
  2 from *Broken In*.
- Decided: **Grip, the off-hand tree, replaces Guard**, see below. Links that
  asked for Guard now ask for Grip, to be checked in the deep review.

### The off hand (Grip)

Three branches without subtitles: Shield, Both hands, and Light hand (a second
light weapon, or nothing). Decided:

- Each branch opens with a passive of its own at tier 2, and the last passive,
  at tier 5, improves it.
- An attack with a second weapon is a **bonus action, as in 5e**, and **both
  weapons must be light**. It has full Mastery to hit, but keeps its own die instead of growing by tier.
- A *Shield Bash* as a bonus action is wanted.

| Holding | Tier 2 passive | Tier 5 passive |
|---|---|---|
| Shield | +1 AC (decided) | allies next to you share it (proposed) |
| Both hands on one weapon | +1 damage (proposed) | +2 in all (proposed) |
| Second light weapon | its attack adds the stat to damage (decided) | its die grows by tier too (decided) |
| Empty hand | +2 to hit with thrown weapons (proposed) | +2 AC (decided) |

## Combat

### Evasion and armour

Decided:

- **AC means evasion**: how hard you are to hit.
- **Armour reduces damage by a roll** on each hit, and can stop a hit
  completely.
- Light armour rolls 1d4, medium 1d8 to 1d12, plate 2d8. Each weight has lighter
  pieces with less protection and less Burden, so that training in a weight is
  never wasted.

| Weight | Piece | Armour die | Burden |
|---|---|---|---|
| Light | Leather | 1d4 | 1 |
| Light | Padded | 1d4 | 3 |
| Light | Studded leather | 1d6 | 4 |
| Medium | Chain shirt | 1d8 | 5 |
| Medium | Hide | 1d8 | 6 |
| Medium | Breastplate | 1d10 | 6 |
| Medium | Scale mail | 1d10 | 7 |
| Medium | Half plate | 1d12 | 7 |
| Heavy | Ring mail | 1d10 | 7 |
| Heavy | Splint | 2d6 | 8 |
| Heavy | Chain mail | 2d6 | 9 |
| Heavy | Plate | 2d8 | 12 |
| – | Shield | none, +2 AC as in 5e | 1 |

Decided: the dice of all medium armour, leather, studded leather and plate, and
the Burden of leather and studded leather. The rest is proposed.

With +4 STR, +2 DEX and no training, against an equal greatsword fighter, the
share of damage stopped rises with weight (tier 1, tier 5): studded leather
49% and 25%, breastplate 54% and 30%, half plate 59% and 35%, plate 72% and
46%.

### Burden

Decided: one number drives every armour penalty.

> penalty = Burden − STR modifier − training, never below 0

- Decided: it lowers **spell attacks, the save difficulty of spells, and
  concentration**, each by the full penalty. A spell uses its stat's modifier
  minus the penalty.
- Decided: it also affects AC, speed, stealth and some talents. No armour at
  all is the only way to be entirely free of it, so light armour has some too.
- Decided: talents reduce it (the Armour tree).
- Decided: AC = 10 + DEX − penalty, and **armour never takes AC below 10**. The
  same rule covers every weight. There are no DEX limits by weight as in 5e.
- Proposed: stealth loses 1 for each point, and speed 5 ft for every 3 full
  points.

### The dice ladder

Decided: damage and armour share one ladder. Effects move a die up or down it
by steps, instead of adding or cancelling.

> 1 → 1d4 → 1d6 → 1d8 → 2d4 → 1d10 → 1d12 → 2d6 → …

- The small steps are intended: they leave room for many modest upgrades. Two
  dice are preferred to one large one, because they swing less.
- Proposed above 2d6: 2d8, 4d4, 2d10, 2d12, 4d6, 3d10.
- Proposed: talents and tags together move a roll no more than 4 steps, not
  counting the steps from tiers.
- From 1d8, a step down costs a full point on average and a step up adds half
  a point. "Damage down 1 step" is therefore a real price for a 1d8 weapon,
  but a small one for a 2d6 weapon. To be checked in testing.

### Attacks

- The attack roll itself is the same as in 5e: d20 plus a bonus against AC. What
  is new comes after a hit: armour rolls against the damage, and tags and dice
  steps replace damage types and resistances.
- Decided: a character has **one attack that improves**, and can be split,
  instead of more attacks each turn.
- Decided: **one technique per turn**. A talent that includes an attack is
  the turn's attack.

### Magic

- Decided: everything needs a roll. A spell is an attack roll or a save.
- Decided: concentration is a **CON save, less the Burden penalty**.
- Proposed: its difficulty is 10, or the damage that got through armour if
  that is higher. A hit that armour stops completely needs no save.

### Tags

Decided: there are no damage types to add up. A hit is one roll and one
number. A **tag** on it says what else it does. Plain weapons carry no tag.
Tags have levels, up to 3. Two tags on one hit should be very rare.

| Tag | Effect | Leaves behind |
|---|---|---|
| Fire | damage up 2 / 3 / 4 steps against no or light armour, up 1 otherwise | Burning |
| Cold | damage up 1 / 1 / 2 steps | Chilled |
| Storm | metal armour down 2 steps at every level | nothing / Jolted / Stunned, on a failed save |
| Radiant | damage up 2 / 3 / 4 steps against undead and fiends | Exposed, undead and fiends only |
| Venom | no extra damage | doses of Poisoned |
| Shadow | no extra damage | Hexed |

Fire, storm's armour effect, and the general idea of cold and venom are
decided. The remaining numbers are proposed.

### Conditions

Decided: a condition is a word with **one fixed meaning**. Any complexity
belongs to its source. Conditions grow by lasting longer, not by getting
stronger. Poisoned is the exception.

| Condition | Meaning | Status |
|---|---|---|
| Burning | 1d4 damage at the start of your turn, until put out | proposed |
| Bleeding | 1d4 damage at the end of any turn in which you move or attack | proposed |
| Chilled | 5 ft slower | decided |
| Poisoned | 1 damage each turn, which does not stack, and −1 to rolls for each dose, up to 5 | decided |
| Hexed | −2 to spell rolls | proposed |
| Exposed | can't hide or be healed | proposed |
| Jolted | move or act on your next turn, not both | proposed |
| Stunned | lose your next turn; never two rounds running | proposed |
| Taunted | −2 to hit anyone but the one who taunted you | proposed |
| Prone | as in 5e | proposed |
| Dazed | attacks on you have +2 to hit, and you can't use reactions | decided |

Proposed: a repeat resets the duration and never adds to it. A save shakes off
one dose of poison, and ignores the poison penalty.

### Helping an ally

- Decided: several allies' bonuses may land on one hit, since each gave up an
  action for it, but the total may need holding down.
- Proposed: the largest bonus counts in full and each further one adds 1.
- Open: whether helping should be worth less than attacking.

## Rest, healing and wounds

Decided:

- **Hit points carry over** between fights. No healing is free.
- Each character has a daily supply of **Recoveries**, regained on a long
  rest. One Recovery restores hit points **or** treats a wound, as the player
  chooses, with no roll.
- **The healer is a role, not only a medic.** Their talents make other
  people's Recoveries better, and those improvements add up.
- A **critical hit may cause a wound**, on a failed opposed save. A wound is
  −1 to all d20 rolls. Special ones, such as a festering wound, do more.
  Proposed save: d20 + CON, against 10 + the attacker's Mastery.
- A **grievous wound**, from special weapons or talents, needs two Recoveries
  or a saving throw.
- Talents work on both sides, to cause wounds and to resist them, so the
  danger doesn't fade at high level.

Proposed: 2 Recoveries a day before talents, each worth a quarter of maximum
hit points; wounds stack to −3, and wounds with poison never pass −5; no talent
ever makes anyone immune.

## Talents

### Kinds

Decided.

| Kind | Use |
|---|---|
| At will | every turn, at no price: an attack, an improvement to one, a summoning, or a penalty on a foe |
| Free | every turn, but always with a trade-off |
| Activated | once per short rest |
| Long rest | once per long rest |
| Passive | always on; one or two in a tree, the better one at a higher tier |

A summoning has a strict limit, often one creature at a time.

### Shape of a tree

Decided: 13 talents. Tier 1 is a shared pair. Three branches, by theme (for
example damage, defence and utility), run through tiers 2, 3 and 4. Tier 5 is
a shared pair. Each tree has one low-power at-will talent and at least one
stronger one.

### Links between trees

Decided:

- A linked talent gets its **full effect** with a number of ranks in **one**
  other tree. Without them it still works, with a smaller effect.
- No two talents in a tree name the same partner.
- **Weapon trees take no part**: they ask for nothing and nothing asks for
  them.

Proposed: a rank is one talent taken in that tree, of any tier. A link needs 1
at tier 2, 2 at tier 4 and 3 at tier 5. Each of the other 12 trees has seven
links and is named exactly seven times.

### The trees

| Group | Trees |
|---|---|
| Weapons | Swords, Polearms, Heavy Weapons, Ranged |
| Arms and fieldcraft | Grip, Armour, Endurance, Motion, Shadow, Command, Artifice |
| Magic | Mending, Warding, Elements, Veiling, Calling |

The weapon trees are meant to feel different (decided):

| | Swords | Polearms | Heavy Weapons |
|---|---|---|---|
| Offence | bleeding | punishing an approach | getting past armour |
| Defence | maneuver: parry and riposte | keeping them away | staggering them |
| Movement | mobile | static | bursts |

### Reactions

Decided: the ruleset adds **no new reactions**, automatic or prompted. Where a
talent answers something a foe did, it does so on your own turn. A reaction
version of *Receive Charge* is on the idea board.

### At 0 hit points

- Decided: dropping to 0 hit points causes a **wound**.
- Proposed: the wound is certain, with no save, and death saves stay as in 5e.

## Items

- Decided: the ruleset needs a **base layer of all the ordinary items**:
  weapons, armour, shields, gear and tools.
- Proposed: weapons and gear are read from the 5e lists unchanged. Only armour
  needs data of its own, the table above.
- Open: magic items. Nothing magical is needed for the first tests.

## Monsters and campaigns

- Decided: **monsters are not converted for now.** Opponents are built like
  player characters, from the playable races. New monsters may be made for the
  ruleset later.
- Decided: **one creature, with a combat block for each ruleset**.
  - Shared: name, size, type, the six stats, speed, senses, picture and lore.
  - In each block: AC, hit points, attacks, saves, resistances, special
    actions, spells, traits, difficulty and XP.
  - Today's entries stay as they are and count as the 5e block. Graywatch
    blocks go in a file of their own that points to the same creature.
  - A creature without a block for a ruleset is not offered in its campaigns,
    so blocks can be added a few at a time.
- Decided: **convert sparingly.** Only creatures that are already Graywatch
  originals may get a Graywatch block. For the SRD ones a block stays a
  hypothetical, since the world itself may change (see open question 12).
- Proposed: a Graywatch block has evasion and an armour die in place of AC,
  and its specials are **talents from the same trees players use**. A monster
  is then a short character sheet and needs no code of its own.
- Decided: campaigns will be **redone for the ruleset**, with adjusted lore.
  The existing ones stay as they are, for 5e.

## Rulesets in the product

Decided:

- The ruleset belongs to the **campaign and the character** at the least.
- It is chosen at the **very first step** of making a character, at level 1
  only.
- The same setting would separate 5e 2014 from 5e 2024 if we want that.

Proposed:

- It never changes afterwards. Characters and campaigns made before it count
  as 5e.
- A campaign's ruleset locks once a character has joined. A character made
  from inside a campaign takes the campaign's.
- A character can join only a campaign that accepts its ruleset. This is a
  refusal, unlike the other campaign rules, which only warn the GM.
- A campaign stores a list of accepted rulesets, with one entry for now, so
  that 2014 and 2024 could share a table later.
- A scene takes its ruleset from its campaign.
- The ruleset needs its own internal name. `graywatch` already marks our
  original content, most of which is for 5e.

| Content | 5e | Graywatch |
|---|---|---|
| Classes, subclasses, spells, feats | yes | no, talents replace them |
| Uploaded homebrew classes | yes | no, at first |
| Races, backgrounds | yes | yes, with hit points for each race |
| Weapons, armour | yes | yes, with armour dice and Burden |
| Gear, tools | yes | yes, unchanged |
| Magic items | yes | none at first |
| Monsters | yes | none at first; opponents are characters |
| Starter campaigns, demo battle | yes | no, new ones later |
| Maps, pictures, tokens, lore | shared | shared |

## Building it

All proposed, except the first rule.

### 5e must not break

Decided, and above everything else here: **nothing in the existing 5e game may
break or change** because of this ruleset. How, proposed:

- **5e is the default.** Every campaign, character and scene without a ruleset
  is 5e. Nothing stored is converted or rewritten.
- **5e data files are never edited** for this ruleset. It has its own.
- **Few, narrow branches.** The engine asks for the ruleset at a handful of
  named places (attack bonus, damage, saves, conditions, rest, sheet), and the
  5e side of each is the code that is there today.
- **Recorded fights as a guard.** Before the first change, whole 5e fights are
  played with fixed dice and their events saved. The gate replays them, and any
  difference fails it.
- The existing tests keep passing **without being edited**.

### Rulesets as modules

Each ruleset is one module that answers a fixed list of questions: attack bonus
and AC, damage after a hit, saves and concentration, conditions, rest and 0 hit
points, building and levelling a character, and which content it uses. The
scene's ruleset picks the module. Everything else is shared.

- A third ruleset is then a new module with its own content, and the first two
  are not touched.
- The list grows only as Graywatch needs a different answer. 5e's rules are not
  pulled out of the engine all at once, since that would risk breaking them.
- Rulesets are part of the code, never uploaded by players.

### Engine

The engine keeps its shape: intents, events, one pure package. Most of the
map, movement, fog, turns, dice prompts and log stays as it is.

- **Talents are data.** Each is a list of shared steps (attack, save, push,
  give a condition, move, heal and so on), run by one `talent.use` intent. A
  few need their own code (*Turncoat*, *Unravel*, *Doorway*). Some are mainly
  for the GM to rule on (*Borrowed Face*, *Grand Illusion*).
- **Armour** is rolled where damage is applied, and recorded in the damage
  event beside the dice, so the log can show it and a replay never rolls.
- **Concentration** is already a CON save in `dealDamage`; its bonus and
  difficulty change.
- **Conditions** are a closed list today. The new ones join it, and Poisoned
  needs a count.
- **Characters** get a builder of their own that produces the same sheet shape
  as `deriveSheet`, so tokens, the side sheet and the action bar can be
  reused.
- **Opponents** need nothing new to be placed: a character token can already
  take the enemy side.

### Client

A talent tree page for making and levelling a character, close to the mocks:
badges for the kind of talent, colour only for links. Talents in the action
bar with their remaining uses. Wounds and Recoveries on the sheet and in the
rest window. Help pages for the ruleset.

### Balance

Prices, steps, dice and the depth of trees are **expected to change in
testing**, so they belong in one data file, not in code.

The demo battle's bot already plays whole fights through the real engine. Once
it can use talents, it can play thousands of them, so the balance tests run
the actual game. Targets:

- about half of all damage blocked at equal skill;
- fights of about 5 rounds between equals, at every level;
- no armour weight clearly best, and each best somewhere.

### Order

1. The recorded 5e fights, then the ruleset setting, evasion, armour rolls and
   hit points, with no talents. Bot fights between characters check the numbers.
2. Swords, Armour and Elements: weapons, Burden, spells and links.
3. The tree page.
4. Wounds, Recoveries and Mending.
5. The other 12 trees, a few at a time.

It stays hidden from players until it is ready.

### Built so far

Where: `packages/engine/src/talents` (rules and numbers),
`packages/client/src/character/Talents.tsx` (the trees),
`packages/client/src/scene/talentActs.ts` (talents on the map), migration 050.

Settled while building, and open to change:

- **Who sees it.** An admin may start a Graywatch campaign. Its players may then
  make Graywatch characters. Everyone else sees no ruleset at all.
- **Creation** has steps of its own for the third focus, gear and talents. At
  least one talent is bought before going on; points may be saved.
- **Talents can be changed freely** on the character's Talents tab, for testing.
- **Burden 0 is never a penalty**, however low the STR.
- The **5e weapon effects** (Parry, Defensive Stance and the rest) don't apply.
- A **long rest** gives back all hit points, talents and Recoveries. Wounds stay
  until a Recovery treats them.
- Areas catch foes only, never friends.
- Hiding is d20 + Stealth against the sharpest foe's passive Perception.
- Talents on several targets, and magic, roll at once, with no roll prompts.
- **26 talents are only text**, for the GM to rule on: 7 of Artifice, 5 of
  Calling, 3 of Veiling, 2 each of Shadow, Mending, Warding and Elements, and 1
  each of Heavy Weapons, Motion and Command.
- Summons and Change Grip are simplified, and Disarm takes 4 steps off the
  weapon.

### Test battles

`packages/server/tools/battles.ts` plays ready-made characters
(`talentRoster.ts`) against each other with the demo bot, through the real
engine. From `packages/server`:

`npx tsx tools/battles.ts duels|armour|weapons|teams|show [runs]`

All have the standard array, so the best stat is +3 or +4. The bot plays
simply, so small differences mean nothing. It backs off with a bow or a spell,
runs after those who do, walks round walls and disarms, but doesn't plan ahead.

**The targets**, in duels of all 12 characters (20 fights a pair):

| Level | Rounds | Attacks that hit | Of a hit, armour stops | Blocked in all |
|---|---|---|---|---|
| 2 | 8.5 | 64% | 49% | 67% |
| 6 | 5.6 | 68% | 37% | 57% |
| 12 | 4.3 | 76% | 31% | 48% |

**Duels won**, against the other 11:

| Character | Level 2 | Level 6 | Level 12 |
|---|---|---|---|
| Breaker: greatsword, half plate | 99% | 96% | 94% |
| Knight: longsword, shield, plate | 87% | 80% | 93% |
| Captain: halberd, breastplate | 79% | 58% | 54% |
| Spellguard: longsword and spells | 69% | 75% | 60% |
| Duelist: rapier, no armour | 63% | 51% | 66% |
| Archer: longbow, studded leather | 57% | 74% | 53% |
| Dancer: two short swords | 41% | 36% | 42% |
| Caller | 34% | 17% | 16% |
| Assassin: short sword, leather | 31% | 16% | 4% |
| Mender: mace, shield, chain shirt | 23% | 14% | 33% |
| Enchanter | 6% | 25% | 25% |
| Elementalist, no armour | 0% | 55% | 60% |

**The same swordsman in each armour**, against himself in the others:

| Level | None | Leather | Studded | Chain shirt | Breastplate | Half plate | Splint | Plate |
|---|---|---|---|---|---|---|---|---|
| 2 | 12% | 34% | 38% | 44% | 54% | 59% | 64% | 89% |
| 6 | 23% | 39% | 34% | 47% | 53% | 51% | 56% | 69% |
| 12 | 29% | 44% | 45% | 49% | 56% | 54% | 50% | 64% |

**The same human with each weapon**, in half plate (breastplate for the quick
ones), against the others:

| Weapon | Level 2 | Level 6 | Level 12 |
|---|---|---|---|
| Greatsword | 94% | 86% | 88% |
| Halberd | 66% | 76% | 67% |
| Longsword, both hands | 67% | 46% | 76% |
| Mace and shield | 51% | 63% | 53% |
| Longsword and shield | 53% | 32% | 56% |
| Longbow | 31% | 49% | 38% |
| Spear and shield | 39% | 51% | 33% |
| Rapier, hand free | 35% | 17% | 32% |
| Two short swords | 28% | 9% | 14% |

**Teams** on the broken lookout (30 fights each), first side's wins at levels 3,
8 and 12:

| Battle | Level 3 | Level 8 | Level 12 |
|---|---|---|---|
| Knight, breaker, archer and **mender** v the same with a **duelist** | 47% | 67% | 77% |
| Knight, mender, archer, elementalist v breaker, duelist, dancer, assassin | 37% | 70% | 100% |
| Knight, mender, archer, breaker v four casters | 77% | 83% | 100% |
| One knight v dancer, archer and assassin | 40% | 0% | 37% |

What they say:

1. **Heavy weapons are meant to hurt**, and the answer to them should be
   counters, not lower numbers. *Parry*, *Rattle* and *Riposte* were changed for
   that: they work in steps, which cost big dice the most, and *Parry* and
   *Riposte* count for more against a weapon swung with both hands. The breaker
   loses about a third of its duels with the knight at level 12, but still wins
   nearly all the others.
2. **One-handed quick weapons are weak.** Armour takes off a flat roll, so big
   dice get through where small ones don't.
3. **Plate is best at every level**, by a lot early on. AC never falls under 10,
   so a character with little DEX pays little for its Burden but speed.
4. **Low levels are slow** (8.5 rounds, two thirds of the damage blocked). Level
   6 is near the target, and level 12 is a little fast.
5. **A mender earns its place** in a team from the middle levels on, though it
   loses duels.
6. The assassin, the caller and the enchanter need a closer look. Part of it
   may be the bot.

## Open questions

The [test battles](#test-battles) now say something about numbers 1 and 4.

1. **Is attack too strong at the top?** Only plate and a maxed Motion stop
   nearly half the damage of a tier 5 greatsword; medium stops about a third.
   To be judged in testing.
2. **Which stat does each talent's target save with?** The rule is decided, as
   in 5e, but the cards don't say yet.
3. **How does armour work against magic?** Put off: it depends on the effect, as
   with storm against metal armour, so it is settled talent by talent.
4. **Is plate too strong against beginners?** A tier 1 longsword needs about
   21 rounds for 30 hit points in plate, though a greatsword needs 7.6. Between
   equals with longswords, about 40% of damage gets through at tier 1, under
   the 50% target.
5. Which classes are there, and what are their focuses?
6. Does any talent raise maximum hit points?
7. Is helping an ally worth less than attacking, and how do bonuses stack?
8. How do magic items carry over?
9. How should the weapon trees grow? They will probably be expanded or
    enhanced, since they take no part in links.
10. Which at-will talents are too good? *Rattle*, *Shield Wall* and *Killing
    Stroke* are the first to test. *Spirit Claws* may be too weak.
11. Is the world **mouse-sized**? An idea so far. It would decide the races,
    the monsters, the campaigns and what the distances on the map mean.

## Backlog

- **Magic** is refined later. Its effects belong mostly to single talents, while
  weapon fighting and defence are where many rules meet.
- **Deep review of all 208 talents**, not done yet. The list is a draft. The
  review also settles which talents raise AC and saves.
