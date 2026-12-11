# Lanternhold design

A virtual tabletop for fifth-edition-compatible play. The rules engine resolves
everything during normal play; the GM can override any result. Postgres holds
the complete game state.

## Principles

1. **The engine decides, the database remembers.** Clients send *intents*
   ("attack the goblin with my longsword"). The engine checks them against the
   rules and the current state and produces *events* ("rolled 14 + 5 = 19 vs
   AC 15: hit", "8 slashing damage, 30 → 22 HP"). Only events change state.
2. **Every random result is recorded in an event.** `apply(state, event)` never
   rolls dice or consults rules, so replaying the log always gives the same
   state, even after the rules code changes.
3. **One engine, two places.** `@lanternhold/engine` is pure TypeScript with no
   I/O. The client runs it for previews (path cost, reach, hit chance,
   advantage reasons); the server runs it to decide. The server never trusts a
   client result: a client-computed path is re-checked by `checkPath`.
4. **The GM can always override.** `gm.override` sets fields directly and logs
   before and after, so rulings are audited instead of hidden.
5. **Rules content is data.** Monsters, weapons and later spells and class
   features come from SRD 5.1 as data records with their source and licence.

## Ownership model

```
User
 ├─ Characters (owned by the account; in at most one campaign at a time)
 └─ Library: maps, encounter templates (reusable across campaigns)

Campaign (GM + players, house rules in `settings`)
 ├─ Members (gm | player)
 ├─ Attached characters (pending → approved → left)
 └─ Adventures (ordered)
     └─ Scenes (ordered): library map + encounter template + GM notes
         └─ Encounters: event-sourced runs of a template
```

- **Characters** are their own event stream. Attaching to a campaign checks
  the character against the campaign's rules; if the campaign requires it the
  GM approves. "One campaign at a time" is enforced by the engine and by a
  partial unique index on `campaign_characters`.
- **Library items** belong to the GM, not the campaign. Running a template
  copies the map into the encounter's first event and brings in approved party
  characters at their current HP, each step as an ordinary engine intent.

## Packages

```
packages/engine   pure rules engine (dice, grid, rules, decide/apply, SRD content)
packages/server   Postgres schema, migrations, the command pipeline
```

## Engine contract

```ts
decide(state, intent, { actor, rng }) → { ok, events, state } | { ok: false, error }
apply(state, event)                   → state     // pure, no rules, no dice
replay(id, events)                    → state
```

- `decide` works on a copy and applies each event as it is emitted, so later
  steps see earlier results (damage → drops to 0 HP → unconscious + prone).
- Refusals are `RuleError`s with a stable `code` (`not_your_turn`,
  `out_of_reach`, `not_enough_movement`, …) for the client to show.
- Turn order and control: only the combatant whose turn it is may act, and only
  its controller or the GM may act for it. GM-only intents: create, add/remove
  combatants, start/end, heal (for now), override.

### Implemented rules (SRD 5.1)

| Area | What the engine does |
|---|---|
| Dice | `NdS±M`, keep highest/lowest (`4d6kh3`), `d%`, advantage/disadvantage, critical-hit dice doubling |
| Initiative | d20 + Dex; ties by bonus, then a recorded tiebreak roll; joining mid-fight slots in without changing whose turn it is |
| Turn economy | action, bonus action and reaction flags; movement spent; Extra Attack via `attacksPerAction` |
| Movement | 5 ft squares; difficult terrain and crawling each +5 ft (stacking); 5e or alternating 5/10 diagonals; walls, doors and obstacles block; allies can be passed through but not stopped in; hostiles block; Large+ footprints |
| Actions | Dash, Dodge, Disengage; standing up from prone costs half speed |
| Attacks | reach and range, long-range disadvantage, ranged attack with a hostile adjacent, condition-based advantage/disadvantage, natural 1/20, auto-crit vs paralyzed/unconscious within 5 ft |
| Damage | per-type resistance, immunity, vulnerability; temporary HP first |
| 0 HP | monsters die; characters fall unconscious and prone, roll death saves at turn start (natural 1 = two failures, natural 20 = up with 1 HP), take failures from damage (crit = two), stabilise at three successes, die at three failures or from massive damage |
| Saves | on-hit saving throw riders (wolf's bite knocks prone); auto-fail Str/Dex saves when paralyzed etc.; condition immunities |
| Opportunity attacks | detected: a `moved` event lists who was provoked (`provokedBy`). Resolving them needs the reaction prompt below |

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
- Custom background (fills the SRD's one-background gap): two skills, two
  tools or languages in any mix, a player-written name and feature.
- Lifecycle: `create → saveDraft* → finalize → attach → approve → detach`.
  Drafts are edited freely and stored with a derived `preview`; finalizing
  freezes the sheet into an event and starts the character's live state (HP,
  hit dice, XP).

Content so far: all nine SRD races and their subraces; Barbarian, Fighter
and Rogue at level 1; Acolyte and the custom background; SRD armor, weapons
and packs. Spellcasting classes wait for the spell and effects system.

## Data model (Postgres)

| Table | Role |
|---|---|
| `users`, `campaigns`, `campaign_members` | who plays where; role is `gm` or `player`; house rules in `campaigns.settings` |
| `content_entries` | rules content as JSONB, with `source` and `license` per entry; homebrew later |
| `maps`, `encounter_templates` | the GM's library: grid maps (`terrain`, one code per cell) and prepared fights (monster placements, start cells) |
| `adventures`, `scenes` | a campaign's ordered adventures; each scene points at a library map and template |
| `characters` | owned by a user: `build`, frozen `sheet`, draft `preview`, `state` snapshot, `last_seq` |
| `campaign_characters` | attachment read model; a partial unique index allows one active campaign per character |
| `encounters` | `state` snapshot plus `last_seq`; status, round, turn copied out for queries; scene and template it came from |
| `intents` | every submitted intent for any stream, accepted or refused, with the client-chosen id |
| `events` | append-only log for every stream, keyed by `(stream_type, stream_id, seq)`; the source of truth |
| `combatants` | encounter read model, for queries ("who is below half HP?") |

### The write path

Encounters (`submitIntent`) and characters (`submitCharacterIntent`) share one
pipeline. One transaction per intent:

1. `select … for update` the stream's row. This serialises intents per
   encounter, so `seq` is gap-free and two players can't act on stale state.
2. If the intent id was seen before, return the original outcome (retries are
   safe and roll nothing new).
3. Look up the actor's role (and for characters, the campaign the intent
   concerns: its rules and the actor's role there, never taken from the
   client), run the engine with crypto randomness.
4. Refused: record the intent with its error code. Accepted: record it, append
   the events, write the snapshot and the stream's read models.
5. `pg_notify('lanternhold_events', {streamType, streamId, fromSeq, toSeq})`. Real-time
   servers forward events to clients; a reconnecting client asks for
   everything after the last `seq` it saw.

`verifyStream` replays a stream's log and compares it with the snapshot; the tests
run it, and it can run as a periodic ops check.

The map is copied into the first event (`encounter.created`), so editing a map
later never rewrites a past encounter.

## Client/server split

The client may compute anything for display: pathfinding (`findPath`),
movement cost, reach, ranges, area templates, hit chance and advantage reasons
(`attackContext`). Those are the same functions the server uses, so previews
match outcomes. The server re-validates every intent and is the only place
dice are rolled for real.

## Copyright

- Rules content comes only from SRD 5.1 under CC-BY-4.0. `SRD_ATTRIBUTION` in
  `engine/src/content.ts` is the notice to show in the app and docs.
- Nothing outside the SRD: no non-SRD subclasses, species, monsters, spells or
  setting names. No "Dungeons & Dragons" or "D&D" in the product name or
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
| Lanternhold's own (e.g. the custom background) | built in | our own work |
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
2. **Done (level 1):** ownership model, library, adventures and scenes;
   character creation for all SRD races, Barbarian, Fighter, Rogue, Acolyte and
   custom backgrounds; character → combatant; running a template.
   **Next here:** write encounter results back to the character stream (HP,
   resources, conditions, XP) when an encounter ends; rests; level-up through
   level 5; remaining classes once spells exist.
3. **Reactions:** a pending-reaction step. A move that provokes pauses until
   each provoked creature's controller chooses to attack or not (with a GM
   timeout); same mechanism later for Shield, Counterspell, Uncanny Dodge.
4. **Effects system:** spells and features as data built from engine
   primitives (attack roll, save, damage, condition, duration, concentration,
   area template); durations ticking at start/end of turns.
5. **Vision:** line of sight and cover from terrain, light levels,
   darkvision, fog of war per player.
6. **Real-time server:** WebSocket gateway on top of `submitIntent` and
   `LISTEN`; auth; per-player redaction (hidden monsters, GM notes).
7. **Map import:** lay a grid over an image, paint terrain, optional
   colour-based first pass.
8. **Client:** React client using the felt-table prototype's look.

## Open questions

- Hidden information: players can currently read the full encounter state.
  The real-time server needs to redact hidden combatants and HP for each
  player's view.
- Should the GM be able to undo (rewind to a seq) as well as override? Event
  sourcing makes this possible; the question is the table etiquette.
- Snapshot size: fine for encounters of tens of combatants; long encounters
  may want periodic snapshot rows instead of rewriting one.
