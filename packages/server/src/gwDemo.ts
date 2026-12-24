/*
 * The demo battle by the Graywatch ruleset: the same lookout as the 5e one
 * (demo.ts), five of the Hearth against a band of the Fang. Both sides are
 * characters, as the ruleset has no monsters yet; what each one fights with
 * and learns is in talentRoster.ts.
 */

import type { Plan } from './talentBuilds';
import { ROSTER } from './talentRoster';

export const GW_DEMO_TITLE = 'Demo: The Broken Lookout (Graywatch)';
export const GW_DEMO_ABOUT =
  'The same old lookout, by the Graywatch ruleset: talents in place of class features, and armour that stops part of each hit. Five of the Hearth’s best come up the track against a band of hardened Fang raiders.';

/** The levels the battle can be fought at. */
export const GW_DEMO_LEVELS = [3, 6, 12];

export interface GwDemoCharacter {
  plan: Plan;
  /** In a few words, for choosing one to play. */
  role: string;
  /** Where it stands when the battle starts: square (5 ft) column and row. */
  at: [number, number];
  art: string;
}

const who = (key: string, name: string, race: string, art: string, at: [number, number], role: string): GwDemoCharacter => ({
  plan: { ...ROSTER[key]!, name, race: `original:race:${race}` },
  role,
  at,
  art: `builtin/${art}.svg`,
});

export const GW_DEMO_PARTY: GwDemoCharacter[] = [
  who('knight', 'Hollis Barrowby', 'brackan', 'brackan-watch-captain', [9, 17], 'Knight: sword, shield and plate; slow, and hard to hurt'),
  who('breaker', 'Bruna Stonepaw', 'brackan', 'brackan-watchdog', [11, 17], 'Breaker: a greatsword that goes through armour'),
  who('archer', 'Ivo Larkspur', 'felari', 'felari-lynx-ranger', [10, 19], 'Archer: a longbow, and room to use it'),
  who('mender', 'Maud Penhallow', 'brackan', 'brackan-hearth-priest', [9, 18], 'Mender: mace and shield; keeps the others standing'),
  who('elementalist', 'Pip Candlewick', 'whisken', 'whisken-hedge-witch', [11, 18], 'Elementalist: small and frail, with fire, frost and thunder from afar'),
];

export const GW_DEMO_FOES: GwDemoCharacter[] = [
  who('captain', 'Harrow Greymane', 'lupren', 'lupren-reaver', [9, 9], 'Captain: a halberd, and orders for the rest'),
  who('duelist', 'Vesk Quickbrush', 'reynar', 'reynar-trickster', [10, 8], 'Duelist: a rapier, no armour, never where you strike'),
  who('dancer', 'Sable Ninestep', 'pardin', 'pardin-night-raider', [11, 9], 'Dancer: two short swords and light feet'),
  who('elementalist', 'Mother Cinder', 'cervan', 'fen-cervan-bog-lord', [9, 6], 'Elementalist: fire, frost and thunder from afar'),
];

/**
 * By level, one raider more for whoever plays a hero, to make more of a fight
 * of it. How often each side wins is in docs/graywatch-ruleset.md.
 * A GM runs the four alone, against odds of their own.
 */
export const GW_DEMO_MORE: Record<number, GwDemoCharacter> = {
  3: who('assassin', 'Whisper', 'pardin', 'pardin-assassin', [13, 9], 'Assassin: a short sword from where you are not looking'),
  6: who('mender', 'Old Marrow', 'lupren', 'lupren-moonhowler', [13, 9], 'Mender: mace and shield; keeps the raiders standing'),
  12: who('spellguard', 'Thane Rimecrown', 'cervan', 'cervan-antlered-knight', [13, 9], 'Spellguard: a longsword and the elements behind it'),
};
