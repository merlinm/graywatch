/*
 * Tools in play: what each is for, in a line of our own, and the ability a
 * check with it most often uses. Proficiency with a tool adds the
 * proficiency bonus to an ability check made with it; the GM says which
 * ability fits the moment, and `ability` is only the usual one, offered first.
 */

import type { Ability } from './types';

export interface ToolUse {
  ability: Ability;
  use: string;
}

const ARTISAN = (what: string): ToolUse => ({ ability: 'int', use: `Make and mend ${what}; judge the work of others and where it came from.` });

export const TOOL_USES: Record<string, ToolUse> = {
  'alchemists-supplies': { ability: 'int', use: 'Brew simple compounds, identify substances, and tell a potion by its smell and colour.' },
  'brewers-supplies': { ability: 'int', use: 'Brew ale, judge drink, and purify water; spot a poisoned cup.' },
  'calligraphers-supplies': { ability: 'dex', use: 'Write a fine hand, copy documents, and spot a forged signature.' },
  'carpenters-tools': ARTISAN('wooden things: doors, carts, shelters'),
  'cartographers-tools': { ability: 'wis', use: 'Draw and read maps; work out where you are and the way back.' },
  'cobblers-tools': ARTISAN('boots and shoes'),
  'cooks-utensils': { ability: 'wis', use: 'Cook a good meal from little; it can lift a tired party.' },
  'glassblowers-tools': ARTISAN('glass: bottles, lenses, beads'),
  'jewelers-tools': { ability: 'int', use: 'Cut and set stones, and tell a gem’s worth or a fake.' },
  'leatherworkers-tools': ARTISAN('leather: straps, saddles, light armor'),
  'masons-tools': ARTISAN('stonework; find a weak spot in a wall'),
  'painters-supplies': { ability: 'wis', use: 'Paint and sketch a likeness; notice details in a scene or a painting.' },
  'potters-tools': ARTISAN('pottery; read old shards for who made them'),
  'smiths-tools': ARTISAN('metal: weapons, armor, locks, hinges'),
  'tinkers-tools': { ability: 'int', use: 'Repair small mechanisms and contraptions, or take them apart.' },
  'weavers-tools': ARTISAN('cloth and clothing'),
  'woodcarvers-tools': ARTISAN('carved wood: arrows, handles, figures'),
  'disguise-kit': { ability: 'cha', use: 'Change how you look: make-up, false hair, costume. Pass as someone else.' },
  'forgery-kit': { ability: 'dex', use: 'Copy handwriting and seals; make a false document look true.' },
  'herbalism-kit': { ability: 'wis', use: 'Find and identify herbs, make healing salves and antitoxins.' },
  'navigators-tools': { ability: 'wis', use: 'Chart a course by the stars and keep a ship (or a party) on it.' },
  'poisoners-kit': { ability: 'int', use: 'Handle, make and recognise poisons safely.' },
  'thieves-tools': { ability: 'dex', use: 'Pick locks and disarm traps.' },
  'dice-set': { ability: 'wis', use: 'Win at dice: read the table, bluff, or cheat (Dexterity), and catch others cheating.' },
  'playing-card-set': { ability: 'wis', use: 'Win at cards: read the table, bluff, or cheat (Dexterity), and catch others cheating.' },
};

/** An instrument: play it well enough to earn a coin, calm a crowd, or cover a sound. */
const INSTRUMENT: ToolUse = { ability: 'cha', use: 'Play it: earn coin, win a crowd, or cover a noise.' };

/** What a tool is for, and its usual ability: the table's line, or an instrument's, or a craft's. */
export function toolUse(id: string, group?: string): ToolUse {
  return TOOL_USES[id] ?? (group === 'instrument' ? INSTRUMENT : { ability: 'int', use: 'Work with it: make, mend or use it with skill.' });
}
