/*
 * The help guides, as data: each a list of sections with an id, so any part
 * of the app can link straight to one (#/help/<guide>/<section>). Written in
 * our own words; where Graywatch plays differently from the standard rules,
 * the House rules guide says so.
 */

import type { ReactNode } from 'react';

export interface HelpSection {
  id: string;
  title: string;
  body: ReactNode;
}

export interface HelpGuide {
  slug: string;
  title: string;
  /** One line for the help index. */
  blurb: string;
  sections: HelpSection[];
}

/** A link to a section of a guide. */
export const helpHref = (guide: string, section?: string) => `#/help/${guide}${section ? `/${section}` : ''}`;

/* The map screen's own icons, drawn the same here, so the guide shows what to look for. */
const ICON = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  engine:
    'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM10.3 3h3.4l.5 2.4 1.6.9 2.3-.8 1.7 2.9-1.8 1.6v1.9l1.8 1.6-1.7 2.9-2.3-.8-1.6.9-.5 2.4h-3.4l-.5-2.4-1.6-.9-2.3.8-1.7-2.9 1.8-1.6V10L4.2 8.4l1.7-2.9 2.3.8 1.6-.9z',
  path: 'M5 19c3-1 4-4 6-7s4-6 8-7M4 17.5a1.5 1.5 0 1 0 0.01 0M20 3.5a1.5 1.5 0 1 0 0.01 0',
  hand: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V13M17 9.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.8-2.4L4.3 15a1.5 1.5 0 0 1 2.3-1.9L8 14.5',
  fog: 'M7 18h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6-1.2A4.5 4.5 0 0 0 7 18z',
  light: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v3M12 20v3M1 12h3M20 12h3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
} as const;

function Glyph({ d }: { d: string }) {
  return (
    <svg className="help-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const See = ({ guide, section, children }: { guide: string; section: string; children: ReactNode }) => <a href={helpHref(guide, section)}>{children}</a>;

const PLAYER_GUIDE: HelpGuide = {
  slug: 'player',
  title: 'Player guide',
  blurb: 'Playing on the map: joining a game, moving, attacking, the Quick action menu, casting spells, reactions, turns, and your own settings.',
  sections: [
    {
      id: 'join',
      title: 'Joining a game',
      body: (
        <ol>
          <li>
            <b>Find a campaign:</b> open the invite link your GM sent, or pick one under <b>Looking for players</b> on your home page.
          </li>
          <li>
            <b>Bring a character:</b> make one from the home page, or use one you have, and join it to the campaign. If the GM approves characters first, its
            card says <i>Waiting for GM</i> until they do.
          </li>
          <li>
            <b>Play:</b> while the campaign is <b>Playing</b>, <b>Enter</b> on its card opens the map the GM has shown. <b>Offline</b> means the table isn't
            open yet.
          </li>
        </ol>
      ),
    },
    {
      id: 'screen',
      title: 'The map screen',
      body: (
        <ul>
          <li>
            <b>Left panel:</b> your character's sheet. <b>Right panel:</b> the log and chat, dice, and lore the GM has shared. The buttons at the top bar's ends
            fold them away.
          </li>
          <li>
            <b>Both folded away</b>, the map has the room: the Quick action menu sits at its foot on the left, the chat button on the right, and the turn order
            and the casting bar grow larger.
          </li>
          <li>
            <b>Getting around:</b> the mouse wheel zooms; drag with the right button, or use W A S D, to pan; the view rail on the right fits, turns and tilts
            the map, with a <b>3D</b> view in the top bar.
          </li>
          <li>
            <b>What you see</b> is what your party has seen: the fog rolls back as you walk, and ground seen before stays darker. A monster's health shows as
            how it looks when you point at it, not a bar.
          </li>
        </ul>
      ),
    },
    {
      id: 'moving',
      title: 'Moving',
      body: (
        <ul>
          <li>
            <b>Drag your token</b> where it should go: the way it will take is drawn, with the feet it has left, and ground out of reach this turn is shaded. A
            warning shows where the way passes an enemy who could strike as you leave.
          </li>
          <li>
            <b>Or click your token, then right-click</b> where it should go. Too far for this turn, it goes as far as it can (the way drawn in yellow); a cross
            means it can't get there at all, and a ladder that the spot is higher or lower with no ramp or ladder on the way (it goes as near as it can). Hold{' '}
            <b>Shift</b> to see the way before you click.
          </li>
          <li>
            <b>Right-click another token</b> to walk up to it; a friend's space can be shared. Into fog, your token goes as near as it can along what it can
            see.
          </li>
          <li>The GM can lock movement for a moment, or turn pathfinding off (tokens then go straight where they are put); your top bar says so.</li>
        </ul>
      ),
    },
    {
      id: 'attacking',
      title: 'Attacking',
      body: (
        <>
          <ul>
            <li>
              <b>Right-click a foe</b> with your token picked: it walks right up (with a reach weapon, only as near as it needs) and strikes with what is in its
              hand, or shoots from where it stands with a ranged weapon. The pointer shows which (blades, an arrow), or a struck-through mark when it can't.
            </li>
            <li>
              <b>Or drag your token onto the foe</b>, or choose an attack in the Quick action menu or on your sheet and then click the foe.
            </li>
            <li>
              <b>Advantage and disadvantage</b> show on the pointer before you strike: a green badge with an up mark for advantage, a red one with a down mark
              for disadvantage.
            </li>
            <li>
              <b>The dice</b> are rolled at once, or wait for your <b>Roll</b> button, or for the number you rolled yourself, as your table plays (
              <See guide="player" section="settings">
                your settings
              </See>
              ). They can tumble onto the map; a natural 20 of yours rises to the middle in flames.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'start-menu',
      title: 'The Quick action menu',
      body: (
        <>
          <p>
            The square button at the map's foot, with your sheet folded away, opens everything your character can do: <b>Spells</b> by level (with the slots
            left), <b>Action</b>, <b>Bonus action</b>, <b>Features</b> and <b>Reactions</b>. Point at a row for what it does. It shows only what can be used now
            (your sheet shows the rest, greyed, with why not).
          </p>
          <p>
            The rarer things your character can do sit in the row of what they cost, as on your sheet: standing up, a feature's own action, moving a spell left
            on the map (Moonbeam, Flaming Sphere), using a spell's weapon, moving <b>Hunter's Mark</b> once its creature drops, or Vampiric Touch's touch again.
            Pick one, then click the creature or the place on the map.
          </p>
          <p>
            It stays open while you play, so you needn't open it each turn: only its button, or opening your sheet, closes it. Off your turn it shows just your
            reactions.
          </p>
          <p>
            With the rules engine off it is a dice roller: always open in full, with no turns to wait for. Each attack has buttons to roll to hit, damage or a
            critical into the log, and the strip under the attacks gives the next roll to hit advantage or disadvantage. A paladin can still ready Divine Smite:
            the next melee damage roll spends the slot and rolls the radiant dice on lines of their own. Saving throws and the rest are on your sheet.
          </p>
        </>
      ),
    },
    {
      id: 'spells',
      title: 'Casting a spell',
      body: (
        <ul>
          <li>
            <b>Pick the spell</b> (Quick action menu, sheet, or your token's right-click menu). The casting bar at the map's foot says what to do next, and the
            map beyond the spell's range greys out.
          </li>
          <li>
            <b>At creatures:</b> click each target; the pips fill as you pick, and a pick clicked again is dropped (a spell of darts or rays may pick the same
            one more than once). With every target picked, click any of them again, or <b>Cast</b>.
          </li>
          <li>
            <b>Over an area:</b> it follows the pointer; click to place it, then <b>Cast</b>.
          </li>
          <li>
            <b>Upcast</b> on the bar casts it from a higher slot, for more targets or more harm, where the spell allows.
          </li>
          <li>
            <b>Escape</b> or a right-click backs out.
          </li>
        </ul>
      ),
    },
    {
      id: 'reactions',
      title: 'Reactions',
      body: (
        <ul>
          <li>
            <b>Opportunity attacks:</b> when a foe leaves your reach, you are asked whether to strike. Your sheet's <b>Reactions</b> section can set it to
            always or never instead.
          </li>
          <li>
            <b>Automatic reactions</b> (Uncanny Dodge and the like) happen by themselves; the same section turns them off, each or all, and so does a click on
            one in the Quick action menu.
          </li>
          <li>
            <b>Guarding an ally</b> (Guardian's Instinct, the Protection fighting style): pick it under Reactions, then click the ally, on anyone's turn. The
            ally wears a shield, faint while you are more than 5 ft away. When a foe attacks them, you step in and your reaction is spent. You keep guarding
            them until you pick someone else, click them again to stop, or the fight ends.
          </li>
          <li>
            <b>Reaction spells</b> such as Shield are in the Quick action menu's Reactions, to cast whenever you choose. See{' '}
            <See guide="house-rules" section="reactions">
              House rules
            </See>
            .
          </li>
        </ul>
      ),
    },
    {
      id: 'turns',
      title: 'Turns',
      body: (
        <ul>
          <li>
            <b>The turn order</b> runs across the top of the map in a fight. Click a face to see that creature on the map; a foe joins it once your party has
            seen it.
          </li>
          <li>
            <b>At the map's foot</b>, on your turn: what you still have (action, bonus action, movement) and <b>End turn</b>. Dash, Dodge and Disengage are
            pressed there too, and <b>Stealth</b> (the eye struck through) for those with something stealth earns.
          </li>
          <li>
            <b>With the engine off</b>, the GM rules: your buttons roll dice into the log, and the GM settles what happens.
          </li>
        </ul>
      ),
    },
    {
      id: 'settings',
      title: 'Your settings',
      body: (
        <ul>
          <li>
            <b>Your account</b> (in the menu under your initials, top right): the name the table sees; which dice tumble onto the map (none, yours, the
            players', everything); where damage numbers rise (on the map or on the turn order); who rolls your dice, where the campaign leaves it to you; and
            the welcome window.
          </li>
          <li>
            <b>The chat button</b> at the map's foot shows the log over the map, small, medium, large or the full height of the map (each click the next, then
            off), while the right panel is folded away.
          </li>
          <li>
            <b>Help</b> in the top bar has these guides, the welcome window and a demo battle to practise in.
          </li>
        </ul>
      ),
    },
  ],
};

const GM_GUIDE: HelpGuide = {
  slug: 'gm',
  title: 'GM guide',
  blurb: 'Running a game: campaigns and maps, the map screen, the rules engine and the other switches, combat, reactions, and putting things right.',
  sections: [
    {
      id: 'start',
      title: 'Getting a game going',
      body: (
        <>
          <ol>
            <li>
              <b>Make a campaign</b> from the home page (<b>New campaign</b>), or start one of the built-in campaigns from <b>Library → Campaigns</b>.
            </li>
            <li>
              <b>Invite your players.</b> The campaign page has an invite link to send them. Each player makes a character (or brings one they have) and joins
              it to the campaign; you approve it on the campaign page before it can play.
            </li>
            <li>
              <b>Add a map.</b> On the campaign page, <b>Add a map…</b> offers the built-in maps, your own picture (you set its scale and crop it), or a map
              file (see <a href="/map-format.html">the map format</a>). A Universal VTT map (Dungeondraft's <code>.dd2vtt</code>, or <code>.uvtt</code>) is a
              map file too: it comes with its picture, walls, doors and lights. Each map you add becomes a scene of the campaign, with its own tokens, fog and
              clock.
            </li>
            <li>
              <b>Open it and show it.</b> Players see only the map they are on. Open a map to set it up; when it is ready, <b>Show</b> (in the top bar) moves
              the players to it. You can look at and prepare another map while they stay where they are.
            </li>
          </ol>
          <p>
            Put monsters on the map from the <b>Tokens</b> tab on the left (drag one onto the map). Characters in the campaign are placed from there too.
          </p>
          <p>
            <b>Discord (optional).</b> If your table talks on Discord, the game can post there. Beside <b>Playing</b> / <b>Offline</b> at the top of the
            campaign page, the cog by <b>Discord</b> opens its settings: in Discord, open the channel's settings, then{' '}
            <b>Integrations → Webhooks → New Webhook</b>, copy its URL and paste it in. Then pick what goes: chat, dice rolled by hand, attack rolls, saves,
            damage and healing, spells, conditions, turns, combat, and everything else, each on its own. The lines read as the game's log, as players see it
            (secret rolls and hidden creatures never go); chat goes under the speaker's character and its picture. The Discord lamp is lit while it posts: click
            it to pause. With chat going to Discord, the game's log hides it; anyone can tick <b>Show chat</b> above the log to see it there too.
          </p>
        </>
      ),
    },
    {
      id: 'screen',
      title: 'The map screen',
      body: (
        <>
          <ul>
            <li>
              <b>Top bar:</b> the campaign, the map switcher (<b>Map ▾</b>: the campaign's other maps, and adding or managing them), whether the scene is
              exploring or in combat, the <b>3D</b> view, and your{' '}
              <See guide="gm" section="toolbar">
                GM controls
              </See>
              .
            </li>
            <li>
              <b>Left panel:</b> <b>Encounter</b> (every creature on the map, or one encounter's roster and its initiative order), <b>Tokens</b> (monsters and
              characters to place) and <b>Sheet</b> (the selected creature).
            </li>
            <li>
              <b>Right panel:</b> <b>Log</b> (everything that happened, and chat), <b>Dice</b> and <b>Lore</b> (handouts you reveal to the players).
            </li>
            <li>
              <b>Tools down the side of the map:</b> inspect and select, ping, ruler, drag the map, draw shapes, and, for you, painting heights.
            </li>
            <li>
              <b>Right-click</b> with a token selected moves it there, or strikes the foe under the pointer, as it does for players (see{' '}
              <See guide="player" section="moving">
                the Player guide
              </See>
              ). Right-click the selected token itself, or with nothing selected, for its menu: attacks, spells, conditions, effects, encounters, removing.
            </li>
            <li>
              <b>Moving around:</b> drag the map, or W A S D; the mouse wheel zooms. In 3D, Q and E turn the map; on the flat map they turn it a quarter at a
              time.
            </li>
          </ul>
          <p>
            Players see the same screen without the GM controls. Where you have turned something off, they see a small note in the top bar (<i>engine off</i>,{' '}
            <i>pathfinding off</i>, <i>movement locked</i>).
          </p>
        </>
      ),
    },
    {
      id: 'toolbar',
      title: 'Your controls at a glance',
      body: (
        <>
          <p>In the top bar of the map, left to right. Each acts on this map only, and each is saved with it.</p>
          <table className="help-table">
            <tbody>
              <tr>
                <td>
                  <Glyph d={ICON.undo} />
                </td>
                <th>Undo</th>
                <td>Takes back the last thing that happened on this map. Point at it to see what that was; press again to go further back.</td>
              </tr>
              <tr>
                <td>
                  <Glyph d={ICON.lock} />
                </td>
                <th>Lock movement</th>
                <td>
                  Players cannot move their tokens, in a fight or out of one; you still can. For cut scenes, traps about to spring, and “wait, everyone stop”.
                </td>
              </tr>
              <tr>
                <td>
                  <Glyph d={ICON.engine} />
                </td>
                <th>Rules engine</th>
                <td>
                  On: Graywatch rolls and resolves by the rules. Off: nothing is rolled or resolved for anyone, and you rule by hand.{' '}
                  <See guide="gm" section="engine">
                    More below.
                  </See>
                </td>
              </tr>
              <tr>
                <td>
                  <Glyph d={ICON.path} />
                </td>
                <th>Pathfinding</th>
                <td>
                  On: moves go around walls and creatures. Off: every token goes straight where it is put.{' '}
                  <See guide="gm" section="pathfinding">
                    More.
                  </See>
                </td>
              </tr>
              <tr>
                <td>
                  <Glyph d={ICON.hand} />
                </td>
                <th>Free hand</th>
                <td>
                  Your own moves ignore turns, speed and walls. Players are not affected.{' '}
                  <See guide="gm" section="free-hand">
                    More.
                  </See>
                </td>
              </tr>
              <tr>
                <td>
                  <Glyph d={ICON.fog} />
                </td>
                <th>Fog of war</th>
                <td>On: players see only what their party has seen. Off: they see the whole map.</td>
              </tr>
              <tr>
                <td>
                  <Glyph d={ICON.light} />
                </td>
                <th>Light</th>
                <td>
                  <b>Lit</b>: everything in sight is seen. <b>Dim</b>: seen to 60 ft (farther with darkvision), lit places from afar. <b>Dark</b>: only
                  darkvision sees, and lit places show from afar. Right-click the ground to place a torch or lamp.
                </td>
              </tr>
              <tr>
                <td />
                <th>Who rolls</th>
                <td>
                  The dice icon: for this map, take players' own rolls off (the server rolls everything) or take entered dice away, for a big fight; put them
                  back after.{' '}
                  <See guide="play-styles" section="mixed">
                    More.
                  </See>
                </td>
              </tr>
              <tr>
                <td>
                  <Glyph d={ICON.clock} />
                </td>
                <th>Clock</th>
                <td>
                  Outside combat, pass a minute, ten minutes or an hour: spells and effects with a duration run out as it passes. In combat, time passes six
                  seconds a round by itself.
                </td>
              </tr>
            </tbody>
          </table>
        </>
      ),
    },
    {
      id: 'engine',
      title: 'The rules engine',
      body: (
        <>
          <p>
            With the engine <b>on</b> (the normal way to play), Graywatch keeps the rules: it works out paths and what they cost, keeps to turns and speed,
            rolls attacks, damage and saves, applies effects and conditions, asks for reactions, and runs time and durations. You can still change anything by
            hand.
          </p>
          <p>
            With it <b>off</b>, Graywatch rolls nothing for anyone and resolves nothing. The map, the tokens and the sheets stay; you are the rules. Use it for
            a scene the rules don't fit (a chase, a collapsing bridge, theatre of the mind), for a ruling you would rather make yourself, or to set a messy
            moment straight before carrying on.
          </p>
          <h3>What changes while it is off</h3>
          <ul>
            <li>
              <b>Moves</b> go at any time and any distance: no turns, no speed, no opportunity attacks. With pathfinding on they still go round walls and
              creatures, walking their way; with it off, straight where they are put. Your free hand works as ever. (The clock is greyed out: it belongs to the
              engine.)
            </li>
            <li>
              <b>Attacks</b> are dice by hand: the sheet's attack buttons roll to hit, with advantage or disadvantage if you choose, and roll damage, doubled
              for a critical. Damage comes one part to a line, even two of the same type, so the table can apply what holds; a weapon's extra against certain
              foes (Holy Avenger, Bane) is rolled and named for them, and one that needs a natural 20 (Vicious) comes with the critical. Nothing is taken off
              anyone's hit points until you or the player adjust them.
            </li>
            <li>
              <b>Stealth</b> still switches on and off (see{' '}
              <See guide="house-rules" section="stealth">
                Stealth
              </See>
              ). While it is on, the next roll to hit is set to advantage (change it if you rule otherwise); that roll ends stealth, and the damage roll that
              follows adds Sneak Attack on a line of its own. A second damage button leaves it out, if the table decides it doesn't apply.
            </li>
            <li>
              <b>Spells</b> spend their slot and are drawn on the map where they were aimed, so everyone sees what was cast; nothing is rolled, and you rule on
              saves and harm.
            </li>
            <li>
              <b>Turns</b> still go round the initiative order, as a guide: nothing happens on its own at the start or end of a turn, and Dash, Dodge, Disengage
              and standing up are only marked. Pips on the sheets (actions, movement, slots) are advice, not limits.
            </li>
            <li>
              <b>Time stands still.</b> Durations don't run down and effects don't expire.
            </li>
            <li>
              <b>Waiting prompts close</b> when you turn it off (saves and reactions nobody has answered yet), and no new ones are asked. Features that only the
              engine can carry out (helping, a spell's repeated action, a summoned creature acting, answering a reaction) are refused with a note saying the GM
              rules on them.
            </li>
          </ul>
          <h3>What players see</h3>
          <p>
            An <i>engine off</i> note in their top bar, explained when they point at it. Their sheets and buttons still work as above, so they can roll their
            own attacks and damage.
          </p>
          <h3>Turning it back on</h3>
          <p>
            The engine picks up from the map as it stands: whatever happened while it was off stays as you ruled it, and nothing is replayed. Set hit points,
            conditions and positions right first if they need it; the clock starts again from where it stopped.
          </p>
        </>
      ),
    },
    {
      id: 'pathfinding',
      title: 'Pathfinding off',
      body: (
        <>
          <p>
            With pathfinding off, every token, players' too, goes in a straight line to where it is dropped, through walls and creatures, and appears there
            rather than walking. With the engine on, a move in combat still costs its straight-line distance against the creature's speed, but it provokes no
            opportunity attacks; everything else (attacks, spells, turns, time) is still the engine's. It works the same with the engine off, where no move
            costs anything anyway.
          </p>
          <p>
            Useful on a map whose walls are drawn wrong, for flying or climbing the map doesn't know about, or when the table is moving through an area quickly.
            Players see <i>pathfinding off</i> in their top bar.
          </p>
        </>
      ),
    },
    {
      id: 'free-hand',
      title: 'Free hand',
      body: (
        <p>
          Free hand is yours alone: while it is on, you move any token anywhere, at any time, outside the rules (turn, speed, walls), and nothing is charged for
          it. Players still move by the rules. Use it to set a scene up, to put a token where a spell or a shove sent it, or to fix a mistake, then turn it off
          again. It works with the engine on or off: with pathfinding on, it is your own way past walls.
        </p>
      ),
    },
    {
      id: 'combat',
      title: 'Combat',
      body: (
        <>
          <ol>
            <li>
              <b>Make an encounter:</b> right-click a monster and choose <b>New encounter with it</b>, or add one from the Encounter tab's pulldown; add more
              monsters with <b>Add to …</b> on their right-click menu, or tick them in <b>Edit roster</b> (the list icon on the encounter's card), where you
              also rename or delete it. The party's characters are in it unless you leave some out.
            </li>
            <li>
              <b>Start combat</b> rolls initiative for everyone in it (or asks the players to, by the roll settings) and the fight begins. The turn order runs
              across the top of the map: the creature whose turn it is stands out, pointing at one lights its token up, and clicking one shows it on the map and
              picks it. Players see a monster there only once their party has had it in sight.
            </li>
            <li>
              <b>Run your monsters</b> on their turns: pick one, then right-click the ground to walk it there or a foe to strike it; drag it (onto an enemy to
              attack); or right-click the monster itself for its attacks and spells. <b>End turn</b> is at the map's foot. Players do the same with their
              characters and end their own turns.
            </li>
            <li>
              <b>In the roster:</b> use ▲▼ at a row's left to move someone in the order. The icons beside its hit points (hover for their words): a monster's
              side (enemy, neutral, friendly, or run by a player); the eye hides it from the players or reveals it; ▶ gives it the turn. To take a creature out
              of the fight, or bring in one that joins late, untick or tick it in <b>Edit roster</b>.
            </li>
            <li>
              <b>End combat</b> when it is over; the scene goes back to exploring. <b>Finish encounter</b> files it under Finished in the pulldown (it can be
              reopened), and the Encounter tab then opens on the next unfinished one.
            </li>
          </ol>
          <p>
            One encounter is fought at a time on a map. The <b>Entire map</b> view in the Encounter tab lists every token, in or out of the fight.
          </p>
        </>
      ),
    },
    {
      id: 'reactions',
      title: 'Reactions and saving throws',
      body: (
        <>
          <ul>
            <li>
              <b>Opportunity attacks:</b> when a creature leaves an enemy's reach, the enemy's player is asked whether to strike. Each player can set their
              character to always or never strike instead, in the Reactions section of the sheet. For monsters, you are asked.
            </li>
            <li>
              <b>Automatic reactions</b> (Uncanny Dodge, Slow Fall and the like) happen by themselves when the reaction is free and the switch for them is on;
              monsters always use theirs. See{' '}
              <See guide="house-rules" section="reactions">
                House rules
              </See>
              .
            </li>
            <li>
              <b>Saving throws:</b> monsters' saves are rolled at once. Players' saves go by{' '}
              <See guide="play-styles" section="mixed">
                who rolls
              </See>
              : rolled at once, or a prompt for the player to use the game dice or enter their own.
            </li>
            <li>
              <b>Nobody answering?</b> While a save or a reaction is waiting, the Encounter tab lists it under <b>Waiting</b>: <b>roll it now</b> rolls the save
              for the player, <b>close it</b> lets the reaction pass. You can do either at any time; after a minute, anyone at the table can.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'adjust',
      title: 'Putting things right',
      body: (
        <>
          <p>The engine decides; you can always overrule it.</p>
          <ul>
            <li>
              <b>Undo</b> (top bar) takes back the last thing that happened, step by step.
            </li>
            <li>
              <b>The Sheet tab</b> shows the selected creature: change its hit points, and for a monster or NPC its stats too.
            </li>
            <li>
              <b>Right-click a token</b> for conditions (tick or untick them), <b>Add effect…</b> (a spell's or your own, with a duration), and removing it from
              the map.
            </li>
            <li>
              <b>Free hand</b> or the engine off for moving tokens where the rules wouldn't.
            </li>
            <li>Everything is in the log, with every roll.</li>
          </ul>
        </>
      ),
    },
    {
      id: 'hud',
      title: 'The GM HUD',
      body: (
        <>
          <p>
            Press <b>C</b> on a map, or <b>HUD</b> in the top bar, to lay your board over it (again to put it away). Players never see it. Its sections are tabs
            along its top: <b>God effects</b>, <b>Game effects</b>, <b>Campaign</b>, <b>Info</b> and <b>Map</b>; it opens on the one you used last. The two
            effects tabs stack their effects as cards, each saying what it does, with its buttons.
          </p>
          <ul>
            <li>
              <b>God effects:</b> heal every enemy 8 HP (never past their maximum) or take 8 from them (which can drop them); set every player character to 1
              HP, or drop them all. Everything is in the log.
            </li>
            <li>
              <b>Scale an encounter</b> a step up or down, up to four steps either way. A step is our own rule of thumb, roughly a challenge rating: ±1 AC, ±1
              to hit, ±2 damage on its main hit, ±1 to its save DCs, and its maximum hit points ×1.25 (or ÷1.25). Wounds keep their share of its hit points.
              Back to 0 steps, it is as it was made.
            </li>
            <li>
              <b>Cards</b> for every player character and NPC on the map: hit points, AC, conditions, spell slots. Click one to find it on the map. Click an NPC
              to open its notes from the guide beside the list (what you know, which you can add to in play, and how they talk); one with none gets them from{' '}
              <b>Add notes</b>. Below the NPCs are the guide's people not on this map.
            </li>
            <li>
              <b>A timer</b> with a name, for a ritual, a fuse or a flood; tick <b>Players see it</b> to show it to them too.
            </li>
            <li>
              <b>Screen effects</b> everyone at the table sees: <b>Quake</b> shakes the screen for a couple of seconds, <b>Flash</b> blinds with white that
              fades out, and <b>Fade to black</b> darkens every player's screen until you click <b>Lift the dark</b> or move the players to another map (you see
              the table dimmed, to keep working).
            </li>
            <li>
              <b>Speed:</b> every creature's speed here, from 1% to 1000% (slide it and let go): walking, flying, swimming and climbing, after Haste and the
              like, never below 1 ft; a Dash doubles it. Teleports, pushes and your own moves are as ever, and movement already spent stays spent. It matters in
              combat, where a turn's movement is counted. Everyone sees <b>Speed 20%</b> over the map while it lasts; your × (or <b>Normal</b>) ends it.
            </li>
            <li>
              <b>The campaign guide:</b> places (lit up on their map), events and puzzles, a scroll each, stacked; click an entry to open it beside the HUD (for
              a puzzle, its hints and answer). An event can come after others: its seal is red when it can happen now, grey while an event it comes after is not
              done (the scroll says which), and green once done; opened, it lists what it comes after and what it leads to, and you mark it done there. Write
              the guide on the campaign page's <b>Guide</b> tab (an event's <b>Comes after</b> sets its order); the built-in campaigns come with theirs, and
              adding one again brings in its events' order.
            </li>
            <li>
              <b>Map:</b> its own tabs. <b>Pictures</b>: yours (marked <b>Mine</b>) and Graywatch's in one grid, by kind or by name; drag one onto the map (or
              click it, then the map). <b>Upload…</b> adds one of yours, with its name, kind, size, look, whether it lies on the floor or overhead, and whether
              it is loose or scenery: its defaults each time you place it. <b>Labels</b> and <b>Signs</b>: find (click one), change, hide from players or remove
              them; <b>Add a label</b> or <b>Add a sign</b> puts a new one where you next click. <b>Places</b>: the guide's places on this map with no label
              yet; <b>+</b> puts a place's name on the map as a label, <b>Label them all</b> every one. <b>On map</b>: the pictures already placed, to find, put
              overhead or on the floor, hide, open (⚙) or remove. <b>Clear all…</b> on a tab removes every one of them, scenery too, once you confirm; it can't
              be undone. While the Map tab is open, click a picture on the map to pick it, drag it to move it, and use its handles to size and turn it;
              double-click it, press <b>Enter</b> or click its ⚙ for its properties (any picture's, too, from its right-click menu). There you set this one
              alone, and for one of yours, tick <b>Also make these its defaults</b> to place it that way from now on.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'maps',
      title: 'Maps: heights, lights, doors, labels and pictures',
      body: (
        <>
          <ul>
            <li>
              <b>Doors</b> are yours to open and shut: click one. A shut door blocks movement and sight.
            </li>
            <li>
              <b>Heights:</b> the heights tool paints ground low, middle or high, and ramps between them. Creatures can't walk over a ledge between two levels,
              only up and down ramps; shooting down from higher ground gets +2 to hit a level. The 3D view shows them.
            </li>
            <li>
              <b>Lights:</b> right-click the ground to place a torch, lamp or the like: it goes down as a small lantern token. Right-click a light to douse or
              light it (players can too), hide it or remove it; drag it in the Map tab to move it. Any picture can give light: open its properties and tick{' '}
              <b>Gives light</b>, then set its bright and dim feet. Players carry their own light from their token's right-click menu.
            </li>
            <li>
              <b>Labels and signs:</b> words on the map. A label is a place's name in large lettering, small, medium or large; players see it once the party has
              explored that spot. A sign is a signpost token with a short line that players see while one of them can see it, and click to read the rest. Place
              them from the GM HUD's <b>Map</b> tab (<b>Add a label</b> or <b>Add a sign</b>, then click the map) or by right-clicking the ground with no token
              picked; click a sign, or its pencil in the HUD, to change it. Tick <b>Hidden from players</b> for a note only you see. They belong to the map: a
              downloaded map takes them along, and a new scene on a library map starts with them. Signs and lights made before they were tokens turn into
              signpost and lantern tokens the first time the GM opens their scene.
            </li>
            <li>
              <b>Pictures:</b> pictures laid on the map, a rug, a cart, a roof: Graywatch's own or yours. Add them from the GM HUD's <b>Map</b> tab; with that
              tab open, click one to pick it, drag it to move it, pull a corner to size it (it keeps its shape: pictures never stretch), and the knob above it
              to turn it. Moves snap to whole feet and turns to 5°; hold Shift for none. A picture lies on the floor, under the creatures, or overhead, over
              them: an overhead one turns see-through above a creature, and fog still covers it. A hidden one only you see. Like labels, they belong to the map.
              A picture is <b>loose</b> (a crate, a cart) or <b>scenery</b> (a tree, a roof), as its category has it (yours, as you set it); change <b>Moves</b>{' '}
              in its properties. A loose one you can drag at any time, Map tab or not, and a box dragged over empty ground (outside combat) gathers it with the
              tokens, so they move together; a click on one picks it out alone, and Shift-click adds or drops one. The knob above a group of two or more turns
              it all: pictures turn with it, and tokens go round as near their places as they fit. A loose picture you pick brings along what stands on it
              (tokens and token pieces whose middle is on it): drag it and they come too. <b>Right-click</b> the ground with it picked and it goes there as a
              token would, round walls, closed doors, ledges and anyone not on its riders' side (hold <b>Shift</b> to see the way in yellow, the piece faint
              where it would end; a red cross: no way there), its front always the way it goes, turning where it has room, with them aboard, for everyone to
              watch. Only what is drawn counts: a rowboat's empty corners pass by a wall. It never backs up, so a long one needs room to turn round. Draw the
              front of anything that travels at the top of its picture. Scenery stays put except from the Map tab. Set its <b>Look</b> to <b>Token</b> to draw
              it as a round token (a crate, a statue): it stands on the squares like a creature, never turned. Drag one of its four grips to size it, from a
              quarter square (2.5 ft) up to six squares; a small one shows its name only while picked.
            </li>
            <li>
              <b>Floors and paths:</b> a picture that <b>repeats</b> is laid in tiles to cover an area, never stretched: flagstones, planks, grass, water, a
              thatched roof. Graywatch's own are under <b>Ground and floors</b>, each repeating every 5 ft. Click one in the picker, then <b>drag on the map</b>{' '}
              to cover an area: it snaps to whole feet (Shift: tenths), so a 1-ft wall or a 3-ft path is as easy as a room. A click lays a single tile. Either
              way the new area is picked, ready to pull or move; click the tile in the picker again for another. Terrain effects that repeat (burning ground,
              ice, mud, bog, webs, magical darkness) are under <b>Marks and effects</b>, with poison gas, smoke and fog, which are drifting clouds instead of
              tiles; most let the floor show through, so lay them over it. The tiles line up with the map, so two areas side by side join without a seam. Pull
              any side or corner of a placed one to cover more or less. Your own pictures repeat too: set <b>Repeats</b> in the Upload dialog or a placed one's
              properties.
            </li>
            <li>
              <b>Ground that acts:</b> with the rules engine on, ice, mud, bog, snow, rubble, water, brambles, overgrowth, webs, burning ground, acid, lava and
              poison gas do something to creatures whose middle is on them, in a fight or out of one: slow them, trip them, hurt or hold them. Fire, acid, lava,
              webs and gas act on coming onto them or starting a turn there, at most once a turn; ice and brambles for every 5 ft moved. Change it, or turn it
              off, under <b>Affects creatures on it</b> in the picture&apos;s properties. Smoke, fog and darkness are only pictures. Tiles laid before this came
              in stay pictures until you turn it on. A move&apos;s path shows a warning where it first comes onto harmful ground; the path does not steer round
              it. A hidden one still harms, as a trap does, but slows no one and gives no warning.
            </li>
            <li>
              <b>Shapes:</b> with a tile picked, choose <b>Rectangle</b>, <b>Circle</b> (drag out from its middle), <b>Cone</b> (from its point) or <b>Line</b>{' '}
              (from end to end, 5 ft wide). <b>Stops at walls</b> keeps it to the ground it can spread to from where it starts. Its properties change all of
              these, and whether its edge is uneven.
            </li>
            <li>
              <b>Spells on the ground:</b> Spike Growth, Plant Growth, Sleet Storm and Stinking Cloud lay the same kind of picture. It goes when the spell ends.
              While Sleet Storm lasts, sleet falls on its ice; Stinking Cloud is drawn as drifting gas, not tiles. Right-click it and <b>Keep</b> it, and the
              ground stays after the spell has ended, and is saved with the map. Move it and its effect moves with it; remove it and the spell ends.
            </li>
            <li>
              <b>Maps</b> in the Library (<a href="#/maps">Maps</a>) are kept apart from any campaign: edit their walls, doors, heights, lights, labels and
              pictures there, and download them as files. A new scene starts from the map as it is; scenes already open keep their own copy.
            </li>
            <li>
              <b>Your pictures</b> are in the Library (<a href="#/pictures">Pictures</a>), up to 500, for any map or campaign of yours: add them, name them,
              sort them into categories, or remove them (one a map still uses stays for that map). An upload is kept at 256 KB at most, made smaller if it has
              to be; an SVG stays sharp at any zoom, with anything that could run or reach out taken out. Graywatch's own pictures are listed below yours.
            </li>
          </ul>
          <p>
            The file format, for making maps elsewhere: <a href="/map-format.html">the map format</a>.
          </p>
        </>
      ),
    },
    {
      id: 'rules',
      title: 'Campaign rules',
      body: (
        <>
          <p>On the campaign page, yours to set:</p>
          <table className="help-table">
            <tbody>
              <tr>
                <th>Joining</th>
                <td>
                  An invite link; or <b>Looking for players</b>, listing the campaign on everyone's home page. Characters that join wait for your approval
                  unless you untick it.
                </td>
              </tr>
              <tr>
                <th>Who rolls</th>
                <td>
                  For each kind of roll (attacks, saves, checks, initiative, spell damage): the server, or the player (clicking to roll, or entering their own
                  dice where allowed).
                </td>
              </tr>
              <tr>
                <th>Movement</th>
                <td>In an encounter and out of one: tokens walk their path (slow, medium or fast) or appear where they end up.</td>
              </tr>
              <tr>
                <th>Free feats</th>
                <td>A feat at the levels you mark, besides each class's own improvements.</td>
              </tr>
              <tr>
                <th>Discord</th>
                <td>
                  Posting the game to a channel; see{' '}
                  <See guide="gm" section="start">
                    Getting a game going
                  </See>
                  .
                </td>
              </tr>
            </tbody>
          </table>
          <p>And for every campaign, for now:</p>
          <table className="help-table">
            <tbody>
              <tr>
                <th>New characters</th>
                <td>Ability scores by standard array, point buy or rolling; first level.</td>
              </tr>
              <tr>
                <th>Levelling</th>
                <td>By milestone: the GM says when. Hit points per level: the class's fixed average.</td>
              </tr>
              <tr>
                <th>Multiclassing</th>
                <td>Allowed.</td>
              </tr>
              <tr>
                <th>Monster hit points</th>
                <td>Players see no bar and no numbers on a monster, only how it looks on hover (“wounded, but still full of fight”).</td>
              </tr>
              <tr>
                <th>Waiting rolls</th>
                <td>A save or a reaction a player hasn't answered can be settled by you at once, and by anyone at the table after a minute.</td>
              </tr>
            </tbody>
          </table>
        </>
      ),
    },
  ],
};

const HOUSE_RULES: HelpGuide = {
  slug: 'house-rules',
  title: 'House rules',
  blurb: 'Where Graywatch plays differently from the standard fifth-edition rules, and why.',
  sections: [
    {
      id: 'why',
      title: 'Why house rules',
      body: (
        <p>
          A few rules work at a table but slow a computer game down, mostly reactions that interrupt someone else's turn. Graywatch changes those, and a few
          other small things, as listed here. Everything else follows the SRD 5.1 rules.
        </p>
      ),
    },
    {
      id: 'reactions',
      title: 'Reactions',
      body: (
        <ul>
          <li>
            <b>Automatic reactions.</b> Defensive reactions that would otherwise stop play to ask happen by themselves, when the creature's reaction is free:
            Uncanny Dodge halves the damage of a hit, for one. Each costs the reaction. The sheet's Reactions section has a master switch and one per feature:
            turn them off to keep your reaction for an opportunity attack.
          </li>
          <li>
            <b>Guarding an ally.</b> The Protection fighting style (with a shield) and Guardian's Instinct are not chosen attack by attack: you pick the ally to
            guard beforehand, free and on anyone's turn, and the next attack on them within 5 ft of you has disadvantage, for your reaction. An attack that has
            disadvantage already does not use it up.
          </li>
          <li>
            <b>Indomitable</b> (fighter, 9th level) is listed with them, though it costs no reaction: the first saving throw the fighter fails is rolled again
            at once, with the same bonuses, and the new roll stands; once a long rest. Switch it off under Reactions to keep it for a save that matters more.
          </li>
          <li>
            <b>Cutting Words</b> (College of Lore) is automatic too, and only on attack rolls: when a foe within 60 ft of the bard hits an ally by less than the
            bard's inspiration die could take off, the bard's reaction and one Bardic Inspiration use roll the die and subtract it, which may turn the hit into
            a miss. A critical hit is never undone.
          </li>
          <li>
            <b>Bardic Inspiration</b> is a resource on the turn bar: the violet gem counts the bard's dice left (other bard features draw on them too). Click
            it, then a creature within 60 ft, to give a die for the bonus action. The holder never has to decide when to use it: the die is added by itself to
            the first missed attack roll or failed save it could turn round, and is spent only then. It lasts 10 minutes; one die at a time.
          </li>
          <li>
            <b>Sorcery points</b> are a resource on the turn bar too: the ember gem counts the sorcerer's points left. Click it for Font of Magic: make a spell
            slot of 1st to 5th level from points (2, 3, 5, 6 or 7), or burn a slot you have into points equal to its level, never past your most. It takes the
            bonus action in a fight. A slot you make lasts until your next long rest, and shows as an extra pip by your slots.
          </li>
          <li>
            <b>Metamagic</b> is picked as you aim a spell: the ember chips by the hint bar are the options you know, each with its cost in sorcery points,
            greyed with the reason when it can't go on that spell. One per spell, though Empowered goes with another. Quickened makes it a bonus action; Twinned
            asks for a second creature; Careful spares the allies in it, up to your Charisma modifier (they still take half where a save halves); Heightened
            gives the first enemy disadvantage on its first save; Empowered rolls your worst damage dice again; Distant and Extended double range and duration.
            Subtle stays with the GM. A Draconic sorcerer also gets a Ward chip on spells of their ancestor's type: 1 point to resist it for an hour.
          </li>
          <li>
            <b>The Channel Weaver</b> casts Gather the Weave (a bonus action, concentration) and its staff gains Charge as each of its turns starts, by the
            slot's level, up to its sorcerer level: the violet gem on the turn bar shows how much. Each turn a d20 at or under the Charge overflows the staff (a
            d6 on the table, from Backlash to Wellspring), and so does losing concentration while it holds Charge. Discharge looses it as a 15-ft cone of a
            random damage type and ends the spell; from 6th level Siphon, in the Quick action menu, makes it a spell slot instead, and the static aura stops
            enemies within 30 ft from taking reactions.
          </li>
          <li>
            <b>The Bloodbound</b> pays in blood what it lacks in sorcery points, 3 hit points a point, never below 1 hit point: the Metamagic chips and Font of
            Magic count the blood it could spend, and a red ♥ by the chips shows what the spell will cost. It knows Empowered Spell from 1st level. Below half
            its hit points its damaging spells hit harder and, from 6th level, it holds concentration better. Crimson Rite (6th level, once per short rest) is
            the Rite chip: the spell takes no slot, 5 hit points a slot level instead, and the Upcast picker then offers every level it has slots of.
          </li>
          <li>
            <b>The Mirrorsoul</b> casts Reflection (a bonus action) to put a 1-HP copy of itself on the map, moved like a spiritual weapon. While it stands, the
            Glass chip by the hint bar casts the spell from the reflection's space: range, sight and areas count from there. From 6th level Glass Step, in the
            Quick action menu, swaps the two, and a reflection that is destroyed, dismissed or replaced bursts for 2d6 force on everyone beside it (Dex save for
            half).
          </li>
          <li>
            <b>The College of Masks</b> wears its masks from the Quick action menu: each is an action and a Bardic Inspiration use, held by concentration for up
            to a minute, a 30-ft aura that moves with the bard. The Devil and the Jester make each foe that starts its turn in the aura, or first enters it,
            save every round (frightened, or prone and helpless with laughter, until its next turn); the Myrmidon blesses the bard's side standing in it.
          </li>
          <li>
            <b>The College of Song</b> sings its verses from the Quick action menu's Bonus row: a bonus action and a Bardic Inspiration use each, for 3 rounds,
            with no concentration (a spell can be held at the same time). The bard and allies within 30 ft share the verse wherever the bard goes; it stops if
            the bard is incapacitated or drops to 0 HP. Encore (level 6) holds two different verses at once, out to 60 ft.
          </li>
          <li>
            <b>The College of Dance</b> dances from the Quick action menu's Bonus row, on its own turn in a fight: a bonus action and a Bardic Inspiration use
            each, and none in medium or heavy armor. <i>Ballet of the Warrior</i>: for the rest of the turn the bard provokes no opportunity attacks and
            strikes, for free, each enemy within reach and each one it comes within reach of as it moves (once each). <i>Waltz of the Mirror</i>: until its next
            turn attacks on the bard have disadvantage, and a melee attack that misses draws a Riposte (automatic, for the reaction). <i>Tarantella</i>: +15 ft
            of speed this turn and the bard moves through enemies; each one passed makes a Dexterity save or falls prone. <i>Pas de Deux</i>: pick an ally of
            the bard's size within 30 ft; the two swap places, and the ally's next attack within a minute adds the bard's die to its roll and damage.
          </li>
          <li>
            <b>Familiars</b>: Find Familiar puts its creature on the map at a point you pick. Out of sight, it waits where it is kept, and its hit points with
            it: <i>Call</i> it from the Quick action menu to bring it back to within 30 ft (an action in a fight), <i>Dismiss</i> sends it away. A familiar
            never attacks; it can deliver a touch spell for you within 100 ft, using its reaction (the Familiar chip by the hint bar). With Pact of the Chain it
            can take the imp, pseudodragon, quasit or sprite form, and you may give up one of your attacks for it to strike with its reaction.
          </li>
          <li>
            <b>Companions</b> a class brings (a Bone Orchard thrall) stand up at the end of a long rest, or when called, and keep their hit points as they come
            and go. One destroyed is rebuilt from the Quick action menu for its cost (a spell slot for the thrall).
          </li>
          <li>
            <b>Warlock invocations</b> that give a spell show it on your spell list with how it is cast: at will with no slot, or once per long rest. Mystic
            Arcanum is cast with no slot, once per long rest each. Eldritch Spear, Repelling Blast (each beam pushes a Large or smaller creature 10 ft), Dark
            One's Own Luck (a d10 added by itself to a failed save it could turn round) and One with Shadows (Quick action menu; invisible in dim light or
            darkness until you move, attack or cast) all play themselves.
          </li>
          <li>
            <b>Eldritch Curse</b> (1st level, a Graywatch spell for warlocks) replaces Hex: a bonus action and concentration, it adds 2 force damage to every
            creature your spells damage, each hit or beam and each save, for as long as you hold it.
          </li>
          <li>
            <b>Warlock patrons</b> are Graywatch's own. <i>The Bone Orchard</i> grants temporary hit points on a kill, then a skeletal thrall with its own turn,
            then necrotic damage that ignores resistance. <i>The Hourglass Fiend</i> lends a second action once per short rest (the action pip lights up; your
            speed halves until the end of your next turn), then Rewind once per long rest (the blow that would drop you to 0 never lands), then Stopped Clock.{' '}
            <i>The Emberwyrm</i> gives a breath cone once per short rest, temporary hit points when you burn something, then fire resistance and scales that
            scorch melee attackers.
          </li>
          <li>
            <b>Divine Smite</b> is readied, not chosen after the hit: pick a slot level from your actions (free, at any time), and your next melee weapon hit
            spends it for the radiant dice. A miss spends nothing; pick the lit smite again to stand it down. <b>Lay on Hands</b> (a house rule) is a touch a
            paladin level each long rest, healing up to the character level plus the Wisdom and Charisma modifiers; its gem shows the touches left.{' '}
            <b>Divine Sense</b> tells you, in the log, how many celestials, fiends and undead are within 60 ft, not where. <b>Turn Undead</b> and{' '}
            <b>Turn the Unholy</b> leave a creature that fails its save frightened and without reactions for a minute, until it is hurt; where to run is the
            GM's call. The paladin's auras (Protection, Courage, Devotion) work by themselves while the paladin is conscious; Aura of Protection does not add to
            death saves.
          </li>
          <li>
            <b>The Crossroads Domain</b> (cleric). <i>Wrong Turn</i> is in the Quick action menu: every enemy within 30 ft makes the Wisdom save. For{' '}
            <i>Crossing</i>, pick it from the Quick action menu and click the ally to trade places with. <i>Paralysis of Choice</i> works by itself on your
            first weapon hit of each turn.
          </li>
          <li>
            <b>Ranger archetypes.</b> Hunter: <i>Horde Breaker</i> is in the Quick action menu after a weapon attack (click the second creature); <i>Volley</i>{' '}
            and <i>Whirlwind Attack</i> are actions there too. <i>Giant Killer</i> shows in your Quick action menu on a Large creature's turn, once it has
            attacked you from within 5 ft. Escape the Horde and Multiattack Defense work by themselves. Wyrmstalker: <i>Scale-Splitter</i> and Dragonhide Cloak
            work by themselves; ready <i>Bring It Down</i> from the Quick action menu before the hit. Fogwalker: pick <i>Mistwalk</i> and click where you come
            out; <i>Ghost Shot</i> works by itself on a hit you made with advantage.
          </li>
          <li>
            <b>Rogue archetypes.</b> Sellsword: <i>Guarded Stance</i> is in the Quick action menu in a fight (a bonus action, with a melee weapon in hand): +2
            AC until your next turn starts. <i>Action Surge</i> (from 4th level, once a short rest) lights up the spent action pip, as a fighter's does. The
            fighting style you pick and <i>Second Contract</i> (two attacks from 6th level) work by themselves. Thief: <i>Fast Hands</i> lights up the bonus pip
            once your bonus action is spent; click it for a second one. Nightshade: each oil, paste and draught is a bonus action in the Quick action menu, with
            the doses left in its tip. A coating stays on your weapon until your next weapon hit, which rolls its save (with disadvantage if you struck from
            stealth); with the engine off, the damage roll spends it and names the save to call for. Glimmerhand: your tricks are in your spells, each once a
            short rest; <i>Vanishing Trick</i> is in the Quick action menu and turns your Stealth switch on with it.
          </li>
          <li>
            <b>Druid circles.</b> Ash: <i>Green After Fire</i> and <i>Phoenix Seed</i> work by themselves. Stone: <i>Stonefall</i> is in the Quick action menu;{' '}
            <i>Unmoved</i> works by itself. Wild Heart: pick <i>Aspect of the Wild</i> from the Quick action menu, then the aspect (or pair); Hawk's Talons adds
            a talon attack to your attacks. Hive: pick <i>Call the Swarm</i> and click where each swarm comes. Each swarm then has a <i>Use</i> entry in the
            start menu: click an enemy to sting it, a friend to feed it (Royal Jelly), or a place to move it. Swarms share spaces and are hard going for your
            enemies.
          </li>
          <li>
            <b>The Hearth Domain</b> (cleric). <i>Hearthfire</i> is in the Quick action menu: every enemy within 15 ft makes the Dexterity save.{' '}
            <i>Banked Coals</i> is an aura: you and your side within 10 ft resist fire and have +2 AC while you are conscious. <i>Hearth's Welcome</i> and{' '}
            <i>Shared Flame</i> work by themselves.
          </li>
          <li>
            <b>The Tide Domain</b> (cleric). <i>Riptide</i> is in the Quick action menu: pick <i>Pull them in</i> or <i>Push them out</i>, and every foe within
            30 ft makes the Strength save. <i>Storm Surge</i> takes everyone within 10 ft, your friends too, so step clear of them first. <i>Crashing Wave</i>{' '}
            works by itself on your first weapon hit of each turn. <i>Tidal Flats</i> is Create or Destroy Water with no slot, once a short rest, played with
            the GM.
          </li>
          <li>
            <b>The Life Domain</b> (cleric). <i>Preserve Life</i> is in the Quick action menu: one click shares the pool among your side within 30 ft, the most
            hurt (as a share of their maximum) first, a hit point at a time, none past half its maximum, never undead or constructs. <i>Blessed Healer</i> works
            by itself: a healing spell with a slot that heals someone else heals you 2 + the slot level, once a spell.
          </li>
          <li>
            <b>The monk's ki</b> is a jade gem on the turn bar. After the Attack action the Quick action menu offers a <i>Martial Arts strike</i> (one unarmed
            strike for the bonus action) and <i>Flurry of Blows</i> (1 ki and the bonus action, then two unarmed strikes, each picked in turn).{' '}
            <i>Patient Defense</i> (Dodge) and <i>Step of the Wind</i> (Dash or Disengage; no jumping) cost 1 ki and the bonus action. <i>Stunning Strike</i> is
            readied like Divine Smite: the next melee weapon hit spends the ki and asks the Constitution save, and a miss spends nothing.{' '}
            <i>Deflect Missiles</i> is an automatic reaction when a ranged weapon attack hits; a missile caught whole is thrown back for 1 ki (20/60 ft, your
            Martial Arts die). <i>Stillness of Mind</i> shows in the Quick action menu while you are charmed or frightened. At 9th level, unarmored, you run up
            walls and ledges on your turn and shallow water does not slow you.
          </li>
          <li>
            <b>Rogue, wizard, cleric and ranger.</b> <i>Reliable Talent</i> works by itself: on a skill you are proficient in, a d20 of 9 or lower counts as 10
            (the log says so). <i>Arcane Recovery</i> is picked in the rest window: on a short rest, choose spent slots whose levels add up to half your wizard
            level, once a day. A Circle of the Land druid's <i>Natural Recovery</i> works the same way, on half the druid level. <i>Divine Intervention</i> is
            in the Quick action menu and on the sheet: an action that rolls percentile dice, answered at or under your cleric level, and the GM says how;
            answered, it waits seven days (the GM gives it back by hand), otherwise a long rest. <i>Primeval Awareness</i> (Quick action menu) spends the lowest
            slot left and tells you in the log which of aberrations, celestials, dragons, elementals, fey, fiends and undead are on the map, not where or how
            many. With <i>Land's Stride</i> the map's own rough ground and shallow water cost no extra movement; ice and spell-grown plants still do.{' '}
            <i>Hide in Plain Sight</i> is in the Quick action menu out of a fight: camouflaged, your Stealth checks get +10 until you move. <i>Favored Enemy</i>{' '}
            and <i>Natural Explorer</i> stay with the GM: they are about tracking, lore and travel, not the map.
          </li>
          <li>
            <b>Ritual Casting</b> (bard, cleric, druid, wizard). Out of a fight, a spell with the ritual tag that you know or have prepared (a wizard: any in
            the spellbook, prepared or not) is cast as a ritual, with no slot: the <i>Ritual</i> chip is lit when you pick it, and a click turns it off to spend
            a slot instead. A ritual takes ten minutes more; the clock does not move by itself, so the GM moves it if that matters. Most ritual spells are
            played with the GM: their rows say <i>ritual · with GM</i>, and casting one as a ritual needs no slot ticked.
          </li>
          <li>
            <b>The School of Evocation</b> (wizard). <i>Sculpt Spells</i> works by itself: when your evocation spell asks a save of an area, creatures on your
            own side in it, you first, then the others, up to one plus the spell's level, succeed and take no damage. Foes and neutral creatures are never
            spared.
          </li>
          <li>
            <b>The other schools</b> (wizard). What needs a choice is in the Quick action menu: <i>Flicker</i>, <i>Read the Foe</i> (click the creature),
            <i>Alchemic Shift</i> (pick a change), <i>Unravel</i> (click the creature; the highest spell of 3rd level or lower that helps a foe or hurts a
            friend ends), <i>Decoy</i> (click where), <i>Bone Servant</i> (click a fallen humanoid) and <i>Puppet's String</i> (one row per creature you have
            charmed; click the one it attacks). <i>Doorstep</i> shows after your conjuration spell, and <i>Compelled Step</i> after a creature fails a save
            against your enchantment: click where to step, or where it walks, before your turn ends. <i>Swift Change</i> is a chip when you aim a transmutation
            of 1st to 3rd level: lit, no slot is spent. The rest works by itself: the abjurer's glyph (a sea-green ring where the spell was aimed), Null Field,
            Withering, Hardened Skin, Unblinking, Seen It Before, Refraction, Dazzling Shell and Volatile Summons. Null Field and Withering touch only spells:
            each time a foe's spell deals damage (each dart of Magic Missile, say), Null Field takes its bit off.
          </li>
          <li>
            <b>Druid.</b> <i>Wild Shape</i> is in the Quick action menu (a list of the beasts your level allows) and on the sheet: an action and a use. The
            token becomes the beast, with its Strength, Dexterity, Constitution, size, AC, speed, attacks and hit points; your own mind, skills and features
            stay, and you cast no spells. Damage comes off the beast's hit points first; when they run out you are yourself again and the rest falls on you.
            Changing back early is a bonus action; falling unconscious, the hours running out or a long rest end it too.
          </li>
          <li>
            <b>The Way of the Open Hand</b> (monk) shows a Flurry of Blows tile for each technique: <i>Topple</i>, <i>Push</i> or <i>Stifle</i>. The one you
            start with holds for the second strike unless you pick another. <i>Wholeness of Body</i> is in the Quick action menu, once a long rest.{' '}
            <i>Tranquility</i> wards the monk from each long rest until it attacks or casts at a foe.
          </li>
          <li>
            <b>The Way of the Iron Bell</b> (monk): each unarmed hit leaves a foe ringing, up to 3 rings, shown on its token. <i>Toll</i> in the Quick action
            menu (1 ki, no action, once a turn) strikes every ringing foe within 30 ft for 1d8 thunder a ring, and may deafen it and take its reactions.{' '}
            <i>Bronze Body</i> is a reaction, on unless you switch it off: a melee hit costs 1 ki, loses 1d10 + Wisdom of its damage, and rings that much back
            on the attacker. <i>Great Bell</i> is an action for 3 ki, once a short rest.
          </li>
          <li>
            <b>The Way of the Lantern Moth</b> (monk): open or shutter the <i>Inner Lantern</i> from the Quick action menu (a bonus action in a fight). While it
            is open it lights 15 ft around you, and a foe in that bright light has disadvantage attacking anyone but you. <i>Moth to the Flame</i> is a
            reaction, on unless you switch it off: when a foe in your light hits someone else, 1 ki darts you up to half your speed at it, with no opportunity
            attacks, and strikes it if you get within reach. <i>Flare</i> (an action, 3 ki, once a short rest) can pull foes in, blind them briefly and draw
            them to you for a minute.
          </li>
          <li>
            <b>The Way of the Serpent</b> (monk): unarmed strikes reach 5 ft further and crit on a 19 or 20, and Wisdom adds to initiative. Ready{' '}
            <i>Venom Fang</i> from the Quick action menu (no action): the next unarmed hit, once a turn, spends 1 ki for 2d6 more poison and a Constitution save
            against being poisoned until the end of your next turn. A miss spends nothing. <i>Thousand Fangs</i> (an action, 3 ki, once a short rest) strikes at
            every foe within reach, each hit venomed for no ki.
          </li>
          <li>
            <b>Sanctuary</b> (the spell, and Tranquility): a foe that tries to attack the warded creature or cast a spell at it first makes a Wisdom save. On a
            failure nothing is spent, but it cannot target that creature again this turn, so it must pick someone else. Spells that fill an area are not
            stopped. The ward ends when the warded creature attacks or casts at a foe.
          </li>
          <li>
            <b>Slow Fall</b> (monk) has no falling to soften here, so it lands you on your feet instead: when a foe would knock you prone, your reaction keeps
            you standing. It is an automatic reaction, switched off under Reactions. <b>Ki-Empowered Strikes</b> has no magic resistance to overcome either:
            your unarmed strikes ignore resistance to bludgeoning damage.
          </li>
          <li>
            <b>The barbarian's Rage</b> is a bonus action with its uses as a red gem on the turn bar. While it lasts (a minute) Strength melee weapon hits deal
            more, bludgeoning, piercing and slashing are resisted, Strength checks and saves have advantage, and no spells are cast. It dies down at the end of
            a turn in which you neither attacked a foe nor took damage; <i>the turn you start it counts</i>, so it never fizzles at once. <i>Reckless Attack</i>{' '}
            is a free switch before your first attack of a turn. <i>Relentless Rage</i> asks its Constitution save by itself when you drop to 0 while raging.
            With <i>Feral Instinct</i>, a surprised barbarian who has a rage left rages at once and plays the turn. The Berserker's <i>Frenzy</i> is picked as
            you rage; its toll is disadvantage on ability checks until a long rest (eight hours of game time), in place of a level of exhaustion.{' '}
            <i>Intimidating Presence</i> frightens until your next turn starts; use it again to keep it up.
          </li>
          <li>
            <b>The Path of the Stormborn</b> (barbarian) is Graywatch's own, all lightning and all while raging. <i>Living Conductor</i>: you resist lightning
            and thunder, and a creature within 5 ft that hits you in melee takes your Rage bonus in lightning. <i>Arc Strike</i>: once a turn, a melee weapon
            hit leaps on to the nearest other foe within 10 ft of the target for 1d6 lightning (1d8 at 10th). At 6th, <i>Ride the Lightning</i>: a bonus action
            flash of up to 15 ft with no opportunity attacks, and foes beside the landing make a Dexterity save or take 1d6 lightning. At 10th,{' '}
            <i>Eye of the Storm</i>: once on each of your turns, free, a bolt on a creature within 30 ft (Dexterity save, 2d8 lightning, half on a success).
          </li>
          <li>
            <b>The Path of the Siegebreaker</b> (barbarian) is Graywatch's own: the ram and the wall. <i>Long Haft</i>: 5 ft more reach with a two-handed
            weapon. <i>Battering Ram</i>: once a turn while raging, a heavy melee weapon hit drives a creature no bigger than Large 10 ft straight back on a
            failed Strength save; slammed into a wall or another creature, both take 1d6 bludgeoning and fall prone. Switch it off among your automatic
            reactions when you would rather keep a foe in reach. At 6th, <i>Hold the Breach</i>: raging, nothing pushes, pulls or knocks you down, and enemies
            within 10 ft of you move at half speed (Graywatch's stand-in for difficult ground around you). At 10th, <i>Earthshaker</i>: an action while raging,
            every other creature within 10 ft, friend or foe, makes a Strength save (2d8 thunder and prone, half on a success), and the ground there is
            difficult terrain until your next turn.
          </li>
          <li>
            <b>The Path of the Sunforged</b> (barbarian) is Graywatch's own: the rage as the noon sun. <i>Noon Heat</i>: raging, you resist fire, shine like a
            torch, and an enemy that starts its turn beside you takes your Rage bonus in fire. <i>Sunstrike</i>: once a turn, a melee weapon hit sets the target
            glowing until your next turn starts; invisibility does not hide it, and the next attack roll against it has advantage. At 6th, <i>Dawnbreak</i>: as
            you start raging, you and your allies within 10 ft gain temporary hit points equal to your barbarian level. At 10th, <i>Solar Flare</i>: once a
            rage, a bonus action; every enemy within 15 ft makes a Constitution save (2d8 radiant and blinded until the end of its next turn, or half).
          </li>
          <li>
            <b>The Oath of the Radiant Star</b> (paladin, which replaces the Oath of the Lighthouse) is Graywatch's own. <i>Illuminated Bulwark</i>: while
            conscious you can't be pushed, pulled or knocked prone against your will. Channel Divinity gives <i>Nova</i> (an action: each foe within 10 ft makes
            a Constitution save, 2d8 + your paladin level radiant and blinded until the end of your next turn, half and not blinded on a success) and{' '}
            <i>Guiding Star</i> (an automatic reaction, switchable under Reactions: when an ally within 30 ft misses an attack that your Charisma modifier plus
            proficiency bonus would turn into a hit, it hits and deals 1d8 more radiant). At 7th level the <i>Aura of Gravity</i> halves the speed of foes that
            start their turn within 10 ft of you (30 ft at 18th).
          </li>
          <li>
            <b>The Oath of Thorns</b> (paladin) is Graywatch's own. <i>Scourged Zeal</i>: once you're hurt, your melee weapon hits deal 1d6 more piercing until
            the end of your next turn. Channel Divinity gives <i>Offering of Blood</i> (an action: you take your paladin level in piercing damage, never below 1
            hit point, and every ally within 30 ft regains that much) and <i>Bear Their Wounds</i> (an automatic reaction, switchable under Reactions: when an
            ally within 30 ft takes damage, you take it instead, through your own resistances). At 7th level the <i>Aura of Vigil</i> pricks foes that start
            their turn within 10 ft of you for your Charisma modifier in piercing, and the dying near you roll death saves with advantage.
          </li>
          <li>
            <b>The Shackled Knight</b> (paladin, which replaces the Oath of the Broken Chain) is Graywatch's own: a knight who broke their oath and kept its
            chains. <i>Weight of the Vow</i>: once a turn, a melee weapon hit deals 1d6 more necrotic and takes 10 ft off the target's speed until the end of
            its next turn. Channel Divinity gives <i>Binding Chain</i> (a bonus action: a creature within 30 ft makes a Strength save or is dragged up to 15 ft
            toward you and restrained until the end of its next turn) and <i>Forsworn Strength</i> (an action: 1d8 more necrotic on your weapon hits for a
            minute, and temporary hit points equal to your paladin level). At 7th level the <i>Aura of Shackles</i> stops foes within 10 ft of you from
            regaining hit points, and you and your allies there resist necrotic.
          </li>
          <li>
            <b>The fighter's own subclasses</b> (the Executioner, the Defender, the Sigil Knight and the Fletchwarden) are Graywatch's own, and replace the
            Gladiator, the Bulwark and the Skirmisher. Characters stop at 12th level, so each gains its features at 3rd, 7th and 10th.
          </li>
          <li>
            <b>The Executioner</b> (fighter). <i>Grim Tally</i>: each melee weapon hit marks a foe, and later hits on it deal 1d4 more for each mark already
            there, up to your proficiency bonus; the marks last the fight. <i>Heavy Hand</i>: once a turn, a melee weapon hit deals your proficiency bonus more.
            At 7th, <i>Cleave</i>: once a turn, a crit or a kill gives you a free strike at the nearest other foe in reach (a kill passes on the slain foe's
            marks), and a kill's <i>Momentum</i> gives you 10 ft more movement and no opportunity attacks for the rest of the turn. At 10th,{' '}
            <i>Finishing Blow</i>: against a foe below half its hit points, your melee weapon hits deal one more weapon die and crit on a 19. <i>Reap</i>: once
            a turn, a hit that leaves a foe at 20 hit points or fewer makes it save (Constitution) or drop to 0; with three marks on it, no save.
          </li>
          <li>
            <b>The Defender</b> (fighter). <i>Shieldwall</i>: you and your allies within 5 ft of you have +2 AC. <i>Anchor</i>: foes within 5 ft of you move at
            half speed (Graywatch's stand-in for difficult ground). At 7th, <i>Shield Bash</i>: a bonus action, a foe within 5 ft makes a Strength save or is
            driven 10 ft back and knocked prone; <i>Immovable</i>: nothing pushes, pulls or knocks you prone, and you have advantage on saves against being
            frightened. At 10th, <i>Shared Wounds</i>: half the damage an ally within 10 ft takes comes to you instead, through your own resistances.{' '}
            <i>Last Stand</i>: once a long rest, a drop to 0 holds at 1, and until the end of your next turn foes within 30 ft can attack no one but you.
          </li>
          <li>
            <b>The Sigil Knight</b> (fighter). A bonus action (free out of a fight) kindles one of four sigils; kindling another past your limit (one, two at
            10th) lets the oldest go dark in a 5-ft burst (10 ft at 7th): foes there make a Dexterity save, 2d6 of its element or half. A lit sigil adds 1d4 of
            its element to your weapon hits, and more: <i>Ember</i> (fire) burns a melee attacker that hits you for 1d4; <i>Rime</i> (cold) slows foes beside
            you to half speed, and a hit takes 10 ft off the target's speed; <i>Storm</i> (lightning) gives you 10 ft more speed, and a hit stops the target's
            reactions until its next turn; <i>Quake</i> (thunder) gives you +1 AC and keeps you from being moved, and a hit shoves the target 5 ft.
          </li>
          <li>
            <b>The Fletchwarden</b> (fighter). <i>Marked Shafts</i>: twice your proficiency bonus a short rest, once a turn, nock a marked shaft (a free choice
            on the turn bar) for your next bow or crossbow shot: +1d8, and <i>Ricochet</i> (the arrow bounces, hit or miss, to the nearest other foe within 20
            ft, with a new roll), <i>Skewer</i> (the same roll against every other creature along a 60-ft line, friends included), <i>Stake</i> (a hit pins the
            target at speed 0 until it pulls free with its action and a Strength check; a miss makes the square difficult ground for a minute) or <i>Flare</i>{' '}
            (the d8 is radiant; foes within 10 ft of the arrow make a Constitution save or are blinded until the end of their next turn, and the spot is lit 20
            ft round for a minute, where nothing invisible goes unseen). <i>Nock and Loose</i>: after the Attack action, a bonus-action bow shot without your
            ability modifier on its damage. At 7th, <i>Waymarks</i>: marked arrows stay on the map for a minute, and a bonus action links two within 30 ft as a{' '}
            <i>Tripwire</i> (a foe crossing it takes 2d6 piercing and makes a Dexterity save or falls prone) or a <i>Tether</i> (a creature its stake pins can't
            go more than 15 ft from the other waymark, even once free); with no marked shafts left, you get two back as a fight starts. At 10th,{' '}
            <i>Storm of Shafts</i>: an action, one attack roll against every foe within 30 ft of a creature you pick; and the <i>Fated Shaft</i>: once a short
            rest, a shot that cannot miss, strikes as a critical hit and carries two marked shots.
          </li>
          <li>
            <b>Opportunity attacks</b> stay as in the rules; each character can be set to ask, always strike or never strike.
          </li>
          <li>
            <b>Shield</b> is cast with your reaction <i>whenever you choose</i>, on anyone's turn, before an attack rather than after it hits (it can't undo a
            roll already made): +5 AC until the start of your next turn.
          </li>
          <li>
            <b>Shimmery Barbs</b> (2nd level, a Graywatch spell for bards, sorcerers and wizards) is also cast with your reaction whenever you choose: the
            creature's next attack roll has advantage, and the next attack roll against it has disadvantage.
          </li>
          <li>
            Reaction spells are in the Quick action menu's <b>Reactions</b>, on your turn or anyone else's.
          </li>
        </ul>
      ),
    },
    {
      id: 'stealth',
      title: 'Stealth',
      body: (
        <>
          <p>
            <b>The idea.</b> Whether someone is hidden depends on light, cover, noise, who is looking and where, and what they did last turn. A computer can
            only guess at that, and in many video games hiding is the rule that breaks the game. So Graywatch does not judge hiding at all. The GM and the
            player agree that a creature is unseen, and the engine carries out what follows. The table makes the ruling; the engine does the dice.
          </p>
          <p>
            <b>How it works.</b> A creature with something that depends on stealth (Sneak Attack, so far) has a <b>Stealth</b> switch in its Quick action menu
            and, on its turn, on the bar at the map's foot (an eye struck through). Press it when the table agrees: it is free, at any time, on anyone's turn,
            and the GM can press it too. While it is on, the creature shows a <i>Stealth</i> effect, and the next thing that depends on stealth assumes it
            holds:
          </p>
          <ul>
            <li>
              The next attack roll, a weapon's or a spell's, has advantage, and it earns Sneak Attack even if a disadvantage cancels that advantage. Sorting out
              those cases (does the fire light you up, are you too close) is the GM's ruling, not the engine's.
            </li>
            <li>
              That first attack ends stealth, hit or miss. Nothing else does: moving, casting or being seen are for the table to call, and the switch can be
              turned off by hand. If the table agrees you are still hidden, turn it on again.
            </li>
            <li>
              Stealth does nothing else: it costs no action, rolls no Stealth check, and gives no defence. Roll the check yourself if the GM asks for one
              (Graywatch's rogue features that care about stealth will read the same switch).
            </li>
          </ul>
          <p>
            <b>Rogues.</b> <i>Cunning Action</i> is reshaped around the switch: Hide is the Stealth switch itself, and Dash and Disengage cost nothing (the
            small buttons by the turn pips, once a turn each), so nothing is counted. A Thief's <i>Fast Hands</i> is a second bonus action: once the first is
            spent, the bonus pip lights up; click it to have it back, once a turn, for Sleight of Hand, thieves' tools, Use an Object or any other bonus action.
          </p>
          <p>
            Monsters get the switch only when they have something it would settle. In standard fifth edition, hiding takes an action and a Stealth check, and an
            attack from hiding has advantage and reveals you; Graywatch keeps the outcome and leaves the judging to the people.
          </p>
        </>
      ),
    },
    {
      id: 'darkvision',
      title: 'No darkvision (an experiment)',
      body: (
        <>
          <p>
            Characters do not see in the dark, whatever their race or lineage: in the dark, everyone needs a light. Where a race or lineage would have given
            darkvision, it gives <b>Dark-Adapted Eyes</b> instead: advantage on saving throws against being blinded. Sheets show it among the race's traits, and
            the engine rolls those saves with advantage.
          </p>
          <p>
            Only races and lineages change. Monsters keep their darkvision, and so do spells, class features and magic that grant it. In standard fifth edition,
            many races see 60 ft (some 120 ft) in darkness as if it were dim light.
          </p>
        </>
      ),
    },
    {
      id: 'lay-on-hands',
      title: 'Lay on Hands, counted in touches',
      body: (
        <p>
          A paladin lays on hands once per paladin level between long rests. Each touch (an action) heals up to the character level plus the Wisdom and Charisma
          modifiers, or cures one poison or disease: a 2nd-level paladin with Wisdom 12 and Charisma 16 heals up to 6, twice a day. In standard fifth edition it
          is a pool of five hit points a paladin level, spent a hit point at a time, and a cure costs 5 from it.
        </p>
      ),
    },
    {
      id: 'weapons',
      title: 'Weapons and hands',
      body: (
        <ul>
          <li>
            <b>Changing what is in your hands is free</b>: no action and no object interaction.
          </li>
          <li>
            <b>Unarmed strikes</b> need an empty hand: with weapons in both hands, there is none to make. Monks are the exception.
          </li>
          <li>
            <b>A two-handed weapon</b>, of any kind, leaves no hand for a shield: the shield gives no AC while it is held.
          </li>
          <li>
            <b>Two-weapon fighting:</b> attacking with a light weapon in each hand sends the off-hand attack (your bonus action) straight after the main one.
            The crossed-blades switch by your weapons turns that off.
          </li>
          <li>
            <b>Weapon effects</b> belong to a kind of weapon, so every weapon of that kind has them. Each shows beside its weapon's attack on your sheet and in
            the Quick action menu, with a pip for its use. You need the weapon in hand and proficiency with it. Each effect has one use, however many weapons
            carry it, and it comes back on a short rest. The use is spent only when the effect goes off: backing out spends nothing. <b>House rule:</b> an
            effect that takes an action counts as one attack of your Attack action, so Extra Attack still gives you the rest.
            <ul>
              <li>
                <i>Overdraw</i> (bows, crossbows, slings): one shot at −3 to hit; a hit deals more of the weapon's own damage (hand crossbow or sling +3,
                shortbow or light crossbow +6, longbow +8, heavy crossbow +12), not doubled on a critical hit.
              </li>
              <li>
                <i>Parry</i> (rapier) and <i>Defensive Stance</i> (quarterstaff): a bonus action on your turn, +2 AC until the start of your next turn.
              </li>
              <li>
                <i>Measured Strike</i> (longsword, battleaxe): +2 to hit, and nothing gives it disadvantage.
              </li>
              <li>
                <i>Pierce Armor</i> (war pick): +2 to hit and 1d6 more damage. <i>Thump</i> (club): 1d4 more damage.
              </li>
              <li>
                <i>Crushing Blow</i> (maul, warhammer, greatclub): 1d8 more damage and the target driven 10 ft back.
              </li>
              <li>
                <i>Sweep</i> (glaive, halberd, pike): a Strength save (DC 8 + proficiency + Strength) or prone. <i>Trip</i> (whip): a humanoid falls prone, no
                save.
              </li>
              <li>
                <i>Twist the Blade</i> (dagger, sickle): 1d6 more damage, and 1d4 more at the start of the target's next turn.
              </li>
              <li>
                <i>Rattle</i> (mace, morningstar, flail): the target's next attack roll before the end of its next turn has disadvantage.
              </li>
              <li>
                <i>Flourish</i> (shortsword, scimitar): a bonus action on your turn; your next 10 ft of movement provokes no opportunity attacks, and your next
                attack roll this turn has +2.
              </li>
              <li>
                <i>Quick Throw</i> (dagger, handaxe, light hammer, javelin, dart): a bonus action, the weapon thrown at a target in its range, without your
                ability modifier on its damage. Pick it, then click the target.
              </li>
              <li>
                <i>Cleave</i> (greatsword, greataxe): one swing at two creatures side by side, both in reach. Pick it, click the first, then the second. Each
                gets its own roll to hit, and a hit deals the damage dice without your ability modifier.
              </li>
              <li>
                <i>Brace</i> (spear, trident): a bonus action on your turn. Until the start of your next turn, each foe that moves into your reach takes your
                weapon's damage, once each: no roll to hit, and no reaction spent.
              </li>
            </ul>
          </li>
          <li>
            <b>Magic weapons and armor</b> are made, not picked from a list: the gear beside an inventory row adjusts one weapon, armor or shield (taken from
            its stack): a bonus to hit and damage, or to AC, a name of its own, and for a weapon its <i>brands</i>. <i>Bane</i>: more damage against up to four
            kinds of creature. <i>Elemental</i>: fire, cold, lightning, acid or thunder on every hit. <i>Holy Avenger</i>: 2d10 radiant against fiends and
            undead, and while it is in hand you and your side within 10 ft (30 ft for a 17th-level paladin) have advantage on saves against magic.{' '}
            <i>Vicious</i>: 7 more on a natural 20. <i>Life-stealing</i>: on a natural 20, 3d6 necrotic (not on constructs or undead) and as many temporary hit
            points. <i>Wounding</i>: once a turn a hit leaves a wound; at the start of its turn the target takes 1d4 necrotic for each, then a DC 15
            Constitution save closes them all. <i>Swift</i>: one more attack with it as a bonus action. <i>Defending</i>: once on your turn (the Defending tile)
            move some of its bonus from its attacks to your AC until your next turn. Armor brands: <i>Adamantine</i> (critical hits on you are plain hits),{' '}
            <i>Mithral</i> (no Strength needed, no disadvantage on stealth), <i>Resistance</i> (to one damage type). Shield brand: <i>Arrow-catching</i> (+2 AC
            against ranged attacks while in use). A Holy Avenger is a longsword +3 with that brand; a scimitar of speed a scimitar +2, Swift. A weapon that
            comes back when thrown needs no brand: thrown weapons are never used up here. Attunement is left to the GM. Made plain again, the item goes back on
            its stack.
          </li>
        </ul>
      ),
    },
    {
      id: 'spells',
      title: 'Spells',
      body: (
        <ul>
          <li>
            <b>Slow</b> is simpler: a slowed creature has −2 AC, −2 on Dexterity saves, −2 to hit, and no reactions.
          </li>
          <li>
            <b>Globe of Invulnerability</b> moves with its caster instead of staying where it was cast. A spell of 5th level or lower (higher with a higher
            slot) cast from outside does nothing to anyone inside it, and an area reaching in from outside, a beam or another's aura, stops at its edge.
          </li>
        </ul>
      ),
    },
    {
      id: 'characters',
      title: 'Characters',
      body: (
        <ul>
          <li>
            <b>Racial ability bonuses</b> can go on whichever abilities you like.
          </li>
          <li>
            <b>Wider critical hits stack:</b> each feature or feat that widens your critical range widens it by its own amount, rather than only the best one
            counting.
          </li>
          <li>
            <b>Free feats:</b> a campaign may give a feat at levels its GM chooses, on top of the class's own improvements.
          </li>
        </ul>
      ),
    },
    {
      id: 'monsters',
      title: 'Monsters',
      body: (
        <ul>
          <li>
            <b>Their health is told, not shown:</b> players see no hit point bar or numbers on a monster, only how it looks when they point at it, from
            &ldquo;not a scratch on it&rdquo; to &ldquo;barely on its feet&rdquo;.
          </li>
        </ul>
      ),
    },
    {
      id: 'terrain',
      title: 'Terrain',
      body: (
        <ul>
          <li>
            <b>Higher ground:</b> a ranged weapon attack from higher ground gets +2 to hit for each level above the target.
          </li>
          <li>
            <b>Ice:</b> a creature crossing it makes a DC 10 Dexterity save for every 5 ft it moves, or falls prone.
          </li>
          <li>
            <b>Harmful ground</b> the GM lays (fire, acid, lava, webs, poison gas) acts when a creature comes onto it or starts a turn on it, at most once a
            turn. Lava deals 6d10 fire damage, burning ground 1d10, acid 2d6, unless the GM changes it.
          </li>
          <li>
            <b>Ground that slows</b> does not add up: where two kinds overlap, the slower one counts.
          </li>
        </ul>
      ),
    },
  ],
};

/* The five stops along the spectrum, drawn at the top of the Play styles guide. */
const STOPS = [
  { id: 'by-hand', name: 'All by hand', line: 'Engine off; your dice, your rulings' },
  { id: 'press', name: 'Roll or enter', line: 'Engine on; game dice, or enter real dice' },
  { id: 'server', name: 'The server rolls', line: 'Engine on; every roll made at once' },
  { id: 'mixed', name: 'Mix and switch', line: 'Each player, each scene, as it suits' },
] as const;

function Spectrum() {
  return (
    <div className="help-spectrum" aria-label="From all by hand to fully assisted">
      <div className="help-spectrum-ends">
        <span>The table keeps the rules</span>
        <span>Graywatch keeps the rules</span>
      </div>
      <div className="help-spectrum-bar" />
      <ol>
        {STOPS.slice(0, 3).map((x, i) => (
          <li key={x.id} style={{ left: `${(i / 2) * 100}%` }}>
            <a href={helpHref('play-styles', x.id)}>
              <b>{x.name}</b>
              <span>{x.line}</span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

const PLAY_STYLES: HelpGuide = {
  slug: 'play-styles',
  title: 'Play styles: how much the engine does, and why',
  blurb:
    'The thinking behind the engine: from every die rolled by hand to Graywatch keeping all the rules, who each way suits, and why big fights want the help.',
  sections: [
    {
      id: 'spectrum',
      title: 'The idea',
      body: (
        <>
          <p>
            A tabletop game has two kinds of work in it. One is <b>judgement</b>: what the monsters want, how the world answers, whether a clever plan should
            work, what makes a good story. The other is <b>bookkeeping</b>: adding bonuses, keeping initiative in order, counting hit points, remembering that a
            spell ends at the top of someone's next turn. Only people can do the first. The second is necessary, but it is nobody's favourite part, and the more
            people and monsters there are, the more of the evening it eats.
          </p>
          <p>Graywatch is built on a few beliefs about that split:</p>
          <ul>
            <li>
              <b>The computer should take the bookkeeping, never the judgement.</b> The engine carries out the rules as written (or as our{' '}
              <See guide="house-rules" section="why">
                house rules
              </See>{' '}
              say) so that the people at the table can spend their attention on each other and on the game.
            </li>
            <li>
              <b>The GM always has the last word.</b> Whatever the engine did, the GM can change it: hit points, positions, conditions, whose turn it is, or the
              whole engine, switched off for a moment and back on.
            </li>
            <li>
              <b>The table decides how much help it wants.</b> Rolling a real die is part of the fun for many players, and the rules are part of the fun for
              many GMs. Nobody should have to give that up to play here. So help comes in steps, not all or nothing, and each step can be chosen per campaign,
              per player and per scene.
            </li>
            <li>
              <b>Where judgement and rules meet, people rule and the engine carries it out.</b> Some rules hang on a judgement the map can't make, such as
              whether a rogue is hidden. There Graywatch asks for the decision, not the facts: a switch the table agrees to press (see{' '}
              <See guide="house-rules" section="stealth">
                Stealth
              </See>
              ), after which the engine rolls the right dice and keeps the bookkeeping, engine on or off.
            </li>
            <li>
              <b>Nothing is locked in.</b> Moving along the line never changes your maps, characters or campaigns, so a group can start by hand and lean on the
              engine more as fights grow, or the other way round.
            </li>
          </ul>
          <Spectrum />
          <p>
            In practice two settings set where you are. <b>The rules engine</b> (the map screen's top bar) says whether Graywatch carries out the rules at all.{' '}
            <b>Who rolls</b> (campaign settings, each player's account, and the dice icon on the map's top bar) says, kind by kind, whose hand is on the dice:
            attack rolls, saving throws, ability checks, initiative and spell damage. The stops below are the common places to stand.
          </p>
        </>
      ),
    },
    {
      id: 'feel',
      title: 'Tabletop feel or computer-game feel',
      body: (
        <>
          <p>
            Where you stand on the line changes more than who rolls the dice. It changes what the evening feels like, and neither end is better: they are
            different games.
          </p>
          <table className="help-table">
            <thead>
              <tr>
                <th />
                <th>Tabletop feel</th>
                <th>Computer-game feel</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>The dice</th>
                <td>In your hand; everyone leans in to see what came up</td>
                <td>Rolled the moment you act; the result is already on the map</td>
              </tr>
              <tr>
                <th>The rules</th>
                <td>Talked through, looked up, sometimes bent; the GM rules on the edge cases</td>
                <td>Carried out the same way every time; what the sheet says is what happens</td>
              </tr>
              <tr>
                <th>The pace</th>
                <td>Unhurried; the talk between rolls is part of the game</td>
                <td>Brisk; a turn is a decision and a click, and the next player is up</td>
              </tr>
              <tr>
                <th>The GM</th>
                <td>Referee, rules lawyer and storyteller at once</td>
                <td>Storyteller and the monsters' mind; the referee's work is done for them</td>
              </tr>
              <tr>
                <th>Surprises</th>
                <td>Anything can be tried, and the GM decides how it goes</td>
                <td>What the engine knows works at once; the rest is for the GM to rule, engine off</td>
              </tr>
              <tr>
                <th>Feels like</th>
                <td>Friends round a table with a map between them</td>
                <td>A tactics game with a person running the world</td>
              </tr>
            </tbody>
          </table>
          <p>
            Most groups end up somewhere in the middle, and many move along the line in a single session: tabletop feel for the conversation in the tavern,
            computer-game feel for the ambush on the road. The engine switch and the roll settings are there so you can have both without changing tools.
          </p>
        </>
      ),
    },
    {
      id: 'by-hand',
      title: 'All by hand',
      body: (
        <>
          <p>
            <b>Engine off.</b> The map, tokens, fog and character sheets are all there, but Graywatch resolves nothing. Players roll their own dice (or press
            the sheet's buttons to roll in the log); you say what hits, change hit points, and rule on every spell. See{' '}
            <See guide="gm" section="engine">
              The rules engine
            </See>{' '}
            for what changes exactly.
          </p>
          <h3>Who it suits</h3>
          <ul>
            <li>Groups who play round a real table with the map on a screen, and want their own dice.</li>
            <li>GMs who like to improvise rules, bend them for drama, or run a system variant of their own.</li>
            <li>Players who come for story and character more than tactics.</li>
          </ul>
          <h3>Good for</h3>
          <p>
            Intrigue and roleplay-heavy campaigns, theatre-of-the-mind scenes, chases, puzzles, and the odd moment the rules don't fit. It works best with a
            handful of players and small fights: every number is yours to track.
          </p>
        </>
      ),
    },
    {
      id: 'press',
      title: 'Roll or enter your dice',
      body: (
        <>
          <p>
            <b>Engine on, players roll.</b> When an attack, a save or a check is theirs, the player gets a prompt: Use game dice, and Graywatch rolls then, in
            front of everyone; or roll real dice, enter what came up (a box for each die, or for damage the total) and press Use my dice. Damage from more than
            one source (the weapon and Sneak Attack, say) comes a row each, named, and the rows add up. Either way Graywatch does the rest: adds the bonuses,
            compares with the target's armour or the save's difficulty, applies the damage, and moves the turn along. The moment of rolling stays the player's,
            with none of the sums. Where the GM turns entered dice off, the prompt has just the roll button.
          </p>
          <h3>Who it suits</h3>
          <ul>
            <li>Online groups who still want the suspense of "is it going to hit?" to belong to the player.</li>
            <li>Players who won't give up their lucky dice, but are happy not to do the sums.</li>
            <li>Newcomers: the sheet shows what is rolled and why, and they learn the rules by watching them play out.</li>
          </ul>
          <h3>Good for</h3>
          <p>
            Most campaigns, most of the time: dungeon crawls, tactical fights, and long campaigns where the group wants to keep momentum without losing the feel
            of rolling.
          </p>
        </>
      ),
    },
    {
      id: 'server',
      title: 'The server rolls',
      body: (
        <>
          <p>
            <b>Engine on, everything rolled at once.</b> No prompts: an attack resolves the moment it is made, a fireball's saves are rolled for every creature
            caught in it, and initiative is set the instant combat starts. (Monsters and other creatures you run always roll this way, whatever the players
            choose.)
          </p>
          <h3>Who it suits</h3>
          <ul>
            <li>Tactical players who care about where to stand and what to cast, not about the dice.</li>
            <li>Groups short on time, or playing at a pace where each turn should take seconds.</li>
          </ul>
          <h3>Good for</h3>
          <p>
            Big battles, sieges and hordes, one-shots and convention tables, and play-by-post or drop-in games where a player may not be there to press a
            button.
          </p>
        </>
      ),
    },
    {
      id: 'mixed',
      title: 'Mix and switch',
      body: (
        <>
          <p>The stops aren't a choice made once for the whole campaign:</p>
          <ul>
            <li>
              <b>Each player chooses</b> where the campaign leaves it to them: one gets a prompt (the game dice, or their own), another lets the server roll.
            </li>
            <li>
              <b>Each kind of roll</b> can differ: players roll their own saves and initiative, say, while spell damage is rolled at once.
            </li>
            <li>
              <b>You can switch for a scene:</b> the dice icon on the map's top bar can take players' rolls off (the server rolls everything) or take entered
              dice away, for a big fight; turn it back for the next scene.
            </li>
            <li>
              <b>The engine can go off and on again</b> for one moment (a collapsing bridge, a ruling of your own) and pick up from the map as it stands.
            </li>
          </ul>
          <p>
            Pathfinding and free hand stand apart from the engine, on or off: pathfinding off lets every move go in a straight line, and free hand lets you put
            any token anywhere. See{' '}
            <See guide="gm" section="pathfinding">
              Pathfinding off
            </See>{' '}
            and{' '}
            <See guide="gm" section="free-hand">
              Free hand
            </See>
            .
          </p>
        </>
      ),
    },
    {
      id: 'scale',
      title: 'Bigger fights, bigger tables',
      body: (
        <>
          <p>
            By hand, the work of a fight grows with every creature in it, and most of that work lands on the GM. A round with five characters and fifteen
            goblins is twenty turns of initiative to keep in order, twenty sets of hit points, and every effect that starts, ends or wants a save on someone's
            turn. With the engine on, that housekeeping is Graywatch's:
          </p>
          <table className="help-table">
            <thead>
              <tr>
                <th>By hand, the GM tracks…</th>
                <th>With the engine on</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Initiative order, whose turn it is, who was surprised</td>
                <td>Rolled, sorted and moved on; the bar at the top shows it</td>
              </tr>
              <tr>
                <td>Every creature's hit points, temporary hit points, death saves</td>
                <td>Applied as damage lands; the token's bar shows it (on monsters, to the GM only)</td>
              </tr>
              <tr>
                <td>Conditions, concentration, spells that last a minute</td>
                <td>Started, checked and ended on time; badges on the tokens</td>
              </tr>
              <tr>
                <td>An area spell's saves for every creature in it</td>
                <td>Rolled for each, damage halved or not, in one go</td>
              </tr>
              <tr>
                <td>Movement, difficult ground, who provokes an opportunity attack</td>
                <td>Paths priced as they are drawn; reactions offered when due</td>
              </tr>
              <tr>
                <td>Spell slots and uses of features</td>
                <td>Spent and restored with rests, shown as pips</td>
              </tr>
            </tbody>
          </table>
          <p>
            What is left for the GM is the part only a person can do: what the monsters want, how the world answers, and the rulings that make a story. That is
            what lets one GM run a fight with dozens of creatures, or a table of seven or eight players, at a pace where nobody waits long for their turn.
          </p>
          <h3>A rough guide</h3>
          <table className="help-table">
            <tbody>
              <tr>
                <th>A few players, small fights, story first</th>
                <td>All by hand, or Roll or enter, with real dice</td>
              </tr>
              <tr>
                <th>A regular group, mixed play</th>
                <td>Roll or enter, with each player's own choice</td>
              </tr>
              <tr>
                <th>Large battles, many players, one-shots</th>
                <td>The server rolls, at least for the fight</td>
              </tr>
              <tr>
                <th>Drop-in or play-by-post</th>
                <td>The server rolls, so nobody holds the game up</td>
              </tr>
            </tbody>
          </table>
        </>
      ),
    },
  ],
};

export const GUIDES: HelpGuide[] = [PLAYER_GUIDE, PLAY_STYLES, GM_GUIDE, HOUSE_RULES];
