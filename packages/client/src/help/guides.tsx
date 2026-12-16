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
              file (see <a href="/map-format.html">the map format</a>). Each map you add becomes a scene of the campaign, with its own tokens, fog and clock.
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
            <b>Discord (optional).</b> If your table talks on Discord, the game can post there. Beside <b>Open to players</b> at the top of the campaign page,
            the cog by <b>Discord</b> opens its settings: in Discord, open the channel's settings, then <b>Integrations → Webhooks → New Webhook</b>, copy its
            URL and paste it in. Then pick what goes: chat, dice rolled by hand, attack rolls, saves, damage and healing, spells, conditions, turns, combat, and
            everything else, each on its own. The lines read as the game's log, as players see it (secret rolls and hidden creatures never go); chat goes under
            the speaker's character and its picture. The Discord lamp is lit while it posts: click it to pause. With chat going to Discord, the game's log hides
            it; anyone can tick <b>Show chat</b> above the log to see it there too.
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
              <b>Right-click</b> a token or the ground for everything that can be done there: attacks, spells, conditions, effects, encounters, moving and
              removing.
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
                <td>Players cannot move their tokens; you still can. For cut scenes, traps about to spring, and “wait, everyone stop”.</td>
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
              <b>Moves</b> go straight where they are put, anywhere, at any time: no turns, no speed, no walls, no opportunity attacks. (Pathfinding, free hand
              and the clock are greyed out: they belong to the engine.)
            </li>
            <li>
              <b>Attacks</b> are dice by hand: the sheet's attack buttons roll to hit, with advantage or disadvantage if you choose, and roll damage, doubled
              for a critical. Nothing is taken off anyone's hit points until you or the player adjust them.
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
            With the engine on but pathfinding off, every token, players' too, goes in a straight line to where it is dropped, through walls and creatures. In
            combat the move still costs its straight-line distance against the creature's speed, but it provokes no opportunity attacks. Everything else
            (attacks, spells, turns, time) is still the engine's.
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
          again. It is not available with the engine off, when every move is free anyway.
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
              <b>Start combat</b> rolls initiative for everyone in it and the fight begins. The initiative strip runs across the top of the map: the creature
              whose turn it is stands out, and pointing at one lights its token up on the map.
            </li>
            <li>
              <b>Run your monsters</b> on their turns: drag to move (and onto an enemy to attack), or right-click for attacks and spells. Players do the same
              with their characters and end their own turns.
            </li>
            <li>
              <b>In the roster:</b> type a new initiative, or use the up and down arrows, to move someone in the order. The other icons under each name (hover
              for their words): a monster's attitude (enemy, neutral, friendly) and the player who runs it; the eye hides it from the players or reveals it; ▶
              gives it the turn. To take a creature out of the fight, or bring in one that joins late, untick or tick it in <b>Edit roster</b>.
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
              <b>Automatic reactions</b> (Uncanny Dodge, the Protection fighting style and the like) happen by themselves when the reaction is free and the
              switch for them is on; monsters always use theirs. See{' '}
              <See guide="house-rules" section="reactions">
                House rules
              </See>
              .
            </li>
            <li>
              <b>Saving throws:</b> monsters' saves are rolled at once. Players press <b>Roll</b> on their save (the server rolls the die).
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
      id: 'maps',
      title: 'Maps: heights, lights and doors',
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
              <b>Lights:</b> right-click the ground to place a torch, lamp or the like. Right-click a light to douse or light it (players can too), move it or
              remove it. Players carry their own light from their token's right-click menu.
            </li>
            <li>
              <b>Maps</b> in the Library (<a href="#/maps">Maps</a>) are kept apart from any campaign: edit their walls, doors, heights and lights there, and
              download them as files. A new scene starts from the map as it is; scenes already open keep their own copy.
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
          <p>Every campaign plays with these rules for now; a page to change them is on the way.</p>
          <table className="help-table">
            <tbody>
              <tr>
                <th>New characters</th>
                <td>Approved by the GM before they play. Ability scores by standard array, point buy or rolling; first level.</td>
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
                <td>Players see how hurt a monster looks (“bloodied”), not its numbers.</td>
              </tr>
              <tr>
                <th>Players' saves</th>
                <td>Rolled when the player presses Roll; a prompt waits up to a minute.</td>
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
            Uncanny Dodge halves the damage of a hit, the Protection fighting style (with a shield) puts an attack on an ally within 5 ft at disadvantage, and
            Graywatch's own guard features do the like. Each costs the reaction. The sheet's Reactions section has a master switch and one per feature: turn
            them off to keep your reaction for an opportunity attack.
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
        </ul>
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
        </ul>
      ),
    },
  ],
};

export const GUIDES: HelpGuide[] = [GM_GUIDE, HOUSE_RULES];
