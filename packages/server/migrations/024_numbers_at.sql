/*
 * Where an account sees the numbers a hit or a heal floats up: over the
 * creature on the map, or, in a fight, over its tile in the turn order. Only
 * how the account's own screen shows them.
 */

ALTER TABLE gw.account ADD COLUMN numbers_at TEXT NOT NULL DEFAULT 'map'
  CHECK (numbers_at IN ('map', 'initiative'));

CREATE OR REPLACE FUNCTION gw.account_set_numbers_at(
  _account_id BIGINT,
  _numbers_at TEXT) RETURNS VOID AS
$$
BEGIN
  UPDATE gw.account a SET
    numbers_at = _numbers_at
  WHERE a.account_id = _account_id;
END;
$$ LANGUAGE PLPGSQL;
