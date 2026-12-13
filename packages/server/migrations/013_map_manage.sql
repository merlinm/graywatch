/*
 * Maps managed on the maps page, apart from any campaign: made there, given
 * a picture there, and taken out of the library there. A map taken out is
 * kept (scenes opened on it refer to its versions) but no longer listed,
 * shared or opened anew.
 */

ALTER TABLE gw.map ADD COLUMN removed TIMESTAMPTZ;

/* The owner gives a map a picture of its own, in place of any it had. */
CREATE OR REPLACE FUNCTION gw.map_picture_set(
  _account_id BIGINT,
  _map_id INT,
  _mime TEXT,
  _bytes BYTEA,
  _sha256 TEXT) RETURNS VOID AS
$$
BEGIN
  PERFORM gw.map_picture_put(_account_id, _map_id, _mime, _bytes, _sha256);

  UPDATE gw.map m SET
    background_asset = 'own',
    updated = now()
  WHERE m.account_id = _account_id AND m.map_id = _map_id;
END;
$$ LANGUAGE PLPGSQL;

/* The owner takes a map out of the library; false if it is not theirs or already out. */
CREATE OR REPLACE FUNCTION gw.map_remove(
  _account_id BIGINT,
  _map_id INT) RETURNS BOOLEAN AS
$$
BEGIN
  UPDATE gw.map m SET
    removed = now(),
    shared = false
  WHERE m.account_id = _account_id AND m.map_id = _map_id AND m.removed IS NULL AND m.library_id IS NULL;
  RETURN FOUND;
END;
$$ LANGUAGE PLPGSQL;
