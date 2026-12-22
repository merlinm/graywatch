# Graywatch design

A virtual tabletop for fifth-edition-compatible play. The rules engine resolves
everything during normal play; the GM can adjust anything. Postgres holds the
complete game state.

## Principles

1. **The engine decides, the database remembers.** Clients send *intents*
   ("attack the goblin with my longsword"). The engine checks them against the
   rules and the current state and produces *events* ("rolled 14 + 5 = 19 vs
   AC 15: hit", "8 slashing damage, 30 → 22 HP"). Only events change state.
2. **Every random result is recorded in an event.** `apply(state, event)` never
   rolls dice or consults rules, so replaying the log always gives the same
   state, even after the rules code changes.
3. **One engine, two places.** `@graywatch/engine` is pure TypeScript with no
   I/O. The client runs it for previews (path cost, reach, hit chance,
   advantage reasons); the server runs it to decide. The server never trusts a
   client result: a client-computed path is re-checked by `checkPath`.
4. **Things just are; nothing is copied.** A character is one record, on the
   account. When it stands on a map the engine reads it directly, and whatever
   happens to it, in a fight or out of one, is written to the character
   itself.
5. **The GM can always step in.** `gm.set` changes vitals, positions, monster
   stats and turn state, logging before and after; `action.undo` takes back
   actions within the current turn. Rulings are audited, never hidden.
6. **Rules content is data.** Monsters, weapons and later spells and class
   features come from SRD 5.1 as data records with their source and licence.
7. **People rule on judgement; the engine carries it out.** Where a rule hangs
   on something the map can't judge (whether a creature is hidden), the engine
   asks for the decision, not the facts: a switch the table agrees to press,
   after which it rolls the right dice, engine on or off. Stealth is the first
   (`stealth.set`: the next attack has advantage and earns Sneak Attack, even
   if a disadvantage cancels it; that attack ends it, hit or miss). With the
   engine off, `attack.roll` spends it and leaves a "struck from stealth" mark
   until the turn ends, so the following `damage.roll` adds the dice unless
   sent `sneak: false`. Features that depend on stealth read the same flag.

## The model

```
User
 ├─ Characters (owned by the account; in at most one campaign, on at most one scene)
 └─ Library: maps, scene setups (reusable across campaigns)

Campaign (GM + players, house rules in `settings`)
 ├─ Members (gm | player)
 ├─ Attached characters (pending → approved → left)
 └─ Adventures (ordered)
     └─ Scenes: a map and everything on it
          ├─ tokens: where each creature stands
          ├─ monsters: owned by the scene
          ├─ characters: referenced, never copied
          ├─ encounters: rosters the GM prepares (one fought at a time)
          └─ mode: free | combat
```

- **A scene is a place.** A map plus everything on it, each with a position.
  Positions persist: the party walks into a room in free movement, and the
  fight starts where everyone is standing. Scenes can be prepared inside an
  adventure and opened when play reaches them.
- **Everything on the map just is.** A token is a creature's position. The
  creature is either a monster the GM placed (its stats and vitals live in the
  scene) or a character (stats from its sheet, vitals from its own stream).
  The rules work on a `Creature` view built on demand from those pieces and
  never stored.
- **Combat is a mode of the scene, not a container.** `combat.start` rolls
  initiative and switches on strict turn order: movement budgets, the action
  economy, opportunity attacks. `combat.end` switches it off. Initiative,
  round and turn state exist only while combat is on.
- **Encounters are rosters, not copies.** The GM prepares any number of
  encounters on a scene, each a list of monsters (a monster is in at most
  one: adding it to another moves it) and of characters (all players by
  default; the GM can leave some out, or switch "all players" off and pick
  them). One runs at a time: `combat.start` with an `encounterId` rolls
  initiative for its roster, and everyone else stays in free movement.
  Changing the running encounter's roster brings creatures into the fight
  (they roll initiative and slot in) or takes them out (they stay on the
  map; if it was their turn, the next one starts). `combat.join` and
  `combat.leave` do the same and keep the roster in step. Encounters are
  the GM's preparation: players see neither the rosters nor their events.
- **Characters** are their own event stream. Attaching to a campaign checks
  the character against the campaign's rules; if the campaign requires it the
  GM approves. "One campaign at a time" is enforced by the engine and by a
  partial unique index on `campaign_characters`; "one scene at a time" by the
  character's `sceneId`, set and cleared by events on its own stream.
- **Library items** belong to the GM, not the campaign. Opening a scene from a
  setup copies the map's terrain into an immutable map version, which the
  scene refers to by id, and places the monsters, each step as an ordinary
  engine intent. The GM then places characters.

## Packages

```
packages/engine   pure rules engine (dice, grid, rules, scenes, characters, SRD content)
packages/server   Postgres schema, migrations, the command pipeline, the gateway
packages/client   bare-bones React client (Vite); runs the engine for previews
```

## Engine contract

```ts
decideScene(world, intent, { actor, rng, now }) → { ok, events: Routed[], world } | { ok: false, error }
applyScene(scene, event)   → scene       // pure, no rules, no dice
applyCharacter(ch, event)  → character
replayScene(id, events)    → scene       // each stream replays on its own
world  = { scene, characters }           // the characters standing on the scene
Routed = { stream: 'scene' | 'character', id, event }
```

- `decideScene` works on a copy and applies each event as it is emitted, so
  later steps see earlier results (damage → drops to 0 HP → unconscious + prone).
- **Events go where they belong.** Movement, attack rolls, initiative and turn
  state are scene events. Vitals events (damage, healing, conditions, death
  saves, `vitals.set`) go to the stream that owns the creature: the
  character's own stream for a character, the scene's for a monster.
- Each stream replays alone: every value an event needs is in the event, so a
  character's history is complete on its own stream.
- Refusals are `RuleError`s with a stable `code` (`not_your_turn`,
  `out_of_reach`, `not_enough_movement`, `wrong_mode`, `locked`,
  `reaction_pending`, `save_pending`, `no_slot`, …) for the client to show.
- Control: players act for creatures they control (their characters); the GM
  for everything. GM-only: create, lock, place and remove tokens, start, end
  join and leave combat, prepare encounters, heal (for now), `gm.set`, `gm.turn`, `action.undo`.
- JSONB reorders object keys, so nothing iterates objects to hand out dice:
  scenes keep `tokenOrder`, initiative rolls follow it, and ids are sorted
  wherever order matters.

### Geometry

The map is a grid of **1 ft cells**, each with a terrain code (floor, wall,
difficult, water, door, obstacle, hazard). Movement on top of it is
**gridless**:

- A creature stands on a 1 ft cell, its position in whole feet; its base
  is centred on that cell's middle, as the map draws it, and spells measure
  from cell middles too. Bases are **circles**: 5 ft across for Tiny, Small
  and Medium, 10 ft Large, 15 ft Huge, 20 ft Gargantuan. A base covers the
  1 ft cells whose centres it covers (21 for Medium); that is what areas
  and shut doors see. Walls and the map's edge are drawn roughly, so a base
  may lie **1 ft over them on every side** (`WALL_SLACK_FT`): only the
  cells under it less 1 ft all round must be open floor (`footCells`), for
  where it may stand and the way it takes alike. A Medium creature needs a
  3 ft opening and a 2 ft gap stops it. Walls are as thick as the picture
  makes them; 1 ft is the thinnest.
- A move is a list of waypoints. The creature goes in straight lines between
  them, and its base is checked one foot at a time along each line. Cost is
  **Euclidean**: the length of each line, every foot doubled where the centre's
  cell is difficult terrain and doubled again when crawling; the total is
  rounded up to the foot. A diagonal across a 5 ft square costs 7.07 ft, not 5.
- Bases of creatures on different sides may touch but not overlap. Creatures
  on the same side may overlap freely, even stand on one spot; walls, shut
  doors and the map's edge still bound them. The same holds when a token is
  placed, by the side it takes. Allies can be passed through; hostiles block.
- **Distance between creatures** is the gap between their bases plus half a
  square (2.5 ft). This keeps the feel of a 5 ft grid: touching bases, and
  bases sitting diagonally (2.07 ft apart), are both within 5 ft, so 5 ft
  reach covers every "neighbouring square", and nudging a token by a foot
  does not break adjacency. Bases two squares apart are 7.5 ft apart: inside
  10 ft reach, outside 5 ft. The rule is one function (`withinFt`); a strict
  edge-to-edge ruler is a one-line change if play shows it is wanted.
- Every check that decides an outcome (fits, overlap, reach, range) uses
  integer arithmetic on squared distances, so replays never depend on floating
  point. Costs use square roots, which IEEE 754 rounds the same everywhere.
- Maps can be up to 1000 × 1000 ft, 200 by 200 squares (`MAP_LIMITS`,
  adjustable; the database has no limit of its own). The terrain of a big map
  is a million 1 ft cells, so scenes
  don't carry it: they hold a `MapRef` (id, width, height) to an immutable
  map version, which the server loads (and caches) into `World.map` before
  calling the engine.
- `findPath` (A* over whole-foot points, then straightened into as few
  waypoints as the walls allow) is for client previews and click-to-move. The
  server never trusts it: it re-checks every path with `checkPath`. Searching
  across an empty 400 ft map takes about half a second (more on the biggest
  maps); capping the search at
  the creature's remaining movement keeps previews instant.

### Free movement and combat

| | Outside combat | In combat |
|---|---|---|
| Who moves | each player their own tokens; when the GM locks the scene, only the GM | the creature whose turn it is (its controller or the GM) |
| Limits | walls, doors and creatures block; no speed limit | speed budget, Dash, difficult terrain, standing up, opportunity attacks |
| Attacks | refused (`wrong_mode`): the GM starts combat | normal |
| Late arrivals | — | a creature placed (or `combat.join`ed, or added to the running encounter) mid-fight rolls initiative and slots in without changing whose turn it is; one placed mid-fight also joins the running encounter's roster |
| Initiative order | — | the GM moves a creature up or down (`combat.reorder`) or gives it a new initiative (`gm.set`), which moves just that creature before the first lower one; whose turn it is stays put. Late arrivals slot in the same way, so a hand-arranged order stays arranged |
| Leaving | — | `combat.leave` (or removing it from the running encounter) takes a creature out of the order; it stays on the map; the last one left cannot leave (end combat instead) |
| Ending a turn | — | `turn.end`, by the creature's controller or the GM. The map shows an **End turn** button, bottom centre, to whoever may press it: the owning player sees "End turn", the GM sees "End ‹name›'s turn" on every turn. It is disabled while a reaction or a save is pending |
| Surprise | — | the GM marks creatures surprised at `combat.start`; they lose their first turn and can't react until it has passed |

**Moving a group (outside combat).** In the inspect tool, a box dragged over
empty ground gathers the tokens in it that the viewer may move (the GM: any);
shift-click adds or drops one; a click elsewhere or Escape lets them go. They
show a dashed ring, and nothing opens on the side. Dragging one of them moves
them all, keeping their places round it: each goes by its own route, and one
whose place is walled or taken goes to the nearest free spot within 5 ft it
can reach, else stays. One intent, `moves`, takes them all (the foremost
first): one that cannot move is left, and it is refused only if none can. The
group's pictures go in the same intent (`images`: a shift, or a turn), and
with free hand on the GM's tokens are set down where they go (`place`), so a
group of any size is one intent and one scene write. A knob above a group of
two or more turns it round its middle (5° steps; Shift for none): pictures
turn with it (`images.turn`), tokens go round as best they can, the furthest
first, to the nearest free spot within 5 ft, the others' old spots counting as
free. In combat there are no boxes (kept for the GM, later).

**Drops and carried pieces.** A dropped token stays where it was dropped on
the dropper's screen while its move is out, and none of its walk plays there;
the answer then leaves it, or glides it (a quarter second) to where the rules
put it, cut short or refused. A GM's drag is `move {instant}`: the same rules,
but its `moved` events carry `instant` and no one watches it walk; the GM's
right click still walks. A loose piece picked brings its riders into the group
(creatures and token pieces whose middle is on it, `ridersOf`, carry.ts).

**Carried pieces.** A piece has a shape: the cells of its art that are drawn,
with what they wall in (a flood fill from the edge through empty cells), at
most 32 a side, kept on it (`MapImage.shape`) and stretched with it. The GM's
client works it out from the art when the piece is put down, and for loose
pieces without one when the GM opens the scene (`pieces.shape`); without one,
the whole box counts. The GM's right click with a piece picked carries it as
a token's move goes: the client plans (`planCarry`) and the server checks
(`checkCarry`) with the same sweep, `piece.carry {id, path}` (outside combat).
The way shows only while Shift is held, as a token's does; a right click
with no way there leaves a red cross for a second.
The piece goes straight between waypoints, the top of its picture to the fore
(so it never backs up), and turns where it stands at each, checked at every
sixteenth of a turn and halfway between. A cell is under it if its middle is
on the shape. Walls, closed doors, the map's edge and ledges stop it, and so
do creatures not of its riders' side (one side among them, if they share
one); it may pass its riders' friends but not end on them. Put down where it
doesn't fit, it gets out freely within its reach. The plan searches where its
middle is (whole feet from where it starts) and which of sixteen ways it
faces (the eight neighbours and the knight's steps), A* leaning 1.5 toward the
goal, guided by its middle's own walking distance, then tries a straight last
run from near the goal and straightens the way. `piece.carried` (drawing only,
sent first; a hidden piece's not to players) gives its pose at each waypoint;
every client plays each leg as a turn (a quarter in 0.4 s) and a run (at
walking pace), riders aboard. The riders are then set down turned and shifted
with it (`gm.set`, reason `carried`, not logged); with the rules off it goes
straight, through anything.

**Summons and hirelings.** The GM hands a monster token to a player from its
sheet ("Played by"): `gm.set {controller}` with the player's user id, or `null`
to take it back. The server accepts only a player of the campaign. The player
then moves it, acts with it and ends its turns as with their own character; a
foe handed over joins the party side. The encounter list tags it with the
player's name.

**Walking speed.** The GM's HUD sets how fast walks play out of combat: one of
1, 2, 5, 10, 20, 50, 100, 200, 500 or 1000 percent (`scene.pace {pct}`, the
event `scene.paced`, kept as `scene.pace`, missing at 100). It is drawing
only: no rule reads it, and speeds, movement in combat and the sheet are as
ever. A walk out of combat (and a carried piece's run) takes 100/pct times as
long on every client, on top of the campaign's walk settings; a slowed walk
stops at 15 s (a carry at ten times as long), so a crawl never holds the map
up. Walks in combat are not touched. Everyone sees a badge over the map while
it is not 100; the GM's has the ×. (It changed every speed in the rules until
2026-12-22.)

### Reactions

A provoking move halts at the last foot still inside the threatening
creature's reach (the part already travelled is a `moved` event) and opens a
reaction window (`reaction.pending`). Each reactor answers in one of three ways:

- **In person:** `reaction.respond`. A window over the map asks the
  creature's player, or the GM for creatures no player controls. It offers a
  button for each melee attack that can reach the mover, and **No**, with a
  countdown.
- **By standing order:** set per character (`character.setReactionOrders`:
  `always` or `never` per reaction kind) or per scene for monsters
  (`monsterReactions`). Answered instantly, with no prompt.
- **By timeout:** a reaction waits `REACTION_TIMEOUT_SEC` (30 s), whatever
  the campaign's timeout (that one is for save prompts). After it anyone may
  close the window (`reaction.expire`; `save.expire` for saves), and
  unanswered reactions count as declined. The browsers it concerns send that
  themselves: the GM's, the reactor's player's and the mover's player's. The
  first to arrive wins, and the rest are refused without a word.

While a window is open, turn actions wait (`reaction_pending`). Once everyone
has answered, attacks taken are rolled (using the reaction, not the action),
the window closes, and the move continues along the rest of its path. It may
open another window further on; creatures already asked aren't asked again
for the same move. If the mover can no longer go on (down, or now too slow),
the move stops there (`move.stopped`). Every outcome is an event, so replays
never depend on timing. Shield, Counterspell and Uncanny Dodge will use the
same window.

### Spells and effects

Spells are data (`content/srd51/spells.json`, types in `spells.ts`): a range,
a target (creatures, darts, a sphere around a point, a cone from the caster)
and a list of steps built from a few primitives:

| Step | Does | Used by |
|---|---|---|
| `attack` | a spell attack roll per target (`attack.rolled` with `spellId`) | Fire Bolt |
| `save` | damage rolled once for everyone, then a save per target (half on a success if `half`); optionally an effect that holds whoever fails | Sacred Flame, Burning Hands, Fireball, Hold Person |
| `damage` | damage that always hits, one roll per entry | Magic Missile (one entry per dart) |
| `heal` | dice plus the spellcasting modifier, skipping some creature types | Cure Wounds |
| `apply` | a lasting effect on every target, no save | Bless |
| `sleep` | an HP pool, lowest current HP first | Sleep |

- **Casting** (`cast`: caster, spell, slot, and targets, a point or a
  direction) uses the action (or bonus action) in combat and spends a slot
  for leveled spells. Upcasting adds dice or targets as the data says;
  cantrips grow at caster levels 5, 11 and 17. Outside combat only harmless
  spells can be cast (Cure Wounds, Bless); harmful ones need combat, like
  attacks.
- **Spellcasting** (ability, save DC, attack bonus, caster level, spells,
  slots) comes from a monster's stat block (SRD Acolyte and Mage) or a
  character's sheet. Sheets only get racial cantrips so far (a high elf's,
  cast with Intelligence); spellcasting classes come with levelling. Slots
  spent are live state on the creature's own stream (`slot.used`), so they
  follow a character between scenes and undo gives them back.
- **Areas** are worked out on the 1 ft cells. A creature is caught if any
  cell under its base is inside. A sphere needs a point in range with a clear
  line from the caster; walls and closed doors stop it (low obstacles don't),
  except that Fireball flows around corners. A cone is as wide as it is long
  and leaves out the caster. The client can preview any area with the same
  `spellArea` function.
- **Lasting effects belong to the creature they affect.** Each target holds
  its own copy (`CreatureEffect` in its vitals: a character's on its own
  stream, a monster's on the scene with the monster), naming the caster, the
  conditions it imposes, dice it adds to rolls (Bless), an end-of-turn repeat
  save (Hold Person), whether damage ends it (Sleep) and when it runs out. An
  effect id is `<scene id>/<scene version>` of the command that made it. A
  character keeps its effects when it leaves a scene, and Mage Armor (when it
  comes) lasts between scenes. A condition an effect imposes is removed when
  the effect goes, unless another effect still imposes it or the creature is
  at 0 HP. Events: `effect.gained`, `effect.lost`.
- **Effects by hand.** The GM can put a condition or an effect on any
  creature at any time (`effect.add`: conditions, and optionally a name, a
  time and a note on what it does; a plain condition with nothing else is
  simply added). It is told as a boon or a hindrance as its conditions
  suggest, unless the GM says. The GM or the creature's player can take a
  condition off by hand (`condition.remove`; not one an effect imposes, and
  not unconscious at 0 HP) or end an effect on it (`effect.end` with a
  target); on the character page, `character.condition.remove` and
  `character.effect.end` do the same between scenes.
- **Prone is for combat only.** It is given only to a creature in the
  running fight (a creature dropping to 0 HP elsewhere is unconscious, not
  prone; one lying at 0 HP becomes prone as it joins a fight), and it goes
  when the fight ends or the creature leaves it. In the fight, getting up
  is the Stand up action (half its speed, on its turn); a player cannot
  lift prone by hand there, the GM can.
- **Concentration belongs to the caster** (`Concentration` in its vitals):
  the effect, and references (`{id, sceneId}`; `sceneId` set for monsters)
  to everyone holding it. One at a time; casting another concentration spell
  ends the first. Damage calls for a Con save (DC 10 or half the damage);
  dropping to 0 HP, becoming incapacitated or leaving the scene ends it at
  once. The caster can drop it (`effect.end`). When it ends, every holder
  loses the effect in the same command, on their own streams; when the last
  holder is freed, it ends. Events: `concentration.started`,
  `concentration.changed`, `concentration.ended`.
- **Status, as people see it** (`statusOf`): one list per creature of its
  conditions, effects (a condition an effect imposes is told with the
  effect) and concentration, each with a painted badge
  (`client/public/art/status`), what it does, its caster and the time left
  (rounds in combat, minutes outside). Tokens wear up to three badges on the
  rim and a turning gold ring while concentrating; the sheet has a chip per
  entry that opens to the details, with Remove… for the GM and the
  creature's player and Drop concentration for the caster's player; the
  GM's token menu has Conditions (on and off with a click) and Add effect…;
  the encounter list shows the
  badges; the character sheet shows what a character carries between
  scenes. A player's concentration also sits on the map, bottom left, to
  drop at once. Everyone sees every status of the creatures they can see.
- **Fog of war** (`scene.fog`): a scene the server makes starts with fog on
  (`fog.set` right after `scene.created`). Players see black where their
  party has never looked, a dark wash over what it has seen before, and the
  map as lit where it looks now (bright, or shaded dim and dark by the
  scene's light). The party's sight reveals cells as its tokens move
  (`fog.revealed`), and the explored map is the whole party's; what is seen
  now, and lit, is only what a player's own tokens see (a player with no
  token on the scene, and the GM looking as players, see through the whole
  party). Party tokens always show. How far one sees: in bright light, as far as walls
  allow; in dim, 60 ft; in the dark, nothing but by darkvision; lit
  places show from afar. Reset fog forgets all that was revealed: the party
  sees again only what it sees from where it stands, as on entering. The GM turns fog on or off (the cloud) and sets the light
  (lit, dim, dark: the sun's menu) from icons in the top bar, beside the
  movement ones; the map panel also pauses revealing, covers it all again, or looks as the
  players do. Without
  fog, a dark scene is only shaded: the whole map shows.
- **Labels and signs.** Words on the map, part of the map itself
  (`SceneState.labels`; intents `label.add`, `label.set`, `label.remove`, the
  GM's alone). A label is a place's name in large lettering (small, medium,
  large); a sign is a marker with a short line and, if wanted, more to read
  when clicked. Fog comes first: players see a label once its spot is
  explored and a sign while it is in sight. A hidden one is the GM's note:
  the gateway leaves it out of the scene players are sent, and players get no
  `label.*` events at all (their page reloads the scene). Map files and
  library maps carry them (`labels`), so a downloaded map takes them along and
  a new scene on a library map starts with them; the map page edits them too.
- **Pictures on the map.** Pictures laid on it, part of the map
  (`SceneState.images`, `MapImage`: centre, size and turn in feet and degrees,
  a floor or overhead layer, a name, hidden; intents `image.add`,
  `image.set`, `image.remove`, the GM's alone; drawing order is the list's).
  Art is one of Graywatch's own props (`builtin/props/<name>.svg`, original
  CC0 SVGs listed in `public/art/props/index.json` with a name, category and
  size) or an account's own picture. Each account keeps a library of pictures
  (`gw.account_image`, `a<account>.<n>`, with a name and category; at most 500
  listed, the cap set by `GRAYWATCH_PICTURES_PER_ACCOUNT`), shown on the
  Pictures page and in the picker of the map editor and the GM HUD. An upload
  is kept at 256 KB at most (`GRAYWATCH_PICTURE_STORED_KB`): WebP, lossless if
  that fits, else lossy at falling quality, then smaller, never under 512 px,
  at most 2048 px. An SVG is kept as SVG (512 KB at most), cleaned by an
  allowlist: no scripts, event attributes, outside links or foreign elements,
  at most 5000 elements and 500 `<use>`; it is served with a sandboxing CSP.
  There is no campaign library: placing an own picture on a scene copies it
  into the campaign (`POST /campaigns/:c/assets/from-library`, kind `stamp`);
  a library map's pictures are the owner's own, copied into the campaign when
  a scene opens on it and back when a scene is remembered; props pass as is.
  Reading a map file adds its pictures to the reader's list. Removing a
  picture a map still uses only takes it off the list (a copy back from a
  remembered scene is unlisted too). Each library picture also keeps how it
  is first placed (`place`: size in feet, look, layer, scenery; empty: its
  size from its own shape, scenery by category), set in the Upload dialog
  or from a placed copy's properties ("Also make these its defaults"; a
  campaign copy finds its source by hash,
  `GET /campaigns/:c/assets/:n/library`). `images.clear` and
  `labels.clear` (labels or signs) remove all of a kind in one intent, as
  the HUD's Clear all. The HUD's Map tab has its own tabs: Pictures (one
  grid, the GM's own marked first), Labels, Signs, Places and On map; one
  properties dialog serves uploads and placed pictures (double-click, Enter,
  the picked one's ⚙ or right-click), sending one `image.set`. Floor
  pictures sit under the fog and the creatures; overhead ones over the
  creatures, see-through above a shown one, with the fog drawn again over them
  for players. Players are sent no hidden picture and no `image.*` events.
  A picture is loose or scenery (`scenery`, set at placement from its
  category: nature, structures, dungeon and effects are scenery). The GM
  drags a loose one at any time and a box gathers it with tokens; a group
  dropped moves its pictures in its `moves` intent. A click on a loose picture picks it out alone. Scenery is handled
  only from the HUD's Map tab or the map editor. A picture's `look` is
  `token` for a round piece drawn like a creature's token (a crate, a
  statue): the engine keeps it square, 2.5 ft or 5 to 30 in 5-ft steps
  (`TOKEN_SIDES`, `tokenAt` in pieces.ts), a quarter-square one in a quarter
  square's centre, others centred on the squares as a creature of that size
  stands, never turned and on the floor; it is drawn over the grid, under
  the fog, and picked before floor pictures; its name shows under it at 5 ft
  and up, or while picked. A picture can carry a `light` (bright and dim
  feet, lit) and a `sign` (`more`, read on a click; the name is its line).
  Lit pieces join the board's lights for sight (`pieceLights`, at the
  nearest open square under the piece); `image.lit` lets anyone douse or
  light a piece they can see. The older placed lights (`objects`) and sign
  labels still replay, but `pieces.adopt` (sent once by the GM's client when
  a scene has any, and by the server after a new scene's map steps) turns
  them into lantern and signpost pieces with ordinary events; map files and
  the map editor convert them on reading. Blocking and areas come next.
  Downloads carry the pictures inside the file; reading one uploads them to
  the reader's own pictures first.
  A new picture goes on top, but new floor scenery (a floor, a path, ice)
  goes in under every loose floor picture and over the scenery before it
  (`newImageAt`; the `image.added` event's `at`), so crates and tables stay
  on top of what is laid later; To the front and To the back still move it.
  A picture never stretches: a corner sizes it keeping its shape, and it has
  no side grips. One that repeats (`tile`: whole feet, 1 to 10, `TILE_FT`;
  never a token) is drawn as one SVG pattern of its art, each tile `tile` ft
  a side, lined up with the map's top left corner, so neighbouring areas
  join; it covers all its box (no `shape`). Its sides and corners change the
  area, not the art: whatever its tile size, the moving edge snaps to whole
  feet (Shift: a tenth), so 1-ft walls and odd-sized rooms need no finer
  tiles. Armed in the picker, it is placed by dragging out an area (every
  foot the drag went over), or a click lays one tile with its corner on the
  foot clicked; either way it is placed once and picked (no longer armed). Graywatch's own repeating
  pictures are floors and roofs in the `ground` category (migration 049)
  and terrain effects in `effects` (burning ground, ice, mud, webs; smoke,
  fog and poison gas (clouds: see below) and magical darkness overhead), most of them see-through
  so the floor shows under them; all 5 ft. The
  library index gives each `tile`, and an upload's Repeats sets it in
  `place`. The 1-ft
  "…, fine" tiles of the first build are out of the index; their files stay
  so that any already placed still draw.
- **Ground that acts (overlays).** A repeating picture can carry an `effect`
  (`AreaEffect`, `areas.ts`): what moving on it costs, a slip DC and thorns
  per 5 ft moved, damage or a condition on coming onto it or starting a turn
  on it, with or without a save. `AREA_PRESETS` gives each of Graywatch's own
  tiles its effect; the client sends it with a newly laid one, so pictures
  laid before are only pictures. Its shape is its box, the round in it
  (`area: circle`) or a cone (its point the middle of the lower side,
  unturned; turned with the picture); a line is a narrow box. `spreads` keeps
  it to the ground it reaches from its middle (a cone, its point), stopping
  at walls and shut doors like a spell; `ragged` draws an uneven edge, for
  looks only. A creature is on it when its middle is (`inArea`).
  - `boardOf` passes those with an effect to the rules as `Board.areas`.
    Overlapping ground does not add up: the worst cost counts, slippery
    ground is one sheet at its highest DC, and areas of one name act once.
    `SceneState.areaStruck` marks who was caught in a turn (out of a fight,
    until the clock moves). Webs hold with an effect that ends by its save, a
    minute at most, or when the creature is off them or they are gone.
  - A hidden one acts but costs no movement: a player's move is never refused
    for something they cannot see. Nor does the path warn of it (`hazardOn`,
    which marks where a path first comes onto harmful ground).
  - Spike Growth, Plant Growth, Sleet Storm and Stinking Cloud lay such a
    picture with a `source` (the spell, its caster and its concentration),
    which only the engine sets. It goes when the spell ends and is never
    saved with the map; removing it ends the spell. `image.keep` marks it to
    stay: when the spell ends it loses its `source` and is like any other.
    Spells cast before this keep their zones (`SpellZone`), and areas that
    move or strike (Moonbeam, Spirit Guardians, Call Lightning) are zones.
  - The tile is the ground; the spell adds only what moves, while it lasts
    (`GroundArt.tsx`). Sleet falls on Sleet Storm's ice until the spell ends;
    the growth spells only spread out and shoot up as they are cast. Kept, it
    is the plain tile. Gas, smoke and fog are not ground: each is a
    drifting cloud in any shape, whoever laid it, and shows no tiles. It
    drifts as two sheets of its own that the graphics card slides, because
    puffs moving in the map's drawing repaint it every frame (over 3,600
    sq ft, and on raised ground in 3D, it lies still). All of it lies under
    the fog.
- **Linked characters.** A caster and the creatures their effect holds can be
  on different scenes (a blessed character walks on). The engine finds the
  characters elsewhere that a scene's effects link to it
  (`linkedCharacterIds`, following links through characters already loaded)
  and the server loads and locks them with the scene's own: scene first,
  then characters by id. The links are read once without locks, then checked
  again under lock; a link that appeared in between is locked too, and a
  deadlock that this can cause is retried. A command can reach any loaded
  character; the events go to that character's stream in the same
  transaction.
- **The clock.** Each scene has a clock in seconds of game time, started from
  the campaign's clock when the scene is made; the campaign's clock is the
  furthest any of its scenes has got to. A combat round adds 6 s
  (`time.advanced`, reason `round`); outside combat the GM lets time pass
  (`time.advance`, free mode only). An effect runs out at `endsAt` on the
  clock: in combat as its caster's turn starts, so a one-minute spell lasts
  ten full rounds (at once at a round's start if the caster has no turn);
  when the GM lets time pass, everything due runs out together.
- **Who rolls** a player character's saves, attacks, initiative, checks and
  spell damage: for each kind the campaign says the server (Engine), a
  prompt (Prompt), or each player's own choice on their account page
  (`rolls`; an old `saveRolls` still reads). A prompted player uses the game
  dice (the server rolls then) or enters the dice they rolled: each die, or
  for damage a part's total, spread evenly over its dice. Entering is always
  open unless the GM switches it off in play (`manualOff`); the old campaign
  switch `manualRolls` is no longer read. A damage prompt has a row for each
  source of the hit (the weapon, Sneak Attack, a smite; `from`), added
  together. A save prompt (`save.prompted`) carries everything needed to
  finish, damage already rolled included, so it can be answered later, in
  another request, by `save.roll`. Turn actions wait while saves are pending
  (`save_pending`). After the reaction timeout anyone may close a prompt and
  the server rolls (`save.expire`). Monsters always save at once. Attack
  riders (a wolf's bite knocking prone), concentration and repeat saves use
  the same prompts.

### GM edits and undo

- `gm.set` takes any of: vitals (`hp`, `tempHp`, `conditions`, `slotsUsed`), token
  (`pos`, `hidden`, `side`), monster stats (`name`, `ac`, `maxHp`, `speedFt`;
  a character's come from its sheet), and turn state (`initiative`,
  `movementUsedFt`, `actionUsed`, `bonusUsed`, `reactionUsed`). Each group is
  one event on the stream that owns it, with before, after and the reason. A
  new initiative re-sorts the order without changing whose turn it is.
  `gm.turn` jumps to a creature's turn.
- `action.undo` takes back the last action (move, stand, action, attack,
  reaction answer, heal, cast, save roll, ending an effect), and can be repeated within the current turn. Each
  undoable action ends with an `action.checkpoint` holding the values it
  changed; undo writes them back (`action.undone` on the scene, `vitals.set`
  with cause `undo` on each character). The dice already rolled stay in the
  log. The undo history clears when a turn starts and when combat starts or
  ends.

### Implemented rules (SRD 5.1)

| Area | What the engine does |
|---|---|
| Dice | `NdS±M`, keep highest/lowest (`4d6kh3`), `d%`, advantage/disadvantage, critical-hit dice doubling |
| Initiative | d20 + Dex; ties by bonus, then a recorded tiebreak roll; joining mid-fight slots in without changing whose turn it is; surprise |
| Turn economy | action, bonus action and reaction flags; movement spent; Extra Attack via `attacksPerAction` |
| Movement | gridless over 1 ft cells (see Geometry); Euclidean cost; difficult terrain and crawling each double the cost (stacking); walls, doors and obstacles block; allies can be passed through but not stopped in; hostiles block; circular bases by size |
| Actions | Dash, Dodge, Disengage; standing up from prone costs half speed. **Help** (`help`, from the sheet's Help button or by right-clicking the target): on an enemy within 5 ft, the next attack roll against it by one of the helper's side (not the helper) has advantage and uses the help; on an ally, its next ability check (not a save) has advantage, shown as an outlined **adv** on its sheet, and any check it rolls uses the help. Help lapses as the helper's next turn starts, and an attack help also when the fight ends. In combat it costs the action; out of combat helping a check is free. A creature has one help out at a time (`scene.helps`; events `help.given`, `help.ended`), and undoing an attack gives a used help back |
| Attacks | reach and range, long-range disadvantage, ranged attack with a hostile adjacent, condition-based advantage/disadvantage, natural 1/20, auto-crit vs paralyzed/unconscious within 5 ft |
| Damage | per-type resistance, immunity, vulnerability; temporary HP first |
| 0 HP | monsters die; characters fall unconscious (and prone, in combat), roll death saves at turn start (natural 1 = two failures, natural 20 = up with 1 HP), take failures from damage (crit = two), stabilise at three successes, die at three failures or from massive damage |
| Saves | on-hit saving throw riders (wolf's bite knocks prone); auto-fail Str/Dex saves when paralyzed etc.; condition immunities |
| Spells | Fire Bolt, Sacred Flame, Magic Missile, Cure Wounds, Bless, Burning Hands, Sleep, Hold Person, Fireball; slots, upcasting, cantrip scaling; concentration; durations; repeat saves; areas with walls |
| Checks | ability checks, saves and skills; tool checks (`kind: 'tool'`, key `<tool>/<ability>`): the GM names the ability, proficiency adds the bonus (doubled with expertise). `toolUse` gives each tool its usual ability and a line on what it is for, shown on the sheet and in the builder |
| Opportunity attacks | provoked when leaving a hostile's reach (not when disengaged, not by surprised or incapacitated creatures, not with the reaction already used); resolved through the reaction window |
| Charmed | a charmed creature cannot attack its charmer, aim a harmful spell at it, or take an opportunity attack against it. The charmer is a charming spell's caster, or the creature the GM names in `effect.add` (`by`, kept as the effect's `gm.by`); a charm with no charmer named stops nothing |
| Sides | each creature is on the party's side (`party`, shown as Friendly), the enemy's (`foe`, Enemy, the default for monsters) or no one's (`neutral`, Neutral); the GM sets a monster's from its row in the Encounter tab (`gm.set` side). Hostile means opposite sides with neither neutral. That decides opportunity attacks, who blocks movement, pack tactics, the ranged penalty for an enemy at hand, and enemy-only zones. A neutral creature can still be attacked; the GM turns it hostile if it fights back. Only the party proper (characters, and creatures a player runs) clears the fog and is always seen by players; a friendly creature the GM runs does neither |
| Hinted, not forced | the player picks the roll mode for checks and saves; the sheet outlines **dis** and says why when a condition calls for it (poisoned or frightened: ability checks; restrained: Dex saves) |

## Character creation

The content declares the choices; the build stores only the answers; the
sheet is always derived.

- Content entries (races, subraces, classes, backgrounds) carry **grants**
  (ability bonuses, proficiencies, resistances, features, items) and
  **choices** (pick N skills, a fighting style, an equipment option). Options
  can carry their own grants and nested choices, e.g. Fighter "a martial weapon
  and a shield" → choose the martial weapon.
- `CharacterBuild` holds the race, subrace, class, background, ability scores
  and a map of answers keyed by choice path (`class/skills`,
  `class/equip-2=weapon-shield/weapon`).
- `deriveSheet(build)` is pure and returns `{ sheet, pending, errors,
  complete }`. The client's wizard simply asks for whatever is `pending`;
  `errors` explain conflicts ("Perception comes from both race and class;
  choose a different one"). Level-up and homebrew reuse the same machinery.
- Ability scores: standard array, point buy (27 points, 8–15) or rolled. Rolled
  scores are rolled once by the server (`abilities.rolled` event) and the
  build must assign exactly those values; a retried roll request returns the
  original roll.
- **Racial bonuses where you like** (a house rule, not the SRD's; on by
  default for new characters, `build.racialBonuses: 'choose'`): the race's
  and subrace's +2 and +1s, fixed or chosen (the half-elf's), become choices
  over all six abilities, each on a different one. A human's +1 to every
  ability leaves nothing to choose. `'standard'` keeps the race's own; builds
  made before the rule read as standard, so finished characters re-derive
  unchanged. Ability choices carry an `amount` (what each pick adds).
- A proficiency picked in a choice that the character also has from
  elsewhere is an error naming that option ("you already have Elvish from
  your race: pick a different language"); the editor strikes the pick
  through and asks to change it.
- Custom background (fills the SRD's one-background gap): two skills, two
  tools or languages in any mix, a player-written name and feature. The
  builder no longer offers it (a background of one's own goes in the
  backstory, and the SRD's only one, Acolyte, is picked for you); characters
  made with it still work.
- **The builder** asks for the name first. It does not ask about starting
  equipment: each equipment choice takes its first option (nested ones too).
  Gear is changed later from the sheet's inventory. The live sheet beside it
  scrolls with the page.
- Lifecycle: `create → saveDraft* → finalize → attach → approve → detach`.
  Drafts are edited freely and stored with a derived `preview`; finalizing
  freezes the sheet into an event and starts the character's live state (HP,
  conditions, death saves, hit dice) and its class levels.
- Campaign membership: a player brings as many characters as they like, each
  in one campaign at a time. Detaching (the owner leaving, or the GM
  removing it) takes the character's token off its map first, as step 0 of
  the same intent (`token.remove` with the GM's authority), then detaches it.
  The GM removes a player (`campaign.removeMember`): each of their
  characters leaves its map and the campaign, then they leave; the
  characters are kept.
- Class levels: `levels` records each level taken (which class, and the HP
  it gave), so multiclassing and level-up slot in without reshaping the data.
  1st level is maximum HP; later levels follow the campaign's `hpPerLevel`
  (rolled once by the server, fixed average, or entered by the player and
  checked against the hit die). Players manage levels themselves, up and down;
  a GM can still grant levels as a nudge, but a level-up does not wait for one.
- **Level-up** (`character.levelUp`): the next level's choices (keyed
  `class@<level>/<choice>`, e.g. `class@3/archetype`, `class@4/asi`) and how
  to get its hit points: the fixed average, a server roll of the hit die, or
  a number the player rolled. The engine derives the sheet at the new level,
  refuses it while anything is open, and freezes it into `character.levelled`;
  current HP rises by the gain. A later level's feature replaces an earlier
  one with the same id (Rage 3/day at 3rd, Sneak Attack 2d6 at 3rd). Extra
  Attack sets the creature's attacks per action. A character levels freely,
  in a campaign or not. **Level-down** (`character.levelDown`, owner only)
  takes back the last level: its choices (`class@<level>/…`), hit points and
  hit die go, current hit points stay within the new maximum. Multiclassing is not
  supported yet. `deriveSheet` also lists every choice point, made or not,
  for the editor.
- **After finishing**, `character.edit` changes the description (name,
  alignment, appearance, backstory) and what is worn; the race, class, scores
  and earlier choices stay as they were.
- **Campaign rules are advisory.** A character that does not fit them (an
  ability method the campaign does not use, a different starting level) may
  still ask to join; `character.attached` carries the warnings, and the GM
  sees them beside Approve.
- **Joining:** the GM turns on an invite link (`/invite/<code>`; a new link
  stops the old one, and invites can be turned off). Opening it signs the
  account in as a player (a member keeps their role); then the player brings
  a finished character, which waits for the GM's approval.
- **The editor** is one page: Race, Class, Ability scores (point buy only in
  the client for now), Background, Choices and Details down the left, the
  live sheet on the right, every section marked done or open from the
  engine's own result. Ability score choices (a half-elf's two +1s) are
  columns of the point buy table, beside the scores they change. Drafts save as you go; Finish opens when nothing is
  left. Options the character already has from elsewhere are greyed. A
  finished character's page offers level-up (with a preview of the new
  sheet), description and armor edits, and joining or leaving a campaign.

Content so far: all nine SRD races and their subraces; all twelve SRD
classes at levels 1 to 12, each with its SRD subclass (Berserker Path,
College of Lore, Life Domain, Circle of the Land, Champion, Way of the Open
Hand, Oath of Devotion, Hunter, Thief, Draconic Bloodline, The Fiend, School
of Evocation), with spells to 6th level; the Grappler feat; Acolyte; SRD
armor, weapons, packs, musical instruments, adventuring gear and magic items.
The cap is level 12.

Beside the SRD subclass, each class has two or three of Graywatch's own
(`content/original/subclasses.json`, 32 in all) and 20 spells of its own
(`content/original/spells.json`), listed for people in
`docs/original-content.md`. High fantasy only. They are made by
`engine/scripts/gen-original.py`, which also writes that list, so edit the
script and rerun it. A subclass is merged into its class
(`withSubclasses`): one more option on the subclass choice (`source:
'original'`, with a one-line `summary` the picker shows), and `bySubclass`
entries on later levels. The original spells are on no class list: a
subclass grants them (`spells`: always ready; `spellList`: a warlock patron's
or other known caster's extra options), and every one plays on the map.
Each classic race (dwarf, elf, halfling, gnome) has two more subraces of
ours (`content/original/subraces.json`, close to the familiar fantasy
tropes under our own names), and each race the SRD gives no subrace
(dragonborn, half-elf, half-orc, tiefling) three lineages, more inventive.
Those are optional (`subraceOptional`): the race as written stays a choice,
so a character made before them is unchanged. A lineage may take the place
of some of its race's traits (`replaces`: features, resistances, choices):
a Stormhorn tiefling resists lightning instead of fire. Lineages bring
cantrips (`grants.cantrips`) cast with their own ability
(`grants.castingAbility`) when the class casts nothing. Humans are as the
SRD has them. The race picker shows a few lines about each race
(`intros.json`, `races`). Subclass skills are a small choice, not a grant, so one already held never
blocks a level-up.

The character editor fills the window: a breadcrumb of tabs (race, class,
abilities, background, choices, name and story, finish; for a finished
character: level, story, campaign, levels taken), the tab and the live sheet
each scrolling on their own, and Back and Next under the tab. Choices are
split into sub-tabs by where they come from, spells apart. Race, class,
background and subclass are picked from game-like tiles (`TileGrid`). Below
900px wide the editor stacks and scrolls as a page. The class picker explains what it offers. Pointing at a class shows a few
lines about it (`content/original/intros.json`, our own words, with a
tagline and its key abilities), its proficiencies and casting, and a table of
levels from `progression(cls)`: features, the choices that matter (a style,
a subclass, an improvement, expertise; not gear or the spells every caster
picks), the proficiency bonus and the highest spell slot. The subclass
choice does the same with `progression(cls, subclassId)`: the subclass's own
features and always-ready spells, level by level. Every subclass, the SRD's
too, has a one-line summary. Each class and subclass has an emblem
(`client/src/character/Emblem.tsx`): a roundel drawn in SVG, its colours and
motif picked per subclass. They are drawn as code, so they need no image
files and stay sharp at any size.

Content is filed by source (`engine/src/sources.ts`). Every weapon, armor
and item definition carries `source`, which is also the first part of its id:
`srd51` for the SRD 5.1 (CC-BY-4.0, with its attribution notice) and
`original` for what this project makes itself. Each source keeps its files in
its own folder under `content/` (`srd51/`, `original/`). Content gathered
from anywhere else gets a folder and an entry in `SOURCES` of its own, with
its licence and notice; `fromSource` refuses a definition filed under the
wrong source. Items also have a rarity to filter by (`itemRarity`: the magic
item's rarity, or `none`). The item search filters by source and rarity.

- **Subclasses**: the choice that picks one is marked `subclass`; a later
  level's `bySubclass` grants and choices follow the pick (the Champion's
  Remarkable Athlete at 7th, a second fighting style at 10th). The sheet
  records the subclass's name.
- **Generic feature effects** (`FeatureData` in `character.ts`), so new
  content automates without code: `acFormula` (armor class without armor:
  base + abilities; the best one counts), `acBonus` (always, in armor, or
  without), `weapon` riders on attacks (only melee or ranged; only weapons
  with a property, `unarmed`, `simple` or `martial`; `toHit`, `damage` as a
  number or an ability modifier, an `extra` die of its own damage type,
  `critOn`, `reachFt`), and `initiative` (a number or an ability modifier).
  A later feature with the same id replaces an earlier one, so a rider that
  grows is restated (Thunderhead 1d4, 1d6, 1d8). `critOn` reaches the map as
  `Attack.critOn`: the Champion's Improved Critical now uses it too.
- **Ability score improvement or a feat**: a level's `asi` choice is laid
  out by the engine as two options, the improvement (two picks, +2 to one
  or +1 to two) or any feat in `feats.json`; a feat's prerequisite (Grappler:
  Strength 13) is checked against the finished scores. Picks made before
  feats existed (two ability ids) still read as the improvement. Feat
  features carry `data.feat` and show under Feats on the sheet.
  Graywatch adds seven feats of its own (`content/original/feats.json`,
  from `gen-original.py`), each built from `FeatureData` so the engine plays
  it; a feat can ask for a pick of its own (which ability it raises).
- **Ability scores, by column**: the sheet keeps `abilityParts` for each
  score: base, race, levels and feats (stopping at 20), and the build's
  `adjust`, a final -10 to +10 for what play does to a score (a magic belt, a
  curse), which may pass 20. Point buy starts every score at 8; there is no
  other method yet. A finished character's editor shows the same table, its
  adjustments saved through `character.edit`.
- **Backgrounds**: the SRD's Acolyte, then twelve of Graywatch's own
  (`content/original/backgrounds.json`, source `graywatch`), medieval walks of
  life in our own words: skills, a tool or language pick, starting gear, and a
  feature that is a story hook for the GM. The builder shows each as a tile and
  a write-up of the one chosen or pointed at.
- **Changing an improvement at any time**: the choice is marked `asi`, and
  `character.rechoose {path, choices}` replaces the pick at that path and
  every pick under it, for an active character's owner; nothing else in the
  build can change this way. The sheet lists each level's improvement with
  a Change button. Like swapping spells, the GM holds the table to stricter
  rules if they want them.
- **Automated class numbers**: Unarmored Defense (Barbarian, Monk), Draconic
  Resilience (AC 13 + Dex, +1 hit point a level), Martial Arts (Dexterity and
  its die for unarmed strikes and monk weapons), speed from Fast Movement and
  Unarmored Movement, attacks per action (two, three at Fighter 11), fighting
  styles that change numbers (Archery, Defense, Dueling), Jack of All Trades
  (half proficiency on skills and initiative without it).
- **Features the engine plays** (`automated: true`), all through
  `FeatureData`, so content can reuse them:
  - weapon riders: `critDice` (Savage Attacks, Brutal Critical: weapon dice
    added after a critical doubles), `reroll` (Great Weapon Fighting, on a
    two-handed grip), and an `extra` die that can be `oncePerTurn` and need
    `when` advantage-or-an-ally-beside-the-target (Sneak Attack) or a
    wounded target (Colossus Slayer). The attack's event lists the extras
    it earned, and `why` a Sneak Attack was (stealth, advantage, or which
    ally), which the log shows; the turn remembers once-per-turn ones in `usedOnce`;
  - `saveAdvantage` by ability, against a threat (magic, poison, charmed,
    frightened), or unless blinded (Danger Sense, Gnome Cunning, Fey
    Ancestry, Brave, Dwarven Resilience); `lucky` (a natural 1 on an attack
    or save is rolled again); `evasion`; `initiativeAdvantage`;
  - spells: `spellDamage` (a modifier added to one damage roll of a school,
    damage type or named spell, or to each beam: Empowered Evocation,
    Elemental Affinity, Agonizing Blast), `potentCantrip`, `healBonus`
    (2 + slot level: Disciple of Life), `noMagicSleep`;
  - `tempHpOnKill` (Dark One's Blessing), `immune` and `conditionImmune`
    (Purity of Body, Nature's Ward).

  The sheet gathers these into `traits`, which the map creature carries.
  Still listed for the GM: features with their own uses (Rage, Second Wind,
  Breath Weapon, Relentless Endurance), reactions, and ability-check
  features.
- **Uses that grow**: a feature's `uses` can add an ability modifier
  (`plusMod`: Bardic Inspiration, Divine Sense) or a number per level
  (`perLevel`: Lay on Hands, 1 a paladin level); the sheet works out the number. A
  pool over 12 shows as a count with − and + instead of a mark per use.
- Content JSON is kept short-objects-on-one-line;
  `packages/engine/scripts/format-content.py` writes it that way.


## Data model (Postgres)

Everything lives in schema `gw` (`migrations/001_init.sql`), written in the
style of the owner's pg_lens project and formatted with its `pglens format`
(`.pglens.json`: 2-space indent, 80 columns): upper-case keywords, singular
table names, `<table>_id` keys, `created` / `updated` timestamps, `_`-prefixed
function parameters, block comments.

**Keys are composite; there are no GUIDs.** Three roots have an identity key:
`account`, `campaign` and `character`. Everything else is keyed under its
owner and numbered from a counter on the owner's row (`next_scene_id` and so
on), which is locked while a child is made: scene `(campaign_id, scene_id)`,
map `(account_id, map_id)`, map version `(account_id, map_id, version)`.

The engine names things with strings, and the server converts: a character
`'41'`, a scene `'<campaign_id>.<scene_id>'`, a map version
`'<account_id>.<map_id>.<version>'`, an account by its id. Monster ids start
with a letter, so they can never collide with a character's.

| Table | Role |
|---|---|
| `account`, `session` | who signs in; a session is one signed-in client, numbering its intents |
| `campaign`, `campaign_member` | who plays where; role is `gm` or `player`; house rules in `settings`; the campaign `clock` |
| `content` | rules content as JSONB, keyed by name (`srd51:monster:goblin`), with `source` and `license`; homebrew later |
| `campaign_asset` | the campaign's pictures, `kind` `token` or `map`, deleted with the campaign |
| `campaign_monster_art` | the GM's own picture for a library monster in this campaign (`source_ref` → `art`) |
| `map`, `scene_setup` | the GM's library, under the account: maps (`terrain`, one code per 1 ft cell) and prepared scenes (monster placements and start points, in feet) |
| `map_version` | immutable copies of a map's terrain, one per opened scene |
| `adventure` | a campaign's ordered adventures |
| `scene` | a stream: `state` snapshot plus `last_seq` (no snapshot while `new`); mode, round, lock and clock copied out; the adventure, map version and setup it came from |
| `scene_token` | scene read model: what stands where, HP for monsters, initiative |
| `character` | a stream owned by an account: `build`, frozen `sheet`, draft `preview`, `state` snapshot, `last_seq`; current scene and `hp` copied out |
| `campaign_character` | attachment read model; a partial unique index allows one active campaign per character |
| `intent` | every submitted intent, accepted or refused, keyed `(account_id, session_id, intent_no, step)` |
| `scene_event`, `character_event` | the append-only logs, `(campaign_id, scene_id, seq)` and `(character_id, seq)`; one sequence, `gw.gpos`, orders both; `v_event` shows them together |

**Intent numbers.** A client opens a session at sign-in (`gw.session_open`)
and numbers its intents 1, 2, 3... Resubmitting a number returns the first
outcome, so a retry after a dropped connection rolls nothing new. A request
the server carries out in several steps (opening a scene: create it, then
place each monster) records each step under the same number (`step` 0, 1,
...), and a retry returns the scene made the first time.

### The write path

Scenes (`submitSceneIntent`) and characters (`submitCharacterIntent`) share one
pipeline. One transaction per intent. Everything that writes is a `gw.`
function (PL/pgSQL or SQL); the TypeScript store locks, asks the engine, and
passes the outcome on. Reads are plain queries.

1. Lock the stream's row (`gw.scene_lock`, `gw.character_lock`). A scene
   intent then locks every character on the scene, one being placed, and
   characters elsewhere linked by an effect, in id order. Locks are always
   taken scene first, then characters, and a character intent locks only its
   character, so nobody acts on stale state (a rare deadlock between linked
   scenes is retried).
2. If the intent number was seen before (`gw.intent_prior`), return the
   original outcome.
3. Look up the actor's role (for characters, also the campaign the intent
   concerns: its rules and the actor's role there, never taken from the
   client) and run the engine with crypto randomness and the clock.
4. Refused: `gw.intent_refuse` records it with its error code. Accepted:
   `gw.intent_commit` records it and appends its events, each numbered on its
   own stream, in the order they happened (so `gpos` follows play), then
   sends `pg_notify('graywatch_events', {stream, streamId, fromSeq, toSeq})`
   once per stream touched. Real-time servers forward events to clients; a
   reconnecting client asks for everything after the last `seq` it saw.
5. `gw.scene_save` and `gw.character_save` store each touched stream's
   snapshot, the columns copied out of it, and the read models (tokens,
   attachments, the campaign clock).

`verifyStream` replays a stream's log and compares it with the snapshot.
`worldAt(campaignId, sceneId, gpos)` replays a scene and every character that stood on it
up to a global position: the table exactly as it was at that moment.

### The gateway

Responses go gzipped when the browser takes it (a big map's scene is mostly
long per-cell strings, which shrink to a few kB); connections stay open two
minutes between requests; each API answer carries a `Server-Timing` header
(time waiting on the database, and in all). A scene's page sends the id of
the map it holds (`?map=<id>`) and the map is left out when it is still the
scene's: a map id names one version for good.

A scene's snapshot keeps its heights (a character per 1 ft cell) deflated
(`{z: base64}`, packScene.ts). Its state is stored as `json`, not `jsonb`: it
is written and read whole and the database never looks inside it, so it is
neither parsed going in nor rebuilt coming out, and it is stored smaller.
What `gw.scene_save` needs from it (version, status, mode, clock, name) comes
beside it in a small head (`sceneHead`).

The fog's revealed cells are bits, in 40 ft blocks of 1600 bits (50 words),
one row per block in `gw.scene_fog` with the scene version that last wrote
it; the snapshot holds none of them. An intent's `fog.revealed` event
carries only the blocks it changed, each whole (deflated, base64), so
applying it twice is harmless; `gw.scene_save` upserts those rows (a reset
deletes them all and bumps `fog.epoch`). A scene's page asks for the blocks
newer than the version it has (`?fogSince=&fogEpoch=`) and keeps the rest.
Older snapshots with fog as a string are moved into blocks at start
(convertOldFog).

One Node process (`packages/server/src/gateway.ts`) serves the HTTP API, the
WebSocket feed and the built client.

- **Sign-in.** A cookie holds a random token; `gw.session` keeps only its
  SHA-256 hash, so a database leak gives no working cookies. For now the
  only way in is the development sign-in (`GRAYWATCH_DEV_SIGNIN=1`: pick an
  account), for local testing only; Google sign-in replaces it.
- **Sessions and intent numbers.** Each browser tab opens its own session
  (`POST /api/sessions`) and numbers its intents 1, 2, 3... A request that
  fails is resent with the same number and gets the first outcome
  (`replayed: true`), so nothing is applied twice. After a reload the tab
  asks for its next number (`GET /api/sessions/:id`).
- **API.** `GET /api/me` (campaigns, scenes, characters), `POST /api/intents`
  (`{sessionId, intentNo, target, intent}`: a scene or a character),
  `GET /api/scenes/:c/:s` (scene, characters, map, role) and
  `GET /api/scenes/:c/:s/events?after=`.
- **Live feed.** `/ws` with the same cookie; `watch` a scene. One connection
  `LISTEN`s on `graywatch_events` and forwards new events to the scene's
  watchers, including events on the streams of characters standing on (or
  linked to) it. The client reloads the scene view after each burst and
  after a reconnect.
- **What players see.** The GM gets everything. Players get the scene
  without hidden tokens, their monsters or their place in combat (a hidden
  creature's turn reads as `turnIndex: -1`), and no event that names a
  hidden token; combat events that list everyone have the hidden ones taken
  out of their lists. Revealing a token does not bring back its earlier
  events. The GM's secret rolls are left out of players' views and events
  until the GM reveals them (`roll.revealed`). Monster HP is still sent
  exact; the client shows players a band (unhurt, hurt, bloodied, down), but
  the data is there (see the open questions).
- **Pings** (`mark` over the WebSocket) go to everyone watching the scene
  and are never stored.
- **Dice and chat** are scene intents like any other: `roll` (free dice, or a
  check whose bonus the server works out from the creature's sheet; `secret`
  for the GM), `roll.reveal` and `chat`. The server rolls; the events
  record every die.

The demo seed (`GRAYWATCH_SEED=1`, only into an empty database) makes a GM,
two players sharing a level-1 character of every class (two fighters), and
three maps with encounters, for local testing. An older demo is topped up on
start with whatever it lacks, the party members included (by name).

## Client layout

Settled with the project owner (2026-12-11); colours come later.

- **Map in the centre**, between two collapsible side panels (left and
  right), filling the space they leave. A slim initiative strip runs across
  the top of the map during combat, for everyone.
- **Left panel: the character sheet you play from.** A condensed sheet, and
  actions are taken by clicking the part of the sheet that offers them: an
  attack or spell, then its target on the map; Dash, Dodge, Disengage; a
  skill or saving throw to roll it. Someone who controls more than one
  creature (a familiar, two characters) switches between them at the top of
  the panel.
- **Right panel: tabs.** 1. log and chat; 2. dice roller (type `2d6+3` or
  click dice; results go to the log). More tabs may follow.
- **The GM** gets tabs in the left panel as well: the encounter tab, any
  player's character sheet, and a monster's stat block, which opens when the
  GM clicks the monster and is played the same way as a sheet. GM rolls in
  the dice roller are secret by default and can be revealed.
- **The encounter tab** opens with a pulldown: **Entire map** (every token
  on the map, hidden ones included; never started or stopped), each of the
  scene's encounters, and *New encounter…*. An encounter shows its name,
  Start (or End combat while it is fought), delete, its roster, and in
  combat the initiative order and who on the map is not fighting. When a
  fight starts, the pulldown moves to its encounter.
- **Scene controls are in the top bar** (GM): undo (the last undoable
  action, named in its tooltip), lock or unlock movement, and the clock,
  whose menu passes 1 minute, 10 minutes or an hour (not in combat, where
  time passes by rounds). Players see the clock and a "movement locked" tag.
- **The map's left click follows a mode**, picked from a small toolbar:
  inspect (the default: click a creature to see it), ping, ruler, drag the
  map, and similar tools. An action chosen on the sheet takes over the
  click until it is done or cancelled (choose a target, a point, a
  destination). Moving works both ways: drag your token, or choose Move
  and click where to go; the path shows before it is committed.
  A move that would provoke an opportunity attack marks the step with
  crossed swords.
- **Right click is where you do something on the map.** On a creature:
  Attack (each weapon, thrown and ranged forms separately), Cast (spells
  that can take that creature), move next to it, inspect, ping. On the
  floor: move here, cast an area spell there (its area shows while you
  point at it), ping. Options that cannot be used now stay in the menu,
  greyed, with the engine's reason; long spell lists scroll and get a
  filter box. Choosing an attack on the sheet lists what is in range,
  nearest first, and rings them on the map. The client finds all of this
  by trying the intent against its own copy of the engine, so the menu
  and the server never disagree. Allies can be attacked.
- **The GM edits monsters in place.** From the sheet tab ("Edit stats") or
  the right-click menu: name, AC, current and max HP, speed, in or out of
  combat, as one `gm.set`. In combat the encounter tab moves creatures up
  and down the order and edits initiative numbers.
- **Players do not see monster AC.** Not in menus, not in the inspect
  card, not in the log's attack lines; no hit chances are shown.
- **Combat effects follow the log.** When an attack or spell arrives live,
  the map flies a projectile from attacker to target (arrow, thrown weapon,
  spell bolt, magic dart) and floats the hit points lost (`−7`, `−7!` on a
  critical, `+N` for healing, "miss"). They come from the same events the
  log shows, so the numbers never disagree, and only from live events:
  loading a scene does not replay its history. Reduced motion skips the
  projectiles and fades the numbers in place.
- **Laptop and desktop first.** Phones and tablets come later.
- **Interruptions are the only windows.** A prompt that stops play (a
  reaction such as an opportunity attack, a saving throw to roll) opens as
  a modal over the map that can be dragged aside. Everything else lives in
  the side panels' tabs.

## Tokens on the map

- **The token library is the code.** It is the SRD monsters, compiled in
  from the engine's content, plus whatever tokens and art are added to
  `client/src/library.ts` and `client/public/art` (openly licensed only).
  Nobody edits its stat blocks from the app.
- **The token library page** (`#/campaign/N/tokens`, GM only) is where the
  GM browses it: search by name or kind, filter by kind, size and
  challenge, sort, and open a monster's stat block. There the GM can give a
  monster a picture for this campaign (one uploaded, or back to the
  built-in one); new tokens of that monster take it. Its "Pictures" tab
  uploads token pictures (several at once, or dropped on the page) and
  lists the map pictures. The scene's "Tokens" tab keeps a compact search
  and filters for placing, and links to the page.
- **Placing is dragging.** The GM drags a token from the tab onto the map
  (a see-through one shows where it lands); "place hidden" makes drops
  hidden. A token is placed with its whole stat block, so later library
  changes never change tokens already on maps.
- **Variations live on the map.** The GM edits a token there (Edit stats,
  picture), then copies it (right click or Ctrl+C) and pastes copies
  (right click on an empty spot, or Ctrl+V at the pointer): same stat
  block, picture, side and hidden state, at full health, numbered. The
  copy is kept for the browser tab; pasted into another campaign it comes
  without its picture, which belongs to the first campaign.
- **Names are numbered by the engine.** A second Goblin on a scene is
  "Goblin #2"; numbers go on from the highest ever used on that scene
  (`nameCounts`), so a number never means two creatures in the log.
- **Heights.** Ground stands at one of three levels, **middle** (the
  default), **high** or **low**, with **ramps** between; one map can have
  all three. The GM paints them foot by foot, like the terrain, with the
  height tool (`scene.height`, a rectangle of 1 ft cells, level `high`,
  `middle`, `low` or `ramp`; `scene.flatten` makes it flat again). The
  tool's brush paints whole 5 ft squares or, switched to 1 ft, single
  feet, for edges off the grid. A scene never painted is flat, all middle;
  on a painted one, unpainted ground is middle. Codes per foot: `0` low,
  `1` ramp, `2` middle, `3` high. Before there were three levels, `2` was
  called high and `1` medium: stored heights keep their codes, so an old
  map plays as middle ground with low ground and ramps, exactly as before.
  Events from then (`scene.heightPainted` without `levels: 3`) name
  heights the old way and are read that way (`heightCode`); map files
  went to version 2 (letters L, M, H, R) and version 1 files (H the
  ground, M a ramp) are still read. Scenes and events from before heights
  went to 1 ft counted in 5 ft squares: events without `ft` are read that
  way, and migration 008 spread stored snapshots to feet
  (`upgradeHeights` does the same in the engine). A token is drawn
  smaller than its base (`drawnFt`: the base less the foot a side that foes
  may crowd into, so 3 ft for a 5-ft base; a tiny one keeps 3/5), so the
  ground round it shows and foes never look to overlap; a click still finds
  it anywhere on its base, and the 3D view's figures keep the base's size.
  Seen from above, height changes it (`tokenScale`): as drawn on the middle
  level and on a flat map, a tenth bigger on high ground and a tenth
  smaller on low, a ramp half a level above its lower end.
  A **ledge** (two different levels side by side, low beside high
  included) can't be crossed, so moves and paths go by a ramp (the
  ground under a creature's centre decides which side it is on).
  A **ramp** joins the lowest and the highest level it touches (so one
  can go straight from low to high); ramp ground that touches only one
  level is ordinary ground. It has a way up: a creature gets on and off
  only at its ends, never across its sides, which draw as ledges
  (`rampAxis`); a diagonal step must work as two straight ones. Ladders
  have no sides. The whole base keeps to this, not just its centre:
  ledges and a ramp's sides are walls for a base, with the same 1 ft of
  slack (its footing may hold no two neighbouring cells a step couldn't
  join), so nobody slides down a ramp's outer edge half over the side, or
  stands half over a drop.
  Ramps are ordinary movement, except a **ladder**: a ramp no more than
  5 ft from top to bottom, along the way from one end to the other,
  however wide (`laddersOf`). Getting onto a ladder costs a flat 10 ft
  extra (`LADDER_PENALTY_FT`), paid each time a step goes from off it to
  on it; moving along it and getting off cost nothing more. On a ladder a
  creature is at either height, so it may end its turn there.
  **Height in a fight** (house rules, `standing`): a creature counts as
  standing on its level; on a ramp or a ladder, on the lower level it
  joins. A ranged weapon attack (thrown weapons too, not spell attacks)
  gains +2 to hit for each level the attacker stands above its target
  (`highGround`, shown in the log as "from above"); shooting up costs
  nothing. No melee attack goes between levels unless the attacker or
  the target is on a ramp or a ladder (`meleeAcross`), so nobody is
  provoked across a ledge either.
  Heights show by contour, not colour: a ledge is a hard line with
  hachures falling to the lower side, a ramp's end is dashed, a ladder is
  drawn as rungs; in the terrain and overlay views and while painting.
  They follow the terrain colours' opacity (Overlay's slider; a map's
  picture often draws them already), but show in full while the GM paints
  heights. The built-in maps put most of their ground at middle.
- **Shapes** (`shape.add`, `shape.move`, `shape.remove`): boxes and
  circles anyone at the table draws on the map, for the eye only. The
  shape tool draws one, then goes back to selecting with the new shape
  picked. While selecting, a click on bare map picks the shape there
  (shapes are the last thing a click finds: a token or an object comes
  first); the picked one drags to move and Del deletes it, for whoever
  drew it or the GM.
- **Hidden means hidden.** Players get no sight of a hidden token, its
  stats, its place in initiative or any event naming it, whatever stands
  in line of sight (there is no line of sight yet).
- **Pictures.** A token's `art` is `builtin/<file>` (shipped art) or
  `c<n>` (one of the campaign's pictures). Shipped art may be SVG, drawn as
  vector (the goblin is). Uploads from the map (PNG, JPEG, WebP, GIF or
  SVG; an SVG is drawn first, so none is ever served as is) are
  re-encoded by the server as a 256 px WebP and stored once per campaign
  (by hash), in Postgres for now behind `server/src/assets.ts`, and go with
  the campaign. The GM sets a picture on one token or on all made from the
  same stat block (`token.art`, `alike`).
- **A character's picture is the character's own** (`portrait`: `p<n>`, one
  of the character's pictures, or `builtin/<file>`). It is stored with the
  character, not the campaign (`gw.character_asset`, same 256 px WebP), so
  it goes with it from campaign to campaign; its owner and everyone in its
  campaign see it, and its owner or the campaign's GM set it
  (`character.portrait`). It shows on the sheet, the edit page and as the
  character's token on every map: there is no separate map copy, so
  changing a character token's picture on the map (GM, or the player on
  their own token) changes the character's, and `token.art` refuses
  character tokens. Without a picture a token is a
  coloured disc. Every token's whole name ("Goblin #2") is written small
  above it, outlined so it reads on any map, and drawn over all tokens so
  a neighbour never hides it.
- **Right click (GM):** hide or reveal, add, change or remove the
  picture, picture for all like it, copy, remove from map; on an empty
  spot, paste. Delete removes the selected token after asking.

## The character sheet page

- **`#/character/N/sheet`**, opened from the character's page ("Open
  character sheet") and, for a player, from their sheet on the map ("Full
  sheet", in a new tab). For the character's owner; a draft has no sheet.
- **Fitted to the screen**: a one-row banner (name, lineage, class, background,
  alignment; the page links stacked beside the name; a strip of parchment
  stat tiles for hit points, AC, initiative, speed, darkvision, passive
  Perception, inspiration; a Rest button to the left;
  the proficiency bonus is listed under
  Proficiencies, hit dice are spent from Short rest) over six parchment panels:
  abilities, skills and proficiencies; actions (attacks, the standard
  actions, bonus actions, reactions, features with uses); spells (ability,
  save DC, attack bonus, slots, spells by level); features and feats;
  inventory (worn armour marked, weapon and armour details); miscellaneous:
  effects first (removable by hand), then the story, then the player's own
  notes, written in a dialog (`character.notes`, the owner only).
- **The left panel has three subpanels**: ability scores, skills,
  proficiencies. Scores and proficiencies take the height they need and
  only Skills scrolls. Ability badges are one fixed size and wrap to fit
  (three to a row in the full layout).
- **Below about 1150 × 640 px** the page scrolls instead: the left panel
  goes full width with its subpanels side by side (skills in two columns),
  and the other panels stack two by two at their full height.
- **Tags say where a thing is played**: "on the map" (the engine runs it)
  or "with the GM" (settled at the table). The standard actions' texts are
  Graywatch's own short summaries.
- It reads the sheet frozen at finalize or level-up and the live hit
  points, hit dice and slots. The one thing it changes is hit points (below);
  other edits stay on the character's page.
- **Hit points by hand**: the hit point tile, and the HP box on the
  map's sidebar, open one window: take damage, heal, set temporary hit
  points, set a bonus to the maximum (Aid), or set current hit points. It is
  the intent `character.hp {op, amount}` on the character's own stream, for
  the owner or the campaign's GM, so it works on or off a scene and the
  table sees it at once. Damage goes through temporary hit points first and
  falls, fails death saves or kills by massive damage as in play; healing
  from 0 wakes the character. The engine still keeps hit points through
  play; this is the override. The bonus is live state (`maxHpBonus`), added
  to the sheet's maximum wherever the character stands.
- **Resources by hand**: spell slots, every feature with limited uses
  (Second Wind, Action Surge, Rage, Ki) are rows of marks,
  filled while left. Clicking a filled mark spends down to it, a hollow one
  gives back up to it, on the sheet and on the map's sidebar alike, whether
  the engine plays the feature or the GM does. The intent is
  `character.resource {resource: 'slot:N' | 'feature:<id>' | 'hit-dice',
  used}`, for the owner or the GM; spent uses are live state
  (`usesSpent`). Hit dice are not ticked on the sheet; resting manages them.
- **Inspiration**: the banner's star tile toggles it
  (`character.inspiration {on}`, owner or GM; live state `inspiration`), lit
  while the character has it.
- **Rests** (`character.rest {kind, hitDice?}`): one Rest button opens a
  window with Short rest and Long rest tabs and an apply button (no browser
  alerts). A short rest can spend hit dice. The server rolls each (die + Constitution modifier,
  never below 0, up to the maximum), and the log shows the rolls. Short-rest
  features come back. A long rest gives back hit points, slots, every
  feature and half the hit dice, and needs at least 1 hit point.
- **Inventory**: each item can be equipped or unequipped (armor worn, the
  shield carried, a weapon at hand) and removed (one at a time, or all).
  **Add…** opens a search of the items built in: the SRD's weapons, armor,
  adventuring gear, packs and magic items. The intent is `character.inventory {op: 'add'
  | 'remove' | 'equip', item, qty?, on?}`, for the owner or the campaign's
  GM (handing out loot). The first change turns the starting equipment into
  `build.inventory`, kept from then on. Only weapons at hand give attacks
  (`build.equipped.weapons`; while it is unset, every weapon does).
  Unequipping armor or the shield changes AC and speed as the sheet works
  them out. Removing the last of an item also unequips it.
- **Magic items**: the SRD's magic items (content/srd51/magic-items.json,
  ids `srd51:magic:…`) are items like any other, with `magic {type, rarity,
  attunement?, summary}`; the summary is a line in Graywatch's own words.
  The dialog has a Magic tab. On the sheet they show their rarity, type,
  attunement and summary, tagged "with the GM": nothing about their magic
  is worked out yet (a ring of protection does not change AC), and
  attunement is not tracked.
- **One-of-a-kind items** (`character.inventory {op: 'adjust', item, mod}`,
  owner or GM): the gear on an inventory row takes one weapon, armor or
  shield off its stack into an entry of its own, `base#n`, with `mod
  {name?, hit?, dmg?, ac?, brands?}` (bonuses -5 to +5). `withGear` makes a
  weapon or armor definition of it from the plain item, so readying, wearing
  and attacks work as for any other. Brands (weapons): Bane (dice of a damage
  type against up to four creature types: ConditionalDamage `vs`), Elemental
  (an element's dice on every hit), Holy Avenger (2d10 radiant against
  fiends and undead; while in hand, `traits.holyAura`: its side within 10 ft,
  30 for a 17th-level paladin, saves against magic with advantage), Vicious
  (7 more on a natural 20: `natural20`), Life-stealing (3d6 necrotic on a
  natural 20, not on constructs or undead: `not`; as many temporary hit
  points: `lifeSteal`), Wounding (a hit, once a turn, adds a wound: one
  'Wounded' effect with `mods.wounds` n; at the holder's turn start n d4
  necrotic, `wounds.bled`, then a DC 15 Con save ends them), Swift (a copy of
  its attack as a bonus action, `-swift`), Defending (`traits.defending`:
  `defend.shift` moves 1 to the bonus of it to AC until the next turn, the
  weapon's attacks lose as much). Armor: Adamantine (`traits.adamantine`:
  crits on the wearer are hits), Mithral (no Strength need, no stealth
  disadvantage), Resistance (one damage type). Shield: Arrow-catching
  (`traits.arrowCatching`, in use: +2 AC against ranged attacks). Brands are
  checked per kind (`BRANDS_FOR`); only Bane may come twice. Returning is
  not a brand: thrown weapons are never used up. A mod made plain puts the
  item back on its stack. The SRD magic items these make (+1 to +3 weapons,
  armor and shields, Holy Avenger, Dragon Slayer, vicious weapon, sword of
  life stealing, sword of wounding, scimitar of speed, defender, adamantine,
  mithral and resistance armor, arrow-catching shield) are no longer in the
  catalogue.
- **Spells**: every spell the character has is listed, tagged "on the map"
  (the engine plays it) or "with the GM" (cast at the table: its slot is
  ticked by hand; the map refuses to cast it). Domain spells are marked ✦.
  "Prepare spells…" picks today's prepared spells (`character.prepare
  {spells}`, owner only): a cleric, druid or paladin from the whole class
  list, a wizard from the spellbook, up to the highest slot level, at most
  ability modifier + level (+ half level for a paladin); always-prepared
  spells do not count. A class that knows its spells (bard, ranger,
  sorcerer, warlock) shows how many it knows instead, and prepares nothing.

## Spellcasting classes

- `ClassDef.spellcasting {ability, list, slots, prepares: 'list' |
  'spellbook' | 'known', halfLevel?, pact?}`: the slot table by class level,
  and where spells come from.
  - Prepare from the class list: Cleric, Druid, and Paladin (`halfLevel`:
    Charisma + half its level).
  - Prepare from a spellbook: Wizard.
  - Know a set number, learned as `spell` choices each level, and cast any
    of them: Bard, Ranger, Sorcerer, Warlock. The owner may change their known
    spells at any time (`character.chooseSpells`, each choice given in full),
    to any spells of that choice's list their slots reach now; the rules'
    "one on levelling up" is left to the GM.
  - Full casters (bard, cleric, druid, sorcerer, wizard), half casters
    (paladin and ranger: no spells at 1st level, slots from 2nd), and Pact
    Magic (warlock, `pact`: every slot one level, back on a short rest).
- Choices: `cantrip` and `spell`, drawing from `spells:<class>:<min>-<max>`,
  or `spells:any:...` for spells from any class (Magical Secrets, the Pact
  of the Tome's cantrips). A spell picked twice is an error. A warlock
  patron's `Grants.spellList` adds spells to what the warlock can learn
  (The Fiend's expanded list). A `beyondSlots` choice keeps its spell above
  the character's slot level (Mystic Arcanum, cast with its once-a-day use).
- Casting on the map uses the spell's own level unless the caster says
  otherwise; a caster with no slots of that level (a warlock) uses its
  lowest higher one (`defaultSlot`).
- `Grants.spells` are always prepared (domain spells, by subclass and
  level). `build.prepared` holds today's picks; the sheet drops any the
  class no longer allows. `sheet.casting` tells the client what can be
  prepared and how many.
- The spell list holds every SRD spell to 6th level on any class's list
  (268), each tagged with the class lists it is on. 35 have targets and
  steps the engine plays (Eldritch Blast plays one beam a cast); the rest carry casting time,
  range and duration in words and are settled with the GM. Summaries are in
  Graywatch's own words.

## The map page (editing a library map)

Edits are a draft in the page until saved. Undo and redo (buttons, Ctrl+Z,
Ctrl+Shift+Z or Ctrl+Y) step through the draft, up to 100 steps: one per
gesture (a whole brush drag, a wall, a room, a fill, a door, a height box, a
light, a label or sign, a picture's change, the light level, flattening, a revert). The name and sharing are not
steps and undo leaves them alone; saving keeps the history.

## Deleting a map from a campaign

The GM deletes a campaign's map from the campaign page (Maps, pick the map,
**Delete map…**, then confirm). The gateway takes it as intent
`scene.delete` with target `{ campaignId, sceneId, deleteScene: true }`.
A fight on it ends first, and each character token is taken off with
`token.remove`, so the characters stay in the campaign with no map. Then
`gw.scene_delete` (migration 021) removes the scene, its tokens and its
events, and clears the campaign's current map if it was this one. Players
who were on it are on no map until the GM shows them another. The library
map it came from is untouched.

## Map views

- **Each viewer picks how the map looks** (kept in their browser):
  **Picture** (the map's picture only), **Terrain** (each kind of terrain
  by colour, with a legend saying what is passable, difficult or
  impassable), or **Overlay** (the picture with the terrain colours over
  it, opacity on a slider, 25% at first; the legend stays solid). Each
  kind has its own hue and only walls are grey; floor is off-white. Doors
  share one wood colour, with an icon over each saying whether it is shut
  or open; shut, a door is a wall. The GM opens or shuts one by clicking
  its icon (`scene.door`, event `scene.doorSet`). A door is the door cells
  that touch side by side, named by its first cell (`doorsOf`); the scene
  keeps the doors the GM changed (`SceneState.doors`) and `boardOf` lays
  them over the map's own terrain, so movement, sight and spells follow.
  In Picture a "Show doors" box hides the door icons, for a picture
  that draws its own doors (kept like the view; Terrain and Overlay
  always show them, and a hidden icon can't be clicked).
  A door with anyone standing in it can't be shut. Locks, forcing a door
  and the like stay with the GM. The 5 ft
  grid shows in all three. With no choice made, a map with a picture opens
  in Overlay and one without in Terrain. The panel folds to one small
  button; that is kept too.
- **The demo campaign** has three maps with pictures (`src/demoMaps.ts`,
  `src/village.ts`), each with an encounter of every monster on it and all
  the players ("Crypt ambush", "The restless dead", "Bandits at the ford").
  The third, Millbrook village, is 200 ft square: cottages, a chapel, a
  smithy, an inn and a mill around a cobbled square, and a brook in a gully
  across the south, forded by two ramps, with a ladder up from the mill. With `GRAYWATCH_SEED=1` a demo
  seeded earlier is topped up on start (missing maps added, missing demo
  pictures set, the encounter added to a demo map that never had one),
  nothing else changed.
- **Maps are managed on the campaign page** (GM): *Add a map* takes a
  picture, a name and its size in squares (from the picture's shape, 20
  squares on the long side, at most 80), uploads the picture and opens the
  map as open floor (`POST /intents` with target `{campaignId, newScene}`
  and `scene.open`). Each map's picture can be changed or removed there.
  The map screen has no picture controls; the GM's header has a **map
  switcher** listing the campaign's maps (the players' one marked), with a
  last entry that goes to the campaign page to add or manage maps.
- **Players are on one map: the campaign's current map**
  (`gw.campaign.current_scene_id`; with none picked, the first map). The
  GM picks it with **Move players here**, on the campaign page or in the
  map screen's header (`POST /campaigns/:id/current {sceneId}`, through
  `gw.campaign_current_set`). Players see no maps list and no switcher:
  the campaign page and the home page offer **Enter the campaign**, and the
  map screen shows the map's name. The server holds to it: players' campaign
  and home views list only the current map, and reading, watching or
  sending intents to any other map is refused (`forbidden`). When the GM
  moves the players, the function's NOTIFY reaches every open page of the
  campaign (`{op: 'current'}`); players' pages follow, and their watch of
  the old map ends. Moving the players does not move their tokens: the GM
  places the characters on the new map.
- **The map's picture belongs to the scene** (`scene.background`, GM
  only): a campaign picture (`c<n>`, uploaded at its own shape and shrunk
  only past 4096 px) or shipped art, stretched over the map's extent.
- Height levels and ramps join the legend when the terrain model has them;
  today it has one level.

## Look and menu

Every page shares one look: parchment panels on dark leather, gilt rules, crimson headings in serif small caps. The palette lives in `:root` in styles.css (`--ink`, `--crimson`, `--gilt`, `--parch`, `--leather`, `--parchment`), so pages restyle by using the variables rather than their own colours.

Every page except the map screen sits in one shell under a single menu bar (`nav.tsx`): the Graywatch mark (home), then a breadcrumb trail (Home › campaign or character › character sheet), then who is signed in and Sign out. Pages no longer carry their own "Home" links. The map screen keeps its own top bar for the table controls, but it opens with the same mark and the trail Graywatch › campaign › map switcher.

## Lore and built-in campaigns

Lore is a campaign's handouts and background: Markdown text (a small subset: headings, paragraphs, italic and bold, `>` set-apart letters, lists, scene breaks) or a picture. It lives in `gw.lore` (migration 020), one row per piece, numbered per campaign; a picture is a campaign asset of kind `lore`, never listed among tokens and maps.

- **Who sees what.** The GM sees all of it. A piece marked GM only is never shown. Anything else is hidden until the GM reveals it, to everyone (`revealed_all`) or to chosen players (`gw.lore_reveal`); hiding takes it back. `lore_list` and `lore_read` decide per account, so a player's list holds only what was shown to them.
- **Live.** A reveal sends `pg_notify(op 'lore')`; the gateway tells every watcher of the campaign to reload its list, and those it was shown to (`shown`) open it at once. Revealing to everyone also logs "GM reveals: title" through the engine's `lore.share` intent, which changes no state.
- **Where.** The campaign page has People and Characters on the left and, on the right, tabs: the GM's **Maps** (the list, and the picked map large) and **Lore**; a player's **Play** and **Lore**. It opens on the first tab. The Lore tab lists one piece a line (Handouts, GM guides) with the picked piece shown beside the list; players see what they were shown, unopened pieces marked *new*. There the GM uploads, renames, replaces and deletes; the map screen's Lore tab, beside the log, reveals and re-shows. Players get a dot on the tab for unread lore. Text opens as a book (two pages side by side on a wide screen, one on a phone; arrow keys turn pages, Escape closes); a picture opens full screen.
- **Built-in campaigns.** `content/campaigns/<n>-<id>/` holds `campaign.json` (title, levels, summary, the scenes to open with their library maps, and picture titles) and lore in `players/` (handouts) and `gm/` (GM only). "Add a built-in campaign…" installs the lore, keyed by `package_ref` so adding it again brings the text up to date without losing reveals, then opens each scene not already open, with its fights prepared: each monster a hidden token, each fight an encounter sized for three characters, and the extra monsters for bigger parties placed hidden outside the roster (`from` in campaign.json). The people met on each map (`npcs`) are placed shown, on the neutral side. Adding it again also sets up a map the campaign already has, of the same library map, that has no encounters or monsters yet (campaigns made before packages carried fights). A new campaign can start the same way ("Start from" on the home page). `src/packageCheck.ts` (and its test) keeps every packaged monster and NPC on open floor. The three campaigns (The Tithe Cart, The Unlit Lanterns, The Gray Watch) take a party from level 1 to 7; `content/campaigns/PLAN.md` is their writers' bible. The region map is drawn by `content/campaigns/art/region_map.py` and rendered to WebP, so the server draws no text.
- **Their creatures.** Lesser and Greater Hollow and the Collared Wyrm are Graywatch's own (`content/original`); the Green Hag is SRD 5.1.

## Client/server split

The client may compute anything for display: pathfinding (`findPath`),
movement cost, reach, ranges, area templates, hit chance and advantage reasons
(`attackContext`), all on the same `Board` view the server uses, so previews
match outcomes. The server re-validates every intent and is the only place
dice are rolled for real.

## Decisions

Settled with the project owner (2026-12-11):

| Topic | Decision |
|---|---|
| Rules | SRD 5.1 (2014 rules), CC-BY-4.0 |
| Engine authority | the engine resolves everything in normal play; the GM can adjust |
| Characters | owned by the account; one campaign at a time; one state, never copied into scenes |
| Encounters | not a layer: combat is a mode of the scene that bookends battle; the GM prepares rosters on a scene (several, one fought at a time; a monster in at most one; all players by default) and adds or removes creatures before and during the fight |
| Starting combat | GM only |
| Surprise | left to the GM (marked at combat start) |
| Late arrivals | roll initiative and join the order |
| Movement outside combat | free; the GM can lock it so only the GM moves tokens (the lock holds in combat too) |
| Levelling | milestone for now (an XP variant may come later); HP per level is a campaign setting (rolled, average or player-entered); multiclassing allowed (campaign setting, on by default) |
| Reactions | pause and ask with a GM-set timeout, plus optional standing orders |
| What players see | campaign setting; descriptive monster HP ("bloodied") by default |
| GM undo | undo within the current turn, plus GM edits of most values |
| Sign-in | external SSO (OpenID Connect), Google first |
| Hosting | GCP, later |
| Next engine work | spellcasting classes and rests |
| Outside the table | invite links from the GM; one-page character editor with a live sheet, also for edits and level-up; campaign rules advisory (warnings for the GM, not refusals); point buy only in the client for now; level freely outside a campaign, by GM grant inside one |
| Who rolls | per kind of roll, a campaign setting: Engine, Prompt (game dice or the player's own, entered), or each player's choice |
| Area spells | the caster gives a point or a direction; the engine finds who is caught (any part of the base); walls block |
| Spell resources | spell slots only; components are left to the GM |
| Durations | a game clock in seconds per scene, from the campaign's; a round is 6 s; effects end at a clock time, in combat as the caster's turn starts; the GM advances time outside combat |
| Where effects live | on the creature they affect (its own stream); concentration on the caster, ending every holder's copy at once |
| Maps | convert an image to a grid of enterable and non-enterable cells; three ground levels on one map (low, middle, high) joined by ramps and ladders; stacked layers (a bridge over a passage, a balcony over a hall) later; separate floors and elevations are separate maps or map areas, joined by transitions |
| Database keys | composite, no GUIDs: account, campaign and character are roots; everything else is numbered under its owner; client intents numbered per session |
| Write path | every write is a PL/pgSQL or SQL function in schema `gw`; the engine stays in TypeScript |
| Code style | follow pg_lens: SQL formatted by `pglens format`; block comments everywhere; TypeScript with 2 spaces, formatted by Prettier |
| Client layout | map between collapsible left and right panels; left: the condensed character sheet you act from (GM: tabs for the encounter, sheets, stat blocks); right: tabs for log/chat and dice; initiative strip over the map; only interruptions (reactions, saves) open as movable modals; GM rolls secret by default; the map's left click follows a mode (inspect by default, ping, ruler, pan); move by dragging or by clicking; right click for attacks, spells and moves, with greyed options giving the reason; no monster AC or hit chance for players; laptop and desktop first |
| Grid | 1 ft cells under the map; gridless movement; Euclidean distance; circular bases (5 ft box for Medium); walls as thick as the image shows (1 ft minimum); maps up to 1000 × 1000 ft (200 by 200 squares), open to change |

Still open: the content policy (draft, below).

## Copyright

- Rules content comes only from SRD 5.1 under CC-BY-4.0. `SRD_ATTRIBUTION` in
  `engine/src/content.ts` is the notice to show in the app and docs.
- Nothing outside the SRD: no non-SRD subclasses, species, monsters, spells or
  setting names. Graywatch's own subclasses and spells are written fresh, under
  our own names and words; ideas are drawn from the genre at large, and nothing
  is copied from any published subclass. No "Dungeons & Dragons" or "D&D" in the product name or
  branding; "compatible with fifth edition" is the usual phrasing.
- Monster traits the engine doesn't automate yet are flagged
  `automated: false` and shown to the table as reminders.
- Not legal advice; have the licence reviewed before any commercial release.

## Content policy (draft, not decided)

Rules content is data, so new races, classes and subclasses need no engine
code. Where it comes from matters:

| Source | Visibility | Rule |
|---|---|---|
| SRD 5.1 | built in | CC-BY-4.0, attribution shown in the app |
| Graywatch's own (e.g. the custom background) | built in | our own work |
| User homebrew | private, or shared with one campaign | mechanics in the author's own words; the author is responsible for what they enter |
| Community-shared homebrew | public | original work under an open licence (CC-BY, CC0, ORC), reportable and removable |

- Imported non-SRD material is limited to mechanics, written in our own words
  under our own names ("fungal druid", not the original subclass's name or
  text). No trademarks, no art, no copied text.
- The schema enforces the shape: `content_entries.visibility`, `license`,
  `attribution`, `moderation`; public entries must carry an open licence.
- Homebrew features show on sheets as `automated: false` reminders until the
  effects system can express them; that system is what makes user content
  first-class.
- Not legal advice; review before opening public sharing.

## Roadmap

1. **Done:** engine core, event store, schema, tests.
2. **Done:** ownership model, library, adventures; character creation at
   level 1 (all SRD races, Barbarian, Fighter, Rogue, Acolyte, custom
   background); level-up to 5 for those classes; edits after finishing;
   campaigns, invite links and approval from the client.
3. **Done:** scenes with combat as a mode; characters read and written
   directly; free movement and the GM lock; surprise; late arrivals; the
   reaction window with standing orders and timeouts; GM edits and undo;
   class levels recorded per level.
4. **Done:** 1 ft grid with gridless, Euclidean movement and circular bases;
   immutable map versions referred to by id.
5. **Done (first slice):** effects system: spells as data from engine
   primitives (attack, save, damage, heal, lasting effect, sleep pool), areas
   on the 1 ft grid, concentration, durations, repeat saves, player-rolled
   saves; nine SRD spells; SRD Acolyte and Mage.
6. **Done:** all twelve SRD classes to level 12, with spells known or
   prepared, slots by level, pact magic and rests. A known spell can be
   swapped at any time. **Next:** more spells and class features
   on the same primitives (reaction spells such as Shield use the reaction
   window); level-up for them (milestone grants and the level-up step for
   martial classes are done); multiclass prerequisites and proficiencies; short and long rests (which
   restore slots and take time on the clock).
7. **Real-time server:** **done (first slice):** HTTP and WebSocket gateway
   on the submit functions and `LISTEN`, per-tab sessions, development
   sign-in, hidden tokens left out for players, Docker Compose for local
   testing, CI. **Next:** Google sign-in; descriptive monster HP and GM
   notes; a timer that closes expired reaction windows and save prompts.
8. **Maps:** 1 ft grid over an image, automatic first pass at enterable cells, GM
   touch-up; stacked layers with ramps, stairs and ladders (ladders cost
   double, as climbing does); transitions between maps and map areas.
9. **Vision:** line of sight and cover from terrain, light levels,
   darkvision, fog of war per player.
10. **Client:** **started:** the scene in the agreed layout (see Client
    layout): map with zoom, pan, tools (inspect, ping, ruler), token dragging
    and path and area previews; the sheet to act from (attacks, spells,
    actions, checks, saves, skills); the GM's encounter tab; log, chat and
    dice roller with secret GM rolls; movable prompts. Next: character
    creation, a full sheet view, GM tools for placing monsters and editing
    tokens, and the look.
11. **Hosting:** GCP (for example Cloud Run with Cloud SQL for Postgres).

## Open questions

- Scenes keep separate clocks, so a character can be in two scenes' time.
  For now the campaign clock is the furthest any scene has reached and new
  scenes start there; how (and whether) to keep scenes in step, and what a
  character's effects do when it walks into a scene that is behind, is open.
- A dead creature keeps the effects that held it until they end; it does no
  harm, but the client may want to hide it.
- Shaking a sleeper awake is ending the effect by hand (`effect.end` with a
  target, by the GM or the sleeper's player) for now, not a creature's
  action.

- Redaction: hidden tokens are left out for players, but monster HP is
  still sent exact (in the scene and in `damage.dealt` events). Descriptive
  HP needs a per-player event shape as well as a redacted view.
- Can creatures cross map transitions during combat, and does the GM approve
  each crossing?
- Falling and jumping between map layers; does height give cover or block
  line of sight?
- Snapshot size: fine for scenes with tens of creatures; long-running scenes
  may want periodic snapshot rows instead of rewriting one.
