/*
 * The GM's help over the map screen, in two steps. First the screen dims and
 * its four areas (the top bar, the left side, the right side, the map's foot)
 * are outlined, each with a card: pick one. Then that area alone is opened:
 * each control or panel in it outlined, and a card says what it is and why
 * you would reach for it. The top bar's controls sit too close together for
 * lines, so each has a numbered badge and its card goes in a grid below; the
 * rest get a line to their card. Whatever is not on screen just now (the
 * turn bar outside a fight) has no card. Back (or Escape, or a click on the
 * dimmed screen) returns to the areas; from there it closes.
 *
 * A player opens it too, and gets cards of their own, in their voice: only
 * what a player has on screen, with two more areas: the map itself, for what
 * is done there with no button (moving, attacking), their effects in its top
 * left corner and the view rail on its right; and the Quick action menu, held
 * open while it is told of. What only shows now and then (the GM's notes in
 * the top bar, the dice, the turn bar off one's turn) is put on screen while
 * help is open, so that each has its card. The sheet, the menu and the foot
 * have a switch to see them, and their cards, with the rules engine on or
 * off: the screen changes, never the scene.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { helpHref } from '../help/guides';

interface Card {
  key: string;
  title: string;
  what: string;
  why: string;
}

/* A part of the screen with a line to its card: found by its data-help key, or by a selector. */
interface Part extends Card {
  sel?: string;
  /** A section of the sheet, found by its heading (the sheet's sections have no class of their own). */
  head?: RegExp;
  /** Nothing on screen to point at (a way of doing something on the map): always shown, with no line. */
  free?: boolean;
  /** Only with the rules engine on, or off (as help's switch shows it). */
  engine?: 'on' | 'off';
}

/* The top bar's controls, in the order they sit there. */
const CONTROLS: Part[] = [
  {
    key: 'maps',
    title: 'Maps',
    what: 'every map in the campaign; open one to prepare it.',
    why: 'get the next place ready while the players are still in this one, and show it as they arrive.',
  },
  {
    key: 'show',
    title: 'Show',
    what: 'moves the players to the map you are looking at (shown only while they are on another).',
    why: 'set up the next place in peace, then bring everyone there in one click.',
  },
  {
    key: '3d',
    title: '3D view',
    what: 'tilts the map, stands the figures up and raises the walls.',
    why: 'height, cover and line of sight read at a glance when someone wants to jump, climb or shoot.',
  },
  {
    key: 'undo',
    title: 'Undo',
    what: 'takes back the last action: a move, an attack, even a kill.',
    why: "a slip of the mouse shouldn't cost a character, or ten minutes of argument.",
  },
  { key: 'lock', title: 'Lock', what: "players can't move their tokens.", why: 'hold the table still while you describe a scene or set up a fight.' },
  {
    key: 'engine',
    title: 'Rules engine',
    what: "turns Graywatch's rules on or off.",
    why: "when the rules don't fit the moment (a chase, a collapsing bridge), you rule; turn it back on and play picks up from the map.",
  },
  {
    key: 'pathfinding',
    title: 'Pathfinding',
    what: 'off, tokens go straight where dropped, through walls, the engine on or off; on, they walk round them.',
    why: 'for flying, climbing, or a map whose walls are drawn wrong.',
  },
  {
    key: 'free-hand',
    title: 'Free hand',
    what: 'you move any token anywhere, outside the rules and pathfinding, at no cost; players still follow them.',
    why: 'set up a scene, put a creature where a shove sent it, or fix a mistake.',
  },
  { key: 'fog', title: 'Fog of war', what: "hides what the party hasn't seen; lift it or bring it back.", why: 'exploring should feel like exploring.' },
  { key: 'light', title: 'Light', what: "the scene's light: bright, dim or dark.", why: 'darkness makes torches and darkvision real choices.' },
  {
    key: 'rolls',
    title: 'Who rolls',
    what: "for this scene: players' own rolls, their entered dice, or the server for all.",
    why: 'speed up a big fight, or put the dice back in hands for the moment that matters.',
  },
  { key: 'time', title: 'Time', what: 'passes minutes, hours or a rest.', why: 'torches burn down, spells end, rests cost hours: time is a resource.' },
  {
    key: 'hud',
    title: 'GM HUD (C)',
    what: "your board over the map: sweeping changes to a fight, every creature's card, a timer, and the campaign's guide.",
    why: 'tip a fight that has gone wrong, check everyone at a glance, and keep your notes where you play.',
  },
];

export type AreaKey = 'top' | 'left' | 'right' | 'bottom' | 'map' | 'quick';
interface Area {
  key: AreaKey;
  title: string;
  what: string;
  /** What outlines it, picking: each that is on screen (a side panel, folded away: its button in the top bar). */
  sels: string[];
  /** The side panel it opens, picked. */
  panel?: 'left' | 'right';
  /** The top bar's controls, badged (the top only). */
  controls?: Part[];
  /** Opened, a switch to see it, and its cards, with the rules engine on or off. */
  engineToggle?: boolean;
  parts: Part[];
}

const AREAS: Area[] = [
  {
    key: 'top',
    title: 'The top bar',
    what: "the table's switches: maps, 3D, undo, the rules, fog, light, who rolls and time; in a fight, the turn order under it.",
    sels: ['.topbar', '.initiative'],
    controls: CONTROLS,
    parts: [
      {
        key: 'order',
        sel: '.initiative',
        title: 'The turn order',
        what: 'everyone in the fight, in turn; click a face to find it on the map.',
        why: 'who is next, at a glance, without asking.',
      },
    ],
  },
  {
    key: 'left',
    title: 'The left panel',
    what: 'encounters, tokens and sheets, folded away behind this button; and the map tools.',
    sels: ['[aria-label="Show the sheet panel"]', '.toolbar[aria-label="Map tools"]'],
    panel: 'left',
    parts: [
      {
        key: 'left-tabs',
        sel: '.panel.left .tabs',
        title: 'Encounter, Tokens, a sheet',
        what: "the fight in hand; every token to put on the map; and the picked creature's sheet.",
        why: 'what you need mid-scene is one click away, never a page away.',
      },
      {
        key: 'enc-pick',
        sel: '.panel.left .enc-pick',
        title: 'Encounters',
        what: 'your prepared fights for this map: pick one, or make a new one.',
        why: 'set up the ambush before the session, and spring it with a click.',
      },
      {
        key: 'enc-card',
        sel: '.panel.left .enc-card',
        title: 'The fight',
        what: 'start or end it, the round, and who is in it.',
        why: 'initiative rolled and the order set without a word.',
      },
      {
        key: 'enc-row',
        sel: '.panel.left .enc-row',
        title: 'A creature',
        what: 'its hit points and AC (click to change), its side, hide or reveal it, give it the turn, take it out of the fight; its name opens its sheet.',
        why: "any creature's numbers change mid-fight without hunting for its token.",
      },
      {
        key: 'sheet',
        sel: '.panel.left .sheet',
        title: 'The sheet',
        what: 'the creature in full: abilities, attacks, spells, features and gear.',
        why: 'everything it can do, with its dice.',
      },
      {
        key: 'tools',
        sel: '.toolbar[aria-label="Map tools"]',
        title: 'Map tools',
        what: 'inspect, ping, ruler, drag the map, shapes and painting heights; each has a key (I, P, R, H, B, G).',
        why: 'point the table at something, measure a jump, or reshape the ground mid-scene.',
      },
    ],
  },
  {
    key: 'right',
    title: 'The right panel',
    what: 'the log and chat, dice and lore, folded away behind this button; and the view rail.',
    sels: ['[aria-label="Show the log panel"]', '[data-help="view"]'],
    panel: 'right',
    parts: [
      {
        key: 'right-tabs',
        sel: '.panel.right .tabs',
        title: 'Log, Dice, Lore',
        what: 'what has happened; dice to roll by hand; the handouts you have shared.',
        why: "the table's memory, and its dice, beside the map.",
      },
      {
        key: 'chat-toggle',
        sel: '.panel.right .log-chat-toggle',
        title: 'Show chat',
        what: "chat goes to the campaign's Discord channel; tick to see it in the log too.",
        why: 'one place to read everything, or a quiet log of the game alone.',
      },
      {
        key: 'log',
        sel: '.panel.right .log',
        title: 'The log',
        what: 'every roll, hit and spell, and what came of it, newest at the foot.',
        why: 'settle "what did I roll?" in a glance.',
      },
      {
        key: 'chatbox',
        sel: '.panel.right .chatbox',
        title: 'Say something',
        what: 'chat to the table, or roll with /r (/r 1d20+3).',
        why: 'a quick roll nobody asked for, or a word to everyone.',
      },
      { key: 'view', title: 'Your view', what: 'zoom, fit and turn the map.', why: 'match the map to how the table pictures it.' },
    ],
  },
  {
    key: 'bottom',
    title: "The map's foot",
    what: 'the turn in hand: what it has left, and End turn.',
    sels: ['[data-help="turn"]', '.start-menu', '.float-chat-button'],
    parts: [
      {
        key: 'turn',
        title: 'The turn in hand',
        what: 'what the creature still has, and the button to end its turn (in a fight).',
        why: "on a monster's turn it is yours to play, so the fight never stalls.",
      },
      {
        key: 'start',
        sel: '.start-menu',
        title: 'Quick action menu',
        what: 'everything the selected creature can do: spells, attacks, features, reactions.',
        why: 'play a turn with the side panel folded away and the map at its biggest.',
      },
      {
        key: 'chat',
        sel: '.float-chat-button',
        title: 'Chat over the map',
        what: 'the log and chat in a window over the map: small, medium or large at its foot, or up top under the turn order; each click the next.',
        why: 'keep talking with the side panel folded away.',
      },
    ],
  },
];

/* A player's top bar, in the order it sits there: what they see of it, never the GM's switches. The dice and the GM's notes are shown while help is open, whether or not they are in play. */
const PLAYER_CONTROLS: Part[] = [
  {
    key: 'p-map',
    sel: '.topbar .map-name',
    title: 'This map',
    what: 'the place the GM has brought your party to; the GM moves everyone on to the next.',
    why: 'you are always where the story is, with no map to pick.',
  },
  {
    key: 'p-round',
    sel: '.topbar .combat-round',
    title: 'The round',
    what: "the fight's round, counting up (in a fight).",
    why: 'a spell or an effect that lasts a few rounds: you can count them down.',
  },
  {
    key: '3d',
    title: '3D view',
    what: 'tilts the map, stands the figures up and raises the walls, on your screen only.',
    why: 'see height, cover and what blocks a shot before you move.',
  },
  {
    key: 'p-dice',
    sel: '.topbar .rolls-menu',
    title: 'Your dice',
    what: 'how your rolls are made here: as your account says, a prompt each time (click to roll, or enter the dice you rolled), or the server for you. A choice the GM has taken away is greyed, with why. Not shown while the GM has the rules engine off, or rolls everything.',
    why: 'real dice in your hand when it matters, speed when the fight is long.',
  },
  {
    key: 'p-clock',
    sel: '.topbar > span.muted',
    title: 'The clock',
    what: 'the minutes gone by in the story; the GM moves it on.',
    why: 'spells, torches and rests last so long: this is how long you have.',
  },
  {
    key: 'p-chip-lock',
    title: 'Note: movement locked',
    what: 'the GM has locked movement: no token moves until they unlock it.',
    why: "you know why your token won't budge: the GM is describing a scene or setting up a fight.",
  },
  {
    key: 'p-chip-engine',
    title: 'Note: engine off',
    what: 'the GM has turned the rules engine off: you move any distance, roll to hit and damage yourself, and the GM rules on the rest. Click it for the guide.',
    why: 'nothing is rolled or counted for you until it is back on.',
  },
  {
    key: 'p-chip-walls',
    title: 'Note: pathfinding off',
    what: 'tokens go straight where they are put, through walls, until the GM turns pathfinding back on.',
    why: 'for flying, climbing, or a wall drawn wrong: put your token where it really goes.',
  },
  {
    key: 'p-name',
    sel: '.topbar .who-box',
    title: 'You, and the menu',
    what: "your initials (and GM, at your own table); the three dots open the menu: your account (your name at the table, your settings), the Library of the game's rules, Help with the guides, the welcome window and a demo battle, About, and Sign out.",
    why: 'look a spell or an item up without leaving the map: it opens in a new tab.',
  },
];

/* A player's help: their own areas, with the map itself added. */
const PLAYER_AREAS: Area[] = [
  {
    key: 'top',
    title: 'The top bar',
    what: "this map, the 3D view, your dice, the clock, the GM's notes and your name; in a fight, the turn order under it.",
    sels: ['.topbar', '.initiative'],
    controls: PLAYER_CONTROLS,
    parts: [
      {
        key: 'order',
        sel: '.initiative',
        title: 'The turn order',
        what: 'everyone in the fight, in turn; click a face to find it on the map. A foe joins it once your party has seen it.',
        why: 'when your turn comes, at a glance.',
      },
    ],
  },
  {
    key: 'left',
    title: 'Your sheet',
    what: 'your character: attacks, actions, spells, checks and features, folded away behind this button.',
    sels: ['[aria-label="Show the sheet panel"]', '.bar-portrait', '.panel.left'],
    panel: 'left',
    engineToggle: true,
    parts: [
      {
        key: 'p-bar-portrait',
        sel: '.topbar .bar-portrait',
        title: 'Your face in the bar',
        what: 'while the sheet panel is folded away, your character, small, beside the home button: opens your whole sheet in a new tab.',
        why: 'your sheet without unfolding the panel over the map.',
      },
      {
        key: 'p-tabs',
        sel: '.panel.left .tabs',
        title: 'Your creatures',
        what: 'a tab for each creature you play on this map.',
        why: 'a companion or a second character is one click away.',
      },
      {
        key: 'p-portrait',
        sel: '.panel.left .sheet-portrait',
        title: 'Your portrait',
        what: 'opens your whole sheet in a new tab; in a fight it says when it is your turn.',
        why: 'everything about your character, the map still open beside it.',
      },
      {
        key: 'p-vitals',
        sel: '.panel.left .vitals',
        title: 'Hit points and AC',
        what: 'your hit points (temporary ones after the +) and armor class. Click the hit points to take damage, heal or set them.',
        why: 'how close to the edge you are, and how hard you are to hit.',
      },
      {
        key: 'p-reactions',
        sel: '.panel.left .reactions',
        engine: 'on',
        title: 'Reactions',
        what: 'ready or used this round; whether to be asked before an opportunity attack, or always or never take it; your automatic ones, each on or off; reaction spells (in a fight).',
        why: "decide once, and the fight doesn't stop to ask you.",
      },
      {
        key: 'p-attacks',
        head: /^\W*Attacks/,
        engine: 'on',
        title: 'Attacks',
        what: 'each weapon and attack with its bonus to hit, damage and reach. Click the sword at its right, then the foe on the map (or drag to it): the engine rolls and works out the rest.',
        why: 'everything you can strike with, and its numbers, in one place.',
      },
      {
        key: 'p-attacks-off',
        head: /^\W*Attacks/,
        engine: 'off',
        title: 'Attacks, rolled by hand',
        what: 'at each attack\'s right: roll to hit, roll damage, roll critical damage (every die twice). "Attack with" in the heading sets advantage or disadvantage for the next roll to hit. The rolls go to the log; the GM says what hits.',
        why: 'the GM rules the fight, and your numbers are still a click away.',
      },
      {
        key: 'p-wield',
        sel: '.panel.left .wield',
        title: 'In hand',
        what: 'what is in each hand; click to draw another weapon, or a shield. Two light weapons: the switch for an off-hand attack.',
        why: 'what you hold decides how you attack and your AC.',
      },
      {
        key: 'p-book',
        sel: '.panel.left .atk-book',
        title: 'The small book',
        what: 'beside a weapon that does more than its numbers: what it does, with Post to chat to show the table.',
        why: 'the table knows why that hit did what it did.',
      },
      {
        key: 'p-actions',
        head: /^\W*(Special )?actions/i,
        title: 'Actions',
        what: "what else your action or bonus action can do just now, set out like the attacks; what you can't use now is not shown. With the engine off, only what still works by hand stays (Stealth, a smite readied, a spell on the map moved).",
        why: 'a feature of yours is used with a click, not forgotten.',
      },
      {
        key: 'p-spells',
        head: /^\W*Spells/,
        title: 'Spells',
        what: 'your spells by level, with the slots left, your save DC and spell attack: pick one, then its targets on the map.',
        why: 'what you can still cast today, at a glance.',
      },
      {
        key: 'p-checks',
        head: /^\W*Checks/,
        title: 'Checks and saves',
        what: 'click one to roll it; roll it with advantage or disadvantage when the GM says so.',
        why: 'the GM asks for a roll, and it is one click.',
      },
      {
        key: 'p-features',
        head: /^\W*Features/,
        engine: 'on',
        title: 'Features',
        what: "everything your race, class and background give you; hover one for what it does. Gold diamonds are uses the engine spends and counts for you; Use asks the GM for one it can't play itself.",
        why: 'what you can do, and how many times before a rest.',
      },
      {
        key: 'p-features-off',
        head: /^\W*Features/,
        engine: 'off',
        title: 'Features, counted by hand',
        what: 'everything your race, class and background give you. With the engine off, nothing counts uses for you: click the diamonds to mark one spent, and again to get it back.',
        why: 'you keep the tally while the GM rules by hand.',
      },
    ],
  },
  {
    key: 'map',
    title: 'The map',
    what: 'your token: moving it, attacking from it; the map tools; your view on the right; and what is on you, in the top left corner.',
    sels: ['.toolbar[aria-label="Map tools"]', '.map-status', '[data-help="view"]'],
    parts: [
      {
        key: 'p-move',
        free: true,
        title: 'Moving',
        what: 'drag your token where it should go: its way is drawn with the feet it has left, and a warning shows where a foe could strike as you leave. Or click it, then right-click the spot (Shift shows the way first).',
        why: 'the rules count your feet, so you only choose where.',
      },
      {
        key: 'p-attack',
        free: true,
        title: 'Attacking',
        what: 'pick an attack on your sheet or in the Quick action menu, then click the foe. Advantage or disadvantage shows on the pointer before you strike.',
        why: 'aim first, and know your odds before the dice.',
      },
      {
        key: 'p-strike',
        free: true,
        title: 'Walking in to strike',
        what: 'drag your token onto a foe, or right-click the foe with your token picked: it walks into reach and strikes with what is in its hand, or shoots from where it stands with a bow. A melee attack picked for a foe out of reach walks in too.',
        why: 'a move and a strike in one gesture.',
      },
      {
        key: 'p-menu',
        free: true,
        title: "Your token's menu",
        what: 'right-click your own token for what it can do: attacks, spells and the rest.',
        why: 'act from the map with your sheet folded away.',
      },
      {
        key: 'p-tools',
        sel: '.toolbar[aria-label="Map tools"]',
        title: 'Map tools',
        what: 'inspect, ping a spot for the table, the ruler, drag the map, and shapes to mark an area; each has a key (I, P, R, H, B).',
        why: 'measure a jump or a spell before you commit, or show everyone where you mean.',
      },
      {
        key: 'p-effects',
        sel: '.map-status',
        title: 'What is on you',
        what: 'top left: what is on your character now, prone, blessed, poisoned and the rest, and gear you have adjusted; click one for what it does and how long it lasts.',
        why: 'never forget you are prone before you try to run.',
      },
      {
        key: 'p-zoom',
        sel: '[data-help="view"] [aria-label="Zoom in"]',
        title: 'Zoom',
        what: '+ and − zoom the map in and out (or the mouse wheel).',
        why: 'close in on a fight, or back off to see the whole room.',
      },
      {
        key: 'p-fit',
        sel: '[data-help="view"] [aria-label="Fit the map"]',
        title: 'Fit',
        what: 'the whole map on your screen again.',
        why: 'lost in a corner of the map: one click home.',
      },
      {
        key: 'p-turn',
        sel: '[data-help="view"] .compass',
        title: 'Turn the map',
        what: 'the arrows either side turn the map a step (Q and E); the compass shows where north is, and puts it back up.',
        why: 'look at a fight from the side your character stands on.',
      },
      {
        key: 'p-mapview',
        sel: '[data-help="view"] .mapview-wrap',
        title: 'How the map is drawn',
        what: 'the 3D view and its tilt, figures as cards or chips, raised walls, the grid and the rest.',
        why: 'see the map the way that suits you: only your screen changes.',
      },
    ],
  },
  {
    key: 'right',
    title: 'The right panel',
    what: 'the log and chat, dice and lore, folded away behind this button.',
    sels: ['[aria-label="Show the log panel"]', '.panel.right'],
    panel: 'right',
    parts: [
      {
        key: 'right-tabs',
        sel: '.panel.right .tabs',
        title: 'Log, Dice, Lore',
        what: 'what has happened; dice to roll by hand; the handouts the GM has shared with you (a dot marks one you have not opened).',
        why: "the table's memory, and your dice, beside the map.",
      },
      {
        key: 'chat-toggle',
        sel: '.panel.right .log-chat-toggle',
        title: 'Show chat',
        what: "chat goes to the campaign's Discord channel; tick to see it in the log too.",
        why: 'one place to read everything, or a quiet log of the game alone.',
      },
      {
        key: 'log',
        sel: '.panel.right .log',
        title: 'The log',
        what: 'every roll, hit and spell, and what came of it, newest at the foot.',
        why: 'settle "what did I roll?" in a glance.',
      },
      {
        key: 'chatbox',
        sel: '.panel.right .chatbox',
        title: 'Say something',
        what: 'chat to the table, or roll with /r (/r 1d20+3).',
        why: 'a word to everyone, or a roll the GM asked for.',
      },
    ],
  },
  {
    key: 'quick',
    title: 'Quick action menu',
    what: 'everything your character can do now, in one menu by the map: spells, attacks, features, reactions.',
    sels: ['.start-menu', '.start-menu .start-pop'],
    engineToggle: true,
    parts: [
      {
        key: 'q-button',
        sel: '.start-menu .start-button',
        title: 'The button',
        what: 'opens and closes the menu. On your turn, four squares; off it, a bolt: your reactions only.',
        why: 'play your turn with the sheet folded away and the map at its biggest.',
      },
      {
        key: 'q-spells',
        sel: '.start-menu .start-pop .start-group.spell',
        title: 'Spells',
        what: 'a row for each spell level with slots left: point at it for its spells, then click one and its targets on the map.',
        why: 'every spell you can still cast, two clicks away.',
      },
      {
        key: 'q-action',
        sel: '.start-menu .start-pop .start-group.action',
        engine: 'on',
        title: 'Action',
        what: 'your attacks and whatever else your action can do: click one, then the foe. Free things (Stealth, a smite readied) sit here too.',
        why: 'the main thing you do with your turn.',
      },
      {
        key: 'q-action-off',
        sel: '.start-menu .start-pop .start-group.action',
        engine: 'off',
        title: 'Action, rolled by hand',
        what: 'each attack with its buttons: roll to hit, damage, critical damage. "Roll to hit with" under them sets advantage or disadvantage for the next roll. The GM says what hits.',
        why: 'your dice without opening the sheet.',
      },
      {
        key: 'q-bonus',
        sel: '.start-menu .start-pop .start-group.bonus',
        engine: 'on',
        title: 'Bonus action',
        what: 'what your bonus action can do: an off-hand strike, a feature, a bonus-action spell.',
        why: 'the second thing your turn allows, never forgotten.',
      },
      {
        key: 'q-features',
        sel: '.start-menu .start-pop .start-group.feature',
        engine: 'on',
        title: 'Features',
        what: 'features with uses that you spend by hand (Use asks the GM).',
        why: 'what your class gives you, a click away.',
      },
      {
        key: 'q-reactions',
        sel: '.start-menu .start-pop .start-group.reaction',
        engine: 'on',
        title: 'Reactions',
        what: 'reaction spells and your automatic reactions; off your turn, the menu shows these alone.',
        why: "answer an attack on your own terms, even on a foe's turn.",
      },
      {
        key: 'q-wield',
        sel: '.start-menu .start-wield',
        title: 'In hand',
        what: "what is in each hand, at the menu's foot: click to draw another weapon or a shield.",
        why: 'change weapons without opening the sheet.',
      },
      {
        key: 'q-tip',
        free: true,
        title: 'Why not?',
        what: "point at any row for what it does. What can't be used just now isn't listed at all.",
        why: 'the menu only ever offers what you can do.',
      },
    ],
  },
  {
    key: 'bottom',
    title: "The map's foot",
    what: 'what your turn has left, its buttons, and End turn; concentration and chat.',
    sels: ['[data-help="turn"]', '.map-conc', '.float-chat-button'],
    engineToggle: true,
    parts: [
      {
        key: 'b-stride',
        sel: '[data-help="turn"] .turn-stride',
        title: 'Movement',
        what: 'the feet you have left this turn, and the bar of it; a Dash adds your speed again.',
        why: 'how far you can still go before you move.',
      },
      {
        key: 'b-help',
        sel: '[data-help="turn"] .turn-act[aria-label="Help"]',
        engine: 'on',
        title: 'Help',
        what: 'your action: click, then a friend. Their next attack or check has advantage.',
        why: "when your own attack would do less than a friend's.",
      },
      {
        key: 'b-dash',
        sel: '[data-help="turn"] .turn-act[aria-label="Dash"]',
        engine: 'on',
        title: 'Dash',
        what: 'your action: your movement again this turn.',
        why: 'to reach a foe, or get clear of one.',
      },
      {
        key: 'b-dodge',
        sel: '[data-help="turn"] .turn-act[aria-label="Dodge"]',
        engine: 'on',
        title: 'Dodge',
        what: 'your action: attacks against you have disadvantage, and your Dexterity saves advantage, until your next turn.',
        why: 'nothing better to do and in danger: be hard to hit.',
      },
      {
        key: 'b-disengage',
        sel: '[data-help="turn"] .turn-act[aria-label="Disengage"]',
        engine: 'on',
        title: 'Disengage',
        what: 'your action: you leave reach this turn without opportunity attacks.',
        why: 'walk away from a foe without being struck.',
      },
      {
        key: 'b-twin',
        sel: '[data-help="turn"] .turn-act.bonus',
        engine: 'on',
        title: 'The gold twins',
        what: 'a Dash or Disengage that costs your bonus action, or nothing at all, where a feature allows it (Cunning Action); hover for which.',
        why: 'move and still attack.',
      },
      {
        key: 'b-stealth',
        sel: '[data-help="turn"] .turn-act[aria-label^="Stealth"]',
        title: 'Stealth',
        what: 'the eye struck through, free at any time: use stealth in the next effect that calls for it. Your next attack has advantage and earns Sneak Attack, then it goes out. Only for those with something stealth earns.',
        why: 'strike from hiding.',
      },
      {
        key: 'b-action',
        sel: '[data-help="turn"] .turn-pip.action',
        title: 'Action',
        what: 'lit while your action is left, dim once used. Glowing again: Action Surge, click for another.',
        why: 'what you have left of your turn, at a glance.',
      },
      {
        key: 'b-bonus',
        sel: '[data-help="turn"] .turn-pip.bonus',
        title: 'Bonus action',
        what: 'lit while your bonus action is left. Glowing once used: Fast Hands, click for a second one.',
        why: 'never leave a bonus action unspent by accident.',
      },
      {
        key: 'b-reaction',
        sel: '[data-help="turn"] .turn-pip.reaction',
        title: 'Reaction',
        what: 'lit while your reaction is left this round: an opportunity attack or a reaction spell spends it.',
        why: 'whether you can still answer an attack before your next turn.',
      },
      {
        key: 'b-gems',
        sel: '[data-help="turn"] .turn-pip:is(.sorcery, .inspire, .divinity, .hands, .rage, .ki, .weave, .sigil, .shaft)',
        title: "Your class's gems",
        what: 'what your class spends, with what is left: sorcery points, inspiration dice, Channel Divinity, Lay on Hands, rages, ki and the rest. Hover for more; some are clicked (Font of Magic, Bardic Inspiration).',
        why: 'your class resources where you play, not in the sheet.',
      },
      {
        key: 'b-end',
        sel: '[data-help="turn"] button.primary',
        title: 'End turn',
        what: 'passes the turn on (waiting while someone has a save or a reaction to make).',
        why: 'the fight moves the moment you are done.',
      },
      {
        key: 'p-conc',
        sel: '.map-conc',
        title: 'Concentration',
        what: 'a gold eye while you hold a spell: click it for the spell and the time left, or to let it go.',
        why: 'one spell held at a time: you see which, and drop it when you choose.',
      },
      {
        key: 'chat',
        sel: '.float-chat-button',
        title: 'Chat over the map',
        what: 'the log and chat in a window over the map: small, medium or large at its foot, or up top under the turn order; each click the next.',
        why: 'keep talking with the side panel folded away.',
      },
    ],
  },
];

/* Each set of cards, and its guide. */
const SETS = {
  gm: { areas: AREAS, controls: CONTROLS, guide: helpHref('gm', 'toolbar'), guideName: 'The GM guide' },
  player: { areas: PLAYER_AREAS, controls: PLAYER_CONTROLS, guide: helpHref('player', 'screen'), guideName: 'The player guide' },
};
type CardSet = (typeof SETS)['gm'];

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PAD = 4;

/** Where a part of the screen is, outlined with a little room; null when it is not showing. */
function boxOfEl(el: Element | null | undefined): Box | null {
  const r = el?.getBoundingClientRect();
  if (!el || !r || !r.width || !r.height) return null;
  /* Only what shows: cut to any scrolling box it sits in (the Quick action menu, scrolled on a short screen). */
  let [x0, y0, x1, y1] = [r.left, r.top, r.right, r.bottom];
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p);
    if (!/auto|scroll|hidden/.test(o.overflowX + o.overflowY)) continue;
    const q = p.getBoundingClientRect();
    [x0, y0, x1, y1] = [Math.max(x0, q.left), Math.max(y0, q.top), Math.min(x1, q.right), Math.min(y1, q.bottom)];
  }
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  return { x: x0 - PAD, y: y0 - PAD, w: x1 - x0 + 2 * PAD, h: y1 - y0 + 2 * PAD };
}
const boxOf = (c: Part) => {
  if (c.free) return null;
  if (!c.head) return boxOfEl(document.querySelector(c.sel ?? `[data-help="${c.key}"]`));
  /* A sheet's section, by its heading: only while some of it shows on screen, and only the part that shows. */
  const sec = [...document.querySelectorAll('.panel.left .sheet section')].find((el) => c.head!.test(el.firstElementChild?.textContent?.trim() ?? ''));
  const b = boxOfEl(sec);
  if (!b || b.y >= innerHeight - 24) return null;
  return { ...b, h: Math.min(b.h, innerHeight - 8 - b.y) };
};
/** Whether a part has a card just now: on screen, or with nothing to point at. */
const has = (c: Part, boxes: Record<string, Box | null>) => !!c.free || !!boxes[c.key];

/** The box round several. */
const union = (bs: Box[]): Box | null => {
  if (!bs.length) return null;
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
};

/** The nearest point of a box to a point. */
const nearest = (b: Box, x: number, y: number) => ({ x: Math.max(b.x, Math.min(x, b.x + b.w)), y: Math.max(b.y, Math.min(y, b.y + b.h)) });

const rounded = (b: Box, k = 6) =>
  `M${b.x + k} ${b.y}h${b.w - 2 * k}a${k} ${k} 0 0 1 ${k} ${k}v${b.h - 2 * k}a${k} ${k} 0 0 1 -${k} ${k}h-${b.w - 2 * k}a${k} ${k} 0 0 1 -${k} -${k}v-${b.h - 2 * k}a${k} ${k} 0 0 1 ${k} -${k}z`;

function CardBody({ n, card }: { n: number; card: Card }) {
  return (
    <>
      <span className="map-help-n">{n}</span>
      <b className="map-help-title">{card.title}</b>
      <span className="map-help-text">
        <b>What:</b> {card.what}
        <br />
        <b>Why:</b> {card.why}
      </span>
    </>
  );
}

type Measured = { size: { w: number; h: number }; boxes: Record<string, Box | null>; rings: Record<AreaKey, Box[]> };

/** Whether a part has a card with the engine as help shows it. */
const inMode = (c: Part, engineOff: boolean) => !c.engine || (c.engine === 'off') === engineOff;

function measure(set: CardSet): Measured {
  const boxes: Record<string, Box | null> = {};
  for (const c of set.controls) boxes[c.key] = boxOf(c);
  for (const a of set.areas) for (const p of a.parts) boxes[p.key] = boxOf(p);
  const rings = Object.fromEntries(
    set.areas.map((a) => [a.key, a.sels.flatMap((sel) => [...document.querySelectorAll(sel)].map(boxOfEl).filter((b): b is Box => !!b))]),
  ) as Record<AreaKey, Box[]>;
  return { size: { w: innerWidth, h: innerHeight }, boxes, rings };
}

export function MapHelp({
  onClose,
  onPanel,
  onArea,
  engineOff = false,
  onEngine,
  gm = true,
}: {
  onClose(): void;
  /** Opens one side panel (folding the other), or folds both. */ onPanel(side: 'left' | 'right' | null): void;
  /** The area opened (the Quick action menu is held open while it is). */
  onArea?(area: AreaKey | null): void;
  /** The rules engine as the screen shows it under help; and help's switch, to show it the other way (the screen alone, never the scene). */
  engineOff?: boolean;
  onEngine?(off: boolean): void;
  /** The GM's cards, or a player's. */
  gm?: boolean;
}) {
  const set = gm ? SETS.gm : SETS.player;
  const areaList = set.areas;
  const [m, setM] = useState<Measured>(() => ({
    size: { w: innerWidth, h: innerHeight },
    boxes: {},
    rings: { top: [], left: [], right: [], bottom: [], map: [], quick: [] },
  }));
  const [area, setArea] = useState<AreaKey | null>(null);
  const [lines, setLines] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } }[]>([]);
  const partRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pickRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  /* The first step's cards' heights, as last drawn: to keep them apart. */
  const [pickH, setPickH] = useState<Record<string, number>>({});
  const gridRef = useRef<HTMLDivElement | null>(null);
  /* When the top bar's cards would not all fit: 1 smaller cards, 2 also over the left panel, 3 also more columns. */
  const [squeeze, setSqueeze] = useState(0);
  const compact = squeeze > 0;
  /* A side's cards: in more columns, one at a time, while they would not all fit in one (up to three). */
  const [sideCols, setSideCols] = useState(1);
  const cardsRef = useRef<HTMLDivElement | null>(null);

  /* Measure the screen as it is, and again whenever the window changes size. */
  useLayoutEffect(() => {
    const again = () => {
      setSqueeze(0);
      setSideCols(1);
      setM(measure(set));
    };
    again();
    addEventListener('resize', again);
    return () => removeEventListener('resize', again);
  }, []); /* eslint-disable-line react-hooks/exhaustive-deps */

  const pick = (k: AreaKey | null) => {
    onPanel(areaList.find((a) => a.key === k)?.panel ?? null);
    onArea?.(k);
    setSqueeze(0);
    setSideCols(1);
    setArea(k);
  };
  const back = () => (area ? pick(null) : onClose());
  /* Measured again once a pick has opened or folded a panel. */
  useLayoutEffect(() => {
    setM(measure(set));
    /* And again once what opened has settled (a menu forced open, a panel's rows filled in). */
    const later = [requestAnimationFrame(() => setM(measure(set)))];
    const t = setTimeout(() => setM(measure(set)), 300);
    return () => {
      later.forEach(cancelAnimationFrame);
      clearTimeout(t);
    };
  }, [area, engineOff]); /* eslint-disable-line react-hooks/exhaustive-deps */
  useEffect(() => {
    /* Before the map screen's own keys (its Escape cancels what is being aimed). */
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      back();
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }); /* eslint-disable-line react-hooks/exhaustive-deps */

  const { size, boxes, rings } = m;
  const areas = areaList.filter((a) => rings[a.key].length > 0);
  const open = area ? areaList.find((a) => a.key === area)! : null;
  const controls = (open?.controls ?? []).filter((c) => boxes[c.key]);
  const foot = open?.key === 'bottom';
  /* The foot's cards in the order of their buttons, left to right, so each card's number and line run straight down to its button. */
  const quick = open?.key === 'quick';
  /*
   * The foot's cards in the order of their buttons, left to right; the
   * Quick action menu's top to bottom, as its rows: so each card's number
   * and line run straight to its part, crossing no other.
   */
  const at = (c: Part) => {
    const b = boxes[c.key];
    return !b ? Infinity : foot ? b.x + b.w / 2 : quick ? b.y + b.h / 2 : 0;
  };
  const parts = (open?.parts ?? []).filter((c) => inMode(c, engineOff) && has(c, boxes)).sort((a, b) => at(a) - at(b));

  /* Where the opened area's cards go: the top's in a grid below it; a side's in a column beside it; the foot's in a row above it. */
  const areaBox = open ? union(rings[open.key]) : null;
  const cardsAt = ((): { left: number; top: number; width: number; height: number; kind: 'grid' | 'column' | 'row' | 'mid' } | null => {
    if (!open || !areaBox) return null;
    /* The map (a player's): in the middle of it, clear of the top bar and the foot. */
    if (open.key === 'map') {
      const width = Math.min(size.w - 140, 900);
      return { left: (size.w - width) / 2, top: 120, width, height: size.h - 120 - 130, kind: 'mid' };
    }
    /* The Quick action menu: its cards in a column beside it, clear of the foot. */
    if (open.key === 'quick') {
      const left = areaBox.x + areaBox.w + 56;
      return { left, top: 64, width: Math.max(300, Math.min(612, size.w - left - 80)), height: size.h - 64 - 130, kind: 'column' };
    }
    const sideW = sideCols * 300 + (sideCols - 1) * 12;
    if (open.key === 'left') return { left: areaBox.x + areaBox.w + 56, top: 64, width: sideW, height: size.h - 64 - 120, kind: 'column' };
    if (open.key === 'right') return { left: areaBox.x - 56 - sideW, top: 64, width: sideW, height: size.h - 128, kind: 'column' };
    if (open.key === 'bottom') {
      const width = Math.min(size.w - 40, 960);
      return { left: (size.w - width) / 2, top: 128, width, height: Math.min(areaBox.y - 40, size.h - 144) - 128, kind: 'row' };
    }
    /* The top: as before, clear of the view rail, and of the left panel while there is room. */
    const right = (boxes.view ? boxes.view.x : size.w) - 14;
    const besidePanel = (boxes.encounters ? boxes.encounters.x + boxes.encounters.w : 0) + 66;
    const left = squeeze < 2 && right - besidePanel >= 640 ? besidePanel : 14;
    const badges = Math.max(0, ...controls.map((c) => boxes[c.key]!.y + boxes[c.key]!.h + 24));
    const order = boxes.order ? boxes.order.y + boxes.order.h + 16 : 0;
    const top = Math.max(squeeze > 2 ? badges : Math.max(128, badges), order);
    return { left, top, width: right - left, height: size.h - 120 - top, kind: 'grid' };
  })();
  /*
   * The foot's and the Quick action menu's cards: as many columns as fit
   * (a card 200 px at the least), filled one by one, each as wide as the
   * width allows.
   */
  const sides = !!open && (open.key === 'left' || open.key === 'right');
  const footGrid =
    sides && cardsAt && sideCols > 1
      ? { rows: Math.ceil(parts.length / sideCols), cardW: 300 }
      : (foot && cardsAt?.kind === 'row') || (quick && cardsAt)
        ? (() => {
            const columns = Math.max(1, Math.min(parts.length, Math.floor((cardsAt.width + 12) / 212)));
            return { rows: Math.ceil(parts.length / columns), cardW: Math.min(280, Math.floor((cardsAt.width - 12 * (columns - 1)) / columns)) };
          })()
        : null;
  const cols = cardsAt?.kind === 'grid' ? Math.max(1, Math.min(squeeze > 2 ? 6 : 4, Math.floor((cardsAt.width + 10) / (squeeze > 2 ? 190 : 240)))) : 1;

  /* Other cards (the rules engine switched): back to one column, to grow again as they need. */
  const partKeys = parts.map((p) => p.key).join();
  useEffect(() => setSideCols(1), [partKeys]);

  /* Lines from each part's card to the part, once the cards are laid out; and the top's cards squeezed until they fit. */
  useLayoutEffect(() => {
    const out: typeof lines = [];
    for (const p of parts) {
      const el = partRefs.current[p.key];
      const target = boxes[p.key];
      if (!el || !target) continue;
      const r = el.getBoundingClientRect();
      const card = { x: r.left, y: r.top, w: r.width, h: r.height };
      const a = nearest(card, target.x + target.w / 2, target.y + target.h / 2);
      const b = nearest(target, a.x, a.y);
      if (Math.hypot(a.x - b.x, a.y - b.y) > 3) out.push({ a, b });
    }
    /* Picking: the cards' heights (again only if they changed), and a line from a side's card to the button its panel folded away behind. */
    if (!open) {
      const hs = Object.fromEntries(Object.entries(pickRefs.current).flatMap(([k, el]) => (el ? [[k, Math.round(el.offsetHeight)]] : [])));
      if (Object.entries(hs).some(([k, h]) => pickH[k] !== h)) setPickH(hs);
    }
    if (!open)
      for (const ar of areaList) {
        const el = pickRefs.current[ar.key];
        const target = ar.panel ? rings[ar.key][0] : null;
        if (!el || !target) continue;
        const r = el.getBoundingClientRect();
        const a = nearest({ x: r.left, y: r.top, w: r.width, h: r.height }, target.x + target.w / 2, target.y + target.h / 2);
        out.push({ a, b: nearest(target, a.x, a.y) });
      }
    setLines(out);
    const g = gridRef.current;
    if (g && open?.key === 'top' && squeeze < 3 && g.scrollHeight > g.clientHeight + 1) setSqueeze(squeeze + 1);
    /* A side's cards that run past the foot: another column, while the screen has room for it. */
    const cb = cardsRef.current;
    if (cb && sides && sideCols < 3 && cb.scrollHeight > cb.clientHeight + 1) {
      const wider = (sideCols + 1) * 300 + sideCols * 12;
      const room = open!.key === 'left' ? size.w - (areaBox!.x + areaBox!.w + 56) - 14 : areaBox!.x - 56 - 14;
      if (wider <= room) setSideCols(sideCols + 1);
    }
  }, [m, area, squeeze, pickH, sideCols, parts.length]); /* eslint-disable-line react-hooks/exhaustive-deps */

  const shown = open ? [...controls, ...parts].flatMap((c) => (boxes[c.key] ? [boxes[c.key]!] : [])) : areas.flatMap((a) => rings[a.key]);
  const partCards = parts.map((c, i) => (
    <div
      key={c.key}
      ref={(el) => {
        partRefs.current[c.key] = el;
      }}
      className="map-help-card"
    >
      <CardBody n={controls.length + i + 1} card={c} />
    </div>
  ));

  /* Where an area's card sits in the first step: inside or beside the area, toward the middle of the screen. */
  const pickAt = (a: Area): { left: number; top: number } => {
    const b = union(rings[a.key])!;
    const w = 260;
    /* The map's card in the middle of the screen, the sides' moved out to clear it. */
    const mid = areas.some((x) => x.key === 'map') ? 130 : 0;
    if (a.key === 'map') return { left: size.w / 2 - w / 2, top: size.h / 2 - 50 };
    if (a.key === 'top') return { left: Math.max(14, Math.min(size.w - w - 14, b.x + b.w / 2 - w / 2)), top: Math.min(size.h / 2 - 120, b.y + b.h + 16) };
    /* The sheet's card and the Quick action menu's share the left: the sheet's above, clear of the other. */
    const quickToo = areas.some((x) => x.key === 'quick');
    if (a.key === 'left') return { left: Math.min(b.x + b.w + 24, size.w / 2 - w - 20 - mid), top: size.h / 2 - (quickToo ? 130 : 40) };
    if (a.key === 'right') return { left: Math.max(b.x - w - 24, size.w / 2 + 20 + mid), top: size.h / 2 - 40 };
    if (a.key === 'quick')
      return { left: Math.min(b.x + b.w + 24, size.w / 2 - w - 20 - mid), top: Math.max(size.h / 2 + 20, Math.min(b.y - 150, size.h - 250)) };
    return { left: Math.max(14, Math.min(size.w - w - 14, b.x + b.w / 2 - w / 2)), top: Math.max(size.h / 2 + 70, b.y - 120) };
  };

  /*
   * The first step's cards, kept apart: one that would cover another beside
   * it goes below it (by the heights last measured), and a stack that runs
   * off the foot is pushed back up.
   */
  const pickPos = (() => {
    const W = 260 + 12;
    const cards = areas.map((a) => ({ key: a.key, ...pickAt(a), h: (pickH[a.key] ?? 120) + 12 })).sort((x, y) => x.top - y.top);
    const beside = (x: { left: number }, y: { left: number }) => Math.abs(x.left - y.left) < W;
    cards.forEach((c, i) => {
      for (const d of cards.slice(0, i)) if (beside(c, d) && c.top < d.top + d.h && c.top + c.h > d.top) c.top = d.top + d.h;
    });
    const floor = size.h - 110;
    for (let i = cards.length - 1; i >= 0; i--) {
      const c = cards[i]!;
      const below = cards.slice(i + 1).filter((d) => beside(c, d));
      const limit = Math.min(floor, ...below.map((d) => d.top));
      if (c.top + c.h > limit) c.top = Math.max(8, limit - c.h);
    }
    return Object.fromEntries(cards.map((c) => [c.key, { left: c.left, top: c.top }])) as Record<AreaKey, { left: number; top: number }>;
  })();

  return (
    <div className={`map-help ${open ? 'opened' : 'picking'}`} role="dialog" aria-label="Help: the map screen" onClick={back}>
      <svg className="map-help-svg" width={size.w} height={size.h} aria-hidden="true">
        <path className="map-help-dim" fillRule="evenodd" d={`M0 0H${size.w}V${size.h}H0z ${shown.map((b) => rounded(b)).join(' ')}`} />
        {shown.map((b, i) => (
          <path key={i} className="map-help-ring" d={rounded(b)} />
        ))}
        {lines.map(({ a, b }, i) => (
          <g key={i}>
            <line className="map-help-line-under" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <line className="map-help-line" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <circle className="map-help-dot" cx={b.x} cy={b.y} r={3.5} />
          </g>
        ))}
        {/* The foot's buttons numbered like their cards, above each. */}
        {foot &&
          parts.map((c, i) => {
            const b = boxes[c.key]!;
            return (
              <g key={c.key} className="map-help-badge">
                <circle cx={b.x + b.w / 2} cy={b.y - 11} r={9} />
                <text x={b.x + b.w / 2} y={b.y - 7}>
                  {controls.length + i + 1}
                </text>
              </g>
            );
          })}
        {controls.map((c, i) => {
          const b = boxes[c.key]!;
          return (
            <g key={c.key} className="map-help-badge">
              <circle cx={b.x + b.w / 2} cy={b.y + b.h + 9} r={9} />
              <text x={b.x + b.w / 2} y={b.y + b.h + 13}>
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>
      {/* The first step: each area clickable where it stands, and its card. */}
      {!open &&
        areas.map((a) => (
          <div key={a.key}>
            {rings[a.key].map((b, i) => (
              <button
                key={i}
                className="map-help-area"
                style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                aria-label={a.title}
                onClick={(e) => {
                  e.stopPropagation();
                  pick(a.key);
                }}
              />
            ))}
            <button
              ref={(el) => {
                pickRefs.current[a.key] = el;
              }}
              className="map-help-card map-help-pick"
              style={pickPos[a.key]}
              onClick={(e) => {
                e.stopPropagation();
                pick(a.key);
              }}
            >
              <b className="map-help-title">{a.title}</b>
              <span className="map-help-text">{a.what}</span>
              <span className="map-help-more">
                {a.panel
                  ? 'Open the panel ▸'
                  : `${(a.controls ?? []).filter((c) => boxes[c.key]).length + a.parts.filter((c) => inMode(c, engineOff) && has(c, boxes)).length} to see ▸`}
              </span>
            </button>
          </div>
        ))}
      <div
        className="map-help-head"
        /* Beside the Quick action menu, not over its foot. */
        style={quick && cardsAt ? { left: cardsAt.left } : foot ? { bottom: 80 } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {open && (
          <button className="map-help-back" onClick={() => pick(null)}>
            ◂ Back
          </button>
        )}
        <span>
          Help · <b>{open ? open.title : 'The map screen: pick an area'}</b>
        </span>
        {open?.engineToggle && onEngine && (
          <span className="map-help-engine" role="group" aria-label="Show it with the rules engine">
            Rules engine
            <button aria-pressed={!engineOff} className={engineOff ? '' : 'on'} onClick={() => onEngine(false)}>
              On
            </button>
            <button aria-pressed={engineOff} className={engineOff ? 'on' : ''} onClick={() => onEngine(true)}>
              Off
            </button>
          </span>
        )}
        <a href={set.guide} target="_blank" rel="noopener">
          {set.guideName} ↗
        </a>
        <button className="map-help-close" onClick={onClose}>
          Close ✕
        </button>
      </div>
      {open && cardsAt && (
        <div
          ref={cardsRef}
          className={`map-help-cards ${cardsAt.kind} ${sides ? 'side' : ''} ${compact || (footGrid && footGrid.cardW < 240) ? 'compact' : ''}`}
          onClick={(e) => e.stopPropagation()}
          style={{ left: cardsAt.left, top: cardsAt.top, width: cardsAt.width, height: cardsAt.height }}
        >
          {cardsAt.kind === 'grid' ? (
            <>
              <div ref={gridRef} className="map-help-grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
                {controls.map((c, i) => (
                  <div key={c.key} className="map-help-card">
                    <CardBody n={i + 1} card={c} />
                  </div>
                ))}
                {squeeze >= 2 && partCards}
              </div>
              {squeeze < 2 && <div className="map-help-row">{partCards}</div>}
            </>
          ) : (
            <div
              className={`map-help-list ${footGrid ? 'flow' : ''}`}
              style={footGrid ? { gridTemplateRows: `repeat(${footGrid.rows}, auto)`, gridAutoColumns: `${footGrid.cardW}px` } : undefined}
            >
              {partCards}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
