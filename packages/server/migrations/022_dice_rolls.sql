/*
 * Which dice an account sees roll on the map: none, its own (its
 * characters', and for a GM the monsters'), or everyone's. Only how the
 * account's own screen shows rolls: the dice themselves are the server's.
 */

ALTER TABLE gw.account ADD COLUMN dice_rolls TEXT NOT NULL DEFAULT 'mine'
  CHECK (dice_rolls IN ('none', 'mine', 'all'));

CREATE OR REPLACE FUNCTION gw.account_set_dice_rolls(
  _account_id BIGINT,
  _dice_rolls TEXT) RETURNS VOID AS
$$
BEGIN
  UPDATE gw.account a SET
    dice_rolls = _dice_rolls
  WHERE a.account_id = _account_id;
END;
$$ LANGUAGE PLPGSQL;
