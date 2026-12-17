/*
 * Dice on the map get a fourth choice: none, mine (an account's own
 * characters', and for a GM the monsters'), players (that and every
 * player character's rolls and the dice players roll themselves), or
 * everything it can see. 'all' becomes 'everything'; the default is now
 * 'players'.
 */

ALTER TABLE gw.account DROP CONSTRAINT account_dice_rolls_check;

/* drops data: every account's dice choice is set to 'players', a one-time change asked for with the new choice. */
UPDATE gw.account SET
  dice_rolls = 'players';

ALTER TABLE gw.account
  ALTER COLUMN dice_rolls SET DEFAULT 'players',
  ADD CONSTRAINT account_dice_rolls_check
    CHECK (dice_rolls IN ('none', 'mine', 'players', 'everything'));
